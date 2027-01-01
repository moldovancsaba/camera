/**
 * Public Share Page
 * 
 * Displays shared photo submissions with Open Graph meta tags.
 */

import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { ObjectId } from 'mongodb';
import type { Db } from 'mongodb';
import { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { findShareSubmission, shareStateOf, type ShareLookup } from '@/lib/submissions/share-lookup';
import PhotoStatusNotice from '@/components/share/PhotoStatusNotice';
import EventThemeScope from '@/components/theme/EventThemeScope';
import UiLanguageProvider from '@/components/i18n/UiLanguageProvider';
import { loadEventTheme } from '@/lib/theme/load';
import type { EventTheme } from '@/lib/theme/event-theme';
import PublicShell from '@/components/public/PublicPageShell';
import { PictureScope, SafePicture, WithPicture } from '@/components/public/SafePicture';
import { Button, Stack, Text, Title } from '@/components/gds/PublicPrimitives';
import {
  normalizeEventSharePageSettings,
  sharePageText,
  type EventSharePageSettings,
} from '@/lib/events/share-page-settings';
import { DEFAULT_UI_LANGUAGE, normalizeUiLanguage, translate, type UiLanguage } from '@/lib/i18n';
import { loadEventTexts, type TextOverrides } from '@/lib/i18n/overrides';
import { parseAcceptLanguage } from '@/lib/i18n/locale-negotiation';
import { formatDateTime } from '@/lib/i18n/date';
import { runAfterResponse } from '@/lib/api/run-after-response';
import { isCountableVisit } from '@/lib/short-links/device';
import { recordServerJourney } from '@/lib/journey/store';
import { inactiveEventSelfiesPath } from '@/lib/events/inactive-event-destination';

interface Props {
  params: Promise<{ id: string }>;
}

interface ShareSubmission {
  id?: string;
  imageUrl?: string;
  createdAt?: string;
  metadata?: {
    finalWidth?: number;
    finalHeight?: number;
  };
  eventIds?: unknown[];
  eventId?: unknown;
}

const FALLBACK_SHARE_PAGE_SETTINGS: EventSharePageSettings = {
  showCreateYourOwnButton: false,
  texts: {},
};

export const dynamic = 'force-dynamic';

/** The page in the theme and resolved locale (camera#285, camera#352); a page whose event is unknown uses the device locale or English. */
function ThemedPage({ theme, language, texts, children }: { theme: EventTheme | null; language: UiLanguage; texts?: TextOverrides | null; children: React.ReactNode }) {
  return theme ? (
    <EventThemeScope theme={theme}>
      <UiLanguageProvider language={language} texts={texts}>{children}</UiLanguageProvider>
    </EventThemeScope>
  ) : (
    <>{children}</>
  );
}

function getSubmissionEventLookupKeys(submission: Record<string, unknown>): string[] {
  const candidates = [
    ...(Array.isArray(submission.eventIds) ? submission.eventIds : []),
    submission.eventId,
  ];
  const normalized = candidates
    .map((value) => {
      if (typeof value === 'string' || value instanceof String) {
        return value.trim();
      }
      if (value && typeof value === 'object' && 'toString' in value && typeof value.toString === 'function') {
        return value.toString().trim();
      }
      return '';
    })
    .filter(Boolean);
  return Array.from(new Set(normalized.map((value) => value.trim()).filter((value) => value.length > 0)));
}

async function requestLanguagePreferences(): Promise<string[]> {
  try {
    return parseAcceptLanguage((await headers()).get('accept-language'));
  } catch {
    // Unit/render adapters without a Next request context use the stored partner/event fallback.
    return [];
  }
}

async function resolveEventForSubmission(
  db: Db,
  submission: Record<string, unknown>
): Promise<{ mongoId: string; name: string; sharePageSettings: EventSharePageSettings; theme: EventTheme; language: UiLanguage; texts: TextOverrides; isActive: boolean; greatestHitsSlug?: string | null } | null> {
  const eventLookupKeys = getSubmissionEventLookupKeys(submission);
  if (!eventLookupKeys.length) {
    return null;
  }

  const orClauses: Record<string, unknown>[] = eventLookupKeys.flatMap((key) => {
    const candidates: Record<string, unknown>[] = [{ eventId: key }];
    if (ObjectId.isValid(key)) {
      candidates.push({ _id: new ObjectId(key) });
    }
    return candidates;
  });

  const eventDoc = await db
    .collection(COLLECTIONS.EVENTS)
    .findOne({ $or: orClauses });
  if (!eventDoc?._id) return null;
  // The visitor's supported device language wins; partner and event settings are fallbacks.
  const preferences = await requestLanguagePreferences();
  const loaded = await loadEventTexts(db, eventDoc, undefined, preferences).catch(() => null);
  const language = loaded?.language ?? normalizeUiLanguage(eventDoc.uiLanguage);
  const texts = loaded?.overrides ?? {};
  const name =
    typeof eventDoc.name === 'string' && eventDoc.name.trim()
      ? eventDoc.name.trim()
      : translate(language, 'meta.event', undefined, texts);
  const sharePage = eventDoc.sharePage && typeof eventDoc.sharePage === 'object'
    ? eventDoc.sharePage
    : null;
  return {
    mongoId: eventDoc._id.toString(),
    name,
    sharePageSettings: normalizeEventSharePageSettings(sharePage),
    // The page is drawn with the theme of the event (camera#285).
    theme: await loadEventTheme(db, eventDoc),
    language,
    texts,
    isActive: eventDoc.isActive !== false,
    greatestHitsSlug: typeof eventDoc.greatestHitsSlug === 'string' ? eventDoc.greatestHitsSlug : null,
  };
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  try {
    const { id } = await params;
    const db = await connectToDatabase();
    const lookup = await findShareSubmission(db, id);
    const state = shareStateOf(lookup);
    const submission = lookup?.doc ?? null;

    // A photo that is not public (pending, rejected, archived, removed from its events) gets no preview image and is not
    // indexed: a link preview must not leak what the page itself would not show (camera#262, camera#269).
    if ((state === 'waiting' || state === 'under_review' || state === 'not_approved') && submission) {
      // The notice speaks the language of the event, and so does its tab title (camera#352). A failed event lookup must not cost the
      // noindex: the title is then English.
      const noticeEvent = await resolveEventForSubmission(db, submission).catch(() => null);
      const noticeLanguage = noticeEvent?.language ?? DEFAULT_UI_LANGUAGE;
      return {
        title: translate(noticeLanguage, 'sharePage.meta.yourPhoto', undefined, noticeEvent?.texts),
        // The product's description, as the root layout gives every page; here in the event's language.
        description: translate(noticeLanguage, 'meta.app.description', undefined, noticeEvent?.texts),
        robots: { index: false, follow: false },
      };
    }
    // The page is not found (a page that does not know the event), so its title is in both languages (issue 352).
    if (!submission || state !== 'visible') {
      return {
        title: `${translate(DEFAULT_UI_LANGUAGE, 'sharePage.meta.notFound')} / ${translate('hu', 'sharePage.meta.notFound')}`,
        robots: { index: false, follow: false },
      };
    }

    const event = await resolveEventForSubmission(db, submission);
    const language = event?.language ?? DEFAULT_UI_LANGUAGE;
    // The title is about the event, never the person: everyone who gets the link sees it (the tab, the link preview).
    const title = event
      ? translate(language, 'sharePage.meta.description', { event: event.name }, event.texts)
      : translate(language, 'sharePage.sharedPhoto');
    const description = translate(language, 'meta.app.description', undefined, event?.texts);
    const submissionImageUrl = readString(submission.imageUrl);
    const openGraph: NonNullable<Metadata['openGraph']> = {
      title,
      description,
      type: 'website',
    };
    const twitter: NonNullable<Metadata['twitter']> = {
      card: submissionImageUrl ? 'summary_large_image' : 'summary',
      title,
      description,
    };

    if (submissionImageUrl) {
      openGraph.images = [
        {
          url: submissionImageUrl,
          width: 1200,
          height: 1200,
          alt: title,
        },
      ];
      twitter.images = [submissionImageUrl];
    }

    return {
      title,
      description,
      openGraph,
      twitter,
    };
  } catch (error) {
    console.error('Error generating metadata:', error);
    return {
      title: translate(DEFAULT_UI_LANGUAGE, 'sharePage.meta.photo'),
    };
  }
}

export default async function SharePage({ params }: Props) {
  let submission: ShareSubmission | null = null;

  let lookup: ShareLookup | null = null;
  try {
    const { id } = await params;
    const db = await connectToDatabase();
    // The link carries the database id or the share token of a vetted photo (camera#269).
    lookup = await findShareSubmission(db, id);
    const doc = lookup?.doc ?? null;
    if (doc && typeof doc === 'object' && shareStateOf(lookup) === 'visible') {
      submission = {
        id: doc._id.toString(),
        imageUrl: readString(doc.imageUrl) ?? undefined,
        createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : undefined,
        metadata:
          doc.metadata && typeof doc.metadata === 'object'
            ? {
                finalWidth:
                  typeof (doc.metadata as { finalWidth?: unknown }).finalWidth === 'number'
                    ? (doc.metadata as { finalWidth: number }).finalWidth
                    : undefined,
                finalHeight:
                  typeof (doc.metadata as { finalHeight?: unknown }).finalHeight === 'number'
                    ? (doc.metadata as { finalHeight: number }).finalHeight
                    : undefined,
              }
            : undefined,
        eventIds: Array.isArray(doc.eventIds) ? doc.eventIds : undefined,
        eventId: doc.eventId,
      };
    }
  } catch (error) {
    console.error('Error fetching submission:', error);
  }

  // A vetted photo reached by its token that is waiting or was not approved: a notice, never the photo (camera#269).
  const shareState = shareStateOf(lookup);
  if ((shareState === 'waiting' || shareState === 'under_review' || shareState === 'not_approved') && lookup) {
    const noticeDb = await connectToDatabase();
    const noticeEvent = await resolveEventForSubmission(noticeDb, lookup.doc);
    const noticeLanguage = noticeEvent?.language ?? DEFAULT_UI_LANGUAGE;
    return (
      <ThemedPage theme={noticeEvent?.theme ?? null} language={noticeLanguage} texts={noticeEvent?.texts}>
        <PhotoStatusNotice
          state={shareState}
          eventName={noticeEvent?.name ?? translate(noticeLanguage, 'sharePage.sharedPhoto', undefined, noticeEvent?.texts)}
          captureHref={noticeEvent?.mongoId ? `/capture/${noticeEvent.mongoId}` : null}
          settings={noticeEvent?.sharePageSettings}
          language={noticeLanguage}
        />
      </ThemedPage>
    );
  }

  // A public photo has its picture; a link to one without is no photo page.
  if (!submission || !submission.imageUrl) {
    notFound();
  }

  const db = await connectToDatabase();
  const event = await resolveEventForSubmission(db, submission as unknown as Record<string, unknown>);
  if (event && !event.isActive) {
    redirect(inactiveEventSelfiesPath({ _id: new ObjectId(event.mongoId), greatestHitsSlug: event.greatestHitsSlug }));
  }
  const language = event?.language ?? DEFAULT_UI_LANGUAGE;
  const texts = event?.texts ?? null;
  const sharePageSettings = event?.sharePageSettings ?? FALLBACK_SHARE_PAGE_SETTINGS;

  // The anonymous journey recording (issue 521, phase 2): the public photo page opened by a person (not a chat app's link preview, a crawler or a prefetch) is counted for the photo's event, after
  // the page is sent. It never delays or changes the page, and does nothing while the owner has the recording switched off.
  if (event?.mongoId) {
    const eventMongoId = event.mongoId;
    try {
      if (isCountableVisit('GET', await headers())) runAfterResponse(() => recordServerJourney(db, eventMongoId, 'share.view'));
    } catch {
      // the count is never worth the page
    }
  }

  // The page shows the photo itself and offers it for download. (It also showed the approved try-on pictures of the photo, the settings
  // for which are gone, until the try-on integration was removed: issue 557, docs/TRYON_REMOVED.md.)
  const photoUrl = submission.imageUrl;
  const photoLabel = translate(language, 'sharePage.cameraResult', undefined, texts);
  const downloadableImageHref = submission.id
    ? `/api/share/${submission.id}/download?variant=${encodeURIComponent(`${submission.id}:camera-result`)}`
    : null;

  // `/capture/[eventId]` expects the event document Mongo `_id`, while submissions often store public `eventId` UUID in `eventIds` / `eventId`.
  // With no known event there is no capture journey to offer: the legacy event-less capture page is gone (P0-29), so no button then.
  const createYourOwnHref = event?.mongoId ? `/capture/${event.mongoId}` : null;
  const showCreateYourOwn = Boolean(sharePageSettings.showCreateYourOwnButton && createYourOwnHref);

  const photoRatio =
    submission.metadata?.finalWidth && submission.metadata?.finalHeight ? submission.metadata.finalWidth / submission.metadata.finalHeight : 1;

  const headline = event?.name ?? translate(language, 'sharePage.sharedPhoto', undefined, texts);
  return (
    <ThemedPage theme={event?.theme ?? null} language={language} texts={texts}>
    <PublicShell size="lg">
      <Stack gap="xl">
        <Stack align="center" gap="xs" ta="center">
          <Title order={1} size="1.5rem">
            {headline}
          </Title>
        </Stack>

        <PictureScope>
          <div>
            <WithPicture fallback={<Text ta="center" mb="lg">{translate(language, 'sharePage.pictureMissing', undefined, texts)}</Text>}>
              {/* As wide as the page, but never higher than 60 % of the screen, so the buttons under it are in view. */}
              <div
                style={{
                  position: 'relative',
                  borderRadius: 12,
                  overflow: 'hidden',
                  marginBottom: 16,
                  marginInline: 'auto',
                  aspectRatio: String(photoRatio),
                  width: `min(100%, calc(60svh * ${photoRatio}))`,
                }}
              >
                <SafePicture src={photoUrl} alt={photoLabel} fill className="object-contain" />
              </div>

              <Text size="sm" c="dimmed" ta="center" mb="lg">
                {submission.createdAt ? formatDateTime(submission.createdAt, language) : ''}
              </Text>
            </WithPicture>

            {/* One under the other on a phone: side by side, half a phone wide, the themed capitals of "Download" and of a Hungarian label were
                clipped (camera#352). Side by side where both fit; a single button (also when the photo cannot be shown) is full width. */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
              <WithPicture>
                {downloadableImageHref ? (
                  <Button component="a" href={downloadableImageHref} download size="lg" style={{ flex: '1 1 15rem' }}>
                    {sharePageText(sharePageSettings, 'downloadButton', language, texts)}
                  </Button>
                ) : (
                  <Button size="lg" disabled style={{ flex: '1 1 15rem' }}>
                    {sharePageText(sharePageSettings, 'downloadButton', language, texts)}
                  </Button>
                )}
              </WithPicture>
              {showCreateYourOwn && createYourOwnHref ? (
                <Button component="a" href={createYourOwnHref} variant="default" size="lg" style={{ flex: '1 1 15rem' }}>
                  {sharePageText(sharePageSettings, 'createYourOwnButton', language, texts)}
                </Button>
              ) : null}
            </div>
          </div>
        </PictureScope>
      </Stack>
    </PublicShell>
    </ThemedPage>
  );
}
