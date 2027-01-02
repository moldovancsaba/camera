'use client';

import {
  GdsConfirmProvider,
  GdsNotificationProvider,
  GdsTelemetryProvider,
  OverlayManagerProvider,
} from '@sovereignsquad/gds-core/client';
import { GdsProvider } from '@sovereignsquad/gds-theme/client';
import { useMemo } from 'react';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminOperationText } from '@/lib/i18n/admin-operations';

/** The buttons of the design system's question window have no text of ours: their words go through the provider's messages. */
const QUESTION_ACTIONS = { 'gds.action.cancel': 'Cancel', 'gds.action.confirm': 'Confirm', 'gds.action.delete': 'Delete', 'gds.action.reset': 'Reset' };

/**
 * There is no `GdsToastProvider` on purpose (issue 229): `useGdsToasts()` drew nothing because no `GdsNotificationCenter` is mounted. Notices go
 * through `showGdsNotification` (Mantine's host, mounted by `GdsProvider`): `components/admin/notify.ts` for the admin, `components/capture/notify.ts`
 * for the user's capture pages. `components/admin/notify.test.ts` fails if `useGdsToasts` comes back.
 */
export default function CameraGdsProvider({
  children,
  theme = 'light',
}: {
  children: React.ReactNode;
  theme?: 'light' | 'dark';
}) {
  const language = useUiLanguage();
  const messages = useMemo(
    () => Object.fromEntries(Object.entries(QUESTION_ACTIONS).map(([id, text]) => [id, adminOperationText(text, language)])),
    [language],
  );
  return (
    <GdsProvider
      messages={messages}
      defaultColorScheme={theme}
      cssVariablesSelector=":root"
      applyDocumentColorScheme
    >
      <GdsTelemetryProvider>
        <GdsNotificationProvider>
          <OverlayManagerProvider>
            <GdsConfirmProvider>{children}</GdsConfirmProvider>
          </OverlayManagerProvider>
        </GdsNotificationProvider>
      </GdsTelemetryProvider>
    </GdsProvider>
  );
}
