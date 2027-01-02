/**
 * The saved-photo reference the capture page keeps in session storage across the sign-in redirect, with the photo's capture secret
 * (P0-30). Same key and shape as before (`camera:capture-submission-resume:<eventId>`, `{ eventId, submissionId }`), plus `captureSecret`.
 * The secret proves to the server that the browser linking a photo is the one that took it; it never goes into a URL, a log or a response.
 */

type SessionLike = Pick<Storage, 'getItem' | 'setItem'>;

export interface CaptureResume {
  eventId: string;
  submissionId: string;
  captureSecret?: string;
  /** The server's key for the photo's link on a thank-you page (lib/savetheworld/lookup-key.ts). */
  lookupKey?: string;
}

const ID = /^[a-f\d]{24}$/i;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

export function captureResumeKey(eventId: string): string {
  return `camera:capture-submission-resume:${eventId}`;
}

/** 32 random bytes as base64url (43 characters): one per capture. */
export function newCaptureSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function writeCaptureResume(storage: SessionLike, resume: CaptureResume): void {
  try {
    storage.setItem(captureResumeKey(resume.eventId), JSON.stringify(resume));
  } catch {
    // The saved photo remains safe if session storage is unavailable.
  }
}

export function readCaptureResume(storage: SessionLike, eventId: string): CaptureResume | null {
  try {
    const saved = JSON.parse(storage.getItem(captureResumeKey(eventId)) || 'null') as Record<string, unknown> | null;
    if (!saved || saved.eventId !== eventId || typeof saved.submissionId !== 'string' || !ID.test(saved.submissionId)) return null;
    return {
      eventId,
      submissionId: saved.submissionId,
      ...(typeof saved.captureSecret === 'string' && SECRET.test(saved.captureSecret) ? { captureSecret: saved.captureSecret } : {}),
      ...(typeof saved.lookupKey === 'string' && SECRET.test(saved.lookupKey) ? { lookupKey: saved.lookupKey } : {}),
    };
  } catch {
    return null;
  }
}

/** The secret of exactly this photo, or undefined (another photo's reference, e.g. a `?submission=` from another tab, gives none). */
export function captureSecretFor(storage: SessionLike, eventId: string, submissionId: string): string | undefined {
  const resume = readCaptureResume(storage, eventId);
  return resume?.submissionId === submissionId ? resume.captureSecret : undefined;
}
