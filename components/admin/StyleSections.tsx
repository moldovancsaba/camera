/**
 * Style Sections Component
 *
 * Unified display component for Brand Colors, Assigned Frames, and Event Logos,
 * with the way to the Images library. Used on both partner detail and event detail pages.
 */

'use client';

import SemanticButton from '@/components/gds/CameraSemanticButton';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import Link from 'next/link';
import FrameThumbnail from '@/components/admin/FrameThumbnail';
import { StateBlock } from '@sovereignsquad/gds-core/client';
import {
  CAMERA_DEFAULT_BRAND_BORDER_COLOR,
  CAMERA_DEFAULT_BRAND_COLOR,
} from '@/lib/gds/tokens/colors';
import StyleInheritanceIndicator from './StyleInheritanceIndicator';
import VisibilityStatusIcon from '@/components/gds/VisibilityStatusIcon';
import type { ButtonColourSource } from '@/lib/theme/event-theme';
import type { MessmassStylePalette } from '@/lib/theme/messmass-style-palette';

interface FrameAssignment {
  frameId: string;
  isActive: boolean;
  frameDetails?: {
    thumbnailUrl?: string;
    imageUrl?: string;
    name?: string;
  } | null;
  thumbnailUrl?: string;
  imageUrl?: string;
  name?: string;
}

interface LogoAssignment {
  logoId: string;
  scenario?: string;
  isActive: boolean;
}

interface ScenarioSummary {
  id: string;
  name: string;
}

/** The colours the guests get on the buttons of an event, and where they come from (camera#380); the event page resolves them with the guest pages' own function. */
export interface ThemeColours {
  fill: string;
  label: string;
  ring: string;
  controlAccent?: string;
  contrastWarnings?: string[];
  source: ButtonColourSource;
  /** The name of the messmass style of the event, when it has one. */
  styleName: string | null;
}

/** What the source line under the colours says. */
function colourSourceText(t: (source: string, values?: { name: string }) => string, source: ButtonColourSource, styleName: string | null, hasOwn: boolean, overridden: boolean, partnerName?: string): string {
  switch (source) {
    case 'welcome':
      return t('The colours of the Start button on the welcome page: they come first and give every button of the flow its look.');
    case 'event':
      return overridden || !hasOwn ? t('This event\'s own colours.') : t('The default colours of {name}.', { name: partnerName ?? t('the partner') });
    case 'messmass':
      return styleName ? t('From messmass: the style "{name}" of the event\'s report.', { name: styleName }) : t('From messmass: the style of the event\'s report.');
    default:
      return t('The system default look: this event has no messmass style yet.');
  }
}

/** A warning of `eventTheme` ("Button text on button fill: 2.1:1 (recommended 3:1)."): its words in the language of the admin, its numbers as they are. */
function contrastWarningText(t: (source: string) => string, warning: string): string {
  const [, label, ratio, minimum] = /^(.+): ([\d.]+:1) \(recommended ([\d.]+:1)\)\.$/.exec(warning) ?? [];
  return label ? `${t(label)}: ${ratio} (${t('recommended')} ${minimum}).` : warning;
}

interface StyleSectionsProps {
  type: 'partner' | 'event';
  id: string;
  brandColor?: string | null;
  brandBorderColor?: string | null;
  brandColorsOverridden?: boolean;
  /** Event only: the colours the guests really get and their source. */
  themeColours?: ThemeColours;
  /** Raw Messmass style snapshot that supplies the event's guest-page palette. */
  messmassStyle?: MessmassStylePalette | null;
  /** Whether this owner has a Messmass identity linked, for a useful unavailable state. */
  messmassLinked?: boolean;
  frames?: FrameAssignment[];
  framesOverridden?: boolean;
  logos?: LogoAssignment[];
  logosOverridden?: boolean;
  partnerName?: string;
}

const SCENARIOS: ScenarioSummary[] = [
  { id: 'slideshow-transition', name: 'Slideshow Transitions' },
  { id: 'onboarding-thankyou', name: 'Custom Pages' },
  { id: 'loading-slideshow', name: 'Loading Slideshow' },
  { id: 'loading-capture', name: 'Loading Capture' },
];

