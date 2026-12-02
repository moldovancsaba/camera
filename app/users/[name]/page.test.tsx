import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { ObjectId } from 'mongodb';

type PageModule = typeof import('./page');
const importPage = (caseId: string) => import('./page?case=' + caseId) as Promise<PageModule>;
const params = (name: string) => ({ params: Promise.resolve({ name }) });
const isNotFound = (error: unknown) => /NEXT_HTTP_ERROR_FALLBACK;404|NEXT_NOT_FOUND/.test(String((error as { digest?: unknown })?.digest ?? error));
const isRedirect = (error: unknown) => /NEXT_REDIRECT/.test(String((error as { digest?: unknown })?.digest ?? error));

function setup(t: TestContext, session: Record<string, unknown> | null, rows: Array<Record<string, unknown>> = []) {
  const reads: Array<{ filter: unknown; options: unknown; sort?: unknown; limit?: number }> = [];
  t.mock.module('@/lib/auth/session', { exports: { getSession: async () => session } });
  t.mock.module('@/lib/admin/build-user-management-props', { exports: { buildUserManagementPropsFromSubmissions: async () => null } });
  t.mock.module('@/lib/db/mongodb', {
    exports: {
      connectToDatabase: async () => ({
        collection: () => ({
          find: (filter: unknown, options: unknown) => {
            const read: { filter: unknown; options: unknown; sort?: unknown; limit?: number } = { filter, options };
            reads.push(read);
            const chain = {
              sort: (spec: unknown) => ((read.sort = spec), chain),
              limit: (n: number) => ((read.limit = n), chain),
              toArray: async () => rows,
            };
            return chain;
          },
        }),
      }),
    },
  });
  return { reads };
}

test('no session is sent to sign-in and nothing is read', async (t) => {
  const { reads } = setup(t, null);
  const { default: Page } = await importPage('anon');
  await assert.rejects(Page(params('Anonymous_User')), isRedirect);
  assert.equal(reads.length, 0);
});

test('a signed-in non-admin and an admin whose app access was revoked get the 404 page', async (t) => {
  const { reads } = setup(t, { appRole: 'user', user: { id: 'u' } });
  await assert.rejects((await importPage('user')).default(params('Anna_Kiss')), isNotFound);
  t.mock.reset();
  setup(t, { appRole: 'admin', appAccess: false, user: { id: 'a' } });
  await assert.rejects((await importPage('revoked')).default(params('Anna_Kiss')), isNotFound);
  assert.equal(reads.length, 0);
});

test('an admin gets one projected, sorted read capped at 500, and nothing is written to the console', async (t) => {
  const rows = [
    { _id: new ObjectId(), userInfo: { name: 'Anna Kiss', email: 'anna@example.com' }, eventId: 'e1', eventName: 'Derby', createdAt: '2026-11-02T10:00:00.000Z', consents: [{ pageId: 'p', pageType: 'accept', checkboxText: 'Yes', acceptedAt: '2026-11-02T10:00:00.000Z' }], imageUrl: 'https://store.test/a.jpg' },
    { _id: new ObjectId(), userInfo: { name: 'Anna Kiss', email: 'anna@example.com' }, eventId: 'e1', createdAt: '2026-11-01T10:00:00.000Z', imageUrl: 'https://store.test/b.jpg', mediaHealth: { broken: true } },
  ];
  const { reads } = setup(t, { appRole: 'admin', user: { id: 'a', email: 'admin@example.test' } }, rows);
  const logged: unknown[] = [];
  const original = { log: console.log, error: console.error };
  console.error = (...args: unknown[]) => { logged.push(args); };
  let element: unknown;
  try {
    element = await (await importPage('admin')).default(params('Anna_Kiss'));
  } finally {
    console.error = original.error;
  }
  assert.ok(element);
  assert.equal(reads.length, 1);
  assert.deepEqual(reads[0].sort, { createdAt: -1 });
  assert.equal(reads[0].limit, 500);
  const projection = (reads[0].options as { projection: Record<string, number> }).projection;
  assert.equal(projection.userInfo, 1);
  assert.equal(projection.metadata, undefined, 'only the fields the page shows are read');
  assert.ok(JSON.stringify(reads[0].filter).includes('privacyErasure.state'));
  assert.deepEqual(logged, []);
});

test('an invalid name is a 404 without a read', async (t) => {
  const { reads } = setup(t, { appRole: 'admin', user: { id: 'a' } });
  await assert.rejects((await importPage('bad-name')).default(params('(a+)+$')), isNotFound);
  assert.equal(reads.length, 0);
});

test('the page source has no console call', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('./page.tsx', import.meta.url), 'utf8');
  assert.equal(/console\./.test(source), false);
});
