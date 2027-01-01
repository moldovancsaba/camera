/**
 * User Profile Page (admin only, P0-28)
 *
 * A user's history: events, consents, photos and user management (role / active / merge). Reached from the admin users list.
 * Only a Camera global admin with app access sees it: no session goes to sign-in, anyone else gets the 404 page, which does not say
 * whether a name exists (INV-A11). One bounded, projected query (lib/admin/user-profile-query.ts, newest 500) replaces the old read of the
 * whole collection, nothing about the person is logged, and the page is never indexed.
 *
 * Note: Usernames in URLs are sanitized (every character outside A-Z, a-z, 0-9 becomes an underscore); the query reverses that per character.
 */

import { connectToDatabase } from '@/lib/db/mongodb';
import Link from 'next/link';
import Image from 'next/image';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Badge, Card, Container, Group, SimpleGrid, Stack, Text, Title } from '@/components/gds/PublicPrimitives';
import { getSession } from '@/lib/auth/session';
import { buildUserManagementPropsFromSubmissions } from '@/lib/admin/build-user-management-props';
import UserManagementActions from '@/components/admin/UserManagementActions';
import { authEntryPathForCurrentHost } from '@/lib/auth/auth-entry';
import { COLLECTIONS } from '@/lib/db/schemas';
import { PROFILE_PROJECTION, PROFILE_ROW_LIMIT, parseProfileName, profileAccess, profileFilter } from '@/lib/admin/user-profile-query';
import { logInfo, reportServerError } from '@/lib/observability/logger';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  // Anyone can ask for this address: the title never names the person.
  return { title: 'User profile', robots: { index: false, follow: false } };
}

function isLikelyEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isLegacyGuestName(value: string): boolean {
  return value.trim().toLowerCase() === 'event guest';
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function resolveDisplayName(userName: string | undefined, nameFromUserInfo: string | undefined): string {
  if (typeof nameFromUserInfo === 'string') {
    const normalizedNameFromUserInfo = nameFromUserInfo.trim();
    if (normalizedNameFromUserInfo && !isLikelyEmail(normalizedNameFromUserInfo) && !isLegacyGuestName(normalizedNameFromUserInfo)) {
      return normalizedNameFromUserInfo;
    }
  }
  if (typeof userName === 'string') {
    const normalizedUserName = userName.trim();
    if (normalizedUserName && !isLikelyEmail(normalizedUserName) && !isLegacyGuestName(normalizedUserName)) {
      return normalizedUserName;
    }
  }
  return 'User';
}

interface PageProps {
  params: Promise<{
    name: string;
  }>;
}

interface SubmissionRecord {
  _id: { toString(): string };
  userId?: string;
  userName?: string;
  userEmail?: string;
  userInfo?: {
    name?: string;
    email?: string;
    collectedAt?: string;
  };
  eventId?: string;
  eventName?: string;
  partnerName?: string;
  createdAt: string;
  consents?: ConsentRecord[];
  imageUrl?: string;
  previewImageUrl?: string | null;
  frameName?: string;
  playCount?: number;
  mediaHealth?: { broken?: boolean };
}

interface ConsentRecord {
  pageId: string;
  pageType: string;
  checkboxText: string;
  acceptedAt: string;
}

interface EventParticipation {
  eventId: string;
  eventName: string;
  partnerName?: string;
  firstSubmissionAt: string;
  submissionCount: number;
}

interface UserProfileView {
  name: string;
  isAnonymous: boolean;
  registeredAt: string;
  events: EventParticipation[];
  consents: ConsentRecord[];
  submissions: Array<{
    _id: { toString(): string };
    imageUrl: string;
    previewImageUrl?: string | null;
    frameName?: string;
    eventName?: string;
    createdAt: string;
    playCount: number;
  }>;
  totalPhotos: number;
  limited: boolean;
}

export default async function UserProfilePage({ params }: PageProps) {
  const { name } = await params;
  const session = await getSession();
  const access = profileAccess(session);
  if (access === 'sign_in') redirect(await authEntryPathForCurrentHost());
  if (access !== 'admin') notFound();
  const viewerCanManageUsers = true;
  const query = parseProfileName(name);
  if (!query) notFound();

  let user: UserProfileView | null = null;
  let managementProps: Awaited<
    ReturnType<typeof buildUserManagementPropsFromSubmissions>
  > = null;

  let submissions: SubmissionRecord[] = [];
  try {
    const db = await connectToDatabase();
    // One bounded read: this name only, the fields the page shows, newest first, at most PROFILE_ROW_LIMIT rows.
    submissions = (await db
      .collection(COLLECTIONS.SUBMISSIONS)
      .find(profileFilter(query), { projection: PROFILE_PROJECTION })
      .sort({ createdAt: -1 })
      .limit(PROFILE_ROW_LIMIT)
      .toArray()) as unknown as SubmissionRecord[];
  } catch (err) {
    reportServerError('users.profile.load_failed', err, { route: '/users/[name]' });
    notFound();
  }
  if (submissions.length === 0) notFound();
  const limited = submissions.length >= PROFILE_ROW_LIMIT;
  logInfo('users.profile.viewed', 'admin viewed a user profile', { rowCount: submissions.length, limited });

  {
    // The management card and the sections below are built as before, for the admin.
    if (viewerCanManageUsers) {
      managementProps = await buildUserManagementPropsFromSubmissions(
        submissions,
        session?.accessToken
      );
    }

    // Build user profile from submissions
    const firstSubmission = submissions[0];
    const hasUserInfo = firstSubmission.userInfo?.email && firstSubmission.userInfo?.name;
    const isAnonymous = !hasUserInfo && 
      (firstSubmission.userId === 'anonymous' || 
       firstSubmission.userEmail === 'anonymous@event.com' ||
       firstSubmission.userEmail === 'anonymous@event');

    // Get unique events this user participated in
    const eventsMap = new Map();
    submissions.forEach((sub) => {
      if (sub.eventId && !eventsMap.has(sub.eventId)) {
        eventsMap.set(sub.eventId, {
          eventId: sub.eventId,
          eventName: sub.eventName || 'Unknown Event',
          partnerName: sub.partnerName,
          firstSubmissionAt: sub.createdAt,
          submissionCount: 0,
        });
      }
      if (sub.eventId) {
        const evt = eventsMap.get(sub.eventId);
        if (evt) evt.submissionCount++;
      }
    });

    // Collect all unique consents
    const consentsMap = new Map();
    submissions.forEach((sub) => {
      if (sub.consents && Array.isArray(sub.consents)) {
        sub.consents.forEach((consent) => {
          if (!consentsMap.has(consent.pageId)) {
            consentsMap.set(consent.pageId, consent);
          }
        });
      }
    });

    user = {
      name: isAnonymous
        ? 'Anonymous User'
        : resolveDisplayName(firstSubmission.userName, hasUserInfo ? firstSubmission.userInfo?.name : undefined),
      isAnonymous: isAnonymous,
      registeredAt: firstSubmission.userInfo?.collectedAt || firstSubmission.createdAt,
      events: Array.from(eventsMap.values()),
      consents: Array.from(consentsMap.values()),
      // A picture that cannot be shown is left out of the gallery (CLAUDE.md section 9); the counts above still include it.
      submissions: submissions.filter((sub) => sub.mediaHealth?.broken !== true).map((sub) => ({
        _id: sub._id,
        imageUrl: sub.imageUrl || 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
        previewImageUrl: sub.previewImageUrl ?? null,
        frameName: sub.frameName,
        eventName: sub.eventName,
        createdAt: sub.createdAt,
        playCount: sub.playCount || 0,
      })),
      totalPhotos: submissions.length,
      limited,
    };
  }

  if (!user) {
    notFound();
  }

  return (
    <Container size="xl" py="xl">
      <Stack gap="lg">
        {/* Navigation */}
          {viewerCanManageUsers ? (
            <Link
              href="/admin/users"
            style={{ textDecoration: 'none' }}
            >
              ← Back to Users List
            </Link>
          ) : (
            <Link
              href="/"
            style={{ textDecoration: 'none' }}
            >
              ← Back to home
            </Link>
          )}

        {viewerCanManageUsers && managementProps ? (
        <Card withBorder radius="lg" p="xl">
          <Stack gap="md">
            <Title order={2}>
              User management
            </Title>
            <Text size="sm" c="dimmed">
              Assign or revoke admin rights, activate or deactivate this account, or merge a
              pseudo user with a real SSO user.
            </Text>
            <UserManagementActions
              user={{
                email: managementProps.email,
                name: managementProps.name,
                type: managementProps.type,
                role: managementProps.role,
                isActive: managementProps.isActive,
                mergedWith: managementProps.mergedWith,
              }}
              currentUserEmail={session?.user.email ?? ''}
            />
          </Stack>
        </Card>
        ) : null}

        {/* User Header */}
      <Card withBorder radius="lg" p="xl">
        <Group justify="space-between" align="flex-start">
          <Stack gap="sm">
            <Group gap="sm">
              <Title order={1}>
                  {user.name}
              </Title>
                {user.isAnonymous ? (
                <Badge variant="light">
                    Anonymous
                </Badge>
                ) : (
                <Badge variant="light">
                    Registered
                </Badge>
                )}
            </Group>
              
            <Stack gap={4}>
              <Text c="dimmed"><Text span fw={600}>Registered:</Text> {new Date(user.registeredAt).toLocaleString()}</Text>
              <Text c="dimmed"><Text span fw={600}>Total Photos:</Text> {user.totalPhotos}</Text>
              {user.limited ? (
                <Text size="sm" c="dimmed">Showing the newest {PROFILE_ROW_LIMIT} photos.</Text>
              ) : null}
            </Stack>
          </Stack>
            
          <Card withBorder radius="md" p="lg">
            <Stack align="center" gap={4}>
              <Text fz="3rem" fw={800}>
                {user.totalPhotos}
              </Text>
              <Text size="sm" c="dimmed">
                {user.totalPhotos === 1 ? 'submission' : 'submissions'}
              </Text>
            </Stack>
          </Card>
        </Group>
      </Card>

        {/* Events Participation */}
        {user.events.length > 0 && (
        <Card withBorder radius="lg" p="xl">
          <Stack gap="md">
            <Title order={2}>Event Participation</Title>
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
              {user.events.map((event, idx: number) => (
                <Card
                  key={`${event.eventId}-${idx}`}
                  withBorder
                  radius="md"
                  p="md"
                >
                  <Link
                    href={
                      viewerCanManageUsers
                        ? `/admin/events/${event.eventId}`
                        : `/capture/${event.eventId}`
                    }
                    style={{ textDecoration: 'none' }}
                  >
                    {event.eventName}
                  </Link>
                  {event.partnerName && (
                    <Text size="sm" c="dimmed" mt={4}>
                      Partner: {event.partnerName}
                    </Text>
                  )}
                  <Text size="sm" c="dimmed" mt={4}>
                    First visit: {new Date(event.firstSubmissionAt).toLocaleDateString()}
                  </Text>
                  <Text size="sm" fw={700} mt={4}>
                    {event.submissionCount} {event.submissionCount === 1 ? 'photo' : 'photos'}
                  </Text>
                </Card>
              ))}
            </SimpleGrid>
          </Stack>
        </Card>
        )}

        {/* Consents Accepted */}
        {user.consents.length > 0 && (
        <Card withBorder radius="lg" p="xl">
          <Stack gap="md">
            <Title order={2}>Consents & Acceptances</Title>
              {user.consents.map((consent, idx: number) => (
              <Card
                  key={`${consent.pageId}-${idx}`}
                withBorder
                radius="md"
                p="md"
                >
                <Stack gap={4}>
                  <Text fw={600}>
                      {consent.checkboxText}
                  </Text>
                  <Text size="sm" c="dimmed">
                      Accepted on {new Date(consent.acceptedAt).toLocaleString()} • {' '}
                    {consent.pageType}
                  </Text>
                </Stack>
              </Card>
              ))}
          </Stack>
        </Card>
        )}

        {/* Photo Gallery */}
      <Card withBorder radius="lg" p="xl">
        <Stack gap="md">
          <Title order={2}>Photo Gallery</Title>
          <SimpleGrid cols={{ base: 2, sm: 3, md: 4, lg: 5 }} spacing="md">
            {user.submissions.map((submission) => (
              <Card
                key={submission._id.toString()}
                component="a"
                href={`/share/${submission._id}`}
                p={0}
                withBorder
                radius="md"
              >
                <Stack gap="xs">
                  <div style={{ position: 'relative', aspectRatio: '1' }}>
                    <Image
                      src={submission.previewImageUrl || submission.imageUrl || '/placeholder-image.svg'}
                      alt={submission.frameName ? `Photo with ${submission.frameName}` : 'Photo'}
                      fill
                      unoptimized
                      style={{ objectFit: 'cover' }}
                    />
                  </div>
                  <Stack gap={2} p="sm">
                    <Text size="sm" fw={600} truncate>{submission.frameName}</Text>
                    <Text size="xs" c="dimmed" truncate>{submission.eventName}</Text>
                    <Text size="xs" c="dimmed">{formatDateTime(submission.createdAt)}</Text>
                    {submission.playCount > 0 ? (
                      <Text size="xs" c="dimmed">{submission.playCount} plays</Text>
                    ) : null}
                  </Stack>
                </Stack>
              </Card>
            ))}
          </SimpleGrid>
        </Stack>
      </Card>
      </Stack>
    </Container>
  );
}
