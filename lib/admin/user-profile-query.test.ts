import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matches } from '@/lib/library/fake-db';
import { parseProfileName, profileAccess, profileFilter } from './user-profile-query';

test('parseProfileName accepts the sanitized alphabet only', () => {
  assert.deepEqual(parseProfileName('Anonymous_User'), { kind: 'anonymous' });
  assert.deepEqual(parseProfileName('Unknown'), { kind: 'unknown' });
  assert.equal(parseProfileName(''), null);
  assert.equal(parseProfileName('a'.repeat(201)), null);
  assert.equal(parseProfileName('Anna.Kiss'), null);
  assert.equal(parseProfileName('(a+)+$'), null);
  const named = parseProfileName('Anna__Kiss');
  assert.ok(named && named.kind === 'named');
  assert.equal(String(named.pattern), '/^Anna[^A-Za-z0-9][^A-Za-z0-9]Kiss$/');
  assert.ok(named.pattern.test('Anna  Kiss'));
  assert.ok(!named.pattern.test('Anna Kiss'));
});

test('profileFilter follows the display-name precedence', () => {
  const q = parseProfileName('Anna_Kiss')!;
  const f = profileFilter(q);
  assert.ok(matches({ userInfo: { name: 'Anna Kiss' } }, f));
  assert.ok(matches({ userName: 'Anna Kiss', userId: 'u1' }, f), 'userName counts without an info name');
  assert.ok(!matches({ userName: 'Anna Kiss', userInfo: { name: 'Other' } }, f), 'only userInfo.name counts when it is set');
  assert.ok(!matches({ userName: 'Anna Kiss', userId: 'anonymous' }, f), 'an anonymous row is "Anonymous User"');
  assert.ok(!matches({ userInfo: { name: 'Anna Kiss' }, privacyErasure: { state: 'fenced' } }, f), 'erased rows are left out');

  const anon = profileFilter({ kind: 'anonymous' });
  assert.ok(matches({ userId: 'anonymous' }, anon));
  assert.ok(matches({ userEmail: 'anonymous@event' }, anon));
  assert.ok(!matches({ userId: 'anonymous', userInfo: { name: 'Anna' } }, anon));

  const unknown = profileFilter({ kind: 'unknown' });
  assert.ok(matches({ userId: 'u1' }, unknown));
  assert.ok(!matches({ userId: 'u1', userName: 'Bob' }, unknown));
  assert.ok(!matches({ userId: 'anonymous' }, unknown));
});

test('only a global admin with app access opens the page', () => {
  assert.equal(profileAccess(null), 'sign_in');
  assert.equal(profileAccess({ appRole: 'user' } as never), 'not_found');
  assert.equal(profileAccess({ appRole: 'admin', appAccess: false } as never), 'not_found');
  assert.equal(profileAccess({ appRole: 'superadmin' } as never), 'admin');
});
