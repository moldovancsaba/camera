import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isGlobalAdminSession } from './authorization';

test('a global admin has an admin role and access to this app; a session from before the access field keeps its rights', (t) => {
  t.mock.method(console, 'warn', () => {});
  for (const appRole of ['admin', 'superadmin'] as const) {
    assert.equal(isGlobalAdminSession({ appRole, appAccess: true }), true);
    assert.equal(isGlobalAdminSession({ appRole }), true);
    assert.equal(isGlobalAdminSession({ appRole, appAccess: false }), false);
  }
  for (const session of [null, undefined, {}, { appRole: 'user', appAccess: true }, { appRole: 'none', appAccess: true }] as const) {
    assert.equal(isGlobalAdminSession(session), false);
  }
});
