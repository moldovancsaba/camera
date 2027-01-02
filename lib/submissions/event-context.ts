/**
 * The event a photo belongs to, read from the database and never from what the browser says: its id, and the names stored with the photo.
 */
import { ObjectId, type Db } from 'mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import type { GuardEvent } from '@/lib/events/consent-guard';

export type SubmissionEvent = GuardEvent & {
  _id: unknown;
  eventId?: unknown;
  name?: unknown;
  isActive?: unknown;
  partnerId?: unknown;
  partnerName?: unknown;
  galleryConsent?: unknown;
  journeyDefaults?: unknown;
  photoModerationPrecheck?: { enabled?: unknown };
};
export type SubmissionPartner = { name?: unknown; galleryConsent?: unknown; acceptanceOnWhoAreYou?: unknown; consentSettings?: unknown };

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

/** The event behind an id, UUID or short address; null when there is none. */
export async function findSubmissionEvent(db: Db, claimedEventId: unknown): Promise<SubmissionEvent | null> {
  const id = text(claimedEventId)?.trim();
  if (!id) return null;
  const or: Array<Record<string, unknown>> = [{ eventId: id }, { shortUrlSlug: id }];
  if (ObjectId.isValid(id)) or.push({ _id: new ObjectId(id) });
  return (await db.collection(COLLECTIONS.EVENTS).findOne({ $or: or }, {
    projection: { eventId: 1, name: 1, isActive: 1, partnerName: 1, messmassEventId: 1, photoVetting: 1, photoModerationPrecheck: 1, galleryConsent: 1, partnerId: 1, consentSettings: 1, acceptanceOnWhoAreYou: 1, customPages: 1, journeyDefaults: 1, defaultPageOrders: 1, shortUrlSlug: 1, generatedFrameEnabled: 1, frames: 1, frameDesign: 1 },
  })) as SubmissionEvent | null;
}

/** What is stored with the photo. An event from before the UUID existed is known by the id the page used for it. */
export function submissionLabels(event: SubmissionEvent, partner: SubmissionPartner | null, claimedEventId: string) {
  return {
    eventId: text(event.eventId) ?? claimedEventId.trim(),
    eventName: text(event.name),
    partnerId: text(event.partnerId),
    partnerName: text(event.partnerId) ? text(partner?.name) ?? text(event.partnerName) : null,
  };
}
