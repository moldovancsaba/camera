import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { ObjectId } from 'mongodb';

type Doc = Record<string, unknown>;
const apiReal = await import('@/lib/api');
const mediaReal = await import('@/lib/privacy/media-erasure');
type RouteModule = typeof import('./route');
const importRoute = (caseId: string) => import('./route?case=' + caseId) as Promise<RouteModule>;
const BLOB_URL = 'https://abc123.public.blob.vercel-storage.com/photo.jpg';

function setup(t: import('node:test').TestContext, session: Doc | null) {
  const writes: string[] = [];
  const rows: Doc[] = [
    {
      _id: new ObjectId('0000000000000000000000aa'),
      requestId: '123e4567-e89b-42d3-a456-426614174000',
      status: 'media_processing',
      createdAt: '2026-11-20T10:00:00.000Z',
      mediaReferences: { version: 1 },
    },
    {
      _id: new ObjectId('0000000000000000000000bb'),
      requestId: '123e4567-e89b-42d3-a456-426614174001',
      status: 'media_pending',
      createdAt: '2026-12-02T10:00:00.000Z',
      mediaWorkerRelease: mediaReal.MEDIA_WORKER_RELEASE,
      mediaTasks: [
        { taskId: 'media-0', refIndex: 0, provider: 'blob', variants: [], status: 'deleted', attempt: 1, nextAttemptAt: 'x', verifiedAbsentAt: 'y' },
        { taskId: 'media-1', refIndex: 1, provider: 'imgbb', variants: [], status: 'retry', attempt: 2, nextAttemptAt: 'x', lastErrorCode: 'imgbb_delete_link_unavailable' },
      ],
      mediaReferences: { version: 1 },
    },
  ];
  const collection = new Proxy({}, {
    get(_target, name: string) {
      if (name === 'countDocuments') return async (filter: Doc) => rows.filter((r) => r.status === filter.status).length;
      if (name === 'find') {
        return () => {
          const chain = { sort: () => chain, limit: () => chain, toArray: async () => rows };
          return chain;
        };
      }
      return async () => { writes.push(name); return {}; };
    },
  });
  t.mock.module('@/lib/api', {
    exports: {
      ...apiReal,
      checkRateLimit: async () => undefined,
      requireAdmin: async () => {
        if (!session) throw apiReal.apiUnauthorized();
        if (session.appRole !== 'admin' && session.appRole !== 'superadmin') throw apiReal.apiForbidden('Admin access required for this app');
        if (session.appAccess === false) throw apiReal.apiForbidden('No access to this app');
        return session;
      },
    },
  });
  t.mock.module('@/lib/db/mongodb', { exports: { connectToDatabase: async () => ({ collection: () => collection }) } });
  t.mock.module('@/lib/privacy/erasure', { exports: { decryptMediaReferences: () => ({ imageUrl: BLOB_URL }) } });
  t.mock.module('@/lib/privacy/media-erasure', {
    exports: {
      ...mediaReal,
      collectMediaReferences: () => [
        { refIndex: 0, provider: 'blob', url: BLOB_URL, deleteUrl: null, variants: [] },
        { refIndex: 1, provider: 'imgbb', url: 'https://i.ibb.co/x/y.jpg', deleteUrl: 'https://ibb.co/x/delete', variants: [] },
      ],
      probeMediaReference: async (ref: { provider: string }) => (ref.provider === 'blob' ? 'present' : 'unknown'),
    },
  });
  process.env.CAMERA_PRIVACY_MEDIA_KEY = 'k'.repeat(40);
  return { writes };
}

const get = (query = '') => new NextRequest('http://localhost/api/admin/privacy/media-erasure-receipts' + query);

test('no session answers 401', async (t) => {
  setup(t, null);
  assert.equal((await (await importRoute('anon')).GET(get())).status, 401);
});

test('a revoked admin gets 403', async (t) => {
  setup(t, { appRole: 'admin', appAccess: false });
  assert.equal((await (await importRoute('revoked')).GET(get())).status, 403);
});

test('limit outside 1-200 is a 400', async (t) => {
  setup(t, { appRole: 'admin' });
  const { GET } = await importRoute('limit');
  assert.equal((await GET(get('?limit=0'))).status, 400);
  assert.equal((await GET(get('?limit=201'))).status, 400);
  assert.equal((await GET(get('?limit=abc'))).status, 400);
});

test('a global admin sees counts, request ids, short refs, the held backlog and probe counts, never an address; nothing is written', async (t) => {
  const { writes } = setup(t, { appRole: 'admin' });
  const response = await (await importRoute('ok')).GET(get('?probe=1'));
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.ok(!text.includes('http'), 'no URL, delete link or object key in the answer');
  const data = (JSON.parse(text) as { data: { counts: Doc; receipts: Doc[] } }).data;
  assert.deepEqual(data.counts, { media_pending: 1, media_processing: 1, media_review_required: 0, media_failed: 0, media_erased: 0 });
  const [older, current] = data.receipts;
  assert.equal(older.photoRef, '000000aa');
  assert.equal(older.awaitingApproval, true);
  assert.equal(older.taskCount, 2, 'references decrypted on the server when there are no tasks yet');
  assert.deepEqual(older.probe, { present: 1, absent: 0, unknown: 1 });
  assert.equal(current.awaitingApproval, false);
  assert.equal(current.taskCount, 2);
  assert.equal(current.tasksDone, 1);
  assert.deepEqual(current.errorCodes, ['imgbb_delete_link_unavailable']);
  assert.deepEqual(current.probe, { present: 0, absent: 0, unknown: 1 }, 'only the task not yet verified absent is probed');
  assert.deepEqual(writes, []);
});
