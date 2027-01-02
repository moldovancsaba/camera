/**
 * Submissions API
 * 
 * POST: Save photo submission with frame to imgbb and MongoDB
 *       Accepts optional userInfo and consents from custom event pages
 * GET: List user's submissions
 */

import { NextRequest } from 'next/server';
import { ObjectId } from 'mongodb';
import { connectToDatabase } from '@/lib/db/mongodb';
import { deleteImage, uploadImage } from '@/lib/imgbb/upload';
import { del as blobDelete, head as blobHead, put as blobPut } from '@vercel/blob';
import { sanitizeReframeRecord } from '@/lib/camera/reframe';
import { blobStoreHostFromToken, isCaptureOriginalBlobUrl, verifyOriginalImage } from '@/lib/submissions/original-image';
import { fetchImageBuffer } from '@/lib/media/image-buffer';
import { createRequiredOriginalBackups, deleteOriginalBackupCopies, OriginalBackupError } from '@/lib/storage/original-backups';
import { logInfo, logWarn } from '@/lib/observability/logger';
import { checkCaptureSecret, hashCaptureSecret, isWellFormedCaptureSecret } from '@/lib/submissions/capture-secret';
import { dispatchArrivedEmail } from '@/lib/email/triggers';
import { runAfterResponse } from '@/lib/api/run-after-response';
import { deviceMetadataOf } from '@/lib/device/coarse';
import { ensureScreenPicture } from '@/lib/submissions/screen-picture';
import { sanitizeFrameVariant, type RecordedFrameVariant } from '@/lib/frame/capture';
import type { FrameDesign } from '@/lib/frame/context';
import { parseMessageArea } from '@/lib/frame/message-area';
import { chosenFrameIds } from '@/lib/frame/message-frames';
import { photoVettingRequired } from '@/lib/events/photo-vetting';
import { photoModerationPrecheckEnabled } from '@/lib/events/photo-moderation';
import { effectiveGalleryConsent, galleryChoice } from '@/lib/events/gallery-consent';
import { effectiveCheckboxes } from '@/lib/events/checkbox-settings';
import { GALLERY_MISSING_MESSAGE, mayRefuse, missingRequiredConsent } from '@/lib/events/consent-guard';
import { eventGetsDefaults, getDefaultsRollout } from '@/lib/admin/defaults-rollout';
import { guestIdentity, newShareToken, parseImageDataUrl, PENDING_PHOTO_MAX_BYTES, storePendingPhoto } from '@/lib/photo-vetting/pending';
import { pledgeLookupKey } from '@/lib/savetheworld/lookup-key';
import { findSubmissionEvent, submissionLabels, type SubmissionPartner } from '@/lib/submissions/event-context';
import { awaitingGuestContact, finalizedGuestContact, guestEmailOf, incompleteContactErasure } from '@/lib/submissions/guest-contact';
import {
  COLLECTIONS,
  SubmissionMethod,
  SubmissionStatus,
  type UserConsent,
  type Submission,
} from '@/lib/db/schemas';
import {
  withErrorHandler,
  requireAuth,
  optionalAuth,
  parsePaginationParams,
  validateRequiredFields,
  apiSuccess,
  apiCreated,
  apiNotFound,
  apiBadRequest,
  apiError,
  checkRateLimit,
  RATE_LIMITS,
} from '@/lib/api';
import { safeLinkUrl } from '@/lib/events/consent';
import { scheduleCounterSync } from '@/lib/analytics/counters-trigger';
import { PRIVACY_ERASURE_ACTIVE_FILTER } from '@/lib/privacy/erasure';
import type { ImageCopy } from '@/lib/db/schemas';

export const runtime = 'nodejs';
export const maxDuration = 120;

function getSubmissionMongoIdString(id: unknown): string {
  if (typeof id === 'string' && id.trim()) {
    return id.trim();
  }

  if (id && typeof id === 'object' && 'toString' in id && typeof id.toString === 'function') {
    return id.toString();
  }

  return '';
}

/**
 * POST /api/submissions
 * Save a new photo of an event. Without a known event there is no photo (404); a switched-off event takes no new one (409).
 * 
 * Optional event-flow data:
 * - userInfo: {name, email} collected from 'who-are-you' pages
 * - consents: Array of {pageId, pageType, checkboxText, accepted, acceptedAt} from 'accept'/'cta' pages
 */
