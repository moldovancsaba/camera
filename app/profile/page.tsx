/**
 * User Profile Page
 *
 * Displays user's photo submission history in a gallery view.
 */

import { getSession } from '@/lib/auth/session';
import { authEntryPathForCurrentHost } from '@/lib/auth/auth-entry';
import { connectToDatabase } from '@/lib/db/mongodb';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import type { Metadata } from 'next';
import { ObjectId, type Db } from 'mongodb';
import PublicShell from '@/components/public/PublicPageShell';
import { PictureGallery, PictureScope, SafePicture, WithPicture } from '@/components/public/SafePicture';
import { COLLECTIONS } from '@/lib/db/schemas';
import { translate } from '@/lib/i18n';
import { formatDateTime } from '@/lib/i18n/date';
import { uiLanguageDirection } from '@/lib/i18n/locale-negotiation';
import { initialUiLanguages } from '@/lib/i18n/server-language';
import { EmptyState } from '@/components/gds/ClientWrappers';
import { Alert, Button, Card, Group, SimpleGrid, Stack, Text, Title } from '@/components/gds/PublicPrimitives';

interface ProfileSubmission {
  _id: ObjectId;
  imageUrl: string;
  previewImageUrl?: string | null;
  frameName?: string;
  createdAt: string;
}

/** Where "Take another photo" goes: the event of the newest photo, while it is active. */
async function latestEventHref(db: Db, submission: Record<string, unknown> | undefined): Promise<string | null> {
  const keys = [submission?.eventId, ...(Array.isArray(submission?.eventIds) ? submission.eventIds : [])].filter(Boolean).map(String);
  if (keys.length === 0) return null;
  const event = await db.collection(COLLECTIONS.EVENTS).findOne(
    { isActive: { $ne: false }, $or: keys.flatMap((key) => [{ eventId: key }, ...(ObjectId.isValid(key) ? [{ _id: new ObjectId(key) }] : [])]) },
    { projection: { _id: 1 } },
  );
  return event ? `/capture/${event._id.toString()}` : null;
}

export async function generateMetadata(): Promise<Metadata> {
  return { title: translate((await initialUiLanguages()).interfaceLanguage, 'common.gallery.title') };
}

// This page uses cookies and database, so it must be dynamic
export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  // Check authentication
  const session = await getSession();

  if (!session) {
    redirect(await authEntryPathForCurrentHost());
  }

  // Fetch user's submissions
  let submissions: ProfileSubmission[] = [];
  let failed = false;
  let captureHref: string | null = null;
  const { interfaceLanguage: language } = await initialUiLanguages();

  try {
    const db = await connectToDatabase();
    const rawSubmissions = await db
      .collection('submissions')
      .find({ userId: session.user.id, 'mediaHealth.broken': { $ne: true }, 'privacyErasure.state': { $nin: ['fenced', 'record_erased'] } })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    captureHref = await latestEventHref(db, rawSubmissions[0]);
    submissions = rawSubmissions.flatMap((submission) =>
      typeof submission.imageUrl === 'string' && typeof submission.createdAt === 'string'
        ? [
            {
              _id: submission._id,
              imageUrl: submission.imageUrl,
              previewImageUrl: typeof submission.previewImageUrl === 'string' ? submission.previewImageUrl : null,
              frameName: typeof submission.frameName === 'string' ? submission.frameName : undefined,
              createdAt: submission.createdAt,
            },
          ]
        : []
    );
  } catch (err) {
    console.error('Error fetching submissions:', err);
    failed = true;
  }

  const empty = <EmptyState title={translate(language, 'common.gallery.emptyTitle')} description={translate(language, 'common.gallery.emptyText')} />;

  return (
    <div lang={language} dir={uiLanguageDirection(language)}>
      <PublicShell size="xl">
        <Stack gap="xl">
          <Group justify="space-between" align="flex-start">
            <div>
              <Title order={1}>{translate(language, 'common.gallery.title')}</Title>
              <Text c="dimmed" mt="xs" style={{ overflowWrap: 'anywhere' }}>
                {session.user.name || session.user.email}
              </Text>
            </div>
            <Button component="a" href={captureHref ?? '/'} variant="default" mih={44}>
              {translate(language, captureHref ? 'sharePage.takeAnotherPhotoButton' : 'common.back')}
            </Button>
          </Group>

          {failed ? (
            <Alert title={translate(language, 'errorPage.title')} role="alert">
              <Text size="sm">{translate(language, 'errorPage.fallback')}</Text>
            </Alert>
          ) : (
            <PictureGallery total={submissions.length} showCount empty={empty}>
              <SimpleGrid cols={{ base: 2, sm: 3, lg: 4 }} spacing={{ base: 'sm', md: 'lg' }}>
                {submissions.map((submission) => (
                  <PictureScope key={submission._id.toString()}>
                    <WithPicture>
                      <Card p="xs" styles={{ root: { overflow: 'hidden' } }}>
                        <Link href={`/share/${submission._id}`} style={{ display: 'block', position: 'relative', aspectRatio: '1', borderRadius: 8, overflow: 'hidden' }}>
                          <SafePicture
                            src={submission.previewImageUrl || submission.imageUrl}
                            alt={translate(language, 'sharePage.meta.photo')}
                            fill
                            sizes="(max-width: 62rem) 50vw, 25vw"
                            style={{ objectFit: 'contain' }}
                          />
                        </Link>
                        <Stack gap={4} mt="xs" style={{ flex: 1 }}>
                          {submission.frameName ? <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>{submission.frameName}</Text> : null}
                          <Text size="xs" c="dimmed">
                            {formatDateTime(submission.createdAt, language)}
                          </Text>
                          <Stack gap="xs" mt="auto" pt="xs">
                            <Button component="a" href={submission.imageUrl} download target="_blank" rel="noopener noreferrer" size="sm" px="xs" mih={44} fullWidth>
                              {translate(language, 'sharePage.downloadButton')}
                            </Button>
                            <Button component="a" href={`/share/${submission._id}`} variant="default" size="sm" px="xs" mih={44} fullWidth>
                              {translate(language, 'common.share')}
                            </Button>
                          </Stack>
                        </Stack>
                      </Card>
                    </WithPicture>
                  </PictureScope>
                ))}
              </SimpleGrid>
            </PictureGallery>
          )}
        </Stack>
      </PublicShell>
    </div>
  );
}
