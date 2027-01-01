'use client';

import Link from 'next/link';
import {
  type AdminResourceAction,
  type AdminResourceRecord,
} from '@sovereignsquad/gds-admin/client';
import { ResourceListGrid } from '@/components/gds/ResourceListGrid';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminOperationText } from '@/lib/i18n/admin-operations';
import { getStatusChipContent } from '@/lib/gds/statusChipContent';
import InventoryEmptyState from '@/components/gds/InventoryEmptyState';

export interface SerializedSlideshowRow {
  id: string;
  slideshowId: string;
  eventId: string;
  eventMongoId: string;
  eventName: string;
  partnerName?: string | null;
  name: string;
  isActive: boolean;
  transitionDurationMs: number;
  fadeDurationMs: number;
  bufferSize: number;
  refreshStrategy: 'continuous' | 'batch';
  playMode: 'once' | 'loop';
  orderMode: 'fixed' | 'random';
  updatedAtLabel: string;
}

export default function SlideshowsInventoryList({
  slideshows,
}: {
  slideshows: SerializedSlideshowRow[];
}) {
  const language = useUiLanguage();
  const t = (source: string) => adminOperationText(source, language);
  const seconds = (ms: number) => `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(ms / 1000)} s`;
  const records: Array<AdminResourceRecord & SerializedSlideshowRow> = slideshows.map((slideshow) => ({
    ...slideshow,
    id: slideshow.id,
    title: slideshow.name,
    status: getStatusChipContent({ tone: slideshow.isActive ? 'active' : 'inactive', visibility: slideshow.isActive }),
    metadata: [
      { label: t('Event'), value: slideshow.eventName },
      { label: t('Partner'), value: slideshow.partnerName || t('Unknown partner') },
      {
        label: t('Playback'),
        value: `${t(slideshow.playMode === 'once' ? 'plays once' : 'plays again and again')} · ${t(slideshow.orderMode === 'random' ? 'random order' : 'fixed order')}`,
      },
      {
        label: t('Timing'),
        value: `${t('each picture')} ${seconds(slideshow.transitionDurationMs)} · ${t('fade')} ${seconds(slideshow.fadeDurationMs)}`,
      },
      { label: t('Updated'), value: slideshow.updatedAtLabel },
    ],
  }));

  const actions: Array<AdminResourceAction<AdminResourceRecord & SerializedSlideshowRow>> = [
    {
      id: 'edit',
      label: t('Edit'),
      kind: 'secondary',
      disabled: (slideshow) => !slideshow.eventMongoId,
      onSelect: (slideshow) => {
        window.location.href = `/admin/events/${slideshow.eventMongoId}/slideshows/${slideshow.id}`;
      },
    },
    {
      id: 'event',
      label: t('Open Event'),
      kind: 'icon',
      disabled: (slideshow) => !slideshow.eventMongoId,
      onSelect: (slideshow) => {
        window.location.href = `/admin/events/${slideshow.eventMongoId}`;
      },
    },
  ];

  if (slideshows.length === 0) {
    return (
      <InventoryEmptyState
        title="No slideshows yet"
        description="Create a slideshow from an event workspace, then manage it here."
        action={
          <Link href="/admin/events">
            {t('Open Events')}
          </Link>
        }
      />
    );
  }

  return (
    <ResourceListGrid
      records={records}
      actions={actions}
      onPreview={(slideshow) => {
        window.open(`/slideshow/${slideshow.slideshowId}`, '_blank', 'noopener,noreferrer');
      }}
    />
  );
}
