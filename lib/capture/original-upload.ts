/**
 * The capture page's upload of the full-frame original (P0-27). A retry of a failed upload reuses the same capture id and path; once the
 * object exists, the token route refuses the id (409) and Blob refuses the overwrite, so the page starts once with a new capture id.
 * A stored original is never overwritten.
 */

/** 96 random bits as 24 hex characters: the capture id that becomes the submission `_id`. */
export function newCaptureId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether an upload failed because its target is taken: Blob's "already exists" answer, or the token route's refusal. The Blob client
 * reports every non-OK token answer with the same message, so a refusal for another reason is retried once with a new id and then
 * reported as before.
 */
export function isUploadTargetTaken(error: unknown): boolean {
  const message = error instanceof Error ? error.message : '';
  return /already exists/i.test(message) || /retrieve the client token/i.test(message);
}

/** Upload with the current capture id; when its target is taken, take one new id (reported through `onNewCaptureId`) and upload again. */
export async function uploadOriginalOnce<T>(
  captureId: string,
  upload: (captureId: string) => Promise<T>,
  onNewCaptureId: (captureId: string) => void,
  makeId: () => string = newCaptureId,
): Promise<{ result: T; captureId: string }> {
  try {
    return { result: await upload(captureId), captureId };
  } catch (error) {
    if (!isUploadTargetTaken(error)) throw error;
    const fresh = makeId();
    onNewCaptureId(fresh);
    return { result: await upload(fresh), captureId: fresh };
  }
}
