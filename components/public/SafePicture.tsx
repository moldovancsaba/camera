'use client';

/**
 * A picture that cannot be shown is hidden, never shown as an error (CLAUDE.md section 9). The server leaves out what it knows to be gone; these parts cover what
 * only the browser sees: an address that fails to load, and the "not found" stand-in some hosts send like a photo (lib/media/placeholder.ts).
 *
 * `PictureScope` is one picture with everything that belongs to it, `SafePicture` the picture in it, and `WithPicture` a part that makes sense only while the
 * picture shows (the fallback takes its place, nothing by default). `PictureGallery` counts the scopes in it and shows `empty` when none is left.
 */

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import Image, { type ImageProps } from 'next/image';
import { isMissingImagePlaceholder } from '@/lib/media/placeholder';
import { useT } from '@/components/i18n/UiLanguageProvider';
import { Text } from '@/components/gds/PublicPrimitives';

const GalleryContext = createContext<() => void>(() => undefined);
const PictureContext = createContext<{ broken: boolean; markBroken: () => void }>({ broken: false, markBroken: () => undefined });

export function PictureGallery({ total, showCount = false, empty, children }: { total: number; showCount?: boolean; empty: ReactNode; children: ReactNode }) {
  const { t } = useT();
  const [hidden, setHidden] = useState(0);
  const hideOne = useCallback(() => setHidden((count) => count + 1), []);
  const shown = total - hidden;
  if (shown <= 0) return <>{empty}</>;
  return (
    <GalleryContext.Provider value={hideOne}>
      {showCount ? <Text size="sm" c="dimmed">{t('common.gallery.count', { count: shown })}</Text> : null}
      {children}
    </GalleryContext.Provider>
  );
}

export function PictureScope({ children }: { children: ReactNode }) {
  const hideInGallery = useContext(GalleryContext);
  const [broken, setBroken] = useState(false);
  const reported = useRef(false);
  // The same function for the life of the scope: next/image loads the picture again when its `onError` changes.
  const markBroken = useCallback(() => {
    if (reported.current) return;
    reported.current = true;
    setBroken(true);
    hideInGallery();
  }, [hideInGallery]);
  return <PictureContext.Provider value={{ broken, markBroken }}>{children}</PictureContext.Provider>;
}

export function WithPicture({ fallback = null, children }: { fallback?: ReactNode; children: ReactNode }) {
  return <>{useContext(PictureContext).broken ? fallback : children}</>;
}

export function SafePicture({ alt, ...props }: Omit<ImageProps, 'src' | 'onLoad' | 'onError'> & { src: string }) {
  const { broken, markBroken } = useContext(PictureContext);
  if (broken) return null;
  return (
    <Image
      {...props}
      alt={alt}
      unoptimized
      onError={markBroken}
      onLoad={(event) => {
        const { naturalWidth, naturalHeight } = event.currentTarget;
        if (isMissingImagePlaceholder(props.src, naturalWidth, naturalHeight)) markBroken();
      }}
    />
  );
}
