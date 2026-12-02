/**
 * Events API - List and Create
 * 
 * GET: List the events of the session's partners (all for a global admin) with pagination, literal name search and a partner filter
 *      that can only narrow the scope
 * POST: Create new event (global admin or partner-scoped Events manager, requires partnerId)
 */

import { NextRequest } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS, generateId, generateTimestamp } from '@/lib/db/schemas';
import { inheritPartnerDefaults } from '@/lib/db/events';
import { normalizeGoShortSlugInput } from '@/lib/go-short-url';
import {
  withErrorHandler,
  requireAuth,
  parsePaginationParams,
  validateRequiredFields,
  apiSuccess,
  apiCreated,
  apiNotFound,
  apiBadRequest,
  apiForbidden,
} from '@/lib/api';
import {
  getPartnerScopedAccessForPartner,
  isGlobalAdminSession,
  listAccessiblePartnerIds,
} from '@/lib/partners/authorization';
import { normalizeEventVisualSettings } from '@/lib/events/visual-settings';
import { normalizeEventSharePageSettings } from '@/lib/events/share-page-settings';
import { sanitizeNotificationSettings } from '@/lib/email/notification-settings';
import { defaultPhotoVetting } from '@/lib/events/photo-vetting';
import { scheduleScreenForNewEvent } from '@/lib/screen/new-event-screen';
import { trackedSlugExists } from '@/lib/short-links/store';
import { SELFIE_SLOT } from '@/lib/slots/selfie';
import { logWarn } from '@/lib/observability/logger';
import { buildEventListFilter } from './list-filter';

/**
 * GET /api/events
 * List all events with optional pagination, search, and filtering
 * 
 * Query params:
 * - page: Page number (default: 1)
 * - limit: Items per page (default: 20)
 * - search: Search by event name
 * - partnerId: Filter by partner
 * - active: Filter by active status (true/false)
 */
