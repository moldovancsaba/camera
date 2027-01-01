/**
 * Admin Partners Listing
 */

import { listArchived, type ArchivedRow } from '@/lib/db/archive';
import { connectToDatabase } from '@/lib/db/mongodb';
import { getSession } from '@/lib/auth/session';
import { authEntryPathForCurrentHost } from '@/lib/auth/auth-entry';
import { COLLECTIONS } from '@/lib/db/schemas';
import { isGlobalAdminSession, listAccessiblePartnerIds } from '@/lib/partners/authorization';
import { redirect } from 'next/navigation';
import DeletedItemsPanel from '@/components/admin/DeletedItemsPanel';
import AdminListPageShell from '@/components/admin/AdminListPageShell';
import PartnersInventoryList, { type SerializedPartnerRow } from '@/components/gds/PartnersInventoryList';
import ListPager from '@/components/admin/ListPager';
import { PARTNERS_PAGE_SIZE, PARTNER_COLLATION, PARTNER_ORDER, pageNumber, partnerCounts } from '@/lib/partners/list';
import { formatAdminDate, mongoIdString } from '@/lib/gds/serialize-admin-rows';
import { initialUiLanguages } from '@/lib/i18n/server-language';
import { serializeMongoError } from '@/lib/gds/serialize-mongo-error';

export const dynamic = 'force-dynamic';

interface PartnerListItem {
  _id?: unknown;
  partnerId?: string;
  name?: string;
  description?: string;
  isActive?: boolean;
  createdAt?: unknown;
}

// WHAT: Distinct frames assigned to these partners' events. WHY: the old
// stat counted frames by a partnerId field no frame document has (confirmed
// against production in v12.2.15), so it was structurally always zero.
// Assignment lives on the event (event.frames[]), so the truthful partner
// frame count follows the events.
async function countDistinctAssignedFrames(
  db: Awaited<ReturnType<typeof connectToDatabase>>,
  partnerIds: string[]
): Promise<number> {
  const result = (await db
    .collection(COLLECTIONS.EVENTS)
    .aggregate([
      { $match: { partnerId: { $in: partnerIds } } },
      { $unwind: '$frames' },
      { $group: { _id: '$frames.frameId' } },
      { $count: 'count' },
    ])
    .toArray()) as Array<{ count: number }>;
  return result[0]?.count ?? 0;
}

export default async function PartnersPage({
  searchParams,
}: {
  searchParams?: Promise<{ search?: string; page?: string }>;
}) {
  const session = await getSession();
  if (!session) {
    redirect(await authEntryPathForCurrentHost());
  }

  let partnerRows: SerializedPartnerRow[] = [];
  let matchingPartnerCount = 0;
  let partnerUsersCount = 0;
  let partnerFramesCount = 0;
  let page = 1;
  let pages = 1;
  let dbError = null;
  let deletedRows: ArchivedRow[] = [];
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const search = typeof resolvedSearchParams?.search === 'string' ? resolvedSearchParams.search.trim() : '';

  try {
    const db = await connectToDatabase();
    const accessiblePartnerIds = await listAccessiblePartnerIds(db, session, undefined);
    const query = search
      ? {
          $or: [
            { name: { $regex: search, $options: 'i' } },
            { description: { $regex: search, $options: 'i' } },
            { partnerId: { $regex: search, $options: 'i' } },
          ],
        }
      : {};
    if (!isGlobalAdminSession(session)) {
      Object.assign(query, { partnerId: { $in: accessiblePartnerIds } });
    }

    const matchingPartners = (await db
      .collection(COLLECTIONS.PARTNERS)
      .find(query, { projection: { partnerId: 1 } })
      .toArray()) as unknown as Array<{ partnerId?: string }>;
    const matchingPartnerIds = matchingPartners
      .map((partner) => partner.partnerId)
      .filter((partnerId): partnerId is string => typeof partnerId === 'string' && partnerId.trim().length > 0);

    pages = Math.max(1, Math.ceil(matchingPartners.length / PARTNERS_PAGE_SIZE));
    page = pageNumber(typeof resolvedSearchParams?.page === 'string' ? resolvedSearchParams.page : undefined, pages);

    const [partners, userTotal, frameTotal] = await Promise.all([
      db
        .collection(COLLECTIONS.PARTNERS)
        .find(query)
        .collation(PARTNER_COLLATION)
        .sort(PARTNER_ORDER)
        .skip((page - 1) * PARTNERS_PAGE_SIZE)
        .limit(PARTNERS_PAGE_SIZE)
        .toArray() as Promise<unknown[]>,
      matchingPartnerIds.length > 0
        ? db.collection(COLLECTIONS.PARTNER_USER_ACCESS).countDocuments({
            partnerId: { $in: matchingPartnerIds },
            isActive: true,
          })
        : Promise.resolve(0),
      matchingPartnerIds.length > 0
        ? countDistinctAssignedFrames(db, matchingPartnerIds)
        : Promise.resolve(0),
    ]);
    matchingPartnerCount = matchingPartnerIds.length;
    partnerUsersCount = userTotal;
    partnerFramesCount = frameTotal;

    partnerRows = [];
    const { interfaceLanguage } = await initialUiLanguages();
    // The counts of the whole page in three grouped queries (before: three for every row).
    const counts = await partnerCounts(db, (partners as PartnerListItem[]).map((partner) => partner.partnerId || '').filter(Boolean));
    for (const partner of partners as PartnerListItem[]) {
      const id = mongoIdString(partner._id);
      const partnerId = partner.partnerId || '';
      if (!id || !partnerId) continue;
      const own = counts.get(partnerId);

      partnerRows.push({
        id,
        partnerId,
        name: partner.name || 'Untitled partner',
        description: partner.description ?? null,
        eventCount: own?.events ?? 0,
        frameCount: own?.frames ?? 0,
        userAccessCount: own?.users ?? 0,
        createdAtLabel: formatAdminDate(partner.createdAt, interfaceLanguage),
        isActive: Boolean(partner.isActive),
      });
    }
    if (isGlobalAdminSession(session)) deletedRows = await listArchived(db, COLLECTIONS.PARTNERS);
  } catch (error) {
    console.error('Error fetching partners:', error);
    dbError = serializeMongoError(error);
  }

  return (
    <AdminListPageShell
      eyebrow="Camera Core"
      title="Partners"
      primaryAction={{ href: '/admin/partners/new', label: 'Add Partner', iconKey: 'plus' }}
      stats={
        !dbError
          ? [
              { label: search ? 'Matching Partners' : 'Partners', value: matchingPartnerCount, iconKey: 'buildingStore' },
              {
                label: 'Partner Users',
                value: partnerUsersCount,
                iconKey: 'users',
              },
              {
                label: 'Partner Frames',
                value: partnerFramesCount,
                iconKey: 'frame',
              },
            ]
          : undefined
      }
      search={{
        defaultValue: search,
        label: 'Search partners',
        placeholder: 'Name, description, or partner ID',
        clearHref: '/admin/partners',
      }}
      dbError={dbError}
    >
      <PartnersInventoryList partners={partnerRows} />
      {!dbError ? <ListPager basePath="/admin/partners" query={search ? { search } : {}} page={page} pages={pages} total={matchingPartnerCount} pageSize={PARTNERS_PAGE_SIZE} /> : null}
      <DeletedItemsPanel kind="partners" items={deletedRows} />
    </AdminListPageShell>
  );
}
