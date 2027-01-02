import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';

// The e-mail service for messmass: who may call it, which e-mails it sends, and what it writes to the log.

type RouteModule = typeof import('./route');

const MESSMASS_SECRET = 'messmass-secret-for-test-0123456789';
const OTHER_SECRET = 'another-secret-for-test-0123456789';

// A fresh (uncached) query string per call so each test's mocks bind to their
// own import of route.ts (the pattern of the other route tests).
function importRouteModule(caseId: string): Promise<RouteModule> {
  const specifier = './route?case=' + caseId;
  return import(specifier) as Promise<RouteModule>;
}

function mockDeps(t: import('node:test').TestContext) {
  const sent: Array<{ to: string; from?: string; subject: string; html: string; text?: string }> = [];
  t.mock.module('@/lib/email/send', {
    exports: {
      getVerifiedSendingDomain: () => 'mail.example.test',
      sendEmail: async (input: (typeof sent)[number]) => {
        sent.push(input);
        return { sent: true, messageId: 'msg_1' };
      },
    },
  });
  const errors = t.mock.method(console, 'error', () => {});
  const warns = t.mock.method(console, 'warn', () => {});
  const infos = t.mock.method(console, 'info', () => {});
  const logs = t.mock.method(console, 'log', () => {});
  return { sent, errors, warns, logs: [infos, logs, errors, warns] };
}

function setSecret(messmass: string | undefined) {
  if (messmass === undefined) delete process.env.CAMERA_MESSMASS_INTERNAL_SECRET;
  else process.env.CAMERA_MESSMASS_INTERNAL_SECRET = messmass;
  delete process.env.CAMERA_FROM_MESSMASS_EMAIL_SECRET;
  delete process.env.CAMERA_EMAIL_RELAY_SELFTEST_TO;
  // In-memory rate limiter only; never reach a real Upstash instance from a unit test.
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
}

const FREE_FORM = { to: 'user@example.test', subject: 'Hello', html: '<p>Hi</p>' };
function buildPost(headers: Record<string, string>, body: object = FREE_FORM): NextRequest {
  return new NextRequest('http://localhost/api/internal/email/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

function allLogText(...mocks: Array<{ mock: { calls: Array<{ arguments: unknown[] }> } }>): string {
  return mocks.flatMap((m) => m.mock.calls.flatMap((c) => c.arguments.map(String))).join('\n');
}

test('POST: without the secret, or with another one, the answer is a bare 403 and nothing is sent', async (t) => {
  const { sent, logs, errors } = mockDeps(t);
  const { POST } = await importRouteModule('refused');
  setSecret(undefined);
  for (const headers of [{}, { authorization: 'Bearer anything' }] as Array<Record<string, string>>) {
    const res = await POST(buildPost(headers));
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { success: false, error: 'Forbidden' });
  }
  assert.match(allLogText(errors), /CAMERA_MESSMASS_INTERNAL_SECRET is not configured/, 'the reason is for the log only');
  setSecret(MESSMASS_SECRET);
  for (const headers of [{ 'x-messmass-secret': OTHER_SECRET }, { 'x-fanmass-secret': MESSMASS_SECRET }, { 'x-messmass-secret': MESSMASS_SECRET.slice(0, 8) }] as Array<Record<string, string>>) {
    assert.equal((await POST(buildPost(headers))).status, 403);
  }
  assert.equal(sent.length, 0);
  assert.ok(!allLogText(...logs).includes(MESSMASS_SECRET));
});

test('POST: messmass’s present form still sends as messmass, and says so in the log without the address or the subject', async (t) => {
  const { sent, logs } = mockDeps(t);
  setSecret(MESSMASS_SECRET);
  const { POST } = await importRouteModule('free-form');
  const res = await POST(buildPost({ authorization: `Bearer ${MESSMASS_SECRET}` }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, data: { sent: true, messageId: 'msg_1' } });
  assert.deepEqual(sent, [{ ...FREE_FORM, text: undefined, from: '"messmass" <notifications@mail.example.test>' }]);
  const logged = allLogText(...logs);
  assert.match(logged, /camera\.email_relay\.legacy_body/);
  assert.doesNotMatch(logged, /user@example\.test|Hello/);
});

test('POST: a template is written by camera; the data is escaped, nothing of the caller’s own words goes out and nothing personal is logged', async (t) => {
  const { sent, logs } = mockDeps(t);
  setSecret(MESSMASS_SECRET);
  const { POST } = await importRouteModule('template');
  const password = 'a&b"c'.repeat(4);
  const res = await POST(buildPost({ 'x-messmass-secret': MESSMASS_SECRET }, { template: 'messmass.password_regenerated', to: 'user@example.test', data: { password }, subject: 'Other', html: '<a href="https://x.example">x</a>' }));
  assert.equal(res.status, 200);
  assert.equal(sent[0].subject, 'Your messmass access password was changed');
  assert.ok(sent[0].text?.includes(password));
  assert.ok(sent[0].html.includes('a&amp;b&quot;c'));
  assert.doesNotMatch(sent[0].html, /href|https?:/);
  assert.ok(!allLogText(...logs).includes(password));
  assert.doesNotMatch(allLogText(...logs), /user@example\.test/);
});

test('POST: the test e-mail goes only to the addresses set for it; with none set the given address is used', async (t) => {
  const { sent } = mockDeps(t);
  setSecret(MESSMASS_SECRET);
  const { POST } = await importRouteModule('selftest');
  const send = async (to: string) => (await POST(buildPost({ 'x-messmass-secret': MESSMASS_SECRET }, { template: 'messmass.email_selftest', to, data: { environment: 'production' } }))).status;
  assert.equal(await send('any@example.test'), 200);
  process.env.CAMERA_EMAIL_RELAY_SELFTEST_TO = 'owner@example.test, Second@example.test';
  assert.equal(await send('second@example.test'), 200);
  assert.equal(await send('any@example.test'), 403);
  assert.equal(sent.length, 2);
});

test('POST: an unknown template, wrong data or a bad address is refused', async (t) => {
  const { sent } = mockDeps(t);
  setSecret(MESSMASS_SECRET);
  const { POST } = await importRouteModule('bad-template');
  const to = 'user@example.test';
  for (const [body, error] of [
    [{ template: 'toString', to }, 'unknown_template'],
    [{ template: 'messmass.email_selftest', to: 'nobody', data: { environment: 'x' } }, 'invalid_recipient'],
    [{ template: 'messmass.email_selftest', to, data: { environment: 'Visit https://x.example' } }, 'invalid_data'],
    [{ template: 'messmass.password_regenerated', to, data: { password: '<b>12345678</b>' } }, 'invalid_data'],
    [{ template: 'messmass.password_regenerated', to, data: { password: 'abcdefgh', note: 'x' } }, 'invalid_data'],
    [{ template: 'messmass.password_regenerated', to }, 'invalid_data'],
  ] as const) {
    const res = await POST(buildPost({ 'x-messmass-secret': MESSMASS_SECRET }, body));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, error);
  }
  assert.equal(sent.length, 0);
});
