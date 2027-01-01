/**
 * Admin Frames Listing
 */

import type { Filter } from 'mongodb';
import { connectToDatabase } from '@/lib/db/mongodb';
import { getSession } from '@/lib/auth/session';
import { COLLECTIONS, type Frame } from '@/lib/db/schemas';
import { GLOBAL_FILTER } from '@/lib/library/db';
import { isGlobalAdminSession } from '@/lib/partners/authorization';
import { redirect } from 'next/navigation';
import AdminListPageShell from '@/components/admin/AdminListPageShell';
import FramesInventoryList, { type SerializedFrameRow } from '@/components/gds/FramesInventoryList';
import { mongoIdString } from '@/lib/gds/serialize-admin-rows';
import ListPager from '@/components/admin/ListPager';
import { PARTNERS_PAGE_SIZE as PAGE_SIZE, pageNumber } from '@/lib/partners/list';
import { serializeMongoError } from '@/lib/gds/serialize-mongo-error';
import AdvancedFrameLayout from '@/components/admin/AdvancedFrameLayout';

export const dynamic = 'force-dynamic';

interface FrameListItem {
  _id?: unknown;
  frameId?: string;
  imageUrl: string;
  name: string;
  description?: string;
  category?: string;
  isActive: boolean;
  shareToChildren?: boolean;
  scope?: 'global' | 'partner' | 'event';
  ownershipLevel?: 'global' | 'partner' | 'event';
  partnerId?: string | null;
  eventId?: string | null;
  usageCount?: number;
}

interface PartnerRef {
  _id?: unknown;
  partnerId: string;
  name: string;
}

interface EventRef {
  _id?: unknown;
  eventId: string;
  name: string;
  partnerName?: string;
}

function inferFrameScope(frame: FrameListItem): 'global' | 'partner' | 'event' {
  if (frame.scope) return frame.scope;
  if (frame.ownershipLevel) return frame.ownershipLevel;
  if (frame.eventId) return 'event';
  if (frame.partnerId) return 'partner';
  return 'global';
}

