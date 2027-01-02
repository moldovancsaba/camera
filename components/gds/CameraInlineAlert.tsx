'use client';

import type { ComponentProps } from 'react';
import { InlineAlert as GdsInlineAlert } from '@sovereignsquad/gds-core/client';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminMessageText } from '@/lib/i18n/admin-errors';

/** The design system's alert with its texts in the language of the admin, error details from the server included; a text we do not know stays as it is (review finding P-15). */
export default function CameraInlineAlert(props: ComponentProps<typeof GdsInlineAlert>) {
  const language = useUiLanguage();
  return (
    <GdsInlineAlert
      {...props}
      title={adminMessageText(props.title, language)}
      message={typeof props.message === 'string' ? adminMessageText(props.message, language) : props.message}
    />
  );
}
