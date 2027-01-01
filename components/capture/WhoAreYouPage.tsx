'use client';

/**
 * Who Are You Page Component
 *
 * Collects user information (name and email) before photo capture
 * Part of the custom event page flow system
 *
 * Why this component:
 * - GDPR-compliant data collection with user consent
 * - Validates required fields before allowing progression
 * - Stores data in submission for audit trail
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { loginOptions } from '@/lib/events/identity-page';
import { useT } from '@/components/i18n/UiLanguageProvider';
import SocialLoginButtons from '@/components/auth/SocialLoginButtons';
import CaptureStageShell from '@/components/capture/CaptureStageShell';
import { Anchor, Box, Button, Checkbox, Divider, Group, Stack, TextInput, Title } from '@mantine/core';
import type { SentencePart } from '@/lib/events/acceptance';
import {
  CAMERA_DEFAULT_BRAND_COLOR,
} from '@/lib/gds/tokens/colors';
import { DEFAULT_EVENT_BUTTON_SIZE, type EventButtonSize } from '@/lib/events/visual-settings';
import { journey } from '@/lib/journey/client';

export interface WhoAreYouPageConfig {
  title: string;
  description: string;
  nameLabel: string;
  emailLabel: string;
  buttonText: string;
  namePlaceholder?: string;
  emailPlaceholder?: string;
  enableSSOLogin?: boolean;
  enablePseudoReg?: boolean;
  ssoButtonText?: string;
  pseudoFormTitle?: string;
}

export interface WhoAreYouPageData {
  name: string;
  email: string;
}

/**
 * The consent page shown as one checkbox with one sentence on this page (issue 523; client feedback 2026-10-09). Everything on the page is off until it is ticked. The page that owns the
 * flow records the acceptance when it is given (a sign-in leaves the page), so the box only reports the tick. Required is the standard; an event that made it optional (issue 558) has a page that works
 * without the tick and marks the sentence "(optional)".
 */
