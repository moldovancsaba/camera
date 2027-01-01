'use client';

import { GdsStack, SectionPanel } from '@sovereignsquad/gds-core/client';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import FrameBackfillConsole from '@/components/admin/FrameBackfillConsole';
import PhotoVettingRolloutConsole from '@/components/admin/PhotoVettingRolloutConsole';
import WelcomeScreenBackfillCard from '@/components/admin/WelcomeScreenBackfillCard';
import ScreenPicturesCard from '@/components/admin/ScreenPicturesCard';
import MediaHealthCard from '@/components/admin/MediaHealthCard';
import ImageSafetyCard from '@/components/admin/ImageSafetyCard';

/** Client-side composition for the GDS controls on the global maintenance page. */
export default function ServiceTools() {
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  return (
    <GdsStack gap="lg">
      <SectionPanel title={t('Backfills and rollouts')} description={t('Use these tools only when an existing record set needs a deliberate, reviewable update.')}>
        <GdsStack gap="lg">
          <section id="generated-frame-rollout" aria-labelledby="generated-frame-rollout-title" style={{ scrollMarginTop: '1.5rem' }}>
            <h3 id="generated-frame-rollout-title">{t('Generated default frame rollout')}</h3>
            <p>{t('Count first and read the result, then give or redraw the frames of existing events.')}</p>
            <FrameBackfillConsole />
          </section>
          <section id="photo-vetting-rollout" aria-labelledby="photo-vetting-rollout-title" style={{ scrollMarginTop: '1.5rem' }}>
            <h3 id="photo-vetting-rollout-title">{t('Photo vetting rollout')}</h3>
            <p>{t('Review the affected events before enabling vetting across events that do not already have it.')}</p>
            <PhotoVettingRolloutConsole />
          </section>
          <section id="welcome-screen-backfill" aria-labelledby="welcome-screen-backfill-title" style={{ scrollMarginTop: '1.5rem' }}>
            <h3 id="welcome-screen-backfill-title">{t('Welcome screens of existing events')}</h3>
            <p>{t('Choose the existing events to update after you have counted them.')}</p>
            <WelcomeScreenBackfillCard />
          </section>
          <section id="screen-picture-backfill" aria-labelledby="screen-picture-backfill-title" style={{ scrollMarginTop: '1.5rem' }}>
            <h3 id="screen-picture-backfill-title">{t('Pictures in the size of the screen')}</h3>
            <p>{t('Create missing display-sized copies for photos already stored on slideshow events.')}</p>
            <ScreenPicturesCard />
          </section>
        </GdsStack>
      </SectionPanel>

      <SectionPanel title={t('Media health and storage')} description={t('Check stored media and repair missing copies without deleting source files.')}>
        <GdsStack gap="lg">
          <MediaHealthCard />
          <ImageSafetyCard />
        </GdsStack>
      </SectionPanel>
    </GdsStack>
  );
}
