import { redirect } from 'next/navigation';
import { connectToDatabase } from '@/lib/db/mongodb';
import { getSession } from '@/lib/auth/session';
import { COLLECTIONS } from '@/lib/db/schemas';
import { isGlobalAdminSession } from '@/lib/partners/authorization';
import LandingPagesPageView, { type SerializedLandingPageRow } from '@/components/gds/LandingPagesPageView';
import { formatAdminDate, mongoIdString } from '@/lib/gds/serialize-admin-rows';
import { PARTNERS_PAGE_SIZE as PAGE_SIZE, pageNumber } from '@/lib/partners/list';
import { initialUiLanguages } from '@/lib/i18n/server-language';
import { serializeMongoError } from '@/lib/gds/serialize-mongo-error';

export const dynamic = 'force-dynamic';

interface LandingPageInventoryItem {
  _id?: unknown;
  slug: string;
  title?: string | null;
  eventMongoId: string;
  eventId: string;
  eventName: string;
  targetType: 'slideshow' | 'layout';
  targetName: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface EventLookup {
  eventId: string;
  partnerName?: string;
}

export default async function LandingPagesInventoryPage({
  searchParams,
}: {
  searchParams?: Promise<{ search?: string; partner?: string; page?: string }>;
}) {
  const session = await getSession();
  if (!isGlobalAdminSession(session)) {
    redirect('/admin/partners');
  }

  let landingPageRows: SerializedLandingPageRow[] = [];
  let total = 0;
  let page = 1;
  let pages = 1;
  let dbError = null;

  const resolvedSearchParams = searchParams ? await searchParams : {};
  const search = typeof resolvedSearchParams?.search === 'string' ? resolvedSearchParams.search.trim() : '';
  const partnerFilter = typeof resolvedSearchParams?.partner === 'string' ? resolvedSearchParams.partner.trim() : '';

  try {
    const db = await connectToDatabase();
    const query: Record<string, unknown> = {};

    if (search) {
      query.$or = [
        { slug: { $regex: search, $options: 'i' } },
        { title: { $regex: search, $options: 'i' } },
        { eventName: { $regex: search, $options: 'i' } },
        { targetName: { $regex: search, $options: 'i' } },
      ];
    }

    if (partnerFilter) {
      query.eventId = {
        $in: await db.collection(COLLECTIONS.EVENTS).distinct('eventId', { partnerName: partnerFilter }, { collation: { locale: 'en', strength: 2 } }),
      };
    }

    total = await db.collection(COLLECTIONS.LANDING_PAGES).countDocuments(query);
    pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    page = pageNumber(typeof resolvedSearchParams?.page === 'string' ? resolvedSearchParams.page : undefined, pages);
    const { interfaceLanguage } = await initialUiLanguages();

    const landingPages = (await db
      .collection(COLLECTIONS.LANDING_PAGES)
      .find(query)
      .sort({ updatedAt: -1, createdAt: -1, _id: 1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .toArray()) as unknown as LandingPageInventoryItem[];

    const eventIds = [...new Set(landingPages.map((item) => item.eventId).filter(Boolean))];
    const eventLookup = new Map<string, EventLookup>();
    if (eventIds.length > 0) {
      const events = (await db.collection(COLLECTIONS.EVENTS).find({ eventId: { $in: eventIds } }).toArray()) as unknown as EventLookup[];
      for (const event of events) {
        eventLookup.set(event.eventId, event);
      }
    }

    landingPageRows = [];
    for (const item of landingPages) {
      const id = mongoIdString(item._id);
      if (!id) continue;
      const ownerEvent = eventLookup.get(item.eventId);
      landingPageRows.push({
        id,
        slug: item.slug,
        title: item.title ?? null,
        eventMongoId: item.eventMongoId,
        eventName: item.eventName,
        targetType: item.targetType,
        targetName: item.targetName,
        isActive: Boolean(item.isActive),
        updatedAtLabel: formatAdminDate(item.updatedAt || item.createdAt, interfaceLanguage),
        partnerName: ownerEvent?.partnerName ?? null,
      });
    }
  } catch (error) {
    dbError = serializeMongoError(error);
  }

  return (
    <LandingPagesPageView
      landingPages={landingPageRows}
      search={search}
      partnerFilter={partnerFilter}
      dbError={dbError}
      pager={{ page, pages, total, pageSize: PAGE_SIZE }}
    />
  );
}
