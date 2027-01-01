export type EventFormField = 'partnerId' | 'name' | 'shortUrlSlug';

/** Which field of the event form an answer of the event API is about, so the form can mark it and scroll to it. Null: no single field. */
export function fieldOfEventProblem(message: string): EventFormField | null {
  if (/\bslug\b|short link/i.test(message)) return 'shortUrlSlug';
  if (/partner/i.test(message)) return 'partnerId';
  if (/required fields:.*\bname\b|event name/i.test(message)) return 'name';
  return null;
}
