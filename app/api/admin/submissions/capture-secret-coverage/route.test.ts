import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';

const apiReal = await import('@/lib/api');
type RouteModule = typeof import('./route');
const importRoute = (caseId: string) => import('./route?case=' + caseId) as Promise<RouteModule>;

function setup(t: import('node:test').TestContext, session: Record<string, unknown> | null) {
  const filters: unknown[] = [];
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
  t.mock.module('@/lib/db/mongodb', {
    exports: {
      connectToDatabase: async () => ({
        collection: () => ({ countDocuments: async (f: Record<string, unknown>) => (filters.push(f), 'captureSecretHash' in f ? 409 : 412) }),
      }),
    },
  });
  return { filters };
}

const get = (q = '?since=2026-12-05T00:00:00Z') => new NextRequest('http://localhost/api/admin/submissions/capture-secret-coverage' + q);

test('no session is 401', async (t) => {
  setup(t, null);
  assert.equal((await (await importRoute('anon')).GET(get())).status, 401);
});

test('a non-admin is refused', async (t) => {
  setup(t, { appRole: 'user' });
  assert.equal((await (await importRoute('user')).GET(get())).status, 403);
});

test('a global admin reads the coverage counts since a time', async (t) => {
  const { filters } = setup(t, { appRole: 'admin' });
  const { GET } = await importRoute('ok');
  const body = (await (await GET(get())).json()) as { data: Record<string, unknown> };
  assert.deepEqual(body.data, { since: '2026-12-05T00:00:00.000Z', total: 412, withHash: 409, withoutHash: 3 });
  assert.equal(JSON.stringify(filters[0]).includes('2026-12-05T00:00:00.000Z'), true);
  assert.equal((await GET(get('?since=nope'))).status, 400);
});
