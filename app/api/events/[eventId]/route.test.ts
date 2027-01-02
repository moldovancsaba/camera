import assert from 'node:assert/strict';
import { CAMERA_DEFAULT_CTA_BRAND_COLOR, CAMERA_STAGE_WHITE, EVENT_THEME_DEFAULT } from '@/lib/gds/tokens/colors';
import { test, type TestContext } from 'node:test';
import { NextRequest } from 'next/server';
import { ObjectId } from 'mongodb';
import { GUEST_EVENT_FIELDS } from '@/lib/events/guest-payload';

const apiReal = await import('@/lib/api');
const authorizationReal = await import('@/lib/partners/authorization');
const redrawReal = await import('@/lib/screen/welcome-redraw');

const EVENT_ID = new ObjectId().toString();
let ipCounter = 0;

type RouteModule = typeof import('./route');

function importRouteModule(caseId: string): Promise<RouteModule> {
  const specifier = './route?case=' + caseId;
  return import(specifier) as Promise<RouteModule>;
}

const WHO_ARE_YOU_PAGE = {
  pageId: 'who',
  pageType: 'who-are-you',
  order: 1,
  isActive: true,
  config: { title: 'Who are you?', buttonText: 'Next', nameLabel: 'Name', emailLabel: 'Email' },
};

interface Harness {
  updates: Array<Record<string, unknown>>;
}

function mockDeps(
  t: TestContext,
  options: { event: Record<string, unknown>; session?: Record<string, unknown> | null; partnerAllowed?: boolean; partner?: Record<string, unknown>; goneAddresses?: string[]; frameRows?: Array<Record<string, unknown>> }
): Harness {
  const h: Harness = { updates: [] };
  const event = { _id: new ObjectId(EVENT_ID), isActive: true, ...options.event };
  const session = options.session ?? null;
  t.mock.module('server-only', { exports: {} });
  t.mock.module('@/lib/api', {
    exports: {
      ...apiReal,
      optionalAuth: async () => session,
      requireAuth: async () => {
        if (!session) throw apiReal.apiError('Unauthorized', 401);
        return session;
      },
    },
  });
  t.mock.module('@/lib/partners/authorization', {
    exports: {
      ...authorizationReal,
      getPartnerScopedAccessForEvent: async () => ({ allowed: options.partnerAllowed ?? false }),
    },
  });
  t.mock.module('@/lib/db/mongodb', {
    exports: {
      connectToDatabase: async () => ({
        collection: (name: string) => ({
          findOne: async () => (name === 'partners' && options.partner ? options.partner : event),
          find: () => ({ toArray: async () => (name === 'picture_health' ? (options.goneAddresses ?? []).map((_id) => ({ _id, broken: true })) : name === 'frames' ? (options.frameRows ?? []) : []) }),
          updateOne: async (_filter: unknown, update: { $set: Record<string, unknown> }) => {
            h.updates.push(update.$set);
            Object.assign(event, update.$set);
            return { matchedCount: 1 };
          },
        }),
      }),
    },
  });
  return h;
}

const params = { params: Promise.resolve({ eventId: EVENT_ID }) };

function getRequest(query = ''): NextRequest {
  ipCounter += 1;
  return new NextRequest(`http://localhost/api/events/${EVENT_ID}${query}`, { headers: { 'x-forwarded-for': `203.0.113.${ipCounter}` } });
}

