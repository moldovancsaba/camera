import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { NextRequest } from 'next/server';

import { pledgeLookupKey } from '@/lib/savetheworld/lookup-key';

process.env.SESSION_SECRET = 'a1b2c3'.repeat(8);
const ID = '650000000000000000000001';
const apiReal = await import('@/lib/api');
type RouteModule = typeof import('./route');
const importRoute = (caseId: string) => import('./route?case=' + caseId) as Promise<RouteModule>;

function setup(t: TestContext, submission: Record<string, unknown> | null) {
  t.mock.module('@/lib/api', { exports: { ...apiReal, checkRateLimit: async () => undefined } });
  t.mock.module('@/lib/savetheworld/internal', { exports: { assertInternalSavetheworldSecret: () => undefined } });
  t.mock.module('@/lib/db/mongodb', {
    exports: {
      connectToDatabase: async () => ({
        collection: (name: string) => ({
          findOne: async () => (name === 'events' ? { _id: 'e', eventId: 'event-uuid' } : submission),
          find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [submission] }) }) }),
          countDocuments: async () => 1,
        }),
      }),
    },
  });
}

const lookup = (id: string, key = pledgeLookupKey(id)) => new NextRequest(`http://localhost/api/internal/savetheworld/pledges?eventId=event-uuid&submissionId=${id}${key ? `&k=${key}` : ''}`);
const pledgesOf = async (response: Response) => ((await response.json()) as { data: { pledges: unknown[] } }).data.pledges;

for (const reviewStatus of ['pending_review', 'rejected']) {
  test(`the private lookup of a ${reviewStatus} photo shows nothing`, async (t) => {
    setup(t, { submissionId: 's1', reviewStatus, userName: 'Ann', createdAt: 'x' });
    const { GET } = await importRoute(`private-${reviewStatus}`);
    assert.deepEqual(await pledgesOf(await GET(lookup(ID))), []);
  });
}

for (const reviewStatus of ['approved', undefined]) {
  test(`the private lookup of a photo that is ${reviewStatus ?? 'from before vetting'} still shows it to its owner`, async (t) => {
    setup(t, { submissionId: 's1', reviewStatus, imageUrl: 'https://store.test/a.jpg', userName: 'Ann', createdAt: 'x' });
    const { GET } = await importRoute(`private-${String(reviewStatus)}`);
    const pledges = (await pledgesOf(await GET(lookup(ID)))) as Array<{ imageUrl: string }>;
    assert.equal(pledges[0]?.imageUrl, 'https://store.test/a.jpg');
  });
}

test('the private lookup shows nothing without the key of that photo', async (t) => {
  setup(t, { submissionId: 's1', imageUrl: 'https://store.test/a.jpg', userName: 'Ann', createdAt: 'x' });
  const { GET } = await importRoute('private-no-key');
  for (const request of [lookup(ID, ''), lookup(ID, 'wrong'), lookup(ID, pledgeLookupKey('650000000000000000000002')), lookup('submission_1700000000000')]) {
    assert.deepEqual(await pledgesOf(await GET(request)), []);
  }
});

test('the wall shows the name a person gave and never an e-mail address', async (t) => {
  for (const [caseId, names, shown] of [['given', { guestContact: { name: 'Ann' }, userName: 'x@example.com' }, 'Ann'], ['address', { userName: 'x@example.com' }, null]] as const) {
    await t.test(caseId, async (t) => {
      setup(t, { submissionId: 's1', imageUrl: 'https://store.test/a.jpg', createdAt: 'x', ...names });
      const { GET } = await importRoute(`wall-${caseId}`);
      const [pledge] = (await pledgesOf(await GET(new NextRequest('http://localhost/api/internal/savetheworld/pledges?eventId=event-uuid')))) as Array<{ name: unknown }>;
      assert.equal(pledge.name, shown);
    });
  }
});
