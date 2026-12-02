import assert from 'node:assert/strict';
import { test } from 'node:test';
import { escapeRegex } from './regex';

test('regex metacharacters are escaped so they match literally', () => {
  assert.equal(escapeRegex('AC Milan (U19)'), 'AC Milan \\(U19\\)');
  assert.equal(escapeRegex('(a+)+$'), '\\(a\\+\\)\\+\\$');
  assert.equal(escapeRegex('.*?^{}[]|\\'), '\\.\\*\\?\\^\\{\\}\\[\\]\\|\\\\');
  assert.ok(new RegExp(escapeRegex('AC Milan (U19)'), 'i').test('ac milan (u19) home'));
});

test('plain text is unchanged', () => {
  assert.equal(escapeRegex('Vasas 2026'), 'Vasas 2026');
});
