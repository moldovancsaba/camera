'use client';

import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import SemanticButton from '@/components/gds/CameraSemanticButton';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGdsConfirm } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import { notifyAdminError } from '@/components/admin/notify';

interface DeletePartnerButtonProps {
  partnerId: string;
  partnerName: string;
  hasEvents: boolean;
  eventCount?: number;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Failed to delete partner';
}

export default function DeletePartnerButton({
  partnerId,
  partnerName,
  hasEvents,
  eventCount = 0,
}: DeletePartnerButtonProps) {
  const router = useRouter();
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { confirmDestructive } = useGdsConfirm();

  const handleDelete = async () => {
    setIsDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/partners/${partnerId}`, { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to delete partner');
      }

      router.push('/admin/partners');
      router.refresh();
    } catch (deleteError) {
      const message = getErrorMessage(deleteError);
      setError(message);
      notifyAdminError({ title: 'Delete failed', message });
      setIsDeleting(false);
    }
  };

  if (hasEvents) {
    return (
      <InlineAlert
        severity="warning"
        title={t("Cannot delete")}
        message={`${t('This partner still has events. Delete them first.')} (${eventCount})`}
      />
    );
  }

  const confirmDelete = async () => {
    const confirmed = await confirmDestructive({
      title: t('Delete partner'),
      message: t('The partner disappears from every list. A global admin can restore it at the bottom of the Partners page.'),
      targetName: partnerName,
    });
    if (confirmed) {
      void handleDelete();
    }
  };

  return (
    <>
      {error ? (
        <InlineAlert severity="error" title={t("Error")} message={t(error)} />
      ) : null}
      <SemanticButton
        action="partners:delete"
        variant="danger"
        loading={isDeleting}
        disabled={isDeleting}
        onClick={() => void confirmDelete()}
      >
        {t("Delete Partner")}
      </SemanticButton>
    </>
  );
}
