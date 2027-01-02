/**
 * Event Detail API
 * 
 * GET: Retrieve single event details with assigned frames and custom pages
 * PATCH: Update event details including customPages array
 * DELETE: Delete event with scoped partner authorization
 */

import { NextRequest, after } from 'next/server';
import { archiveDoc } from '@/lib/db/archive';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS, generateId, generateTimestamp, CustomPageType } from '@/lib/db/schemas';
import { ObjectId } from 'mongodb';
import { logInfo } from '@/lib/observability/logger';
import {
  withErrorHandler,
  requireAuth,
  optionalAuth,
  apiSuccess,
  apiNotFound,
  apiBadRequest,
  apiForbidden,
  validateRequiredFields,
  checkRateLimit,
  RATE_LIMITS,
} from '@/lib/api';
import { normalizeGoShortSlugInput } from '@/lib/go-short-url';
import { getPartnerScopedAccessForEvent, isGlobalAdminSession } from '@/lib/partners/authorization';
import { normalizeEventVisualSettings } from '@/lib/events/visual-settings';
import { normalizeEventSharePageSettings } from '@/lib/events/share-page-settings';
import { isUiLanguage, UI_LANGUAGES } from '@/lib/i18n';
import { effectiveCameraMode, parseCameraMode } from '@/lib/camera/mode';
import { effectiveGalleryConsent, parseGalleryConsent } from '@/lib/events/gallery-consent';
import { chosenDocuments, effectiveCheckboxes, parseCheckboxSettings } from '@/lib/events/checkbox-settings';
import { sanitizeNotificationSettings } from '@/lib/email/notification-settings';
import { normalizeSubmissionEmailPolicy } from '@/lib/email/submission-result-email';
import { captureFrameOf } from '@/lib/frame/capture';
import { normalizePhotoVettingInput, photoVettingRequired } from '@/lib/events/photo-vetting';
import { normalizePhotoModerationPrecheckInput } from '@/lib/events/photo-moderation';
import { moderationConfiguration } from '@/lib/photo-moderation/config';
import { applyEventBrandColours } from '@/lib/events/brand-colours';
import { parseMessageArea } from '@/lib/frame/message-area';
import { sanitizeDefaultPageOrders, withDefaultJourneyPages } from '@/lib/events/default-pages';
import { loadEventTexts } from '@/lib/i18n/overrides';
import { storedPartnerPictures, withPartnerPictures } from '@/lib/events/partner-pictures';
import { sanitizeCheckboxes, withShownCheckboxes } from '@/lib/events/consent';
import { eventGetsDefaults, getDefaultsRollout } from '@/lib/admin/defaults-rollout';
import { pickGuestFields } from '@/lib/events/guest-payload';
import { loadEventTheme } from '@/lib/theme/load';
import { brokenAddresses, withoutBroken } from '@/lib/media/pictures';
import { needsThemeRefresh, refreshEventTheme } from '@/lib/theme/refresh';
import { trackedSlugExists } from '@/lib/short-links/store';
import { journeyRecordingEnabled } from '@/lib/journey/setting';
import { colourInputsOf, scheduleDefaultWelcomeScreen, scheduleWelcomeRedraw } from '@/lib/screen/welcome-redraw';
import { validateWelcomeElements } from '@/lib/events/welcome-composition';
import { filterUnavailableVisualAssetUrls, visualAssetVisibleToEvent } from '@/lib/visual-assets/filter';
import { applyExperienceConfig, experienceConfigFromEvent, hasLegacyLocalJourney, JOURNEY_FLOW_FIELDS, journeyConfigFromStoredTemplate, journeyTemplateForAdmin, parseExperienceTemplateConfig, parseExperienceTemplateSelection, resolveEventExperienceConfig, validateTemplateAssetScope, type ExperienceTemplateConfig } from '@/lib/visual-assets/templates';
import { resolveTemplateConfig } from '@/lib/visual-assets/resolve';
import { JOURNEY_TEST_COOKIE, readJourneyTestGrant } from '@/lib/visual-assets/journey-test-cookie';

interface EventFrameDetails {
  frameId: string;
  name?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  hashtags?: string[];
  /** The library item's own switch and age: the capture page offers active frames, newest first (camera#361). */
  isActive?: boolean;
  createdAt?: string;
  /** What the library item stores; only whether it has a usable one leaves this route (`hasMessageArea`). */
  messageArea?: unknown;
  /** The frame carries the messages of an event (camera#366): it is not a complete frame the guest picks. */
  hasMessageArea?: boolean;
}

interface EventFrameAssignment {
  frameId: string;
  isActive?: boolean;
  frameDetails?: EventFrameDetails | null;
}

interface EventDoc {
  _id: ObjectId;
  eventId?: string;
  shortUrlSlug?: string | null;
  isActive?: boolean;
  frames?: EventFrameAssignment[];
  [key: string]: unknown;
}

function buildEventLookupQuery(eventIdentifier: string) {
  const normalized = eventIdentifier.trim();
  const or: Array<Record<string, unknown>> = [];

  if (ObjectId.isValid(normalized)) {
    or.push({ _id: new ObjectId(normalized) });
  }

  or.push({ eventId: normalized });
  or.push({ shortUrlSlug: normalized });

  return { $or: or };
}

