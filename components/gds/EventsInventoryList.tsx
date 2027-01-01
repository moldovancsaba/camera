'use client';

import Link from 'next/link';
import {
  type AdminResourceAction,
  type AdminResourceRecord,
} from '@sovereignsquad/gds-admin/client';
import { ResourceListGrid } from '@/components/gds/ResourceListGrid';
import EventStatusToggle from '@/components/gds/EventStatusToggle';
import VisibilityStatusIcon from '@/components/gds/VisibilityStatusIcon';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import InventoryEmptyState from '@/components/gds/InventoryEmptyState';

export interface SerializedEventRow {
  id: string;
  name: string;
  description?: string | null;
  partnerName: string;
  location?: string | null;
  eventDateLabel: string;
  frameCount: number;
  isActive: boolean;
}

export default function EventsInventoryList({
  events,
  canCreate,
  canManageEvents,
}: {
  events: SerializedEventRow[];
  canCreate: boolean;
  canManageEvents: boolean;
}) {
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  const records: Array<AdminResourceRecord & SerializedEventRow> = events.map((event) => ({
    ...event,
    id: event.id,
    title: event.name,
    description: event.description || event.location || event.partnerName,
    metadata: [
      { label: t('Partner'), value: event.partnerName },
      event.location ? { label: t('Location'), value: event.location } : null,
      { label: t('Date'), value: event.eventDateLabel },
      { label: t('Frames'), value: String(event.frameCount) },
    ].filter((item): item is { label: string; value: string } => Boolean(item)),
  }));

  // Viewing goes through onPreview below rather than a second action, keeping
  // a single "Edit" button per card. "Vetting" is a separate icon action so
  // it stays visually distinct from "Edit".
  const actions: Array<AdminResourceAction<AdminResourceRecord & SerializedEventRow>> = [
    {
      id: 'edit',
      label: t('Edit'),
      kind: 'secondary',
      onSelect: (event) => {
        window.location.href = `/admin/events/${event.id}/edit`;
      },
    },
  ];

  if (events.length === 0) {
    return (
      <InventoryEmptyState
        title={t('No events yet')}
        description={t('Get started by creating the first event app instance for a partner.')}
        action={
          canCreate ? (
            <Link href="/admin/events/new">
              {t('Add Your First Event Instance')}
            </Link>
          ) : undefined
        }
      />
    );
  }

  return (
    <ResourceListGrid
      records={records}
      actions={actions}
      renderStatus={(event) => canManageEvents ? (
        <EventStatusToggle
          eventId={event.id}
          eventName={event.name}
          initialIsActive={event.isActive}
        />
      ) : (
        <VisibilityStatusIcon isVisible={event.isActive} />
      )}
      onPreview={(event) => {
        window.location.href = `/admin/events/${event.id}`;
      }}
    />
  );
};
