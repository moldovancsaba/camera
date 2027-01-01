'use client';

import {
  AdminResourceEmptyState,
  type AdminResourceAction,
  type AdminResourceRecord,
} from '@sovereignsquad/gds-admin/client';
import EventPicture from '@/components/admin/EventPicture';
import { ResourceListGrid } from '@/components/gds/ResourceListGrid';

export interface SerializedSubmissionRow {
  id: string;
  imageUrl: string;
  previewImageUrl?: string | null;
  userName: string;
  userEmail: string;
  frameName?: string | null;
  createdAtLabel: string;
  playCount?: number;
  partnerAdminId?: string | null;
  partnerName?: string | null;
  eventAdminId?: string | null;
  eventName?: string | null;
  /** Set for photos of vetted events that are not approved yet (camera#270). */
  reviewStatus?: 'pending_review' | 'rejected' | null;
}

function isLegacyGuestName(value: string): boolean {
  return value.trim().toLowerCase() === 'event guest';
}

function resolveDisplayName(userName: string | null | undefined): string {
  // Defensive: some submission docs (e.g. anonymous/legacy or worker-created rows)
  // have no userName, so guard before calling string methods to avoid an RSC
  // render crash on the admin submissions page.
  const normalized = (userName ?? '').trim();
  return normalized && !isLegacyGuestName(normalized) ? normalized : 'User';
}

export default function SubmissionsInventoryList({
  submissions,
}: {
  submissions: SerializedSubmissionRow[];
  totalCount: number;
}) {
  const records: Array<AdminResourceRecord & SerializedSubmissionRow> = submissions.map((submission) => {
    const displayName = resolveDisplayName(submission.userName);
    return {
      ...submission,
      id: submission.id,
      title: displayName,
      description: submission.eventName || submission.partnerName || submission.frameName || 'Gallery item',
      metadata: [
        { label: 'Email', value: submission.userEmail },
        { label: 'Frame', value: submission.frameName || 'frameless' },
        { label: 'Created', value: submission.createdAtLabel },
        submission.reviewStatus ? { label: 'Review', value: submission.reviewStatus === 'rejected' ? 'Rejected' : 'Waiting for approval' } : null,
        submission.partnerName ? { label: 'Partner', value: submission.partnerName } : null,
        submission.eventName ? { label: 'Event', value: submission.eventName } : null,
        typeof submission.playCount === 'number' && submission.playCount > 0
          ? { label: 'Slideshow plays', value: String(submission.playCount) }
          : null,
      ].filter((item): item is { label: string; value: string } => Boolean(item)),
    };
  });
  // The photo opens with Preview below; Download stays a quiet button beside it.
  const actions: Array<AdminResourceAction<AdminResourceRecord & SerializedSubmissionRow>> = [
    {
      id: 'download',
      label: 'Download',
      kind: 'icon',
      onSelect: (submission) => {
        // A photo that is waiting has no picture yet (camera#270).
        if (!submission.imageUrl) return;
        window.open(submission.imageUrl, '_blank', 'noopener,noreferrer');
      },
    },
  ];

  if (submissions.length === 0) {
    return (
      <AdminResourceEmptyState
          title="No gallery items yet"
          description="Waiting for users to create their first photos!"
        />
    );
  }

  return (
    <ResourceListGrid
      records={records}
      actions={actions}
      renderMedia={(submission) => (
        <EventPicture
          src={submission.previewImageUrl || submission.imageUrl}
          alt={`Photo by ${submission.title}`}
          width={600}
          height={400}
          style={{ aspectRatio: '3 / 2', height: 'auto', objectFit: 'contain', width: '100%' }}
        />
      )}
      onPreview={(submission) => {
        window.location.href = `/share/${submission.id}`;
      }}
    />
  );
}