function patchRequest(body: Record<string, unknown>): NextRequest {
  ipCounter += 1;
  return new NextRequest(`http://localhost/api/events/${EVENT_ID}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `203.0.113.${ipCounter}` },
    body: JSON.stringify(body),
  });
}

const STORED_VETTING = { required: true, updatedAt: '2026-10-06T00:00:00.000Z', updatedBy: 'admin@example.com' };
const ADMIN = { appRole: 'admin', user: { id: 'a1', email: 'admin@example.com', name: 'Admin' } };
const PARTNER_MANAGER = { appRole: 'none', user: { id: 'p1', email: 'manager@example.com', name: 'Manager' } };

const pageIds = (event: { customPages?: Array<{ pageId: string }> }) => (event.customPages ?? []).map((page) => page.pageId);

test('GET as a guest: a vetted event with no who-are-you page gets the default one first; the stored setting is not exposed', async (t) => {
  mockDeps(t, { event: { photoVetting: STORED_VETTING, photoModerationPrecheck: { enabled: true, updatedBy: 'admin@example.com' }, customPages: [] } });
  const { GET } = await importRouteModule('get-guest-vetted');
  const body = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: Record<string, unknown> & { customPages: Array<{ pageId: string; pageType: string }> } } };
  const event = body.data.event;
  assert.equal(event.photoVettingRequired, true);
  assert.equal('photoVetting' in event, false, 'who changed it and when is admin data');
  assert.equal('photoModerationPrecheck' in event, false, 'the internal screening setting is not sent to capture clients');
  assert.equal(event.customPages.length, 1);
  assert.equal(event.customPages[0].pageType, 'who-are-you');
});

test('GET as a guest: an event that already has a who-are-you page before the photo keeps its own pages', async (t) => {
  mockDeps(t, { event: { photoVetting: STORED_VETTING, customPages: [WHO_ARE_YOU_PAGE] } });
  const { GET } = await importRouteModule('get-guest-own-page');
  const body = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { customPages: Array<{ pageId: string }> } } };
  assert.deepEqual(pageIds(body.data.event), ['who']);
});

test('GET as a guest: an event that does not require vetting gets no page added', async (t) => {
  mockDeps(t, { event: { photoVetting: { required: false }, customPages: [] } });
  const { GET } = await importRouteModule('get-guest-not-vetted');
  const body = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: Record<string, unknown> & { customPages: unknown[] } } };
  assert.equal(body.data.event.photoVettingRequired, false);
  assert.deepEqual(body.data.event.customPages, []);
});

test('GET as a guest carries the kill switch of the journey recording, on by default; the editor\u2019s answer does not carry it (issue 521, phase 2)', async (t) => {
  mockDeps(t, { session: ADMIN, event: { customPages: [] } });
  const { GET } = await importRouteModule('get-guest-journey-on');
  const guest = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: Record<string, unknown> } };
  assert.equal(guest.data.event.journeyRecording, true);
  const editor = (await (await GET(getRequest(), params)).json()) as { data: { event: Record<string, unknown> } };
  assert.equal('journeyRecording' in editor.data.event, false);
});

test('GET as a guest says journeyRecording: false when the owner switched the recording off, so the page sends nothing', async (t) => {
  mockDeps(t, { event: { customPages: [] } });
  t.mock.module('@/lib/journey/setting', { exports: { journeyRecordingEnabled: async () => false } });
  const { GET } = await importRouteModule('get-guest-journey-off');
  const guest = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: Record<string, unknown> } };
  assert.equal(guest.data.event.journeyRecording, false);
});

test('GET without the guest audience (the admin editor) returns the stored pages untouched', async (t) => {
  mockDeps(t, { session: ADMIN, event: { photoVetting: STORED_VETTING, customPages: [] } });
  const { GET } = await importRouteModule('get-editor');
  const body = (await (await GET(getRequest(), params)).json()) as { data: { event: Record<string, unknown> & { customPages: unknown[] } } };
  assert.deepEqual(body.data.event.customPages, [], 'the default page is never written back by the editor');
  assert.equal(body.data.event.photoVettingRequired, true);
});

test('PATCH: a global admin switches photo vetting off and the change is attributed', async (t) => {
  const h = mockDeps(t, { event: { photoVetting: STORED_VETTING }, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-admin');
  const response = await PATCH(patchRequest({ photoVetting: { required: false } }), params);
  assert.equal(response.status, 200);
  const setting = h.updates[0].photoVetting as { required: boolean; updatedBy: string | null; updatedAt: string };
  assert.equal(setting.required, false);
  assert.equal(setting.updatedBy, 'admin@example.com');
  assert.ok(setting.updatedAt);
});

test('PATCH: a global admin can activate and deactivate an event with explicit booleans only', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-event-visibility');
  assert.equal((await PATCH(patchRequest({ isActive: false }), params)).status, 200);
  assert.equal(h.updates[0].isActive, false);
  assert.equal((await PATCH(patchRequest({ isActive: true }), params)).status, 200);
  assert.equal(h.updates[1].isActive, true);
  for (const bad of ['false', 0, null, {}]) {
    assert.equal((await PATCH(patchRequest({ isActive: bad }), params)).status, 400, String(bad));
  }
  assert.equal(h.updates.length, 2, 'invalid status values never reach the database');
});

test('PATCH: an authorized partner event manager can change event visibility', async (t) => {
  const h = mockDeps(t, { event: { isActive: true }, session: PARTNER_MANAGER, partnerAllowed: true });
  const { PATCH } = await importRouteModule('patch-manager-event-visibility');
  assert.equal((await PATCH(patchRequest({ isActive: false }), params)).status, 200);
  assert.equal(h.updates[0].isActive, false);
});

test('PATCH: a partner events manager cannot change photo vetting, and nothing is written', async (t) => {
  const h = mockDeps(t, { event: { photoVetting: STORED_VETTING }, session: PARTNER_MANAGER, partnerAllowed: true });
  const { PATCH } = await importRouteModule('patch-manager');
  const response = await PATCH(patchRequest({ photoVetting: { required: false } }), params);
  assert.equal(response.status, 403);
  assert.equal(h.updates.length, 0);
});

test('PATCH: a partner events manager can still update the rest of the event', async (t) => {
  const h = mockDeps(t, { event: { photoVetting: STORED_VETTING }, session: PARTNER_MANAGER, partnerAllowed: true });
  const { PATCH } = await importRouteModule('patch-manager-other');
  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  assert.equal('photoVetting' in h.updates[0], false);
});

test('PATCH: generic event updates cannot bypass the legacy journey preservation guard', async (t) => {
  const h = mockDeps(t, { event: { customPages: [WHO_ARE_YOU_PAGE] }, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-legacy-experience-inherit');
  const response = await PATCH(patchRequest({ experienceTemplate: { mode: 'inherit' } }), params);
  assert.equal(response.status, 400);
  assert.equal(h.updates.length, 0, 'legacy event pages remain untouched until explicitly snapshotted');
});

test('PATCH: the setting must be true or false', async (t) => {
  const h = mockDeps(t, { event: { photoVetting: STORED_VETTING }, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-invalid');
  assert.equal((await PATCH(patchRequest({ photoVetting: { required: 'yes' } }), params)).status, 400);
  assert.equal((await PATCH(patchRequest({ photoVetting: null }), params)).status, 400);
  assert.equal(h.updates.length, 0);
});

test('PATCH: a partner events manager cannot enable content precheck', async (t) => {
  const previousKey = process.env.CAMERA_MODERATION_API_KEY;
  const previousBaseUrl = process.env.CAMERA_MODERATION_BASE_URL;
  delete process.env.CAMERA_MODERATION_API_KEY;
  delete process.env.CAMERA_MODERATION_BASE_URL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.CAMERA_MODERATION_API_KEY;
    else process.env.CAMERA_MODERATION_API_KEY = previousKey;
    if (previousBaseUrl === undefined) delete process.env.CAMERA_MODERATION_BASE_URL;
    else process.env.CAMERA_MODERATION_BASE_URL = previousBaseUrl;
  });

  const h = mockDeps(t, { event: {}, session: PARTNER_MANAGER, partnerAllowed: true });
  const { PATCH } = await importRouteModule('patch-moderation-manager');
  assert.equal((await PATCH(patchRequest({ photoModerationPrecheck: { enabled: true } }), params)).status, 403);
  assert.equal(h.updates.length, 0);
});

test('PATCH: missing service credentials block a global admin from enabling content precheck', async (t) => {
  const previousKey = process.env.CAMERA_MODERATION_API_KEY;
  const previousBaseUrl = process.env.CAMERA_MODERATION_BASE_URL;
  delete process.env.CAMERA_MODERATION_API_KEY;
  delete process.env.CAMERA_MODERATION_BASE_URL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.CAMERA_MODERATION_API_KEY;
    else process.env.CAMERA_MODERATION_API_KEY = previousKey;
    if (previousBaseUrl === undefined) delete process.env.CAMERA_MODERATION_BASE_URL;
    else process.env.CAMERA_MODERATION_BASE_URL = previousBaseUrl;
  });

  const admin = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH: patchAdmin } = await importRouteModule('patch-moderation-admin-no-key');
  assert.equal((await patchAdmin(patchRequest({ photoModerationPrecheck: { enabled: true } }), params)).status, 400);
  assert.equal(admin.updates.length, 0);
});

test('PATCH: content precheck cannot be enabled when photo vetting is off', async (t) => {
  const previousKey = process.env.CAMERA_MODERATION_API_KEY;
  const previousBaseUrl = process.env.CAMERA_MODERATION_BASE_URL;
  process.env.CAMERA_MODERATION_API_KEY = 'test-only-camera-key';
  process.env.CAMERA_MODERATION_BASE_URL = 'https://chatbotapi.haho.ai/v1';
  t.after(() => {
    if (previousKey === undefined) delete process.env.CAMERA_MODERATION_API_KEY;
    else process.env.CAMERA_MODERATION_API_KEY = previousKey;
    if (previousBaseUrl === undefined) delete process.env.CAMERA_MODERATION_BASE_URL;
    else process.env.CAMERA_MODERATION_BASE_URL = previousBaseUrl;
  });

  const admin = mockDeps(t, { event: { photoVetting: { required: false } }, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-moderation-admin-vetting-off');
  assert.equal((await PATCH(patchRequest({ photoModerationPrecheck: { enabled: true } }), params)).status, 400);
  assert.equal(admin.updates.length, 0);
});

test('PATCH: a global admin may turn content precheck on or off and the stored change is attributed', async (t) => {
  const previousKey = process.env.CAMERA_MODERATION_API_KEY;
  const previousBaseUrl = process.env.CAMERA_MODERATION_BASE_URL;
  process.env.CAMERA_MODERATION_API_KEY = 'test-only-camera-key';
  process.env.CAMERA_MODERATION_BASE_URL = 'https://chatbotapi.haho.ai/v1';
  t.after(() => {
    if (previousKey === undefined) delete process.env.CAMERA_MODERATION_API_KEY;
    else process.env.CAMERA_MODERATION_API_KEY = previousKey;
    if (previousBaseUrl === undefined) delete process.env.CAMERA_MODERATION_BASE_URL;
    else process.env.CAMERA_MODERATION_BASE_URL = previousBaseUrl;
  });

  const h = mockDeps(t, { event: { photoVetting: STORED_VETTING }, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-moderation-admin-configured');
  assert.equal((await PATCH(patchRequest({ photoModerationPrecheck: { enabled: true } }), params)).status, 200);
  const enabled = h.updates[0].photoModerationPrecheck as { enabled: boolean; updatedBy: string | null; updatedAt: string };
  assert.deepEqual({ enabled: enabled.enabled, updatedBy: enabled.updatedBy }, { enabled: true, updatedBy: 'admin@example.com' });
  assert.ok(enabled.updatedAt);
  assert.equal((await PATCH(patchRequest({ photoModerationPrecheck: { enabled: false } }), params)).status, 200);
  assert.equal((h.updates[1].photoModerationPrecheck as { enabled: boolean }).enabled, false);
});

test('PATCH: the language of the user interface accepts supported locales, clears with an empty value, and refuses unknown locales', async (t) => {  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-language');
  assert.equal((await PATCH(patchRequest({ uiLanguage: 'hu' }), params)).status, 200);
  assert.equal(h.updates[0].uiLanguage, 'hu');
  assert.equal((await PATCH(patchRequest({ uiLanguage: '' }), params)).status, 200);
  assert.equal(h.updates[1].uiLanguage, null, 'empty means the default, English');
  assert.equal((await PATCH(patchRequest({ uiLanguage: 'de' }), params)).status, 200);
  assert.equal(h.updates[2].uiLanguage, 'de');
  for (const bad of ['DE', 'xx', 7, {}]) assert.equal((await PATCH(patchRequest({ uiLanguage: bad }), params)).status, 400, String(bad));
  assert.equal(h.updates.length, 3, 'a refused language writes nothing');
});

test('PATCH without a language leaves the stored language alone', async (t) => {
  const h = mockDeps(t, { event: { uiLanguage: 'hu' }, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-language-untouched');
  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  assert.equal('uiLanguage' in h.updates[0], false);
});

test('GET as a guest carries the language of the event in the journey context', async (t) => {
  mockDeps(t, { event: { uiLanguage: 'hu', customPages: [] } });
  const { GET } = await importRouteModule('get-language');
  const body = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { journeyContext: { language: string } } } };
  assert.equal(body.data.event.journeyContext.language, 'hu');
});

test('PATCH: the camera mode is set to a mode we have, cleared with an empty value (follow the partner), refused otherwise, and left alone when absent (issue 547)', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-camera-mode');
  assert.equal((await PATCH(patchRequest({ cameraMode: 'live' }), params)).status, 200);
  assert.equal(h.updates[0].cameraMode, 'live');
  assert.equal((await PATCH(patchRequest({ cameraMode: 'device' }), params)).status, 200);
  assert.equal(h.updates[1].cameraMode, 'device');
  for (const [i, mode] of ['still', 'frame'].entries()) {
    assert.equal((await PATCH(patchRequest({ cameraMode: mode }), params)).status, 200);
    assert.equal(h.updates[2 + i].cameraMode, mode);
  }
  assert.equal((await PATCH(patchRequest({ cameraMode: '' }), params)).status, 200);
  assert.equal(h.updates[4].cameraMode, null, 'empty means no choice of its own');
  for (const bad of ['Live', 'system', 7, {}, true]) assert.equal((await PATCH(patchRequest({ cameraMode: bad }), params)).status, 400, String(bad));
  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  assert.equal('cameraMode' in h.updates[5], false);
  assert.equal(h.updates.length, 6, 'a refused mode writes nothing');
});

test('GET: the camera mode the guest page uses is the event’s own, else its partner’s, else the standard; the stored choice stays as it is for the editor (issue 547)', async (t) => {
  mockDeps(t, { event: { partnerId: 'P', customPages: [] }, partner: { partnerId: 'P', cameraMode: 'live' } });
  const { GET } = await importRouteModule('get-camera-mode-partner');
  const fromPartner = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { cameraMode?: string | null; effectiveCameraMode: string } } };
  assert.equal(fromPartner.data.event.effectiveCameraMode, 'live');
  assert.equal(fromPartner.data.event.cameraMode, undefined, 'the event has no choice of its own');
});

test('GET: an event’s own camera mode wins over its partner’s; with neither the standard is used', async (t) => {
  mockDeps(t, { event: { partnerId: 'P', cameraMode: 'device', customPages: [] }, partner: { partnerId: 'P', cameraMode: 'live' } });
  const { GET } = await importRouteModule('get-camera-mode-own');
  const own = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { cameraMode?: string; effectiveCameraMode: string } } };
  assert.equal(own.data.event.effectiveCameraMode, 'device');
  assert.equal(own.data.event.cameraMode, undefined, 'the stored choice is the editor’s');
});

test('GET: with no choice anywhere the standard camera is used', async (t) => {
  mockDeps(t, { event: { customPages: [] } });
  const { GET } = await importRouteModule('get-camera-mode-none');
  const none = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { effectiveCameraMode: string } } };
  assert.equal(none.data.event.effectiveCameraMode, 'device');
});

test('PATCH: asking for the public gallery permission is true, false or empty (follow the partner), refused otherwise, and left alone when absent (issue 554)', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-gallery-consent');
  assert.equal((await PATCH(patchRequest({ galleryConsent: true }), params)).status, 200);
  assert.equal(h.updates[0].galleryConsent, true);
  assert.equal((await PATCH(patchRequest({ galleryConsent: false }), params)).status, 200);
  assert.equal(h.updates[1].galleryConsent, false);
  assert.equal((await PATCH(patchRequest({ galleryConsent: null }), params)).status, 200);
  assert.equal(h.updates[2].galleryConsent, null, 'null means no choice of its own');
  for (const bad of ['yes', 'true', 1, {}]) assert.equal((await PATCH(patchRequest({ galleryConsent: bad }), params)).status, 400, String(bad));
  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  assert.equal('galleryConsent' in h.updates[3], false);
  assert.equal(h.updates.length, 4, 'a refused value writes nothing');
});

test('GET: the guest page asks for the gallery permission when the event does, else when its partner does, else not; the stored choice stays for the editor (issue 554)', async (t) => {
  mockDeps(t, { event: { partnerId: 'P', customPages: [] }, partner: { partnerId: 'P', galleryConsent: true } });
  const { GET } = await importRouteModule('get-gallery-partner');
  const followed = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { galleryConsent?: boolean; effectiveGalleryConsent: boolean } } };
  assert.equal(followed.data.event.effectiveGalleryConsent, true);
  assert.equal(followed.data.event.galleryConsent, undefined);
});

test('GET: the event’s own gallery choice wins, and with none anywhere the page does not ask', async (t) => {
  mockDeps(t, { event: { partnerId: 'P', galleryConsent: false, customPages: [] }, partner: { partnerId: 'P', galleryConsent: true } });
  const { GET } = await importRouteModule('get-gallery-own');
  const own = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { effectiveGalleryConsent: boolean } } };
  assert.equal(own.data.event.effectiveGalleryConsent, false);
});

test('GET: with no choice anywhere the capture page does not ask for the gallery permission', async (t) => {
  mockDeps(t, { event: { customPages: [] } });
  const { GET } = await importRouteModule('get-gallery-none');
  const none = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { effectiveGalleryConsent: boolean } } };
  assert.equal(none.data.event.effectiveGalleryConsent, false);
});

test('PATCH: the guided tour is switched on or off with a true or false, refused otherwise, and left alone when absent', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-tour');
  assert.equal((await PATCH(patchRequest({ tourEnabled: true }), params)).status, 200);
  assert.equal(h.updates[0].tourEnabled, true);
  assert.equal((await PATCH(patchRequest({ tourEnabled: false }), params)).status, 200);
  assert.equal(h.updates[1].tourEnabled, false);
  for (const bad of ['yes', 1, null, {}]) assert.equal((await PATCH(patchRequest({ tourEnabled: bad }), params)).status, 400, String(bad));
  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  assert.equal('tourEnabled' in h.updates[2], false);
  assert.equal(h.updates.length, 3, 'a refused value writes nothing');
});

test('GET as a guest carries the tour setting, and an event that never set it does not have it (the tour is off)', async (t) => {
  mockDeps(t, { event: { tourEnabled: true, customPages: [] } });
  const { GET } = await importRouteModule('get-tour-on');
  const on = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { tourEnabled?: boolean } } };
  assert.equal(on.data.event.tourEnabled, true);
});

// Stand-in colours from the tokens (no raw colour literals in tests).
const HERO = EVENT_THEME_DEFAULT.headingColor;
const WHITE = `${CAMERA_STAGE_WHITE.toLowerCase()}ff`;
const FRESH = new Date().toISOString();
const SNAPSHOT = {
  context: {
    source: 'messmass', fetchedAt: FRESH, inputHash: 'h', event: { name: 'Derby', date: null, homeTeam: null, visitorTeam: null },
    partner: { name: 'Club', logoUrl: 'https://pub-b52ac4e9cc2b4199acd3a3b997ffdb0f.r2.dev/logos/club.png' }, template: null,
    style: { name: 'S', resolvedFrom: 'project', fontFamily: 'Aquatic', fontSource: 'system', fontFile: null, headingColor: WHITE, heroBackground: HERO },
  },
  messages: [], messagesOverridden: false, updatedAt: FRESH,
};

test('GET returns the theme of the event: from its messmass snapshot, without exposing the snapshot itself', async (t) => {
  mockDeps(t, { session: ADMIN, event: { messmassEventId: 'm1', frameDesign: SNAPSHOT } });
  const { GET } = await importRouteModule('theme-snapshot');
  const { event } = ((await (await GET(getRequest(), params)).json()) as { data: { event: Record<string, unknown> } }).data;
  const theme = event.theme as { source: string; background: string; heading: string; logoUrl: string; font: { family: string } };
  assert.deepEqual([theme.source, theme.background, theme.heading, theme.logoUrl, theme.font.family], ['messmass', HERO.slice(0, 7), WHITE.slice(0, 7), 'https://pub-b52ac4e9cc2b4199acd3a3b997ffdb0f.r2.dev/logos/club.png', 'Aquatic']);
  assert.equal('frameDesign' in event, false, 'the snapshot is admin data');
});

test('GET returns the system default look for an event that has no snapshot yet', async (t) => {
  mockDeps(t, { session: ADMIN, event: { name: 'Fan Day', brandColor: CAMERA_DEFAULT_CTA_BRAND_COLOR } });
  const { GET } = await importRouteModule('theme-default');
  const { event } = ((await (await GET(getRequest(), params)).json()) as { data: { event: Record<string, unknown> } }).data;
  const theme = event.theme as { source: string; dark: boolean };
  assert.deepEqual([theme.source, theme.dark], ['event', false]);
});

// --- Brand colours come from messmass by default (camera#380) -----------------------------------------------------------------------------------------

const hex = (digits: string) => `#${digits}`;
const OWN_PRIMARY = hex('1b3a69');
const OWN_BORDER = hex('189cd8');

test('PATCH without brand colours leaves them alone: saving the editor never stamps a colour or the custom flag', async (t) => {
  const h = mockDeps(t, { event: { customPages: [] }, session: ADMIN });
  const { PATCH } = await importRouteModule('colours-untouched');
  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  for (const key of ['brandColor', 'brandBorderColor', 'brandColorsOverridden']) assert.equal(key in h.updates[0], false, key);
});

test('PATCH with colours stores them, checked as #RRGGBB, and marks the event custom', async (t) => {
  const h = mockDeps(t, { event: { customPages: [] }, session: ADMIN });
  const { PATCH } = await importRouteModule('colours-set');
  assert.equal((await PATCH(patchRequest({ brandColor: OWN_PRIMARY, brandBorderColor: OWN_BORDER }), params)).status, 200);
  assert.equal(h.updates[0].brandColor, OWN_PRIMARY);
  assert.equal(h.updates[0].brandBorderColor, OWN_BORDER);
  assert.equal(h.updates[0].brandColorsOverridden, true);
  assert.equal((await PATCH(patchRequest({ brandColor: 'blue' }), params)).status, 400);
  assert.equal((await PATCH(patchRequest({ brandBorderColor: '#12' }), params)).status, 400);
  assert.equal(h.updates.length, 1, 'a refused colour writes nothing');
});

test('PATCH with both colours cleared takes the event back to messmass: no colours and not custom', async (t) => {
  const h = mockDeps(t, { event: { customPages: [], brandColor: OWN_PRIMARY, brandBorderColor: OWN_BORDER, brandColorsOverridden: true }, session: ADMIN });
  const { PATCH } = await importRouteModule('colours-cleared');
  assert.equal((await PATCH(patchRequest({ brandColor: null, brandBorderColor: null }), params)).status, 200);
  assert.equal(h.updates[0].brandColor, null);
  assert.equal(h.updates[0].brandBorderColor, null);
  assert.equal(h.updates[0].brandColorsOverridden, false);
});

// The picture fields keep a plain address: the picker fills them from the Images library, while what is stored and what is checked stay
// exactly as they were, so the capture page, the emails and the slideshow read the same strings.
const LIBRARY_PICTURE = 'https://bidx0njghn1voknt.public.blob.vercel-storage.com/image-1760000000000-abc.png';
const R2_PICTURE = (name: string) => `https://pub-b52ac4e9cc2b4199acd3a3b997ffdb0f.r2.dev/landing/mtk-vasas/${name}`;

test('PATCH: the email footer picture is stored as a plain https address, trimmed; empty clears it; anything else is refused', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-footer-picture');
  assert.equal((await PATCH(patchRequest({ emailFooterImageUrl: `  ${LIBRARY_PICTURE} ` }), params)).status, 200);
  assert.equal(h.updates[0].emailFooterImageUrl, LIBRARY_PICTURE);
  assert.equal((await PATCH(patchRequest({ emailFooterImageUrl: R2_PICTURE('footer.png') }), params)).status, 200, 'an address that is in no library is kept');
  assert.equal(h.updates[1].emailFooterImageUrl, R2_PICTURE('footer.png'));
  assert.equal((await PATCH(patchRequest({ emailFooterImageUrl: '' }), params)).status, 200);
  assert.equal(h.updates[2].emailFooterImageUrl, null);
  for (const bad of ['http://i.ibb.co/x/footer.png', 'footer.png', 'https://pictures example.test/footer.png']) {
    assert.equal((await PATCH(patchRequest({ emailFooterImageUrl: bad }), params)).status, 400, bad);
  }
  assert.equal(h.updates.length, 3, 'a refused address writes nothing');
});

test('PATCH: the welcome page and CTA page pictures are stored exactly as sent, as plain addresses', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-page-pictures');
  const welcome = {
    pageId: 'welcome',
    pageType: 'welcome',
    order: -1,
    isActive: true,
    config: { title: 'Welcome', buttonText: 'START', backgroundImageUrl: R2_PICTURE('background.jpg'), bottomImageUrl: R2_PICTURE('left.png'), cornerImageUrl: R2_PICTURE('right.png'), screenImageUrl: LIBRARY_PICTURE },
  };
  const cta = { pageId: 'cta', pageType: 'cta', order: 2, isActive: true, config: { title: 'Visit us', buttonText: 'Next', backgroundImageUrl: LIBRARY_PICTURE } };
  assert.equal((await PATCH(patchRequest({ customPages: [welcome, cta] }), params)).status, 200);
  const stored = h.updates[0].customPages as Array<{ pageId: string; config: Record<string, unknown> }>;
  assert.deepEqual(stored.map((page) => [page.pageId, page.config]), [
    ['welcome', welcome.config],
    ['cta', cta.config],
  ]);
});

