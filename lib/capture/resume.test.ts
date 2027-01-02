import assert from 'node:assert/strict';
import { test } from 'node:test';
import { captureResumeKey, captureSecretFor, newCaptureSecret, readCaptureResume, writeCaptureResume } from './resume';

function memory() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map };
}

const SUB = 'a'.repeat(24);

test('a capture secret is 43 base64url characters and different each time', () => {
  const one = newCaptureSecret();
  assert.match(one, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(one, newCaptureSecret());
});

test('write and read { eventId, submissionId, captureSecret } under the existing key', () => {
  const storage = memory();
  const captureSecret = newCaptureSecret();
  writeCaptureResume(storage, { eventId: 'ev1', submissionId: SUB, captureSecret });
  assert.ok(storage.map.has(captureResumeKey('ev1')));
  assert.equal(captureResumeKey('ev1'), 'camera:capture-submission-resume:ev1');
  assert.deepEqual(readCaptureResume(storage, 'ev1'), { eventId: 'ev1', submissionId: SUB, captureSecret });
  assert.equal(captureSecretFor(storage, 'ev1', SUB), captureSecret);
  writeCaptureResume(storage, { eventId: 'ev1', submissionId: SUB, captureSecret, lookupKey: captureSecret });
  assert.equal(readCaptureResume(storage, 'ev1')?.lookupKey, captureSecret);
});

test('another photo, another event or an old entry without a secret gives no secret', () => {
  const storage = memory();
  writeCaptureResume(storage, { eventId: 'ev1', submissionId: SUB, captureSecret: newCaptureSecret() });
  assert.equal(captureSecretFor(storage, 'ev1', 'b'.repeat(24)), undefined);
  assert.equal(captureSecretFor(storage, 'ev2', SUB), undefined);
  storage.setItem(captureResumeKey('ev3'), JSON.stringify({ eventId: 'ev3', submissionId: SUB }));
  assert.deepEqual(readCaptureResume(storage, 'ev3'), { eventId: 'ev3', submissionId: SUB });
  assert.equal(captureSecretFor(storage, 'ev3', SUB), undefined);
});

test('a storage that throws is tolerated', () => {
  const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  writeCaptureResume(broken, { eventId: 'ev1', submissionId: SUB });
  assert.equal(readCaptureResume(broken, 'ev1'), null);
});
