'use client';

import { useEffect, useRef } from 'react';
import { useMantineColorScheme } from '@mantine/core';
import { ADMIN_THEME_COOKIE } from '@/lib/gds/admin-theme';

const YEAR = 60 * 60 * 24 * 365;

function readTheme(): 'light' | 'dark' | null {
  const value = document.cookie.match(new RegExp(`(?:^|; )${ADMIN_THEME_COOKIE}=(light|dark)`))?.[1];
  return value === 'light' || value === 'dark' ? value : null;
}

/**
 * The light or dark choice of the admin is kept in this browser (review P-18). It is a cookie, not local storage, so the server already draws the
 * page in the right theme and nothing flashes (app/layout.tsx); its path is `/admin`, so the user pages never see it.
 */
export function useRememberedTheme() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const restored = useRef(false);
  useEffect(() => {
    const saved = readTheme();
    if (!restored.current) {
      restored.current = true;
      if (saved && saved !== colorScheme) setColorScheme(saved);
      return;
    }
    if (colorScheme !== 'auto' && saved !== colorScheme) document.cookie = `${ADMIN_THEME_COOKIE}=${colorScheme}; path=/admin; max-age=${YEAR}; samesite=lax`;
  }, [colorScheme, setColorScheme]);
}