/** Room for the work done after a response: the draw of a missing welcome page screen picture may also make the default slideshow (lib/screen/welcome-redraw.ts, up to 40 s). */
export const maxDuration = 60;

/**
 * GET /api/events/[eventId]
 * Retrieve event details by MongoDB _id, event UUID, or short-url slug.
 * An active event can be read without signing in, as the capture page reads it: the fields of lib/events/guest-payload.ts.
 * The stored event needs access to it: a global admin, or an active assignment to the event's partner.
 */
export const GET = withErrorHandler(async (
  request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) => {
  await checkRateLimit(request, RATE_LIMITS.READ);
  const session = await optionalAuth(request);

  const { eventId } = await context.params;
  if (!eventId?.trim()) {
    throw apiBadRequest('Event identifier is required');
  }

  const db = await connectToDatabase();

  // Get event details including custom pages
  const event = await db
    .collection(COLLECTIONS.EVENTS)
    .findOne(buildEventLookupQuery(eventId)) as EventDoc | null;

  if (!event) {
    throw apiNotFound('Event');
  }

  if (!event.isActive) {
    if (!session) {
      throw apiNotFound('Event');
    }

    const access = await getPartnerScopedAccessForEvent(db, event._id.toString(), session);
    if (!access.allowed) {
      throw apiForbidden('Partner-level access is required to read this event');
    }
  }

  // An event that has no welcome page screen picture gets the default one after this response (owner answer 617, issue 327, lib/screen/welcome-redraw.ts): its default slideshow when it has
  // none, then the picture, so an old event follows the default rule like a new one with nothing to run by hand. A page's own picture always wins and is never touched.
  scheduleDefaultWelcomeScreen(event as unknown as Record<string, unknown>);

  // Populate frame details for assigned frames
  // This enriches event.frames[] with full frame data (name, thumbnailUrl, etc.)
  // A guest is not sent a frame whose picture is gone (issue 514); an admin still sees every frame, to fix it.
  // Everyone without access to the event gets the capture page's answer, whatever they ask for (lib/events/guest-payload.ts); the stored event goes to people who manage it.
  const audienceGuest = request.nextUrl.searchParams.get('audience') === 'guest';
  const fullAccess = !audienceGuest && Boolean(session) &&
    (isGlobalAdminSession(session) || (await getPartnerScopedAccessForEvent(db, event._id.toString(), session!, 'viewer')).allowed);
  const forGuest = !fullAccess;
  if (forGuest && !audienceGuest) {
    logInfo('events.public_read_trimmed', 'Event read without access to it: answered as the capture page', { eventRef: event._id.toString().slice(-8), signedIn: Boolean(session) });
  }
  const eventPartner = typeof event.partnerId === 'string' && event.partnerId
    ? await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId: event.partnerId })
    : null;
  const brokenPictures = forGuest ? await brokenAddresses(db) : new Set<string>();
  if (event.frames && event.frames.length > 0) {
    const frameIds = event.frames.map((frame) => frame.frameId);
    const frames = await db
      .collection(COLLECTIONS.FRAMES)
      .find({ frameId: { $in: frameIds } })
      .toArray() as unknown as EventFrameDetails[];
    
    const frameById = new Map(frames.map((frame) => [frame.frameId, frame]));
    // Map frame details to each assignment. Under v2 inheritance a parent
    // hide, disabled source asset, or stopped sharing boundary removes it from
    // the guest response even when an old event assignment still references it.
    event.frames = event.frames.filter((assignment) => {
      const frame = frameById.get(assignment.frameId);
      if (forGuest && frame && !visualAssetVisibleToEvent(frame as unknown as Record<string, unknown>, 'frames', assignment.frameId, event, eventPartner as unknown as Record<string, unknown> | null)) return false;
      return !brokenPictures.has(frame?.imageUrl ?? '');
    }).map((assignment) => {
      const frameDetails = frameById.get(assignment.frameId);
      return {
        ...assignment,
        frameDetails: frameDetails ? {
          frameId: frameDetails.frameId,
          name: frameDetails.name,
          thumbnailUrl: frameDetails.thumbnailUrl,
          imageUrl: frameDetails.imageUrl,
          width: frameDetails.width,
          height: frameDetails.height,
          hashtags: frameDetails.hashtags,
          isActive: frameDetails.isActive,
          createdAt: frameDetails.createdAt,
          hasMessageArea: parseMessageArea(frameDetails.messageArea) !== null,
        } : null
      };
    });
  }

  // The generated default frame reaches the capture page as `generatedFrame`, derived: present only while the event
  // explicitly enabled the optional default frame, has usable generated images, and has no active frame of its own (camera#236). The stored `frameDesign` (snapshot of messmass data, message list,
  // render internals) is admin data and is not part of this public response; admins read it from .../frame-design.
  // `photoVetting` (who changed it, when) is admin data: guests get `photoVettingRequired`, and when asked as a guest
  // (`?audience=guest`, the capture page) a vetted event with no "who are you" page before the photo gets the default one first:
  // every vetted event asks for an email or a social login (camera#264). The admin editor reads the stored pages, never this one.
  const requestedJourneyTestId = request.nextUrl.searchParams.get('journeyTestTemplateId')?.trim() ?? '';
  if (requestedJourneyTestId && !/^[A-Za-z0-9_-]{1,100}$/.test(requestedJourneyTestId)) {
    throw apiBadRequest('Invalid journey test selection.');
  }
  const testGrant = readJourneyTestGrant(request.cookies.get(JOURNEY_TEST_COOKIE)?.value, event._id.toString());
  const journeyTestId = requestedJourneyTestId || testGrant?.templateId || '';
  let resolvedExperience = null;
  let journeyTest: { name: string } | null = null;
  if (journeyTestId) {
    const grantMatches = testGrant?.templateId === journeyTestId;
    let managerCanTest = Boolean(session && isGlobalAdminSession(session));
    if (!managerCanTest && session) {
      const access = await getPartnerScopedAccessForEvent(db, event._id.toString(), session, 'manager');
      managerCanTest = access.allowed;
    }
    if (!grantMatches && !managerCanTest) throw apiForbidden('Start this journey test from the authenticated admin editor.');

    // Only test a global or this event's partner journey; never let a client select an unrelated event's private journey.
    const allowedTemplateOwners = [
      { level: 'global', ownerId: null },
      ...(typeof event.partnerId === 'string' && event.partnerId ? [{ level: 'partner', ownerId: event.partnerId }] : []),
    ];
    const storedTemplate = await db.collection(COLLECTIONS.EXPERIENCE_TEMPLATES).findOne({
      templateId: journeyTestId,
      $or: allowedTemplateOwners,
    });
    if (!storedTemplate) throw apiNotFound('Journey');
    const safeTemplate = journeyTemplateForAdmin(storedTemplate as Record<string, unknown>);
    if (!safeTemplate) throw apiBadRequest('This journey has invalid saved page data and cannot be tested.');
    // `journeyTestId` was validated above and is the exact ID used in the scoped database lookup.
    resolvedExperience = { templateId: journeyTestId, config: safeTemplate.config };
    journeyTest = { name: typeof safeTemplate.name === 'string' ? safeTemplate.name : 'Journey test' };
  } else {
    resolvedExperience = await resolveEventExperienceConfig(
      db,
      event as unknown as Record<string, unknown>,
      eventPartner as unknown as Record<string, unknown> | null,
    );
  }
  const eventWithExperience = applyExperienceConfig(event as unknown as Record<string, unknown>, resolvedExperience);
  const effectiveTemplateName = !forGuest && resolvedExperience?.templateId
    ? (await db.collection(COLLECTIONS.EXPERIENCE_TEMPLATES).findOne({ templateId: resolvedExperience.templateId }, { projection: { name: 1 } }))?.name
    : undefined;
  const guestSafeEvent = forGuest
    ? await filterUnavailableVisualAssetUrls(db, eventWithExperience, event, eventPartner as unknown as Record<string, unknown> | null)
    : eventWithExperience;
  const { frameDesign, photoVetting, ...publicEvent } = guestSafeEvent;
  // Template selection is admin configuration; only its resolved experience
  // belongs in the public capture payload.
  delete publicEvent.experienceTemplate;
  delete publicEvent.effectiveExperienceTemplateId;
  // The precheck switch is admin-only; guest clients must not learn moderation settings.
  delete publicEvent.photoModerationPrecheck;
  // When the default welcome picture was last tried (lib/screen/welcome-redraw.ts) is bookkeeping, not part of the event.
  delete publicEvent.welcomeScreenTriedAt;
  const vettingRequired = photoVettingRequired({ photoVetting: photoVetting as { required?: unknown } | undefined });

  // The look of the guest pages (camera#285): the messmass style snapshot of the event, or for an event without one camera's own
  // name and partner logo with the system default look. A snapshot that is stale (messmass said something changed) or older than a
  // day is refreshed after this response, so the next guest sees the new theme without waiting for it.
  if (event.isActive && needsThemeRefresh(event as unknown as Record<string, unknown>)) {
    after(async () => {
      await refreshEventTheme(db, event as unknown as Record<string, unknown>);
    });
  }

  // The default consent page comes with the journey defaults: an event created with them, or any event once the global switch is on (camera#330).
  // The page editor asks too (camera#378): it shows the journey from the same function, so it needs to know which defaults the event gets.
  // A selected global/partner/event journey opts the child into its standard
  // localized consent step; the checkbox choices themselves stay event-owned.
  const consentDefault = eventGetsDefaults(event as { journeyDefaults?: unknown }, await getDefaultsRollout(db)) || Boolean(resolvedExperience?.templateId);
  // The default welcome page needs the picture drawn from the event's default slideshow (issue 327): an event without it gets none.
  const hasWelcomeScreen = typeof (guestSafeEvent as { welcomeScreen?: { url?: unknown } }).welcomeScreen?.url === 'string';
  // The wordings an admin wrote for the event's partner or for the event, in its language: the default pages use them (lib/i18n/overrides.ts, issue 353). None written: an empty object.
  // The language is the event's own, or its partner's when the event has none (the partner's default language).
  const { overrides: texts, language, partner } = await loadEventTexts(db, event as unknown as Record<string, unknown>, eventPartner);
  // A picture field a page left empty shows the partner's default picture, at read time and never stored (lib/events/partner-pictures.ts, issue 368).
  const storedPictures = storedPartnerPictures(partner?.pictures);
  const partnerPictures = forGuest
    ? await filterUnavailableVisualAssetUrls(db, storedPictures, event, partner as unknown as Record<string, unknown> | null)
    : storedPictures;
  // What the event gets for every kind of checkbox (issue 558, lib/events/checkbox-settings.ts): its own choice, else its partner's, else the standard (what the journey always did).
  // Resolve the two legacy checkbox choices from the event as well as consentSettings. Omitting these fields here made a guest follow the partner/standard setting even when the event had chosen its own value.
  const checkboxes = effectiveCheckboxes(event as { consentSettings?: unknown; acceptanceOnWhoAreYou?: unknown; galleryConsent?: unknown }, partner);

  // Return event with serialized _id
  // customPages is included automatically
  // A guest is not sent a picture that its host no longer has (issue 514, CLAUDE.md section 9): a logo, a page picture, the welcome screen. The admin editor reads the stored values.
  const shown = <T,>(value: T): T => withoutBroken(value, brokenPictures);
  const savedFrameSelectionTiles = publicEvent.frameSelectionTiles && typeof publicEvent.frameSelectionTiles === 'object'
    ? publicEvent.frameSelectionTiles as Record<string, unknown>
    : {};
  const frameSelectionTiles = Object.fromEntries(
    Object.entries(savedFrameSelectionTiles).filter(([, tile]) => {
      if (!tile || typeof tile !== 'object' || Array.isArray(tile)) return false;
      const imageUrl = (tile as { imageUrl?: unknown }).imageUrl;
      return !forGuest || typeof imageUrl !== 'string' || !brokenPictures.has(imageUrl);
    }),
  );
  const answer = shown({
    ...publicEvent,
    frameSelectionTiles,
    theme: await loadEventTheme(db, event as unknown as Record<string, unknown>),
    // A guest gets the consent checkboxes that are switched on only (issue 558): a page whose checkboxes are all off is not a step, and the acceptance on the Who-are-you page is the effective value (event, partner, standard).
    ...(forGuest ? { customPages: withShownCheckboxes(withPartnerPictures(withDefaultJourneyPages((guestSafeEvent.customPages ?? []) as Parameters<typeof withDefaultJourneyPages>[0], { vettingRequired, consentDefault, language, hasWelcomeScreen, texts, defaultOrders: guestSafeEvent.defaultPageOrders as Record<string, number> | undefined, documents: chosenDocuments(checkboxes) }), partnerPictures)), acceptanceOnWhoAreYou: checkboxes.acceptance.shown } : {}),
    photoVettingRequired: vettingRequired,
    // How the photo is taken (issue 547): the event's own choice, else its partner's, else the standard. `cameraMode` stays the stored choice, which the editor shows.
    effectiveCameraMode: effectiveCameraMode(event as { cameraMode?: unknown }, partner),
    // Whether the capture page asks for the permission to show the photo in the public gallery (issue 554): the event's own choice, else its partner's, else not. `galleryConsent` stays the stored choice, which the editors show.
    effectiveGalleryConsent: effectiveGalleryConsent(event as { galleryConsent?: unknown }, partner),
    // Whether the permission to show the photo in the public gallery, and the acceptance sentence on the Who-are-you page, must be ticked (issue 558); the editors also read the effective value of every kind, for the event and for its partner alone ("Same as the partner").
    effectiveGalleryRequired: checkboxes.gallery.required,
    effectiveAcceptanceRequired: checkboxes.acceptance.required,
    ...(forGuest ? {} : { effectiveCheckboxes: checkboxes, partnerCheckboxes: effectiveCheckboxes(null, partner) }),
    // Whether the event sends the welcome e-mail (epic 463): the capture page tells the server who registered only when it does.
    welcomeEmailEnabled: normalizeSubmissionEmailPolicy(event.notifications, language).types.welcome.enabled,
    // Whether the capture page records the anonymous journey (issue 521, phase 2): the owner's global kill switch, on unless switched off (lib/journey/setting.ts). Only the guest answer carries it, and the page records nothing unless it is exactly true.
    ...(forGuest ? { journeyRecording: await journeyRecordingEnabled(db) } : {}),
    // What decides which default pages this event gets (lib/events/journey.ts): the page editor builds the journey from it.
    journeyContext: { vettingRequired, consentDefault, language, hasWelcomeScreen, texts, ...(chosenDocuments(checkboxes) ? { documents: chosenDocuments(checkboxes) } : {}), ...(guestSafeEvent.defaultPageOrders ? { defaultOrders: guestSafeEvent.defaultPageOrders as Record<string, number> } : {}) },
    ...(forGuest && journeyTest ? { journeyTest } : {}),
    ...(!forGuest && typeof effectiveTemplateName === 'string' ? { effectiveExperienceTemplateName: effectiveTemplateName } : {}),
    _id: event._id.toString(),
    // The generated-frame response also carries mapped message-frame compositions; generatedFrameEnabled gates only the generated fallback.
    generatedFrame: captureFrameOf({
      frames: guestSafeEvent.frames as EventFrameAssignment[] | undefined,
      generatedFrameEnabled: event.generatedFrameEnabled === true,
      frameDesign: frameDesign as Parameters<typeof captureFrameOf>[0]['frameDesign'],
      frameSelection: guestSafeEvent.frameSelection as Parameters<typeof captureFrameOf>[0]['frameSelection'],
    }),
  });
  return apiSuccess({ event: fullAccess ? answer : pickGuestFields(answer) });
});

