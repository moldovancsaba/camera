/**
 * Partner Detail Page
 *
 * Display partner details, related event instances, and default resources
 * inherited by child events unless they are overridden.
 */

import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ObjectId } from 'mongodb';
import { StatsStrip } from '@/components/gds/ClientWrappers';
import { Badge, Breadcrumbs, Button, Card, Group, SimpleGrid, Stack, Text, Title } from '@/components/gds/PublicPrimitives';
import WorkspaceHeader from '@/components/admin/WorkspaceHeader';
import VisibilityStatusIcon from '@/components/gds/VisibilityStatusIcon';
import EventStatusToggle from '@/components/gds/EventStatusToggle';
import PartnerEventsOpenAll from '@/components/admin/PartnerEventsOpenAll';
import StyleSections from '@/components/admin/StyleSections';
import PartnerUserAccessManager from '@/components/admin/PartnerUserAccessManager';
import AuthorizationMatrix from '@/components/admin/AuthorizationMatrix';
import DeletePartnerButton from '@/components/admin/DeletePartnerButton';
import { fetchPartnerStyleContext } from '@/lib/messmassClient';
import { parseMessmassStylePalette, type MessmassStylePalette } from '@/lib/theme/messmass-style-palette';
import { connectToDatabase } from '@/lib/db/mongodb';
import { getSession } from '@/lib/auth/session';
import { COLLECTIONS } from '@/lib/db/schemas';
import { listPartnerUserAccess } from '@/lib/partners/access';
import {
  getPartnerScopedAccessForPartner,
  isGlobalAdminSession,
  listSessionPartnerAssignments,
} from '@/lib/partners/authorization';
import { initialUiLanguages } from '@/lib/i18n/server-language';
import { adminPageText } from '@/lib/i18n/admin-pages';
import { formatAdminDate, formatAdminDateTime } from '@/lib/gds/serialize-admin-rows';
import { PictureScope, SafePicture, WithPicture } from '@/components/public/SafePicture';

interface FrameDetailsDoc {
  frameId: string;
  name?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  hashtags?: string[];
}

interface LogoAssignmentDoc {
  logoId: string;
  position?: string;
  maxWidthPercent?: number;
  scenario?: string;
}

interface LogoDoc {
  logoId: string;
  name?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
}

interface PartnerDoc {
  _id: ObjectId;
  partnerId: string;
  name: string;
  description?: string;
  isActive?: boolean;
  contactName?: string;
  contactEmail?: string;
  messmassPartnerId?: string;
  createdAt: string;
  updatedAt: string;
  defaultBrandColors?: { primary?: string; secondary?: string };
  defaultFrames?: string[];
  defaultLogos?: LogoAssignmentDoc[];
  frameCount?: number;
  defaultFramesWithDetails?: Array<{
    frameId: string;
    isActive: boolean;
    frameDetails: FrameDetailsDoc | null;
  }>;
  defaultLogosWithDetails?: Array<LogoAssignmentDoc & {
    isActive: boolean;
    name?: string;
    imageUrl?: string;
    thumbnailUrl?: string;
  }>;
}

interface EventDoc {
  _id: ObjectId;
  name: string;
  description?: string;
  eventDate?: string;
  location?: string;
  isActive?: boolean;
  frames?: Array<{ frameId: string }>;
}

interface SubmissionDoc {
  _id: ObjectId;
  imageUrl?: string;
  finalImageUrl?: string;
  previewImageUrl?: string | null;
  userName?: string;
  userEmail?: string;
  eventName?: string;
  createdAt: string;
  mediaHealth?: { broken?: boolean } | null;
}

