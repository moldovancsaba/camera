/**
 * What the capture page gets about an event: these fields and nothing else. The answer to anyone without access to the event is built
 * from this list, so a field added to the stored event is not sent until someone adds it here because the capture page reads it.
 */
export const GUEST_EVENT_FIELDS = [
  '_id', 'eventId', 'name', 'partnerId', 'partnerName', 'eventDate', 'location',
  'customPages', 'journeyContext', 'journeyTest', 'journeyRecording', 'tourEnabled', 'acceptanceOnWhoAreYou',
  'logoUrl', 'showLogo', 'brandColor', 'brandBorderColor', 'visualSettings', 'welcomeScreen',
  'frames', 'generatedFrame', 'frameSelection', 'frameMessageSelectionDisplay', 'frameSelectionTiles',
  'photoVettingRequired', 'welcomeEmailEnabled',
  'effectiveGalleryConsent', 'effectiveGalleryRequired', 'effectiveAcceptanceRequired', 'effectiveCameraMode',
] as const;

const GUEST_FRAME_FIELDS = ['frameId', 'isActive', 'frameDetails'] as const;

type GuestEventField = (typeof GUEST_EVENT_FIELDS)[number];

/** The capture page's own type of the event, which does not compile with a field that is not on the list (it would always be empty there). */
export type GuestFieldsOnly<T extends { [K in keyof T]: K extends GuestEventField ? unknown : never }> = T;

function pick<K extends string>(source: Record<string, unknown>, keys: readonly K[]): Partial<Record<K, unknown>> {
  return Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]])) as Partial<Record<K, unknown>>;
}

export function pickGuestFields(event: Record<string, unknown>): Partial<Record<GuestEventField, unknown>> {
  const picked = pick(event, GUEST_EVENT_FIELDS);
  if (Array.isArray(picked.frames)) picked.frames = (picked.frames as Array<Record<string, unknown>>).map((frame) => pick(frame, GUEST_FRAME_FIELDS));
  // The address is all the page shows; when and how the picture was drawn is the editor's matter.
  if (picked.welcomeScreen && typeof picked.welcomeScreen === 'object') picked.welcomeScreen = pick(picked.welcomeScreen as Record<string, unknown>, ['url']);
  return picked;
}