export const GET = withErrorHandler(async (request: NextRequest) => {
  const { searchParams } = request.nextUrl;
  const { page, limit } = parsePaginationParams(searchParams);
  const search = searchParams.get('search');
  const partnerId = searchParams.get('partnerId');
  const active = searchParams.get('active');

  const session = await requireAuth(request);
  // Check order of docs/AUTHORIZATION.md: session, app access, global bypass, partner scope.
  if (session.appAccess === false) throw apiForbidden('No access to this app');
  if (search && search.length > 100) throw apiBadRequest('Search is too long');
  const db = await connectToDatabase();
  const accessiblePartnerIds = await listAccessiblePartnerIds(db, session, 'events');
  const isGlobalAdmin = isGlobalAdminSession(session);
  // Query parameters narrow the list; they never widen the session's partner scope (INV-A11, P0-26).
  const query = buildEventListFilter({ isGlobalAdmin, accessiblePartnerIds, partnerId, search, active });
  if (partnerId && !isGlobalAdmin && !accessiblePartnerIds.includes(partnerId)) {
    logWarn('events.list_partner_out_of_scope', 'A partner filter outside the session scope was ignored', {
      requestedPartnerRef: partnerId.slice(-6),
      accessibleCount: accessiblePartnerIds.length,
    });
  }

    // Get total count for pagination
    const total = await db.collection(COLLECTIONS.EVENTS).countDocuments(query);

    // Get paginated results sorted by event date (newest first) then creation date
    const events = await db
      .collection(COLLECTIONS.EVENTS)
      .find(query)
      .sort({ eventDate: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray();

  return apiSuccess({
    events,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

/**
 * POST /api/events
 * Create a new event within the caller's allowed partner scope
 * 
 * Required fields in request body:
 * - name: Event name
 * - partnerId: Partner UUID
 * 
 * Optional fields:
 * - description: Event description
 * - eventDate: Event date (ISO 8601)
 * - location: Event location
 * - isActive: Active status (default: true)
 */
export const POST = withErrorHandler(async (request: NextRequest) => {
  const session = await requireAuth(request);

  // Parse request body
  const body = await request.json();
  const { name, partnerId, description, eventDate, location, loadingText, isActive, logoUrl, showLogo, shortUrlSlug, notifications, visualSettings, sharePage } =
    body;

  // Validate required fields
  validateRequiredFields(body, ['name', 'partnerId']);

  const db = await connectToDatabase();

  // Verify partner exists and get partner name
  // This ensures referential integrity and caches partner name for display
  const partner = await db
    .collection(COLLECTIONS.PARTNERS)
    .findOne({ partnerId: partnerId.trim() });

  if (!partner) {
    throw apiNotFound('Partner');
  }
  if (!isGlobalAdminSession(session)) {
    const access = await getPartnerScopedAccessForPartner(db, session, partner.partnerId, 'events', 'manager');
    if (!access.allowed) {
      throw apiForbidden('Partner-level manager access is required to create events for this partner');
    }
  }

  // Inherit partner defaults for brand colors, frames, and logos.
  // Override flags stay false until the event is customized explicitly.
  const inheritedDefaults = await inheritPartnerDefaults(partner.partnerId);

  let resolvedShortSlug: string | null | undefined;
  if (shortUrlSlug !== undefined && shortUrlSlug !== null) {
    const norm = normalizeGoShortSlugInput(shortUrlSlug);
    if (!norm.ok) {
      throw apiBadRequest(norm.error);
    }
    if (norm.slug) {
      const dup = await db.collection(COLLECTIONS.EVENTS).findOne({ shortUrlSlug: norm.slug });
      if (dup) {
        throw apiBadRequest('This short URL is already used by another event.');
      }
      if (await trackedSlugExists(db, norm.slug)) {
        throw apiBadRequest('This short URL is already used by a tracked link.');
      }
      resolvedShortSlug = norm.slug;
    } else {
      resolvedShortSlug = null;
    }
  }

  // Create event document
  // eventId is a UUID for consistent identification
  // partnerName is cached for efficient queries and display
  // frames/logos inherit from partner defaults
  // customPages starts empty; pages can be added later via PATCH
  const now = generateTimestamp();
  const event = {
    eventId: generateId(),
    name: name.trim(),
    description: description?.trim() || undefined,
    partnerId: partner.partnerId,
    partnerName: partner.name,
    ...(partner.visualAssetPolicy?.inheritanceVersion === 2
      ? { visualAssetPolicy: { inheritanceVersion: 2, hidden: [] } }
      : {}),
    eventDate: eventDate?.trim() || undefined,
    location: location?.trim() || undefined,
    loadingText: loadingText?.trim() || undefined,
    isActive: isActive !== undefined ? Boolean(isActive) : true,
    logoUrl: logoUrl?.trim() || undefined,
    showLogo: Boolean(showLogo),
    // Inherited defaults from partner
    experienceTemplate: { mode: 'inherit' },
    brandColor: inheritedDefaults.brandColor,
    brandBorderColor: inheritedDefaults.brandBorderColor,
    visualSettings: normalizeEventVisualSettings(visualSettings),
    sharePage: normalizeEventSharePageSettings(sharePage),
    brandColorsOverridden: inheritedDefaults.brandColorsOverridden,
    frames: inheritedDefaults.frames,
    framesOverridden: inheritedDefaults.framesOverridden,
    logos: inheritedDefaults.logos || [],
    logosOverridden: inheritedDefaults.logosOverridden,
    // On the slot model from the start (camera#419): the event looks at its partner for its logo and stores only what an editor sets.
    // Sample selfies are optional welcome-screen previews, not slideshow photos.
    // New events start with none; an editor can explicitly choose partner or global samples.
    slots: { [SELFIE_SLOT]: { useDefault: false } },
    customPages: [],
    journeyDefaults: true, // the journey defaults (default consent page and the like) apply to events created from now on (camera#330)
    notifications: sanitizeNotificationSettings(notifications),
    // Photo vetting (camera#263): the default of the rollout; only a global admin changes it afterwards.
    photoVetting: defaultPhotoVetting(now),
    // The generated default frame is optional and must be explicitly requested from this event's Frames page.
    generatedFrameEnabled: false,
    ...(resolvedShortSlug !== undefined ? { shortUrlSlug: resolvedShortSlug } : {}),
    submissionCount: 0,
    createdBy: session.user.id,
    createdAt: now,
    updatedAt: now,
  };

  const result = await db.collection(COLLECTIONS.EVENTS).insertOne(event);
  scheduleScreenForNewEvent(result.insertedId);

  return apiCreated({
    event: {
      _id: result.insertedId,
      ...event,
    },
  });
});
