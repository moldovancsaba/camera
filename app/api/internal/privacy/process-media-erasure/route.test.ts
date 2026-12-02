import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { ObjectId } from 'mongodb';

type Doc = Record<string, unknown>;
type RouteModule = typeof import('./route');
const importRoute = (caseId: string) => import('./route?case=' + caseId) as Promise<RouteModule>;
const mediaReal = await import('@/lib/privacy/media-erasure');
const erasureReal = await import('@/lib/privacy/erasure');
const CRON = 'm'.repeat(40);
const BLOB_URL = 'https://abc123.public.blob.vercel-storage.com/photo.jpg';

/** A deep copy that keeps ObjectId instances (structuredClone drops their prototype). */
const clone = <T,>(value: T): T => (value instanceof ObjectId
  ? value
  : Array.isArray(value)
    ? (value.map(clone) as T)
    : value && typeof value === 'object'
      ? (Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clone(v)])) as T)
      : value);

const claimable = (row: Doc) => row.mediaWorkerRelease === mediaReal.MEDIA_WORKER_RELEASE || typeof row.mediaRedriveApprovedAt === 'string';

function apply(row: Doc, update: { $set?: Doc; $unset?: Doc }) {
  for (const [key, value] of Object.entries(update.$set ?? {})) row[key] = clone(value);
  for (const key of Object.keys(update.$unset ?? {})) delete row[key];
}

