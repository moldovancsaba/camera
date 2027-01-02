'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGdsConfirm } from '@sovereignsquad/gds-core/client';
import SemanticButton from '@/components/gds/CameraSemanticButton';
import { notifyAdminError } from '@/components/admin/notify';
import { useAdminText } from '@/components/i18n/useAdminText';

interface DeleteEventButtonProps {
  eventId: string;
  eventName: string;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Failed to delete event';
}

export default function DeleteEventButton({ eventId, eventName }: DeleteEventButtonProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const { t } = useAdminText();
  const router = useRouter();
  const { confirmDestructive } = useGdsConfirm();

  const handleDelete = async () => {
    setIsDeleting(true);

    try {
      const response = await fetch(`/api/events/${eventId}`, { method: 'DELETE' });
      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete event');
      }

      router.push('/admin/events');
      router.refresh();
    } catch (error: unknown) {
      notifyAdminError({
        title: 'Delete failed',
        message: getErrorMessage(error),
      });
      setIsDeleting(false);
    }
  };

  const confirmDelete = async () => {
    const confirmed = await confirmDestructive({
      title: t('Delete event'),
      message: t('The event disappears from every list and its pages stop working for users. Photos, slideshows and links are kept. A global admin can restore it at the bottom of the Events page.'),
      targetName: eventName,
    });
    if (confirmed) {
      void handleDelete();
    }
  };

  return (
    <SemanticButton
      action="delete"
      variant="danger"
      disabled={isDeleting}
      loading={isDeleting}
      onClick={() => void confirmDelete()}
    >
      Delete Event
    </SemanticButton>
  );
}
