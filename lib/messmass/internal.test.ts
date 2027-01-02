import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { assertMessmassCapability, type MessmassCapability } from './internal';

const SHARED = 'shared-'.repeat(4);
const FRAMES = 'frames-'.repeat(4);
const NAMES = ['CAMERA_MESSMASS_INTERNAL_SECRET', 'CAMERA_FROM_MESSMASS_PROVISION_SECRET', 'CAMERA_FROM_MESSMASS_FRAMES_SECRET', 'CAMERA_FROM_MESSMASS_SESSION_SECRET', 'CAMERA_FROM_MESSMASS_EMAIL_SECRET', 'CAMERA_MESSMASS_LEGACY_SECRET_ACCEPTED'];
beforeEach(() => NAMES.forEach((name) => delete process.env[name]));

function accepts(capability: MessmassCapability, value: string, header = 'x-messmass-secret'): boolean {
  try {
    assertMessmassCapability(new Request('http://localhost/x', { headers: { [header]: value } }), capability);
    return true;
  } catch (error) {
    assert.equal((error as Response).status ?? (error as { statusCode?: number }).statusCode, 403);
    return false;
  }
}

function quiet(t: import('node:test').TestContext) {
  const lines: string[] = [];
  for (const method of ['log', 'info', 'warn', 'error'] as const) t.mock.method(console, method, (...args: unknown[]) => void lines.push(args.map(String).join(' ')));
  return lines;
}

test('with the settings of today every purpose takes the shared secret, in either header', (t) => {
  const lines = quiet(t);
  process.env.CAMERA_MESSMASS_INTERNAL_SECRET = SHARED;
  for (const capability of ['provision', 'frames', 'session', 'email'] as const) {
    assert.equal(accepts(capability, SHARED), true);
    assert.equal(accepts(capability, `Bearer ${SHARED}`, 'authorization'), true);
    assert.equal(accepts(capability, 'wrong'), false);
  }
  assert.match(lines.join('\n'), /camera\.internal_auth\.accepted/);
  assert.match(lines.join('\n'), /legacy/);
  assert.ok(!lines.join('\n').includes(SHARED), 'the secret is never logged');
});

test('a purpose with its own secret takes it and, until that is switched off, the shared one; no other purpose takes it', (t) => {
  quiet(t);
  process.env.CAMERA_MESSMASS_INTERNAL_SECRET = SHARED;
  process.env.CAMERA_FROM_MESSMASS_FRAMES_SECRET = FRAMES;
  assert.equal(accepts('frames', FRAMES), true);
  assert.equal(accepts('frames', SHARED), true);
  assert.equal(accepts('provision', FRAMES), false);
  process.env.CAMERA_MESSMASS_LEGACY_SECRET_ACCEPTED = 'false';
  assert.equal(accepts('frames', FRAMES), true);
  assert.equal(accepts('frames', SHARED), false);
  assert.equal(accepts('provision', SHARED), false);
});

test('nothing set, or an empty value, lets nobody in', (t) => {
  quiet(t);
  assert.equal(accepts('email', 'anything'), false);
  process.env.CAMERA_MESSMASS_INTERNAL_SECRET = '  ';
  process.env.CAMERA_FROM_MESSMASS_EMAIL_SECRET = '';
  assert.equal(accepts('email', ''), false);
  assert.equal(accepts('email', '  '), false);
});
