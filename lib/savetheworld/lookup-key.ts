/**
 * The key that goes with a saved photo's id when the person who took it opens it on savetheworld (`?submissionId=…&k=…`). The id alone is public,
 * so it is not enough. Made from the id and the server's signing key, nothing is stored; without a signing key there is no key and nothing opens.
 */
import crypto from 'crypto';
import { getSessionSigningKey } from '@/lib/auth/session-signing';
import { safeEqual } from '@/lib/security/safeEqual';

export function pledgeLookupKey(submissionMongoId: string, signingKey: string | null = getSessionSigningKey()): string | null {
  if (!signingKey || !submissionMongoId) return null;
  return crypto.createHmac('sha256', signingKey).update(`pledge-lookup-v1|${submissionMongoId.toLowerCase()}`).digest('base64url');
}

export function verifyPledgeLookupKey(submissionMongoId: string, provided: string | null | undefined, signingKey: string | null = getSessionSigningKey()): boolean {
  return safeEqual(provided, pledgeLookupKey(submissionMongoId, signingKey));
}