function ColorPreviewSwatch({ color }: { color: string }) {
  return (
    <div
      style={{
        width: 64,
        height: 64,
        borderRadius: 16,
        backgroundColor: color,
        border: '1px solid var(--mantine-color-default-border)',
        flexShrink: 0,
      }}
    />
  );
}

function ScenarioCountCard({
  name,
  count,
}: {
  name: string;
  count: number;
}) {
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  return (
    <article style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
      <div style={{ alignItems: 'center', display: 'grid', gap: '0.5rem', justifyItems: 'center' }}>
        <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.75rem', textAlign: 'center' }}>
          {t(name)}
        </span>
        <strong style={{ fontSize: '0.875rem' }}>
          {t('Active')}: {count}
        </strong>
      </div>
    </article>
  );
}

function MessmassStylePaletteCard({
  style,
  linked,
}: {
  style: MessmassStylePalette | null | undefined;
  linked: boolean;
}) {
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  const colors = style ? [
    { label: 'Hero background', value: style.heroBackground },
    { label: 'Heading text', value: style.headingColor },
    ...(style.page ? [
      { label: 'Page background', value: style.page.pageBackground },
      { label: 'Page text', value: style.page.textColor },
      { label: 'Card background', value: style.page.cardBackground },
      { label: 'Card border', value: style.page.cardBorder },
      { label: 'Button background', value: style.page.buttonBackground },
      { label: 'Button text', value: style.page.buttonText },
      { label: 'Accent', value: style.page.accentColor },
      { label: 'Link', value: style.page.linkColor },
    ] : []),
  ] : [];
  const sourceLabels: Record<string, string> = {
    partner: 'partner style',
    project: 'event style',
    template: 'report template',
    'system-default': 'Messmass system default',
  };

  return (
    <section aria-labelledby="messmass-style-palette-title" style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1.25rem' }}>
      <div style={{ alignItems: 'baseline', display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem' }}>
        <h4 id="messmass-style-palette-title" style={{ margin: 0 }}>{t('Messmass report style')}</h4>
        {style ? <strong>{style.name}</strong> : null}
        {style ? <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem' }}>{t('Resolved from')}: {t(sourceLabels[style.resolvedFrom] ?? style.resolvedFrom)}</span> : null}
      </div>
      {style ? (
        <>
          <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', margin: '0.5rem 0 1rem' }}>
              {t('These are the source values Camera receives from Messmass. Camera uses the configured colors as-is and reports contrast concerns below without changing what users see.')}
          </p>
          <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.75rem', margin: 0 }}>
            {colors.map(({ label, value }) => (
              <div key={label} style={{ alignItems: 'center', border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.75rem', display: 'flex', gap: '0.75rem', minWidth: 0, padding: '0.75rem' }}>
                <span aria-hidden="true" style={{ backgroundColor: value, border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.5rem', flex: '0 0 2.25rem', height: '2.25rem' }} />
                <span style={{ display: 'grid', gap: '0.2rem', minWidth: 0 }}>
                  <dt style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.75rem' }}>{t(label)}</dt>
                  <dd style={{ fontFamily: 'monospace', fontSize: '0.8125rem', fontWeight: 700, margin: 0, overflowWrap: 'anywhere' }}>{value}</dd>
                </span>
              </div>
            ))}
          </dl>
          {!style.page ? <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', margin: '0.75rem 0 0' }}>{t('This saved style snapshot predates the detailed palette of the user pages; refresh the Messmass style connection to load those values.')}</p> : null}
        </>
      ) : (
        <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', margin: '0.5rem 0 0' }}>
          {linked ? t('Camera could not load the current style from Messmass. Camera settings remain available below.') : t('This owner is not linked to a Messmass identity, so Camera uses its own style defaults.')}
        </p>
      )}
    </section>
  );
}

export default function StyleSections({
  type,
  id,
  brandColor,
  brandBorderColor,
  brandColorsOverridden,
  themeColours,
  messmassStyle,
  messmassLinked = false,
  frames = [],
  framesOverridden,
  logos = [],
  logosOverridden,
  partnerName,
}: StyleSectionsProps) {
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  const isPartner = type === 'partner';
  const isEvent = type === 'event';

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', overflow: 'hidden' }}>
        <div style={{ alignItems: 'flex-start', borderBottom: '1px solid var(--mantine-color-default-border)', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between', padding: '1.5rem' }}>
          <div>
            <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 style={{ margin: 0 }}>{isPartner ? t('Default Brand Colors') : t('Brand Colors')}</h3>
              {isEvent && partnerName ? (
                <StyleInheritanceIndicator
                  styleField="brandColors"
                  isOverridden={brandColorsOverridden === true}
                  hasOwnValue={Boolean(brandColor || brandBorderColor)}
                  followsMessmass={!brandColor && !brandBorderColor}
                  eventId={id}
                  partnerName={partnerName}
                />
              ) : null}
            </div>
            <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: '0.5rem 0 0' }}>
              {isPartner
                ? t('Optional Camera button defaults for this partner’s events. Messmass remains the source of the partner and event report style; an event can still set its own Camera button colors.')
                : t('The colors users see follow the Messmass style unless this event or its welcome page sets an override. Contrast concerns are reported without changing those colors.')}
            </p>
          </div>
          <Link href={isPartner ? `/admin/partners/${id}/edit` : `/admin/events/${id}/edit`} style={{ textDecoration: 'none' }}>
            <SemanticButton action="style-sections:edit-colors">Edit Colors</SemanticButton>
          </Link>
        </div>

        <div style={{ display: 'grid', gap: '1.5rem', padding: '1.5rem' }}>
          {isPartner && !brandColor && !brandBorderColor ? (
            <StateBlock variant="empty" title={t('No Camera-level button defaults')} description={t('Events use their Messmass style as the source palette. Set Camera defaults only when the partner needs their own shared button colors.')} />
          ) : (
            <div style={{ alignItems: 'flex-start', display: 'flex', flexWrap: 'wrap', gap: '2rem' }}>
              <div style={{ alignItems: 'center', display: 'flex', gap: '1rem' }}>
                <ColorPreviewSwatch color={themeColours?.fill ?? brandColor ?? CAMERA_DEFAULT_BRAND_COLOR} />
                <div style={{ display: 'grid', gap: '0.25rem' }}>
                  <strong style={{ fontSize: '0.875rem' }}>{isEvent ? t('Button users see') : t('Partner button default')}</strong>
                  <code style={{ fontWeight: 700 }}>{themeColours?.fill ?? brandColor ?? CAMERA_DEFAULT_BRAND_COLOR}</code>
                  <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.75rem' }}>{t('Configured primary button fill')}</span>
                </div>
              </div>

              <div style={{ alignItems: 'center', display: 'flex', gap: '1rem' }}>
                <ColorPreviewSwatch color={themeColours?.ring ?? brandBorderColor ?? CAMERA_DEFAULT_BRAND_BORDER_COLOR} />
                <div style={{ display: 'grid', gap: '0.25rem' }}>
                  <strong style={{ fontSize: '0.875rem' }}>{isEvent ? t('Effective button ring') : t('Partner button ring')}</strong>
                  <code style={{ fontWeight: 700 }}>{themeColours?.ring ?? brandBorderColor ?? CAMERA_DEFAULT_BRAND_BORDER_COLOR}</code>
                  <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.75rem' }}>{t('Configured button outline')}</span>
                </div>
              </div>
              {isEvent && themeColours?.controlAccent ? (
                <div style={{ alignItems: 'center', display: 'flex', gap: '1rem' }}>
                  <ColorPreviewSwatch color={themeColours.controlAccent} />
                  <div style={{ display: 'grid', gap: '0.25rem' }}>
                    <strong style={{ fontSize: '0.875rem' }}>{t('Selection color')}</strong>
                    <code style={{ fontWeight: 700 }}>{themeColours.controlAccent}</code>
                    <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.75rem' }}>{t('Configured accent for checkboxes and selected options')}</span>
                  </div>
                </div>
              ) : null}
            </div>
          )}
          {isEvent && themeColours?.contrastWarnings?.length ? (
            <div role="alert" aria-labelledby="theme-contrast-warning-title" style={{ border: '1px solid var(--mantine-color-yellow-6)', borderRadius: '0.875rem', padding: '1rem' }}>
              <strong id="theme-contrast-warning-title">{t('Contrast warning')}</strong>
              <p style={{ color: 'var(--mantine-color-dimmed)', margin: '0.35rem 0 0.5rem' }}>{t('These configured colors may be difficult to distinguish. Camera has kept them unchanged.')}</p>
              <ul style={{ margin: 0, paddingInlineStart: '1.25rem' }}>
                {themeColours.contrastWarnings.map((warning) => <li key={warning}>{contrastWarningText(t, warning)}</li>)}
              </ul>
            </div>
          ) : null}
          <MessmassStylePaletteCard style={messmassStyle} linked={messmassLinked} />
          {isEvent && themeColours ? (
            <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', margin: 0 }}>
              {colourSourceText((source, values) => adminPageText(source, language, values), themeColours.source, themeColours.styleName, Boolean(brandColor || brandBorderColor), brandColorsOverridden === true, partnerName)}
              {themeColours.source === 'welcome' && (brandColor || brandBorderColor) ? ` ${t('The colours set here are kept, but they do not show while the welcome page sets its own.')}` : ''}
              {themeColours.source === 'messmass' ? ` ${t('The buttons use this Messmass palette as configured.')}` : ''}
            </p>
          ) : null}
        </div>

        {isEvent && themeColours ? (
          <div style={{ padding: '1.5rem', borderTop: '1px solid var(--mantine-color-default-border)' }}>
            <strong style={{ display: 'block', fontSize: '0.875rem', marginBottom: '0.75rem' }}>{t('Camera button preview')}</strong>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <button type="button" style={{ backgroundColor: themeColours.fill, border: `2px solid ${themeColours.ring}`, borderRadius: '999px', color: themeColours.label, fontWeight: 700, padding: '0.75rem 1.25rem' }} disabled>
                {t('Primary Button')}
              </button>
              <button type="button" style={{ backgroundColor: themeColours.label, border: `2px solid ${themeColours.ring}`, borderRadius: '999px', color: themeColours.fill, fontWeight: 700, padding: '0.75rem 1.25rem' }} disabled>
                {t('Bordered Button')}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', overflow: 'hidden' }}>
        <div style={{ alignItems: 'flex-start', borderBottom: '1px solid var(--mantine-color-default-border)', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between', padding: '1.5rem' }}>
          <div>
            <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 style={{ margin: 0 }}>{isPartner ? t('Default Frames') : t('Assigned Frames')}</h3>
              {isEvent && partnerName ? (
                <StyleInheritanceIndicator
                  styleField="frames"
                  isOverridden={framesOverridden === true}
                  eventId={id}
                  partnerName={partnerName}
                />
              ) : null}
            </div>
          </div>
          <Link href={isPartner ? `/admin/partners/${id}/frames` : `/admin/events/${id}/frames`} style={{ textDecoration: 'none' }}>
            <SemanticButton action="style-sections:manage-frames">Manage Frames</SemanticButton>
          </Link>
        </div>

        {frames.length === 0 ? (
          <div style={{ padding: '1.5rem' }}>
            <StateBlock
              variant="empty"
              title={t('No frames assigned yet')}
              description={isPartner
                ? t('Add frames to the partner library and mark the defaults that are assigned to its new events.')
                : t('Assign frames to this event to make them available for users.')}
              action={
                <Link href={isPartner ? `/admin/partners/${id}/frames` : `/admin/events/${id}/frames`} style={{ textDecoration: 'none' }}>
                  <SemanticButton action="style-sections:assign-frames">Assign Frames</SemanticButton>
                </Link>
              }
            />
          </div>
        ) : (
          <div style={{ padding: '1.5rem' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '1rem',
              }}
            >
              {frames.map((frameAssignment, index) => {
                const frameDetails = frameAssignment.frameDetails || frameAssignment;
                const frameName = frameDetails.name || t('Unnamed Frame');

                return (
                  <article key={index} style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
                    <div style={{ alignItems: 'center', display: 'grid', gap: '0.5rem', justifyItems: 'center' }}>
                      <FrameThumbnail frame={{ name: frameName, thumbnailUrl: frameDetails.thumbnailUrl, imageUrl: frameDetails.imageUrl }} width="100%" />
                      <strong style={{ fontSize: '0.875rem', overflowWrap: 'anywhere', textAlign: 'center', width: '100%' }}>
                        {frameName}
                      </strong>
                      <VisibilityStatusIcon isVisible={frameAssignment.isActive} />
                    </div>
                  </article>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }}>
              <Link href={isPartner ? `/admin/partners/${id}/frames` : `/admin/events/${id}/frames`} style={{ textDecoration: 'none' }}>
                <SemanticButton action="style-sections:manage-frame-assignments" variant="secondary">Manage frame assignments →</SemanticButton>
              </Link>
            </div>
          </div>
        )}
      </section>

      <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', overflow: 'hidden' }}>
        <div style={{ alignItems: 'flex-start', borderBottom: '1px solid var(--mantine-color-default-border)', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between', padding: '1.5rem' }}>
          <div>
            <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 style={{ margin: 0 }}>{isPartner ? t('Default Logos') : t('Event Logos')}</h3>
              {isEvent && partnerName ? (
                <StyleInheritanceIndicator
                  styleField="logos"
                  isOverridden={logosOverridden === true}
                  eventId={id}
                  partnerName={partnerName}
                />
              ) : null}
            </div>
          </div>
          <Link href={isPartner ? `/admin/partners/${id}/logos` : `/admin/events/${id}/logos`} style={{ textDecoration: 'none' }}>
            <SemanticButton action="style-sections:manage-logos">Manage Logos</SemanticButton>
          </Link>
        </div>

        {logos.length === 0 ? (
          <div style={{ padding: '1.5rem' }}>
            <StateBlock
              variant="empty"
              title={t('No logos assigned yet')}
              description={isPartner
                ? t('Set default logos that will be assigned to new events.')
                : t('Assign logos to display on different screens.')}
              action={
                <Link href={isPartner ? `/admin/partners/${id}/logos` : `/admin/events/${id}/logos`} style={{ textDecoration: 'none' }}>
                  <SemanticButton action="style-sections:assign-logos">Assign Logos</SemanticButton>
                </Link>
              }
            />
          </div>
        ) : (
          <div style={{ padding: '1.5rem' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: '1rem',
              }}
            >
              {SCENARIOS.map((scenario) => {
                const count = logos.filter((logo) => logo.scenario === scenario.id && logo.isActive).length;
                return <ScenarioCountCard key={scenario.id} name={scenario.name} count={count} />;
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }}>
              <Link href={isPartner ? `/admin/partners/${id}/edit#logos` : `/admin/events/${id}/logos`} style={{ textDecoration: 'none' }}>
                <SemanticButton action="style-sections:manage-logo-assignments" variant="secondary">Manage logo assignments →</SemanticButton>
              </Link>
            </div>
          </div>
        )}
      </section>

      {/* The Images library (camera#368): the pictures the picture fields choose from. */}
      <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', overflow: 'hidden' }}>
        <div style={{ alignItems: 'flex-start', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between', padding: '1.5rem' }}>
          <div>
            <h3 style={{ margin: 0 }}>{isPartner ? t('Partner Images') : t('Event Images')}</h3>
            <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: '0.5rem 0 0' }}>
              {isPartner
                ? t('The pictures the events of this partner can use: on the welcome page, the CTA page, in the email footer and on the giant screen.')
                : t('The pictures this event can use: on the welcome page, the CTA page, in the email footer and on the giant screen.')}
            </p>
          </div>
          <Link href={isPartner ? `/admin/partners/${id}/images` : `/admin/events/${id}/images`} style={{ textDecoration: 'none' }}>
            <SemanticButton action="style-sections:manage-images">Manage images</SemanticButton>
          </Link>
        </div>
      </section>
    </div>
  );
}
