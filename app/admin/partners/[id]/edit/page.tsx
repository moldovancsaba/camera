'use client';

import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import SemanticButton from '@/components/gds/CameraSemanticButton';
/**
 * Edit Partner Page
 *
 * Form to edit partner details and partner-level default event styles.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import EditorScaffold from '@/components/admin/AdminEditorScaffold';
import { FormSection } from '@sovereignsquad/gds-admin/client';
import { StateBlock } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import { UI_LANGUAGES, normalizeUiLanguage, uiLanguageOptionLabel } from '@/lib/i18n';
import { CAMERA_MODES, CAMERA_MODE_LABELS, DEFAULT_CAMERA_MODE, isCameraMode } from '@/lib/camera/mode';
import { CHECKBOX_KINDS, modeOf, settingsToStore, type CheckboxKind, type CheckboxMode, type StoredCheckboxSettings } from '@/lib/events/checkbox-settings';
import CheckboxSettingsFields, { type CheckboxModes } from '@/components/admin/CheckboxSettingsFields';
import {
  CAMERA_DEFAULT_BRAND_BORDER_COLOR,
  CAMERA_DEFAULT_BRAND_COLOR,
} from '@/lib/gds/tokens/colors';

interface PartnerRecord {
  partnerId: string;
  name: string;
  description?: string;
  contactEmail?: string;
  contactName?: string;
  isActive?: boolean;
  uiLanguage?: string | null;
  cameraMode?: string | null;
  galleryConsent?: boolean | null;
  /** The partner's default for the acceptance sentence on the Who-are-you page and for the other checkbox settings (issue 558, lib/events/checkbox-settings.ts). */
  acceptanceOnWhoAreYou?: boolean | null;
  consentSettings?: StoredCheckboxSettings | null;
  defaultBrandColors?: {
    primary?: string;
    secondary?: string;
  } | null;
}

interface UpdatePartnerPayload {
  name: string;
  description: string;
  contactEmail: string;
  contactName: string;
  isActive: boolean;
  uiLanguage: string;
  cameraMode: string;
  galleryConsent: boolean | null;
  acceptanceOnWhoAreYou: boolean | null;
  consentSettings: StoredCheckboxSettings | null;
  defaultBrandColors?: {
    primary?: string;
    secondary?: string;
  } | null;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Partner request failed';
}

/** What each kind of checkbox is for this partner, as the editor shows it. The public gallery permission has no "no choice" state here: not asking is its standard and what a partner always saved. */
function modesOf(partner: PartnerRecord | null): CheckboxModes {
  return Object.fromEntries(CHECKBOX_KINDS.map((kind) => [kind, modeOf(partner, kind) || (kind === 'gallery' ? 'off' : '')])) as CheckboxModes;
}

