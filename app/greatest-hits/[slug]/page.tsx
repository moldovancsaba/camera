import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ObjectId } from 'mongodb';
import { SimpleGrid, Stack, Text, Title } from '@/components/gds/PublicPrimitives';
import PublicShell from '@/components/public/PublicPageShell';
import { PictureGallery, PictureScope, SafePicture, WithPicture } from '@/components/public/SafePicture';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { CONSENT_ELIGIBLE_FILTER, ownerMediaUseMongoFilter } from '@/lib/events/consent-eligibility';
import { plainPhotoClause } from '@/lib/submissions/visibility';
import { translate } from '@/lib/i18n';
import { uiLanguageDirection } from '@/lib/i18n/locale-negotiation';
import { initialUiLanguages } from '@/lib/i18n/server-language';

export const dynamic = 'force-dynamic';

async function findEvent(rawSlug: string) {
  const slug = decodeURIComponent(rawSlug ?? '').trim().toLowerCase();
  if (!slug) return null;
  const db = await connectToDatabase();
  const eventCandidates: Record<string, unknown>[] = [{ greatestHitsSlug: slug }, { eventId: slug }];
  if (ObjectId.isValid(slug)) eventCandidates.push({ _id: new ObjectId(slug) });
  return db.collection(COLLECTIONS.EVENTS).findOne({ $or: eventCandidates });
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const event = await findEvent((await params).slug);
  return typeof event?.name === 'string' && event.name.trim() ? { title: event.name.trim() } : {};
}

/**
 * The event's public destination when capture is disabled. Only approved plain
 * photos with a valid consent audit and explicit public-gallery visibility are
 * shown. The former try-on-only Greatest Hits page was removed; this page uses
 * the Camera photo contract and never treats missing consent as permission.
 */
export default async function GreatestSelfiesPage({ params }: { params: Promise<{ slug: string }> }) {
  const event = await findEvent((await params).slug);
  if (!event?._id || typeof event.eventId !== 'string') notFound();

  const db = await connectToDatabase();
  const eventKeys = [event.eventId, event._id.toString()];
  const photos = await db.collection(COLLECTIONS.SUBMISSIONS).find({
    $and: [
      { $or: [{ eventId: { $in: eventKeys } }, { eventIds: { $in: eventKeys } }] },
      { reviewStatus: 'approved', isShareVisible: true, isArchived: { $ne: true } },
      { 'mediaHealth.broken': { $ne: true } },
      { $or: [{ retentionStatus: { $nin: ['pending_erasure', 'erasing', 'erased'] } }, ownerMediaUseMongoFilter('public_gallery', event.eventId)] },
      { $or: [{ analyticsDeletion: { $nin: ['manual', 'automatic_no_login', 'automatic_other'] } }, ownerMediaUseMongoFilter('public_gallery', event.eventId)] },
      { 'privacyErasure.state': { $nin: ['fenced', 'record_erased'] } },
      { $or: [{ hiddenFromEvents: { $exists: false } }, { hiddenFromEvents: { $nin: eventKeys } }] },
      plainPhotoClause,
      { $or: [CONSENT_ELIGIBLE_FILTER, ownerMediaUseMongoFilter('public_gallery', event.eventId)] },
    ],
  }, { projection: { _id: 1, imageUrl: 1, finalImageUrl: 1 } })
    .sort({ approvedAt: -1, createdAt: -1 })
    .limit(200)
    .toArray();

  const pictures = photos.flatMap((photo) => {
    const url = [photo.imageUrl, photo.finalImageUrl].find((value) => typeof value === 'string' && value);
    return url ? [{ id: String(photo._id), url: url as string }] : [];
  });
  const { interfaceLanguage: language } = await initialUiLanguages();

  return (
    <PublicShell size="xl">
      <Stack gap="lg">
        <Title order={1} ta="center">{String(event.name ?? '')}</Title>
        <PictureGallery
          total={pictures.length}
          empty={<Text ta="center" lang={language} dir={uiLanguageDirection(language)}>{translate(language, 'common.gallery.emptyTitle')}</Text>}
        >
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
            {pictures.map((picture) => (
              <PictureScope key={picture.id}>
                <WithPicture>
                  <div style={{ aspectRatio: '1', borderRadius: '1rem', overflow: 'hidden', position: 'relative' }}>
                    <SafePicture src={picture.url} alt={String(event.name ?? 'Event photo')} fill sizes="(max-width: 48rem) 100vw, 33vw" style={{ objectFit: 'contain' }} />
                  </div>
                </WithPicture>
              </PictureScope>
            ))}
          </SimpleGrid>
        </PictureGallery>
      </Stack>
    </PublicShell>
  );
}
