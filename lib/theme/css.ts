/**
 * The event theme as CSS (camera#285): the custom properties a themed page sets on its wrapper, and the rules that carry them onto the
 * Mantine and GDS components inside it (cards, buttons, text, links). No colour literal lives here: every colour is a variable the wrapper
 * sets from the resolved theme, so the GDS colour gate stays green and the components stay the existing ones.
 * Pure; unit-tested in css.test.ts.
 */

import type { EventTheme } from '@/lib/theme/event-theme';

/** A font family name safe to put in a CSS font stack: letters, digits, spaces and hyphens only; anything else is dropped. */
export function safeFontFamily(family: string): string | null {
  const clean = family.replace(/[^A-Za-z0-9 \-]/g, '').trim();
  return clean ? clean : null;
}

export const SYSTEM_FONT_STACK = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** The Google Fonts stylesheet of a family (regular, semibold, bold), or null when the name is not a plain family name. */
export function googleFontHref(family: string): string | null {
  const clean = safeFontFamily(family);
  return clean ? `https://fonts.googleapis.com/css2?family=${clean.replace(/ /g, '+')}:wght@400;600;700&display=swap` : null;
}

const FONT_FORMATS: Record<string, string> = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };

/** The @font-face of a custom font file on the messmass origin; null for anything but an https font file with a known extension. */
export function fontFaceCss(family: string, url: string | null): string | null {
  const clean = safeFontFamily(family);
  if (!clean || !url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const format = FONT_FORMATS[parsed.pathname.split('.').pop()?.toLowerCase() ?? ''];
  if (parsed.protocol !== 'https:' || !format || /["'()\\\s]/.test(parsed.href)) return null;
  return `@font-face { font-family: '${clean}'; src: url('${parsed.href}') format('${format}'); font-display: swap; }`;
}

/** The font stack of the theme: its own family first (when it is a loaded or installed font), then the system stack. */
export function fontStack(theme: Pick<EventTheme, 'font'>): string {
  const family = safeFontFamily(theme.font.family);
  return family ? `'${family}', ${SYSTEM_FONT_STACK}` : SYSTEM_FONT_STACK;
}

/** The custom properties of a theme, to set as an element's `style`. */
export function themeVariables(theme: EventTheme): Record<string, string> {
  return {
    '--event-bg': theme.background,
    '--event-heading': theme.heading,
    '--event-muted': theme.headingMuted,
    '--event-card-bg': theme.cardBackground,
    '--event-card-text': theme.cardText,
    '--event-card-muted': theme.cardMuted,
    '--event-input-border': theme.inputBorder,
    '--event-card-border': theme.cardBorder,
    '--event-button-bg': theme.buttonBackground,
    '--event-button-text': theme.buttonText,
    '--event-button-ring': theme.buttonRing,
    '--event-control-accent': theme.controlAccent,
    '--event-control-accent-text': theme.controlAccentText,
    '--event-link': theme.link,
    '--event-radius': theme.radius,
    '--event-font': fontStack(theme),
  };
}

/**
 * The page colour behind everything, for the part of the screen the page box does not reach (camera#316). The GDS provider wraps the app in a
 * full-height div painted with Mantine's body colour (white), over the document's own background; on a phone with a floating bottom bar (iOS 26
 * Safari) the page box ends above the bar while that wrapper reaches below it, and a white band showed under the picture (owner, 2026-10-07).
 * So the document and Mantine's body colour take the page colour of the event, the way the messmass report does. A value that is not a hex colour
 * gives no rule.
 */
export function pageColourCss(background: string): string {
  return /^#[0-9a-f]{6}$/i.test(background)
    ? `html:root[data-mantine-color-scheme] { --mantine-color-body: ${background}; background: ${background}; }`
    : '';
}

/**
 * The rules that apply the variables to what is inside a `.event-theme` wrapper. Cards (Mantine Paper, which the GDS flow shell is) get
 * the card colours and the radius; filled buttons the button colours; text outside cards the heading colour on the page background.
 */
export const EVENT_THEME_CSS = `
.event-theme {
  background: var(--event-bg);
  color: var(--event-heading);
  font-family: var(--event-font);
  color-scheme: normal;
  /* Messmass has no separate muted-text token, so secondary page text uses the configured heading color. */
  --mantine-color-dimmed: var(--event-muted);
  /* Selection/focus controls use a distinct palette color so preserving a configured Messmass button fill cannot hide their state. */
  --gds-brand-primary: var(--event-control-accent);
  --gds-vibe-primary: var(--event-control-accent);
}
.event-theme .mantine-Paper-root,
.event-theme [data-event-card] {
  --mantine-color-body: var(--event-card-bg);
  --mantine-color-text: var(--event-card-text);
  --mantine-color-dimmed: var(--event-card-muted);
  --mantine-color-default-border: var(--event-card-border);
  background: var(--event-card-bg);
  color: var(--event-card-text);
  border-color: var(--event-card-border);
  border-radius: var(--event-radius);
}
.event-theme .mantine-Paper-root a:not(.mantine-Button-root),
.event-theme [data-event-card] a:not(.mantine-Button-root) {
  color: var(--event-link);
}
.event-theme {
  --mantine-font-family: var(--event-font);
  --mantine-font-family-headings: var(--event-font);
  --mantine-primary-color-filled: var(--event-control-accent);
  --mantine-primary-color-filled-hover: color-mix(in srgb, var(--event-control-accent) 86%, var(--event-control-accent-text));
}
.event-theme .mantine-Button-root {
  /* The Start button of the welcome page is the button of the whole flow (item 59 of the welcome page planning): a round pill with a ring, bold capitals and a soft glow. */
  --ring: 4px;
  --button-radius: 999px !important;
  height: auto;
  min-height: var(--button-height, 2.625rem);
  padding-block: 0.375rem;
  font-weight: 800 !important;
  letter-spacing: 0.06em !important;
  text-transform: uppercase !important;
}
/* The small buttons (two side by side, Google and Facebook) get a thinner ring, less padding and tighter letters so the capitals fit. */
.event-theme .mantine-Button-root[data-size='xs'],
.event-theme .mantine-Button-root[data-size='compact-xs'] {
  --ring: 2px;
  padding-inline: 0.625rem;
  letter-spacing: 0.02em !important;
}
.event-theme .mantine-Button-root[data-size='sm'],
.event-theme .mantine-Button-root[data-size='compact-sm'] {
  --ring: 3px;
  padding-inline: 0.625rem;
  letter-spacing: 0.02em !important;
}
/* The three buttons of the photo screen (Retake, Reset, Continue) share one row: compact like the small buttons, and wrapping onto a second row on a narrow phone instead of clipping their labels. */
.event-theme .reframe-actions {
  flex-wrap: wrap;
  justify-content: center;
}
.event-theme .reframe-actions .mantine-Button-root {
  --ring: 3px;
  padding-inline: 0.625rem;
  letter-spacing: 0.02em !important;
  flex: 1 1 auto;
}
.event-theme .mantine-Button-root .mantine-Button-label {
  white-space: normal;
  text-align: center;
  line-height: 1.2;
}
/* The main button: the Start design. */
.event-theme .mantine-Button-root:not([data-variant]),
.event-theme .mantine-Button-root[data-variant='filled'] {
  --button-bg: var(--event-button-bg) !important;
  --button-hover: color-mix(in srgb, var(--event-button-bg) 86%, var(--event-button-text)) !important;
  --button-color: var(--event-button-text) !important;
  --button-bd: var(--ring) solid var(--event-button-ring) !important;
}
.event-theme .mantine-Button-root:not([data-variant]):not(:disabled):not([data-disabled]),
.event-theme .mantine-Button-root[data-variant='filled']:not(:disabled):not([data-disabled]) {
  box-shadow: 0 0.5rem 1.5rem color-mix(in srgb, var(--event-button-bg) 45%, transparent);
}
/* The quieter button: the same design inverted, the label colour as the fill and the fill colour as the label, with the same ring. */
.event-theme .mantine-Button-root[data-variant='light'],
.event-theme .mantine-Button-root[data-variant='default'],
.event-theme .mantine-Button-root[data-variant='outline'] {
  --button-bg: var(--event-button-text) !important;
  --button-hover: color-mix(in srgb, var(--event-button-text) 86%, var(--event-button-bg)) !important;
  --button-color: var(--event-button-bg) !important;
  --button-bd: var(--ring) solid var(--event-button-ring) !important;
}
/* The chosen segment of a segmented control (how the photo fits the frame) is drawn in the selected-control colors. */
.event-theme .mantine-SegmentedControl-indicator {
  background: var(--event-control-accent);
}
.event-theme .mantine-SegmentedControl-label[data-active] {
  color: var(--event-control-accent-text) !important;
}
/* An alert inside a themed page (a status or an error on a page) is a card of the event too, not Mantine's blue or yellow box. */
.event-theme .mantine-Alert-root {
  --alert-bg: var(--event-card-bg);
  --alert-color: var(--event-card-text);
  --alert-bd: 1px solid var(--event-card-border);
  background: var(--event-card-bg);
  color: var(--event-card-text);
  border: 1px solid var(--event-card-border);
  border-radius: var(--event-radius);
}
/* The notices of the capture flow (components/capture/notify.ts) are drawn by Mantine at the root of the page, outside the wrapper, so the theme's variables are also set on the
   document while a themed page is shown (EventThemeScope). They are cards of the event like every other message: its card colours, text, radius and font, not a white box of
   another style. The tone stays as the thin bar at the edge. */
.mantine-Notification-root {
  background: var(--event-card-bg);
  color: var(--event-card-text);
  border: 1px solid var(--event-card-border);
  border-radius: var(--event-radius);
  font-family: var(--event-font);
  --mantine-color-text: var(--event-card-text);
  --mantine-color-dimmed: var(--event-card-muted);
}
.mantine-Notification-description {
  color: var(--event-card-text);
}
.mantine-Notification-closeButton {
  color: var(--event-card-muted);
}
/* A ticked checkbox uses the configured selection color independent of the configured button fill. */
.event-theme .mantine-Checkbox-root {
  --checkbox-color: var(--event-control-accent) !important;
  --checkbox-icon-color: var(--event-control-accent-text) !important;
}
.event-theme .mantine-Input-input,
.event-theme .mantine-TextInput-input {
  background: var(--event-card-bg);
  color: var(--event-card-text);
  border-color: var(--event-input-border);
}
/* An example in an empty field is quieter than typed text, so nobody takes it for an answer (finding U-07). */
.event-theme .mantine-Input-input::placeholder,
.event-theme .mantine-TextInput-input::placeholder {
  color: color-mix(in srgb, var(--event-card-text) 62%, var(--event-card-bg));
  opacity: 1;
  font-style: italic;
}
/* A consent is ticked by a touch anywhere on its card (finding U-14); a link inside stays a link. */
.event-theme [data-consent-card] {
  position: relative;
}
.event-theme [data-consent-card] .mantine-Checkbox-label::before {
  content: '';
  position: absolute;
  inset: 0;
}
.event-theme [data-consent-card] a {
  position: relative;
  z-index: 1;
  overflow-wrap: anywhere;
}
.event-theme [data-consent-card] .mantine-Checkbox-label {
  overflow-wrap: anywhere;
}
/* The main button of a page stays in view at the bottom of a small or sideways phone while the page scrolls under it (finding U-16). */
.event-theme [data-stage-actions] {
  position: sticky;
  bottom: 0;
  z-index: 2;
  padding-block: 0.5rem max(0.5rem, var(--gds-safe-area-inset-bottom, 0px));
  background: var(--event-card-bg);
}
.event-theme [data-stage-actions='page'] {
  background: var(--event-bg);
}
/* A field that gets the focus is not left under that button. */
.event-theme [data-event-stage] input {
  scroll-margin-block: 5rem;
}
/* Where the user is in the photo steps (finding U-22). */
.event-theme [data-step-mark] {
  border: 2px solid currentColor;
  opacity: 0.75;
}
.event-theme [data-step-mark][data-active] {
  /* The heading colour reads on the page by design; the accent can be the page colour itself. */
  background: var(--event-heading);
  border-color: var(--event-heading);
  color: var(--event-bg);
  opacity: 1;
}
/* The three ways a photo fills its frame share one row: a long word wraps, it is never cut (finding U-17). */
.event-theme .mantine-SegmentedControl-label {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding-inline: 0.25rem;
  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.15;
  text-align: center;
}
/* Notices also sit at the top on the pages around the photo steps: at the bottom they cover the main button. */
html[data-app-zoom-lock] .mantine-Notifications-root {
  top: max(var(--mantine-spacing-md), var(--gds-safe-area-inset-top));
  bottom: auto;
  left: 50%;
  right: auto;
  transform: translateX(-50%);
}
/* Everything that is pressed on a phone is at least 44 points high, and a field is written in 16 so the browser does not zoom into it (finding U-23). */
@media (max-width: 767px), (pointer: coarse) {
  .event-theme .mantine-Button-root {
    min-height: max(2.75rem, var(--button-height, 2.75rem));
  }
  .event-theme .mantine-Input-input,
  .event-theme .mantine-TextInput-input {
    min-height: 2.75rem;
    font-size: 1rem;
  }
  .event-theme .mantine-SegmentedControl-label {
    min-height: 2.75rem;
  }
  .mantine-Notification-closeButton {
    min-width: 2.75rem;
    min-height: 2.75rem;
  }
}
.event-theme .mantine-AppShell-header {
  background: transparent;
  color: var(--event-heading);
  border-color: color-mix(in srgb, var(--event-heading) 22%, transparent);
}
.event-theme .mantine-AppShell-main {
  background: transparent;
}
.event-theme [data-event-stage] .mantine-Badge-root {
  display: none;
}
/* A smaller stage, so a whole step fits above the browser bar of a phone: tighter spacing, smaller titles. */
.event-theme [data-event-stage] {
  --mantine-spacing-lg: 1rem;
  --mantine-spacing-md: 0.75rem;
  --mantine-h2-font-size: 1.5rem;
  --mantine-h4-font-size: 1rem;
}
/* On a low window (a small phone, a phone on its side) the stage loses air before it loses its button. */
@media (max-height: 680px) {
  .event-theme [data-event-stage] {
    --mantine-spacing-lg: 0.75rem;
    --mantine-spacing-md: 0.5rem;
    --mantine-spacing-sm: 0.5rem;
  }
}
/* On a narrow phone (375 points and less) the two do not fit side by side without clipping a label: one under the other. */
@media (max-width: 380px) {
  .event-theme [data-event-stage] .mantine-SimpleGrid-root:has(> a.mantine-Button-root[href*='provider=']) {
    grid-template-columns: minmax(0, 1fr) !important;
  }
}
/* The Google and Facebook buttons sit side by side, so the mark and the name are centred together, not pushed to the two edges. */
.event-theme [data-event-stage] a.mantine-Button-root[href*='provider='] .mantine-Button-inner {
  justify-content: center;
  gap: 0.5rem;
}
.event-theme [data-event-stage] a.mantine-Button-root[href*='provider='] .mantine-Button-label {
  flex: 0 1 auto;
}
`;
