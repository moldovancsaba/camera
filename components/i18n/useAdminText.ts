'use client';

import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminMessageText } from '@/lib/i18n/admin-errors';
import type { MessageValues } from '@/lib/i18n';

/** The language of the admin and `t`, which gives a text in it (the English text is the key; `{name}` markers are filled). Server texts we know are translated too. */
export function useAdminText() {
  const language = useUiLanguage();
  const t = (source: string, values?: MessageValues): string => {
    const text = adminMessageText(source, language);
    return values ? text.replace(/\{(\w+)\}/g, (marker, name: string) => (name in values ? String(values[name]) : marker)) : text;
  };
  return { language, t };
}