test('GET carries the journey context: what decides which default pages the event gets, so the page editor shows what the user goes through', async (t) => {
  mockDeps(t, { session: ADMIN, event: { photoVetting: STORED_VETTING, journeyDefaults: true, uiLanguage: 'hu', customPages: [] } });
  const { GET } = await importRouteModule('get-journey-context');
  const admin = (await (await GET(getRequest(), params)).json()) as { data: { event: { journeyContext: unknown; customPages: unknown[] } } };
  assert.deepEqual(admin.data.event.journeyContext, { vettingRequired: true, consentDefault: true, language: 'hu', hasWelcomeScreen: false, texts: {} });
  assert.deepEqual(admin.data.event.customPages, [], 'the editor still reads the stored pages: the defaults are built from the context');
  const guest = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { journeyContext: unknown } } };
  assert.deepEqual(guest.data.event.journeyContext, admin.data.event.journeyContext, 'one answer for both');
});

test('GET: an event that does not get the journey defaults and needs no vetting says so', async (t) => {
  mockDeps(t, { session: ADMIN, event: { photoVetting: { required: false }, customPages: [] } });
  const { GET } = await importRouteModule('get-journey-context-none');
  const body = (await (await GET(getRequest(), params)).json()) as { data: { event: { journeyContext: unknown } } };
  assert.deepEqual(body.data.event.journeyContext, { vettingRequired: false, consentDefault: false, language: 'en', hasWelcomeScreen: false, texts: {} });
});


