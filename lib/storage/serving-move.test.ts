import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import sharp from 'sharp';
import { fakeDb } from '@/lib/library/fake-db';
import { defaultSafetyDeps, type SafetyDeps } from './image-safety';
import { runServingMove } from './serving-move';

const ibb = (path: string) => `https://i.ibb.co/${path}`;
const STORE = 'https://abc123.public.blob.vercel-storage.com/';

async function setup(readBackWorks = true) {
  const picture = await sharp({ create: { width: 20, height: 30, channels: 3, background: 'red' } }).jpeg().toBuffer();
  const deps: SafetyDeps = {
    ...defaultSafetyDeps,
    now: () => '2027-01-01T10:00:00.000Z',
    readBackAttempts: 1,
    fetchPicture: async (url) => { if (url.includes('gone')) throw new Error('http 404'); return picture; },
    putBlob: async (path) => ({ url: STORE + path }),
    fetch: (async () => new Response(new Uint8Array([1]), { status: readBackWorks ? 206 : 404, headers: { 'content-range': `bytes 0-0/${picture.length}`, 'content-type': 'image/jpeg' } })) as typeof fetch,
  };
  return deps;
}

test('a photo and a frame move to our store only after the copy is read back; the old address is kept and nothing else changes', async () => {
  const photo = { _id: new ObjectId(), createdAt: '2026-06-01T00:00:00.000Z', userName: 'x', imageUrl: ibb('a/1.jpg'), finalImageUrl: ibb('a/1.jpg'), originalImageUrl: ibb('a/1.jpg'), previewImageUrl: ibb('b/1.jpg') };
  const gone = { _id: new ObjectId(), createdAt: '2026-06-01T00:00:00.000Z', imageUrl: ibb('gone/2.jpg') };
  const noRight = { _id: new ObjectId(), createdAt: '2026-12-20T00:00:00.000Z', imageUrl: ibb('a/3.jpg') };
  const tryOn = { _id: new ObjectId(), createdAt: '2026-06-01T00:00:00.000Z', submissionKind: 'tryon_result', imageUrl: ibb('a/4.jpg') };
  const frame = { _id: new ObjectId(), frameId: 'f', imageUrl: ibb('f/1.png') };
  const { db } = fakeDb({ submissions: [photo, gone, noRight, tryOn], frames: [frame], landing_pages: [], slideshows: [] });
  const result = await runServingMove(db, await setup());
  assert.deepEqual(result, { photos: { moved: 1, failed: 1, notAllowed: 1, remaining: 2 }, library: { moved: 1, failed: 0, remaining: 0 } });
  const after = (await db.collection('submissions').findOne({ _id: photo._id }))!;
  for (const field of ['imageUrl', 'finalImageUrl', 'originalImageUrl', 'previewImageUrl']) assert.ok(after[field].startsWith(STORE), field);
  assert.equal(after.userName, 'x');
  assert.equal(after.imageCopies.find((copy: { store: string }) => copy.store === 'imgbb').url, ibb('a/1.jpg'));
  const failed = (await db.collection('submissions').findOne({ _id: gone._id }))!;
  assert.deepEqual([failed.imageUrl, failed.servingMoveFailedAt], [ibb('gone/2.jpg'), '2027-01-01T10:00:00.000Z']);
  assert.equal((await db.collection('submissions').findOne({ _id: tryOn._id }))!.imageUrl, ibb('a/4.jpg'));
  const movedFrame = (await db.collection('frames').findOne({ _id: frame._id }))!;
  assert.ok(movedFrame.imageUrl.startsWith(STORE));
  assert.deepEqual(movedFrame.servingMove.from, { imageUrl: ibb('f/1.png') });
});

test('when the copy cannot be read back, the address stays as it was', async () => {
  const photo = { _id: new ObjectId(), createdAt: '2026-06-01T00:00:00.000Z', imageUrl: ibb('a/1.jpg') };
  const { db } = fakeDb({ submissions: [photo], frames: [], landing_pages: [], slideshows: [] });
  const result = await runServingMove(db, await setup(false));
  assert.equal(result.photos.failed, 1);
  assert.equal((await db.collection('submissions').findOne({ _id: photo._id }))!.imageUrl, ibb('a/1.jpg'));
});
