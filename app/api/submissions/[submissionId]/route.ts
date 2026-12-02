/**
 * Permanent Delete Submission API
 * 
 * DELETE /api/submissions/[submissionId]
 * 
 * Permanently deletes a submission: first its stored files (lib/submissions/delete-files.ts), then the
 * database record. This action cannot be undone. Users can only delete their own submissions (verified by userId).
 * Admins can delete any submission except a stored try-on result (409: the results of the removed try-on integration are kept as they are).
 *
 * Files: those in this project's own Blob store are deleted (a file another submission still points at
 * is kept); the imgbb delete link is requested, best effort, and never blocks the delete; when a file
 * cannot be deleted the answer is 502 and the record stays (RUNBOOK, "Deleting a submission").
 * 
 * Auth: Requires user session (must own submission OR be admin)
 */

import { NextRequest } from 'next/server';
import { logInfo } from '@/lib/observability/logger';
import { checkCaptureSecret } from '@/lib/submissions/capture-secret';
import { ObjectId, type Db, type Filter } from 'mongodb';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS, type Submission, type UserConsent } from '@/lib/db/schemas';
import { sanitizeEmail } from '@/lib/security/sanitize';
import {
  withErrorHandler,
  requireAuth,
  apiSuccess,
  apiBadRequest,
  apiNotFound,
  apiForbidden,
  apiError,
  optionalAuth,
} from '@/lib/api';
import { dispatchPendingSubmissionEmailForSubmission } from '@/lib/email/submission-result-email';
import { dispatchArrivedEmail } from '@/lib/email/triggers';
import { deleteSubmissionFiles } from '@/lib/submissions/delete-files';
import { PRIVACY_ERASURE_ACTIVE_FILTER } from '@/lib/privacy/erasure';
import { recordManualPhotoDeletion } from '@/lib/analytics/photo-deletion';
import { runAfterResponse } from '@/lib/api/run-after-response';
import { safeLinkUrl } from '@/lib/events/consent';
import { isValidEmail } from '@/lib/photo-vetting/pending';
import { missingRequiredConsent, type GuardEvent } from '@/lib/events/consent-guard';
import type { CheckboxSettingsHolder } from '@/lib/events/checkbox-settings';
import { photoVettingRequired } from '@/lib/events/photo-vetting';
import { eventGetsDefaults, getDefaultsRollout } from '@/lib/admin/defaults-rollout';
import { awaitingGuestContact, draftGuestContact, finalizedGuestContact, guestContactOf, hasFinalizedGuestContact, incompleteContactErasure } from '@/lib/submissions/guest-contact';

interface FinalizeSubmissionBody {
  action?: 'update_user_info' | 'save_user_info_draft' | 'append_consents' | 'link_account' | 'finalize';
  userInfo?: {
    name?: string;
    email?: string;
  };
  consents?: unknown;
  /** The capture page's secret for this photo (P0-30); checked and logged, not yet required. */
  captureSecret?: unknown;
}

function readTrimmedString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeUserInfoInput(input?: FinalizeSubmissionBody['userInfo']): { name: string; email: string } | null {
  if (!input || typeof input !== 'object') {
    return null;
  }

  const name = readTrimmedString(input.name);
  const email = sanitizeEmail(input.email || '');
  if (!name || !email) {
    return null;
  }

  return { name, email };
}

/** Keep the exact partial values a guest has typed while the saved photo is still on the contact step. */
function normalizeUserInfoDraft(input?: FinalizeSubmissionBody['userInfo']): { name?: string; email?: string } | null {
  if (!input || typeof input !== 'object') return null;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 200) : undefined;
  const email = typeof input.email === 'string' ? input.email.trim().slice(0, 254) : undefined;
  if (name === undefined && email === undefined) return null;
  return { ...(name !== undefined ? { name } : {}), ...(email !== undefined ? { email } : {}) };
}

