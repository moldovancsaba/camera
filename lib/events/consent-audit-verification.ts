/**
 * Whether a submission's saved consent audit is complete AND satisfies its event's required-consent rules today.
 * WHY one place: the unconsented-capture cleanup uses it to turn an unknown status into `received`, and the bulk consent-stamp repair
 * (scripts/repair-bulk-consent-stamp.ts) must reach exactly the same verdict, so neither keeps its own copy.
 */

import type { Db, Document } from 'mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { eventGetsDefaults, type DefaultsRolloutSettings } from '@/lib/admin/defaults-rollout';
import { hasVerifiableConsentAudit } from '@/lib/events/consent-eligibility';
import { missingRequiredConsent } from '@/lib/events/consent-guard';

export type ConsentEventCache = Map<string, { event: Document | null; partner: Document | null }>;

export async function hasVerifiedConsentAudit(
  db: Db,
  submission: Document,
  rollout: DefaultsRolloutSettings,
  eventCache: ConsentEventCache,
): Promise<boolean> {
  if (!hasVerifiableConsentAudit(submission.consents) || typeof submission.eventId !== 'string') return false;

  let config = eventCache.get(submission.eventId);
  if (!config) {
    const event = await db.collection(COLLECTIONS.EVENTS).findOne({ eventId: submission.eventId });
    const partner = event && typeof event.partnerId === 'string'
      ? await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId: event.partnerId })
      : null;
    config = { event, partner };
    eventCache.set(submission.eventId, config);
  }
  const { event, partner } = config;
  if (!event) return false;
  if (typeof event.partnerId === 'string' && !partner) return false;

  return missingRequiredConsent(
    event,
    partner,
    {
      consents: submission.consents,
      shareOptIn: submission.consentShareOptIn,
      publicGalleryConsentVersion: (submission.publicGalleryConsent as Document | null)?.version,
    },
    {
      consentDefault: eventGetsDefaults(event, rollout),
      vettingRequired: (event.photoVetting as Document | undefined)?.required === true,
    },
    true,
  ) === null;
}
