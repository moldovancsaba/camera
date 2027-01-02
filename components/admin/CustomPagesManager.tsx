/**
 * Custom Pages Manager Component
 * 
 * Manages custom page flows for events (onboarding and thank you pages)
 * Includes add/edit/delete/reorder functionality
 * 
 * Why separate component:
 * - Keeps event edit page manageable
 * - Encapsulates page management logic
 * - Reusable across admin interfaces
 */

'use client';

import SemanticButton from '@/components/gds/CameraSemanticButton';
import { useState } from 'react';
import { LabelTag } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import VisibilityStatusIcon from '@/components/gds/VisibilityStatusIcon';
import ImagePicker from '@/components/admin/library/ImagePicker';
import { CustomPageType, type CustomPage, type FrameMessageSelectionDisplay, generateId, generateTimestamp } from '@/lib/db/schemas';
import { DEFAULT_APPROVAL_TEXTS, DEFAULT_REDIRECTING_TEXT } from '@/lib/events/page-texts';
import { canMoveJourneyRow, customiseDefault, effectiveJourney, hasSeparateSubmit, journeyRowIndexByPageId, moveJourneyRow, renumberJourney, setSubmitSeparate, type JourneyContext } from '@/lib/events/journey';
import { DEFAULT_FRAME_MESSAGE_SELECTION_PAGE_ID, dedupeActiveRolePages } from '@/lib/events/default-pages';
import { CHECKBOX_KINDS, modeOf, settingsToStore, type CheckboxKind, type CheckboxMode, type EffectiveCheckboxes, type StoredCheckboxSettings } from '@/lib/events/checkbox-settings';
import CheckboxSettingsFields, { type CheckboxModes } from '@/components/admin/CheckboxSettingsFields';
import WelcomeCompositionEditor from '@/components/admin/WelcomeCompositionEditor';
import { validateWelcomeElements, welcomeElementsFromLegacy, type WelcomeElement } from '@/lib/events/welcome-composition';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminShellText } from '@/lib/i18n/admin-shell';
import type { PickerLevel } from '@/lib/library/picker';
import JourneyPagePreview from '@/components/admin/JourneyPagePreview';
import styles from '@/components/admin/CustomPagesManager.module.css';
import type { EventThemePreview } from '@/lib/theme/event-theme';

export interface CustomPagesManagerProps {
  eventId?: string;
  /** The shared image library used by this journey's visual composition. */
  pickerLevel?: PickerLevel;
  journeyTitle?: string;
  allowConsentPages?: boolean;
  /** Parent journeys can position event-owned consent and identity pages, but cannot edit their event-specific policy or copy. */
  allowEditingEventSpecificDefaults?: boolean;
  /** Render the same page list for a reusable parent journey, with child-owned policy explained explicitly. */
  parentJourney?: boolean;
  /** Consent policy is event-owned and is not part of a reusable journey template. */
  allowConsentSettings?: boolean;
  initialDefaultPageOrders?: Record<string, number>;
  /** Event-generated slideshow artwork used by the welcome screen. */
  eventWelcomeScreenUrl?: string;
  eventTheme?: EventThemePreview;
  initialPages: CustomPage[];
  /** What decides which default pages the event gets (`GET /api/events/<id>`): with it the list is the journey as the user goes through it (camera#378). */
  journeyContext?: JourneyContext;
  /**
   * The event's own choices for the settings of the checkboxes (issue 558, lib/events/checkbox-settings.ts), as stored: `acceptanceOnWhoAreYou` (the acceptance sentence on the Who-are-you page, issue 523) and `galleryConsent`
   * (the permission to show a photo in the public gallery, issue 554) are `true`, `false` or `null` (no choice: follow the partner); `consentSettings` holds the rest (the three documents of the default consent page, and "required" of
   * the acceptance sentence and of the gallery permission). `partnerCheckboxes` is what the event would get if it followed its partner, so "Same as the partner" can say what it gives. One value for each kind: the
   * Accept page editor (including its settings action when the page is merged into Who-are-you) reads and writes the same value; all are saved with Save Pages.
   */
  acceptanceOnWhoAreYou?: boolean | null;
  galleryConsent?: boolean | null;
  consentSettings?: StoredCheckboxSettings | null;
  partnerCheckboxes?: EffectiveCheckboxes;
  frameMessageSelectionDisplay?: FrameMessageSelectionDisplay;
  onSave: (pages: CustomPage[], options: { acceptanceOnWhoAreYou: boolean | null; galleryConsent: boolean | null; consentSettings: StoredCheckboxSettings | null; frameMessageSelectionDisplay: FrameMessageSelectionDisplay; defaultPageOrders?: Record<string, number> }) => Promise<void>;
}

function Field({
  label,
  value,
  onChange,
  required,
  placeholder,
  type = 'text',
  helper,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  type?: string;
  helper?: string;
}) {
  return (
    <label style={{ display: 'grid', gap: '0.35rem', fontWeight: 700 }}>
      {label}
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        required={required}
        placeholder={placeholder}
        style={{ minHeight: 44, padding: '0 0.75rem' }}
      />
      {helper ? <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', fontWeight: 400 }}>{helper}</span> : null}
    </label>
  );
}

function Area({
  label,
  value,
  onChange,
  required,
  placeholder,
  rows = 3,
  helper,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  rows?: number;
  helper?: string;
}) {
  return (
    <label style={{ display: 'grid', gap: '0.35rem', fontWeight: 700 }}>
      {label}
      <textarea
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        required={required}
        placeholder={placeholder}
        rows={rows}
        style={{ padding: '0.75rem' }}
      />
      {helper ? <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem', fontWeight: 400 }}>{helper}</span> : null}
    </label>
  );
}

function Check({
  checked,
  onChange,
  label,
  helper,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  helper?: string;
  disabled?: boolean;
}) {
  return (
    <label style={{ display: 'grid', gap: '0.35rem', opacity: disabled ? 0.55 : 1 }}>
      <span style={{ alignItems: 'center', display: 'flex', gap: '0.5rem', fontWeight: 700 }}>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.currentTarget.checked)} />
        {label}
      </span>
      {helper ? <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem' }}>{helper}</span> : null}
    </label>
  );
}

function DividerLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ borderTop: '1px solid var(--mantine-color-default-border)', paddingTop: '1rem' }}>
      <strong>{children}</strong>
    </div>
  );
}

/** The two arrows that move a row one place up or down (an own page or a default page, issue 535). */
function MoveButtons({ canUp, canDown, onUp, onDown }: { canUp: boolean; canDown: boolean; onUp: () => void; onDown: () => void }) {
  return (
    <div style={{ display: 'grid', gap: '0.25rem' }}>
      <SemanticButton action="custom-pages:move-up" type="button" variant="secondary" size="compact-xs" onClick={onUp} disabled={!canUp} title="Move up">
        ▲
      </SemanticButton>
      <SemanticButton action="custom-pages:move-down" type="button" variant="secondary" size="compact-xs" onClick={onDown} disabled={!canDown} title="Move down">
        ▼
      </SemanticButton>
    </div>
  );
}

