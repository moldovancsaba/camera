/**
 * The capture secret (P0-30, release A of the photo-linking fix). The photo id is public (share links, the giant-screen playlist), so it
 * cannot prove which browser took a photo. The capture page makes a random 256-bit secret per capture, sends it with the photo and with
 * every later call about that photo, and keeps it next to the submission id in session storage across the sign-in redirect. The server
 * stores only its SHA-256 hash (`captureSecretHash`), never the secret, and never returns either.
 * Release A only checks and logs the outcome; release B (P0-31) makes a match required for `link_account`.
 */

import crypto from 'crypto';
import { safeEqual } from '@/lib/security/safeEqual';

export type CaptureSecretOutcome = 'match' | 'mismatch' | 'missing_client' | 'missing_stored';

/** base64url of 32 random bytes: 43 characters. */
export function isWellFormedCaptureSecret(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** Lower-case hex SHA-256 of the secret. */
export function hashCaptureSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
}

/** Constant-time comparison of the stored hash with the hash of what the browser sent. */
export function checkCaptureSecret(storedHash: unknown, sent: unknown): CaptureSecretOutcome {
  if (typeof storedHash !== 'string' || !storedHash) return 'missing_stored';
  if (!isWellFormedCaptureSecret(sent)) return 'missing_client';
  return safeEqual(storedHash, hashCaptureSecret(sent)) ? 'match' : 'mismatch';
}
