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

export interface SerializedPartnerRow {
  id: string;
  partnerId: string;
  name: string;
  description?: string | null;
  eventCount: number;
  frameCount: number;
  userAccessCount: number;
  createdAtLabel: string;
  isActive: boolean;
}

export default function PartnersInventoryList({ partners }: { partners: SerializedPartnerRow[] }) {
  const language = useUiLanguage();
  const t = (source: string) => adminOperationText(source, language);
  const records: Array<AdminResourceRecord & SerializedPartnerRow> = partners.map((partner) => ({
    ...partner,
    id: partner.id,
    title: partner.name,
    description: partner.description || undefined,
    status: getStatusChipContent({ tone: partner.isActive ? 'active' : 'inactive', visibility: partner.isActive }),
    metadata: [
      { label: t('Events'), value: String(partner.eventCount) },
      { label: t('Frames'), value: String(partner.frameCount) },
      { label: t('Users'), value: String(partner.userAccessCount) },
      { label: t('Created'), value: partner.createdAtLabel },
    ],
  }));
  // Viewing goes through onPreview below rather than a second action, keeping
  // a single "Edit" button per card.
  const actions: Array<AdminResourceAction<AdminResourceRecord & SerializedPartnerRow>> = [
    {
      id: 'edit',
      label: t('Edit'),
      kind: 'secondary',
      onSelect: (partner) => {
        window.location.href = `/admin/partners/${partner.id}/edit`;
      },
    },
  ];

  if (partners.length === 0) {
    return (
      <InventoryEmptyState
          title="No partners yet"
          description="Get started by adding your first partner."
          action={
            <Link href="/admin/partners/new">
              {t('Add Your First Partner')}
            </Link>
          }
        />
    );
  }

  return (
    <ResourceListGrid
      records={records}
      actions={actions}
      onPreview={(partner) => {
        window.location.href = `/admin/partners/${partner.id}`;
      }}
    />
  );
}
