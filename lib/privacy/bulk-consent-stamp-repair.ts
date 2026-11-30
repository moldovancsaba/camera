/**
 * Undo the bulk consent stamp of 2026-11-21 17:16:59.984 UTC.
 *
 * WHAT happened: a script outside this repo set `consentStatus: 'given'`, `marketingConsent: true` and
 * `optIn: { received: true, recordedAt: '2026-11-21T17:16:59.984Z', ... }` on every submission (and `optIn` on every image), without
 * reading any consent record. Camera never writes `marketingConsent` or `optIn`, and `'given'` is not one of its statuses, so Camera
 * reads every stamped photo as "unknown", and the visibility rule (lib/submissions/visibility.ts) lets an unknown status through.
 *
 * HOW it is undone: only documents carrying that exact timestamp are touched. The status each one had is recovered from what the stamp
 * left alone, with Camera's own rules:
 *   expired  - the lack-of-consent markers the cleanup job writes are still there (consentExpiredAt, metadata.consentExpiredForLackOfConsent,
 *              metadata.consentAuditMissing)
 *   pending  - a consent deadline and its reason are still recorded (consentExpiresAt + consentPendingReason)
 *   received - the saved audit verifies against the event's required consent (lib/events/consent-audit-verification.ts, the same check
 *              the cleanup job uses)
 *   unknown  - none of the above; nothing proves consent. Only with an explicit owner choice: 'pending' saves it the way an upload with an
 *              unverifiable audit is saved (reason 'audit'), so Camera's own cleanup decides; 'skip' leaves it untouched.
 * The two fields Camera never writes (`marketingConsent`, `optIn`) are removed from every repaired document. Nothing is deleted.
 */

import type { Document } from 'mongodb';

export const BULK_CONSENT_STAMP_AT = '2026-11-21T17:16:59.984Z';
export const STAMP_FILTER: Document = { 'optIn.recordedAt': BULK_CONSENT_STAMP_AT };

export type RepairGroup = 'expired' | 'pending' | 'received' | 'unknown';
export type UnknownMode = 'pending' | 'skip';

export function isBulkStamped(doc: Document | null | undefined): boolean {
  return (doc?.optIn as Document | undefined)?.recordedAt === BULK_CONSENT_STAMP_AT;
}

export function classifyStampedSubmission(doc: Document, auditVerified: boolean): RepairGroup {
  const metadata = (doc.metadata ?? {}) as Document;
  if (doc.consentExpiredAt || metadata.consentExpiredForLackOfConsent === true || metadata.consentAuditMissing === true) return 'expired';
  if (doc.consentExpiresAt && doc.consentPendingReason) return 'pending';
  if (auditVerified) return 'received';
  return 'unknown';
}

/** The field-scoped update for one stamped submission, or null when it must be left as it is. */
export function submissionRepairUpdate(group: RepairGroup, unknownMode: UnknownMode, now: Date): Document | null {
  const $unset = { marketingConsent: '', optIn: '' };
  switch (group) {
    case 'expired':
    case 'pending':
    case 'received':
      return { $set: { consentStatus: group, updatedAt: now }, $unset };
    case 'unknown':
      if (unknownMode === 'skip') return null;
      // Same deadline a guest gets for missing required consent (24 h, app/api/submissions/route.ts), then the cleanup applies its rules.
      return {
        $set: {
          consentStatus: 'pending',
          consentPendingReason: 'audit',
          consentExpiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
          isShareVisible: false,
          isSlideshowEligible: false,
          updatedAt: now,
        },
        $unset,
      };
  }
}

export const IMAGE_REPAIR_UPDATE: Document = { $unset: { optIn: '' } };