export interface WhoAreYouAcceptance {
  sentence: SentencePart[];
  /** False when the event made the acceptance optional: nothing waits for the tick. Missing or true: everything waits for it, as it always did. */
  required?: boolean;
  /** Ticked already (the user came back to this page after accepting). */
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** The marketing choice stays independent of the required legal acceptance and never locks login. */
export interface WhoAreYouMarketingOptIn {
  text: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export interface WhoAreYouPageProps {
  config: WhoAreYouPageConfig;
  /** Existing guest contact carried into a later photo's contact step. */
  initialData?: Partial<WhoAreYouPageData>;
  /** Present when the event shows its acceptance here instead of on a page of its own. */
  acceptance?: WhoAreYouAcceptance;
  marketingOptIn?: WhoAreYouMarketingOptIn;
  onNext: (data: WhoAreYouPageData) => void | Promise<void>;
  /** What is typed so far, so that coming back to this page with Back shows it again. */
  onEdit?: (data: WhoAreYouPageData) => void;
  /** Save what the guest has typed after leaving either field; the final button still validates the complete address. */
  onDraftChange?: (data: Partial<WhoAreYouPageData>) => Promise<boolean>;
  onBack?: () => void;
  logoUrl?: string | null;
  brandColor?: string;
  brandBorderColor?: string;
  eventId: string;
  pageIndex: number;
  pageId?: string;
  buttonSize?: EventButtonSize;
  /** Presubmit SSO persists the photo before leaving this tab, then restores it from the SSO return. */
  capturePhase?: 'onboarding' | 'presubmit';
  captureSubmissionId?: string | null;
  captureSourceSlug?: string | null;
  onBeforeSocialLogin?: () => Promise<boolean>;
  preview?: boolean;
}

export default function WhoAreYouPage({
  config,
  initialData,
  acceptance,
  marketingOptIn,
  onNext,
  onEdit,
  onBack,
  logoUrl,
  brandColor = CAMERA_DEFAULT_BRAND_COLOR,
  eventId,
  pageIndex,
  pageId,
  buttonSize = DEFAULT_EVENT_BUTTON_SIZE,
  capturePhase,
  captureSubmissionId,
  captureSourceSlug,
  onBeforeSocialLogin,
  onDraftChange,
  preview = false,
}: WhoAreYouPageProps) {
  const { t, own } = useT();
  const [name, setName] = useState(initialData?.name ?? '');
  const [email, setEmail] = useState(initialData?.email ?? '');
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({});
  const pendingDraftSave = useRef<Promise<boolean>>(Promise.resolve(true));
  const draftSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // With the acceptance on this page nothing goes on, and nothing typed is sent, until its box is ticked. A press before that says so and leads to the box (finding U-15).
  const [mustAccept, setMustAccept] = useState(false);
  const acceptanceBox = useRef<HTMLInputElement>(null);
  const [accepted, setAccepted] = useState(acceptance?.checked === true);
  const acceptanceRequired = acceptance?.required !== false;
  const locked = acceptance !== undefined && acceptanceRequired && !accepted;
  const explainLock = () => {
    setMustAccept(true);
    acceptanceBox.current?.focus({ preventScroll: true });
    acceptanceBox.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  // The name and the address of a signed-in account arrive after the page: they fill empty fields only (finding U-27).
  const givenName = initialData?.name ?? '';
  const givenEmail = initialData?.email ?? '';
  useEffect(() => {
    setName((current) => current || givenName);
    setEmail((current) => current || givenEmail);
  }, [givenName, givenEmail]);

  // At least one way to say who you are stays on (planning item 36); an empty text falls back to its default.
  const { sso: enableSSOLogin, form: enablePseudoReg } = loginOptions(config);
  // Every text: the editor's own, else the language's default; a stored English default counts as not set in another language (camera#352).
  const nameLabel = own(['login.nameLabel', 'login.nameLabelEditor'], config.nameLabel);
  const emailLabel = own(['login.emailLabel', 'login.emailLabelEditor'], config.emailLabel);
  const buttonText = own('login.button', config.buttonText);
  // An old starting text of the page editor is a technical word and counts as not set (finding U-19).
  const socialHeading = own(['login.ssoEditor', 'login.sso'], config.ssoButtonText?.trim() === 'Login with SSO' ? undefined : config.ssoButtonText);
  const pseudoFormTitle = own(['login.formEditor', 'login.form'], config.pseudoFormTitle);

  const validate = (): boolean => {
    const newErrors: { name?: string; email?: string } = {};

    if (!name.trim()) {
      newErrors.name = t('login.err.nameRequired');
    } else if (name.trim().length < 2) {
      newErrors.name = t('login.err.nameShort');
    }

    if (!email.trim()) {
      newErrors.email = t('login.err.emailRequired');
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      newErrors.email = t('login.err.emailInvalid');
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const saveDraft = useCallback(() => {
    if (!onDraftChange || locked) return;
    if (draftSaveTimer.current) {
      clearTimeout(draftSaveTimer.current);
      draftSaveTimer.current = null;
    }
    const draft = { name: name.trim(), email: email.trim() };
    if (!draft.name && !draft.email) return;
    // Keep field-blur writes in order so a slower partial write cannot overwrite a newer address.
    pendingDraftSave.current = pendingDraftSave.current
      .catch(() => false)
      .then(() => onDraftChange(draft));
  }, [email, locked, name, onDraftChange]);

  // Persist guest contact while they type, not only when they press Continue. A short
  // debounce limits requests; blur and Continue still flush the newest value immediately.
  useEffect(() => {
    if (!onDraftChange || locked || (!name.trim() && !email.trim())) return;
    draftSaveTimer.current = setTimeout(saveDraft, 350);
    return () => {
      if (draftSaveTimer.current) {
        clearTimeout(draftSaveTimer.current);
        draftSaveTimer.current = null;
      }
    };
  }, [email, locked, name, onDraftChange, saveDraft]);

  const handleNext = async () => {
    if (locked) {
      explainLock();
      return;
    }
    if (validate()) {
      saveDraft();
      await pendingDraftSave.current.catch(() => false);
      journey.record('login.method', 'pseudo');
      await onNext({
        name: name.trim(),
        email: email.trim(),
      });
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleNext();
    }
  };

  const edit = (data: WhoAreYouPageData) => {
    setName(data.name);
    setEmail(data.email);
    onEdit?.(data);
  };

  return (
    <CaptureStageShell
      title={own('login.title', config.title)}
      description={own('login.description', config.description)}
      logoUrl={logoUrl}
      preview={preview}
    >
      {acceptance ? (
        <Box p="xs" style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--mantine-radius-md)' }} data-acceptance data-consent-card>
          <Checkbox
            size="lg"
            ref={acceptanceBox}
            checked={accepted}
            error={mustAccept && locked ? t('accept.mustAccept') : undefined}
            onChange={(event) => {
              setMustAccept(false);
              setAccepted(event.currentTarget.checked);
              acceptance.onChange(event.currentTarget.checked);
            }}
            {...(acceptanceRequired ? { 'aria-required': true } : {})}
            label={
              <span style={{ fontSize: '1rem', lineHeight: 1.5 }}>
                {acceptance.sentence.map((part, index) =>
                  part.linkUrl ? (
                    // A link opens its page in a new tab, so the user does not lose the flow; a tap on it does not tick the box.
                    <Anchor key={index} href={part.linkUrl} target="_blank" rel="noopener noreferrer" fw={700} td="underline" inherit onClick={(event) => event.stopPropagation()}>
                      {part.text}
                    </Anchor>
                  ) : (
                    <span key={index}>{part.text}</span>
                  )
                )}
                {acceptanceRequired ? null : <span style={{ marginLeft: 6, opacity: 0.75 }}>{t('accept.optional')}</span>}
              </span>
            }
            styles={{
              body: { minHeight: 44, alignItems: 'center' },
              label: { minHeight: 44, display: 'flex', alignItems: 'center' },
            }}
          />
        </Box>
      ) : null}

      {marketingOptIn ? (
        <Box p="xs" style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--mantine-radius-md)' }} data-marketing-opt-in data-consent-card>
          <Checkbox
            size="lg"
            checked={marketingOptIn.checked}
            onChange={(event) => marketingOptIn.onChange(event.currentTarget.checked)}
            label={(
              <span style={{ fontSize: '0.875rem', lineHeight: 1.5 }}>
                {marketingOptIn.text}
                <span style={{ marginLeft: 6, opacity: 0.75 }}>{t('accept.optional')}</span>
              </span>
            )}
            aria-label={marketingOptIn.text}
            styles={{
              body: { minHeight: 44, alignItems: 'center' },
              label: { minHeight: 44, display: 'flex', alignItems: 'center' },
            }}
          />
        </Box>
      ) : null}

      {enableSSOLogin ? (
        <Stack gap="xs">
          <Title order={4} ta="center">
            {socialHeading}
          </Title>
          {/* Without the acceptance the buttons have no address to go to; a touch on them says what is missing. */}
          <div onClick={locked ? explainLock : undefined} data-login-locked={locked || undefined}>
          <SocialLoginButtons captureEventId={eventId} capturePage={pageIndex} capturePageId={pageId} capturePhase={capturePhase} captureSubmissionId={captureSubmissionId} captureSourceSlug={captureSourceSlug} onBeforeCaptureLogin={onBeforeSocialLogin} disabled={locked} />
          </div>
        </Stack>
      ) : null}

      {enableSSOLogin && enablePseudoReg ? <Divider label={t('login.or')} labelPosition="center" /> : null}

      {enablePseudoReg ? (
        <Stack gap="sm">
          {enableSSOLogin ? (
            <Title order={4} ta="center">
              {pseudoFormTitle}
            </Title>
          ) : null}

          <TextInput
            size="sm"
            label={nameLabel}
            value={name}
            onChange={(e) => {
              edit({ name: e.currentTarget.value, email });
              if (errors.name) {
                setErrors((current) => ({ ...current, name: undefined }));
              }
            }}
            onBlur={saveDraft}
            onKeyDown={handleKeyPress}
            placeholder={own(['login.namePlaceholderEditor', 'login.namePlaceholder'], config.namePlaceholder)}
            autoComplete="name"
            aria-label={nameLabel}
            error={errors.name}
          />

          <TextInput
            size="sm"
            label={emailLabel}
            type="email"
            value={email}
            onChange={(e) => {
              edit({ name, email: e.currentTarget.value });
              if (errors.email) {
                setErrors((current) => ({ ...current, email: undefined }));
              }
            }}
            onBlur={saveDraft}
            onKeyDown={handleKeyPress}
            placeholder={own(['login.emailPlaceholderEditor', 'login.emailPlaceholder'], config.emailPlaceholder)}
            autoComplete="email"
            aria-label={emailLabel}
            error={errors.email}
          />

        </Stack>
      ) : null}

      {enablePseudoReg ? (
        <Group grow data-stage-actions>
          {onBack ? (
            <Button variant="light" size={buttonSize} onClick={onBack} aria-label={t('common.backAria')}>
              {t('common.back')}
            </Button>
          ) : null}
          <Button onClick={handleNext} color={brandColor} size={buttonSize} aria-label={buttonText}>
            {buttonText}
          </Button>
        </Group>
      ) : null}
    </CaptureStageShell>
  );
}
