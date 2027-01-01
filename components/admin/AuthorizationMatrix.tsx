'use client';

import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';

interface AuthorizationMatrixProps {
  title?: string;
  description?: string;
  compact?: boolean;
}

const ROWS = [
  { label: 'Admin of Camera', access: 'Every page', scope: 'Every partner and event', inventory: 'Can see and change', actions: 'Everything' },
  { label: 'Partner admin', access: 'Pages of the given partner', scope: 'One partner', inventory: 'No', actions: 'Everything for that partner' },
  { label: 'Partner manager', access: 'Pages of the given partner', scope: 'One partner', inventory: 'No', actions: 'Can add and change, for that partner' },
  { label: 'Partner viewer', access: 'Pages of the given partner', scope: 'One partner', inventory: 'No', actions: 'Can look only' },
];

export default function AuthorizationMatrix({
  title,
  description = '',
  compact = false,
}: AuthorizationMatrixProps) {
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  return (
    <section
      style={{
        border: '1px solid var(--mantine-color-default-border)',
        borderRadius: 'var(--mantine-radius-md)',
        overflow: 'hidden',
      }}
    >
      <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--mantine-color-default-border)' }}>
        <h3 style={{ margin: 0 }}>{title ?? t('Who may do what')}</h3>
        {description ? <p style={{ color: 'var(--mantine-color-dimmed)', margin: 'var(--mantine-spacing-xs) 0 0' }}>{description}</p> : null}
      </div>
      <div>
        {ROWS.map((row, index) => (
          <div
            key={row.label}
            style={{
              alignItems: 'flex-start',
              borderTop: index > 0 ? '1px solid var(--mantine-color-default-border)' : undefined,
              display: 'flex',
              flexWrap: 'wrap',
              gap: 'var(--mantine-spacing-md)',
              justifyContent: 'space-between',
              padding: 'var(--mantine-spacing-md)',
            }}
          >
            <div style={{ display: 'grid', gap: 4, maxWidth: 260 }}>
              <strong style={{ color: 'var(--mantine-color-dimmed)', fontSize: 'var(--mantine-font-size-xs)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                {t('Role')}
              </strong>
              <span style={{ fontWeight: 600 }}>
                {t(row.label)}
              </span>
            </div>
            <div style={{ display: 'grid', gap: 4, maxWidth: 260 }}>
              <strong style={{ color: 'var(--mantine-color-dimmed)', fontSize: 'var(--mantine-font-size-xs)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                {t('Can open')}
              </strong>
              <span style={{ color: 'var(--mantine-color-dimmed)' }}>
                {t(row.access)}
              </span>
            </div>
            {!compact ? (
              <div style={{ display: 'grid', gap: 4, maxWidth: 220 }}>
                <strong style={{ color: 'var(--mantine-color-dimmed)', fontSize: 'var(--mantine-font-size-xs)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                  {t('Works on')}
                </strong>
                <span style={{ color: 'var(--mantine-color-dimmed)' }}>
                  {t(row.scope)}
                </span>
              </div>
            ) : null}
            <div style={{ display: 'grid', gap: 4, maxWidth: 220 }}>
              <strong style={{ color: 'var(--mantine-color-dimmed)', fontSize: 'var(--mantine-font-size-xs)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                {t('Shared library')}
              </strong>
              <span style={{ color: 'var(--mantine-color-dimmed)' }}>
                {t(row.inventory)}
              </span>
            </div>
            <div style={{ display: 'grid', gap: 4, maxWidth: 220 }}>
              <strong style={{ color: 'var(--mantine-color-dimmed)', fontSize: 'var(--mantine-font-size-xs)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                {t('Can do')}
              </strong>
              <span style={{ color: 'var(--mantine-color-dimmed)' }}>
                {t(row.actions)}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
