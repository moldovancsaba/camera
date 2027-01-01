'use client';

import Link from 'next/link';
import type { MongoConnectionDiagnosis } from '@/lib/db/mongo-errors';
import DatabaseConnectionAlert from '@/components/admin/DatabaseConnectionAlert';
import WorkspaceHeader from '@/components/admin/WorkspaceHeader';
import {
  type AdminResourceAction,
  type AdminResourceRecord,
} from '@sovereignsquad/gds-admin/client';
import { ResourceListGrid } from '@/components/gds/ResourceListGrid';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminOperationText } from '@/lib/i18n/admin-operations';
import InventoryEmptyState from '@/components/gds/InventoryEmptyState';
import ListPager from '@/components/admin/ListPager';
import { Button } from '@/components/gds/PublicPrimitives';
import { getStatusChipContent } from '@/lib/gds/statusChipContent';

export interface SerializedLandingPageRow {
  id: string;
  slug: string;
  title?: string | null;
  eventMongoId: string;
  eventName: string;
  targetType: 'slideshow' | 'layout';
  targetName: string;
  isActive: boolean;
  updatedAtLabel: string;
  partnerName?: string | null;
}

export default function LandingPagesPageView({
  landingPages,
  search,
  partnerFilter,
  dbError,
  pager,
}: {
  landingPages: SerializedLandingPageRow[];
  search: string;
  partnerFilter: string;
  dbError?: MongoConnectionDiagnosis | null;
  pager: { page: number; pages: number; total: number; pageSize: number };
}) {
  const language = useUiLanguage();
  const t = (source: string) => adminOperationText(source, language);
  const records: Array<AdminResourceRecord & SerializedLandingPageRow> = landingPages.map((page) => ({
    ...page,
    id: page.id,
    title: page.title?.trim() || page.slug,
    description: `/landing/${page.slug}`,
    status: getStatusChipContent({ tone: page.isActive ? 'active' : 'inactive', visibility: page.isActive }),
    metadata: [
      { label: t('Partner'), value: page.partnerName || t('Unknown partner') },
      { label: t('Event'), value: page.eventName },
      { label: t('Shows'), value: `${t(page.targetType === 'layout' ? 'Layout' : 'Slideshow')}: ${page.targetName}` },
      { label: t('Updated'), value: page.updatedAtLabel },
    ],
  }));
  // Viewing the public landing page goes through onPreview below rather than
  // a second action; "Open Event" is a separate icon action.
  const actions: Array<AdminResourceAction<AdminResourceRecord & SerializedLandingPageRow>> = [
    {
      id: 'edit',
      label: t('Edit'),
      kind: 'secondary',
      onSelect: (page) => {
        window.location.href = `/admin/events/${page.eventMongoId}/landing-pages/${page.id}`;
      },
    },
    {
      id: 'event',
      label: t('Open Event'),
      kind: 'icon',
      onSelect: (page) => {
        window.location.href = `/admin/events/${page.eventMongoId}`;
      },
    },
  ];

  return (
    <div style={{ display: 'grid', gap: 'var(--mantine-spacing-xl)' }}>
      <WorkspaceHeader
        eyebrow={t('Resource Inventory')}
        title={t('Landing Pages')}
      />

      <section
        style={{
          border: '1px solid var(--mantine-color-default-border)',
          borderRadius: 'var(--mantine-radius-md)',
          padding: 'var(--mantine-spacing-md)',
        }}
      >
        <form>
          <div style={{ alignItems: 'end', display: 'flex', flexWrap: 'wrap', gap: 'var(--mantine-spacing-sm)' }}>
            <label style={{ display: 'grid', flex: '1 1 280px', gap: 6, fontWeight: 600 }}>
              {t('Search')}
              <input
              name="search"
              defaultValue={search}
              placeholder={t('Address, title, event, or slideshow name')}
                style={{ borderRadius: 8, minWidth: 0, padding: '10px 12px', width: '100%' }}
              />
            </label>
            <label style={{ display: 'grid', flex: '0 1 260px', gap: 6, fontWeight: 600 }}>
              {t('Partner')}
              <input
              name="partner"
              defaultValue={partnerFilter}
              placeholder={t('The full partner name')}
                style={{ borderRadius: 8, minWidth: 0, padding: '10px 12px', width: '100%' }}
              />
            </label>
            <Button type="submit" mih={44}>{t('Search')}</Button>
            {search || partnerFilter ? (
              <Link href="/admin/landing-pages">
                {t('Clear')}
              </Link>
            ) : null}
          </div>
        </form>
      </section>

      {dbError ? <DatabaseConnectionAlert diagnosis={dbError} /> : null}

      {!dbError && landingPages.length === 0 ? (
        <InventoryEmptyState
            title="No landing pages found"
            description="Create a landing page from an event workspace, then manage it here."
          />
      ) : null}

      {!dbError && landingPages.length > 0 ? (
        <ResourceListGrid
          records={records}
          actions={actions}
          onPreview={(page) => {
            window.open(`/landing/${page.slug}`, '_blank', 'noopener,noreferrer');
          }}
        />
      ) : null}
      {!dbError ? <ListPager basePath="/admin/landing-pages" query={{ ...(search ? { search } : {}), ...(partnerFilter ? { partner: partnerFilter } : {}) }} {...pager} /> : null}
    </div>
  );
}
