import { apiForbidden } from '@/lib/api';
import { logInfo } from '@/lib/observability/logger';
import { checkSharedSecret, logSharedSecretRejection } from '@/lib/security/safeEqual';

/** What messmass calls camera for; each purpose can have a secret of its own. The same names in messmass (lib/security/integrationSecret.ts there). */
const ownSecrets = () => ({
  provision: process.env.CAMERA_FROM_MESSMASS_PROVISION_SECRET,
  frames: process.env.CAMERA_FROM_MESSMASS_FRAMES_SECRET,
  session: process.env.CAMERA_FROM_MESSMASS_SESSION_SECRET,
  email: process.env.CAMERA_FROM_MESSMASS_EMAIL_SECRET,
});
const SHARED_SECRET = 'CAMERA_MESSMASS_INTERNAL_SECRET';

export type MessmassCapability = keyof ReturnType<typeof ownSecrets>;

/** The secret both directions share is accepted for every purpose until the owner switches that off. */
const sharedSecretAccepted = () => !['false', '0'].includes(process.env.CAMERA_MESSMASS_LEGACY_SECRET_ACCEPTED?.trim() ?? '');

/**
 * Service-to-service auth for the calls messmass makes to camera. Accepts `x-messmass-secret` or Bearer with the secret of that purpose,
 * or the shared one while it is accepted; another purpose's secret is refused.
 *
 * Constant-time compare, fails closed when no secret is set, and every rejection is a bare 403 "Forbidden"; the reason goes to the
 * server log only (see lib/security/safeEqual.ts). Each accepted call logs which kind of secret it used, never the secret.
 */
export function assertMessmassCapability(request: Request, capability: MessmassCapability): void {
  const provided =
    request.headers.get('x-messmass-secret')?.trim() ||
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ||
    '';
  const gate = `messmass ${capability}`;
  const ownName = `CAMERA_FROM_MESSMASS_${capability.toUpperCase()}_SECRET`;
  const own = checkSharedSecret(ownSecrets()[capability]?.trim(), provided);
  const shared = sharedSecretAccepted() ? checkSharedSecret(process.env.CAMERA_MESSMASS_INTERNAL_SECRET?.trim(), provided) : 'not_configured';
  if (own === 'ok' || shared === 'ok') {
    logInfo('camera.internal_auth.accepted', 'A call from messmass was accepted', { gate, credential: own === 'ok' ? 'capability' : 'legacy' });
    return;
  }
  if (own === 'not_configured') logSharedSecretRejection(gate, sharedSecretAccepted() ? SHARED_SECRET : ownName, shared);
  else logSharedSecretRejection(gate, ownName, own);
  throw apiForbidden();
}
