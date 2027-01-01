'use client';

import {
  SemanticButton as GdsSemanticButton,
  type SemanticButtonProps,
} from '@sovereignsquad/gds-core/client';
import { cameraAdminVocabularyPacks } from '@/lib/gds/camera-admin-vocabulary';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { ADMIN_HUNGARIAN } from '@/lib/i18n/admin-hu';
import { adminOperationText } from '@/lib/i18n/admin-operations';
import { uiLanguageDirection } from '@/lib/i18n/locale-negotiation';
import { resolveButtonVariant } from '@/lib/gds/button-variant';

export default function CameraSemanticButton({
  vocabularyPacks,
  ...rest
}: SemanticButtonProps) {
  const props = resolveButtonVariant(rest.variant === undefined && rest.action === 'delete' ? { ...rest, variant: 'danger' } : rest);
  const language = useUiLanguage();
  const direction = uiLanguageDirection(language);
  const label = (source: string) => {
    const translated = adminOperationText(source, language);
    return translated === source && language === 'hu' ? ADMIN_HUNGARIAN[source] ?? source : translated;
  };
  const sourceVocabulary = [
    ...cameraAdminVocabularyPacks,
    ...(vocabularyPacks ?? []),
  ];
  const actionTranslation = sourceVocabulary.some((pack) => {
    const action = (pack.actions as Record<string, { defaultMessage: string }>)[props.action];
    return action !== undefined && label(action.defaultMessage) !== action.defaultMessage;
  });
  const localizedVocabulary = sourceVocabulary.map((pack) => ({
      ...pack,
      actions: Object.fromEntries(Object.entries(pack.actions).map(([id, action]) => [
        id,
        { ...action, defaultMessage: label(action.defaultMessage) },
      ])),
    }));
  return (
    <GdsSemanticButton
      vocabularyPacks={localizedVocabulary}
      {...props}
      lang={actionTranslation ? language : props.lang}
      dir={actionTranslation ? direction : props.dir}
    >
      {props.children}
    </GdsSemanticButton>
  );
}