export default function CustomPagesManager({ eventId, pickerLevel, journeyTitle: journeyTitleProp, allowConsentPages = true, allowEditingEventSpecificDefaults = true, parentJourney = false, allowConsentSettings = true, initialDefaultPageOrders, eventWelcomeScreenUrl, eventTheme, initialPages, journeyContext, acceptanceOnWhoAreYou = null, galleryConsent = null, consentSettings = null, partnerCheckboxes, frameMessageSelectionDisplay = 'automatic', onSave }: CustomPagesManagerProps) {
  const language = useUiLanguage();
  const journeyTitle = journeyTitleProp ?? adminShellText('Event User Journey', language);
  const assetLevel: PickerLevel = pickerLevel ?? (eventId ? { scope: 'event', eventId } : { scope: 'global' });
  const [pages, setPages] = useState<CustomPage[]>(initialPages);
  // One value for each kind of checkbox (issue 558): the list at the top and the page editors that show a kind (the Who-are-you page's acceptance, the consent page's acceptance and gallery permission)
  // read and write it here, so they are always the same one. "" is no choice of its own: the event follows its partner.
  const [modes, setModes] = useState<CheckboxModes>(() => {
    const holder = { acceptanceOnWhoAreYou, galleryConsent, consentSettings };
    return Object.fromEntries(CHECKBOX_KINDS.map((kind) => [kind, modeOf(holder, kind)])) as CheckboxModes;
  });
  const changeMode = (kind: CheckboxKind, mode: CheckboxMode) => setModes((current) => ({ ...current, [kind]: mode }));
  // Where the default pages are (issue 535): the places the editor saved, changed here by the up/down buttons and saved with Save Pages. Null: the default places.
  const [defaultOrders, setDefaultOrders] = useState<Record<string, number> | null>(journeyContext?.defaultOrders ?? initialDefaultPageOrders ?? null);
  const [selectionDisplay, setSelectionDisplay] = useState<FrameMessageSelectionDisplay>(frameMessageSelectionDisplay);
  const [showModal, setShowModal] = useState(false);
  const [editingPage, setEditingPage] = useState<CustomPage | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  /**
   * Add [Take Photo] placeholder if not present
   * This represents the capture step and is ALWAYS FIRST in ordering (order: 0)
   * 
   * Design: [Take Photo] starts the playlist by design
   * - Onboarding pages get negative orders (-3, -2, -1)
   * - [Take Photo] is always order 0
   * - Thank you pages get positive orders (1, 2, 3)
   */
  const ensureTakePhotoPlaceholder = (pageList: CustomPage[]): CustomPage[] => {
    const hasTakePhoto = pageList.some(p => p.pageType === CustomPageType.TAKE_PHOTO);
    if (!hasTakePhoto) {
      const now = generateTimestamp();
      // [Take Photo] always at order 0, shift existing pages
      const adjustedPages = pageList.map(p => ({
        ...p,
        order: p.order >= 0 ? p.order + 1 : p.order  // Shift positive orders up
      }));
      
      return [
        {
          pageId: generateId(),
          pageType: CustomPageType.TAKE_PHOTO,
          order: 0,  // Always first
          isActive: true,
          config: {
            title: '[Take Photo]',
            description: '',
            buttonText: '',
          },
          createdAt: now,
          updatedAt: now,
        },
        ...adjustedPages,
      ];
    }
    return pageList;
  };

  // Get pages sorted by order, with [Take Photo] placeholder always first
  const pagesWithPlaceholder = ensureTakePhotoPlaceholder(pages);
  const sortedPages = [...pagesWithPlaceholder].sort((a, b) => a.order - b.order);
  // Build the full journey for ordering rules, including defaults and built-in steps. The visible list below shows only standalone pages.
  const acceptanceEnabled = modes.acceptance === ''
    ? (partnerCheckboxes?.acceptance.shown ?? acceptanceOnWhoAreYou === true)
    : modes.acceptance !== 'off';
  const rows = journeyContext
    ? effectiveJourney(pagesWithPlaceholder, { ...journeyContext, defaultOrders, acceptanceOnWhoAreYou: acceptanceEnabled, includeFrameMessageSelectionPage: true })
    : sortedPages.map((page) => ({ kind: 'own' as const, page }));
  // When the acceptance is attached to the Who-are-you page, the Accept page is intentionally absent from the journey list. Keep its editor reachable as configuration, without presenting it as another step.
  const consentSettingsRow = journeyContext && acceptanceEnabled
    ? effectiveJourney(pagesWithPlaceholder, { ...journeyContext, defaultOrders, acceptanceOnWhoAreYou: false, includeFrameMessageSelectionPage: true }).find((row) => row.kind !== 'step' && row.page.pageType === CustomPageType.ACCEPT)
    : undefined;
  const consentSettingsPage = consentSettingsRow && consentSettingsRow.kind !== 'step' ? consentSettingsRow.page : undefined;
  // Built-in follow-up behavior is configured in its own settings sections; the journey list is for pages guests can visit and editors can arrange.
  // Keep the full rows above for ordering rules, but render only actual pages.
  const pageRows = rows.flatMap((row) => row.kind === 'step' ? [] : [{ row }]);

  /** Customise a default page in place. If an own page of that type already exists, promote it to the default's position instead of creating a duplicate. */
  const handleCustomise = (page: CustomPage) => {
    const existing = pages.find((candidate) => candidate.isActive && candidate.pageType === page.pageType);
    setEditingPage(existing ? { ...existing, order: page.order } : customiseDefault(page));
    setShowModal(true);
  };

  /**
   * Open modal to add new page
   * 
   * New pages start at order 1 (after [Take Photo] at order 0)
   * User can then reorder to move before (negative) or after (positive) [Take Photo]
   */
  const handleAddPage = (type: CustomPageType) => {
    if (type === CustomPageType.TAKE_PHOTO) return; // Can't manually add

    // Accept and Who-are-you each represent one journey role. Reopen its existing page instead of creating another copy.
    if (type === CustomPageType.ACCEPT || type === CustomPageType.WHO_ARE_YOU) {
      const existing = pages.find((candidate) => candidate.isActive && candidate.pageType === type);
      if (existing) {
        setEditingPage(existing);
        setShowModal(true);
        return;
      }
    }

    // The default Accept and Who-are-you pages already serve these roles. Adding the same page type should customise that step, not create a second copy beside it.
    if (type === CustomPageType.ACCEPT || type === CustomPageType.WHO_ARE_YOU) {
      const defaultRow = rows.find((row) => row.kind === 'default' && row.page.pageType === type);
      if (defaultRow?.kind === 'default') {
        handleCustomise(defaultRow.page);
        return;
      }
    }

    const now = generateTimestamp();
    // Find the highest order to add at the end
    const maxOrder = pages.length > 0 ? Math.max(...pages.map(p => p.order)) : 0;
    const minOrder = pages.length > 0 ? Math.min(...pages.map(p => p.order)) : 0;
    
    const defaultTitle =
      type === CustomPageType.WHO_ARE_YOU
        ? 'Who are you?'
        : type === CustomPageType.ACCEPT
          ? 'Please accept'
          : type === CustomPageType.RESTART
            ? 'Ready for the next photo?'
            : type === CustomPageType.WELCOME
              ? 'Welcome'
              : 'Next step';

    const newPage: CustomPage = {
      pageId: generateId(),
      pageType: type,
      order: type === CustomPageType.WELCOME ? minOrder - 1 : maxOrder + 1,  // Step 0 goes first, any other page at the end
      isActive: true,
      config: {
        title: defaultTitle,
        description: '',
        buttonText: 'Next',
        ...(type === CustomPageType.WHO_ARE_YOU && {
          nameLabel: 'Your Name',
          emailLabel: 'Your Email',
        }),
        ...(type === CustomPageType.ACCEPT && {
          checkboxText: 'I have read and agree to the terms above.',
        }),
        ...(type === CustomPageType.CTA && {
          checkboxText: '',
        }),
        ...(type === CustomPageType.RESTART && {
          buttonText: 'Start again',
          restartButtonText: 'Start again',
        }),
        ...(type === CustomPageType.WELCOME && {
          buttonText: 'Start',
        }),
      },
      createdAt: now,
      updatedAt: now,
    };

    setEditingPage(newPage);
    setShowModal(true);
  };

  /**
   * Open modal to edit existing page
   */
  const handleEditPage = (page: CustomPage) => {
    // An own Accept or Who-are-you page alongside its generated default is the event's edited version of that step. Keep it in the default's slot when it is saved.
    const matchingDefault = rows.find((row) => row.kind === 'default' && row.page.pageType === page.pageType);
    setEditingPage(matchingDefault?.kind === 'default' ? { ...page, order: matchingDefault.page.order } : page);
    setShowModal(true);
  };

  /**
   * Save page (add or update)
   */
  const handleSavePage = (page: CustomPage) => {
    const existingIndex = pages.findIndex(p => p.pageId === page.pageId);
    
    if (existingIndex >= 0) {
      // Update existing
      const updated = [...pages];
      updated[existingIndex] = { ...page, updatedAt: generateTimestamp() };
      setPages(updated);
    } else {
      // Add new
      setPages([...pages, page]);
    }

    setShowModal(false);
    setEditingPage(null);
  };

  /** Required consent and identity steps stay governed by event policy. Other journey pages can be hidden without deleting their reusable configuration. */
  const handleTogglePageVisibility = (pageId: string) => {
    setPages((current) => current.map((page) => page.pageId === pageId
      ? { ...page, isActive: !page.isActive, updatedAt: generateTimestamp() }
      : page));
  };

  /**
   * Delete page
   */
  const handleDeletePage = (pageId: string) => {
    if (!confirm('Delete this page? This cannot be undone.')) return;

    const filtered = pages.filter(p => p.pageId !== pageId);
    if (journeyContext && defaultOrders && Object.keys(defaultOrders).length > 0) {
      // The default pages have saved places: number them together with the own pages that remain, so both keep one order.
      const numbered = renumberJourney(effectiveJourney(ensureTakePhotoPlaceholder(filtered), { ...journeyContext, defaultOrders, includeFrameMessageSelectionPage: true }));
      setPages(numbered.pages);
      setDefaultOrders(numbered.defaultOrders);
      return;
    }
    // Reorder remaining pages
    const reordered = filtered.map((p, index) => ({ ...p, order: index }));
    setPages(reordered);
  };

  /**
   * Move a row (an own page or a default page) one place up or down. With the journey known, every page row is numbered together (own pages and default pages), a default page keeps being
   * a default and only its place is saved (issue 535); moving the take-photo page above a default automatically separates the later save step.
   */
  const handleMove = (pageId: string, direction: -1 | 1) => {
    const rowIndex = journeyRowIndexByPageId(rows, pageId);
    if (rowIndex < 0) return;
    if (journeyContext) {
      const moved = moveJourneyRow(rows, rowIndex, direction);
      if (!moved) return;
      setPages(moved.pages);
      setDefaultOrders(moved.defaultOrders);
      return;
    }
    const index = sortedPages.findIndex((page) => page.pageId === pageId);
    const other = index + direction;
    if (index < 0 || other < 0 || other >= sortedPages.length) return;
    const newPages = [...sortedPages];
    [newPages[index], newPages[other]] = [newPages[other], newPages[index]];
    setPages(newPages.map((p, i) => ({ ...p, order: i })));
  };

  /** Whether the row can move one place up or down: the journey says (a default page stays before the photo), without it the own pages only. */
  const canMove = (pageId: string, direction: -1 | 1): boolean => {
    const rowIndex = journeyRowIndexByPageId(rows, pageId);
    if (rowIndex < 0) return false;
    if (journeyContext) return canMoveJourneyRow(rows, rowIndex, direction);
    const index = sortedPages.findIndex((page) => page.pageId === pageId);
    return index >= 0 && index + direction >= 0 && index + direction < sortedPages.length;
  };

  /**
   * The checkbox "Submit is part of this page" on the Take Photo page (issue 535): ticked (the default) the photo is saved when the user presses Continue after the reframe; unticked a Submit
   * step is put right after the Take Photo page and the pages between the two run after the photo is taken and before it is saved. It takes effect at once in the list and is saved with Save Pages.
   */
  const handleSubmitInPage = (inPage: boolean) => {
    const separate = !inPage;
    if (separate === hasSeparateSubmit(rows)) return;
    if (journeyContext) {
      const changed = setSubmitSeparate(rows, separate);
      setPages(changed.pages);
      setDefaultOrders(Object.keys(changed.defaultOrders).length > 0 || defaultOrders ? changed.defaultOrders : null);
      return;
    }
    // Without the journey (an editor that does not know it) only the own pages exist: the Submit page goes right after the Take Photo page.
    const withoutSubmit = sortedPages.filter((page) => page.pageType !== CustomPageType.SUBMIT);
    if (!separate) {
      setPages(withoutSubmit.map((page, index) => ({ ...page, order: index })));
      return;
    }
    const photoAt = withoutSubmit.findIndex((page) => page.pageType === CustomPageType.TAKE_PHOTO);
    const now = generateTimestamp();
    const marker: CustomPage = { pageId: generateId(), pageType: CustomPageType.SUBMIT, order: 0, isActive: true, config: { title: '[Submit]', description: '', buttonText: '' }, createdAt: now, updatedAt: now };
    const next = [...withoutSubmit];
    next.splice(photoAt === -1 ? next.length : photoAt + 1, 0, marker);
    setPages(next.map((page, index) => ({ ...page, order: index })));
  };

  /**
   * Save all pages to event
   */
  const handleSaveAll = async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      // Ensure [Take Photo] placeholder exists
      const pagesWithPlaceholder = dedupeActiveRolePages(ensureTakePhotoPlaceholder(pages));
      const pagesToSave = pagesWithPlaceholder.map((p) => ({
        ...p,
        order: typeof p.order === 'number' && Number.isFinite(p.order) ? p.order : Number(p.order),
      }));
      await onSave(pagesToSave, { ...settingsToStore(modes), frameMessageSelectionDisplay: selectionDisplay, ...(defaultOrders ? { defaultPageOrders: defaultOrders } : {}) });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Failed to save pages. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', padding: '1.5rem' }}>
      <div style={{ display: 'grid', gap: '1.5rem', gridTemplateColumns: 'minmax(0, 1fr)' }}>
        {saveError ? <InlineAlert title="Could not save pages" message={saveError} severity="error" /> : null}
        <div style={{ alignItems: 'flex-start', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between' }}>
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <h2 style={{ margin: 0 }}>{journeyTitle}</h2>
            <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: 0 }}>
              {parentJourney
                ? 'Edit this reusable journey once with the shared page editor. Inherited partners and events receive its flow changes. Consent wording, identity collection and required policy remain configured by each event.'
                : journeyContext
                  ? 'The pages a user visits, in order. A default page is used until you customise it. Fixed steps such as approval, e-mails and the public photo page are managed in their dedicated settings.'
                : 'Configure the pages of the user journey for this event'}
            </p>
          </div>
          <SemanticButton
            action="custom-pages:save-all"
            type="button"
          onClick={handleSaveAll}
          disabled={isSaving}
        >
          {isSaving ? 'Saving...' : 'Save Pages'}
          </SemanticButton>
          {allowConsentSettings && consentSettingsPage && !rows.some((row) => row.kind !== 'step' && row.page.pageType === CustomPageType.ACCEPT) ? (
            <SemanticButton action="custom-pages:edit-accept-settings" type="button" size="xs" variant="secondary" onClick={() => handleCustomise(consentSettingsPage)}>
              Edit Accept page settings
            </SemanticButton>
          ) : null}
        </div>

      {/* Page List */}
        <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'minmax(0, 1fr)' }}>
        {pageRows.map(({ row }, index) => {
          if (row.kind === 'default') {
            if (row.page.pageId === DEFAULT_FRAME_MESSAGE_SELECTION_PAGE_ID) {
              return (
                <article key={row.page.pageId} style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }} data-frame-message-selection-settings>
                  <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between' }}>
                    <MoveButtons canUp={canMove(row.page.pageId, -1)} canDown={canMove(row.page.pageId, 1)} onUp={() => handleMove(row.page.pageId, -1)} onDown={() => handleMove(row.page.pageId, 1)} />
                    <div style={{ display: 'grid', flex: '1 1 16rem', gap: '0.25rem', minWidth: 0 }}>
                      <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <code style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem' }}>#{index + 1}</code>
                        <LabelTag tone="info" label="Built in" />
                        <LabelTag tone="neutral" label="frame-message-selection" />
                      </div>
                      <strong style={{ fontSize: '0.875rem' }}>Frame and message selection</strong>
                      <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem' }}>
                        Move this page anywhere in the user journey. Before or after Take Photo, the choice is for this photo: after Take Photo it is asked before the photo is sent. Message-only mode lists every available message and automatically uses a frame that carries it.
                      </span>
                    </div>
                    <label style={{ display: 'grid', flex: '1 1 16rem', gap: '0.35rem', gridTemplateColumns: 'minmax(0, 1fr)', maxWidth: '24rem', minWidth: 0 }}>
                      <span>Frame and message choices on this page</span>
                      <select style={{ maxWidth: '100%', width: '100%' }} value={selectionDisplay} onChange={(event) => setSelectionDisplay(event.currentTarget.value as FrameMessageSelectionDisplay)}>
                        <option value="automatic">Follow the Frames page settings</option>
                        <option value="show">Let users choose frame and message when available</option>
                        <option value="hide">Hide frame choices; follow the Frames page for messages</option>
                        <option value="messages-only">Hide frame choices; show all available messages</option>
                      </select>
                    </label>
                  </div>
                </article>
              );
            }
            return (
              <article key={row.page.pageId} style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
                <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between' }}>
                  <MoveButtons canUp={canMove(row.page.pageId, -1)} canDown={canMove(row.page.pageId, 1)} onUp={() => handleMove(row.page.pageId, -1)} onDown={() => handleMove(row.page.pageId, 1)} />
                  {/* The text keeps at least 12rem; on a narrow screen the Customise button wraps under it instead of squeezing the text to one word a line. */}
                  <div style={{ display: 'grid', flex: '1 1 12rem', gap: '0.25rem', minWidth: 0 }}>
                    <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <code style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem' }}>#{index + 1}</code>
                      <LabelTag tone="info" label="Default" />
                      <LabelTag tone="neutral" label={row.page.pageType} />
                    </div>
                    <strong style={{ fontSize: '0.875rem' }}>{row.page.config.title || '[Untitled]'}</strong>
                    <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem' }}>{row.reason}</span>
                  </div>
                  {(row.page.pageType === CustomPageType.ACCEPT || row.page.pageType === CustomPageType.WHO_ARE_YOU) && !allowEditingEventSpecificDefaults
                    ? <LabelTag tone="neutral" label="Configured per event" />
                    : <SemanticButton action="custom-pages:customise-default" type="button" size="xs" variant="secondary" onClick={() => handleCustomise(row.page)}>
                      Customise
                    </SemanticButton>}
                </div>
              </article>
            );
          }
          const page = row.page;
          if (page.pageType === CustomPageType.SUBMIT) {
            return (
              <article key={page.pageId} style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
                <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
                  <MoveButtons canUp={canMove(page.pageId, -1)} canDown={canMove(page.pageId, 1)} onUp={() => handleMove(page.pageId, -1)} onDown={() => handleMove(page.pageId, 1)} />
                  <div style={{ display: 'grid', flex: '1 1 12rem', gap: '0.25rem', minWidth: 0 }}>
                    <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <code style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem' }}>#{index + 1}</code>
                      <LabelTag tone="neutral" label="submit" />
                    </div>
                    <strong style={{ fontSize: '0.875rem' }}>[Submit]</strong>
                    <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem' }}>The photo is saved here. The pages above this step and below the Take Photo page run after the photo is taken and before it is saved. To take this step away, tick &quot;Submit is part of this page&quot; on the Take Photo page.</span>
                  </div>
                </div>
              </article>
            );
          }
          return (
              <article
              key={page.pageId}
                style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}
            >
              {/* Order indicators */}
                <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '1rem' }}>
                  <MoveButtons canUp={canMove(page.pageId, -1)} canDown={canMove(page.pageId, 1)} onUp={() => handleMove(page.pageId, -1)} onDown={() => handleMove(page.pageId, 1)} />

              {/* Page info */}
                  <div style={{ display: 'grid', flex: '1 1 10rem', gap: '0.25rem', minWidth: 0, overflowWrap: 'anywhere' }}>
                    <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <code style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem' }}>
                    #{index + 1}
                      </code>
                      <LabelTag tone="neutral" label={page.pageType} />
                      {page.isActive ? null : <VisibilityStatusIcon isVisible={false} />}
                    </div>
                    <strong style={{ fontSize: '0.875rem' }}>
                    {page.config.title || '[Untitled]'}
                    </strong>
                  </div>

              {/* Actions */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    {page.pageType !== CustomPageType.TAKE_PHOTO
                      && page.pageType !== CustomPageType.ACCEPT
                      && page.pageType !== CustomPageType.WHO_ARE_YOU ? (
                        <SemanticButton
                          action={page.isActive ? 'custom-pages:hide' : 'custom-pages:show'}
                          type="button"
                          size="xs"
                          variant="secondary"
                          aria-pressed={page.isActive}
                          onClick={() => handleTogglePageVisibility(page.pageId)}
                        >
                          {page.isActive ? 'Hide page' : 'Show page'}
                        </SemanticButton>
                      ) : null}
                    <SemanticButton
                      action="custom-pages:edit"
                      type="button"
                      size="xs"
                      variant="secondary"
                  onClick={() => handleEditPage(page)}
                >
                  Edit
                    </SemanticButton>
                {page.pageType !== CustomPageType.TAKE_PHOTO && (
                      <SemanticButton
                        action="custom-pages:delete"
                        type="button"
                        size="xs"
                        variant="danger"
                    onClick={() => handleDeletePage(page.pageId)}
                  >
                    Delete
                      </SemanticButton>
                )}
                  </div>
                </div>
              </article>
          );
        })}
        </div>

      {/* Add Page Buttons */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          {allowConsentPages ? <SemanticButton
            action="custom-pages:add-who-are-you"
            type="button"
            variant="secondary"
          onClick={() => handleAddPage(CustomPageType.WHO_ARE_YOU)}
        >
          + Who Are You
          </SemanticButton> : null}
          {allowConsentPages ? <SemanticButton
            action="custom-pages:add-accept"
            type="button"
            variant="secondary"
          onClick={() => handleAddPage(CustomPageType.ACCEPT)}
        >
          + Accept/Terms
          </SemanticButton> : null}
          <SemanticButton
            action="custom-pages:add-cta"
            type="button"
            variant="secondary"
          onClick={() => handleAddPage(CustomPageType.CTA)}
        >
          + CTA
          </SemanticButton>
          <SemanticButton
            action="custom-pages:add-welcome"
            type="button"
            variant="secondary"
            onClick={() => handleAddPage(CustomPageType.WELCOME)}
          >
            + Welcome (step 0)
          </SemanticButton>
          <SemanticButton
            action="custom-pages:add-restart"
            type="button"
            variant="secondary"
          onClick={() => handleAddPage(CustomPageType.RESTART)}
        >
          + Restart
          </SemanticButton>
        </div>

      {/* Edit Modal - Rendered via Portal to avoid nested form */}
        {showModal && editingPage !== null ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="custom-page-editor-title"
          style={{ background: 'var(--gds-overlay-scrim)', inset: 0, display: 'grid', placeItems: 'center', padding: '1rem', position: 'fixed', zIndex: 1000 }}
        >
          <div className={styles.editorDialog}>
          <h2 id="custom-page-editor-title" className={styles.dialogTitle}>{editingPage ? `Edit ${editingPage.pageType} Page` : 'Edit Page'}</h2>
          {editingPage ? (
            <PageEditModal
              key={editingPage.pageId}
              page={editingPage}
              eventId={eventId}
              pickerLevel={assetLevel}
              eventWelcomeScreenUrl={eventWelcomeScreenUrl}
              eventTheme={eventTheme}
              modes={modes}
              onModeChange={changeMode}
              allowConsentSettings={allowConsentSettings}
              partnerCheckboxes={partnerCheckboxes}
              submitInPage={!hasSeparateSubmit(rows)}
              onSubmitInPageChange={handleSubmitInPage}
              onSave={handleSavePage}
              onCancel={() => {
                setShowModal(false);
                setEditingPage(null);
              }}
            />
          ) : null}
          </div>
        </div>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Modal for editing page configuration. `eventId` (the event's Mongo _id) is the library the pictures are chosen from (camera#368).
 */
function PageEditModal({
  page,
  eventId,
  pickerLevel,
  eventWelcomeScreenUrl,
  eventTheme,
  modes,
  onModeChange,
  allowConsentSettings,
  partnerCheckboxes,
  submitInPage,
  onSubmitInPageChange,
  onSave,
  onCancel,
}: {
  page: CustomPage;
  eventId?: string;
  pickerLevel: PickerLevel;
  eventWelcomeScreenUrl?: string;
  eventTheme?: EventThemePreview;
  modes: CheckboxModes;
  onModeChange: (kind: CheckboxKind, mode: CheckboxMode) => void;
  allowConsentSettings: boolean;
  partnerCheckboxes?: EffectiveCheckboxes;
  submitInPage: boolean;
  onSubmitInPageChange: (value: boolean) => void;
  onSave: (page: CustomPage) => void;
  onCancel: () => void;
}) {
  const pictureLevel = pickerLevel;
  const [title, setTitle] = useState(page.config.title);
  const [description, setDescription] = useState(page.config.description);
  const [buttonText, setButtonText] = useState(page.config.buttonText);
  // Who-are-you SSO options
  const [enableSSOLogin, setEnableSSOLogin] = useState(page.config.enableSSOLogin || false);
  const [enablePseudoReg, setEnablePseudoReg] = useState(page.config.enablePseudoReg !== false); // Default true
  const [ssoButtonText, setSsoButtonText] = useState(
    page.config.ssoButtonText || 'Sign in with Google or Facebook'
  );
  const [pseudoFormTitle, setPseudoFormTitle] = useState(page.config.pseudoFormTitle || '');
  const [nameLabel, setNameLabel] = useState(page.config.nameLabel || 'Your Name');
  const [emailLabel, setEmailLabel] = useState(page.config.emailLabel || 'Your Email');
  const [namePlaceholder, setNamePlaceholder] = useState(page.config.namePlaceholder || 'Enter your name');
  const [emailPlaceholder, setEmailPlaceholder] = useState(page.config.emailPlaceholder || 'your.email@example.com');
  const [checkboxText, setCheckboxText] = useState(page.config.checkboxText || '');
  // The checkboxes of a consent page, each with an optional https link (camera#330) and two settings (issue 558): shown or not, and required or optional. A checkbox that stored neither is shown and required.
  // Empty list: the single text above is the one checkbox.
  const [checkboxes, setCheckboxes] = useState<Array<{ text: string; linkUrl: string; shown: boolean; required: boolean }>>(() =>
    (page.config.checkboxes ?? []).map((item) => ({ text: item.text, linkUrl: item.linkUrl ?? '', shown: item.shown !== false, required: item.required !== false })),
  );
  // For CTA pages: hasButton determines if button is shown (if false, it's an end page)
  const [hasButton, setHasButton] = useState(page.config.hasButton !== false);
  // Picture pages only (camera#491)
  const [hideTexts, setHideTexts] = useState(page.config.hideTexts === true);
  const [hideButtons, setHideButtons] = useState(page.config.hideButtons === true && page.config.hideVisitButton !== true);
  const [hideVisitButton, setHideVisitButton] = useState(page.config.hideVisitButton === true);
  const [pictureLink, setPictureLink] = useState(page.config.pictureLink === true);
  const [visitButtonText, setVisitButtonText] = useState(page.config.visitButtonText || 'Visit Now');
  // Empty = the default text, shown as the placeholder (camera#337)
  const [redirectingText, setRedirectingText] = useState(page.config.redirectingText || '');
  // For take-photo page: button texts
  const [shareNextButtonText, setShareNextButtonText] = useState(page.config.shareNextButtonText || 'NEXT');
  const [shareScreenTitle, setShareScreenTitle] = useState(
    page.config.shareScreenTitle || 'Share Your Photo'
  );
  const [shareCopyLinkButtonText, setShareCopyLinkButtonText] = useState(
    page.config.shareCopyLinkButtonText || 'Copy'
  );
  const [shareViewPhotoButtonText, setShareViewPhotoButtonText] = useState(
    page.config.shareViewPhotoButtonText || 'View your photo (opens share link)'
  );
  const [shareSuggestedMessageLabel, setShareSuggestedMessageLabel] = useState(
    page.config.shareSuggestedMessageLabel || 'Suggested message for apps below:'
  );
  const [shareSocialCaptionTemplate, setShareSocialCaptionTemplate] = useState(
    page.config.shareSocialCaptionTemplate || ''
  );
  const [successMessage, setSuccessMessage] = useState(page.config.successMessage || 'Photo saved successfully! You can now share it.');
  const [showSharePage, setShowSharePage] = useState(page.config.showSharePage !== false);
  const [skipShareMessage, setSkipShareMessage] = useState(page.config.skipShareMessage || 'Thank you! Your photo has been saved.');
  const [showFrameOnCapture, setShowFrameOnCapture] = useState(page.config.showFrameOnCapture !== false); // Default true
  // Reframe controls default on so older events keep their current behavior until an editor changes them.
  const [allowZoomOut, setAllowZoomOut] = useState(page.config.allowZoomOut !== false);
  const [allowZoomIn, setAllowZoomIn] = useState(page.config.allowZoomIn !== false);
  const [allowPan, setAllowPan] = useState(page.config.allowPan !== false);
  // Texts while a photo waits for approval; empty = the default text, shown as the placeholder (camera#333)
  const [pendingTitle, setPendingTitle] = useState(page.config.pendingTitle || '');
  const [pendingSavedMessage, setPendingSavedMessage] = useState(page.config.pendingSavedMessage || '');
  const [pendingPreviewNotice, setPendingPreviewNotice] = useState(page.config.pendingPreviewNotice || '');
  const [pendingWaitingMessage, setPendingWaitingMessage] = useState(page.config.pendingWaitingMessage || '');
  const [showApprovalWaitingPage, setShowApprovalWaitingPage] = useState(page.config.showApprovalWaitingPage !== false);
  // Camera prompt text
  const [cameraPromptTitle, setCameraPromptTitle] = useState(page.config.cameraPromptTitle || 'Ready to capture?');
  const [cameraPromptDescription, setCameraPromptDescription] = useState(page.config.cameraPromptDescription || 'Start the camera and take your photo to continue.');
  // Error and notification messages for take-photo
  const [errorFrameMessage, setErrorFrameMessage] = useState(page.config.errorFrameMessage || 'Failed to apply frame. Please try again.');
  const [errorSaveMessage, setErrorSaveMessage] = useState(page.config.errorSaveMessage || 'Failed to save photo: Please try again.');
  const [linkCopiedMessage, setLinkCopiedMessage] = useState(page.config.linkCopiedMessage || 'Link copied to clipboard!');
  const [copyErrorMessage, setCopyErrorMessage] = useState(page.config.copyErrorMessage || 'Failed to copy link. Please copy it manually.');
  const [saveFirstMessage, setSaveFirstMessage] = useState(page.config.saveFirstMessage || 'Please save the photo first to get a shareable link.');
  const [restartButtonText, setRestartButtonText] = useState(
    page.config.restartButtonText || page.config.buttonText || 'Start again'
  );
  const [backgroundImageUrl, setBackgroundImageUrl] = useState(page.config.backgroundImageUrl || '');
  const [welcomeElements, setWelcomeElements] = useState<WelcomeElement[]>(() =>
    page.config.welcomeElements ?? welcomeElementsFromLegacy(page.config, eventWelcomeScreenUrl)
  );
  const [buttonColor, setButtonColor] = useState(page.config.buttonColor || '');
  const [buttonTextColor, setButtonTextColor] = useState(page.config.buttonTextColor || '');
  const [buttonBorderColor, setButtonBorderColor] = useState(page.config.buttonBorderColor || '');
  const welcomeElementsError = page.pageType === CustomPageType.WELCOME ? validateWelcomeElements(welcomeElements) : null;

  // Keep one draft builder for both Save and the live preview so the two cannot render different page settings.
  const buildDraftPage = (): CustomPage => ({
      ...page,
      config: {
        title,
        description,
        buttonText,
        ...(page.pageType === CustomPageType.WHO_ARE_YOU && {
          enableSSOLogin,
          enablePseudoReg,
          ssoButtonText,
          pseudoFormTitle,
          nameLabel,
          emailLabel,
          namePlaceholder,
          emailPlaceholder,
        }),
        ...(page.pageType === CustomPageType.ACCEPT && {
          checkboxText,
          // What this editor saves is written out: a switched-off checkbox says so, and every checkbox says whether it is required (the server checks a required one too, lib/events/consent-guard.ts).
          checkboxes: checkboxes
            .map((item) => ({ ...item, text: item.text.trim(), linkUrl: item.linkUrl.trim() }))
            .filter((item) => item.text)
            .map((item) => ({ text: item.text, ...(item.linkUrl ? { linkUrl: item.linkUrl } : {}), ...(item.shown ? {} : { shown: false }), required: item.required })),
        }),
        ...(page.pageType === CustomPageType.CTA && {
          checkboxText,
          hasButton,
          visitButtonText,
          redirectingText: redirectingText.trim() || undefined,
        }),
        ...(page.pageType === CustomPageType.TAKE_PHOTO && {
          // Not used any more: the reframe screen's Continue and Retake replaced the "love it" screen (camera#344). Kept as they are, never deleted.
          captureButtonText: page.config.captureButtonText,
          retryButtonText: page.config.retryButtonText,
          shareNextButtonText,
          shareScreenTitle,
          shareCopyLinkButtonText,
          shareViewPhotoButtonText,
          shareSuggestedMessageLabel,
          shareSocialCaptionTemplate: shareSocialCaptionTemplate.trim() || undefined,
          successMessage,
          showSharePage,
          skipShareMessage,
          showFrameOnCapture,
          allowZoomOut,
          allowZoomIn,
          allowPan,
          cameraPromptTitle,
          cameraPromptDescription,
          errorFrameMessage,
          errorSaveMessage,
          linkCopiedMessage,
          copyErrorMessage,
          saveFirstMessage,
          pendingTitle: pendingTitle.trim() || undefined,
          pendingSavedMessage: pendingSavedMessage.trim() || undefined,
          pendingPreviewNotice: pendingPreviewNotice.trim() || undefined,
          pendingWaitingMessage: pendingWaitingMessage.trim() || undefined,
          showApprovalWaitingPage,
        }),
        ...(page.pageType === CustomPageType.RESTART && {
          restartButtonText,
        }),
        ...(page.pageType === CustomPageType.WELCOME && {
          backgroundImageUrl: backgroundImageUrl.trim() || undefined,
          welcomeElements,
          buttonColor: buttonColor.trim() || undefined,
          buttonTextColor: buttonTextColor.trim() || undefined,
          buttonBorderColor: buttonBorderColor.trim() || undefined,
        }),
        ...(page.pageType === CustomPageType.CTA && {
          backgroundImageUrl: backgroundImageUrl.trim() || undefined,
          hideTexts: hideTexts || undefined,
          hideButtons: hideButtons || undefined,
          hideVisitButton: hideVisitButton || undefined,
          pictureLink: pictureLink || undefined,
          buttonColor: buttonColor.trim() || undefined,
          buttonTextColor: buttonTextColor.trim() || undefined,
          buttonBorderColor: buttonBorderColor.trim() || undefined,
        }),
      },
    });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(buildDraftPage());
  };

  return (
    <form className={styles.editorForm} onSubmit={handleSubmit}>
      <div className={styles.editorColumns} data-journey-editor-columns data-own-preview={page.pageType === CustomPageType.WELCOME ? '' : undefined}>
        <div className={styles.formFields}>
        <div style={{ display: 'grid', gap: '1rem' }}>
        <Field
          label="Page Title"
          value={title}
          onChange={setTitle}
          required
          placeholder="e.g., Welcome!"
          helper={page.pageType === CustomPageType.WELCOME ? 'Read by screen readers, not shown on the page.' : undefined}
        />
        {page.pageType === CustomPageType.WELCOME ? null : (
          <Area label="Description" value={description} onChange={setDescription} rows={3} placeholder="Optional description text" />
        )}

        {page.pageType === CustomPageType.CTA ? (
          <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
            <div style={{ display: 'grid', gap: '1rem' }}>
              <h4 style={{ margin: 0 }}>Picture page (optional)</h4>
              <ImagePicker
                label="Background picture"
                value={backgroundImageUrl}
                onChange={setBackgroundImageUrl}
                level={pictureLevel}
                helper="The whole picture fits above the title, description and actions, and keeps its shape (the page colour of the event shows around it). The title and description appear below the picture, followed by equal-size visit and next buttons. Keep text and controls out of the artwork. Leave empty for the plain card."
              />
              <Check
                checked={hideTexts}
                onChange={setHideTexts}
                label="Hide the title and the text"
                helper="Only the picture shows above the buttons below. A screen reader still reads the title."
              />
              <Check
                checked={pictureLink}
                onChange={setPictureLink}
                label="The whole picture is a link to the URL"
                helper="A tap on the picture opens the URL above. Keep Continue on if users should also be able to move to the next page."
              />
              <Check
                checked={hideVisitButton}
                disabled={!pictureLink || !checkboxText.trim() || !hasButton}
                onChange={(value) => {
                  setHideVisitButton(value);
                  if (value) setHideButtons(false);
                }}
                label="Hide the URL button and keep Continue"
                helper="Turn on the whole-picture link, enter a URL, and keep Show Continue Button on. The URL button is hidden; tapping the picture opens the URL and Continue advances the journey."
              />
              <Check
                checked={hideButtons}
                onChange={(value) => {
                  setHideButtons(value);
                  if (value) setHideVisitButton(false);
                }}
                label="Hide both buttons"
                helper="Hides the URL and Continue buttons when the picture is a link, or on the last page. The whole linked picture can still open the URL."
              />
              <Field label="Button colour" value={buttonColor} onChange={setButtonColor} placeholder="#RRGGBB" />
              <Field label="Button label colour" value={buttonTextColor} onChange={setButtonTextColor} placeholder="#RRGGBB" />
              <Field label="Button ring colour" value={buttonBorderColor} onChange={setButtonBorderColor} placeholder="#RRGGBB" />
            </div>
          </section>
        ) : null}

        {page.pageType === CustomPageType.WELCOME ? (
          <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
            <WelcomeCompositionEditor
              eventId={eventId}
              pickerLevel={pickerLevel}
              elements={welcomeElements}
              onElementsChange={setWelcomeElements}
              buttonText={buttonText}
              onButtonTextChange={setButtonText}
              backgroundImageUrl={backgroundImageUrl}
              onBackgroundImageChange={setBackgroundImageUrl}
              eventWelcomeScreenUrl={eventWelcomeScreenUrl}
              stageBackgroundColor={eventTheme?.background}
              eventFontFamily={eventTheme?.font?.family}
              buttonColors={{ fill: buttonColor, label: buttonTextColor, ring: buttonBorderColor }}
              onButtonColorsChange={(colors) => {
                setButtonColor(colors.fill ?? '');
                setButtonTextColor(colors.label ?? '');
                setButtonBorderColor(colors.ring ?? '');
              }}
            />
            {welcomeElementsError ? <InlineAlert title="Finish the welcome composition" message={welcomeElementsError} severity="warning" /> : null}
          </section>
        ) : null}

        {page.pageType === CustomPageType.WHO_ARE_YOU ? (
          <>
            <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
              <div style={{ display: 'grid', gap: '1rem' }}>
                <h4 style={{ margin: 0 }}>Authentication Options</h4>
                <Check
                  checked={enableSSOLogin}
                  onChange={setEnableSSOLogin}
                  label="Enable Google / Facebook login"
                  helper="Shows Continue with Google and Continue with Facebook."
                />
                {enableSSOLogin ? (
                  <Field
                    label="Heading above social buttons"
                    value={ssoButtonText}
                    onChange={setSsoButtonText}
                    placeholder="e.g., Sign in with Google or Facebook"
                  />
                ) : null}
                <Check
                  checked={enablePseudoReg}
                  onChange={setEnablePseudoReg}
                  label="Enable pseudo registration"
                  helper="Allow users to provide name and email without authentication."
                />
                {enablePseudoReg ? (
                  <Field
                    label="Form Title"
                    value={pseudoFormTitle}
                    onChange={setPseudoFormTitle}
                    placeholder="e.g., Enter your details"
                  />
                ) : null}
                {!enableSSOLogin && !enablePseudoReg ? (
                  <InlineAlert title="Authentication required" message="At least one authentication method must be enabled." severity="warning" />
                ) : null}
              </div>
            </section>

            {enablePseudoReg ? (
              <>
                <Field
                  label="Name Field Label"
                  value={nameLabel}
                  onChange={setNameLabel}
                  required
                />
                <Field
                  label="Name Field Placeholder"
                  value={namePlaceholder}
                  onChange={setNamePlaceholder}
                  placeholder="e.g., Enter your name"
                />
                <Field
                  label="Email Field Label"
                  value={emailLabel}
                  onChange={setEmailLabel}
                  required
                />
                <Field
                  label="Email Field Placeholder"
                  value={emailPlaceholder}
                  onChange={setEmailPlaceholder}
                  placeholder="e.g., your.email@example.com"
                />
              </>
            ) : null}
          </>
        ) : null}

        {page.pageType === CustomPageType.ACCEPT ? (
          <>
            <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
              <div style={{ display: 'grid', gap: '1rem' }} data-consent-settings>
                <div style={{ display: 'grid', gap: '0.25rem' }}>
                  <h4 style={{ margin: 0 }}>Consent settings for this page</h4>
                  <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: 0 }}>
                    Choose which checkboxes this page shows and whether they are required. These settings are saved with Save Pages.
                  </p>
                </div>
                {allowConsentSettings
                  ? <CheckboxSettingsFields modes={modes} onChange={onModeChange} level="event" followed={partnerCheckboxes} />
                  : <InlineAlert title="Consent policy stays with the event" message="This journey controls page flow and copy. Checkbox visibility, required status, and legal consent policy are configured in the event settings." severity="info" />}
              </div>
            </section>
            <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
              <div style={{ display: 'grid', gap: '1rem' }}>
                <h4 style={{ margin: 0 }}>Checkboxes</h4>
                <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: 0 }}>
                  Each checkbox is shown or not, and required or optional, as every market has its own law. A link opens that page in a new tab. Leave the list empty to use the single text below.
                </p>
                {checkboxes.map((item, index) => (
                  <div key={index} style={{ display: 'grid', gap: '0.5rem', borderTop: index > 0 ? '1px solid var(--mantine-color-default-border)' : undefined, paddingTop: index > 0 ? '0.75rem' : 0 }}>
                    <Field
                      label={`Checkbox ${index + 1} text`}
                      value={item.text}
                      onChange={(value) => setCheckboxes((list) => list.map((entry, at) => (at === index ? { ...entry, text: value } : entry)))}
                      placeholder="e.g., I accept the Terms and conditions"
                    />
                    <Field
                      type="url"
                      label={`Checkbox ${index + 1} link (https, optional)`}
                      value={item.linkUrl}
                      onChange={(value) => setCheckboxes((list) => list.map((entry, at) => (at === index ? { ...entry, linkUrl: value } : entry)))}
                      placeholder="https://example.com/terms"
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem 1.5rem' }} data-checkbox-toggles>
                      <Check
                        checked={item.shown}
                        onChange={(value) => setCheckboxes((list) => list.map((entry, at) => (at === index ? { ...entry, shown: value } : entry)))}
                        label={`Checkbox ${index + 1} shown`}
                        helper="Off: the user does not see it and no record is kept."
                      />
                      <Check
                        checked={item.required}
                        disabled={!item.shown}
                        onChange={(value) => setCheckboxes((list) => list.map((entry, at) => (at === index ? { ...entry, required: value } : entry)))}
                        label={`Checkbox ${index + 1} required`}
                        helper="On: Continue waits for the tick, and the server refuses a photo saved without it. Off: optional, shown with “(optional)”, and a record says whether it was ticked."
                      />
                    </div>
                    <div>
                      <SemanticButton action="custom-pages:remove-checkbox" type="button" variant="secondary" onClick={() => setCheckboxes((list) => list.filter((_, at) => at !== index))}>
                        Remove checkbox {index + 1}
                      </SemanticButton>
                    </div>
                  </div>
                ))}
                <div>
                  <SemanticButton action="custom-pages:add-checkbox" type="button" variant="secondary" onClick={() => setCheckboxes((list) => [...list, { text: '', linkUrl: '', shown: true, required: true }])} disabled={checkboxes.length >= 10}>
                    Add a checkbox
                  </SemanticButton>
                </div>
              </div>
            </section>
            <Area
              label="Single checkbox text (used when the list above is empty)"
              value={checkboxText}
              onChange={setCheckboxText}
              required={checkboxes.filter((item) => item.text.trim()).length === 0}
              rows={2}
              placeholder="e.g., I agree to the terms and conditions"
            />
          </>
        ) : null}

        {page.pageType === CustomPageType.CTA ? (
          <>
            <Field
              type="url"
              label="URL to visit"
              value={checkboxText}
              onChange={setCheckboxText}
              placeholder="e.g., https://example.com"
            />
            <Field
              label="Visit Button Text"
              value={visitButtonText}
              onChange={setVisitButtonText}
              placeholder="e.g., Visit Now"
            />
            <Field
              label="Redirecting Message"
              value={redirectingText}
              onChange={setRedirectingText}
              placeholder={DEFAULT_REDIRECTING_TEXT}
              helper="Shown on the visit button after it was pressed. Empty: the text in grey."
            />
            <Check
              checked={hasButton}
              onChange={(value) => {
                setHasButton(value);
                if (!value) setHideVisitButton(false);
              }}
              label="Show Continue Button"
              helper="If unchecked, this will be the final page in the flow."
            />
          </>
        ) : null}

        {page.pageType === CustomPageType.TAKE_PHOTO ? (
          <>
            <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
              <div style={{ display: 'grid', gap: '1rem' }}>
                <Check
                  checked={submitInPage}
                  onChange={onSubmitInPageChange}
                  label="Submit is part of this page"
                  helper="Ticked (as it is now): the photo is saved when the user presses Continue after the reframe screen. Unticked: a Submit step is added after this page in the list, and the pages you put between the two (a Who are you page, a CTA) run after the photo is taken and before it is saved. Social sign-in cannot be used there yet, because the sign-in leaves the page and the photo would be lost: only the name and e-mail form is shown on a Who are you page between the two."
                />
              </div>
            </section>
            <Field
              label="Share Screen Next Button Text"
              value={shareNextButtonText}
              onChange={setShareNextButtonText}
              placeholder="e.g., NEXT"
            />

            <DividerLabel>Share options screen language</DividerLabel>
            <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: 0 }}>
              Shown after save when share options are enabled. Email delivery is controlled separately in the event notification settings.
            </p>
            <Field
              label="Share screen title"
              value={shareScreenTitle}
              onChange={setShareScreenTitle}
              placeholder="Share Your Photo"
            />
            <Field
              label="Copy link button label"
              value={shareCopyLinkButtonText}
              onChange={setShareCopyLinkButtonText}
              placeholder="Copy"
            />
            <Field
              label="View share page button label"
              value={shareViewPhotoButtonText}
              onChange={setShareViewPhotoButtonText}
              placeholder="View your photo (opens share link)"
            />
            <Field
              label="Suggested message label"
              value={shareSuggestedMessageLabel}
              onChange={setShareSuggestedMessageLabel}
              placeholder="Suggested message for apps below:"
            />
            <Area
              label="Social caption template"
              value={shareSocialCaptionTemplate}
              onChange={setShareSocialCaptionTemplate}
              rows={2}
              placeholder="e.g. Check out my photo from {event}! - use {event} for the event name"
            />

            <Area
              label="Success Message"
              value={successMessage}
              onChange={setSuccessMessage}
              rows={2}
              placeholder="e.g., Photo saved successfully! You can now share it."
            />
            <Check
              checked={showSharePage}
              onChange={setShowSharePage}
              label="Show share options after save"
              helper="If unchecked, users see a thank-you message instead. Email can still be sent if the event notification module is enabled."
            />
            {!showSharePage ? (
              <Area
                label="Skip Share Message"
                value={skipShareMessage}
                onChange={setSkipShareMessage}
                rows={2}
                placeholder="e.g., Thank you! Your photo has been saved."
              />
            ) : null}
            <Check
              checked={showFrameOnCapture}
              onChange={setShowFrameOnCapture}
              label="Show Frame During Live Capture"
              helper="If checked, frame overlay is visible during live camera view."
            />

            <DividerLabel>Photo framing for users</DividerLabel>
            <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: 0 }}>
              Choose which adjustments users can make after taking a photo. Unset options keep the current behavior for existing events.
            </p>
            <Check
              checked={allowZoomOut}
              onChange={setAllowZoomOut}
              label="Allow zooming out to show more of the selfie"
              helper="When off, users cannot zoom out beyond the default crop."
            />
            <Check
              checked={allowZoomIn}
              onChange={setAllowZoomIn}
              label="Allow zooming in"
            />
            <Check
              checked={allowPan}
              onChange={setAllowPan}
              label="Allow moving the selfie inside the frame"
            />

            <DividerLabel>Camera start prompt</DividerLabel>
            <Field
              label="Prompt Title"
              value={cameraPromptTitle}
              onChange={setCameraPromptTitle}
              helper="Large heading shown when camera needs to be started."
              placeholder="e.g., Ready to capture?"
            />
            <Area
              label="Prompt Description"
              value={cameraPromptDescription}
              onChange={setCameraPromptDescription}
              rows={2}
              helper="Shown below the title on desktop and mobile before the camera starts. Leave blank to use the event language."
              placeholder="e.g., Start the camera and take your photo to continue."
            />

            <DividerLabel>Error and notification messages</DividerLabel>
            <Field
              label="Frame Error Message"
              value={errorFrameMessage}
              onChange={setErrorFrameMessage}
              placeholder="e.g., Failed to apply frame. Please try again."
            />
            <Field
              label="Save Error Message"
              value={errorSaveMessage}
              onChange={setErrorSaveMessage}
              placeholder="e.g., Failed to save photo: Please try again."
            />
            <Field
              label="Link Copied Message"
              value={linkCopiedMessage}
              onChange={setLinkCopiedMessage}
              placeholder="e.g., Link copied to clipboard!"
            />
            <Field
              label="Copy Error Message"
              value={copyErrorMessage}
              onChange={setCopyErrorMessage}
              placeholder="e.g., Failed to copy link. Please copy it manually."
            />
            <Field
              label="Save First Warning Message"
              value={saveFirstMessage}
              onChange={setSaveFirstMessage}
              placeholder="e.g., Please save the photo first to get a shareable link."
            />

            <DividerLabel>Photo approval texts</DividerLabel>
            <Check
              checked={showApprovalWaitingPage}
              onChange={setShowApprovalWaitingPage}
              label="Show the approval waiting page after saving"
              helper="If off, continue automatically to the next step. The photo still waits for approval and its link is still sent by email when approved."
            />
            <Field
              label="Waiting Title"
              value={pendingTitle}
              onChange={setPendingTitle}
              placeholder={DEFAULT_APPROVAL_TEXTS.title}
              helper="For events with photo approval. Empty: the text in grey, in every field of this group."
            />
            <Area
              label="Frame Notice"
              value={pendingPreviewNotice}
              onChange={setPendingPreviewNotice}
              rows={2}
              placeholder={DEFAULT_APPROVAL_TEXTS.previewNotice}
              helper="Above the Continue button of the photo screen, before the photo is saved."
            />
            <Area
              label="Saved Message"
              value={pendingSavedMessage}
              onChange={setPendingSavedMessage}
              rows={2}
              placeholder={DEFAULT_APPROVAL_TEXTS.savedMessage}
              helper="An extra notification after the photo was saved. Leave it empty: the waiting card already says the photo waits, and a second message on top of it runs into the card."
            />
            <Area
              label="Waiting Message"
              value={pendingWaitingMessage}
              onChange={setPendingWaitingMessage}
              rows={3}
              placeholder={DEFAULT_APPROVAL_TEXTS.waitingMessage}
              helper="Below the title. Tell the user how the link arrives. Your own text is shown as written."
            />
          </>
        ) : null}

        {page.pageType === CustomPageType.RESTART ? (
          <Field
            label="Restart Button Text"
            value={restartButtonText}
            onChange={setRestartButtonText}
            placeholder="e.g., Start again"
          />
        ) : null}

        {page.pageType !== CustomPageType.TAKE_PHOTO && page.pageType !== CustomPageType.WELCOME && (page.pageType !== CustomPageType.CTA || hasButton) ? (
          <Field
            label="Button Text"
            value={buttonText}
            onChange={setButtonText}
            required
          />
        ) : null}

        </div>
        </div>
        <JourneyPagePreview
          page={buildDraftPage()}
          eventId={eventId}
          eventWelcomeScreenUrl={eventWelcomeScreenUrl}
          eventTheme={eventTheme}
        />
      </div>
      <div className={styles.editorActions}>
        <SemanticButton action="custom-pages:save-page" type="submit" disabled={Boolean(welcomeElementsError)}>Save Page</SemanticButton>
        <SemanticButton action="custom-pages:cancel-page" type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </SemanticButton>
      </div>
    </form>
  );
}
