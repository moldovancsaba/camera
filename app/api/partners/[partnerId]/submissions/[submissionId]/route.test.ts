import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { NextRequest } from 'next/server';
import { ObjectId } from 'mongodb';

const apiReal = await import('@/lib/api');
const authorizationReal = await import('@/lib/partners/authorization');
const SUBMISSION = new ObjectId().toHexString();

async function hide(t: TestContext, caseId: string, world: { admin?: boolean; photo: Record<string, unknown>; events?: object[]; deleted?: object[] }) {
  const updates: unknown[] = [];
  t.mock.method(console, 'log', () => {});
  t.mock.module('@/lib/api', { exports: { ...apiReal, requireAuth: async () => ({ user: { id: 'u', email: 'u@example.com' }, appAccess: true, appRole: world.admin ? 'admin' : 'user' }) } });
  // The caller is a manager of partner P in every case.
  t.mock.module('@/lib/partners/authorization', { exports: { ...authorizationReal, assertPartnerWorkspaceAccess: async () => ({ role: 'manager' }) } });
  t.mock.module('@/lib/db/mongodb', {
    exports: {
      connectToDatabase: async () => ({
        collection: (name: string) => ({
          findOne: async () => ({ partnerId: 'P', ...world.photo }),
          find: () => ({ toArray: async () => (name === 'events' ? world.events : name === 'events_deleted' ? world.deleted : undefined) ?? [] }),
          updateOne: async (_filter: unknown, update: unknown) => { updates.push(update); return { modifiedCount: 1 }; },
          countDocuments: async () => 0,
        }),
      }),
    },
  });
  const { DELETE } = (await import('./route?case=' + caseId)) as typeof import('./route');
  const response = await DELETE(new NextRequest('http://localhost/x', { method: 'DELETE' }), { params: Promise.resolve({ partnerId: 'P', submissionId: SUBMISSION }) });
  return [response.status, updates.length];
}

for (const [caseId, world, expected] of [
  ['own-event', { photo: { eventId: 'e1' }, events: [{ partnerId: 'P' }] }, [200, 1]],
  ['deleted-event', { photo: { eventIds: ['e1'] }, deleted: [{ partnerId: 'P' }] }, [200, 1]],
  ['taken-out-of-its-event', { photo: { eventIds: [], hiddenFromEvents: ['e1'] }, events: [{ partnerId: 'P' }] }, [200, 1]],
  ['event-of-another-partner', { photo: { eventId: 'e1' }, events: [{ partnerId: 'Q' }] }, [400, 0]],
  ['no-event', { photo: {} }, [403, 0]],
  ['no-event-global-admin', { admin: true, photo: {} }, [200, 1]],
  ['other-partner-global-admin', { admin: true, photo: { partnerId: 'Q' } }, [400, 0]],
] as const) {
  test(`hiding a photo from a partner: ${caseId}`, async (t) => {
    assert.deepEqual(await hide(t, caseId, world as unknown as Parameters<typeof hide>[2]), expected);
  });
}