test('GET as a guest: an event with the picture drawn from its default slideshow and no welcome page of its own gets the default welcome page first; the editor reads the stored pages and knows why', async (t) => {
  mockDeps(t, { session: ADMIN, event: { photoVetting: { required: false }, journeyDefaults: true, customPages: [], welcomeScreen: { url: 'https://blob.example/screens/e/welcome-1.png', key: 'k', generatedAt: 'x', renderVersion: 1 } } });
  const { GET } = await importRouteModule('get-default-welcome');
  const guest = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { customPages: Array<{ pageId: string; pageType: string; order: number }>; journeyContext: { hasWelcomeScreen: boolean }; welcomeScreen: { url: string } } } };
  const inOrder = [...guest.data.event.customPages].sort((a, b) => a.order - b.order);
  assert.equal(inOrder[0].pageId, 'default-welcome');
  assert.equal(inOrder[0].pageType, 'welcome');
  assert.equal(inOrder[1].pageId, 'default-consent', 'the consent page follows it');
  assert.equal(guest.data.event.welcomeScreen.url, 'https://blob.example/screens/e/welcome-1.png', 'the capture page shows this on a welcome page that has no picture of its own');
  assert.equal(guest.data.event.journeyContext.hasWelcomeScreen, true);
  const admin = (await (await GET(getRequest(), params)).json()) as { data: { event: { customPages: unknown[] } } };
  assert.deepEqual(admin.data.event.customPages, [], 'the editor reads the stored pages');
});

