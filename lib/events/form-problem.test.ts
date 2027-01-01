import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeGoShortSlugInput } from '@/lib/go-short-url';
import { fieldOfEventProblem } from '@/lib/events/form-problem';

test('the answers of the event API lead to the field they are about', () => {
  const badSlug = normalizeGoShortSlugInput('Bad Slug!');
  assert.equal(badSlug.ok, false);
  assert.equal(fieldOfEventProblem(badSlug.ok ? '' : badSlug.error), 'shortUrlSlug');
  assert.equal(fieldOfEventProblem('Empty required fields: partnerId'), 'partnerId');
  assert.equal(fieldOfEventProblem('Empty required fields: name'), 'name');
  assert.equal(fieldOfEventProblem('Failed to upload logo: Upload failed'), null);
});
