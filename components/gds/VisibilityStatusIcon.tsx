'use client';

import { GdsIcons } from '@sovereignsquad/gds-core/client';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';

/** The Active / Inactive sign of a list card or a detail page: a drawn eye with the word (the icon font broke inside the library's capitals-only badge). */
export default function VisibilityStatusIcon({ isVisible }: { isVisible: boolean }) {
  const language = useUiLanguage();
  const label = adminPageText(isVisible ? 'Active' : 'Inactive', language);
  const Icon = isVisible ? GdsIcons.Eye : GdsIcons.EyeOff;

  return (
    <span
      data-visibility={isVisible ? 'visible' : 'hidden'}
      style={{
        alignItems: 'center',
        color: isVisible ? 'var(--admin-success)' : 'var(--admin-danger)',
        display: 'inline-flex',
        fontWeight: 700,
        gap: 4,
        textTransform: 'none',
        whiteSpace: 'nowrap',
      }}
    >
      <Icon size="1rem" aria-hidden="true" />
      {label}
    </span>
  );
}
