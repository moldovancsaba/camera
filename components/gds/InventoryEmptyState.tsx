'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';
import { AdminResourceEmptyState } from '@sovereignsquad/gds-admin/client';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminOperationText } from '@/lib/i18n/admin-operations';

/** An empty list: "nothing yet" with the first step, or, when the address holds a search or a filter, "nothing matches" with a way back (review E-14). */
export default function InventoryEmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  const language = useUiLanguage();
  const t = (source: string) => adminOperationText(source, language);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searching = Array.from(searchParams?.entries() ?? []).some(([key, value]) => key !== 'page' && key !== 'scope' && value.trim());
  if (!searching) return <AdminResourceEmptyState title={t(title)} description={t(description)} action={action} />;
  return <AdminResourceEmptyState title={t('No results found')} description={t('Try other words, or clear the search to see the whole list.')} action={<Link href={pathname ?? '/admin'}>{t('Clear')}</Link>} />;
}
