import type { Document } from 'mongodb';

/** Validate every saved audit row before a received photo can enter a protected workflow. */
export function hasVerifiableConsentAudit(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0) return false;
  return value.every((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const record = entry as Record<string, unknown>;
    const accepted = record.accepted === true || (record.accepted === false && record.required === false);
    return typeof record.pageId === 'string'
      && record.pageId.trim().length > 0
      && (record.pageType === 'accept' || record.pageType === 'cta')
      && typeof record.checkboxText === 'string'
      && record.checkboxText.trim().length > 0
      && accepted
      && typeof record.acceptedAt === 'string'
      && Number.isFinite(Date.parse(record.acceptedAt));
  });
}

/** A received status without its timestamped audit is not permission to process. */
export function hasConsentEvidenceForProcessing(submission: Record<string, unknown>): boolean {
  return submission.consentStatus === 'received' && hasVerifiableConsentAudit(submission.consents);
}

/**
 * A separate, explicit rights basis recorded by the service owner for a specific event/photo set.
 * It never mutates or impersonates participant consent. Keep the accepted source and scopes closed.
 */
export const OWNER_MEDIA_USE_SCOPES = [
  'storage', 'admin_review', 'manual_analysis', 'analytics', 'public_gallery', 'public_share', 'slideshow', 'download',
] as const;
export type OwnerMediaUseScope = (typeof OWNER_MEDIA_USE_SCOPES)[number];

export function hasOwnerMediaUseAuthorization(submission: Record<string, unknown>, scope?: OwnerMediaUseScope): boolean {
  const value = submission.mediaUseAuthorization;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const grant = value as Record<string, unknown>;
  if (grant.version !== 1 || grant.source !== 'event_owner_instruction' || grant.status !== 'active') return false;
  if (typeof grant.eventId !== 'string' || !grant.eventId.trim()) return false;
  if (typeof grant.authorizationId !== 'string' || !/^[a-f0-9-]{36}$/i.test(grant.authorizationId)) return false;
  if (typeof grant.grantedAt !== 'string' || !Number.isFinite(Date.parse(grant.grantedAt))) return false;
  if (!Array.isArray(grant.scopes) || !grant.scopes.every((item) => (OWNER_MEDIA_USE_SCOPES as readonly unknown[]).includes(item))) return false;
  return scope ? grant.scopes.includes(scope) : grant.scopes.length > 0;
}

export function hasParticipantConsentOrOwnerMediaUse(submission: Record<string, unknown>, scope: OwnerMediaUseScope): boolean {
  return hasConsentEvidenceForProcessing(submission) || hasOwnerMediaUseAuthorization(submission, scope);
}

/** A durable owner-use grant is separate from and must not be written into the participant's consent audit. */
export function ownerMediaUseMongoFilter(scope: OwnerMediaUseScope, eventId?: string | readonly string[]): Document {
  return {
    'mediaUseAuthorization.version': 1,
    'mediaUseAuthorization.source': 'event_owner_instruction',
    'mediaUseAuthorization.status': 'active',
    'mediaUseAuthorization.authorizationId': { $type: 'string', $ne: '' },
    'mediaUseAuthorization.grantedAt': { $type: 'string', $ne: '' },
    'mediaUseAuthorization.eventId': typeof eventId === 'string'
      ? eventId
      : eventId ? { $in: [...eventId] } : { $type: 'string', $ne: '' },
    'mediaUseAuthorization.scopes': scope,
  };
}

/** Uses that require a valid participant audit or an explicit owner grant for this event. */
export function mediaUseEligibleFilter(scope: OwnerMediaUseScope, eventId?: string): Document {
  return { $or: [CONSENT_ELIGIBLE_FILTER, ownerMediaUseMongoFilter(scope, eventId)] };
}

export const CONSENT_AUDIT_ERASURE_STATUSES = ['received', 'expired'] as const;

/**
 * The owner's opt-in rule (INV-A4, 2026-12-01): every photo taken until 2026-12-01 counts as opt-in. It is never erased by the
 * unconsented-capture cleanup for a missing or unverifiable consent audit or a missing contact, and never marked `expired`.
 * Only an explicit privacy-erasure request (`/api/internal/privacy/*`) still erases such a photo.
 */
export const OPT_IN_CUTOFF_ISO = '2026-12-01T00:00:00.000Z';
const OPT_IN_CUTOFF_MS = Date.parse(OPT_IN_CUTOFF_ISO);