export default async function FramesPage({
  searchParams,
}: {
  searchParams?: Promise<{ search?: string; scope?: string; page?: string }>;
}) {
  const session = await getSession();
  if (!isGlobalAdminSession(session)) {
    redirect('/admin/partners');
  }

  let frameRows: SerializedFrameRow[] = [];
  let matchingFrameCount = 0;
  let activeFrameCount = 0;
  let assignmentCount = 0;
  let page = 1;
  let pages = 1;
  let dbError = null;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const search = typeof resolvedSearchParams?.search === 'string' ? resolvedSearchParams.search.trim() : '';
  const showAll = resolvedSearchParams?.scope === 'all';

  try {
    const db = await connectToDatabase();
    // The global library by default; `?scope=all` also lists what partners and events uploaded for themselves (camera#361).
    const searchFilter = search
      ? {
          $or: [
            { name: { $regex: search, $options: 'i' } },
            { description: { $regex: search, $options: 'i' } },
            { category: { $regex: search, $options: 'i' } },
          ],
        }
      : null;
    const query = (showAll ? (searchFilter ?? {}) : searchFilter ? { $and: [GLOBAL_FILTER, searchFilter] } : GLOBAL_FILTER) as unknown as Filter<Frame>;
    matchingFrameCount = await db.collection<Frame>(COLLECTIONS.FRAMES).countDocuments(query);
    pages = Math.max(1, Math.ceil(matchingFrameCount / PAGE_SIZE));
    page = pageNumber(typeof resolvedSearchParams?.page === 'string' ? resolvedSearchParams.page : undefined, pages);
    const [frameDocs, activeFrames, matchingFrameIdDocs, eventAssignments] = await Promise.all([
      db
        .collection<Frame>(COLLECTIONS.FRAMES)
        .find(query)
        .sort({ createdAt: -1, _id: 1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .toArray(),
      db.collection<Frame>(COLLECTIONS.FRAMES).countDocuments({ ...query, isActive: true }),
      db
        .collection<Frame>(COLLECTIONS.FRAMES)
        .find(query, { projection: { frameId: 1 } })
        .toArray(),
      // Assignments live on the event (event.frames[]), not on the frame --
      // the old stat summed a usageCount field no frame document has, so it
      // was structurally always zero (v12.2.15 finding). This counts real
      // event-frame assignments.
      db
        .collection(COLLECTIONS.EVENTS)
        .aggregate<{ _id: string; count: number }>([
          { $unwind: '$frames' },
          { $group: { _id: '$frames.frameId', count: { $sum: 1 } } },
        ])
        .toArray(),
    ]);
    const assignmentsByFrameId = new Map(eventAssignments.map((entry) => [entry._id, entry.count]));
    activeFrameCount = activeFrames;
    assignmentCount = matchingFrameIdDocs.reduce(
      (sum, frame) => sum + (assignmentsByFrameId.get(frame.frameId) ?? 0),
      0
    );
    const frames = frameDocs as unknown as FrameListItem[];

    const partnerIds = Array.from(
      new Set(
        frames
          .map((frame) => frame.partnerId)
          .filter((partnerId): partnerId is string => typeof partnerId === 'string' && partnerId.trim().length > 0)
      )
    );
    const eventIds = Array.from(
      new Set(
        frames
          .map((frame) => frame.eventId)
          .filter((eventId): eventId is string => typeof eventId === 'string' && eventId.trim().length > 0)
      )
    );

    const partnerById = new Map<string, PartnerRef>();
    const eventById = new Map<string, EventRef>();

    if (partnerIds.length > 0) {
      const partners = (await db
        .collection(COLLECTIONS.PARTNERS)
        .find({ partnerId: { $in: partnerIds } })
        .toArray()) as unknown as PartnerRef[];
      for (const partner of partners) {
        partnerById.set(partner.partnerId, partner);
      }
    }

    if (eventIds.length > 0) {
      const events = (await db
        .collection(COLLECTIONS.EVENTS)
        .find({ eventId: { $in: eventIds } })
        .toArray()) as unknown as EventRef[];
      for (const event of events) {
        eventById.set(event.eventId, event);
      }
    }

    frameRows = [];
    for (const frame of frames) {
      const id = mongoIdString(frame._id);
      if (!id) continue;
      const scope = inferFrameScope(frame);
      const partner = frame.partnerId ? partnerById.get(frame.partnerId) : undefined;
      const event = frame.eventId ? eventById.get(frame.eventId) : undefined;
      frameRows.push({
        id,
        name: frame.name,
        description: frame.description ?? null,
        category: frame.category ?? null,
        imageUrl: frame.imageUrl,
        isActive: Boolean(frame.isActive),
        shareToChildren: frame.shareToChildren !== false,
        scope,
        usageCount: (frame.frameId ? assignmentsByFrameId.get(frame.frameId) : 0) ?? 0,
        partnerId: frame.partnerId ?? null,
        partnerName: partner?.name ?? null,
        partnerAdminId: mongoIdString(partner?._id),
        eventId: frame.eventId ?? null,
        eventName: event?.name ?? null,
        eventAdminId: mongoIdString(event?._id),
      });
    }
  } catch (error) {
    console.error('Error fetching frames:', error);
    dbError = serializeMongoError(error);
  }

  return (
    <AdminListPageShell
      eyebrow="Resource Inventory"
      title="Global Frames"
      description={showAll ? 'Every frame, including the ones partners and events uploaded for themselves.' : 'The global library: frames collected for every partner to take into its own library.'}
      primaryAction={{ href: '/admin/frames/new', label: 'Add Shared Frame', iconKey: 'plus' }}
      stats={
        !dbError
          ? [
              { label: search ? 'Matching Frames' : 'Frames', value: matchingFrameCount, iconKey: 'frame' },
              { label: 'Active Frames', value: activeFrameCount, iconKey: 'world' },
              { label: 'Assignments', value: assignmentCount, iconKey: 'frame' },
            ]
          : undefined
      }
      search={{
        defaultValue: search,
        label: 'Search',
        placeholder: 'Search frame name, description, or category',
        clearHref: showAll ? '/admin/frames?scope=all' : '/admin/frames',
        hiddenFields: showAll ? { scope: 'all' } : undefined,
      }}
      toolbarTrailing={{ href: showAll ? '/admin/frames' : '/admin/frames?scope=all', label: showAll ? 'Show the global library only' : 'Show every upload (partners and events too)' }}
      dbError={dbError}
    >
      <FramesInventoryList frames={frameRows} />
      {!dbError ? <ListPager basePath="/admin/frames" query={{ ...(showAll ? { scope: 'all' } : {}), ...(search ? { search } : {}) }} page={page} pages={pages} total={matchingFrameCount} pageSize={PAGE_SIZE} /> : null}
      {!showAll ? <AdvancedFrameLayout level={{ scope: 'global' }} /> : null}
    </AdminListPageShell>
  );
}