interface PartnerAccessAssignmentDoc {
  accessId: string;
  partnerId: string;
  partnerName: string;
  userId?: string | null;
  userEmail: string;
  userName?: string | null;
  appKey: 'events';
  role: 'viewer' | 'manager' | 'admin';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

function isLegacyGuestName(value: string): boolean {
  return value.trim().toLowerCase() === 'event guest';
}

function resolveDisplayName(userName?: string | null): string {
  const normalized = typeof userName === 'string' ? userName.trim() : '';
  return normalized && !isLegacyGuestName(normalized) ? normalized : 'user';
}

export default async function PartnerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  if (!ObjectId.isValid(id)) {
    notFound();
  }

  let partner: PartnerDoc | null = null;
  let events: EventDoc[] = [];
  let submissions: SubmissionDoc[] = [];
  let partnerAccessAssignments: PartnerAccessAssignmentDoc[] = [];
  let participantCount = 0;
  let partnerEventCount = 0;
  let messmassStyle: MessmassStylePalette | null = null;
  let dbError: string | null = null;
  const session = await getSession();
  const canManagePartner = isGlobalAdminSession(session);
  let canManageEvents = isGlobalAdminSession(session);
  let eventsRoleLabel = isGlobalAdminSession(session) ? 'Admin' : 'No access';

  try {
    const db = await connectToDatabase();

    partner = (await db.collection(COLLECTIONS.PARTNERS).findOne({ _id: new ObjectId(id) })) as PartnerDoc | null;
    if (!partner) {
      notFound();
    }

    const workspaceAccess = await getPartnerScopedAccessForPartner(db, session!, partner.partnerId);
    if (!workspaceAccess.allowed) {
      redirect('/admin/partners');
    }

    const messmassStyleRequest = partner.messmassPartnerId
      ? fetchPartnerStyleContext(partner.messmassPartnerId)
      : Promise.resolve(null);

    const assignments = await listSessionPartnerAssignments(db, session!);
    if (!isGlobalAdminSession(session)) {
      const eventAssignment = assignments.find(
        (assignment) => assignment.partnerId === partner!.partnerId && assignment.appKey === 'events' && assignment.isActive
      );
      eventsRoleLabel = eventAssignment ? ({ viewer: 'Viewer', manager: 'Manager', admin: 'Admin' } as Record<string, string>)[eventAssignment.role] ?? 'No access' : 'No access';
      canManageEvents = assignments.some(
        (assignment) =>
          assignment.partnerId === partner!.partnerId &&
          assignment.appKey === 'events' &&
          assignment.isActive &&
          (assignment.role === 'manager' || assignment.role === 'admin')
      );
    }

    const partnerEventQuery = { partnerId: partner.partnerId };
    const [partnerEvents, totalPartnerEvents] = await Promise.all([
      db
        .collection(COLLECTIONS.EVENTS)
        .find(partnerEventQuery)
        .sort({ createdAt: -1 })
        .limit(10)
        .toArray(),
      db.collection(COLLECTIONS.EVENTS).countDocuments(partnerEventQuery),
    ]);
    events = partnerEvents as unknown as EventDoc[];
    partnerEventCount = totalPartnerEvents;

    submissions = (await db
      .collection(COLLECTIONS.SUBMISSIONS)
      .find({
        partnerId: partner.partnerId,
        isArchived: false,
        'privacyErasure.state': { $nin: ['fenced', 'record_erased'] },
        hiddenFromPartner: false,
        // A vetted photo that is waiting or rejected is reviewed under the event's Photos tab, not shown here (camera#270).
        $or: [{ photoReview: { $exists: false } }, { reviewStatus: 'approved' }],
      })
      .sort({ createdAt: -1 })
      .toArray()) as unknown as SubmissionDoc[];

    const participantRows = await db
      .collection(COLLECTIONS.SUBMISSIONS)
      .aggregate([
        {
          $match: {
            partnerId: partner.partnerId,
            isArchived: false,
            'privacyErasure.state': { $nin: ['fenced', 'record_erased'] },
            hiddenFromPartner: false,
          },
        },
        {
          $project: {
            participantKey: {
              $ifNull: ['$userInfo.email', { $ifNull: ['$userEmail', '$userId'] }],
            },
          },
        },
        {
          $match: {
            participantKey: { $type: 'string', $ne: '' },
          },
        },
        {
          $group: {
            _id: '$participantKey',
          },
        },
      ])
      .toArray();
    participantCount = participantRows.length;
    partnerAccessAssignments = (await listPartnerUserAccess(db, partner.partnerId)) as unknown as PartnerAccessAssignmentDoc[];

    if (partner.defaultFrames && partner.defaultFrames.length > 0) {
      const frames = (await db
        .collection(COLLECTIONS.FRAMES)
        .find({ frameId: { $in: partner.defaultFrames } })
        .toArray()) as unknown as FrameDetailsDoc[];

      partner.defaultFramesWithDetails = partner.defaultFrames.map((frameId) => {
        const frameDetails = frames.find((frame) => frame.frameId === frameId);
        return {
          frameId,
          isActive: true,
          frameDetails: frameDetails
            ? {
                frameId: frameDetails.frameId,
                name: frameDetails.name,
                thumbnailUrl: frameDetails.thumbnailUrl,
                imageUrl: frameDetails.imageUrl,
                width: frameDetails.width,
                height: frameDetails.height,
                hashtags: frameDetails.hashtags,
              }
            : null,
        };
      });
    }

    if (partner.defaultLogos && partner.defaultLogos.length > 0) {
      const logoIds = partner.defaultLogos.map((logoAssignment) => logoAssignment.logoId);
      const logos = (await db
        .collection(COLLECTIONS.LOGOS)
        .find({ logoId: { $in: logoIds } })
        .toArray()) as unknown as LogoDoc[];

      partner.defaultLogosWithDetails = partner.defaultLogos.map((logoAssignment) => {
        const logo = logos.find((entry) => entry.logoId === logoAssignment.logoId);
        return {
          ...logoAssignment,
          isActive: true,
          name: logo?.name,
          imageUrl: logo?.imageUrl,
          thumbnailUrl: logo?.thumbnailUrl,
        };
      });
    }

    const styleResponse = await messmassStyleRequest;
    const styleContext = styleResponse && typeof styleResponse === 'object' && !Array.isArray(styleResponse)
      ? (styleResponse as { style?: unknown }).style
      : null;
    messmassStyle = parseMessmassStylePalette(styleContext);
  } catch (error) {
    console.error('Error fetching partner details:', error);
    dbError = error instanceof Error ? error.message : 'Unknown error';
  }