async function applySubmissionMetadataPatch(
  db: Db,
  submissionId: ObjectId,
  metadataPatch: Record<string, unknown>,
) {
  const sanitized = Object.entries(metadataPatch).reduce<Record<string, unknown>>((acc, [key, value]) => {
    if (value !== undefined) {
      acc[key] = value;
    }
    return acc;
  }, {});

  if (Object.keys(sanitized).length === 0) {
    return;
  }

  await db.collection(COLLECTIONS.SUBMISSIONS).updateOne(
    { _id: submissionId, ...PRIVACY_ERASURE_ACTIVE_FILTER },
    { $set: sanitized }
  );
}

function schedulePendingVettingEmail(db: Db, submissionId: ObjectId) {
  runAfterResponse(async () => {
    try {
      const { sendPendingVettingEmailAfterIdentity } = await import('@/lib/photo-vetting/review');
      await sendPendingVettingEmailAfterIdentity(db, submissionId);
    } catch (error) {
      console.warn('[photo-vetting] Deferred decision email could not be completed', error instanceof Error ? error.message : error);
    }
  });
}

export const DELETE = withErrorHandler(async (
  request: NextRequest,
  context?: { params?: Promise<{ submissionId: string }> }
) => {
  // Auth: Must be authenticated
  const session = await requireAuth();

  const { submissionId } = await context!.params!;

  // Validate ObjectId format
  if (!ObjectId.isValid(submissionId)) {
    throw apiBadRequest('Invalid submission ID format');
  }

  const db = await connectToDatabase();

  // Find the submission
  const submission = await db
    .collection(COLLECTIONS.SUBMISSIONS)
    .findOne({ _id: new ObjectId(submissionId), ...PRIVACY_ERASURE_ACTIVE_FILTER });

  if (!submission) {
    throw apiNotFound('Submission not found');
  }

  const retentionExpiry = Date.parse(String(submission.retentionExpiresAt || ''));
  if (
    submission.retentionStatus === 'erasing' || submission.retentionStatus === 'erased' ||
    (submission.retentionStatus === 'pending_erasure' && (!Number.isFinite(retentionExpiry) || retentionExpiry <= Date.now()))
  ) {
    throw apiError('The capture has passed its 24-hour identity deadline and is being erased.', 409);
  }

  // Authorization check: User must own the submission OR be admin
  const isOwner = submission.userId === session.user.id;
  // Check app-specific role (appRole), not SSO-level role (user.role)
  const isAdmin = session.appRole === 'admin' || session.appRole === 'superadmin';
  
  if (!isOwner && !isAdmin) {
    throw apiForbidden('You can only delete your own submissions');
  }

  // WHAT: A stored try-on result (the derived submission a try-on job produced) is not deleted here.
  // WHY: The try-on integration is removed (issue 557, docs/TRYON_REMOVED.md) and its data is kept as it is, unreferenced: deleting stored
  //     try-on results, their files and the collections is a separate decision of the owner. The routes that removed a result are gone.
  if (submission.submissionKind === 'tryon_result' || typeof submission.sourceJobId === 'string') {
    throw apiError(
      'Stored try-on results of the removed try-on integration are kept as they are',
      409
    );
  }

  // Files first, row second: a failed file delete answers 502 and keeps the row, so the same
  // request can simply be repeated (camera#211).
  const files = await deleteSubmissionFiles(db, submission);

  // Preserve only the event-scoped analytics needed after this submission is permanently removed.
  await recordManualPhotoDeletion(db, submission);

  // Permanently delete the submission
  const result = await db
    .collection(COLLECTIONS.SUBMISSIONS)
    .deleteOne({ _id: new ObjectId(submissionId), ...PRIVACY_ERASURE_ACTIVE_FILTER });

  if (result.deletedCount === 0) {
    throw new Error('Failed to delete submission');
  }

  console.log(`✓ Permanently deleted submission ${submissionId} by ${session.user.email}`);

  return apiSuccess({
    message: 'Submission deleted permanently',
    deletedId: submissionId,
    files: {
      deleted: files.deleted.length,
      keptShared: files.keptShared.length,
      imgbbRequested: files.imgbbRequested,
      imgbbFailed: files.imgbbFailed
    }
  });
});

