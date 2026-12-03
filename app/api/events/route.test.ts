import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { fakeDb } from '@/lib/library/fake-db';

const apiReal = await import('@/lib/api');
const ADMIN = { appRole: 'admin', user: { id: 'admin-1', email: 'admin@example.com', name: 'Admin' } };

test('new events start without a welcome sample selfie and keep generated frames opt-in', async (t) => {
  const seeded = fakeDb({ partners: [{ partnerId: 'partner-1', name: 'Partner' }], events: [] });
  t.mock.module('@/lib/db/mongodb', { exports: { connectToDatabase: async () => seeded.db } });
  t.mock.module('@/lib/api', { exports: { ...apiReal, requireAuth: async () => ADMIN } });
  t.mock.module('@/lib/partners/authorization', {
    exports: {
      getPartnerScopedAccessForPartner: async () => ({ allowed: true, role: 'admin', partnerId: 'partner-1' }),
      isGlobalAdminSession: () => true,
      listAccessiblePartnerIds: async () => ['partner-1'],
    },
  });
  t.mock.module('@/lib/db/events', { exports: { inheritPartnerDefaults: async () => ({ brandColor: 'black', brandBorderColor: 'white', brandColorsOverridden: false, frames: [], framesOverridden: false, logos: [], logosOverridden: false }) } });
  t.mock.module('@/lib/screen/new-event-screen', { exports: { scheduleScreenForNewEvent: () => undefined } });
  t.mock.module('@/lib/short-links/store', { exports: { trackedSlugExists: async () => false } });

  const routePath = './route?case=' + 'new-event-defaults';
  const { POST } = await import(routePath);
  const response = await POST(new NextRequest('http://localhost/api/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'New event', partnerId: 'partner-1' }),
  }));

  assert.equal(response.status, 201);
  const body = await response.json() as { data: { event: { slots: Record<string, unknown>; generatedFrameEnabled: boolean } } };
  assert.deepEqual(body.data.event.slots, { selfie: { useDefault: false } });
  assert.equal(body.data.event.generatedFrameEnabled, false);
  assert.equal(seeded.data.events.length, 1);
});

function listSetup(t: import('node:test').TestContext, session: Record<string, unknown>, accessible: string[]) {
  const seeded = fakeDb({
    partners: [{ partnerId: 'partner-1' }, { partnerId: 'partner-2' }],
    events: [
      { eventId: 'e1', name: 'Vasas home', partnerId: 'partner-1', isActive: true, createdAt: '2026-11-01' },
      { eventId: 'e2', name: 'AC Milan (U19)', partnerId: 'partner-2', isActive: true, createdAt: '2026-11-02' },
      { eventId: 'e3', name: 'AC Milan U19 friendly', partnerId: 'partner-2', isActive: true, createdAt: '2026-11-03' },
    ],
  });
  t.mock.module('@/lib/db/mongodb', { exports: { connectToDatabase: async () => seeded.db } });
  t.mock.module('@/lib/api', { exports: { ...apiReal, requireAuth: async () => session } });
  t.mock.module('@/lib/partners/authorization', {
    exports: {
      getPartnerScopedAccessForPartner: async () => ({ allowed: false }),
      isGlobalAdminSession: (s: { appRole?: string }) => s.appRole === 'admin' || s.appRole === 'superadmin',
      listAccessiblePartnerIds: async () => accessible,
    },
  });
}

async function list(caseId: string, query: string) {
  const { GET } = await import('./route?case=' + caseId);
  const response = await GET(new NextRequest('http://localhost/api/events' + query));
  return { status: response.status as number, body: (await response.json()) as { data?: { events: Array<{ eventId: string }>; pagination: { total: number } } } };
}

const PARTNER_USER = { appRole: 'user', user: { id: 'u-1', email: 'manager@example.com' } };

test('GET: a partner user cannot list another partner\'s events with ?partnerId', async (t) => {
  listSetup(t, PARTNER_USER, ['partner-1']);
  const foreign = await list('foreign-partner', '?partnerId=partner-2');
  assert.equal(foreign.status, 200);
  assert.deepEqual(foreign.body.data?.events, []);
  assert.equal(foreign.body.data?.pagination.total, 0);
  const own = await list('own-partner', '');
  assert.deepEqual(own.body.data?.events.map((e) => e.eventId), ['e1']);
});

test('GET: a global admin may filter any partner', async (t) => {
  listSetup(t, ADMIN, ['partner-1', 'partner-2']);
  const result = await list('admin-partner', '?partnerId=partner-2');
  assert.deepEqual(result.body.data?.events.map((e) => e.eventId).sort(), ['e2', 'e3']);
});

test('GET: a revoked session gets 403', async (t) => {
  listSetup(t, { ...PARTNER_USER, appAccess: false }, ['partner-1']);
  assert.equal((await list('revoked', '')).status, 403);
});

test('GET: a search with regex characters matches literally, and a long search is refused', async (t) => {
  listSetup(t, ADMIN, ['partner-1', 'partner-2']);
  const result = await list('literal-search', '?search=' + encodeURIComponent('AC Milan (U19)'));
  assert.deepEqual(result.body.data?.events.map((e) => e.eventId), ['e2']);
  assert.equal((await list('long-search', '?search=' + 'a'.repeat(101))).status, 400);
});

test('GET: the event picker of /admin/analytics finds events by name for a global admin, across partners, with its own request (security-embargo issue 12)', async (t) => {
  listSetup(t, ADMIN, ['partner-1', 'partner-2']);
  // The exact request components/admin/EventPicker.tsx sends: no partnerId, a typed name, limit 8.
  const result = await list('event-picker', '?search=' + encodeURIComponent('milan') + '&limit=8');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.data?.events.map((e) => e.eventId).sort(), ['e2', 'e3']);
  const vasas = await list('event-picker-vasas', '?search=' + encodeURIComponent('VASAS') + '&limit=8');
  assert.deepEqual(vasas.body.data?.events.map((e) => e.eventId), ['e1']);
});