test('GET as a guest: an event without the picture, or with a welcome page of its own, gets no default welcome page', async (t) => {
  mockDeps(t, { event: { photoVetting: { required: false }, journeyDefaults: true, customPages: [] } });
  const { GET } = await importRouteModule('get-no-default-welcome');
  const noPicture = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { customPages: Array<{ pageId: string }> } } };
  assert.ok(!noPicture.data.event.customPages.some((page) => page.pageId === 'default-welcome'));
});

test('GET: an event without the welcome page screen picture asks for the default one (owner answer 617), as a guest and in the editor; one that has it asks for nothing; the bookkeeping is not sent', async (t) => {
  const asked: Array<{ id: string; welcomeScreen: unknown }> = [];
  t.mock.module('@/lib/screen/welcome-redraw', { namedExports: { ...redrawReal, scheduleDefaultWelcomeScreen: (event: { _id?: unknown; welcomeScreen?: unknown }) => asked.push({ id: String(event._id), welcomeScreen: event.welcomeScreen }) } });
  mockDeps(t, { session: ADMIN, event: { photoVetting: { required: false }, journeyDefaults: true, customPages: [], welcomeScreenTriedAt: '2026-01-01T00:00:00.000Z' } });
  const { GET } = await importRouteModule('get-asks-default-welcome');
  const guest = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: Record<string, unknown> } };
  await GET(getRequest(), params);
  assert.deepEqual(asked, [{ id: EVENT_ID, welcomeScreen: undefined }, { id: EVENT_ID, welcomeScreen: undefined }]);
  assert.equal('welcomeScreenTriedAt' in guest.data.event, false);
  // The decision itself (has the picture, new event, tried a moment ago) is the scheduler's, tested in lib/screen/welcome-redraw.test.ts.
  assert.equal(redrawReal.needsDefaultPicture({ _id: EVENT_ID, eventId: 'e', welcomeScreen: { url: 'https://blob.example/w.png' } }, Date.now()), false);
});

test('PATCH: the message-only frame setting of issue 329 is gone: it is not stored any more (the selection is saved on its own route, epic 444)', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-frame-choice');
  assert.equal((await PATCH(patchRequest({ frameChoice: 'user', frameSelection: { layout: { mode: 'user' }, message: { mode: 'user' } }, loadingText: 'Hello' }), params)).status, 200);
  assert.equal('frameChoice' in h.updates[0], false);
  assert.equal('frameSelection' in h.updates[0], false);
  assert.equal(h.updates[0].loadingText, 'Hello');
});

test('GET as a guest: a picture field a page left empty shows the partner\'s default picture, never stored; the editor reads the stored pages; the page\'s own picture wins', async (t) => {
  mockDeps(t, {
    session: ADMIN,
    event: {
      photoVetting: { required: false },
      journeyDefaults: true,
      partnerId: 'P',
      customPages: [
        { pageId: 'w', pageType: 'welcome', order: 0, isActive: true, config: { title: 'Hi', buttonText: 'Go', bottomImageUrl: 'https://img.example/own-left.png' } },
        { pageId: 'c', pageType: 'cta', order: 1, isActive: true, config: { title: 'Visit', description: '', checkboxText: 'https://x.example', buttonText: 'Go' } },
      ],
    },
    partner: { partnerId: 'P', pictures: { welcomeBackground: 'https://img.example/bg.png', welcomeLeft: 'https://img.example/partner-left.png', ctaBackground: 'https://img.example/cta.png' } },
  });
  const { GET } = await importRouteModule('get-partner-pictures');
  const guest = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { customPages: Array<{ pageId: string; config: Record<string, string> }> } } };
  const welcome = guest.data.event.customPages.find((p) => p.pageId === 'w')!;
  assert.equal(welcome.config.backgroundImageUrl, 'https://img.example/bg.png');
  assert.equal(welcome.config.bottomImageUrl, 'https://img.example/own-left.png', 'the page\'s own picture wins');
  assert.equal(guest.data.event.customPages.find((p) => p.pageId === 'c')!.config.backgroundImageUrl, 'https://img.example/cta.png');
  const admin = (await (await GET(getRequest(), params)).json()) as { data: { event: { customPages: Array<{ pageId: string; config: Record<string, string> }> } } };
  assert.equal(admin.data.event.customPages.find((p) => p.pageId === 'w')!.config.backgroundImageUrl, undefined, 'the editor reads the stored pages');
});