export const POST = withErrorHandler(async (request: NextRequest) => {
  await checkRateLimit(request, RATE_LIMITS.UPLOAD);

  // Check authentication (optional for event submissions)
  const session = await optionalAuth();

    // Parse request body
    const body = await request.json();
    const promptFields = ['prompt', 'promptSnapshot', 'promptOverride', 'positivePrompt', 'negativePrompt'];
    if (promptFields.some((key) => Object.prototype.hasOwnProperty.call(body, key))) {
      throw apiBadRequest('Prompt fields are managed by Camera operators and are not accepted on guest submissions');
    }
    const { 
      imageData, 
      frameId, 
      // Which event the photo is for. The names and the partner an open page may also send are not used: they come from the event.
      eventId: claimedEventId,
      eventName: claimedEventName,
      partnerId: claimedPartnerId,
      partnerName: claimedPartnerName,
      imageWidth, 
      imageHeight,
      // The pure full-frame camera image the browser uploaded straight to Blob (camera#210), its
      // size, and how it was framed. Verified below; absent for older clients.
      originalImageUrl: claimedOriginalUrl,
      originalImageWidth,
      originalImageHeight,
      captureId: claimedCaptureId,
      // The browser's capture secret (P0-30): only its hash is stored; never returned.
      captureSecret: claimedCaptureSecret,
      reframe: claimedReframe,
      // The message and image of the generated default frame the photo used (camera#236); checked below.
      frameVariant: claimedFrameVariant,
      // Custom page data
      userInfo,
      consents,
      // Public pledge-wall share choice from the capture flow. The capture UI's checkbox
      // defaults to checked (d9488b5); a request that omits shareOptIn stores false.
      // POST /api/internal/savetheworld/events/[eventId]/publish-selfies can later set
      // isShareVisible true in bulk for an event. Only meaningful for plain ('original')
      // captures.
      shareOptIn,
      // The version of the sentence the user ticked when the event asks for the permission to show the photo in the public gallery (issue 554, lib/events/gallery-consent.ts).
      publicGalleryConsentVersion,
      sourceSlug: claimedSourceSlug,
    } = body;

  // frameId can be null if the event has no frames
  if (!imageData) {
    throw apiBadRequest('Image data is required');
  }
  const photo = parseImageDataUrl(imageData);
  if (!photo) {
    throw apiBadRequest('The photo must be a JPEG, PNG or WebP image');
  }
  if (Buffer.byteLength(photo.base64, 'base64') > PENDING_PHOTO_MAX_BYTES) {
    throw apiError('The photo is too large', 413);
  }

  // Every photo belongs to an event. What applies to it (photo vetting, camera#266, consent, names) is read from the event, never from the client.
  const db = await connectToDatabase();
  const vettingEvent = await findSubmissionEvent(db, claimedEventId);
  if (!vettingEvent) {
    logWarn('submissions.rejected_no_event', 'A photo without a known event was refused', { reason: 'missing' });
    throw apiNotFound('Event');
  }
  if (typeof claimedCaptureId !== 'string' || !/^[a-f0-9]{24}$/i.test(claimedCaptureId)) {
    throw apiBadRequest('The original photo capture id is missing or invalid. Please retry the photo.');
  }
  if (claimedCaptureSecret !== undefined && !isWellFormedCaptureSecret(claimedCaptureSecret)) {
    throw apiBadRequest('Invalid capture secret');
  }
  const captureSubmissionId = new ObjectId(claimedCaptureId);
  // For the person who took the photo: with this key their thank-you link opens it on savetheworld. None without a signing key; the photo saves all the same.
  const pledgeKey = pledgeLookupKey(captureSubmissionId.toHexString());
  const lookup = pledgeKey ? { pledgeLookupKey: pledgeKey } : {};
  const vetted = photoVettingRequired(vettingEvent);
  // Source attribution is accepted only when it names a real tracked link for this event (or its own short address).
  // The raw query string is never stored as a label or analytics key.
  let sourceLinkSlug: string | null = null;
  if (typeof claimedSourceSlug === 'string' && /^[a-z0-9-]{1,32}$/.test(claimedSourceSlug)) {
    const sourceLink = await db.collection(COLLECTIONS.SHORT_LINKS).findOne({ slug: claimedSourceSlug, eventId: String(vettingEvent._id) }, { projection: { _id: 1 } });
    const isOwnShortLink = (vettingEvent as { shortUrlSlug?: unknown }).shortUrlSlug === claimedSourceSlug;
    if (sourceLink || isOwnShortLink) sourceLinkSlug = claimedSourceSlug;
  }
  // The partner's defaults for the public gallery permission and the other checkbox settings (issues 554 and 558): read from the event's partner, never from what the page says it asked.
  const settingsPartner =
    typeof vettingEvent.partnerId === 'string' && vettingEvent.partnerId
      ? ((await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId: vettingEvent.partnerId }, { projection: { name: 1, galleryConsent: 1, acceptanceOnWhoAreYou: 1, consentSettings: 1 } })) as SubmissionPartner | null)
      : null;
  const labels = submissionLabels(vettingEvent, settingsPartner, String(claimedEventId));
  const { eventId } = labels;
  if ((claimedEventName && claimedEventName !== labels.eventName) || (claimedPartnerId && claimedPartnerId !== labels.partnerId) || (claimedPartnerName && claimedPartnerName !== labels.partnerName)) {
    logWarn('submissions.client_labels_ignored', 'The names sent with a photo differ from its event and were not used', { eventRef: eventId.slice(-8) });
  }
  // Whether the event asks for the user's own permission to show the photo in the public gallery (issue 554): from the event's setting and its partner's, never from what the page says it asked.
  const gallerySetting = effectiveGalleryConsent(vettingEvent, settingsPartner);
  const galleryRequired = effectiveCheckboxes(vettingEvent, settingsPartner).gallery.checked;

  // Required consent no longer blocks the established upload. Keep the check as a retention signal:
  // the photo stays private while consent is missing and is deleted after 24 hours if none arrives.
  let consentRefusal: string | null = null;
  if (mayRefuse(vettingEvent, settingsPartner)) {
    consentRefusal = missingRequiredConsent(
      vettingEvent,
      settingsPartner,
      { consents: Array.isArray(consents) ? consents : [], shareOptIn, publicGalleryConsentVersion },
      { consentDefault: eventGetsDefaults(vettingEvent, await getDefaultsRollout(db)), vettingRequired: vetted },
    );
  }

    // Every event capture needs the untouched source: vetting and Fanmass use
    // this asset, while the chosen crop is only used to compose the final image.
    const originalCheck = await verifyOriginalImage({
          url: claimedOriginalUrl,
          width: originalImageWidth,
          height: originalImageHeight,
          eventId,
          storeHost: blobStoreHostFromToken(process.env.BLOB_READ_WRITE_TOKEN),
          head: async (url) => {
            const found = await blobHead(url);
            return { size: found.size, contentType: found.contentType };
          },
        });
    if (originalCheck.kind === 'none') {
      throw apiBadRequest('The original photo is missing. Please take the photo again.');
    }
    if (originalCheck.kind === 'invalid') {
      throw apiBadRequest(originalCheck.reason);
    }
    if (originalCheck.kind === 'unverified') {
      logWarn('submissions.original_unverified', 'The claimed original image could not be confirmed; the submission was rejected for retry', {
        eventId,
      });
      throw apiBadRequest('The original photo could not be verified. Please retry the photo.');
    }
    const verifiedOriginal = originalCheck.kind === 'ok' ? originalCheck.original : null;
    if (verifiedOriginal && !isCaptureOriginalBlobUrl(verifiedOriginal.url, {
      eventId,
      captureId: claimedCaptureId,
      storeHost: blobStoreHostFromToken(process.env.BLOB_READ_WRITE_TOKEN),
    })) {
      throw apiBadRequest('The original photo does not match this capture. Please take the photo again.');
    }

    if (verifiedOriginal) {
      const priorSubmission = await db.collection(COLLECTIONS.SUBMISSIONS).findOne({ _id: captureSubmissionId });
      if (priorSubmission) {
        if (priorSubmission.eventId !== eventId || priorSubmission.originalImageUrl !== verifiedOriginal.url) {
          throw apiBadRequest('This capture id is already assigned to another photo. Please take the photo again.');
        }
        // Release A (P0-30): the retry is accepted as before; the outcome is only recorded.
        logInfo('submissions.capture_secret_check', 'Capture secret checked (not enforced)', {
          action: 'post_retry',
          outcome: checkCaptureSecret(priorSubmission.captureSecretHash, claimedCaptureSecret),
        });
        const pending = priorSubmission.reviewStatus === 'pending_review';
        return apiCreated({
          ...lookup,
          submission: pending
            ? { _id: priorSubmission._id, reviewStatus: 'pending_review', metadata: { emailSent: false } }
            : { _id: priorSubmission._id, imageUrl: priorSubmission.imageUrl, finalImageUrl: priorSubmission.finalImageUrl, reviewStatus: priorSubmission.reviewStatus },
          pending,
        });
      }
    }

    // Only a new photo needs the event to be open: one that is already saved was answered above, whatever happened to the event since.
    if (vettingEvent.isActive === false) {
      logWarn('submissions.rejected_no_event', 'A photo for an event that is switched off was refused', { reason: 'inactive' });
      throw apiError('This event is not taking photos right now', 409);
    }

    // A distinct original always comes with the record of how it was framed, and nothing else
    // does: the record is what marks the original as private (lib/submissions/public-image.ts).
    const reframeRecord = verifiedOriginal ? sanitizeReframeRecord(claimedReframe) : null;
    if (verifiedOriginal && !reframeRecord) {
      throw apiBadRequest('The reframe record for the original image is missing or invalid');
    }

    const uploadResult = vetted
      ? null
      : await uploadImage(photo.base64, {
          name: `submission-${Date.now()}`,
        });

    // Get frame details from database (using frameId UUID)
    // Frame is optional - events with 0 frames submit frameId=null
    let frame = null;
    
    if (frameId) {
      frame = await db.collection('frames').findOne({ frameId });
      if (!frame) {
        throw apiNotFound('Frame');
      }
    }

    // The generated default layout is opt-in, but assigned message-frame compositions are usable independently.
    // Store only an image that is still part of this event's current frame design and assignment.
    let frameVariant: RecordedFrameVariant | null = null;
    if (!frame && claimedFrameVariant !== undefined && claimedFrameVariant !== null) {
      const claim = sanitizeFrameVariant(claimedFrameVariant, blobStoreHostFromToken(process.env.BLOB_READ_WRITE_TOKEN));
      const frameEvent = vettingEvent as typeof vettingEvent & {
        generatedFrameEnabled?: unknown;
        frames?: Array<{ frameId?: unknown; isActive?: unknown }>;
        frameDesign?: {
          messages?: string[];
          messageFrames?: Record<string, string | string[]>;
          variants?: Array<{ index?: number | null; message?: string | null; imageUrl?: string; frameId?: string }>;
        };
      };
      if (claim) {
        const design = frameEvent.frameDesign;
        const stored = design?.variants?.find((variant) =>
          variant.imageUrl === claim.imageUrl && variant.index === claim.index && variant.message === claim.message,
        );
        if (stored) {
          const activeAssignments = (frameEvent.frames ?? []).filter((assignment) => assignment.isActive === true && typeof assignment.frameId === 'string');
          const assignedIds = [...new Set(activeAssignments.map((candidate) => String(candidate.frameId)))];
          const frameDocs = assignedIds.length > 0
            ? await db.collection(COLLECTIONS.FRAMES).find({ frameId: { $in: assignedIds } }).toArray()
            : [];
          const frameById = new Map(frameDocs.map((document) => [String(document.frameId), document]));
          const hasActiveCompleteFrame = activeAssignments.some((candidate) => {
            const candidateDoc = frameById.get(String(candidate.frameId));
            return !candidateDoc || (candidateDoc.isActive !== false && parseMessageArea(candidateDoc.messageArea) === null);
          });
          if (stored.frameId) {
            const assignment = activeAssignments.find((candidate) => candidate.frameId === stored.frameId);
            const frameDoc = frameById.get(String(stored.frameId));
            const activeCarrier = assignment && frameDoc && frameDoc.isActive !== false && typeof frameDoc.imageUrl === 'string' && Boolean(frameDoc.imageUrl) && parseMessageArea(frameDoc.messageArea) !== null;
            const isMapped = Boolean(design) && chosenFrameIds(design as FrameDesign, claim.index).includes(stored.frameId);
            if (activeCarrier && !hasActiveCompleteFrame && isMapped) frameVariant = claim;
          } else if (frameEvent.generatedFrameEnabled === true && !hasActiveCompleteFrame) {
            frameVariant = claim;
          }
        }
      }
      if (!frameVariant) {
        logWarn('submissions.frame_variant_dropped', 'The claimed frame composition is not current or enabled; saving without it', {
          eventId,
        });
      }
    }

    // Validate userInfo if provided
    // If userInfo is provided from 'who-are-you' page, validate structure
    let validatedUserInfo = undefined;
    if (userInfo) {
      const email = guestEmailOf(userInfo.email);
      if (typeof userInfo.name !== 'string' || !userInfo.name.trim() || !email) throw apiBadRequest('userInfo must include a name and valid e-mail address');
      validatedUserInfo = {
        name: userInfo.name.trim(),
        email,
        collectedAt: new Date().toISOString(),
      };
    }

    // Validate consents if provided
    // Each consent must have: pageId, pageType, checkboxText, accepted, acceptedAt
    const validatedConsents: UserConsent[] = [];
    if (consents && Array.isArray(consents)) {
      for (const consent of consents) {
        validateRequiredFields(consent, ['pageId', 'pageType', 'checkboxText', 'accepted']);
        
        if (consent.pageType !== 'accept' && consent.pageType !== 'cta') {
          throw apiBadRequest('consent pageType must be "accept" or "cta"');
        }
        
        // A record says "not ticked" only for an optional checkbox that was shown and left unticked (issue 558): it says so itself with required=false. Every other record is a ticked box, as it always was.
        const optional = consent.required === false;
        if (consent.accepted !== true && !(optional && consent.accepted === false)) {
          throw apiBadRequest('All consents must have accepted=true');
        }

        validatedConsents.push({
          pageId: String(consent.pageId),
          pageType: consent.pageType,
          checkboxText: String(consent.checkboxText),
          ...(consent.kind === 'terms' || consent.kind === 'cookies' || consent.kind === 'privacy' || consent.kind === 'marketing' ? { kind: consent.kind } : {}),
          ...(safeLinkUrl(consent.linkUrl) ? { linkUrl: safeLinkUrl(consent.linkUrl) } : {}),
          ...(typeof consent.shownText === 'string' && consent.shownText.trim() ? { shownText: consent.shownText.trim().slice(0, 600) } : {}),
          accepted: consent.accepted === true,
          acceptedAt:
            typeof consent.acceptedAt === 'string' && consent.acceptedAt.trim()
              ? consent.acceptedAt
              : new Date().toISOString(),
          ...(optional ? { required: false as const } : {}),
        });
      }
    }

    // A successful status without a saved, timestamped consent record is not
    // auditable. Keep it private and make it immediately due for the erasure
    // job; only an explicit, recorded consent-pending state gets the 24-hour hold.
    if (!consentRefusal && validatedConsents.length === 0) {
      consentRefusal = 'consent-audit-missing';
    }

    // A vetted event needs to know who the guest is (the approval email goes there) and keeps the plain photo privately.
    const createdAt = new Date().toISOString();
    const consentExpiresAt = consentRefusal === 'consent-audit-missing'
      ? createdAt
      : consentRefusal ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null;
    // A capture can arrive before the guest completes login or the Who-are-you
    // step. Persist it privately for 24 hours so a reload can resume, then erase
    // it if no actual identity is attached. This is independent of consent and
    // is never a Fanmass/analytics eligibility signal.
    const contactCandidate = guestIdentity(validatedUserInfo, session);
    // A login id without an address cannot receive a decision e-mail and is not a
    // finalized contact. Keep that photo private under the same 24-hour erasure rule.
    const hasFinalizedContact = contactCandidate !== null;
    const retention = incompleteContactErasure(createdAt);
    const guestContact = contactCandidate
      ? finalizedGuestContact({
          name: contactCandidate.name ?? validatedUserInfo?.name ?? '',
          email: contactCandidate.email,
          source: validatedUserInfo?.email ? 'typed_email' : 'social_login',
          at: createdAt,
        })
      : awaitingGuestContact(createdAt);
    // Snapshot the event's precheck choice when this private pending photo is saved. Consent/contact holds may
    // finish later in the capture journey, so the durable intent can wait on the submission; the worker itself
    // rechecks the consent audit, finalized contact, retention fence, and pending-vetting state before any send.
    const moderationPrecheckRequested = vetted
      && photoModerationPrecheckEnabled(vettingEvent)
      && Boolean(vettingEvent._id);
    // What the request and the event's setting make of the public gallery choice: `shareOptIn` (eligible for the wall) and the evidence of a ticked box.
    const wall = galleryChoice(gallerySetting, { shareOptIn, publicGalleryConsentVersion }, createdAt, galleryRequired);
    let identity: ReturnType<typeof guestIdentity> = null;
    let pendingPhoto: Awaited<ReturnType<typeof storePendingPhoto>> | null = null;
    if (vetted) {
      identity = contactCandidate;
      try {
        pendingPhoto = await storePendingPhoto(imageData, String(vettingEvent._id), { put: (pathname, body, options) => blobPut(pathname, body, options) });
      } catch (storeError) {
        throw apiBadRequest(storeError instanceof Error ? storeError.message : 'The photo could not be stored');
      }
    }
    const queueModerationPrecheck = moderationPrecheckRequested && typeof pendingPhoto?.url === 'string';

    // Save submission to database
    const submission = {
      _id: captureSubmissionId,
      submissionId: `submission_${Date.now()}`,
      // SHA-256 of the capture secret (P0-30); the secret itself is never stored, and the hash is never returned.
      ...(typeof claimedCaptureSecret === 'string' ? { captureSecretHash: hashCaptureSecret(claimedCaptureSecret) } : {}),
      userId: session?.user?.id || 'anonymous',
      // Keep the guest-provided contact on the legacy top-level fields too. Admin queues
      // and older email integrations still read these fields; writing only userInfo.email
      // made real guest addresses appear as anonymous@event.
      userEmail: guestContact.email ?? 'anonymous@event',
      userName: guestContact.name || session?.user?.name || session?.user?.email || (session?.user?.id ? 'REGISTERED USER' : 'NO USER'),
      guestContact,
      // Frame data (null if no frame assigned to event)
      frameId: frame?.frameId || null,
      frameName: frame?.name || null,
      frameCategory: frame?.category || null,
      // Which generated-frame image (and message) this photo used (camera#236)
      ...(frameVariant ? { frameVariant } : {}),
      // Partner/Event context (for gallery filtering)
      ...labels,
      // Normalize for slideshow + queries: always mirror event UUID into eventIds
      eventIds: [eventId],
      // A pending photo has no public picture: the composite is made at approval (camera#266).
      ...(uploadResult
        ? {
            imageUrl: uploadResult.imageUrl,
            // The full-frame original when the browser uploaded one (private; never in a public response),
            // otherwise the composite as before.
            originalImageUrl: verifiedOriginal?.url ?? uploadResult.imageUrl,
            finalImageUrl: uploadResult.imageUrl,
            ...(verifiedOriginal && reframeRecord ? { reframe: reframeRecord } : {}),
            deleteUrl: uploadResult.deleteUrl,
            imageId: uploadResult.imageId,
            fileSize: uploadResult.fileSize,
            mimeType: uploadResult.mimeType,
          }
        : {
            ...(verifiedOriginal ? { originalImageUrl: verifiedOriginal.url, reframe: reframeRecord } : {}),
            fileSize: pendingPhoto?.size ?? null,
            mimeType: pendingPhoto?.mime ?? null,
            reviewStatus: 'pending_review',
            photoReview: {
              photoUrl: pendingPhoto?.url ?? '',
              photoSize: pendingPhoto?.size ?? 0,
              photoMime: pendingPhoto?.mime ?? 'image/jpeg',
              shareOptIn: wall.shareOptIn,
              submittedAt: createdAt,
            },
            ...(queueModerationPrecheck ? {
              moderationPrecheck: {
                enabledAtCapture: true as const,
                status: 'queued' as const,
                photoUrl: pendingPhoto!.url,
                eventMongoId: String(vettingEvent._id),
                queuedAt: createdAt,
                attempts: 0,
                generation: 1,
              },
            } : {}),
            shareToken: newShareToken(),
            reviewHistory: [],
          }),
      submissionKind: 'original',
      // Public pledge-wall visibility: true only when shareOptIn === true in the request
      // (the capture UI's checkbox defaults to checked); false otherwise. May later be
      // bulk-set to true by publish-selfies (see the shareOptIn note above).
      isShareVisible: vetted || consentRefusal || !hasFinalizedContact ? false : wall.shareOptIn,
      // Explicitly persist a successful consent path. Downstream consumers must
      // never guess that a missing status means the user accepted.
      consentStatus: consentRefusal ? 'pending' : 'received',
      ...(consentRefusal ? { consentShareOptIn: wall.shareOptIn } : {}),
      ...(consentRefusal ? {
        consentExpiresAt,
        consentPendingReason: consentRefusal === GALLERY_MISSING_MESSAGE
          ? 'gallery'
          : consentRefusal === 'consent-audit-missing'
            ? 'audit'
            : 'acceptance',
      } : {}),
      ...(!hasFinalizedContact ? { retentionStatus: retention.status, retentionExpiresAt: retention.retentionExpiresAt } : {}),
      ...(wall.consent ? { publicGalleryConsent: wall.consent } : {}),
      // User info from onboarding pages (a social login gives the email without the page)
      ...(validatedUserInfo
        ? { userInfo: validatedUserInfo }
        : vetted && identity
          ? { userInfo: { name: identity.name ?? '', email: identity.email, collectedAt: createdAt } }
          : {}),
      // Consent records from accept/CTA pages
      consents: validatedConsents,
      method: SubmissionMethod.CAMERA_CAPTURE,
      status: SubmissionStatus.COMPLETED,
      metadata: {
        // Only a coarse device (decision 243, issue 521): the class and the browser family, made from the user agent, which is not kept; and no IP address. Photos taken before this change still hold both; the
        // Analytics Devices figure reads the class, else classifies the stored string (lib/analytics/facts.ts).
        ...deviceMetadataOf(request.headers.get('user-agent')),
        ...(sourceLinkSlug ? { sourceLinkSlug } : {}),
        originalWidth: verifiedOriginal?.width ?? (imageWidth || frame?.width || 1920),
        originalHeight: verifiedOriginal?.height ?? (imageHeight || frame?.height || 1080),
        originalFileSize: verifiedOriginal?.fileSize ?? (uploadResult?.fileSize || pendingPhoto?.size || 0),
        originalMimeType: verifiedOriginal?.mimeType ?? (uploadResult?.mimeType || pendingPhoto?.mime || 'image/png'),
        finalFileSize: uploadResult?.fileSize ?? pendingPhoto?.size,
        // Image dimensions for slideshow aspect ratio detection (default 16:9 if no frame)
        finalWidth: imageWidth || frame?.width || 1920,
        finalHeight: imageHeight || frame?.height || 1080,
        emailSent: false,
        compositionEngine: vetted ? 'camera_capture_pending' : 'camera_capture',
        identityStatus: session?.user?.id && session.user.id !== 'anonymous'
          ? 'REGISTERED'
          : validatedUserInfo?.email
            ? 'EMAIL'
            : 'NO USER',
      },
      shareCount: 0,
      downloadCount: 0,
      isArchived: false,
      hiddenFromPartner: false,
      hiddenFromEvents: [],
      createdAt,
      updatedAt: createdAt,
    } as unknown as Submission;

    // A Vercel Blob callback normally completes the two required mirrors before
    // the guest submits. This guarded fallback handles older open pages and a
    // callback that has not yet created its manifest; it never accepts a partial
    // set of copies. A live callback owns the `replicating` lease, so this request
    // asks the guest to retry instead of creating a second ImgBB object.
    if (verifiedOriginal) {
      const assets = db.collection(COLLECTIONS.ORIGINAL_ASSETS);
      const backupStartedAt = new Date().toISOString();
      const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      let asset = await assets.findOne({ _id: captureSubmissionId });
      if (asset && (asset.eventId !== eventId || asset.url !== verifiedOriginal.url)) {
        throw apiBadRequest('This capture id is already assigned to another original photo. Please take the photo again.');
      }
      if (!asset) {
        try {
          await assets.updateOne(
            { _id: captureSubmissionId },
            { $setOnInsert: { eventId, url: verifiedOriginal.url, state: 'ready', copies: [], expiresAt: expiry, createdAt: backupStartedAt, updatedAt: backupStartedAt } },
            { upsert: true },
          );
        } catch (error) {
          const code = error && typeof error === 'object' ? (error as { code?: unknown }).code : null;
          if (code !== 11000) throw error;
        }
        asset = await assets.findOne({ _id: captureSubmissionId });
        if (asset && (asset.eventId !== eventId || asset.url !== verifiedOriginal.url)) {
          throw apiBadRequest('This capture id is already assigned to another original photo. Please take the photo again.');
        }
      }
      if (!asset) return apiError('The original photo backup could not be confirmed. Please retry in a few seconds.', 503);
      const complete = (copies: unknown): copies is ImageCopy[] => Array.isArray(copies)
        && copies.length === 3
        && ['blob', 'r2', 'imgbb'].every((store) => copies.some((copy) => copy.role === 'original' && copy.store === store && copy.state === 'verified' && copy.bytes === verifiedOriginal.fileSize));
      if (asset.expiresAt && String(asset.expiresAt) <= backupStartedAt && asset.state !== 'attached') {
        return apiError('This photo capture has expired. Please take the photo again.', 410);
      }
      if (!complete(asset?.copies)) {
        const startedAt = typeof asset?.startedAt === 'string' ? Date.parse(asset.startedAt) : 0;
        const leaseIsLive = asset?.state === 'replicating' && Number.isFinite(startedAt) && Date.now() - startedAt < 150_000;
        if (asset?.state === 'cleanup_in_progress' || leaseIsLive) {
          return apiError('Photo backup is still being verified. Please retry in a few seconds.', 503);
        }
        const claimed = await assets.updateOne(
          {
            _id: captureSubmissionId,
            eventId,
            url: verifiedOriginal.url,
            $or: [
              { state: { $in: ['ready', 'failed', 'cleanup_failed', 'verified', 'attached'] } },
              { state: 'replicating', startedAt: { $lte: new Date(Date.now() - 150_000).toISOString() } },
            ],
          },
          { $set: { state: 'replicating', startedAt: backupStartedAt, expiresAt: expiry, updatedAt: backupStartedAt } },
        );
        if (claimed.modifiedCount !== 1) {
          asset = await assets.findOne({ _id: captureSubmissionId, eventId, url: verifiedOriginal.url });
          if (!complete(asset?.copies)) {
            return apiError('Photo backup is still being verified. Please retry in a few seconds.', 503);
          }
        } else {
          try {
            const priorCopies = Array.isArray(asset.copies) ? asset.copies as ImageCopy[] : [];
            if (priorCopies.length > 0) {
              try {
                await deleteOriginalBackupCopies(priorCopies);
              } catch (error) {
                const cleanupAt = new Date().toISOString();
                await assets.updateOne(
                  { _id: captureSubmissionId, state: 'replicating', startedAt: backupStartedAt },
                  { $set: { state: 'cleanup_failed', copies: priorCopies, nextCleanupAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(), lastError: error instanceof Error ? error.name : 'cleanup_failed', updatedAt: cleanupAt }, $unset: { startedAt: '' } },
                );
                return apiError('A previous photo backup is still being cleaned up. Please retry in a few seconds.', 503);
              }
              await assets.updateOne(
                { _id: captureSubmissionId, state: 'replicating', startedAt: backupStartedAt },
                { $set: { copies: [], updatedAt: new Date().toISOString() } },
              );
            }
            const sourceBytes = await fetchImageBuffer(verifiedOriginal.url);
            if (sourceBytes.byteLength !== verifiedOriginal.fileSize) throw new Error('Blob original size changed before replication');
            const copies = await createRequiredOriginalBackups({
              eventId,
              submissionId: captureSubmissionId.toHexString(),
              sourceUrl: verifiedOriginal.url,
              bytes: sourceBytes,
              now: backupStartedAt,
            });
            await assets.updateOne(
              { _id: captureSubmissionId, eventId, url: verifiedOriginal.url, state: 'replicating', startedAt: backupStartedAt },
              { $set: { state: 'verified', bytes: sourceBytes.byteLength, copies, verifiedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, $unset: { startedAt: '' } },
            );
            submission.imageCopies = copies;
          } catch (error) {
            const pendingCopies = error instanceof OriginalBackupError ? error.cleanupPendingCopies : [];
            const failureAt = new Date().toISOString();
            await assets.updateOne(
              { _id: captureSubmissionId, state: 'replicating', startedAt: backupStartedAt },
              {
                $set: {
                  state: pendingCopies.length ? 'cleanup_failed' : 'failed',
                  bytes: verifiedOriginal.fileSize,
                  copies: pendingCopies,
                  expiresAt: expiry,
                  ...(pendingCopies.length ? { nextCleanupAt: new Date(Date.now() + 15 * 60 * 1000).toISOString() } : {}),
                  lastError: error instanceof Error ? error.name : 'unknown_storage_failure',
                  updatedAt: failureAt,
                },
                $unset: { startedAt: '' },
              },
            );
            const cleanup = await Promise.allSettled([
              ...(uploadResult ? [blobDelete(uploadResult.imageUrl)] : []),
              ...(uploadResult?.deleteUrl ? [deleteImage(uploadResult.deleteUrl, uploadResult.imageUrl)] : []),
              ...(pendingPhoto?.url ? [blobDelete(pendingPhoto.url)] : []),
            ]);
            cleanup.forEach((result, index) => {
              if (result.status === 'rejected') logWarn('submission.partial_upload_cleanup_failed', 'A temporary photo copy could not be removed after required original replication failed', { eventId, submissionRef: captureSubmissionId.toHexString().slice(-8), copyIndex: index });
            });
            logWarn('submission.original_replication_failed', 'The event photo was not accepted because its required original copies could not be verified', {
              eventId,
              submissionRef: captureSubmissionId.toHexString().slice(-8),
              failedStores: error instanceof OriginalBackupError ? error.failedStores : [],
              error: error instanceof Error ? error.name : 'unknown_storage_failure',
            });
            return apiError('Photo storage is temporarily unavailable. Please try again.', 503);
          }
        }
      }
      const verifiedAsset = await assets.findOne({
        _id: captureSubmissionId,
        eventId,
        url: verifiedOriginal.url,
        state: { $in: ['verified', 'attached'] },
      }, { projection: { copies: 1 } });
      if (complete(verifiedAsset?.copies)) submission.imageCopies = verifiedAsset.copies;
      else return apiError('The original photo copies have not all been verified. Please retry.', 503);
    }

    const result = await db.collection('submissions').insertOne(submission);
    const submissionId = getSubmissionMongoIdString(result.insertedId);
    if (verifiedOriginal) {
      await db.collection(COLLECTIONS.ORIGINAL_ASSETS).updateOne(
        { _id: captureSubmissionId, eventId, url: verifiedOriginal.url, state: 'verified' },
        { $set: { state: 'attached', submissionId, attachedAt: createdAt, updatedAt: createdAt }, $unset: { expiresAt: '' } },
      );
    }
    scheduleCounterSync(db, vettingEvent as unknown as Record<string, unknown>);

    // The "arrived" e-mail (epic 463), when the event has it on and the user's address is already known: after the answer is sent, so it never slows the photo. Without an address yet
    // the finalize call sends it once the contact is saved.
    runAfterResponse(async () => {
      try {
        const active = await db.collection(COLLECTIONS.SUBMISSIONS).findOne(
          { _id: result.insertedId, ...PRIVACY_ERASURE_ACTIVE_FILTER },
          { projection: { _id: 1 } },
        );
        if (!active) return;
        const arrived = await dispatchArrivedEmail(db, { ...submission, _id: result.insertedId });
        if (arrived && Object.keys(arrived.metadataPatch).length > 0) await db.collection(COLLECTIONS.SUBMISSIONS).updateOne({ _id: result.insertedId, ...PRIVACY_ERASURE_ACTIVE_FILTER }, { $set: arrived.metadataPatch });
      } catch (error) {
        logWarn('submission.arrived_email_failed', 'The arrived e-mail could not be sent', { submissionId, error: error instanceof Error ? error.message : String(error) });
      }
    });

    // A photo that is public at once (an event without photo approval) gets its screen-sized picture for the giant screen after the answer (camera#476, S7);
    // a pending one gets it when it is approved.
    if (!vetted && typeof submission.imageUrl === 'string') {
      runAfterResponse(async () => {
        await ensureScreenPicture(db, { _id: result.insertedId, imageUrl: submission.imageUrl, finalImageUrl: submission.finalImageUrl });
      });
    }

    // A pending photo answers with what the waiting screen needs and nothing public: no picture, no share link (camera#266).
    if (vetted) {
      return apiCreated({
        ...lookup,
        submission: { _id: result.insertedId, reviewStatus: 'pending_review', metadata: { emailSent: false } },
        pending: true,
      });
    }
    const createdSubmission = {
      _id: result.insertedId,
      ...submission,
    };
    // `imageCopies` contains private R2 object paths and ImgBB deletion links.
    // Keep them in Mongo for erasure and operations, never return them to a browser.
    const clientSafeSubmission: Record<string, unknown> = { ...createdSubmission };
    delete clientSafeSubmission.imageCopies;
    delete clientSafeSubmission.captureSecretHash;

    return apiCreated({ ...lookup, submission: clientSafeSubmission });
});

/**
 * GET /api/submissions
 * Get user's submissions with pagination
 */
export const GET = withErrorHandler(async (request: NextRequest) => {
  // Check authentication
  const session = await requireAuth();

  const { searchParams } = request.nextUrl;
  const { page, limit } = parsePaginationParams(searchParams);

    const db = await connectToDatabase();

    // Get total count
    const total = await db
      .collection('submissions')
      .countDocuments({ $and: [{ userId: session.user.id }, PRIVACY_ERASURE_ACTIVE_FILTER] });

    // Get paginated results
    const submissions = await db
      .collection('submissions')
      .find({ $and: [{ userId: session.user.id }, PRIVACY_ERASURE_ACTIVE_FILTER] })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();

  return apiSuccess({
    // The browser needs the picture and submission state, never provider object
    // keys or ImgBB deletion links held by the private copy manifest.
    submissions: submissions.map((submission) => {
      const clientSafeSubmission = { ...submission };
      delete clientSafeSubmission.imageCopies;
      delete clientSafeSubmission.captureSecretHash;
      return clientSafeSubmission;
    }),
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});
