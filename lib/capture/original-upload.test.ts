import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isUploadTargetTaken, newCaptureId, uploadOriginalOnce } from './original-upload';

test('a capture id is 24 hex characters', () => {
  assert.match(newCaptureId(), /^[a-f0-9]{24}$/);
});

test('already exists triggers one new id', async () => {
  const tried: string[] = [];
  const ids: string[] = [];
  const out = await uploadOriginalOnce('a'.repeat(24), async (id) => {
    tried.push(id);
    if (tried.length === 1) throw new Error('Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.');
    return 'ok';
  }, (id) => ids.push(id), () => 'b'.repeat(24));
  assert.deepEqual(tried, ['a'.repeat(24), 'b'.repeat(24)]);
  assert.deepEqual(ids, ['b'.repeat(24)]);
  assert.deepEqual(out, { result: 'ok', captureId: 'b'.repeat(24) });
});

test('a refused token (409) also takes one new id', () => {
  assert.equal(isUploadTargetTaken(new Error('Vercel Blob: Failed to  retrieve the client token')), true);
  assert.equal(isUploadTargetTaken(new Error('network down')), false);
});

test('a second failure is reported', async () => {
  let calls = 0;
  await assert.rejects(
    uploadOriginalOnce('a'.repeat(24), async () => { calls += 1; throw new Error('This blob already exists'); }, () => undefined, () => 'b'.repeat(24)),
    /already exists/,
  );
  assert.equal(calls, 2);
});

test('another error is not retried', async () => {
  let calls = 0;
  await assert.rejects(uploadOriginalOnce('a'.repeat(24), async () => { calls += 1; throw new Error('network down'); }, () => undefined), /network down/);
  assert.equal(calls, 1);
});
