import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CustomPage } from '@/lib/db/schemas';
import { splitCustomPages } from './split-pages';

const page = (pageType: string, order: number, isActive = true): CustomPage =>
  ({ pageId: `${pageType}-${order}`, pageType, order, isActive, config: { title: pageType, description: '', buttonText: 'Next' }, createdAt: 'x', updatedAt: 'x' }) as unknown as CustomPage;
const ids = (pages: CustomPage[]) => pages.map((p) => p.pageId);

test('without a submit marker, the pages that ask for something come before the "sent" card and the last pages after it', () => {
  const s = splitCustomPages([page('cta', 2), page('welcome', -1), page('take-photo', 0), page('who-are-you', 1)]);
  assert.deepEqual(ids(s.onboardingPages), ['welcome--1']);
  assert.deepEqual(ids(s.presubmitPages), ['who-are-you-1']);
  assert.deepEqual(ids(s.thankYouPages), ['cta-2']);
  assert.equal(s.nextPhotoAfterPages, true);
  assert.equal(s.takePhotoPage?.pageId, 'take-photo-0');
  assert.equal(s.submitSeparate, false);
});

test('a submit page after the take-photo page splits the pages after the photo: before the save, and after it', () => {
  const s = splitCustomPages([page('welcome', -1), page('take-photo', 0), page('who-are-you', 1), page('cta', 2), page('submit', 3), page('restart', 4)]);
  assert.deepEqual(ids(s.onboardingPages), ['welcome--1']);
  assert.deepEqual(ids(s.presubmitPages), ['who-are-you-1', 'cta-2']);
  assert.deepEqual(ids(s.thankYouPages), ['restart-4']);
  assert.equal(s.submitSeparate, true);
});

test('a submit page right after the photo has nothing between: saving is a step of its own with no page before it', () => {
  const s = splitCustomPages([page('take-photo', 0), page('submit', 1), page('cta', 2)]);
  assert.deepEqual(ids(s.presubmitPages), []);
  assert.deepEqual(ids(s.thankYouPages), ['cta-2']);
  assert.equal(s.submitSeparate, true);
});

test('a submit page that is switched off, before the photo, or in an event with no take-photo page does not count, and is never a page the user sees', () => {
  const off = splitCustomPages([page('take-photo', 0), page('cta', 1), page('submit', 2, false), page('restart', 3)]);
  assert.equal(off.submitSeparate, false);
  assert.deepEqual(ids(off.presubmitPages), []);
  assert.deepEqual(ids(off.thankYouPages), ['cta-1', 'restart-3'], 'a last page with no way on comes after the "sent" card (finding U-04)');
  const before = splitCustomPages([page('submit', -1), page('welcome', -2), page('take-photo', 0)]);
  assert.equal(before.submitSeparate, false);
  assert.deepEqual(ids(before.onboardingPages), ['welcome--2']);
  const none = splitCustomPages([page('welcome', 0), page('submit', 1), page('accept', 2)]);
  assert.deepEqual(ids(none.onboardingPages), ['welcome-0', 'accept-2']);
  assert.equal(none.submitSeparate, false);
});

test('the frame and message choice after the camera belongs to this photo: it is in no list of pages, and the other pages keep their order', () => {
  // The order of MTK x Vasas: choice, who are you, submit, last page.
  const s = splitCustomPages([page('welcome', -1), page('take-photo', 1), page('frame-message-selection', 2), page('who-are-you', 3), page('submit', 4), page('cta', 5)]);
  assert.equal(s.choiceAfterPhoto, true);
  assert.deepEqual(ids(s.presubmitPages), ['who-are-you-3']);
  assert.deepEqual(ids(s.thankYouPages), ['cta-5']);
  assert.equal(s.nextPhotoAfterPages, false, 'the event starts again from its first page, as before');
  const before = splitCustomPages([page('frame-message-selection', 0), page('take-photo', 1)]);
  assert.equal(before.choiceAfterPhoto, false);
  assert.deepEqual(ids(before.onboardingPages), ['frame-message-selection-0']);
});
