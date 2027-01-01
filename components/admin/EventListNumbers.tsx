'use client';

import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import { uiLanguageDirection } from '@/lib/i18n/locale-negotiation';

/** The numbers of the events list in one line under the search: as cards above it they pushed the search and the first event off a phone screen. */
export default function EventListNumbers({ items }: { items: Array<{ label: string; value: number }> }) {
  const language = useUiLanguage();
  const number = new Intl.NumberFormat(language);
  return (
    <dl lang={language} dir={uiLanguageDirection(language)} style={{ display: 'flex', flexWrap: 'wrap', fontSize: '0.875rem', gap: '0.25rem 1.25rem', margin: 0 }}>
      {items.map(({ label, value }) => (
        <div key={label} style={{ display: 'flex', gap: '0.375rem' }}>
          <dt style={{ color: 'var(--mantine-color-dimmed)' }}>{adminPageText(label, language)}</dt>
          <dd style={{ fontWeight: 700, margin: 0 }}>{number.format(value)}</dd>
        </div>
      ))}
    </dl>
  );
}
