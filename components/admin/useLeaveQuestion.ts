'use client';

import { useEffect, useRef } from 'react';
import { useGdsConfirm } from '@sovereignsquad/gds-core/client';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';

/** Marks the extra history entry that stands on the page while something is unsaved. */
const MARK = 'cameraUnsaved';
const onMark = () => Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);

/**
 * Asks before unsaved work is left: a link of the admin and the browser's Back button ask in our own question, closing or reloading the tab in the browser's.
 * The App Router cannot stop a Back, so while something is unsaved the page has a second history entry of its own: Back first lands on the same page, and there we ask.
 */
export function useLeaveQuestion(dirty: boolean) {
  const { confirm } = useGdsConfirm();
  const language = useUiLanguage();
  // A ref, not a variable of the effect: the effect runs again while the question is open.
  const leaving = useRef(false);

  useEffect(() => {
    if (dirty && !onMark()) {
      // Both entries are the same page, so the browser must not scroll when it goes from one to the other.
      window.history.scrollRestoration = 'manual';
      window.history.pushState({ [MARK]: true }, '');
    } else if (!dirty && onMark()) {
      // Saved or discarded: the extra entry goes, so one Back leaves the page again.
      window.addEventListener('popstate', () => (window.history.scrollRestoration = 'auto'), { once: true });
      window.history.back();
    }
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return undefined;
    const ask = () =>
      confirm({
        title: adminPageText('Leave without saving?', language),
        message: adminPageText('What you changed here is not saved yet and will be lost.', language),
        danger: true,
        confirmAction: 'confirm',
      });
    const onUnload = (event: BeforeUnloadEvent) => {
      if (leaving.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const onBack = () => {
      if (leaving.current || onMark()) return;
      window.history.pushState({ [MARK]: true }, '');
      void ask().then((confirmed) => {
        if (!confirmed) return;
        leaving.current = true;
        window.history.go(-2);
        // Nothing before this page to go back to: it stays open, and so does the protection.
        window.setTimeout(() => (leaving.current = false), 1000);
      });
    };
    const onClick = (event: MouseEvent) => {
      if (leaving.current || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || link.hasAttribute('download') || link.getAttribute('href')?.startsWith('#')) return;
      event.preventDefault();
      event.stopPropagation();
      const { href } = link;
      void ask().then((confirmed) => {
        if (!confirmed) return;
        leaving.current = true;
        // A full load of the address: the link itself may be gone by now, such as in the phone menu that closed. It takes the place of the extra entry.
        window.location.replace(href);
      });
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('popstate', onBack);
    // On the window in the capture phase: before React and the router see the click.
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('popstate', onBack);
      window.removeEventListener('click', onClick, true);
    };
  }, [dirty, confirm, language]);
}
