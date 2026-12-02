import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCaptureSecret, hashCaptureSecret, isWellFormedCaptureSecret } from './capture-secret';

const SECRET = 'A'.repeat(21) + '_' + 'b'.repeat(21);

test('a well-formed capture secret is 43 base64url characters', () => {
  assert.equal(SECRET.length, 43);
  assert.equal(isWellFormedCaptureSecret(SECRET), true);
  assert.equal(isWellFormedCaptureSecret(SECRET.slice(1)), false);
  assert.equal(isWellFormedCaptureSecret(SECRET.slice(1) + '='), false);
  assert.equal(isWellFormedCaptureSecret(undefined), false);
});

test('the hash is deterministic lower-case hex', () => {
  assert.match(hashCaptureSecret(SECRET), /^[a-f0-9]{64}$/);
  assert.equal(hashCaptureSecret(SECRET), hashCaptureSecret(SECRET));
});

test('the four outcomes', () => {
  const stored = hashCaptureSecret(SECRET);
  assert.equal(checkCaptureSecret(stored, SECRET), 'match');
  assert.equal(checkCaptureSecret(stored, 'c'.repeat(43)), 'mismatch');
  assert.equal(checkCaptureSecret(stored, undefined), 'missing_client');
  assert.equal(checkCaptureSecret(stored, 'short'), 'missing_client', 'a malformed secret counts as missing');
  assert.equal(checkCaptureSecret(undefined, SECRET), 'missing_stored');
  assert.equal(checkCaptureSecret('', SECRET), 'missing_stored');
});
