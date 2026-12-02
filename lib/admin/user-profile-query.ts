/**
 * The user history page `/users/[name]` (admin only since P0-28): who may open it, and the one bounded, projected query it reads.
 * WHY: the page used to be public and loaded the whole `submissions` collection per request, then filtered by name in memory, showing a
 * person's events and consent texts across partners to anyone. Now only a Camera global admin with app access sees it, and the query is
 * narrowed by name in the database, projected, newest first and capped at PROFILE_ROW_LIMIT rows.
 */

import type { Session } from '@/lib/auth/session';

export const PROFILE_ROW_LIMIT = 500;

export type ProfileNameQuery =
  | { kind: 'anonymous' } // URL "Anonymous_User"
  | { kind: 'unknown' } // URL "Unknown"
  | { kind: 'named'; pattern: RegExp }; // anchored, from the sanitized URL name

/** Who may open the page: no session goes to sign-in; anyone but a global admin with app access gets the 404 page (nothing is disclosed). */
export function profileAccess(session: Pick<Session, 'appRole' | 'appAccess'> | null | undefined): 'sign_in' | 'not_found' | 'admin' {
  if (!session) return 'sign_in';
  const admin = session.appRole === 'admin' || session.appRole === 'superadmin';
  return admin && session.appAccess !== false ? 'admin' : 'not_found';
}

/**
 * The URL name is the display name with every character outside `[A-Za-z0-9]` turned into `_` (the admin users list builds it that way).
 * Only that alphabet is accepted, so the pattern built from it cannot carry a regular expression of the caller's.
 */
export function parseProfileName(urlName: string): ProfileNameQuery | null {
  if (urlName.length === 0 || urlName.length > 200 || !/^[A-Za-z0-9_]+$/.test(urlName)) return null;
  if (urlName === 'Anonymous_User') return { kind: 'anonymous' };
  if (urlName === 'Unknown') return { kind: 'unknown' };
  const body = [...urlName].map((c) => (c === '_' ? '[^A-Za-z0-9]' : c)).join('');
  return { kind: 'named', pattern: new RegExp(`^${body}$`) };
}

const NOT_ERASED = { 'privacyErasure.state': { $nin: ['fenced', 'record_erased'] } };
const ANON_CLAUSES = [{ userId: 'anonymous' }, { userEmail: { $in: ['anonymous@event.com', 'anonymous@event'] } }];
const NO_INFO_NAME = { $or: [{ 'userInfo.name': { $exists: false } }, { 'userInfo.name': '' }, { 'userInfo.name': null }] };

/** The same precedence as the display name: userInfo.name > (anonymous ? 'Anonymous User') > userName > 'Unknown'. */
export function profileFilter(q: ProfileNameQuery): Record<string, unknown> {
  if (q.kind === 'anonymous') return { ...NOT_ERASED, $and: [NO_INFO_NAME, { $or: ANON_CLAUSES }] };
  if (q.kind === 'unknown') {
    return { ...NOT_ERASED, $and: [NO_INFO_NAME, { $nor: ANON_CLAUSES }, { $or: [{ userName: { $exists: false } }, { userName: '' }, { userName: null }] }] };
  }
  return {
    ...NOT_ERASED,
    $or: [
      { 'userInfo.name': q.pattern },
      { $and: [NO_INFO_NAME, { $nor: ANON_CLAUSES }, { userName: q.pattern }] },
    ],
  };
}

/** What the page and the user-management card read (lib/admin/submission-identity.ts, build-user-management-props.ts). */
export const PROFILE_PROJECTION: Record<string, 1> = {
  _id: 1,
  userId: 1,
  userName: 1,
  userEmail: 1,
  userInfo: 1,
  eventId: 1,
  eventName: 1,
  partnerName: 1,
  createdAt: 1,
  consents: 1,
  imageUrl: 1,
  previewImageUrl: 1,
  frameName: 1,
  playCount: 1,
  mediaHealth: 1,
  cameraAccountDisabled: 1,
};
