import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';

const apiReal = await import('@/lib/api');
type RouteModule = typeof import('./route');
const importRoute = (caseId: string) => import('./route?case=' + caseId) as Promise<RouteModule>;

type Doc = Record<string, unknown>;

function setup(t: import('node:test').TestContext, session: Doc | null) {
  const writes: string[] = [];
  const rows: Doc[] = [
    { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', createdAt: '2026-12-02T10:00:00.000Z' },
    { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', createdAt: '2026-11-02T10:00:00.000Z' },
  ];
  const collection = new Proxy({}, {
    get(_target, name: string) {
      if (name === 'countDocuments') return async () => 2;
      if (name === 'find') {
        return () => {
          const chain = { sort: () => chain, limit: () => chain, toArray: async () => rows };
          return chain;
        };
      }
      return async () => { writes.push(name); return {}; };
    },
  });
  const requireAuth = async () => {
    if (!session) throw apiReal.apiUnauthorized();
    return session;
  };
  t.mock.module('@/lib/api', {
    exports: {
      ...apiReal,
      checkRateLimit: async () => undefined,
      requireAdmin: async () => {
        const s = (await requireAuth()) as Doc;
        if (s.appRole !== 'admin' && s.appRole !== 'superadmin') throw apiReal.apiForbidden('Admin access required for this app');
        if (s.appAccess === false) throw apiReal.apiForbidden('No access to this app');
        return s;
      },
    },
  });
  t.mock.module('@/lib/db/mongodb', { exports: { connectToDatabase: async () => ({ collection: () => collection }) } });
  return { writes };
}

const get = () => new NextRequest('http://localhost/api/admin/privacy/cleanup-preview');

test('no session answers 401', async (t) => {
  setup(t, null);
  assert.equal((await (await importRoute('anon')).GET(get())).status, 401);
});

test('a global admin whose app access was revoked gets 403', async (t) => {
  setup(t, { appRole: 'admin', appAccess: false, user: { id: 'u' } });
  assert.equal((await (await importRoute('revoked')).GET(get())).status, 403);
});

test('a non-admin gets 403', async (t) => {
  setup(t, { appRole: 'user', user: { id: 'u' } });
  assert.equal((await (await importRoute('user')).GET(get())).status, 403);
});

test('a global admin gets counts and short refs only, and nothing is written', async (t) => {
  const { writes } = setup(t, { appRole: 'admin', user: { id: 'u' } });
  const response = await (await importRoute('ok')).GET(get());
  assert.equal(response.status, 200);
  const data = ((await response.json()) as { data: Doc }).data;
  assert.equal(data.version, 1);
  assert.equal(data.cutoff, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(data.candidates, { consent_due: 2, consent_unknown: 2, audit_unverified: 2, identity_due: 2, legacy_no_contact: 2 });
  assert.equal(data.preCutoffCandidates, 1, 'the in-loop rule is applied to whatever the filters return');
  assert.equal(data.ownerAuthorizedCandidates, 0);
  assert.deepEqual(data.preCutoffHeld, { consentPending: 2, consentExpiring: 2, retentionPendingErasure: 2, consentExpired: 2 });
  assert.deepEqual(data.sampleRefs, ['aaaaaaaa', 'bbbbbbbb']);
  assert.deepEqual(writes, []);
});