/**
 * Whether a capture was taken before the opt-in cutoff. `createdAt` is an ISO string on new rows and a BSON Date on some older imports
 * and restored rows; a missing or unreadable value counts as pre-cutoff, because keeping a photo is the safe side.
 */
export function isPreCutoffCapture(createdAt: unknown): boolean {
  const ms = typeof createdAt === 'string' ? Date.parse(createdAt) : createdAt instanceof Date ? createdAt.getTime() : Number.NaN;
  return !Number.isFinite(ms) || ms < OPT_IN_CUTOFF_MS;
}

/** A photo the consent cleanup must never claim, erase or expire: taken before the cutoff, or carrying an active owner authorization. */
export function isProtectedFromConsentErasure(submission: Record<string, unknown>): boolean {
  return isPreCutoffCapture(submission.createdAt) || hasOwnerMediaUseAuthorization(submission, 'storage');
}

/**
 * Mongo clause every candidate and claim filter of the consent cleanup carries: taken at or after the cutoff (string or Date
 * `createdAt`; a missing one matches neither branch, so it is kept) AND without an active owner storage authorization.
 * The string comparison selects candidates; `isProtectedFromConsentErasure` in the loop is the authoritative check.
 */
export function erasureEligibleClause(): Document {
  return {
    $and: [
      {
        $or: [
          { createdAt: { $type: 'string', $gte: OPT_IN_CUTOFF_ISO } },
          { createdAt: { $type: 'date', $gte: new Date(OPT_IN_CUTOFF_ISO) } },
        ],
      },
      { $nor: [ownerMediaUseMongoFilter('storage')] },
    ],
  };
}

/** A received or expired legacy status without its proof must be erased, not trusted (only after the opt-in cutoff). */
export function requiresConsentAuditErasure(submission: Record<string, unknown>): boolean {
  return !hasOwnerMediaUseAuthorization(submission, 'storage')
    && !isPreCutoffCapture(submission.createdAt)
    && (CONSENT_AUDIT_ERASURE_STATUSES as readonly unknown[]).includes(submission.consentStatus)
    && !hasVerifiableConsentAudit(submission.consents);
}

/** Mongo check for a structurally usable, timestamped consent audit on every recorded consent row. */
export const CONSENT_AUDIT_VALID_FILTER: Document = {
  $expr: {
    $and: [
      { $isArray: '$consents' },
      { $gt: [{ $size: { $cond: [{ $isArray: '$consents' }, '$consents', []] } }, 0] },
      {
        $allElementsTrue: {
          $map: {
            input: { $cond: [{ $isArray: '$consents' }, '$consents', []] },
            as: 'consent',
            in: {
              $and: [
                { $cond: [{ $eq: [{ $type: '$$consent.pageId' }, 'string'] }, { $ne: [{ $trim: { input: '$$consent.pageId' } }, ''] }, false] },
                { $in: ['$$consent.pageType', ['accept', 'cta']] },
                { $cond: [{ $eq: [{ $type: '$$consent.checkboxText' }, 'string'] }, { $ne: [{ $trim: { input: '$$consent.checkboxText' } }, ''] }, false] },
                {
                  $cond: [
                    { $eq: [{ $type: '$$consent.acceptedAt' }, 'string'] },
                    { $ne: [{ $dateFromString: { dateString: '$$consent.acceptedAt', onError: null, onNull: null } }, null] },
                    false,
                  ],
                },
                {
                  $or: [
                    { $eq: ['$$consent.accepted', true] },
                    { $and: [{ $eq: ['$$consent.accepted', false] }, { $eq: ['$$consent.required', false] }] },
                  ],
                },
              ],
            },
          },
        },
      },
    ],
  },
};

/** Mongo equivalent used by vetting, analytics, and queues. Never infer consent from a status alone. */
export const CONSENT_ELIGIBLE_FILTER: Document = {
  $and: [{ consentStatus: 'received' }, CONSENT_AUDIT_VALID_FILTER],
};

/** Records still eligible for the 24-hour hold/cleanup count; erased records are no longer pending. */
export const CONSENT_PENDING_FILTER: Document = {
  consentStatus: { $in: ['pending', 'expiring'] },
};

/** Captures whose required-consent window elapsed and whose image was erased. */
export const CONSENT_EXPIRED_FILTER: Document = {
  consentStatus: 'expired',
};

/** Legacy or malformed consent state is not proof of consent and remains excluded until verified. */
export const CONSENT_UNKNOWN_FILTER: Document = {
  $or: [
    { consentStatus: { $exists: false } },
    { consentStatus: null },
    { consentStatus: '' },
  ],
};
