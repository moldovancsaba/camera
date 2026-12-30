import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId, type Db } from 'mongodb';
import { backupInventory } from './backup-inventory';

type Row = Record<string, unknown>;
const requestId = 'b44bda8b-a031-4a29-a9a5-0d0a340e7eab';
const photo = new ObjectId();

/** Collections by name; a filter matches on equality or on `$or` of `$in`, which is all the inventory uses. */
function fakeDb(databaseName: string, data: Record<string, Row[]>) {
  const hit = (row: Row, filter: Row): boolean => Array.isArray(filter.$or)
    ? (filter.$or as Row[]).some((part) => hit(row, part))
    : Object.entries(filter).every(([key, want]) => {
      const list = (want as { $in?: unknown[] } | null)?.$in;
      return list ? list.some((value) => typeof value === typeof row[key] && String(value) === String(row[key])) : row[key] === want;
    });
  return {
    databaseName,
    listCollections: () => ({ toArray: async () => Object.keys(data).map((name) => ({ name })) }),
    collection: (name: string) => ({
      find: (filter: Row) => ({ project: () => ({ toArray: async () => (data[name] ?? []).filter((row) => hit(row, filter)) }) }),
      countDocuments: async (filter: Row) => (data[name] ?? []).filter((row) => hit(row, filter)).length,
    }),
  } as unknown as Db;
}

const erased = { privacy_erasure_tombstones: [{ _id: photo, requestId, status: 'media_erased' }, { _id: new ObjectId(), requestId: 'another-case', status: 'media_erased' }] };

test('finds the photo in a copy by its own id and by a product reference, and ignores live collections', async () => {
  const camera = fakeDb('camera', { ...erased, submissions: [{ _id: photo }], submissions_backup_20261130T1345Z: [{ _id: photo }, { _id: new ObjectId() }] });
  const pipeline = fakeDb('pipeline', { delivery_backup_20261215T1402Z: [{ _id: 'x', cameraPhotoId: String(photo) }], delivery: [{ _id: 'y', cameraPhotoId: String(photo) }] });
  assert.deepEqual(await backupInventory(camera, [camera, pipeline], requestId), {
    photo_count: 1,
    collections: [
      { database: 'camera', collection: 'submissions_backup_20261130T1345Z', copies: 1 },
      { database: 'pipeline', collection: 'delivery_backup_20261215T1402Z', copies: 1 },
    ],
    remaining: 2,
  });
});

test('reports nothing remaining when the copies hold only other photos, or the case erased no photo', async () => {
  const camera = fakeDb('camera', { ...erased, submissions_backup_20261130T1345Z: [{ _id: new ObjectId() }] });
  assert.equal((await backupInventory(camera, [camera], requestId)).remaining, 0);
  const none = await backupInventory(camera, [camera], '0e5c7a31-166d-4125-9b17-34f5704c2f3a');
  assert.deepEqual([none.photo_count, none.remaining], [0, 0]);
});
