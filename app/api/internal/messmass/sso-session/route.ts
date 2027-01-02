/**
 * POST /api/internal/messmass/sso-session
 *
 * WHAT: Mints a real camera login session for a user who just logged into
 *     messmass via SSO -- the reverse-direction sibling of messmass's
 *     /api/internal/camera/sso-session. Together these give a user who logs
 *     into EITHER app a session cookie for BOTH, without a second OAuth
 *     round-trip, as long as SESSION_COOKIE_DOMAIN=.messmass.com is set here
 *     (see lib/auth/session.ts) so the resulting cookie is visible on both
 *     hosts.
 *
 * WHY: messmass and camera use completely different session formats
 *     (camera_session vs admin-session) with no shared secret between them
 *     -- there's no way to "translate" one into the other without minting a
 *     real session through each app's own code.
 *
 * SECURITY: the shared secret (assertMessmassCapability) only proves
 *     "this call came from our messmass deployment" -- it does NOT by
 *     itself authorize minting a session for an arbitrary user id. This
 *     endpoint additionally verifies the forwarded access token directly
 *     against SSO itself (getUserInfo + getAppPermission, using CAMERA's
 *     own SSO_CLIENT_ID, exactly like the real OAuth callback does) --
 *     never trusting a user id/role asserted by the caller. This bounds a
 *     leaked shared secret to "can trigger sessions for users who currently
 *     hold a live SSO token", not "can impersonate anyone".
 */

import { NextRequest, NextResponse } from 'next/server';
import { withErrorHandler, checkRateLimit, RATE_LIMITS, apiBadRequest, apiUnauthorized } from '@/lib/api';
import { assertMessmassCapability } from '@/lib/messmass/internal';
import { getUserInfo, type TokenResponse } from '@/lib/auth/sso';
import { getAppPermission, hasAppAccess, SsoPermissionError } from '@/lib/auth/sso-permissions';
import { createSession } from '@/lib/auth/session';

export const POST = withErrorHandler(async (request: NextRequest) => {
  assertMessmassCapability(request, 'session');
  await checkRateLimit(request, RATE_LIMITS.INTERNAL_WRITE);

  const body = await request.json().catch(() => ({}));
  const accessToken = String(body?.accessToken || '').trim();
  if (!accessToken) {
    throw apiBadRequest('accessToken is required');
  }

  let user;
  try {
    user = await getUserInfo(accessToken);
  } catch {
    throw apiUnauthorized('Invalid or expired SSO access token');
  }
  if (!user.id) {
    throw apiUnauthorized('SSO did not return a user id for this token');
  }

  // WHAT: An SSO 401/403 on the permission read is a 403 here, not a 500.
  // WHY: SSO lets a token read only its own client's permission records
  //     (sso 6fb1b6a7), and messmass forwards its own token, so this read is
  //     refused on every messmass login. That is a known configuration gap,
  //     not a server fault: it logged an error-level 500 per login. messmass
  //     (lib/cameraClient.ts) treats any non-OK answer as "no camera session",
  //     so its login is unaffected either way. The real fix reads the
  //     permission with camera's own client_credentials token, which needs
  //     that grant enabled for camera's SSO client (owner action).
  //     Any other SSO failure still surfaces as a 500.
  let permission;
  try {
    permission = await getAppPermission(user.id, accessToken);
  } catch (error) {
    if (error instanceof SsoPermissionError && (error.status === 401 || error.status === 403)) {
      console.warn('[messmass-sso-session] SSO refused the permission read for this token', {
        ssoStatus: error.status,
      });
      return NextResponse.json(
        { success: false, error: 'sso_token_cannot_read_camera_permission' },
        { status: 403 }
      );
    }
    throw error;
  }
  if (!hasAppAccess(permission)) {
    return NextResponse.json({ success: false, error: 'no_access' }, { status: 403 });
  }

  const tokens: TokenResponse = {
    access_token: accessToken,
    // The session needs none: a refresh token outlives it, so one that still arrives is not kept.
    refresh_token: '',
    id_token: '',
    expires_in: Number(body?.expiresIn) > 0 ? Number(body.expiresIn) : 3600,
    token_type: 'Bearer',
    scope: 'openid profile email',
  };

  const response = NextResponse.json({ success: true, appRole: permission.role });
  await createSession(user, tokens, { appRole: permission.role, appAccess: true }, response);
  return response;
});
