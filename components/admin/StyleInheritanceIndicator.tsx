'use client';

/**
 * Style Inheritance Indicator Component
 *
 * Shows inheritance status with emoji indicators and provides a reset action.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SemanticButton, useGdsConfirm } from '@sovereignsquad/gds-core/client';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import { notifyAdminError } from '@/components/admin/notify';
import CameraSemanticButton from '@/components/gds/CameraSemanticButton';

interface StyleInheritanceIndicatorProps {
  styleField: 'brandColors' | 'frames' | 'logos';
  isOverridden: boolean;
  eventId: string;
  partnerName: string;
  /** Brand colours: the event has no colours of its own, so it follows the messmass style (camera#380). */
  followsMessmass?: boolean;
  /** Brand colours: some colour is stored on the event (its own, or the default of its partner). */
  hasOwnValue?: boolean;
}

export default function StyleInheritanceIndicator({
  styleField,
  isOverridden,
  eventId,
  partnerName,
  followsMessmass = false,
}: StyleInheritanceIndicatorProps) {
  const router = useRouter();
  const language = useUiLanguage();
  const t = (source: string, values?: { partner: string; field?: string }) => adminPageText(source, language, values);
  const [isResetting, setIsResetting] = useState(false);
  const { confirm } = useGdsConfirm();

  const fieldNames = {
    brandColors: 'Brand Colors',
    frames: 'Assigned Frames',
    logos: 'Event Logos',
  };

  function getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Failed to reset style';
  }

  const handleReset = async () => {
    const confirmed = await confirm({
      title: t(styleField === 'brandColors' ? 'Use the default colours' : 'Reset style inheritance'),
      message:
        styleField === 'brandColors'
          ? t('Remove the colours of this event? It will use the default colours of {partner}, or the colours of its messmass style when {partner} has none.', { partner: partnerName })
          : t("Reset {field} to {partner}'s default?", { field: t(fieldNames[styleField]), partner: partnerName }),
      confirmAction: 'reset',
    });
    if (!confirmed) {
      return;
    }

    setIsResetting(true);
    try {
      const response = await fetch(`/api/events/${eventId}/reset-style`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ styleField }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to reset style');
      }

      router.refresh();
    } catch (error: unknown) {
      notifyAdminError({ title: t('Reset failed'), message: t(getErrorMessage(error)) });
    } finally {
      setIsResetting(false);
    }
  };

  const source = isOverridden ? t('Custom') : followsMessmass && styleField === 'brandColors' ? t('From messmass') : t('From {partner}', { partner: partnerName });
  return (
    <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: 'var(--mantine-spacing-xs)' }}>
      <span title={source}>{isOverridden ? '🔴' : '🟢'}</span>
      <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: 'var(--mantine-font-size-xs)' }}>{source}</span>
      {isOverridden && styleField === 'brandColors' ? (
        <CameraSemanticButton action="style-sections:use-default-colours" size="xs" onClick={() => void handleReset()} loading={isResetting}>
          Use the default colours
        </CameraSemanticButton>
      ) : null}
      {isOverridden && styleField !== 'brandColors' ? (
        <SemanticButton action="reset" size="xs" onClick={() => void handleReset()} loading={isResetting}>
          {t(isResetting ? 'Resetting...' : 'Reset to Partner Default')}
        </SemanticButton>
      ) : null}
    </div>
  );
}