export default function EditPartnerPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  const [partnerId, setPartnerId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partner, setPartner] = useState<PartnerRecord | null>(null);
  // The default of every kind of checkbox for the partner's events (issue 558): shown or not, required or optional. An event that makes no choice of its own follows it.
  const [modes, setModes] = useState<CheckboxModes>(() => modesOf(null));
  // The colours of the events come from messmass by default (camera#380): the partner has default colours only when somebody switches that off and picks some, and a
  // save that did not touch them sends none, so a default is never stored by accident.
  const [ownColours, setOwnColours] = useState(false);
  const [coloursTouched, setColoursTouched] = useState(false);
  const [primaryColor, setPrimaryColor] = useState(CAMERA_DEFAULT_BRAND_COLOR);
  const [secondaryColor, setSecondaryColor] = useState(CAMERA_DEFAULT_BRAND_BORDER_COLOR);

  useEffect(() => {
    params.then((resolved) => setPartnerId(resolved.id));
  }, [params]);

  useEffect(() => {
    if (!partnerId) return;

    const fetchPartner = async () => {
      try {
        const response = await fetch(`/api/partners/${partnerId}`);
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Failed to load partner');
        }

        const partnerRecord = data.partner ?? data.data?.partner;
        setPartner(partnerRecord);
        setModes(modesOf(partnerRecord));
        setOwnColours(Boolean(partnerRecord.defaultBrandColors?.primary || partnerRecord.defaultBrandColors?.secondary));
        setColoursTouched(false);
        setPrimaryColor(partnerRecord.defaultBrandColors?.primary || CAMERA_DEFAULT_BRAND_COLOR);
        setSecondaryColor(partnerRecord.defaultBrandColors?.secondary || CAMERA_DEFAULT_BRAND_BORDER_COLOR);
      } catch (fetchError) {
        setError(getErrorMessage(fetchError));
      } finally {
        setIsLoading(false);
      }
    };

    void fetchPartner();
  }, [partnerId]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    const data: UpdatePartnerPayload = {
      name: formData.get('name') as string,
      description: formData.get('description') as string,
      contactEmail: formData.get('contactEmail') as string,
      contactName: formData.get('contactName') as string,
      isActive: formData.get('isActive') === 'on',
      uiLanguage: normalizeUiLanguage(formData.get('uiLanguage')),
      // The way the photos of this partner's events are taken (issue 547); an event that makes no choice of its own follows it, one that chooses keeps its own.
      // The default of every kind of checkbox for the partner's events (issues 554 and 558): the permission to show a photo in the public gallery, the acceptance sentence on the Who-are-you page, the three documents of the
      // default consent page; an event that chooses keeps its own choice.
      ...settingsToStore(modes),
      cameraMode: isCameraMode(formData.get('cameraMode')) ? (formData.get('cameraMode') as string) : DEFAULT_CAMERA_MODE,
    };

    // Only when the colours were touched: null means the partner has none, so its events follow messmass.
    if (coloursTouched) {
      data.defaultBrandColors = ownColours ? { primary: primaryColor || undefined, secondary: secondaryColor || undefined } : null;
    }

    try {
      const response = await fetch(`/api/partners/${partnerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Failed to update partner');
      }

      router.push(`/admin/partners/${partnerId}`);
      router.refresh();
    } catch (submitError) {
      setError(getErrorMessage(submitError));
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return <StateBlock variant="loading" title="Loading partner..." />;
  }

  if (error && !partner) {
    return (
      <div style={{ display: 'grid', gap: '1rem' }}>
        <InlineAlert title="Error" message={error} severity="error" />
        <Link href="/admin/partners">← Back to Partners</Link>
      </div>
    );
  }

  return (
    <EditorScaffold
      eyebrow={t("Camera Core")}
      title={t("Edit Partner")}
      description={t("Update partner information")}
      breadcrumbs={
        <nav aria-label={t("Breadcrumb")}>
          <Link href="/admin/partners">{t('Partners')}</Link>
          <span aria-hidden> / </span>
          <Link href={`/admin/partners/${partnerId}`}>{partner?.name}</Link>
          <span aria-hidden> / </span>
          <span>{t('Edit')}</span>
        </nav>
      }
    >

      <form onSubmit={handleSubmit}>
        <div style={{ display: 'grid', gap: '1.5rem', gridTemplateColumns: 'minmax(0, 1fr)' }}>
          <FormSection title={t("Basic Information")}>
            <label style={{ display: 'grid', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', fontWeight: 700 }}>
              {t("Partner Name *")}
              <input
              name="name"
              required
              defaultValue={partner?.name}
              placeholder={t("e.g., AC Milan, Red Bull, Nike")}
              aria-describedby="partner-name-help"
              style={{ minHeight: 44, minWidth: 0, padding: '0 0.75rem', width: '100%' }}
            />
              <span id="partner-name-help" style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', fontWeight: 400 }}>
                {t("The name of the partner organization or brand.")}
              </span>
            </label>
            <label style={{ display: 'grid', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', fontWeight: 700 }}>
              {t("Description")}
              <textarea
              name="description"
              rows={3}
              defaultValue={partner?.description || ''}
              placeholder={t("Optional description...")}
              style={{ padding: '0.75rem' }}
            />
            </label>
          </FormSection>

          <FormSection title={t("Contact Information")}>
            <label style={{ display: 'grid', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', fontWeight: 700 }}>
              {t("Contact Person")}
              <input name="contactName" defaultValue={partner?.contactName || ''} placeholder={t("e.g., John Doe")} style={{ minHeight: 44, minWidth: 0, padding: '0 0.75rem', width: '100%' }} />
            </label>
            <label style={{ display: 'grid', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', fontWeight: 700 }}>
              {t("Contact Email")}
              <input name="contactEmail" type="email" defaultValue={partner?.contactEmail || ''} placeholder={t("e.g., contact@partner.com")} style={{ minHeight: 44, minWidth: 0, padding: '0 0.75rem', width: '100%' }} />
            </label>
          </FormSection>

          <FormSection
            title={t("Language of the events")}
            description={t("The language of the user interface of this partner's events: the default texts of the journey, the photo page and the e-mails. An event that sets no language of its own follows this one; an event that sets its own keeps it.")}
          >
            <label style={{ display: 'grid', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', fontWeight: 700 }}>
              {t("Default language")}
              <select name="uiLanguage" defaultValue={normalizeUiLanguage(partner?.uiLanguage)} style={{ minHeight: 44, minWidth: 0, padding: '0 0.75rem', width: '100%' }}>
                {UI_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {uiLanguageOptionLabel(code)}
                  </option>
                ))}
              </select>
            </label>
          </FormSection>

          <FormSection
            title={t("Camera of the events")}
            description={t("How the photos of this partner's events are taken: the phone's own camera app, or one of the live cameras. An event that makes no choice of its own follows this; an event that chooses keeps its own choice.")}
          >
            <label style={{ display: 'grid', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', fontWeight: 700 }}>
              {t("Camera")}
              <select name="cameraMode" defaultValue={isCameraMode(partner?.cameraMode) ? partner.cameraMode : DEFAULT_CAMERA_MODE} style={{ minHeight: 44, minWidth: 0, padding: '0 0.75rem', width: '100%' }}>
                {CAMERA_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {t(CAMERA_MODE_LABELS[mode])}
                  </option>
                ))}
              </select>
            </label>
          </FormSection>

          <FormSection
            title={t("Checkboxes of the events")}
            description={t("Every kind of checkbox is shown or not, and required or optional, as every market has its own law. This is the default of all this partner's events; an event that makes no choice of its own follows it, and an event that chooses keeps its own choice (in the consent page settings of its page editor). Nothing is copied down.")}
          >
            <CheckboxSettingsFields modes={modes} onChange={(kind: CheckboxKind, mode: CheckboxMode) => setModes((current) => ({ ...current, [kind]: mode }))} level="partner" />
          </FormSection>

          <FormSection
            title={t("Default Styles for Events")}
            description={t("By default the events of this partner use the colours of their messmass style. Set default brand colors only when every event of the partner should share them; events can still set their own.")}
          >
            <label style={{ alignItems: 'flex-start', display: 'flex', gap: '0.5rem', fontWeight: 700 }}>
              <input
                type="checkbox"
                checked={!ownColours}
                onChange={(event) => {
                  setOwnColours(!event.currentTarget.checked);
                  setColoursTouched(true);
                }}
                style={{ marginTop: '0.25rem' }}
              />
              <span>
                {t("Use the colours of the messmass style")}
                <span style={{ color: 'var(--mantine-color-dimmed)', display: 'block', fontSize: '0.8125rem', fontWeight: 400 }}>
                  {t("On by default. Switch it off to give every event of this partner the colours below.")}
                </span>
              </span>
            </label>
            <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', opacity: ownColours ? 1 : 0.5 }}>
              <label style={{ display: 'grid', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', fontWeight: 700 }}>
                {t("Default Primary Color")}
                <input
                type="color"
                value={primaryColor}
                onChange={(event) => {
                  setPrimaryColor(event.currentTarget.value);
                  setColoursTouched(true);
                }}
                disabled={!ownColours}
                aria-describedby="partner-primary-color-help"
                style={{ minHeight: 44 }}
              />
                <span id="partner-primary-color-help" style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', fontWeight: 400 }}>
                  {t("Used for buttons and focus states.")}
                </span>
              </label>
              <label style={{ display: 'grid', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', fontWeight: 700 }}>
                {t("Default Border/Accent Color")}
                <input
                type="color"
                value={secondaryColor}
                onChange={(event) => {
                  setSecondaryColor(event.currentTarget.value);
                  setColoursTouched(true);
                }}
                disabled={!ownColours}
                aria-describedby="partner-secondary-color-help"
                style={{ minHeight: 44 }}
              />
                <span id="partner-secondary-color-help" style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', fontWeight: 400 }}>
                  {t("Used for borders, inputs, and checkboxes.")}
                </span>
              </label>
            </div>
            <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: 0 }}>
              {t("Changes to default styles automatically update child events that still inherit partner defaults. Events with custom styles keep their own values.")}
            </p>
          </FormSection>

          <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
            <div style={{ display: 'grid', gap: '0.5rem' }}>
              <label style={{ alignItems: 'center', display: 'flex', gap: '0.5rem', fontWeight: 700 }}>
                <input type="checkbox" name="isActive" defaultChecked={partner?.isActive} />
                {t("Partner is active (visible and usable)")}
              </label>
              <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: 0 }}>
                {t("Inactive partners will not be available for event creation")}
              </p>
            </div>
          </section>

          {error ? <InlineAlert title={t("Error")} message={t(error)} severity="error" /> : null}

          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <SemanticButton action="partners:save" type="submit" loading={isSubmitting}>
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </SemanticButton>
            <SemanticButton action="partners:cancel-edit" variant="secondary" onClick={() => router.push(`/admin/partners/${partnerId}`)}>Cancel</SemanticButton>
          </div>
        </div>
      </form>
    </EditorScaffold>
  );
}
