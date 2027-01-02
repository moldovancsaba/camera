'use client';

import SemanticButton from '@/components/gds/CameraSemanticButton';
/**
 * Slideshow Manager Component
 *
 * Client component for managing event slideshows from admin event detail page.
 */

import { useState } from 'react';
import { canonicalPublicOrigin } from '@/lib/site-hosts';
import Link from 'next/link';
import { IconCopy, IconExternalLink, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { EmptyState, LabelTag } from '@sovereignsquad/gds-core/client';
import WelcomeScreenCard from '@/components/admin/WelcomeScreenCard';
import DefaultStageCard from '@/components/admin/DefaultStageCard';
import VisibilityStatusIcon from '@/components/gds/VisibilityStatusIcon';
import { formatAdminDate } from '@/lib/gds/serialize-admin-rows';
import { useAdminText } from '@/components/i18n/useAdminText';

interface Slideshow {
  _id: string;
  slideshowId: string;
  name: string;
  isActive: boolean;
  /** The slideshow the welcome page screen and the giant screen start from (camera#327). */
  isDefault?: boolean;
  inheritedFromLevel?: 'global' | 'partner';
  inheritedFromPartnerId?: string;
  createdAt: string;
  bufferSize?: number;
  transitionDurationMs?: number;
  fadeDurationMs?: number;
  refreshStrategy?: 'continuous' | 'batch';
  playMode?: 'once' | 'loop';
  orderMode?: 'fixed' | 'random';
  backgroundPrimaryColor?: string;
  backgroundAccentColor?: string;
  backgroundImageUrl?: string | null;
  viewportScale?: 'fit' | 'fill';
  stageAspect?: number | null;
}

interface Props {
  eventId: string;
  initialSlideshows: Slideshow[];
  inheritedDefaultAvailable?: boolean;
  inheritedDefaultLabel?: string;
  /** The picture of the welcome page screen drawn from the default slideshow, when the event has one. */
  welcomeScreen?: { url: string; generatedAt: string } | null;
}

export default function SlideshowManager({ eventId, initialSlideshows, inheritedDefaultAvailable = false, inheritedDefaultLabel = 'Use parent default', welcomeScreen = null }: Props) {
  const [slideshows, setSlideshows] = useState<Slideshow[]>(initialSlideshows);
  const { language, t } = useAdminText();

  const handleDeleteSlideshow = async (slideshowId: string) => {
    if (!confirm(t('Delete this slideshow?'))) return;

    try {
      const response = await fetch(`/api/slideshows?id=${slideshowId}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        setSlideshows(slideshows.filter((slideshow) => slideshow._id !== slideshowId));
      } else {
        alert(t('Failed to delete slideshow'));
      }
    } catch {
      alert(t('Failed to delete slideshow'));
    }
  };

  const [busy, setBusy] = useState(false);
  const hasDefault = slideshows.some((slideshow) => slideshow.isDefault);
  const hasInheritedDefault = slideshows.some((slideshow) => slideshow.isDefault && (slideshow.inheritedFromLevel || slideshow.inheritedFromPartnerId));

  // One call to the default-slideshow route, then a reload so the list shows what the server holds (a new one has its picture and link).
  const callDefault = async (method: 'POST' | 'PUT', body?: object) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/events/${eventId}/default-slideshow`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error || `Request failed (${response.status})`);
      window.location.reload();
    } catch (error) {
      alert(t(error instanceof Error ? error.message : 'The default slideshow could not be changed'));
      setBusy(false);
    }
  };

  // Asks every open copy of the screen to reload at its next slide (the player sees the request in its next playlist answer, camera#476).
  const reloadScreen = async (slideshowId: string) => {
    if (!confirm(t('Reload every open copy of this screen? Each reloads at its next picture and restarts in a moment.'))) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/slideshows/${slideshowId}/reload`, { method: 'POST' });
      if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error || `Request failed (${response.status})`);
      alert(t('Asked. The screen reloads at its next picture, a few seconds from now.'));
    } catch (error) {
      alert(t(error instanceof Error ? error.message : 'The screen could not be asked to reload'));
    }
    setBusy(false);
  };

  const copySlideshowUrl = (slideshowId: string) => {
    const url = `${canonicalPublicOrigin(window.location.origin, 'camera.messmass.com')}/slideshow/${slideshowId}`;
    navigator.clipboard.writeText(url);
    alert(t('Slideshow URL copied to clipboard!'));
  };

  return (
    <section id="slideshows" style={{ background: 'var(--mantine-color-body)', border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', overflow: 'hidden' }}>
      <div style={{ alignItems: 'flex-start', borderBottom: '1px solid var(--mantine-color-default-border)', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between', padding: '1.5rem' }}>
        <div>
          <h2 style={{ margin: 0 }}>{t('Event Slideshows')}</h2>
          <p style={{ color: 'var(--mantine-color-dimmed)', margin: '0.5rem 0 0' }}>
            {t('Display submissions on screens during the event')}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          {hasDefault ? null : (
            <SemanticButton action="slideshows:create-default" variant="secondary" loading={busy} disabled={busy} onClick={() => void callDefault('POST')}>
              Create the default slideshow
            </SemanticButton>
          )}
          {inheritedDefaultAvailable && !hasInheritedDefault ? (
            <SemanticButton action="slideshows:inherit-parent-default" variant="secondary" loading={busy} disabled={busy} onClick={() => void callDefault('POST', { inheritParentDefault: true })}>
              {t(inheritedDefaultLabel)}
            </SemanticButton>
          ) : null}
          <Link href={`/admin/events/${eventId}/slideshows/new`} style={{ textDecoration: 'none' }}>
            <SemanticButton action="slideshows:create" leftSection={<IconPlus size={16} />}>
              {t('New Slideshow')}
            </SemanticButton>
          </Link>
        </div>
      </div>

      <WelcomeScreenCard eventId={eventId} initial={welcomeScreen} />
      <DefaultStageCard eventId={eventId} />

      {slideshows.length === 0 ? (
        <div style={{ padding: '1.5rem' }}>
          <EmptyState
            title={t('No slideshows yet')}
            description={t('Create a slideshow to display event photos on screens with smart playlist rotation.')}
          />
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', padding: '1.5rem' }}>
          {slideshows.map((slideshow) => (
            <article key={slideshow._id} style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', display: 'grid', gap: '1rem', padding: '1rem' }}>
              <div style={{ alignItems: 'flex-start', display: 'flex', gap: '0.75rem', justifyContent: 'space-between' }}>
                <div>
                  <strong>{slideshow.name}</strong>
                  <div style={{ marginTop: '0.25rem' }}>
                    <VisibilityStatusIcon isVisible={slideshow.isActive} />
                    {slideshow.isDefault ? <LabelTag tone="info" label={t('Default')} /> : null}
                    {slideshow.isDefault && (slideshow.inheritedFromLevel || slideshow.inheritedFromPartnerId)
                      ? <LabelTag tone="success" label={t(slideshow.inheritedFromLevel === 'global' ? 'Global default' : 'Partner default')} />
                      : null}
                  </div>
                </div>
                <SemanticButton
                  action="slideshows:delete"
                  variant="danger"
                  size="xs"
                  disabled={slideshow.isDefault}
                  title={slideshow.isDefault ? t('Make another slideshow the default first') : undefined}
                  onClick={() => void handleDeleteSlideshow(slideshow._id)}
                  aria-label={t('Delete')}
                >
                  <IconTrash size={16} />
                </SemanticButton>
              </div>

              <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.75rem', margin: 0 }}>
                {t('Created {date}', { date: formatAdminDate(slideshow.createdAt, language) })}
              </p>

              <div style={{ display: 'grid', gap: '0.5rem' }}>
                <Link href={`/admin/events/${eventId}/slideshows/${slideshow._id}`} style={{ textDecoration: 'none' }}>
                  <SemanticButton action="slideshows:edit" fullWidth leftSection={<IconPencil size={16} />}>
                    {t('Edit slideshow')}
                  </SemanticButton>
                </Link>
                <Link href={`/slideshow/${slideshow.slideshowId}`} target="_blank" style={{ textDecoration: 'none' }}>
                  <SemanticButton action="slideshows:open" fullWidth variant="secondary" leftSection={<IconExternalLink size={16} />}>
                    {t('Open Slideshow')}
                  </SemanticButton>
                </Link>
                <SemanticButton
                  action="slideshows:copy-url"
                  fullWidth
                  variant="secondary"
                  size="xs"
                  leftSection={<IconCopy size={14} />}
                  onClick={() => copySlideshowUrl(slideshow.slideshowId)}
                >
                  {t('Copy public URL')}
                </SemanticButton>
                <SemanticButton action="slideshows:reload-screen" fullWidth variant="secondary" size="xs" disabled={busy} title={t('Reloads every open copy of this screen at its next picture; a screen also reloads itself every 3 hours')} onClick={() => void reloadScreen(slideshow.slideshowId)}>
                  Reload the screen
                </SemanticButton>
                {slideshow.isDefault ? null : (
                  <SemanticButton action="slideshows:make-default" fullWidth variant="secondary" size="xs" disabled={busy} onClick={() => void callDefault('PUT', { slideshowId: slideshow.slideshowId })}>
                    Make default
                  </SemanticButton>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