const welcomeFlag = async (t: TestContext, event: Record<string, unknown>, caseId: string) => {
  mockDeps(t, { event });
  const route = await importRouteModule(caseId);
  return ((await (await route.GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { welcomeEmailEnabled: boolean } } }).data.event.welcomeEmailEnabled;
};

test('GET tells the capture page the event does not send the welcome e-mail unless an editor switched it on (epic 463)', async (t) => {
  assert.equal(await welcomeFlag(t, {}, 'get-welcome-off'), false);
});

test('GET tells the capture page the event sends the welcome e-mail when an editor switched it on (epic 463)', async (t) => {
  assert.equal(await welcomeFlag(t, { notifications: { types: { welcome: { enabled: true } } } }, 'get-welcome-on'), true);
});

test('PATCH: the acceptance on the Who-are-you page (issue 523) is a true or false (or null: follow the partner, issue 558), refused otherwise, and left alone when absent', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-acceptance');
  assert.equal((await PATCH(patchRequest({ acceptanceOnWhoAreYou: true }), params)).status, 200);
  assert.equal(h.updates[0].acceptanceOnWhoAreYou, true);
  assert.equal((await PATCH(patchRequest({ acceptanceOnWhoAreYou: false }), params)).status, 200);
  assert.equal(h.updates[1].acceptanceOnWhoAreYou, false);
  assert.equal((await PATCH(patchRequest({ acceptanceOnWhoAreYou: null }), params)).status, 200);
  assert.equal(h.updates[2].acceptanceOnWhoAreYou, null, 'null means no choice of its own');
  for (const bad of ['yes', 1, {}]) assert.equal((await PATCH(patchRequest({ acceptanceOnWhoAreYou: bad }), params)).status, 400, String(bad));
  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  assert.equal('acceptanceOnWhoAreYou' in h.updates[3], false);
  assert.equal(h.updates.length, 4, 'a refused value writes nothing');
});

test('GET as a guest carries the acceptance switch, so the capture page knows to show the consent on the Who-are-you page', async (t) => {
  mockDeps(t, { event: { acceptanceOnWhoAreYou: true, customPages: [] } });
  const { GET } = await importRouteModule('get-acceptance');
  const body = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { acceptanceOnWhoAreYou?: boolean } } };
  assert.equal(body.data.event.acceptanceOnWhoAreYou, true);
});

const GONE_LOGO = 'https://i.ibb.co/aaa/logo.png';
const GONE_FRAME = 'https://i.ibb.co/bbb/frame.png';
const GONE_PAGE = 'https://i.ibb.co/ccc/page.png';
const goneWorld = () => ({
  event: {
    logoUrl: GONE_LOGO,
    frames: [{ frameId: 'f1', isActive: true }, { frameId: 'f2', isActive: true }],
    customPages: [{ pageId: 'welcome', pageType: 'welcome', order: 0, isActive: true, config: { backgroundImageUrl: GONE_PAGE, title: 'Hi' } }],
  },
  goneAddresses: [GONE_LOGO, GONE_FRAME, GONE_PAGE],
  frameRows: [
    { frameId: 'f1', name: 'Gone', imageUrl: GONE_FRAME, thumbnailUrl: GONE_FRAME },
    { frameId: 'f2', name: 'Fine', imageUrl: 'https://i.ibb.co/ddd/fine.png', thumbnailUrl: 'https://i.ibb.co/ddd/fine.png' },
  ],
});
type GoneBody = { data: { event: { logoUrl?: string; frames: Array<{ frameId: string }>; customPages: Array<{ pageId: string; config: { backgroundImageUrl?: string; title: string } }> } } };

test('GET as a guest leaves out a logo, a page picture and a frame whose picture is gone (issue 514)', async (t) => {
  const { clearBrokenCache } = await import('@/lib/media/pictures');
  t.after(clearBrokenCache);
  clearBrokenCache();
  mockDeps(t, goneWorld());
  const { GET } = await importRouteModule('get-gone-pictures');
  const guest = ((await (await GET(getRequest('?audience=guest'), params)).json()) as GoneBody).data.event;
  assert.equal('logoUrl' in guest, false, 'the gone logo is not sent');
  assert.deepEqual(guest.frames.map((f) => f.frameId), ['f2'], 'the frame with a gone picture is not offered');
  const welcome = guest.customPages.find((page) => page.pageId === 'welcome')!;
  assert.equal('backgroundImageUrl' in welcome.config, false);
  assert.equal(welcome.config.title, 'Hi');
});

test('GET for the editor (not a guest) still sends every picture, gone or not, so it can be fixed (issue 514)', async (t) => {
  const { clearBrokenCache } = await import('@/lib/media/pictures');
  t.after(clearBrokenCache);
  clearBrokenCache();
  mockDeps(t, { session: ADMIN, ...goneWorld() });
  const { GET } = await importRouteModule('get-gone-pictures-editor');
  const editor = ((await (await GET(getRequest(), params)).json()) as GoneBody).data.event;
  assert.equal(editor.logoUrl, GONE_LOGO);
  assert.equal(editor.frames.length, 2);
});

test('PATCH: the places of the default pages (issue 535) are only the known default pages with finite numbers, refused otherwise, and an empty object puts them back', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-default-orders');
  assert.equal((await PATCH(patchRequest({ defaultPageOrders: { 'default-consent': 2, 'default-identity': 1 } }), params)).status, 200);
  assert.deepEqual(h.updates[0].defaultPageOrders, { 'default-consent': 2, 'default-identity': 1 });
  assert.equal((await PATCH(patchRequest({ defaultPageOrders: {} }), params)).status, 200);
  assert.deepEqual(h.updates[1].defaultPageOrders, {});
  for (const bad of ['x', null, [], { other: 1 }, { 'default-consent': 'a' }, { 'default-consent': 1e9 }]) assert.equal((await PATCH(patchRequest({ defaultPageOrders: bad }), params)).status, 400, JSON.stringify(bad));
  assert.equal(h.updates.length, 2, 'a refused value writes nothing');
});

test('GET: the default pages are where the editor put them, for the user and for the page editor (issue 535)', async (t) => {
  const stored = { customPages: [{ pageId: 'w', pageType: 'welcome', order: -1, isActive: true, config: { title: 'W', description: '', buttonText: 'Start' } }, { pageId: 'p', pageType: 'take-photo', order: 0, isActive: true, config: { title: 'P', description: '', buttonText: '' } }], journeyDefaults: true };
  mockDeps(t, { event: { ...stored, photoVetting: STORED_VETTING, defaultPageOrders: { 'default-identity': 1, 'default-consent': 2 } } });
  const { GET } = await importRouteModule('get-default-orders');
  const body = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: { customPages: Array<{ pageId: string; order: number }>; journeyContext: { defaultOrders?: Record<string, number> } } } };
  const ids = [...body.data.event.customPages].sort((a, b) => a.order - b.order).map((page) => page.pageId);
  assert.deepEqual(ids.filter((id) => id.startsWith('default-')), ['default-identity', 'default-consent'].filter((id) => ids.includes(id)), 'the login comes before the consent, as saved');
  assert.deepEqual(body.data.event.journeyContext.defaultOrders, { 'default-identity': 1, 'default-consent': 2 });
});

