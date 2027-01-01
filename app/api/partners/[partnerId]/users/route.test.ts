import assert from 'node:assert/strict';
import { test } from 'node:test';

test('access to a partner needs a real e-mail address', async (t) => {
  const saved: string[] = [];
  t.mock.module('@/lib/db/mongodb', { exports: { connectToDatabase: async () => ({ collection: () => ({ findOne: async () => ({ partnerId: 'p1', name: 'Club' }) }) }) } });
  t.mock.module('@/lib/partners/access', { exports: { getPartnerAccessSummary: async () => ({}), upsertPartnerUserAccess: async (_db: unknown, row: { userEmail: string }) => { saved.push(row.userEmail); return { accessId: 'a1', ...row }; } } });
  t.mock.module('@/lib/api', {
    exports: {
      requireAdmin: async () => ({ user: { id: 'admin' } }),
      withErrorHandler: (handler: unknown) => handler,
      apiBadRequest: (message: string) => new Error(message),
      apiNotFound: (message: string) => new Error(message),
      apiSuccess: (data: unknown) => data,
      apiCreated: (data: unknown) => data,
    },
  });
  const { POST } = await import('./route');
  const post = (userEmail: string) => (POST as unknown as (request: unknown, context: unknown) => Promise<unknown>)(
    { json: async () => ({ userEmail, appKey: 'events', role: 'viewer' }) },
    { params: Promise.resolve({ partnerId: '6a6ce1a0506609d57a6f1d91' }) },
  );
  for (const wrong of ['', 'abc', 'abc@club']) await assert.rejects(post(wrong), /full e-mail address/);
  await post(' Right@Example.com ');
  assert.deepEqual(saved, ['right@example.com']);
});
