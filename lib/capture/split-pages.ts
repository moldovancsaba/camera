/**
 * The pages of the user journey split by where they are in the flow (issue 535): before the photo (onboarding), after the confirmed upload (presubmit), and after an explicit Submit marker
 * (thank you). Continue on the photo step uploads immediately, so the pages after Take Photo run after the upload, with one exception (finding U-03): the frame and message choice asks about the photo just
 * taken, so it is shown right after the camera, before the upload, and is in none of the lists. Without a Submit marker the pages that still ask for something (who are you, consent) come before the "your
 * photo has been sent" card and the event's last pages come after it (finding U-04), so a last page with no way on can never hide that the photo was sent. A Submit page that is not active, or before the
 * take-photo page, does not count. Pure; unit-tested (split-pages.test.ts).
 */

import type { CustomPage } from '@/lib/db/schemas';

export interface SplitPages {
  onboardingPages: CustomPage[];
  presubmitPages: CustomPage[];
  thankYouPages: CustomPage[];
  takePhotoPage: CustomPage | undefined;
  /** True when saving happens after a page between the camera and the usual save point. */
  submitSeparate: boolean;
  /** The frame and message choice is placed after Take Photo: it is asked between the camera and the upload. */
  choiceAfterPhoto: boolean;
  /** After the last page the same user goes on with the next photo; false starts the journey again from its first page (an event with a Submit marker and no choice behind it). */
  nextPhotoAfterPages: boolean;
}

/** A page that still asks the user for something the photo needs. */
const asksForPhoto = (page: CustomPage) => page.pageType === 'who-are-you' || page.pageType === 'accept';
const isChoice = (page: CustomPage) => page.pageType === 'frame-message-selection';

export function splitCustomPages(pages: readonly CustomPage[]): SplitPages {
  const sorted = [...pages].sort((a, b) => a.order - b.order);
  const takePhotoIndex = sorted.findIndex((page) => page.pageType === 'take-photo');
  if (takePhotoIndex === -1) {
    // Without a take-photo page everything is before the photo, as it always was; a submit page means nothing there.
    return { onboardingPages: sorted.filter((page) => page.pageType !== 'submit'), presubmitPages: [], thankYouPages: [], takePhotoPage: undefined, submitSeparate: false, choiceAfterPhoto: false, nextPhotoAfterPages: false };
  }
  const takePhotoPage = sorted[takePhotoIndex];
  const onboardingPages = sorted.slice(0, takePhotoIndex).filter((page) => page.pageType !== 'take-photo' && page.pageType !== 'submit');
  const after = sorted.slice(takePhotoIndex + 1).filter((page) => page.pageType !== 'take-photo');
  const submitIndex = after.findIndex((page) => page.pageType === 'submit' && page.isActive);
  const choiceAfterPhoto = after.some(isChoice);
  const shown = (list: CustomPage[]) => list.filter((page) => page.pageType !== 'submit' && !isChoice(page));
  if (submitIndex === -1) {
    const pages = shown(after);
    const last = pages.map(asksForPhoto).lastIndexOf(true) + 1;
    return { onboardingPages, presubmitPages: pages.slice(0, last), thankYouPages: pages.slice(last), takePhotoPage, submitSeparate: false, choiceAfterPhoto, nextPhotoAfterPages: true };
  }
  return {
    onboardingPages,
    presubmitPages: shown(after.slice(0, submitIndex)),
    thankYouPages: shown(after.slice(submitIndex + 1)),
    takePhotoPage,
    submitSeparate: true,
    choiceAfterPhoto,
    nextPhotoAfterPages: after.slice(submitIndex + 1).some(isChoice),
  };
}