test('PATCH: a Submit page (issue 535) is a marker with no texts of its own and is stored; any other page still needs its title and button', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-submit-page');
  const take = { pageId: 'take', pageType: 'take-photo', order: 0, isActive: true, config: { title: '[Take Photo]', description: '', buttonText: '' } };
  const submit = { pageId: 'submit', pageType: 'submit', order: 1, isActive: true, config: { title: '[Submit]', description: '', buttonText: '' } };
  assert.equal((await PATCH(patchRequest({ customPages: [take, submit] }), params)).status, 200);
  assert.deepEqual((h.updates[0].customPages as Array<{ pageId: string; pageType: string }>).map((page) => [page.pageId, page.pageType]), [['take', 'take-photo'], ['submit', 'submit']]);
  const cta = { pageId: 'cta', pageType: 'cta', order: 2, isActive: true, config: { title: '', description: '', buttonText: '' } };
  assert.equal((await PATCH(patchRequest({ customPages: [take, submit, cta] }), params)).status, 400, 'a CTA page without title and button is still refused');
  assert.equal((await PATCH(patchRequest({ customPages: [{ ...submit, config: undefined }] }), params)).status, 400, 'the marker still needs a config object');
});

test('PATCH: the retired standalone manual-marking setting is ignored and never persisted', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-mark-people');
  assert.equal((await PATCH(patchRequest({ markPeopleInVetting: true }), params)).status, 200);
  assert.equal('markPeopleInVetting' in h.updates[0], false);
  assert.equal((await PATCH(patchRequest({ markPeopleInVetting: false }), params)).status, 200);
  assert.equal('markPeopleInVetting' in h.updates[1], false);
  assert.equal(h.updates.length, 2);
});

// The checkbox settings (issue 558, owner answer 297).
const consentPage = (checkboxes: Array<Record<string, unknown>>) => ({ pageId: 'c', pageType: 'accept', order: -2, isActive: true, config: { title: 'T', buttonText: 'Go', checkboxes } });
const takePhotoPage = { pageId: 'tp', pageType: 'take-photo', order: 0, isActive: true, config: {} };
type GuestEvent = { data: { event: Record<string, unknown> & { customPages: Array<{ pageId: string; pageType: string; config: { checkboxes?: Array<Record<string, unknown>> } }> } } };

test('PATCH: consentSettings is an object of known kinds with true/false parts (or null to take it away), refused otherwise, and left alone when absent (issue 558)', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-consent-settings');
  assert.equal((await PATCH(patchRequest({ consentSettings: { terms: { shown: true, required: true }, marketing: { shown: false }, gallery: { required: true } } }), params)).status, 200);
  assert.deepEqual(h.updates[0].consentSettings, { terms: { shown: true, required: true }, marketing: { shown: false }, gallery: { required: true } });
  assert.equal((await PATCH(patchRequest({ consentSettings: null }), params)).status, 200);
  assert.equal(h.updates[1].consentSettings, null);
  assert.equal((await PATCH(patchRequest({ consentSettings: {} }), params)).status, 200);
  assert.equal(h.updates[2].consentSettings, null, 'an empty object is no choice at all');
  for (const bad of ['yes', 1, [], { newsletter: { shown: true } }, { terms: { shown: 'no' } }, { terms: { visible: true } }, { marketing: { required: true } }, { gallery: { shown: true } }]) assert.equal((await PATCH(patchRequest({ consentSettings: bad }), params)).status, 400, JSON.stringify(bad));
  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  assert.equal('consentSettings' in h.updates[3], false);
  assert.equal(h.updates.length, 4, 'a refused value writes nothing');
});

test('PATCH: a consent page saves the "shown" and "required" of each checkbox it has; a checkbox that sets neither is saved as before', async (t) => {
  const h = mockDeps(t, { event: {}, session: ADMIN });
  const { PATCH } = await importRouteModule('patch-consent-page-settings');
  const pages = [consentPage([{ text: 'A', linkUrl: 'https://example.com/a' }, { text: 'B', required: false }, { text: 'C', shown: false, required: true }, { text: 'D', shown: 'maybe', required: 'yes' }])];
  assert.equal((await PATCH(patchRequest({ customPages: pages }), params)).status, 200);
  const saved = (h.updates[0].customPages as Array<{ config: { checkboxes: unknown } }>)[0].config.checkboxes;
  assert.deepEqual(saved, [{ text: 'A', linkUrl: 'https://example.com/a' }, { text: 'B', required: false }, { text: 'C', shown: false, required: true }, { text: 'D' }]);
});

test('GET as a guest: an event that chose nothing gets the default legal documents and a separate optional marketing choice', async (t) => {
  mockDeps(t, { event: { journeyDefaults: true, customPages: [takePhotoPage] } });
  const { GET } = await importRouteModule('get-guest-standard-consent');
  const body = (await (await GET(getRequest('?audience=guest'), params)).json()) as GuestEvent;
  const consent = body.data.event.customPages.find((p) => p.pageId === 'default-consent');
  assert.deepEqual(consent?.config.checkboxes?.map((c) => Object.keys(c)), [['text', 'linkUrl', 'kind'], ['text', 'linkUrl', 'kind'], ['text', 'linkUrl', 'kind'], ['text', 'required', 'kind']]);
  assert.equal(body.data.event.acceptanceOnWhoAreYou, false);
  assert.equal(body.data.event.effectiveGalleryConsent, false);
  assert.equal(body.data.event.effectiveGalleryRequired, false);
  assert.equal(body.data.event.effectiveAcceptanceRequired, true);
  assert.equal('documents' in (body.data.event.journeyContext as object), false, 'no settings are sent for an event that chose nothing');
});

test('GET as a guest: the documents of the default consent page follow the partner’s and the event’s settings; an event’s own choice wins over its partner’s', async (t) => {
  const partner = { partnerId: 'P', consentSettings: { cookies: { shown: false }, privacy: { shown: true, required: false } }, acceptanceOnWhoAreYou: true, galleryConsent: true };
  mockDeps(t, { event: { partnerId: 'P', journeyDefaults: true, customPages: [takePhotoPage], galleryConsent: true, consentSettings: { privacy: { shown: true, required: true }, gallery: { required: true } } }, partner });
  const { GET } = await importRouteModule('get-guest-consent-settings');
  const body = (await (await GET(getRequest('?audience=guest'), params)).json()) as GuestEvent;
  const consent = body.data.event.customPages.find((p) => p.pageId === 'default-consent');
  assert.deepEqual(consent?.config.checkboxes, [
    { text: 'I accept the Terms and conditions', linkUrl: 'https://seyuselfies.com/en/legal/terms', kind: 'terms' },
    { text: 'I have read the Privacy policy', linkUrl: 'https://seyuselfies.com/en/policies', kind: 'privacy', required: true },
    { text: 'I am open to marketing communications about the club and fan photos.', required: false, kind: 'marketing' },
  ]);
  assert.equal(body.data.event.acceptanceOnWhoAreYou, true, 'the partner’s default, as the effective value');
  assert.equal(body.data.event.effectiveGalleryConsent, true);
  assert.equal(body.data.event.effectiveGalleryRequired, true, 'the event’s requirement, over a partner that asks without requiring');
});

