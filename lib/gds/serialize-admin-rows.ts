/**
 * Serialize MongoDB list documents into plain JSON-safe rows for client GDS components.
 */

import type { UiLanguage } from '@/lib/i18n';

function formatAdmin(value: unknown, language: UiLanguage, time: boolean): string {
  if (value == null || value === '') return '—';
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(language === 'en' ? 'en-GB' : language, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
    timeZone: 'Europe/Budapest',
  });
}

/** The one date format of the admin: the month in letters ("31 Jul 2026"), so 08/11 is never read as the wrong month. Budapest time on the server and in the browser. */
export function formatAdminDate(value: unknown, language: UiLanguage = 'en'): string {
  return formatAdmin(value, language, false);
}

/** The same with hours and minutes. */
export function formatAdminDateTime(value: unknown, language: UiLanguage = 'en'): string {
  return formatAdmin(value, language, true);
}

export function mongoIdString(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toString' in value) {
    return (value as { toString(): string }).toString();
  }
  return String(value);
}