  if (!partner) {
    notFound();
  }
  const { interfaceLanguage: language } = await initialUiLanguages();
  const t = (source: string) => adminPageText(source, language);
  const shownPhotos = submissions.filter((submission) => submission.mediaHealth?.broken !== true && (submission.previewImageUrl || submission.imageUrl || submission.finalImageUrl));
  const facts = [
    partner.contactName ? { label: t('Contact Person'), value: partner.contactName } : null,
    partner.contactEmail ? { label: t('Contact Email'), value: <a href={`mailto:${partner.contactEmail}`}>{partner.contactEmail}</a> } : null,
    { label: t('Created'), value: formatAdminDateTime(partner.createdAt, language) },
    { label: t('Last Updated'), value: formatAdminDateTime(partner.updatedAt, language) },
  ].filter((fact) => fact !== null);
  return (
    <Stack gap="xl">
      <Breadcrumbs>
        <Link href="/admin/partners">{t('Partners')}</Link>
        <Text>{partner.name}</Text>
      </Breadcrumbs>

      <WorkspaceHeader
        eyebrow="Camera Core"
        title={partner.name}
        description={partner.description}
        status={<VisibilityStatusIcon isVisible={partner.isActive === true} />}
        actions={canManagePartner ? <Button component="a" href={`/admin/partners/${id}/edit`}>{t('Edit Partner')}</Button> : null}
      />

      {dbError ? (
        <Card>
          <Text fw={700}>{t('Error loading data')}</Text>
          <Text size="sm">{dbError}</Text>
        </Card>
      ) : null}

      <div data-compact-stats>
        <StatsStrip
          stats={[
            { label: t('Events'), value: partnerEventCount },
            { label: t('Frames'), value: partner.frameCount || 0 },
            { label: t('Photos'), value: submissions.length },
            { label: t('Participants'), value: participantCount },
            { label: t('User assignments'), value: partnerAccessAssignments.length },
          ]}
        />
      </div>

      <Group gap="sm" wrap="wrap">
        <Button component="a" variant="default" href={`/admin/partners/${id}/frames`}>{t('Frames and logos')}</Button>
        <Button component="a" variant="default" href={`/admin/partners/${id}/pictures`}>{t('Pictures')}</Button>
        {canManagePartner ? <Button component="a" variant="default" href="/admin/users">{t('All users')}</Button> : null}
      </Group>

      <Card p={0}>
        <Group justify="space-between" align="flex-start" style={{ borderBottom: '1px solid var(--mantine-color-default-border)', padding: '1.25rem' }}>
          <div>
            <Title order={2}>{t('Events')}</Title>
            <Text size="sm" c="dimmed" mt="xs">
              {t('The newest events of this partner. They use the partner’s defaults until they choose their own.')}
            </Text>
          </div>
          <Group gap="sm" wrap="wrap">
            <PartnerEventsOpenAll partnerId={partner.partnerId} partnerName={partner.name} eventCount={partnerEventCount} />
            {canManageEvents ? <Button component="a" href={`/admin/events/new?partnerId=${encodeURIComponent(partner.partnerId)}`}>{t('Add Event')}</Button> : null}
          </Group>
        </Group>

        {events.length === 0 ? (
          <Stack align="center" gap="sm" p="xl">
            <Text fw={700} fz="lg">{t('No events yet')}</Text>
            <Text c="dimmed" ta="center">{t('Create your first event for this partner')}</Text>
          </Stack>
        ) : (
          <Stack gap={0}>
            {events.map((event, index) => (
              <Group
                key={event._id.toString()}
                justify="space-between"
                align="flex-start"
                wrap="wrap"
                style={{ padding: '1rem 1.25rem', ...(index > 0 ? { borderTop: '1px solid var(--mantine-color-default-border)' } : {}) }}
              >
                <Stack gap={4} maw={720} style={{ minWidth: 0 }}>
                  <Link href={`/admin/events/${event._id}`}>
                    <strong>{event.name}</strong>
                  </Link>
                  {event.description ? <Text size="sm" c="dimmed">{event.description}</Text> : null}
                  <Text size="xs" c="dimmed">
                    {[
                      event.eventDate ? formatAdminDate(event.eventDate, language) : null,
                      event.location || null,
                      `${t('Frames')}: ${event.frames?.length || 0}`,
                    ].filter(Boolean).join(' · ')}
                  </Text>
                </Stack>
                <Group gap="sm" justify="flex-end">
                  {canManageEvents ? (
                    <EventStatusToggle eventId={String(event._id)} eventName={String(event.name ?? 'Event')} initialIsActive={event.isActive === true} />
                  ) : (
                    <VisibilityStatusIcon isVisible={event.isActive === true} />
                  )}
                  {canManageEvents ? <Button component="a" variant="default" href={`/admin/events/${event._id}/edit`}>{t('Edit')}</Button> : null}
                </Group>
              </Group>
            ))}
          </Stack>
        )}
      </Card>

      <StyleSections
        type="partner"
        id={id}
        brandColor={partner.defaultBrandColors?.primary}
        brandBorderColor={partner.defaultBrandColors?.secondary}
        messmassStyle={messmassStyle}
        messmassLinked={Boolean(partner.messmassPartnerId)}
        frames={partner.defaultFramesWithDetails || []}
        logos={partner.defaultLogosWithDetails || []}
      />

      <Card id="partner-gallery" p={0}>
        <div style={{ padding: '1.25rem', borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          <Title order={2}>{t('Partner Gallery')}</Title>
          <Text c="dimmed" mt="xs">{t('The photos of all events of this partner.')}</Text>
        </div>

        {shownPhotos.length === 0 ? (
          <Stack align="center" gap="sm" p="xl">
            <Text fw={700} fz="lg">{t('No photos yet')}</Text>
            <Text c="dimmed" ta="center">{t('Photos taken at this partner’s events appear here.')}</Text>
            {events.length > 0 ? <Button component="a" href={`/capture/${events[0]._id}`}>{t('Open the camera of the newest event')}</Button> : null}
          </Stack>
        ) : (
          <div style={{ columnGap: '1rem', columns: '140px 5', padding: '1.25rem' }}>
            {shownPhotos.map((submission) => (
              <PictureScope key={submission._id.toString()}>
                <WithPicture>
                  <a href={`/share/${submission._id}`} style={{ borderRadius: 16, breakInside: 'avoid', color: 'inherit', display: 'block', marginBottom: '1rem', overflow: 'hidden' }}>
                    <SafePicture
                      src={submission.previewImageUrl || submission.imageUrl || submission.finalImageUrl || ''}
                      alt={`${t('Photo by')} ${resolveDisplayName(submission.userName)}`}
                      width={1200}
                      height={1600}
                      style={{ display: 'block', width: '100%', height: 'auto' }}
                    />
                  </a>
                </WithPicture>
              </PictureScope>
            ))}
          </div>
        )}
      </Card>

      {canManagePartner ? (
        <PartnerUserAccessManager
          partnerMongoId={id}
          initialAssignments={partnerAccessAssignments.map((assignment) => ({
            accessId: assignment.accessId,
            partnerId: assignment.partnerId,
            partnerName: assignment.partnerName,
            userId: assignment.userId ?? null,
            userEmail: assignment.userEmail,
            userName: assignment.userName ?? null,
            appKey: assignment.appKey,
            role: assignment.role,
            isActive: assignment.isActive,
            createdAt: assignment.createdAt,
            updatedAt: assignment.updatedAt,
          }))}
        />
      ) : null}

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <Card>
          <Title order={3}>{t('Partner Information')}</Title>
          <Stack gap="md" mt="md">
            {facts.map((fact) => (
              <Stack key={fact.label} gap={4}>
                <Text size="xs" fw={700} c="dimmed" tt="uppercase" style={{ letterSpacing: '0.08em' }}>{fact.label}</Text>
                <div style={{ overflowWrap: 'anywhere' }}>{fact.value}</div>
              </Stack>
            ))}
          </Stack>
        </Card>

        {/* The card of the design system (`AccessSummary`) with its badge in the language of the admin. */}
        <Card withBorder radius="lg" padding="lg">
          <Stack gap="sm">
            <Group justify="space-between" align="center">
              <Title order={4}>{t('Your access')}</Title>
              <Badge color="teal" variant="light">{t('Allowed')}</Badge>
            </Group>
            <Group gap="xs">
              <Badge variant="outline">{t(canManagePartner ? 'You manage every partner' : 'You manage this partner only')}</Badge>
              <Badge variant="outline">{`${t('Events')}: ${t(eventsRoleLabel)}`}</Badge>
            </Group>
            <Text size="sm">{t('What you can do with this partner.')}</Text>
          </Stack>
        </Card>
      </SimpleGrid>

      <details>
        <summary>{t('Who may do what')}</summary>
        <div style={{ marginTop: '1rem' }}>
          <AuthorizationMatrix compact title={t('Who may do what')} description="" />
        </div>
      </details>

      {canManagePartner ? (
        <Card>
          <Title order={3} mb="md">{t('Delete this partner')}</Title>
          <DeletePartnerButton partnerId={id} partnerName={partner.name} hasEvents={partnerEventCount > 0} eventCount={partnerEventCount} />
        </Card>
      ) : null}
    </Stack>
  );
}