/**
 * PATCH /api/events/[eventId]
 * Update event details including customPages array
 * 
 * Request body can include:
 * - name: Event name
 * - description: Event description
 * - eventDate: Event date (ISO 8601)
 * - location: Event location
 * - isActive: Active status
 * - customPages: Array of custom page configurations
 *
 * Allowed for global admins and partner-scoped Events managers
 */
export const PATCH = withErrorHandler(async (
  request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) => {
  const session = await requireAuth(request);

  const { eventId } = await context.params;

  // Validate ObjectId format
  if (!ObjectId.isValid(eventId)) {
    throw apiBadRequest('Invalid event ID format');
  }

  const db = await connectToDatabase();
  if (!isGlobalAdminSession(session)) {
    const access = await getPartnerScopedAccessForEvent(db, eventId, session, 'manager');
    if (!access.allowed) {
      throw apiForbidden('Partner-level manager access is required to update this event');
    }
  }

  // Check event exists
  const event = await db
    .collection(COLLECTIONS.EVENTS)
    .findOne({ _id: new ObjectId(eventId) }) as EventDoc | null;

  if (!event) {
    throw apiNotFound('Event');
  }
  // The colours the welcome page screen is drawn in, as they are before this save (issue 327).
  const coloursBefore = colourInputsOf(event);

  // Parse request body
  const body = await request.json();
  const {
    name,
    description,
    eventDate,
    location,
    loadingText,
    isActive,
    logoUrl,
    emailFooterImageUrl,
    showLogo,
    brandColor,
    brandBorderColor,
    customPages,
    shortUrlSlug,
    notifications,
    visualSettings,
    sharePage,
    photoVetting,
    photoModerationPrecheck,
    uiLanguage,
    cameraMode,
    galleryConsent,
    consentSettings,
    tourEnabled,
    acceptanceOnWhoAreYou,
    defaultPageOrders,
    frameMessageSelectionDisplay,
    experienceTemplate,
  } = body;

  // Build update object with only provided fields
  const updateFields: Record<string, unknown> = {
    updatedAt: generateTimestamp(),
  };

  if (name !== undefined) {
    updateFields.name = name.trim();
  }
  if (description !== undefined) {
    updateFields.description = description.trim() || null;
  }
  if (eventDate !== undefined) {
    updateFields.eventDate = eventDate.trim() || null;
  }
  if (location !== undefined) {
    updateFields.location = location.trim() || null;
  }
  if (loadingText !== undefined) {
    updateFields.loadingText = loadingText.trim() || null;
  }
  if (logoUrl !== undefined) {
    updateFields.logoUrl = logoUrl?.trim() || null;
  }
  if (emailFooterImageUrl !== undefined) {
    const footer = typeof emailFooterImageUrl === 'string' ? emailFooterImageUrl.trim() : '';
    if (footer && !/^https:\/\/[^\s]+$/.test(footer)) {
      throw apiBadRequest('emailFooterImageUrl must be an https address');
    }
    updateFields.emailFooterImageUrl = footer || null;
  }
  if (showLogo !== undefined) {
    updateFields.showLogo = Boolean(showLogo);
  }
  // Brand colors (camera#380): by default they come from messmass, so a colour is stored only when it is submitted, and a save that does not send them leaves them
  // alone. Empty or null clears a colour; with both cleared the event takes the default of its partner, else it follows messmass again.
  if (brandColor !== undefined || brandBorderColor !== undefined) {
    const partnerRow = await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId: event.partnerId }, { projection: { defaultBrandColors: 1 } });
    const change = applyEventBrandColours(event as { brandColor?: unknown; brandBorderColor?: unknown }, { brandColor, brandBorderColor }, partnerRow?.defaultBrandColors as { primary?: string; secondary?: string } | undefined);
    if (!change.ok) throw apiBadRequest(change.error);
    Object.assign(updateFields, change.fields);
  }
  if (isActive !== undefined) {
    if (typeof isActive !== 'boolean') {
      throw apiBadRequest('isActive must be true or false');
    }
    updateFields.isActive = isActive;
  }

  if (shortUrlSlug !== undefined) {
    const norm = normalizeGoShortSlugInput(shortUrlSlug);
    if (!norm.ok) {
      throw apiBadRequest(norm.error);
    }
    if (norm.slug) {
      const dup = await db.collection(COLLECTIONS.EVENTS).findOne({
        shortUrlSlug: norm.slug,
        _id: { $ne: new ObjectId(eventId) },
      });
      if (dup) {
        throw apiBadRequest('This short URL is already used by another event.');
      }
      if (await trackedSlugExists(db, norm.slug)) {
        throw apiBadRequest('This short URL is already used by a tracked link.');
      }
    }
    updateFields.shortUrlSlug = norm.slug;
  }

  if (notifications !== undefined) {
    updateFields.notifications = sanitizeNotificationSettings(notifications);
  }

  // The guided tour is off unless an editor turns it on (camera#356).
  if (tourEnabled !== undefined) {
    if (typeof tourEnabled !== 'boolean') throw apiBadRequest('tourEnabled must be true or false');
    updateFields.tourEnabled = tourEnabled;
  }
  // The consent page as one checkbox on the Who-are-you page (issue 523): off unless an editor turns it on. Null (issue 558) is "no choice of its own": the event follows its partner's.
  if (acceptanceOnWhoAreYou !== undefined) {
    if (acceptanceOnWhoAreYou !== null && typeof acceptanceOnWhoAreYou !== 'boolean') throw apiBadRequest('acceptanceOnWhoAreYou must be true, false or null');
    updateFields.acceptanceOnWhoAreYou = acceptanceOnWhoAreYou;
  }
  // Shown and required for the other kinds of checkbox (issue 558): the object replaces what was stored; null or empty is "no choice of its own" for every kind.
  if (consentSettings !== undefined) {
    const parsed = parseCheckboxSettings(consentSettings);
    if (!parsed.ok) throw apiBadRequest(parsed.error);
    updateFields.consentSettings = parsed.value;
  }
  if (defaultPageOrders !== undefined) {
    // Where the editor put the default pages (issue 535): only the known default pages with finite numbers; an empty object puts them back in their default places.
    const orders = sanitizeDefaultPageOrders(defaultPageOrders);
    if (orders === null) throw apiBadRequest('defaultPageOrders must be an object of page ids and numbers');
    updateFields.defaultPageOrders = orders;
  }
  if (frameMessageSelectionDisplay !== undefined) {
    if (!['automatic', 'show', 'hide', 'messages-only'].includes(frameMessageSelectionDisplay as string)) {
      throw apiBadRequest('frameMessageSelectionDisplay must be automatic, show, hide or messages-only');
    }
    updateFields.frameMessageSelectionDisplay = frameMessageSelectionDisplay;
  }
  // The language of the user interface (camera#352): a language we have, or empty for the default (English).
  if (uiLanguage !== undefined) {
    if (uiLanguage === null || uiLanguage === '') {
      updateFields.uiLanguage = null;
    } else if (isUiLanguage(uiLanguage)) {
      updateFields.uiLanguage = uiLanguage;
    } else {
      throw apiBadRequest('uiLanguage must be one of: ' + UI_LANGUAGES.join(', '));
    }
  }
  // How the event takes the photo (issue 547): its own choice, or empty to follow its partner's.
  if (cameraMode !== undefined) {
    const parsed = parseCameraMode(cameraMode);
    if (!parsed.ok) throw apiBadRequest(parsed.error);
    updateFields.cameraMode = parsed.value;
  }
  // Whether this event asks for the user's own permission to show a photo in the public gallery (issue 554): its own choice, or empty to follow its partner's.
  if (galleryConsent !== undefined) {
    const parsed = parseGalleryConsent(galleryConsent);
    if (!parsed.ok) throw apiBadRequest(parsed.error);
    updateFields.galleryConsent = parsed.value;
  }
  if (visualSettings !== undefined) {
    updateFields.visualSettings = normalizeEventVisualSettings(visualSettings);
  }

  // Photo vetting (camera#263): only a global admin switches it, on or off.
  if (photoVetting !== undefined) {
    if (!isGlobalAdminSession(session)) {
      throw apiForbidden('Only a global admin can change photo vetting');
    }
    const setting = normalizePhotoVettingInput(photoVetting, session.user.email ?? null);
    if (!setting) {
      throw apiBadRequest('photoVetting.required must be true or false');
    }
    updateFields.photoVetting = setting;
  }

  // Optional advisory content screening: a separate setting, enabled only while photo vetting is on; never a publication decision.
  if (photoModerationPrecheck !== undefined) {
    if (!isGlobalAdminSession(session)) {
      throw apiForbidden('Only a global admin can change the photo moderation precheck');
    }
    const setting = normalizePhotoModerationPrecheckInput(photoModerationPrecheck, session.user.email ?? null);
    if (!setting) throw apiBadRequest('photoModerationPrecheck.enabled must be true or false');
    if (setting.enabled && !moderationConfiguration()) throw apiBadRequest('Camera moderation service credentials are not configured');
    if (setting.enabled && !photoVettingRequired({ photoVetting: event.photoVetting as { required?: unknown } | null | undefined })) {
      throw apiBadRequest('Enable photo vetting before enabling the content precheck');
    }
    updateFields.photoModerationPrecheck = setting;
  }

  if (sharePage !== undefined) {
    updateFields.sharePage = normalizeEventSharePageSettings(sharePage);
  }

  if (experienceTemplate !== undefined) {
    const parsed = parseExperienceTemplateSelection(experienceTemplate);
    if (!parsed.ok) throw apiBadRequest(parsed.reason);
    if (parsed.value.mode === 'inherit' && hasLegacyLocalJourney(event as Record<string, unknown>)) {
      throw apiBadRequest('Create a named Event Journey from the existing event pages before switching this event to its parent default.');
    }
    if (parsed.value.mode === 'template' && typeof parsed.value.templateId === 'string') {
      const template = await db.collection(COLLECTIONS.EXPERIENCE_TEMPLATES).findOne({
        templateId: parsed.value.templateId,
        level: 'event',
        ownerId: String(event.eventId),
      });
      if (!template) throw apiBadRequest('Choose a template owned by this event.');
      if (!journeyConfigFromStoredTemplate(template.config)) throw apiBadRequest('This Event Journey has invalid saved page data and cannot be selected.');
    }
    updateFields.experienceTemplate = parsed.value;
  }

  // Handle customPages array
  // Validates page structure and ensures proper ordering
  if (customPages !== undefined) {
    if (!Array.isArray(customPages)) {
      throw apiBadRequest('customPages must be an array');
    }

    // Validate each page
    for (const page of customPages) {
      // Required fields
      validateRequiredFields(page, ['pageId', 'pageType', 'order', 'isActive', 'config']);

      // Mongo / JSON may deserialize `order` as string — capture flow only accepts numbers
      if (typeof page.order !== 'number') {
        const n = Number(page.order);
        if (!Number.isFinite(n)) {
          throw apiBadRequest('page.order must be a number');
        }
        page.order = n;
      }

      // Validate pageType first
      const validTypes = Object.values(CustomPageType);
      if (!validTypes.includes(page.pageType)) {
        throw apiBadRequest(`Invalid pageType: ${page.pageType}. Must be one of: ${validTypes.join(', ')}`);
      }

      // Non–take-photo: title + primary button required; description is optional in the admin UI. The submit page (issue 535) is a marker like the take-photo page: it shows nothing of its own.
      if (page.pageType !== 'take-photo' && page.pageType !== 'submit') {
        validateRequiredFields(page.config, ['title', 'buttonText']);
      } else {
        // take-photo only needs config object to exist
        if (!page.config || typeof page.config !== 'object') {
          throw apiBadRequest(`${page.pageType} pages must have config object`);
        }
      }

      // Validate type-specific config
      if (page.pageType === 'who-are-you') {
        // who-are-you pages should have nameLabel and emailLabel
        if (!page.config.nameLabel || !page.config.emailLabel) {
          throw apiBadRequest('who-are-you pages must have nameLabel and emailLabel in config');
        }
      }

      if (page.pageType === 'accept') {
        // accept pages need a checkbox: a list of checkboxes (each with a text and an optional https link, camera#330) or the single checkboxText
        const checkboxes = sanitizeCheckboxes(page.config.checkboxes);
        if (checkboxes.length === 0 && !page.config.checkboxText) {
          throw apiBadRequest('accept pages must have checkboxText or checkboxes in config');
        }
        page.config.checkboxes = checkboxes;
      }

      if (page.pageType === 'welcome' && page.config.welcomeElements !== undefined) {
        const welcomeError = validateWelcomeElements(page.config.welcomeElements);
        if (welcomeError) throw apiBadRequest(welcomeError);
      }
      
      // CTA pages: checkboxText is optional (used as URL to visit)
      // No validation needed as it's an optional field

      // Ensure timestamps exist
      if (!page.createdAt) {
        page.createdAt = generateTimestamp();
      }
      page.updatedAt = generateTimestamp();
    }

    updateFields.customPages = customPages;
  }

  // A first local edit of an inherited journey forks an event-owned version.
  // Later parent changes then cannot alter this event. Legacy event pages stay
  // local until the editor explicitly converts them or chooses inheritance.
  const storedSelection = (updateFields.experienceTemplate ?? event.experienceTemplate) as import('@/lib/visual-assets/contracts').ExperienceTemplateSelection | null | undefined;
  const legacyJourney = updateFields.experienceTemplate === undefined && hasLegacyLocalJourney(event as Record<string, unknown>);
  const selectedTemplateId = storedSelection?.mode === 'template' && typeof storedSelection.templateId === 'string'
    ? storedSelection.templateId
    : null;
  const selectedEventTemplate = selectedTemplateId
    ? await db.collection(COLLECTIONS.EXPERIENCE_TEMPLATES).findOne({ templateId: selectedTemplateId, level: 'event', ownerId: String(event.eventId) })
    : null;
  const inheritsJourney = !legacyJourney && (
    storedSelection?.mode === 'inherit'
    || !storedSelection
    || (storedSelection.mode === 'template' && !selectedEventTemplate)
  );
  const changedConfig = experienceConfigFromEvent(updateFields);
  let createdTemplateId: string | null = null;
  if (Object.keys(changedConfig).length && selectedEventTemplate && selectedTemplateId) {
    const existingTemplate = selectedEventTemplate;
    const existingConfig = journeyConfigFromStoredTemplate(existingTemplate.config);
    if (!existingConfig) throw apiBadRequest('The selected Event Journey has invalid saved page data. Create a new version before editing it.');
    const merged = resolveTemplateConfig<ExperienceTemplateConfig>([
      { value: existingConfig },
      { mode: 'inherit', overrides: changedConfig },
    ]);
    const parsed = parseExperienceTemplateConfig(merged);
    if (!parsed.ok) throw apiBadRequest(parsed.reason);
    const partner = typeof event.partnerId === 'string' ? await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId: event.partnerId }) : null;
    const allowed = await validateTemplateAssetScope(db, 'event', parsed.config, event as Record<string, unknown>, partner as Record<string, unknown> | null);
    if (!allowed.ok) throw apiBadRequest(allowed.reason);
    await db.collection(COLLECTIONS.EXPERIENCE_TEMPLATES).updateOne({ templateId: selectedTemplateId }, { $set: { config: parsed.config, updatedAt: generateTimestamp(), updatedBy: session.user.id } });
    for (const field of JOURNEY_FLOW_FIELDS) delete updateFields[field];
  } else if (Object.keys(changedConfig).length && inheritsJourney) {
    const partner = typeof event.partnerId === 'string' ? await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId: event.partnerId }) : null;
    const resolutionEvent = { ...event, ...(storedSelection ? { experienceTemplate: storedSelection } : {}) } as Record<string, unknown>;
    const inherited = await resolveEventExperienceConfig(db, resolutionEvent, partner as Record<string, unknown> | null);
    if (inherited) {
      const merged = resolveTemplateConfig<ExperienceTemplateConfig>([
        { value: inherited.config },
        { mode: 'inherit', overrides: changedConfig },
      ]);
      const parsed = parseExperienceTemplateConfig(merged);
      if (!parsed.ok) throw apiBadRequest(parsed.reason);
      const allowed = await validateTemplateAssetScope(db, 'event', parsed.config, event as Record<string, unknown>, partner as Record<string, unknown> | null);
      if (!allowed.ok) throw apiBadRequest(allowed.reason);
      const now = generateTimestamp();
      const template = {
        templateId: generateId(), level: 'event' as const, ownerId: String(event.eventId),
        name: `${typeof event.name === 'string' ? event.name : 'Event'} journey`,
        config: parsed.config, createdAt: now, updatedAt: now, updatedBy: session.user.id,
      };
      if (!template.ownerId || template.ownerId === 'undefined') throw apiBadRequest('The event has no stable event id for its journey version.');
      await db.collection(COLLECTIONS.EXPERIENCE_TEMPLATES).insertOne(template);
      createdTemplateId = template.templateId;
      updateFields.experienceTemplate = { mode: 'template', templateId: template.templateId };
      for (const field of JOURNEY_FLOW_FIELDS) delete updateFields[field];
    }
  }

  // Update event in database
  let result;
  try {
    result = await db.collection(COLLECTIONS.EVENTS).updateOne({ _id: new ObjectId(eventId) }, { $set: updateFields });
  } catch (error) {
    if (createdTemplateId) await db.collection(COLLECTIONS.EXPERIENCE_TEMPLATES).deleteOne({ templateId: createdTemplateId });
    throw error;
  }

  if (result.matchedCount === 0) {
    if (createdTemplateId) await db.collection(COLLECTIONS.EXPERIENCE_TEMPLATES).deleteOne({ templateId: createdTemplateId });
    throw apiNotFound('Event');
  }

  // Fetch updated event
  const updatedEvent = await db
    .collection(COLLECTIONS.EVENTS)
    .findOne({ _id: new ObjectId(eventId) });

  // The welcome page screen is drawn in the event's colours (issue 327): when this save changed the brand colours or the colours of the Start button, the picture is drawn again after the response (once,
  // and only if the event has the picture; lib/screen/welcome-redraw.ts). A save that did not touch them schedules nothing.
  if (updatedEvent && coloursBefore !== colourInputsOf(updatedEvent)) scheduleWelcomeRedraw(updatedEvent, 'colours');

  return apiSuccess({
    event: {
      ...updatedEvent,
      _id: updatedEvent!._id.toString(),
    }
  });
});

/**
 * DELETE /api/events/[eventId]
 * Delete an event; a global admin can restore it
 * 
 * Admin only
 */
export const DELETE = withErrorHandler(async (
  request: NextRequest,
  context: { params: Promise<{ eventId: string }> }
) => {
  const session = await requireAuth(request);

  const { eventId } = await context.params;

  // Validate ObjectId format
  if (!ObjectId.isValid(eventId)) {
    throw apiBadRequest('Invalid event ID format');
  }

  const db = await connectToDatabase();
  if (!isGlobalAdminSession(session)) {
    const access = await getPartnerScopedAccessForEvent(db, eventId, session, 'admin');
    if (!access.allowed) {
      throw apiForbidden('Partner-level admin access is required to delete this event');
    }
  }

  // The event moves to `events_deleted`; POST /api/events/[eventId]/restore brings it back (camera#812)
  if (!(await archiveDoc(db, COLLECTIONS.EVENTS, new ObjectId(eventId), session.user.id))) {
    throw apiNotFound('Event');
  }
  logInfo('events.deleted', 'An event was deleted (it can be restored)', { eventId });

  return apiSuccess({
    message: 'Event deleted successfully',
    eventId,
  });
});
