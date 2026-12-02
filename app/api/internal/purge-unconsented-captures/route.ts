/**
 * Erase captures after identity retention expires, missing required consent, or an unverifiable consent audit.
 * Owner's opt-in rule (INV-A4): a photo taken before 2026-12-01 (OPT_IN_CUTOFF_ISO) or carrying an active owner media-use authorization
 * is never claimed, erased or set to `expired` here; every candidate and claim filter carries `erasureEligibleClause()` and the loop
 * re-checks each row with `isProtectedFromConsentErasure`. Candidate selection lives in lib/privacy/consent-cleanup.ts, which the
 * read-only admin preview (`GET /api/admin/privacy/cleanup-preview`) also uses.
 */

import { NextRequest } from 'next/server';
import { ObjectId, type Document } from 'mongodb';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { apiForbidden, apiSuccess, withErrorHandler } from '@/lib/api';
import { checkSharedSecret, logSharedSecretRejection } from '@/lib/security/safeEqual';
import { deleteSubmissionFiles } from '@/lib/submissions/delete-files';
import { getDefaultsRollout } from '@/lib/admin/defaults-rollout';
import {
  CONSENT_AUDIT_VALID_FILTER,
  CONSENT_UNKNOWN_FILTER,
  isPreCutoffCapture,
  isProtectedFromConsentErasure,
  requiresConsentAuditErasure,
} from '@/lib/events/consent-eligibility';
import { hasVerifiedConsentAudit, type ConsentEventCache } from '@/lib/events/consent-audit-verification';
import { anonymousWithoutFinalContactMongoFilter, hasFinalizedGuestContact, incompleteContactErasure } from '@/lib/submissions/guest-contact';
import { PRIVACY_ERASURE_ACTIVE_FILTER } from '@/lib/privacy/erasure';
import { cleanupClock, eligibleOnly, selectCleanupCandidates } from '@/lib/privacy/consent-cleanup';
import { logInfo, logWarn } from '@/lib/observability/logger';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = withErrorHandler(async (request: NextRequest) => {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
  const check = checkSharedSecret(process.env.CRON_SECRET?.trim(), token);
  if (check !== 'ok') {
    if (check === 'not_configured') console.warn('[internal-auth] unconsented capture cleanup: CRON_SECRET is not configured; cleanup stays disabled (fail closed)');
    else logSharedSecretRejection('unconsented capture cleanup', 'CRON_SECRET', check);
    throw apiForbidden();
  }

  const db = await connectToDatabase();
  const submissions = db.collection(COLLECTIONS.SUBMISSIONS);
  const rollout = await getDefaultsRollout(db);
  const eventCache: ConsentEventCache = new Map();
  const clock = cleanupClock();
  const { now, contactRetentionCutoff, staleErasureBefore } = clock;
  const due = await selectCleanupCandidates(db, clock);
  let deleted = 0;
  let erasedNoIdentity = 0;
  let erasedNoConsent = 0;
  let reconciledLegacyConsent = 0;
  let retried = 0;
  let skippedProtected = 0;

  for (const submission of due) {
    if (submission.privacyErasure?.state === 'fenced' || submission.privacyErasure?.state === 'record_erased') continue;
    // Authoritative opt-in check: the filters already exclude these rows, so any occurrence is a filter bug to investigate.
    if (isProtectedFromConsentErasure(submission)) {
      skippedProtected += 1;
      logWarn('privacy.consent_cleanup.protected_skip', 'A protected photo reached the consent cleanup and was skipped', {
        photoRef: String(submission._id).slice(-8),
        reason: isPreCutoffCapture(submission.createdAt) ? 'pre_cutoff' : 'owner_authorized',
      });
      continue;
    }
    const legacyNoContactDue = (submission.userId === 'anonymous' || !submission.userId)
      && submission.metadata?.adminGalleryUpload !== true
      && !hasFinalizedGuestContact(submission)
      && !['pending_erasure', 'erasing', 'erased'].includes(String(submission.retentionStatus || ''))
      && typeof submission.createdAt === 'string'
      && submission.createdAt <= contactRetentionCutoff;
    if (legacyNoContactDue) {
      const retention = incompleteContactErasure(submission.createdAt);
      const claim = await submissions.updateOne(eligibleOnly({
        _id: submission._id,
        $and: [
          anonymousWithoutFinalContactMongoFilter,
          { createdAt: { $lte: contactRetentionCutoff } },
          { retentionStatus: { $nin: ['pending_erasure', 'erasing', 'erased'] } },
          PRIVACY_ERASURE_ACTIVE_FILTER,
        ],
      }), { $set: { retentionStatus: retention.status, retentionExpiresAt: retention.retentionExpiresAt, updatedAt: now } });
      if (claim.modifiedCount !== 1) continue;
      submission.retentionStatus = retention.status;
      submission.retentionExpiresAt = retention.retentionExpiresAt;
    }
    const isConsentUnknown = submission.consentStatus !== 'pending'
      && submission.consentStatus !== 'expiring'
      && submission.consentStatus !== 'received'
      && submission.consentStatus !== 'expired';
    let noConsentAudit = submission.metadata?.consentAuditMissing === true;
    let unknownConsentAlreadyClaimed = false;

    if (requiresConsentAuditErasure(submission)) {
      // Older deployments could retain either a received or expired status
      // without its evidence array. Neither status is proof; erase the photo.
      const claim = await submissions.updateOne(eligibleOnly({
        _id: submission._id,
        consentStatus: submission.consentStatus,
        retentionStatus: { $nin: ['pending_erasure', 'erasing', 'erased'] },
        $nor: [CONSENT_AUDIT_VALID_FILTER],
        ...PRIVACY_ERASURE_ACTIVE_FILTER,
      }), {
        $set: {
          consentStatus: 'expiring',
          'metadata.consentErasureStartedAt': now,
          'metadata.consentAuditMissing': true,
          isShareVisible: false,
          isSlideshowEligible: false,
          updatedAt: now,
        },
      });
      if (claim.modifiedCount !== 1) continue;
      submission.consentStatus = 'expiring';
      submission.metadata = { ...(submission.metadata ?? {}), consentAuditMissing: true };
      noConsentAudit = true;
      unknownConsentAlreadyClaimed = true;
    } else if (isConsentUnknown) {
      if (await hasVerifiedConsentAudit(db, submission, rollout, eventCache)) {
        const reconciled = await submissions.updateOne(eligibleOnly({
          _id: submission._id,
          $and: [CONSENT_UNKNOWN_FILTER, { retentionStatus: { $nin: ['pending_erasure', 'erasing', 'erased'] } }, PRIVACY_ERASURE_ACTIVE_FILTER],
        }), {
          $set: { consentStatus: 'received', 'metadata.consentAuditVerifiedAt': now, updatedAt: now },
        });
        if (reconciled.modifiedCount === 1) reconciledLegacyConsent += 1;
        continue;
      }

      // A missing or unverifiable audit is not pending consent. Keep it private
      // and erase it on this cleanup pass; the separate 24-hour deadline applies
      // only to submissions explicitly saved as pending required consent.
      const claim = await submissions.updateOne(eligibleOnly({
        _id: submission._id,
        $and: [
          CONSENT_UNKNOWN_FILTER,
          { retentionStatus: { $nin: ['pending_erasure', 'erasing', 'erased'] } },
          PRIVACY_ERASURE_ACTIVE_FILTER,
        ],
      }), {
        $set: {
          consentStatus: 'expiring',
          'metadata.consentErasureStartedAt': now,
          'metadata.consentAuditMissing': true,
          isShareVisible: false,
          isSlideshowEligible: false,
          updatedAt: now,
        },
      });
      if (claim.modifiedCount !== 1) continue;
      submission.consentStatus = 'expiring';
      submission.metadata = { ...(submission.metadata ?? {}), consentAuditMissing: true };
      noConsentAudit = true;
      unknownConsentAlreadyClaimed = true;
    }

    if (submission.retentionStatus === 'pending_erasure' || submission.retentionStatus === 'erasing') {
      // Claim the identity-erasure state atomically. A concurrent identity PATCH
      // or cleanup worker cannot make this photo visible while files are removed.
      const erasureClaim = submission.retentionStatus === 'pending_erasure'
        ? { _id: submission._id, retentionStatus: 'pending_erasure', retentionExpiresAt: { $lte: now }, ...PRIVACY_ERASURE_ACTIVE_FILTER }
        : { _id: submission._id, retentionStatus: 'erasing', ...PRIVACY_ERASURE_ACTIVE_FILTER, $or: [
            { retentionErasureStartedAt: { $lte: staleErasureBefore } },
            { retentionErasureStartedAt: { $exists: false } },
          ] };
      const claim = await submissions.updateOne(
        eligibleOnly(erasureClaim),
        { $set: { retentionStatus: 'erasing', retentionErasureStartedAt: now, isShareVisible: false, updatedAt: now } },
      );
      if (claim.modifiedCount !== 1) continue;
      try {
        const files = await deleteSubmissionFiles(db, submission);
        if (files.imgbbFailed > 0) {
          await submissions.updateOne(
            eligibleOnly({ _id: submission._id, retentionStatus: 'erasing', retentionErasureStartedAt: now, ...PRIVACY_ERASURE_ACTIVE_FILTER }),
            { $set: { retentionStatus: 'pending_erasure', updatedAt: now }, $unset: { retentionErasureStartedAt: '' } },
          );
          retried += 1;
          continue;
        }
        await submissions.updateOne(
          eligibleOnly({ _id: submission._id, retentionStatus: 'erasing', retentionErasureStartedAt: now, ...PRIVACY_ERASURE_ACTIVE_FILTER }),
          {
            $set: {
              retentionStatus: 'erased',
              retentionErasedAt: now,
              analyticsDeletion: 'automatic_no_login',
              userId: 'anonymous',
              userEmail: 'anonymous@event',
              userName: 'NO USER',
              isShareVisible: false,
              isSlideshowEligible: false,
              'metadata.identityStatus': 'NO USER',
              'metadata.retentionErasedAt': now,
              guestContact: { status: 'erased', source: null, name: null, email: null, updatedAt: now, completedAt: null },
              updatedAt: now,
            },
            $unset: {
              userInfo: '', userInfoDraft: '', consents: '', publicGalleryConsent: '', consentShareOptIn: '', consentExpiresAt: '', consentPendingReason: '',
              imageUrl: '', finalImageUrl: '', originalImageUrl: '', previewImageUrl: '', screenImageUrl: '',
              deleteUrl: '', imageId: '', imageCopies: '', photoReview: '', shareToken: '',
              people: '', peopleReview: '', reviewHistory: '', rejectReasons: '', reviewNotes: '', reviewedAt: '', reviewedBy: '', approvedAt: '', approvedBy: '',
              'tryOnRequest.sourceImageUrl': '', 'tryOnRequest.sourceDeleteUrl': '',
              'metadata.emailSkipReason': '', 'metadata.emailSentAfterSave': '', 'metadata.emailSentAfterRelatedPhotos': '',
              'metadata.emailFailedAt': '', 'metadata.emailError': '', 'metadata.emailMessageId': '',
              retentionExpiresAt: '', retentionErasureStartedAt: '',
            },
          },
        );
        erasedNoIdentity += 1;
        deleted += 1;
      } catch (error) {
        console.error(`No-identity capture erasure failed for ${String(submission._id)}`, error);
        await submissions.updateOne(
          eligibleOnly({ _id: submission._id, retentionStatus: 'erasing', retentionErasureStartedAt: now, ...PRIVACY_ERASURE_ACTIVE_FILTER }),
          { $set: { retentionStatus: 'pending_erasure', updatedAt: now }, $unset: { retentionErasureStartedAt: '' } },
        );
        retried += 1;
      }
      continue;
    }

    // `consentStatus` is changed to `received` only by the full required-consent
    // validator in the capture API. An arbitrary accepted record (for example,
    // optional marketing) is not proof that the required consent set is complete.
    // Claim atomically: if the guest's complete consent is saved first, this filter
    // no longer matches; if cleanup claims first, the consent API refuses the write.
    if (!unknownConsentAlreadyClaimed) {
      const consentErasureClaim = submission.consentStatus === 'pending'
        ? { _id: submission._id as ObjectId, consentStatus: 'pending', consentExpiresAt: { $lte: now } }
        : {
            _id: submission._id as ObjectId,
            consentStatus: 'expiring',
            $or: [
              { 'metadata.consentErasureStartedAt': { $lte: staleErasureBefore } },
              { 'metadata.consentErasureStartedAt': { $exists: false } },
            ],
          };
      const claim = await submissions.updateOne(eligibleOnly({
        ...consentErasureClaim,
        retentionStatus: { $nin: ['pending_erasure', 'erasing', 'erased'] },
        ...PRIVACY_ERASURE_ACTIVE_FILTER,
      }), {
        $set: { consentStatus: 'expiring', 'metadata.consentErasureStartedAt': now, updatedAt: now },
      });
      if (claim.modifiedCount !== 1) continue;
    }

    try {
      const files = await deleteSubmissionFiles(db, submission);
      // ImgBB deletion is best-effort in the shared delete helper. Keep the source URLs and retry next run if it failed.
      if (files.imgbbFailed > 0) {
        if (!noConsentAudit) {
          await submissions.updateOne(eligibleOnly({ _id: submission._id, consentStatus: 'expiring', 'metadata.consentErasureStartedAt': now, ...PRIVACY_ERASURE_ACTIVE_FILTER }), { $set: { consentStatus: 'pending', updatedAt: now }, $unset: { 'metadata.consentErasureStartedAt': '' } });
        }
        retried += 1;
        continue;
      }
      const completedAt = new Date().toISOString();
      const setFields: Document = noConsentAudit
        ? {
            consentStatus: 'expired',
            consentExpiredAt: completedAt,
            analyticsDeletion: 'automatic_other',
            retentionStatus: 'erased',
            retentionErasedAt: completedAt,
            guestContact: { status: 'erased', source: null, name: null, email: null, updatedAt: completedAt, completedAt: null },
            userId: 'anonymous',
            userEmail: 'anonymous@event',
            userName: 'NO USER',
            isShareVisible: false,
            isSlideshowEligible: false,
            metadata: {
              consentAuditMissing: true,
              consentAuditMissingAt: completedAt,
              consentExpiredForLackOfConsent: true,
              consentExpiredAt: completedAt,
            },
            updatedAt: completedAt,
          }
        : {
            consentStatus: 'expired',
            consentExpiredAt: completedAt,
            isShareVisible: false,
            isSlideshowEligible: false,
            'metadata.consentExpiredForLackOfConsent': true,
            'metadata.consentExpiredAt': completedAt,
            updatedAt: completedAt,
          };
      const unsetFields: Document = noConsentAudit
        ? {
            imageUrl: '', finalImageUrl: '', originalImageUrl: '', previewImageUrl: '', screenImageUrl: '', screenImageBytes: '',
            deleteUrl: '', imageId: '', imageCopies: '', consentShareOptIn: '',
            photoReview: '', people: '', peopleReview: '', fanmassAnalysisReview: '',
            frameVariant: '', reframe: '', shareToken: '',
            userInfo: '', userInfoDraft: '', consents: '', publicGalleryConsent: '',
            consentExpiresAt: '', consentPendingReason: '',
            reviewHistory: '', rejectReasons: '', reviewNotes: '', reviewedAt: '', reviewedBy: '', approvedAt: '', approvedBy: '',
            'tryOnRequest.sourceImageUrl': '', 'tryOnRequest.sourceDeleteUrl': '',
          }
        : {
            imageUrl: '', finalImageUrl: '', originalImageUrl: '', previewImageUrl: '', screenImageUrl: '',
            deleteUrl: '', imageId: '', imageCopies: '', consentShareOptIn: '', 'photoReview.photoUrl': '',
            people: '', peopleReview: '', fanmassAnalysisReview: '',
            'tryOnRequest.sourceImageUrl': '', 'tryOnRequest.sourceDeleteUrl': '',
            'metadata.consentErasureStartedAt': '',
          };
      await submissions.updateOne(
        eligibleOnly({ _id: submission._id, consentStatus: 'expiring', 'metadata.consentErasureStartedAt': now, ...PRIVACY_ERASURE_ACTIVE_FILTER }),
        {
          $set: setFields,
          $unset: unsetFields,
        },
      );
      if (noConsentAudit) erasedNoConsent += 1;
      deleted += 1;
    } catch (error) {
      console.error(`Unconsented capture cleanup failed for ${String(submission._id)}`, error);
      if (!noConsentAudit) {
        await submissions.updateOne(eligibleOnly({ _id: submission._id, consentStatus: 'expiring', 'metadata.consentErasureStartedAt': now, ...PRIVACY_ERASURE_ACTIVE_FILTER }), { $set: { consentStatus: 'pending', updatedAt: now }, $unset: { 'metadata.consentErasureStartedAt': '' } });
      }
      retried += 1;
    }
  }

  logInfo('privacy.consent_cleanup.run', 'Unconsented capture cleanup run', {
    examined: due.length, deleted, erasedNoIdentity, erasedNoConsent, skippedProtected, retried,
  });
  return apiSuccess({ examined: due.length, deleted, erasedNoIdentity, erasedNoConsent, reconciledLegacyConsent, retried, skippedProtected });
});
