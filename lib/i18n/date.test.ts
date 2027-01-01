import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDateTime } from './date';

test('a Hungarian event shows Budapest time, summer and winter, whatever the server time zone is', () => {
  const summer = formatDateTime('2026-10-16T17:00:00.000Z', 'hu');
  assert.match(summer, /2026/);
  assert.match(summer, /19:00/, 'UTC+2 in October');
  const winter = formatDateTime('2026-12-01T17:00:00.000Z', 'hu');
  assert.match(winter, /18:00/, 'UTC+1 in December');
});

test('every other language shows the same Budapest time, and invalid dates give nothing', () => {
  assert.match(formatDateTime('2026-10-16T17:00:00.000Z', 'en'), /07:00\sPM/, 'UTC+2 in October');
  assert.match(formatDateTime('2026-12-01T17:00:00.000Z', 'de'), /18:00/, 'UTC+1 in December');
  assert.equal(formatDateTime('not a date', 'hu'), '');
  assert.equal(formatDateTime('', 'en'), '');
  assert.ok(formatDateTime('2026-10-16T17:00:00.000Z', 'ar'));
});