/** The receipts collection as mongodb driver 6 behaves: findOneAndUpdate returns the document itself, not `{ value }`. */
function fakeDb(rows: Doc[]) {
  const writes: string[] = [];
  const receipts = {
    async findOneAndUpdate(filter: Doc, update: { $set?: Doc }, options: Doc) {
      assert.equal(options.includeResultMetadata, false, 'the worker asks for the document shape explicitly');
      assert.ok(JSON.stringify(filter).includes(JSON.stringify(mediaReal.MEDIA_WORKER_CLAIMABLE_FILTER)), 'the claim carries the release hold');
      const row = rows.find((r) => r.status === 'media_pending' && claimable(r));
      if (!row) return null;
      writes.push('claim');
      apply(row, update);
      return clone(row);
    },
    async updateOne(filter: Doc, update: { $set?: Doc; $unset?: Doc }) {
      const row = rows.find((r) => String(r._id) === String(filter._id)
        && (filter.mediaLeaseToken === undefined || r.mediaLeaseToken === filter.mediaLeaseToken)
        && (filter.status === undefined || r.status === filter.status));
      if (!row) return { matchedCount: 0, modifiedCount: 0 };
      writes.push('update');
      apply(row, update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async updateMany(filter: Doc, update: { $set?: Doc }) {
      writes.push('updateMany');
      const hit = rows.filter((r) => ['media_pending', 'media_processing'].includes(String(r.status)) && !claimable(r));
      assert.ok(JSON.stringify(filter).includes('$nor'));
      for (const row of hit) apply(row, update);
      return { matchedCount: hit.length, modifiedCount: hit.length };
    },
    async findOne(filter: Doc) {
      return clone(rows.find((r) => String(r._id) === String(filter._id)) ?? null);
    },
  };
  const submissions = { findOne: async () => null };
  return { db: { collection: (name: string) => (name === 'submissions' ? submissions : receipts) }, writes };
}

function setup(t: import('node:test').TestContext, rows: Doc[], options: { onDelete?: () => void } = {}) {
  const fake = fakeDb(rows);
  process.env.CRON_SECRET = CRON;
  const deleted: string[] = [];
  t.mock.module('@/lib/db/mongodb', { exports: { connectToDatabase: async () => fake.db } });
  t.mock.module('@/lib/privacy/internal', { exports: { requireCameraPrivacyMediaKey: () => 'k'.repeat(40) } });
  t.mock.module('@/lib/privacy/erasure', { exports: { ...erasureReal, decryptMediaReferences: () => ({ imageUrl: BLOB_URL }) } });
  t.mock.module('@/lib/privacy/media-erasure', {
    exports: {
      ...mediaReal,
      collectMediaReferences: () => [{ refIndex: 0, provider: 'blob', url: BLOB_URL, deleteUrl: null, variants: ['imageUrl'] }],
      deleteAndVerifyMediaReference: async (ref: { url: string }) => {
        deleted.push(ref.url);
        options.onDelete?.();
        return { state: 'deleted' };
      },
    },
  });
  return { ...fake, deleted };
}

const get = () => new NextRequest('http://localhost/api/internal/privacy/process-media-erasure', { headers: { authorization: `Bearer ${CRON}` } });
const post = (body: unknown) => new NextRequest('http://localhost/api/internal/privacy/process-media-erasure', {
  method: 'POST',
  headers: { authorization: `Bearer ${CRON}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const receipt = (extra: Doc = {}): Doc => ({
  _id: new ObjectId(),
  requestId: '123e4567-e89b-42d3-a456-426614174000',
  status: 'media_pending',
  createdAt: '2026-12-02T10:00:00.000Z',
  mediaReferences: { version: 1, algorithm: 'aes-256-gcm', iv: 'x', tag: 'y', ciphertext: 'z' },
  mediaWorkerRelease: mediaReal.MEDIA_WORKER_RELEASE,
  ...extra,
});

test('a claimed receipt (driver 6 document shape) is processed: files deleted, verified absent, references unset', async (t) => {
  const row = receipt();
  const { deleted } = setup(t, [row]);
  const { GET } = await importRoute('process');
  const data = ((await (await GET(get())).json()) as { data: Doc }).data;
  assert.equal(data.processed, 1, 'the earlier code answered processed: 0 here');
  assert.deepEqual(deleted, [BLOB_URL]);
  assert.equal(row.status, 'media_erased');
  assert.equal(typeof row.mediaErasedAt, 'string');
  assert.equal(row.mediaReferences, undefined);
  assert.equal(row.mediaLeaseToken, undefined);
  const tasks = row.mediaTasks as Array<Doc>;
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].status, 'deleted');
  assert.equal(typeof tasks[0].verifiedAbsentAt, 'string');
});

test('an older receipt without the release marker waits for approval and nothing is deleted', async (t) => {
  const row = receipt({ mediaWorkerRelease: undefined });
  const { deleted, writes } = setup(t, [row]);
  const { GET } = await importRoute('held');
  const data = ((await (await GET(get())).json()) as { data: Doc }).data;
  assert.equal(data.processed, 0);
  assert.deepEqual(deleted, []);
  assert.deepEqual(writes, []);
  assert.equal(row.status, 'media_pending');
});

test('approve_backlog marks only older media-stage receipts, field-scoped, and the worker then takes them', async (t) => {
  const older = receipt({ mediaWorkerRelease: undefined });
  const done = receipt({ mediaWorkerRelease: undefined, status: 'media_erased' });
  const { deleted } = setup(t, [older, done]);
  const { GET, POST } = await importRoute('approve');
  const approved = ((await (await POST(post({ approve_backlog: true }))).json()) as { data: Doc }).data;
  assert.equal(approved.approved, 1);
  assert.equal(typeof older.mediaRedriveApprovedAt, 'string');
  assert.equal(done.mediaRedriveApprovedAt, undefined);
  await GET(get());
  assert.deepEqual(deleted, [BLOB_URL]);
  assert.equal(older.status, 'media_erased');
  assert.equal((await POST(post({ approve_backlog: true, extra: 1 }))).status, 400);
});

test('a receipt without references goes to media_review_required', async (t) => {
  const row = receipt({ mediaReferences: undefined });
  const { deleted } = setup(t, [row]);
  const { GET } = await importRoute('missing');
  await GET(get());
  assert.deepEqual(deleted, []);
  assert.equal(row.status, 'media_review_required');
  assert.equal(row.mediaLastErrorCode, 'media_reference_missing');
});

test('a lost lease leaves the other worker in charge: the final write does not land', async (t) => {
  const row = receipt();
  setup(t, [row], { onDelete: () => { row.mediaLeaseToken = 'another-worker'; } });
  const { GET } = await importRoute('lease');
  await GET(get());
  assert.equal(row.status, 'media_processing');
  assert.equal(row.mediaLeaseToken, 'another-worker');
  assert.equal(typeof row.mediaReferences, 'object', 'references are kept until the lease holder finishes');
});