/** Load the signed-in guest's already-saved capture so an OAuth round trip can restore its preview. */
export const GET = withErrorHandler(async (
  request: NextRequest,
  context: { params?: Promise<{ submissionId: string }> }
) => {
  const submissionId = (await context.params)?.submissionId;
  if (!submissionId || !ObjectId.isValid(submissionId)) {
    throw apiBadRequest('Invalid submission ID format');
  }

  const session = await optionalAuth(request);
  if (!session?.user?.id) throw apiForbidden('Sign-in is required to restore this photo');

  const db = await connectToDatabase();
  const submission = await db.collection<Submission>(COLLECTIONS.SUBMISSIONS).findOne(
    { _id: new ObjectId(submissionId), ...PRIVACY_ERASURE_ACTIVE_FILTER },
    { projection: { userId: 1, eventId: 1, imageUrl: 1, finalImageUrl: 1, photoReview: 1, reviewStatus: 1 } },
  );
  if (!submission) throw apiNotFound('Submission not found');

  const isAdmin = session.appRole === 'admin' || session.appRole === 'superadmin';
  if (submission.userId !== session.user.id && !isAdmin) {
    throw apiForbidden('You can only restore your own photo');
  }

  const pendingImageUrl = readTrimmedString(submission.photoReview?.photoUrl);
  const previewImageUrl = pendingImageUrl ?? readTrimmedString(submission.finalImageUrl) ?? readTrimmedString(submission.imageUrl);
  if (!previewImageUrl) throw apiNotFound('The saved photo is not available');

  return apiSuccess({
    submissionId,
    eventId: submission.eventId ?? null,
    previewImageUrl,
    pending: submission.reviewStatus === 'pending_review' || Boolean(pendingImageUrl),
  });
});