test('GET as a guest: the checkboxes switched off on an own consent page are not sent, and a page whose list is all off is not a step; the editor reads them all', async (t) => {
  const pages = [consentPage([{ text: 'A' }, { text: 'B', shown: false }, { text: 'C', required: false }]), { ...consentPage([{ text: 'X', shown: false }]), pageId: 'off', order: -1 }, takePhotoPage];
  mockDeps(t, { session: ADMIN, event: { customPages: pages } });
  const { GET } = await importRouteModule('get-guest-own-consent-off');
  const guest = (await (await GET(getRequest('?audience=guest'), params)).json()) as GuestEvent;
  assert.deepEqual(guest.data.event.customPages.map((p) => p.pageId), ['c', 'tp']);
  assert.deepEqual(guest.data.event.customPages[0].config.checkboxes, [{ text: 'A' }, { text: 'C', required: false }]);
  const editor = (await (await GET(getRequest(''), params)).json()) as GuestEvent;
  assert.equal(editor.data.event.customPages.length, 3);
  assert.equal(editor.data.event.customPages[0].config.checkboxes?.length, 3, 'the editor must be able to switch a checkbox on again');
});

test('GET for the editor: what each kind of checkbox is for the event and for its partner alone, so “Same as the partner” can say what it gives', async (t) => {
  const partner = { partnerId: 'P', consentSettings: { terms: { shown: true, required: true } }, galleryConsent: true };
  mockDeps(t, { session: ADMIN, event: { partnerId: 'P', galleryConsent: false, customPages: [] }, partner });
  const { GET } = await importRouteModule('get-editor-checkboxes');
  const body = (await (await GET(getRequest(''), params)).json()) as { data: { event: { effectiveCheckboxes: Record<string, { shown: boolean; source: string }>; partnerCheckboxes: Record<string, { shown: boolean; checked: boolean }> } } };
  assert.equal(body.data.event.effectiveCheckboxes.gallery.shown, false);
  assert.equal(body.data.event.effectiveCheckboxes.gallery.source, 'event');
  assert.equal(body.data.event.effectiveCheckboxes.terms.source, 'partner');
  assert.equal(body.data.event.partnerCheckboxes.gallery.shown, true, 'what the event would get if it followed');
  assert.equal(body.data.event.partnerCheckboxes.terms.checked, true);
  const guest = (await (await GET(getRequest('?audience=guest'), params)).json()) as { data: { event: Record<string, unknown> } };
  assert.equal('effectiveCheckboxes' in guest.data.event, false, 'a guest is not sent the editors’ view');
});

// The welcome page screen is drawn in the event's colours (issue 327): a save that changes them asks for the picture to be drawn again (after the response, if the event has it); any other save does not.
test('PATCH: a change of the brand colours or of the Start button colours schedules a redraw of the welcome page screen picture; any other change does not', async (t) => {
  const scheduled: Array<{ event: { _id?: unknown; welcomeScreen?: unknown }; reason: string }> = [];
  const redrawReal = await import('@/lib/screen/welcome-redraw');
  t.mock.module('@/lib/screen/welcome-redraw', { namedExports: { ...redrawReal, scheduleWelcomeRedraw: (event: { _id?: unknown; welcomeScreen?: unknown }, reason: string) => scheduled.push({ event, reason }) } });
  const welcome = (fill: string) => ({ pageId: 'w', pageType: 'welcome', order: 0, isActive: true, config: { title: 'Welcome', buttonText: 'Start', buttonColor: fill } });
  mockDeps(t, { event: { customPages: [welcome(hex('111111'))], welcomeScreen: { url: 'https://blob.example/w.png' } }, session: ADMIN });
  const { PATCH } = await importRouteModule('welcome-redraw-colours');

  assert.equal((await PATCH(patchRequest({ loadingText: 'Hello' }), params)).status, 200);
  assert.equal((await PATCH(patchRequest({ customPages: [{ ...welcome(hex('111111')), config: { title: 'Another title', buttonText: 'Start', buttonColor: hex('111111') } }] }), params)).status, 200);
  assert.equal(scheduled.length, 0, 'a text, or a page title, is not a colour');

  assert.equal((await PATCH(patchRequest({ brandColor: OWN_PRIMARY }), params)).status, 200);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].reason, 'colours');
  assert.equal((scheduled[0].event.welcomeScreen as { url: string }).url, 'https://blob.example/w.png');

  assert.equal((await PATCH(patchRequest({ brandColor: OWN_PRIMARY }), params)).status, 200);
  assert.equal(scheduled.length, 1, 'the same colour again changes nothing');

  assert.equal((await PATCH(patchRequest({ customPages: [welcome(hex('222222'))] }), params)).status, 200);
  assert.equal(scheduled.length, 2, 'the Start button colour changed');
});

// --- Who reads the stored event, and what everyone else gets (lib/events/guest-payload.ts) --------------------------------------------------------------
const PRIVATE_FIELDS = {
  counterSync: { lastError: 'x' }, shortLinkSync: { bitly: 'x' }, notifications: { submissionResultEmailSubject: 'x' }, emailLegal: { company: 'x' },
  annotationVocabulary: ['x'], slotSnapshots: { a: 1 }, createdBy: 'admin-1', messmassEventId: 'm1', consentSettings: {}, someNewField: 'x',
};
const FRAME_ROW = { frameId: 'f1', name: 'Frame', imageUrl: 'https://blob.example/f1.png', width: 10, height: 10, isActive: true };
const readEvent = async (route: RouteModule, query = '') => ((await (await route.GET(getRequest(query), params)).json()) as { data: { event: Record<string, unknown> } }).data.event;

test('GET without access to the event answers with the listed fields only, signed in or not, whatever audience is asked for', async (t) => {
  for (const [i, session] of [null, PARTNER_MANAGER, { ...ADMIN, appAccess: false }].entries()) {
    await t.test(`case ${i}`, async (t) => {
      mockDeps(t, { session, event: { ...PRIVATE_FIELDS, frameDesign: SNAPSHOT, name: 'Fan Day', frames: [{ frameId: 'f1', isActive: true, addedBy: 'admin-1' }], welcomeScreen: { url: 'https://blob.example/w.png', key: 'k' } }, frameRows: [FRAME_ROW] });
      const route = await importRouteModule(`trimmed-${i}`);
      for (const query of ['', '?audience=guest', '?audience=admin']) {
        const event = await readEvent(route, query);
        assert.deepEqual(Object.keys(event).filter((key) => !(GUEST_EVENT_FIELDS as readonly string[]).includes(key)), []);
        assert.deepEqual([event._id, event.name], [EVENT_ID, 'Fan Day']);
        assert.deepEqual(Object.keys((event.frames as object[])[0]).sort(), ['frameDetails', 'frameId', 'isActive']);
        assert.deepEqual(event.welcomeScreen, { url: 'https://blob.example/w.png' });
      }
    });
  }
});

test('GET: a global admin and a person assigned to the partner read the stored event, and the capture page’s answer when they ask for that', async (t) => {
  for (const [i, options] of [{ session: ADMIN }, { session: PARTNER_MANAGER, partnerAllowed: true }].entries()) {
    await t.test(`case ${i}`, async (t) => {
      mockDeps(t, { ...options, event: { ...PRIVATE_FIELDS, frameDesign: SNAPSHOT, name: 'Fan Day' } });
      const route = await importRouteModule(`full-${i}`);
      const event = await readEvent(route);
      for (const field of Object.keys(PRIVATE_FIELDS)) assert.ok(field in event, field);
      assert.equal('notifications' in (await readEvent(route, '?audience=guest')), false);
    });
  }
});
