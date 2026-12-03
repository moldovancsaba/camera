'use client';

/**
 * The share page of a vetted photo that is not public yet (camera#269, docs/PHOTO_VETTING_PLAN.md): waiting for approval, or not
 * approved, reopened for review, or not approved. It never shows the photo and sends no preview image; waiting and reopened pages refresh themselves.
 * A client component: it reads the event's texts with the `useUiTexts` hook, and the server share page renders it. Without the directive the server called the
 * hook and every waiting or not-approved share link answered 500 (found 2026-12-03 in a local browser run for camera issue 811).
 */

import PublicShell from '@/components/public/PublicPageShell';
import { Alert, Button, Stack, Text, Title } from '@/components/gds/PublicPrimitives';
import AutoRefresh from '@/components/share/AutoRefresh';
import { sharePageText, type SharePageTexts } from '@/lib/events/share-page-settings';
import { useUiTexts } from '@/components/i18n/UiLanguageProvider';
import type { UiLanguage } from '@/lib/i18n';

interface PhotoStatusNoticeProps {
  state: 'waiting' | 'under_review' | 'not_approved';
  eventName: string;
  /** Where "Take another photo" goes (the capture page of the event). */
  /** The event's capture page; null when the photo's event is unknown (no button then: there is no event-less capture page, P0-29). */
  captureHref: string | null;
  /** The event's share page settings: its own texts for the notice, the defaults where it has none. */
  settings?: { texts?: SharePageTexts } | null;
  /** The language of the event (camera#352): the language of the defaults. English when absent. */
  language?: UiLanguage;
}

// The title is a flex row as wide as the alert, so it is centred with the text under it by centring the row.
const CENTERED_ALERT = { title: { justifyContent: 'center' } };

export default function PhotoStatusNotice({ state, eventName, captureHref, settings, language }: PhotoStatusNoticeProps) {
  const texts = useUiTexts();
  const text = (key: Parameters<typeof sharePageText>[1]) => sharePageText(settings, key, language, texts);
  return (
    <PublicShell size="sm">
      <Stack gap="lg" align="center" ta="center" data-share-state={state}>
        <Title order={1} size="1.5rem">
          {eventName}
        </Title>
        {state === 'waiting' ? (
          <>
            <Alert color="blue" variant="light" title={text('waitingTitle')} styles={CENTERED_ALERT}>
              {text('waitingMessage')}
            </Alert>
            <AutoRefresh />
          </>
        ) : state === 'under_review' ? (
          <>
            <Alert color="blue" variant="light" title={text('underReviewTitle')} styles={CENTERED_ALERT}>
              {text('underReviewMessage')}
            </Alert>
            <AutoRefresh />
          </>
        ) : (
          <>
            <Alert color="gray" variant="light" title={text('notApprovedTitle')} styles={CENTERED_ALERT}>
              {text('notApprovedMessage')}
            </Alert>
            <Text size="sm" c="dimmed">
              {text('notApprovedHint')}
            </Text>
            {captureHref ? (
              <Button component="a" href={captureHref} size="lg">
                {text('takeAnotherPhotoButton')}
              </Button>
            ) : null}
          </>
        )}
      </Stack>
    </PublicShell>
  );
}
