import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import type { Db } from 'mongodb';
import { fakeDb } from '@/lib/library/fake-db';
import { captureIdInUse } from './original-capture-id';

const ids = { saved: new ObjectId(), verified: new ObjectId(), attached: new ObjectId(), ready: new ObjectId(), failed: new ObjectId(), replicating: new ObjectId() };
const { db } = fakeDb({
  submissions: [{ _id: ids.saved }],
  camera_original_assets: [
    { _id: ids.verified, state: 'verified' },
    { _id: ids.attached, state: 'attached' },
    { _id: ids.ready, state: 'ready' },
    { _id: ids.failed, state: 'failed' },
    { _id: ids.replicating, state: 'replicating' },
  ],
});

test('captureIdInUse is true for a submission', async () => {
  assert.equal(await captureIdInUse(db as unknown as Db, ids.saved.toHexString()), true);
});

test('captureIdInUse is true for verified, attached and replicating assets', async () => {
  for (const id of [ids.verified, ids.attached, ids.replicating]) assert.equal(await captureIdInUse(db as unknown as Db, id.toHexString()), true);
});

test('captureIdInUse is false for ready, failed and unknown ids', async () => {
  for (const id of [ids.ready, ids.failed, new ObjectId()]) assert.equal(await captureIdInUse(db as unknown as Db, id.toHexString()), false);
  assert.equal(await captureIdInUse(db as unknown as Db, 'not-an-id'), false);
});