export const PATCH = withErrorHandler(async (
  request: NextRequest,
  context: { params?: Promise<{ submissionId: string }> }
) => {
  const submissionId = (await context.params)?.submissionId;
  if (!submissionId || !ObjectId.isValid(submissionId)) {
    throw apiBadRequest('Invalid submission ID format');
  }

  const payload = (await request.json().catch(() => ({}))) as FinalizeSubmissionBody;
  const action = payload.action ?? 'update_user_info';
  const shouldFinalize = action === 'finalize';
  const shouldSaveUserInfoDraft = action === 'save_user_info_draft';
  const shouldAppendConsents = action === 'append_consents';
  const shouldLinkAccount = action === 'link_account';
  const normalizedUserInfo = normalizeUserInfoInput(payload.userInfo);
  const normalizedUserInfoDraft = normalizeUserInfoDraft(payload.userInfo);
  if (normalizedUserInfo && !isValidEmail(normalizedUserInfo.email)) throw apiBadRequest('A valid e-mail address is required.');
  const consents = Array.isArray(payload.consents) ? payload.consents : null;

  if (!shouldFinalize && !shouldSaveUserInfoDraft && !shouldAppendConsents && !shouldLinkAccount && !normalizedUserInfo) {
    throw apiBadRequest('Invalid request payload');
  }
  if (shouldSaveUserInfoDraft && !normalizedUserInfoDraft) throw apiBadRequest('Invalid contact draft');
  if (shouldAppendConsents && (!consents || consents.length === 0 || consents.some((item) => {
    if (!item || typeof item !== 'object') return true;
    const record = item as Record<string, unknown>;
    return typeof record.pageId !== 'string' || !record.pageId ||
      (record.pageType !== 'accept' && record.pageType !== 'cta') ||
      typeof record.checkboxText !== 'string' || !record.checkboxText ||
      (record.accepted !== true && !(record.accepted === false && record.required === false));
  }))) {
    throw apiBadRequest('Invalid consent records');
  }

  // SECURITY (camera#119): this is the public capture finalize, so the fan is not
  // authenticated. The previous code discarded the auth result, letting anyone with
  // a submission ObjectId overwrite name/email and re-trigger email indefinitely.
  // We preserve the public FIRST write but block later tampering: once userInfo is
  // set, only an authenticated admin may change it.
  const session = await optionalAuth(request);

  const db = await connectToDatabase();
  const objectId = new ObjectId(submissionId);

  const submission = await db
    .collection<Submission>(COLLECTIONS.SUBMISSIONS)
    .findOne({ _id: objectId, ...PRIVACY_ERASURE_ACTIVE_FILTER });

  if (!submission) {
    throw apiNotFound('Submission not found');
  }

  const isAdmin = Boolean(session && (session.appRole === 'admin' || session.appRole === 'superadmin'));
  // Release A of the photo-linking fix (P0-30): the capture page sends its capture secret on every action about its photo. The outcome is
  // recorded and nothing is refused yet; release B (P0-31) makes a match required for link_account. Only the action and outcome are logged.
  logInfo('submissions.capture_secret_check', 'Capture secret checked (not enforced)', {
    action,
    outcome: checkCaptureSecret(submission.captureSecretHash, payload.captureSecret),
  });

  if (shouldSaveUserInfoDraft) {
    if ((submission.userInfo?.collectedAt || hasFinalizedGuestContact(submission)) && !isAdmin) {
      // A repeat-photo flow can render the contact page again after creating this
      // photo with the guest's already-finalized contact. Its autosave is only a
      // convenience draft and must not turn that harmless revisit into an error.
      // Do not mutate finalized contact data here; the explicit update below still
      // validates that the submitted contact matches the finalized value.
      return apiSuccess({ submissionId, action, draftSaved: false, alreadyFinalized: true });
    }
    const now = new Date().toISOString();
    const draftName = normalizedUserInfoDraft?.name ?? submission.userInfoDraft?.name ?? '';
    const draftEmail = normalizedUserInfoDraft?.email ?? submission.userInfoDraft?.email ?? '';
    const set: Record<string, unknown> = {
      userInfoDraft: { name: draftName, email: draftEmail, updatedAt: now },
      guestContact: draftGuestContact({ name: draftName, email: draftEmail, at: now }),
      updatedAt: now,
    };
    if (normalizedUserInfoDraft && Object.hasOwn(normalizedUserInfoDraft, 'name')) {
      set.userName = draftName || 'NO USER';
    }
    if (normalizedUserInfoDraft && Object.hasOwn(normalizedUserInfoDraft, 'email')) {
      set.userEmail = isValidEmail(draftEmail) ? sanitizeEmail(draftEmail) : 'anonymous@event';
    }
    const draftFilter: Filter<Submission> = {
      _id: objectId,
      ...PRIVACY_ERASURE_ACTIVE_FILTER,
      $and: [
        ...(isAdmin ? [] : [
          { 'userInfo.collectedAt': { $exists: false } },
          { 'guestContact.status': { $nin: ['complete', 'erased'] } },
        ]),
        {
          $or: [
            { retentionStatus: { $exists: false } },
            { retentionStatus: 'pending_erasure', retentionExpiresAt: { $gt: now } },
          ],
        },
      ],
    };
    const saved = await db.collection<Submission>(COLLECTIONS.SUBMISSIONS).updateOne(draftFilter, { $set: set });
    if (saved.matchedCount !== 1) throw apiForbidden('This submission has already been finalized.');
    if (isValidEmail(draftEmail)) schedulePendingVettingEmail(db, objectId);
    return apiSuccess({ submissionId, action, draftSaved: true });
  }

  if (shouldLinkAccount) {
    if (!session?.user?.id) throw apiForbidden('Sign-in is required to link this photo');
    if (submission.userId !== 'anonymous' && submission.userId !== session.user.id) {
      throw apiForbidden('This photo belongs to another account');
    }
    const now = new Date().toISOString();
    const typedDraftEmail = isValidEmail(submission.userInfoDraft?.email) ? sanitizeEmail(submission.userInfoDraft.email) : '';
    const emailCandidate = submission.userInfo?.email || typedDraftEmail || session.user.email || '';
    const email = isValidEmail(emailCandidate) ? sanitizeEmail(emailCandidate) : '';
    const name = submission.userInfo?.name || submission.userInfoDraft?.name || session.user.name || email || 'REGISTERED USER';
    const userInfo = email ? { name, email, collectedAt: now } : null;
    const contact = userInfo
      ? finalizedGuestContact({ name, email, source: typedDraftEmail || submission.userInfo?.email ? 'typed_email' : 'social_login', at: now })
      : awaitingGuestContact(now);
    const retention = incompleteContactErasure(typeof submission.createdAt === 'string' ? submission.createdAt : now);
    const linked = await db.collection<Submission>(COLLECTIONS.SUBMISSIONS).updateOne(
      {
        _id: objectId,
        ...PRIVACY_ERASURE_ACTIVE_FILTER,
        $and: [
          { $or: [{ userId: 'anonymous' }, { userId: session.user.id }] },
          { $or: [
            { retentionStatus: { $exists: false } },
            { retentionStatus: 'pending_erasure', retentionExpiresAt: { $gt: now } },
          ] },
        ],
      },
      {
        $set: {
          userId: session.user.id,
          userEmail: email || 'anonymous@event',
          userName: name,
          ...(userInfo ? { userInfo } : {}),
          guestContact: contact,
          ...(!userInfo && submission.retentionStatus !== 'pending_erasure' ? { retentionStatus: retention.status, retentionExpiresAt: retention.retentionExpiresAt } : {}),
          'metadata.identityStatus': 'REGISTERED',
          updatedAt: now,
        },
        $unset: {
          userInfoDraft: '',
          ...(userInfo ? { retentionStatus: '', retentionExpiresAt: '' } : {}),
        },
      },
    );
    if (linked.matchedCount !== 1) throw apiError('The capture can no longer be linked because its erasure deadline has passed.', 409);
    schedulePendingVettingEmail(db, objectId);
    if (email) {
      runAfterResponse(async () => {
        try {
          const current = await db.collection<Submission>(COLLECTIONS.SUBMISSIONS).findOne({ _id: objectId, ...PRIVACY_ERASURE_ACTIVE_FILTER });
          if (!current) return;
          const arrived = await dispatchArrivedEmail(db, { ...submission, userEmail: email, userName: name, userInfo, _id: objectId });
          if (arrived && Object.keys(arrived.metadataPatch).length > 0) {
            await db.collection<Submission>(COLLECTIONS.SUBMISSIONS).updateOne({ _id: objectId, ...PRIVACY_ERASURE_ACTIVE_FILTER }, { $set: arrived.metadataPatch });
          }
        } catch (error) {
          console.warn('[email] The arrived e-mail could not be sent after account link', error instanceof Error ? error.message : error);
        }
      });
    }
    return apiSuccess({ submissionId, action, linked: true });
  }

  if (shouldAppendConsents) {
    if (submission.consentStatus === 'expiring' || submission.consentStatus === 'expired') {
      throw apiError('This photo is no longer available because its consent window has ended.', 409);
    }
    const additions = consents as Array<Record<string, unknown>>;
    const existing = Array.isArray(submission.consents) ? submission.consents as UserConsent[] : [];
    const next = additions
      .map((record) => ({
        pageId: String(record.pageId),
        pageType: record.pageType as 'accept' | 'cta',
        checkboxText: String(record.checkboxText),
        ...(record.kind === 'terms' || record.kind === 'cookies' || record.kind === 'privacy' || record.kind === 'marketing' ? { kind: record.kind as UserConsent['kind'] } : {}),
        ...(safeLinkUrl(record.linkUrl) ? { linkUrl: safeLinkUrl(record.linkUrl) } : {}),
        accepted: record.accepted === true,
        acceptedAt: typeof record.acceptedAt === 'string' && record.acceptedAt ? record.acceptedAt : new Date().toISOString(),
        ...(typeof record.shownText === 'string' && record.shownText.trim() ? { shownText: record.shownText.trim().slice(0, 600) } : {}),
        ...(record.required === false ? { required: false as const } : {}),
      }))
      .filter((record) => !existing.some((stored) => stored.pageId === record.pageId && stored.checkboxText === record.checkboxText && stored.accepted === record.accepted));
    if (next.length > 0) {
      const now = new Date().toISOString();
      const mergedConsents = [...existing, ...next];
      let requiredConsentComplete = false;
      if (submission.consentStatus === 'pending') {
        const eventId = readTrimmedString(submission.eventId);
        const eventFilter = eventId
          ? ObjectId.isValid(eventId)
            ? { $or: [{ eventId }, { _id: new ObjectId(eventId) }] }
            : { eventId }
          : null;
        const event = eventFilter ? await db.collection(COLLECTIONS.EVENTS).findOne(eventFilter) : null;
        if (event) {
          const guardEvent = event as unknown as GuardEvent & { journeyDefaults?: unknown };
          const partnerId = readTrimmedString(event.partnerId);
          const partner = partnerId
            ? await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId })
            : null;
          const missing = missingRequiredConsent(
            guardEvent,
            partner as CheckboxSettingsHolder | null,
            {
              consents: mergedConsents,
              shareOptIn: submission.consentShareOptIn,
              publicGalleryConsentVersion: submission.publicGalleryConsent?.version,
            },
            {
              consentDefault: eventGetsDefaults(guardEvent, await getDefaultsRollout(db)),
              vettingRequired: photoVettingRequired(guardEvent),
            },
          );
          requiredConsentComplete = missing === null;
        }
      }
      const completePendingConsent = requiredConsentComplete && submission.consentStatus === 'pending';
      // The upload-time consent guard may require several legal checkboxes. A single accepted
      // record (especially optional marketing) must never release the privacy hold.
      const appendFilter: Filter<Submission> = submission.consentStatus === 'pending'
        ? {
            _id: objectId,
            ...PRIVACY_ERASURE_ACTIVE_FILTER,
            consentStatus: 'pending',
            ...(typeof submission.consentExpiresAt === 'string' ? { consentExpiresAt: { $gt: now } } : {}),
          }
        : { _id: objectId, ...PRIVACY_ERASURE_ACTIVE_FILTER };
      const consentUpdate = await db.collection<Submission>(COLLECTIONS.SUBMISSIONS).updateOne(
        appendFilter,
        {
          $push: { consents: { $each: next } },
          $set: {
            updatedAt: now,
            ...(completePendingConsent ? {
              consentStatus: 'received',
              isShareVisible: hasFinalizedGuestContact(submission) && submission.consentShareOptIn === true,
            } : {}),
          },
          ...(completePendingConsent ? { $unset: { consentExpiresAt: '', consentPendingReason: '', consentShareOptIn: '' } } : {}),
        },
      );
      if (consentUpdate.modifiedCount === 0 && submission.consentStatus === 'pending') {
        throw apiError('The consent hold has ended or this photo is being removed. It cannot be released.', 409);
      }
      if (consentUpdate.modifiedCount === 1 && completePendingConsent && submission.reviewStatus === 'approved') {
        // Approval can happen while this required login-page checkbox is still awaiting its record. Once this
        // PATCH makes the photo public, send the link now instead of leaving an approved photo unreachable.
        runAfterResponse(async () => {
          const { sendApprovedLinkAfterConsent } = await import('@/lib/photo-vetting/review');
          await sendApprovedLinkAfterConsent(db, objectId);
        });
      }
      if (consentUpdate.modifiedCount === 1 && submission.reviewStatus === 'rejected') schedulePendingVettingEmail(db, objectId);
    }
    return apiSuccess({ submissionId, action, appendedConsents: next.length });
  }

  const alreadyFinalized = Boolean((submission as Submission).userInfo?.collectedAt) || hasFinalizedGuestContact(submission);
  if (alreadyFinalized && !isAdmin) {
    const savedUserInfo = (submission as Submission).userInfo;
    const canonicalContact = guestContactOf(submission);
    const savedName = savedUserInfo?.name ?? canonicalContact.name;
    const savedEmail = savedUserInfo?.email ?? canonicalContact.email;
    const sameFinalizedContact = Boolean(
      action === 'update_user_info' && normalizedUserInfo && savedName && savedEmail &&
      normalizedUserInfo.name.trim() === savedName.trim() &&
      normalizedUserInfo.email.toLowerCase() === savedEmail.trim().toLowerCase(),
    );
    if (sameFinalizedContact) {
      // The capture journey carries a guest's contact into each new photo. Saving
      // that same contact after the photo pages are revisited is an idempotent
      // confirmation, not an attempt to rewrite finalized identity data.
      schedulePendingVettingEmail(db, objectId);
      return apiSuccess({ submissionId, action, unchanged: true });
    }
    throw apiForbidden('This submission has already been finalized.');
  }

  const now = new Date().toISOString();
  const userInfoPayload =
    normalizedUserInfo
      ? {
          name: normalizedUserInfo.name,
          email: normalizedUserInfo.email,
          collectedAt: now,
        }
      : null;

  if (userInfoPayload) {
    const preserveVettingMissingRecipient = Boolean(
      submission.photoReview && submission.metadata?.emailSent === false && submission.metadata?.emailSkipReason === 'missing_recipient',
    );
    const savedIdentity = await db
      .collection<Submission>(COLLECTIONS.SUBMISSIONS)
      .updateOne(
        {
          _id: objectId,
          ...PRIVACY_ERASURE_ACTIVE_FILTER,
          $or: [
            { retentionStatus: { $exists: false } },
            { retentionStatus: 'pending_erasure', retentionExpiresAt: { $gt: now } },
          ],
        },
        {
          $set: {
            userInfo: userInfoPayload,
            guestContact: finalizedGuestContact({ name: userInfoPayload.name, email: userInfoPayload.email, source: 'typed_email', at: now }),
            // Preserve the address entered by a guest in the fields used by admin lists
            // and legacy email flows. A logged-in account remains the primary identity.
            userEmail: userInfoPayload.email,
            userName: userInfoPayload.name,
            ...(session?.user?.id ? {
              userId: session.user.id,
              'metadata.identityStatus': 'REGISTERED',
            } : {}),
          },
          $unset: {
            userInfoDraft: '',
            retentionStatus: '',
            retentionExpiresAt: '',
            ...(preserveVettingMissingRecipient ? {} : { 'metadata.emailSkipReason': '' }),
            'metadata.emailSentAfterSave': '',
            'metadata.emailSentAfterRelatedPhotos': '',
            'metadata.emailFailedAt': '',
            'metadata.emailError': '',
            'metadata.emailMessageId': '',
          },
        }
      );
    if (savedIdentity.matchedCount !== 1) throw apiError('The capture can no longer be identified because its erasure deadline has passed.', 409);
    schedulePendingVettingEmail(db, objectId);
  }

  let emailResult: Awaited<ReturnType<typeof dispatchPendingSubmissionEmailForSubmission>> | null = null;
  if (shouldFinalize) {
    const updatedSubmission =
      userInfoPayload
        ? {
            ...submission,
            userInfo: userInfoPayload,
            _id: objectId,
          }
        : {
            ...submission,
            _id: objectId,
          };

    // The "arrived" e-mail (epic 463) for a user whose address is known only now; it is sent once, so a photo that already sent it at creation does not send it again.
    try {
      const arrived = await dispatchArrivedEmail(db, { ...(updatedSubmission as Submission), _id: objectId });
      if (arrived && Object.keys(arrived.metadataPatch).length > 0) await applySubmissionMetadataPatch(db, objectId, arrived.metadataPatch);
    } catch (error) {
      console.warn('[email] The arrived e-mail could not be sent', error instanceof Error ? error.message : error);
    }

    emailResult = await dispatchPendingSubmissionEmailForSubmission(db, {
      ...(updatedSubmission as Submission),
      _id: objectId,
    });

    if (emailResult?.metadataPatch) {
      await applySubmissionMetadataPatch(db, objectId, emailResult.metadataPatch);
    }
  }

  return apiSuccess({
    submissionId,
    action,
    emailResult,
  });
});
