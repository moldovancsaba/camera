import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatAdminDate, formatAdminDateTime } from './serialize-admin-rows';
import { adminPageText } from '@/lib/i18n/admin-pages';

test('admin dates write the month in letters, in the chosen language, on the Budapest clock', () => {
  assert.equal(formatAdminDate('2026-08-11T12:00:00Z'), '11 Aug 2026');
  assert.match(formatAdminDate('2026-08-11T12:00:00Z', 'hu'), /2026.*aug/i);
  assert.match(formatAdminDateTime('2026-07-31T22:30:00Z'), /1 Aug 2026.*00:30/);
});

test('a partner page text is Hungarian in Hungarian and English where there is no translation', () => {
  assert.equal(adminPageText('Edit Partner', 'hu'), 'Partner szerkesztése');
  assert.equal(adminPageText('Edit Partner', 'de'), 'Edit Partner');
});
