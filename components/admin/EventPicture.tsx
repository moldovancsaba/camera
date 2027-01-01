'use client';

import { useState } from 'react';
import Image, { type ImageProps } from 'next/image';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminOperationText } from '@/lib/i18n/admin-operations';
import { isMissingImagePlaceholder } from '@/lib/media/placeholder';

interface EventPictureProps extends Omit<ImageProps, 'src' | 'alt' | 'onError' | 'onLoad' | 'unoptimized'> {
  src: string | null | undefined;
  alt: string;
  /** Shown instead of a picture that is missing or does not load. */
  missingText?: string;
  fallbackClassName?: string;
}

/** A picture on the event pages that says so in a few words when it cannot load, never the browser's broken-picture sign (owner rule, CLAUDE.md section 9). */
export default function EventPicture({ src, alt, missingText = 'No photo available', fallbackClassName, style, ...image }: EventPictureProps) {
  const language = useUiLanguage();
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) {
    return (
      <span className={fallbackClassName} style={fallbackClassName ? undefined : { color: 'var(--mantine-color-dimmed)', display: 'grid', fontSize: '0.8125rem', minHeight: '6rem', padding: '0.5rem', placeItems: 'center', textAlign: 'center' }} data-picture-missing>
        {adminOperationText(missingText, language)}
      </span>
    );
  }
  return (
    <Image
      {...image}
      src={src}
      alt={alt}
      unoptimized
      style={style}
      onError={() => setFailed(src)}
      onLoad={(event) => {
        if (isMissingImagePlaceholder(src, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)) setFailed(src);
      }}
    />
  );
}
