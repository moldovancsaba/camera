'use client';

import Link from 'next/link';
import { ArticleShell } from '@sovereignsquad/gds-core/client';
import { Box, Button } from '@/components/gds/PublicPrimitives';
import LegalText from '@/components/public/LegalText';
import { useT } from '@/components/i18n/UiLanguageProvider';
import PublicShell from '@/components/public/PublicPageShell';

interface LandingLegalDocumentProps {
  slug: string;
  eventName: string;
  title: string;
  body: string;
}

export default function LandingLegalDocument({
  slug,
  eventName,
  title,
  body,
}: LandingLegalDocumentProps) {
  const { t } = useT();
  return (
    <PublicShell size="lg">
      <ArticleShell
        eyebrow={eventName}
        title={title}
        meta={
          <Button component={Link} href={`/landing/${slug}`} variant="default" mih={44}>
            {t('common.back')}
          </Button>
        }
      >
        <Box fz="sm" style={{ lineHeight: 1.8, overflowWrap: 'anywhere' }}>
          <LegalText text={body} />
        </Box>
      </ArticleShell>
    </PublicShell>
  );
}
