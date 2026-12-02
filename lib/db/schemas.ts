/**
 * Database Schemas and TypeScript Types
 * 
 * Defines the structure of all MongoDB collections and their TypeScript interfaces.
 * All dates stored as ISO 8601 strings with milliseconds in UTC: YYYY-MM-DDTHH:MM:SS.sssZ
 * 
 * Collections:
 * - partners: Organizations/brands that host events
 * - events: Events within partners that use frames and custom page flows
 * - frames: Pre-designed frame templates with three-tier ownership (global/partner/event)
 * - submissions: User photo submissions with comprehensive metadata and onboarding data
 * - users_cache: Optional cache of SSO user data for performance
 * 
 * Frame Visibility Hierarchy:
 * - Global frames: Available to all partners/events, can be deactivated per partner/event
 * - Partner frames: Available only to specific partner's events, can be deactivated per event
 * - Event frames: Available only to specific event
 * 
 * Custom Page Flows:
 * - Events can have custom onboarding and thank you pages
 * - Pages are drag-and-drop reorderable including [Take Photo] step
 * - Page types: 'who-are-you' (data collection), 'accept' (consent), 'cta' (call to action), 'take-photo' (capture), 'submit' (where the photo is saved when it is not part of the take-photo page), 'restart' (restart full journey)
 * - Collected data (name, email, consents) stored with each submission
 */

import type { ReframeRecord } from '@/lib/camera/reframe';
import type { StoredVocabulary } from '@/lib/photo-vetting/vocabulary';
import type { UiLanguage } from '@/lib/i18n';
import { ObjectId } from 'mongodb';
import type { FrameDesign } from '@/lib/frame/context';
import type { SlideshowLayoutCellAspect } from '@/lib/slideshow/viewport-scale';
import type { StoredCheckboxSettings } from '@/lib/events/checkbox-settings';
import type { WelcomeElement } from '@/lib/events/welcome-composition';
import type { ExperienceTemplate, ExperienceTemplateSelection, VisualAssetLevelPolicy } from '@/lib/visual-assets/contracts';

/**
 * Collection Names
 * Centralized constant to ensure consistency across the application
 */
export const COLLECTIONS = {
  ORGANIZATIONS: 'organizations',
  PARTNERS: 'partners',
  EVENTS: 'events',
  FRAMES: 'frames',
  LOGOS: 'logos',
  /** The Images library (camera#368): pictures a picture field chooses, on the three levels of docs/LIBRARIES.md. */
  IMAGES: 'images',
  /** The QR texts of the default slideshow (issue 326, lib/library/qr-texts.ts): the short lines next to the QR code on the stage, a library of global items with an active flag; one is picked at random, once, when an event's default slideshow is made. */
  QR_TEXTS: 'qr_texts',
  SUBMISSIONS: 'submissions',
  /** Short-lived manifests for the full-frame original while it is replicated and attached. */
  ORIGINAL_ASSETS: 'camera_original_assets',
  /** Minimal case-linked receipts that fence erased photos and hand protected media references to the separate media-erasure worker. */
  PRIVACY_ERASURE_TOMBSTONES: 'privacy_erasure_tombstones',
  /** Minimal event-level tombstones for photos permanently deleted by a user or administrator; contain no photo, user, consent, or e-mail data. */
  PHOTO_DELETION_ANALYTICS: 'photo_deletion_analytics',
  /** Who registered at an event (epic 463, lib/email/triggers.ts): one row for each event and e-mail address, with whether the welcome e-mail went. */
  EMAIL_REGISTRATIONS: 'email_registrations',
  /** The follow-up e-mail of an event, one row for each event and e-mail address (epic 463, lib/email/follow-up.ts): the claim that keeps it to one, and whether it went. The `_id` is a hash of the event and the address, so the row holds no address. */
  EMAIL_FOLLOW_UPS: 'email_follow_ups',
  USERS_CACHE: 'users_cache',
  /** A minimal, per-SSO-subject admin preference record; guest language remains event configuration. */
  ADMIN_USER_PREFERENCES: 'admin_user_preferences',
  SLIDESHOWS: 'slideshows',
  SLIDESHOW_LAYOUTS: 'slideshow_layouts',
  /** Tracked short links, one per placement (camera#320); their hits are counted in SHORT_LINK_HITS. */
  SHORT_LINKS: 'short_links',
  SHORT_LINK_HITS: 'short_link_hits',
  LANDING_PAGES: 'landing_pages',
  LANDING_PAGE_CSS_PRESETS: 'landing_page_css_presets',
  PARTNER_USER_ACCESS: 'partner_user_access',
  /** Server-side OAuth/session payload; browser holds only a small pointer cookie (`v:2`). */
  WEB_SESSIONS: 'web_sessions',
  ADMIN_SETTINGS: 'admin_settings',
  /** Reusable, identity-free visual/event experience templates (lib/visual-assets). */
  EXPERIENCE_TEMPLATES: 'experience_templates',
  /** What the people who manage the service did and every refused or failed request (issue 517, lib/activity/log.ts); kept until the weekly export after the one that sent it. */
  ACTIVITY_LOG: 'activity_log',
  /** One row for every weekly export that was sent: the period it covers, the rows, when (lib/activity/export.ts). */
  ACTIVITY_EXPORTS: 'activity_exports',
  /** What the check of every other picture found (logos, frames, page pictures, e-mail pictures; issue 514, lib/media/pictures.ts): one row for each picture address, `_id` is the address. */
  PICTURE_HEALTH: 'picture_health',
  /** The journey recording (issue 521, phase 2, lib/journey): one row for each recorded step of a visit to the capture pages. Anonymous (a random visit id, no IP address, no user agent, no person), kept 30 days by a TTL index on `at`. */
  JOURNEY_EVENTS: 'journey_events',
  /** The same records added up for each event, UTC day, name and key (a count, nothing about a person): the rows the Analytics view and the counters for messmass read, kept for good. */
  JOURNEY_DAILY: 'journey_daily',
} as const;

// ============================================================================
// ADMIN SETTINGS COLLECTION
// ============================================================================

/**
 * Which elements rendered on the Vetting moderation card of the removed try-on integration (issue 557: the card and its settings page are gone,
 * the stored document stays, unread; the type stays for it). One global document
 * (settingId: 'card-display') -- there is no per-admin-user preference
 * system in this app, so this is a shared, app-wide default for every admin.
 * Every field defaults to true (current behavior) so shipping this changes
 * nothing until an admin explicitly turns something off.
 */
export interface AdminCardDisplaySettings {
  _id?: ObjectId;
  settingId: 'card-display';
  metadata: {
    email: boolean;
    eventPartner: boolean;
    garmentName: boolean;
  };
  status: {
    reviewBadge: boolean;
    greatBadge: boolean;
    visibilityLabel: boolean;
    assetHealth: boolean;
  };
  actions: {
    approveReject: boolean;
    great: boolean;
    service: boolean;
    view: boolean;
    download: boolean;
    fix: boolean;
    remove: boolean;
    rerunControls: boolean;
    pinToSlideshow: boolean;
  };
  updatedAt: string;
  updatedBy: string | null;
}

/** Per-user interface preference keyed by the stable SSO subject; no profile fields are copied. */
export interface AdminUserPreferences {
  _id: string;
  uiLanguage: UiLanguage | null;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// PARTNERS COLLECTION
// ============================================================================

/**
 * Partner Document Interface
 * Represents an organization or brand that hosts events
 * 
 * Why partners:
 * - Organizations need to manage their own events and frames
 * - Enables white-label frame collections per partner
 * - Synced with messmass in both directions: inbound via app/api/internal/messmass/partners,
 *   outbound (camera-native partners only) via lib/messmassClient.ts
 * 
 * Example: AC Milan, Red Bull, Nike
 */
/**
 * Organization — the parent entity that groups partners (mirrors messmass
 * organisations). messmass is the source of truth; camera receives them via the
 * provisioning API and stamps messmassOrganizationId for a shared identity.
 */
export interface Organization {
  _id?: ObjectId;
  organizationId: string;            // Unique organization identifier (UUID)
  name: string;
  messmassOrganizationId?: string;   // Cross-ref to the messmass organisation (_id)
  source?: string;                   // 'messmass' when provisioned from messmass
  createdAt: string;
  updatedAt: string;
}

export interface Partner {
  _id?: ObjectId;                    // MongoDB document ID
  partnerId: string;                 // Unique partner identifier (UUID)
  name: string;                      // Partner name (e.g., "AC Milan")
  description?: string;              // Optional partner description
  isActive: boolean;                 // Whether partner is currently active
  organizationId?: string;           // Parent organization (Organization.organizationId)
  messmassPartnerId?: string;        // Cross-ref to the messmass partner (_id) — shared identity
  
  // Contact and metadata
  contactEmail?: string;             // Partner contact email
  /** The language of the events of this partner that did not set one themselves (issue 353): they follow it. English when missing. */
  uiLanguage?: UiLanguage | null;
  /** How the events of this partner that made no choice take the photo (issue 547, lib/camera/mode.ts): `device` (the standard) or `live` (the live view with the view buttons). Missing = the standard. */
  cameraMode?: 'device' | 'live' | 'still' | 'frame' | null;
  /** Whether the events of this partner that made no choice ask for the user's own permission to show a photo in the public gallery (issue 554, lib/events/gallery-consent.ts). Missing = they do not ask (the terms cover it). */
  galleryConsent?: boolean | null;
  /** Whether the events of this partner that made no choice send the follow-up e-mail a week after the event (epic 463, lib/email/types.ts `partnerSwitchDefaults`): the event's own choice, else this, else off. Missing = off. */
  followUpEmail?: boolean | null;
  /** Whether the events of this partner that made no choice show the acceptance as one sentence on the Who-are-you page (issue 558, lib/events/acceptance.ts). Missing = they do not (a consent page of its own). */
  acceptanceOnWhoAreYou?: boolean | null;
  /** The partner's default for the other checkbox settings (issue 558, lib/events/checkbox-settings.ts): shown and required per checkbox kind; "required" of the gallery permission and of the acceptance sentence live here too. Missing = the standard of each. */
  consentSettings?: StoredCheckboxSettings | null;
  /** What this partner changed in the words the vetting person describes a photo with (issue 628, lib/photo-vetting/vocabulary.ts): options hidden, relabelled, reordered or added. Missing = nothing changed; its events follow the general level. */
  annotationVocabulary?: StoredVocabulary | null;
  /** The legal part of the e-mails of all events of this partner that did not set their own, per language (epic 463, lib/email/legal.ts): it follows the general one. */
  emailLegal?: Partial<Record<UiLanguage, string>>;
  /** The pictures every event of this partner shows in the picture fields it left empty (lib/events/partner-pictures.ts, issue 368): the plain https address each field stores. */
  pictures?: Record<string, string>;
  contactName?: string;              // Partner contact person
  logoUrl?: string;                  // Partner logo URL from a serving host (Camera Blob or the dedicated public R2 logo bucket)
  
  // Default styles for child events
  // These defaults cascade to all non-orphaned events under this partner
  // Events can override these to become "orphans" (independent of partner changes)
  defaultBrandColors?: {
    primary?: string;                // Default primary brand color (hex)
    secondary?: string;              // Default secondary brand color (hex)
    accent?: string;                 // Default accent brand color (hex)
  };
  /**
   * The partner's library (camera#361, docs/LIBRARIES.md): the ids of the items it took from the GLOBAL library, per kind. Its own uploads
   * are not listed here (they carry `scope: 'partner'` and its `partnerId`). Missing means the partner has not saved a library yet: what it
   * had before (its defaults and what its events use) counts as its library until the first save.
   */
  library?: { frames?: string[]; logos?: string[]; images?: string[] };
  /** Versioned parent→child asset visibility policy; missing remains on the legacy resolver until backfill. */
  visualAssetPolicy?: VisualAssetLevelPolicy & { inheritanceVersion?: 2 };
  /** Partner-owned default journey. Missing and legacy null values inherit the required global default. */
  defaultExperienceTemplateId?: string | null;
  /** Partner-owned landing-page and slideshow defaults. Events inherit each default until they save an event-level override. */
  contentDefaults?: PartnerContentDefaults;
  defaultFrames?: string[];          // Default frame IDs to assign to new events (always items of the partner's library)
  defaultLogos?: Array<{             // Default logo assignments for new events
    logoId: string;                  // Reference to logo
    scenario: LogoScenario;          // Where/when to display this logo
    order: number;                   // Order for random selection
  }>;
  /** What the partner chose for the slots of the brick model (lib/slots): only what an editor set, never a copy of a parent. `slots.logo` is the partner's logo, the default of its events. */
  slots?: Record<string, { items?: string[]; useDefault?: boolean }>;
  
  // Statistics
  eventCount?: number;               // Cached count of partner's events
  frameCount?: number;               // Cached count of partner-specific frames
  
  // Admin tracking
  createdBy: string;                 // Admin user ID from SSO who created this partner
  createdAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  updatedAt: string;                 // ISO 8601 timestamp with milliseconds UTC
}

/** Reusable partner content templates. Event-specific IDs, slugs, links and QR attribution are supplied when an event inherits them. */
export interface PartnerContentDefaults {
  revision: number;
  slideshow?: PartnerDefaultSlideshow | null;
  /** Named configurations available to this partner. Event photos and players remain event-owned. */
  slideshowTemplates?: ParentSlideshowTemplate[];
  /** Selected partner default; null means inherit the global default. */
  defaultSlideshowTemplateId?: string | null;
  landingPage?: PartnerDefaultLandingPage | null;
}

export type PartnerDefaultSlideshow = Pick<Slideshow,
  | 'name' | 'isActive' | 'transitionDurationMs' | 'fadeDurationMs' | 'bufferSize'
  | 'refreshStrategy' | 'playMode' | 'orderMode' | 'crossfade'
  | 'backgroundPrimaryColor' | 'backgroundAccentColor' | 'backgroundImageUrl'
  | 'viewportScale' | 'stageAspect' | 'screenDesign'
>;

export interface ParentSlideshowTemplate extends PartnerDefaultSlideshow {
  templateId: string;
  name: string;
}

export type PartnerDefaultLandingPage = Pick<LandingPage,
  | 'title' | 'description' | 'logoId' | 'logoUrl' | 'qrCodeImageUrl' | 'url' | 'urlButtonText'
  | 'termsMarkdown' | 'termsFileName' | 'privacyMarkdown' | 'privacyFileName'
  | 'backgroundColor' | 'titleColor' | 'descriptionColor' | 'qrTitleColor'
  | 'cookiesTitleColor' | 'cookiesBodyColor' | 'legalTitleColor' | 'legalLinkTextColor'
  | 'buttonColor' | 'buttonTextColor' | 'customCssPresetId' | 'customCssClassName' | 'customCss'
  | 'cookieConsentEnabled' | 'cookieConsentRequired' | 'isActive'
>;

/** Reusable, identity-free experience configuration saved from an event. */
export interface ExperienceTemplateRecord extends ExperienceTemplate {
  _id?: ObjectId;
  createdAt: string;
}

// ============================================================================
// EVENTS COLLECTION
// ============================================================================

/**
 * Custom Page Type
 * Defines the type of page in the event flow
 * 
 * Why four types:
 * - who-are-you: Collect user information (name, email) before photo capture
 * - accept: GDPR/terms consent with required checkbox
 * - cta: Call-to-action that can redirect to URL, optional button (if no button = end page)
 * - take-photo: Represents the existing camera capture flow (special type for ordering)
 * - restart: Explicitly restarts the entire journey from the first onboarding step
 * - welcome: Step 0, a full-screen picture with a Start button, before the login (camera#308)
 */
export enum CustomPageType {
  WHO_ARE_YOU = 'who-are-you',  // Data collection page
  ACCEPT = 'accept',            // Consent/terms page
  CTA = 'cta',                  // Call to action page
  TAKE_PHOTO = 'take-photo',    // Photo capture step (for ordering only)
  SUBMIT = 'submit',            // Where the photo is saved when the take-photo page's submit is not part of it: pages before it run between taking and saving (issue 535)
  RESTART = 'restart',          // Restart the full experience from the beginning
  WELCOME = 'welcome',          // Step 0: full-screen picture and a Start button
  FRAME_MESSAGE_SELECTION = 'frame-message-selection', // Built-in, ordered choice page before the camera
}

/**
 * Custom Page Configuration
 * Defines a single page in the event flow
 * 
 * Why order field:
 * - Enables drag-and-drop reordering without array manipulation
 * - Survives page additions/deletions
 * - Clear sorting: customPages.sort((a, b) => a.order - b.order)
 * 
 * Why isActive field:
 * - Allows temporarily disabling pages without deleting configuration
 * - Useful for A/B testing or seasonal campaigns
 */
export interface CustomPage {
  pageId: string;              // Unique page identifier (UUID)
  pageType: CustomPageType;    // Type of page
  order: number;               // Display order (0-based, lower = earlier in flow)
  isActive: boolean;           // Whether page is currently enabled
  config: {
    title: string;             // Page heading displayed to user
    description: string;       // Explanatory text shown above form/content
    buttonText: string;        // Next/Continue button label
    // For 'who-are-you' type only
    enableSSOLogin?: boolean;     // Show Google + Facebook login via SSO (default: false)
    enablePseudoReg?: boolean;    // Show name/email form for guest registration (default: true)
    ssoButtonText?: string;       // Heading above Google/Facebook buttons on who-are-you page
    pseudoFormTitle?: string;     // Optional title above name/email form (e.g., "Or continue as guest")
    nameLabel?: string;        // Label for name input (e.g., "Your Name")
    emailLabel?: string;       // Label for email input (e.g., "Your Email")
    namePlaceholder?: string;  // Placeholder for name input (e.g., "Enter your name")
    emailPlaceholder?: string; // Placeholder for email input (e.g., "your.email@example.com")
    // For 'accept' type only
    checkboxText?: string;     // Text displayed next to checkbox (e.g., "I agree to...")
    /**
     * A list of checkboxes, each with an optional https link to the page it names (camera#330) and two settings (issue 558, lib/events/consent.ts): `shown: false` switches it off, `required: false` makes it optional
     * (`required: true` is an editor's choice that the server checks too; missing is the standard, required on the page). When empty, `checkboxText` is the one checkbox.
     */
    checkboxes?: Array<{ text: string; linkUrl?: string; shown?: boolean; required?: boolean }>;
    // For 'cta' type only
    // checkboxText is repurposed as URL to visit
    hasButton?: boolean;       // If false, CTA is end page (no continue button, auto-continues after URL visit)
    visitButtonText?: string;  // Label for visit URL button (e.g., "Visit Now")
    redirectingText?: string;  // Text shown while redirecting (e.g., "Redirecting you shortly...")
    // Picture pages only (backgroundImageUrl is set; camera#491): the picture always fits the page; these switches control copy and actions around it
    hideTexts?: boolean;       // Hide the title and the text (a screen reader still gets the title)
    hideButtons?: boolean;     // Hide the visit and continue buttons (only when the picture is the link or this is the last page)
    hideVisitButton?: boolean; // Hide only the external URL button; Continue stays available
    pictureLink?: boolean;     // The whole picture is a link to the URL
    // For 'take-photo' type only
    captureButtonText?: string;  // Label for main capture/save button (e.g., "LOVE IT")
    /** Whether guests may reframe beyond the current filling crop. Missing means the existing controls stay available. */
    allowZoomOut?: boolean;
    /** Whether guests may zoom in beyond the current filling crop. Missing means enabled. */
    allowZoomIn?: boolean;
    /** Whether guests may pan the selfie inside the frame. Missing means enabled. */
    allowPan?: boolean;
    retryButtonText?: string;    // Label for retry button (e.g., "TRY AGAIN")
    shareNextButtonText?: string; // Label for next button on share screen (e.g., "NEXT")
    /** Share overlay heading (i18n) */
    shareScreenTitle?: string;
    /** Label beside copy icon on share overlay URL row */
    shareCopyLinkButtonText?: string;
    /** Opens public /share/… page in a new tab */
    shareViewPhotoButtonText?: string;
    /** Line above the suggested caption (i18n) */
    shareSuggestedMessageLabel?: string;
    /** Caption for Twitter/WhatsApp etc.; use `{event}` for the event name */
    shareSocialCaptionTemplate?: string;
    successMessage?: string;     // Message shown after successful save (e.g., "Photo saved successfully! You can now share it.")
    showSharePage?: boolean;     // If false, skip share page and show thank you message instead
    skipShareMessage?: string;   // Message shown when share page is skipped (e.g., "Thank you! Your photo has been saved.")
    // Texts a user reads while the photo of an event with photo approval waits for approval (camera#333); empty = the default text
    pendingPreviewNotice?: string;    // Above the save button: the frame comes after approval
    pendingSavedMessage?: string;     // Notification when the photo was saved and waits
    pendingTitle?: string;            // Heading of the waiting screen
    pendingWaitingMessage?: string;   // The waiting text with the email information; shown as written when set
    /** Whether the post-save photo approval waiting page is shown; missing keeps the existing page visible. */
    showApprovalWaitingPage?: boolean;
    showFrameOnCapture?: boolean; // If true, show frame overlay during live capture; if false, frame only applied after capture (default: true)
    // Camera prompt customization
    cameraPromptTitle?: string;  // Title shown on camera start screen (e.g., "Ready to capture?")
    cameraPromptDescription?: string; // Description on camera start screen (e.g., "Click to start your camera and take a photo")
    // Error and notification messages
    errorFrameMessage?: string;  // Error when frame fails to apply (e.g., "Failed to apply frame. Please try again.")
    errorSaveMessage?: string;   // Error when save fails (e.g., "Failed to save photo: Please try again.")
    linkCopiedMessage?: string;  // Success when link copied (e.g., "Link copied to clipboard!")
    copyErrorMessage?: string;   // Error when copy fails (e.g., "Failed to copy link. Please copy it manually.")
    saveFirstMessage?: string;   // Warning when trying to share before saving (e.g., "Please save the photo first to get a shareable link.")
    // For 'restart' type only
    restartButtonText?: string;  // Optional dedicated label for restarting from the first page
    // For 'welcome' type only (step 0). The button label is `buttonText`; the title is read by screen readers, not shown.
    backgroundImageUrl?: string;  // Fills the screen in any orientation (scaled to cover, centred)
    bottomImageUrl?: string;      // Transparent layer, full width, bottom of the screen
    cornerImageUrl?: string;      // Transparent layer drawn over the bottom one at the same scale (its design sits in the bottom right corner)
    screenImageUrl?: string;      // The picture on the giant screen drawn as a CSS 3D LED wall above the Start button (camera#315)
    screenImageAlt?: string;      // What that picture shows, for screen readers
    /** Flexible welcome-screen composition. When present, this replaces the fixed legacy image layers. */
    welcomeElements?: WelcomeElement[];
    buttonColor?: string;         // Start button fill, e.g. the club's official colour
    buttonTextColor?: string;     // Start button label
    buttonBorderColor?: string;   // Start button ring
  };
  createdAt: string;           // ISO 8601 timestamp when page was added
  updatedAt: string;           // ISO 8601 timestamp of last modification
}

/** Whether guests choose both sections, follow their saved settings, or choose the frame automatically while messages remain independently selectable. */
export type FrameMessageSelectionDisplay = 'automatic' | 'show' | 'hide' | 'messages-only';

/**
 * Event Document Interface
 * Represents a specific event within a partner that uses frames
 * 
 * Why events:
 * - Events need their own frame collections
 * - Enables per-event customization and activation control
 * - Supports event-specific QR codes and sharing
 * - Supports custom page flows for onboarding and thank you pages
 * 
 * Example: "Serie A - AC Milan x AS Roma", "Red Bull Racing - Monaco GP 2025"
 */
export interface Event {
  _id?: ObjectId;                    // MongoDB document ID
  eventId: string;                   // Unique event identifier (UUID)
  name: string;                      // Event name (e.g., "Serie A - AC Milan x AS Roma")
  description?: string;              // Optional event description
  /**
   * Optional path slug on GO_SHORT_HOSTNAMES (e.g. `selfie` → https://go…/selfie → `/capture/{_id}`).
   * Lowercase; unique when set.
   */
  shortUrlSlug?: string | null;
  greatestHitsSlug?: string | null;
  /** The language of the user interface of this event (camera#352): the default texts of the journey, the public photo page and the user emails come from its dictionary. English when missing. */
  uiLanguage?: UiLanguage;
  /** How this event takes the photo (issue 547, lib/camera/mode.ts): its own choice; missing or null = it follows its partner's, which follows the standard (`device`). */
  cameraMode?: 'device' | 'live' | 'still' | 'frame' | null;
  /** Whether this event asks for the permission to show a photo in the public gallery (issue 554): its own choice; missing or null = it follows its partner's, which follows the standard (does not ask). */
  galleryConsent?: boolean | null;
  /** The event's own choice for the other checkbox settings (issue 558, lib/events/checkbox-settings.ts): shown and required per checkbox kind. A kind it makes no choice for follows its partner's, which follows the standard. */
  consentSettings?: StoredCheckboxSettings | null;
  /** The legal part of the e-mails of this event, per language (epic 463, lib/email/legal.ts): its own; missing = it follows its partner's, which follows the general one. */
  emailLegal?: Partial<Record<UiLanguage, string>>;
  /** How a user gets the layout and the message of the frame (epic 444, lib/frame/selection.ts): each `editor` (with a pick), `random` or `user`. Missing = what the event always did. */
  frameSelection?: { layout: { mode: 'editor' | 'random' | 'user'; pick: string | null }; message: { mode: 'editor' | 'random' | 'user'; pick: string | null } } | null;
  /** Whether the ordered selection page follows Frames settings, offers both choices, or hides frame choices while message choice stays independent. Missing = automatic. */
  frameMessageSelectionDisplay?: FrameMessageSelectionDisplay;
  /** Event-specific square tile appearance for frame/layout choices in the guest flow. */
  frameSelectionTiles?: Record<string, { imageUrl?: string; color?: string }>;
  /** Replaced by `frameSelection` (the message-only setting of issue 329, never set on any event); read by the capture page until the selection flow replaces it. */
  frameChoice?: 'random' | 'user' | null;
  /** The guided tour of the capture flow (tips on the first visit and a "Show tour" link) is off unless this is true (camera#356). */
  tourEnabled?: boolean;
  /**
   * The consent page is shown as one small checkbox with one sentence on the Who-are-you page instead of a page of its own, and that page is disabled until it is ticked (issue 523,
   * client feedback 2026-10-09). One setting that both page editors show. Off or missing: the two pages one after the other (lib/events/acceptance.ts).
   * `null` (issue 558) = no choice of its own: it follows its partner's, which follows the standard (off).
   */
  acceptanceOnWhoAreYou?: boolean | null;
  /**
   * Where the editor put the default pages of the journey (issue 535, owner 2026-10-10: "there should be an up/down for the Accept/Who-are-you section as well"): the order of `default-welcome`,
   * `default-consent` and `default-identity`, as numbers on the same scale as the event's own pages. A default page stays a default (its texts follow the dictionary and the text levels); only its
   * place is the event's choice. Missing: the default places (lib/events/default-pages.ts).
   */
  defaultPageOrders?: Record<string, number>;
  /** What this event changed in the words the vetting person describes a photo with (issue 628, lib/photo-vetting/vocabulary.ts). Missing = nothing changed; the event follows its partner, which follows the general level. */
  annotationVocabulary?: StoredVocabulary | null;
  /**
   * What the photo window of the welcome page screen shows (issue 540, docs/WELCOME_SCREEN_PHOTO_PLAN.md; lib/screen/welcome-window.ts): `source` is `selfie` (the event's sample selfie, the default
   * when missing), `photo` (a photo of this event, `photoId` is its submission id) or `standin` (the drawn head and shoulders); `pick` is the sample selfie picked for this event, stored once so the picture does not change on every redraw.
   */
  welcomeWindow?: { source?: 'selfie' | 'photo' | 'standin'; photoId?: string; pick?: { pictureId: string; pickedAt: string } };
  /** The frame and message variant shown in the welcome screen composition. Missing follows the historical default variant. */
  welcomeScreenComposition?: { frameId: string | null; messageIndex: number | null } | null;
  /** Set on events created with the journey defaults (the default consent page and the like); existing events get them through the global switch (lib/admin/defaults-rollout.ts). */
  journeyDefaults?: boolean;
  /** What was last pushed to messmass from the tracked links of this event (camera#320, lib/short-links/sync.ts). */
  shortLinkSync?: { pushedAt: string; totals?: { visitQrCode: number; visitShortUrl: number; qrscanAndroid: number; qrscanIphone: number } };
  /** What was last pushed to messmass of the photo and vetting counters of this event (issue 521, lib/analytics/counters-sync.ts): the time and the numbers. Written only when the counters setting is on. */
  counterSync?: { pushedAt: string; counters?: { totals: Record<string, number>; averages: Record<string, number> } };

  // Partner relationship
  partnerId: string;                 // Reference to parent partner
  partnerName: string;               // Cached partner name for display and filtering
  messmassEventId?: string;          // Cross-ref to the messmass event/project (_id) — shared identity; read by fanmass
  /** Event-level visual visibility overrides. Hidden inherited assets remain unavailable; only this event's catalog is affected. */
  visualAssetPolicy?: VisualAssetLevelPolicy & { inheritanceVersion?: 2 };
  /** `inherit` follows the partner/global default; `template` selects a local event template and stops inheriting its config. */
  experienceTemplate?: ExperienceTemplateSelection | null;
  savetheworldEventId?: string;      // Cross-ref to the savetheworld provisioning call — shared identity, idempotency key
  
  // Event details
  eventDate?: string;                // Optional event date (ISO 8601 timestamp)
  location?: string;                 // Optional event location
  isActive: boolean;                 // Whether event is currently active
  // `tryOn` (the settings of the removed try-on integration) may still be stored on old events; nothing reads or writes it (issue 557, docs/TRYON_REMOVED.md).
  // Photo vetting (camera#263): with `required` a guest's photo is saved pending and reaches the share page, slideshows and feeds only
  // after an event manager or admin approves it. Only a global admin changes it. A missing setting means not required.
  photoVetting?: { required: boolean; updatedAt?: string; updatedBy?: string | null };
  /** Optional advisory scan of new, consent-eligible pending photos; it never changes the human vetting decision. */
  photoModerationPrecheck?: { enabled: boolean; updatedAt?: string; updatedBy?: string | null };
  notifications?: {
    submissionResultEmailEnabled?: boolean; // Legacy master switch: stored off turns the old switches off; missing follows the defaults of the five types (lib/email/types.ts)
    /** The five e-mails (epic 463, lib/email/types.ts): a switch, a subject and a message each; absent follows the default. */
    types?: Partial<Record<'welcome' | 'arrived' | 'approved' | 'declined' | 'followUp', { enabled?: boolean; subject?: string; body?: string }>>;
    submissionResultEmailSubject?: string | null; // Optional legacy event-level subject template (fallback)
    submissionResultEmailBody?: string | null; // Optional legacy event-level plain-text body template (fallback)
    submissionResultEmailSubjectAfterSave?: string | null; // Optional event-level subject template for "send after save"
    submissionResultEmailBodyAfterSave?: string | null; // Optional event-level body template for "send after save"
    submissionResultEmailSenderName?: string | null; // Display name shown in the Resend From header
    termsUrl?: string | null; // Event-specific General Terms and Conditions / Privacy Policy URL for email templates
    submissionResultEmailSendAfterSave: boolean; // Send immediately after submission save
    // Documents may still hold the keys of the removed related-photos and try-on re-submission e-mails; nothing reads them, and a save drops them (issue 557, docs/TRYON_REMOVED.md).
  };
  sharePage?: {
    // Documents may still hold the keys of the removed try-on pictures (`includeTryOnResult`, `pendingTryOnMessage`, ...); nothing reads them, and a save drops them.
    showCreateYourOwnButton?: boolean; // Whether the share page displays a "Create Your Own" CTA back to capture
  };
  
  // Frame assignments
  // This array tracks which frames are assigned to this event and their activation status
  // Global and partner frames can be overridden here at event level
  frames: Array<{
    frameId: string;                 // Reference to frame
    isActive: boolean;               // Frame active status at event level (overrides global/partner)
    addedAt: string;                 // ISO 8601 timestamp when frame was added to event
    addedBy?: string;                // Admin user ID who added this frame
  }>;
  
  // Logo assignments
  // Multiple logos can be assigned per scenario
  // If multiple logos for same scenario: random selection on each display
  // If no logos for scenario: no logo shown
  logos: Array<{
    logoId: string;                  // Reference to logo
    scenario: LogoScenario;          // Where/when to display this logo
    order: number;                   // Order for random selection (lower = higher priority)
    isActive: boolean;               // Whether this logo assignment is active
    addedAt: string;                 // ISO 8601 timestamp when logo was added
    addedBy?: string;                // Admin user ID who added this logo
  }>;
  
  // Custom page flow
  // Defines onboarding and thank you pages shown before/after photo capture
  // Pages with order < [Take Photo] order = onboarding pages
  // Pages with order > [Take Photo] order = thank you pages
  // Empty array = default behavior (go straight to photo capture)
  customPages: CustomPage[];         // Array of custom pages (ordered by order field)
  
  // Customization
  loadingText?: string;              // Legacy; loadEventTexts exposes a custom value as event.texts['event.loading'] and clears it on save.
  logoUrl?: string;                  // Optional event logo URL from a serving host; ImgBB backup URLs are not rendered
  /** A picture drawn under the card of every guest email of this event (the club's footer strip); https, a host the pages may load images from (camera#310). */
  emailFooterImageUrl?: string | null;
  showLogo: boolean;                 // Whether to display logo on event pages (default: false)
  
  // Brand colors
  // Used throughout the event experience for consistent branding
  /**
   * The event's OWN brand colours (camera#380), only ever deliberate: by default they are missing (null or absent) and the colours come from messmass, so the
   * guest pages follow the style of the event's report. A colour set here (or inherited from the partner's default) comes before the messmass style, and
   * after the colours of the Start button of the welcome page.
   */
  brandColor?: string | null;        // Primary brand color hex - used for buttons, focus states
  brandBorderColor?: string | null;  // Border/accent color hex - used for borders, outlines
  visualSettings?: {
    buttonSize: 'xs' | 'sm' | 'md' | 'lg' | 'xl'; // Event action button size, rendered through GDS/Mantine buttons
  };
  
  // Style inheritance from partner
  // Override flags track whether this event uses partner defaults (child) or custom values (orphan)
  // false/undefined = child (inherits from partner, updates when partner changes)
  // true = orphan (custom values, independent of partner changes)
  brandColorsOverridden?: boolean;   // Whether event has custom brand colors
  framesOverridden?: boolean;        // Whether event has custom frame assignments
  logosOverridden?: boolean;         // Whether event has custom logo assignments
  /** What the event chose for the slots of the brick model (lib/slots): only what an editor set. Present (even empty) once the event is on the slot model; before that its `logos` list is read as it always was. */
  slots?: Record<string, { items?: string[]; useDefault?: boolean }>;
  /** The last-known-good snapshot of what the event uses in each place (lib/slots/snapshot.ts, camera#421): read only for an item the library no longer has. */
  /** The picture of the welcome page screen drawn from the default slideshow (lib/screen/welcome-screen-store.ts, issue 327): its address, the hash of what it was drawn from and when. A page's own `screenImageUrl` always wins over it. */
  welcomeScreen?: { url: string; key: string; generatedAt: string; renderVersion: number };
  slotSnapshots?: Record<string, Array<{ id: string; name: string; imageUrl: string | null; thumbnailUrl: string | null; mimeType: string | null; width: number | null; height: number | null; source?: string; scope: string; takenAt: string }>>;
  
  // Generated default frame (docs/DEFAULT_FRAME_PLAN.md): generated images and design data; served/applied only when generatedFrameEnabled is exactly true.
  // Optional event-level frame; only an explicit action enables it, then it applies only without an active own frame.
  frameDesign?: FrameDesign;
  /** An editor explicitly generated and enabled the event's optional default frame. Missing is off. */
  generatedFrameEnabled?: boolean;

  // Statistics
  submissionCount?: number;          // Cached count of submissions for this event
  
  // Admin tracking
  createdBy: string;                 // Admin user ID from SSO who created this event
  createdAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  updatedAt: string;                 // ISO 8601 timestamp with milliseconds UTC
}

// ============================================================================
// LOGOS COLLECTION
// ============================================================================

/**
 * Logo Scenario Type
 * Defines where/when a logo should be displayed
 * 
 * Why four scenarios:
 * - slideshow-transition: Logo shown during slide transitions with fade in/out
 * - onboarding-thankyou: Logo displayed on custom pages (top center above title)
 * - loading-slideshow: Logo shown while slideshow is loading
 * - loading-capture: Logo shown while capture app is loading
 */
export enum LogoScenario {
  SLIDESHOW_TRANSITION = 'slideshow-transition',
  ONBOARDING_THANKYOU = 'onboarding-thankyou',
  LOADING_SLIDESHOW = 'loading-slideshow',
  LOADING_CAPTURE = 'loading-capture',
}

/**
 * Logo Document Interface
 * Represents an uploaded logo that can be assigned to events
 * 
 * Why separate from frames:
 * - Logos have different display rules (scenarios vs overlay)
 * - Logos support multiple per scenario with random selection
 * - Logos have different dimensions and aspect ratios
 * - Simpler management and assignment logic
 */
export interface Logo {
  _id?: ObjectId;                    // MongoDB document ID
  logoId: string;                    // Unique logo identifier (UUID)
  name: string;                      // Human-readable logo name
  description?: string;              // Optional logo description
  imageUrl: string;                  // Logo image URL from a serving host; ImgBB copies are backup-only
  thumbnailUrl: string;              // Thumbnail URL from a serving host; ImgBB copies are backup-only
  width: number;                     // Logo width in pixels
  height: number;                    // Logo height in pixels
  fileSize: number;                  // File size in bytes
  mimeType: string;                  // MIME type (e.g., "image/png")
  
  // Status
  isActive: boolean;                 // Whether logo is available for assignment
  
  // Admin tracking
  createdBy: string;                 // Admin user ID from SSO
  createdAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  updatedAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  
  // Usage statistics
  usageCount?: number;               // Number of events using this logo
  lastUsedAt?: string;               // ISO 8601 timestamp of last use

  // Who owns the logo (camera#361): missing scope = global, the library admins fill. See lib/library.
  scope?: 'global' | 'partner' | 'event';
  /** Parent-controlled sharing boundary. Missing preserves the pre-inheritance availability semantics. */
  shareToChildren?: boolean;
  partnerId?: string;                // partner UUID, for scope 'partner' (and the partner of an event upload)
  eventId?: string;                  // the event's UUID (Event.eventId), for scope 'event'
  // A logo that was not uploaded (camera#367): 'messmass' for the partner's logo imported from messmass, and the address it came from.
  source?: 'messmass';
  sourceUrl?: string;
}

// ============================================================================
// FRAMES COLLECTION
// ============================================================================

/**
 * Frame Document Interface
 * Represents a graphical frame template in the database.
 *
 * This describes what frame documents ACTUALLY contain, verified against every
 * document in the collection and against the only code path that creates one
 * (`app/api/frames/route.ts` POST, which writes exactly these fields). Keep
 * those in agreement: a frame query typed against fields no document has
 * silently returns nothing rather than failing, which is the exact bug this
 * shape replaced.
 *
 * Frames have no stored dimensions. Per-event frame selection lives on the
 * event (`Event.frames[]`), not here. Ownership (camera#361): a frame is global
 * unless it carries `scope: 'partner'` or `scope: 'event'` (see lib/library); the
 * partner's list of global frames it took is `Partner.library.frames`.
 */
export interface Frame {
  _id?: ObjectId;                    // MongoDB document ID
  frameId: string;                   // Unique frame identifier (UUID)
  name: string;                      // Human-readable frame name
  description: string;               // Operator notes; may be an empty string
  category: string;                  // Grouping label; defaults to 'general' on create
  imageUrl: string;                  // Frame image URL from a serving host; ImgBB copies are backup-only
  deleteUrl: string;                 // ImgBB deletion URL for the backup asset
  imageId: string;                   // ImgBB asset identifier for the backup
  fileSize: number | null;           // Asset size in bytes; null when imgbb omits it
  mimeType: string;                  // e.g. "image/png"
  isActive: boolean;                 // Whether the frame is offered for selection
  createdBy: string;                 // Admin user ID from SSO
  createdAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  updatedAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  // Who owns the frame (camera#361): missing scope = global. See lib/library.
  scope?: 'global' | 'partner' | 'event';
  /** Parent-controlled sharing boundary. Missing preserves the pre-inheritance availability semantics. */
  shareToChildren?: boolean;
  partnerId?: string;                // partner UUID, for scope 'partner' (and the partner of an event upload)
  eventId?: string;                  // the event's UUID (Event.eventId), for scope 'event'
  /**
   * Where a message is written on this frame (camera#366, lib/frame/message-area.ts): a text-free frame that carries the messages of an event. A frame with a message
   * area is not a complete frame the guest picks; an event's messages choose it (`frameDesign.messageFrames`).
   */
  messageArea?: { messageBox: { x: number; y: number; width: number; height: number }; messageColor?: string; layers?: Array<{ id: 'header' | 'footer'; x: number; y: number; width: number; height: number }> };
}

// ============================================================================
// IMAGES COLLECTION
// ============================================================================

/**
 * A picture of the Images library (camera#368, docs/LIBRARIES.md): what a picture field chooses (the welcome page pictures, the CTA page
 * picture, the email footer, the slideshow screen overlay). The field keeps the plain address (`imageUrl`), so the pages that draw it do not
 * read this collection. The id is `pictureId`, not `imageId`: on a frame `imageId` is the asset id of the imgbb mirror. Not assigned to an event
 * (no list on the event); an event's library is what its fields may choose from.
 */
export interface LibraryImage {
  _id?: ObjectId;                    // MongoDB document ID
  pictureId: string;                 // Unique picture identifier (UUID)
  name: string;                      // Human-readable name
  description: string;               // Optional notes; may be an empty string
  imageUrl: string;                  // The picture's address (Vercel Blob), the string a field stores
  thumbnailUrl: string;              // Same as imageUrl (Blob has no separate thumbnail)
  width: number;                     // Size in pixels, read from the file (0 when it cannot be read, e.g. an SVG without a size)
  height: number;
  fileSize: number | null;           // Bytes
  mimeType: string;                  // e.g. "image/png", "image/svg+xml"
  isActive: boolean;                 // Switched off: no longer offered to be newly chosen; fields that use it keep it
  createdBy: string;                 // Admin user ID from SSO
  createdAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  updatedAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  /** What the picture is for, when it is for something in particular: `['sample-selfie']` (lib/library/sample-selfie.ts, issue 540). A tagged picture is kept out of the general Images lists. */
  tags?: string[];
  // Who owns the picture: missing scope = global. See lib/library.
  scope?: 'global' | 'partner' | 'event';
  /** Parent-controlled sharing boundary. Missing preserves the pre-inheritance availability semantics. */
  shareToChildren?: boolean;
  partnerId?: string;                // partner UUID, for scope 'partner' (and the partner of an event upload)
  eventId?: string;                  // the event's UUID (Event.eventId), for scope 'event'
}

// ============================================================================
// SUBMISSIONS COLLECTION
// ============================================================================

/**
 * Device Type
 * Identifies the device used for photo capture/upload
 */
export enum DeviceType {
  MOBILE_IOS = 'mobile_ios',
  MOBILE_ANDROID = 'mobile_android',
  DESKTOP = 'desktop',
  TABLET = 'tablet',
  UNKNOWN = 'unknown',
}

/**
 * Submission Method
 * How the photo was provided by the user
 */
export enum SubmissionMethod {
  CAMERA_CAPTURE = 'camera_capture',  // Live camera capture
  FILE_UPLOAD = 'file_upload',        // File uploaded from device
}

/**
 * Submission Status
 * Lifecycle status of the submission
 */
export enum SubmissionStatus {
  PROCESSING = 'processing',    // Image composition in progress
  COMPLETED = 'completed',      // Successfully processed
  FAILED = 'failed',            // Processing failed
  DELETED = 'deleted',          // Soft deleted by user
}

/**
 * User Consent Record
 * Tracks acceptance of terms, GDPR consents, or marketing opt-ins
 * 
 * Why stored per submission:
 * - Legal requirement to track exactly what user agreed to and when
 * - Supports audit trails for GDPR compliance
 * - Links consent to specific submission context
 */
export interface UserConsent {
  pageId: string;              // Reference to customPage that generated this consent
  pageType: 'accept' | 'cta';  // Type of page (for categorization)
  checkboxText: string;        // Exact text user agreed to (immutable record)
  /** Purpose of a built-in consent checkbox, when known. */
  kind?: 'terms' | 'cookies' | 'privacy' | 'marketing';
  linkUrl?: string;            // The https address the checkbox linked to, when it had one (camera#330)
  /** True when the box was ticked. False only for an optional checkbox that was shown and left unticked (issue 558); every record made before that is true. */
  accepted: boolean;
  acceptedAt: string;          // ISO 8601 timestamp when the user answered: when the box was ticked, or when an optional box was left unticked
  /** The one sentence the user ticked when the checkboxes were shown as one on the Who-are-you page (issue 523): exactly what was read. */
  shownText?: string;
  /** Only ever `false` (issue 558): the checkbox was optional when it was shown. A record without it was a required checkbox. */
  required?: false;
}


/**
 * One stored copy of a submission's picture (issue 509, docs/STORAGE_ARCHITECTURE.md "Built"). A submission lists a copy for every file that holds one of its pictures, so "is this picture safe?"
 * is answered from the submission itself: how many copies exist, in which store, and when each was last read back. At most one entry per `role` and `store`; writing it again replaces it.
 * Designed so a later manifest collection can be filled from it (an entry is that manifest's `copies[]` row plus the role).
 *
 * `verified` only after a provider read-back matched `bytes` bytes (`verifiedAt` is then set). `unverified`: the file was written (the address is known) but the read-back could not tell (a timeout, a 5xx).
 * `failed`: the copy was not made, or the read-back showed it is gone or the wrong size; `error` says why, and an address / delete link that is known is kept so deleting the submission can still reach it.
 * `deleted`: a historical copy entry was deliberately removed (`deletedAt`); retained for legacy records and erasure audit. Current approval and image-safety copy jobs never create this state.
 */
export interface ImageCopy {
  /** `original`: the untouched full-frame source; `unframed`: the plain crop; `composed`: the framed picture. */
  role: 'original' | 'unframed' | 'composed';
  /** `blob`: this project's Vercel Blob store; `r2`: private Cloudflare R2; `imgbb`: third-party copy. */
  store: 'blob' | 'r2' | 'imgbb';
  state: 'verified' | 'unverified' | 'failed' | 'deleted';
  /** Address of the file in that store (of a `deleted` one: where it was), or null when none was made. */
  url: string | null;
  /** Private provider object path, used for R2 and never exposed to browser responses. */
  objectKey?: string | null;
  /** Size in bytes that was written (and that the read-back must report). */
  bytes: number | null;
  /** ISO time of the last successful read-back, null until one succeeded. */
  verifiedAt: string | null;
  /** ISO time this entry was written. */
  recordedAt: string;
  /** ISO time the file was deleted on purpose; set only when `state` is `deleted`. */
  deletedAt?: string | null;
  /** ImgBB only: the link that deletes the file (the host has no other way to delete). Never sent to a browser. */
  deleteUrl?: string | null;
  /** ImgBB only: the host's own id of the file. */
  externalId?: string | null;
  /** Why it is not verified or failed; absent when verified. */
  error?: string | null;
}


/**
 * Submission Document Interface
 * Represents a user photo submission with complete metadata
 * 
 * Additional onboarding and consent data:
 * - userInfo: Name and email collected from 'who-are-you' pages
 * - consents: Array of acceptances from 'accept' and 'cta' pages
 * 
 * Why store in submission:
 * - All capture session data kept together for easy retrieval
 * - Single query gets complete context
 * - Supports GDPR data export requirements
 * - Maintains audit trail of what user agreed to per submission
 */
export interface Submission {
  _id?: ObjectId;                    // MongoDB document ID
  submissionId: string;              // Unique submission identifier (UUID)
  userId: string;                    // User ID from SSO
  userEmail: string;                 // User email from SSO
  userName?: string | null;          // Cached display name used by share/profile/admin surfaces
  /** Canonical contact lifecycle. userInfo/userEmail remain compatibility mirrors for older routes and deployments. */
  guestContact?: {
    status: 'awaiting_contact' | 'draft' | 'complete' | 'erased';
    source: 'typed_email' | 'social_login' | 'legacy' | null;
    name: string | null;
    email: string | null;
    updatedAt: string | null;
    completedAt: string | null;
  };
  frameId: string;                   // Reference to frame used
  
  // Partner/Event context for gallery organization
  partnerId: string | null;          // Partner ID if submission is from event capture, null for general
  partnerName: string | null;        // Cached partner name for display
  eventIds: string[];                // Array of event IDs where this submission appears (supports reusability)
  eventName: string | null;          // Cached event name for display (primary event)
  
  // Production/browser image sources are Camera Vercel Blob (live) or the appropriate public R2 CDN.
  // ImgBB URLs are retained only in internal backup manifests and are never rendered or returned as image sources.
  imageUrl?: string;                 // Legacy/current primary public image URL used by share/slideshow/admin surfaces
  previewImageUrl?: string | null;   // Smaller downscaled serving-store image (Vercel Blob); legacy ImgBB URLs are backup-only and must not be rendered
  /** The giant screen's picture: longest edge at most 1920 px, WebP (camera#476, S7, lib/submissions/screen-picture.ts). The slideshow sends it instead of `imageUrl` when it exists; equal to `imageUrl` when that is already small. */
  screenImageUrl?: string | null;
  screenImageBytes?: number;
  deleteUrl?: string;                // ImgBB delete URL when the image is managed by Camera
  // The pure full-frame camera image (camera#210): not cropped, not framed, not mirrored, stored in Vercel
  // Blob under originals/<eventId>/ and never returned by a public route. Submissions made before
  // camera#210 (and when the original could not be uploaded) have no `reframe` and carry the composite here.
  originalImageUrl: string;
  finalImageUrl: string;             // Composed photo with frame
  // How the original was framed (mode, zoom, crop box in source pixels, frame aspect, mirrored), so any crop can
  // be redone. Present exactly when originalImageUrl is a distinct full-frame original.
  reframe?: ReframeRecord | null;
  /** Every stored copy of this submission's pictures and its state (issue 509, lib/storage/image-copies.ts). Admin and delete-flow only: it names the private unframed crop, so no public route may return it. */
  imageCopies?: ImageCopy[];
  /** Hex SHA-256 of the capture page's random capture secret (P0-30); proves which browser took the photo. Never returned to a browser. */
  captureSecretHash?: string;
  eventId?: string | null;           // Legacy/current single-event mirror for filtering
  frameName?: string | null;         // Cached frame name used by admin listings
  frameCategory?: string | null;     // Cached frame category used by admin filters
  // The generated default frame image and message this photo used (camera#236); set only when the event had no frame
  // of its own. The image is kept for good (other photos use the same file), so it is never deleted with the submission.
  frameVariant?: { index: number | null; message: string | null; imageUrl: string } | null;
  imageId?: string | null;           // ImgBB image id when returned by upload API
  fileSize?: number | null;          // Current top-level file size mirror used by some admin tools
  mimeType?: string | null;          // Current top-level mime type mirror used by some admin tools
  submissionKind?: 'original' | 'tryon_result'; // 'tryon_result' = a stored picture of the removed try-on integration: kept, never public (lib/submissions/visibility.ts); missing = an original
  sourceSubmissionId?: string | null; // Mongo _id string of the originating submission for derived try-on results
  sourceJobId?: string | null;       // Queue job that produced the derived try-on result
  // Stored by the removed try-on integration (issue 557, docs/TRYON_REMOVED.md); only the deletion of the submission's files reads the two URLs.
  tryOnRequest?: { sourceImageUrl?: string | null; sourceDeleteUrl?: string | null } | null;
  reviewStatus?: 'pending_review' | 'approved' | 'rejected'; // Moderation status of the photo (photo vetting); a missing status counts as approved
  reviewedAt?: string | null;
  reviewedBy?: string | null;
  reviewNotes?: string | null;
  approvedAt?: string | null;
  approvedBy?: string | null;
  // A photo of a vetted event while it waits (camera#266): the plain framed-size photo in an unlisted Blob object (never mirrored,
  // never returned by a public route), what approval needs to compose the real picture, and the history of the review. The
  // branded composite does not exist until approval; imageUrl and finalImageUrl are absent until then.
  photoReview?: {
    photoUrl: string | null;         // Plain photo in Blob `pending/<event>/…`; retained after approval for review/repair and removed only by the submission erasure flow
    photoSize: number;
    photoMime: string;
    shareOptIn: boolean;             // The guest's pledge-wall choice, applied when the photo is approved
    submittedAt: string;
    /** Baseline of a moderator reopening a decided photo. Public links show a temporary review notice until the next decision. */
    returnedAt?: string;
    returnedFromStatus?: 'approved' | 'rejected';
    returnedWasPubliclyVisible?: boolean;
    // Older documents may also hold `tryOn`; the removed integration no longer reads or writes it.
  } | null;
  /** Server-only Hetzner moderation signal for the exact pending photo revision; never an approval/rejection decision. */
  moderationPrecheck?: {
    enabledAtCapture: true;
    status: 'queued' | 'submitting' | 'queued_remote' | 'running' | 'completed' | 'failed';
    photoUrl: string;
    sourceRevision?: string;
    normalizedRevision?: string;
    idempotencyKey?: string;
    jobId?: string;
    queuedAt: string;
    startedAt?: string;
    completedAt?: string;
    attempts: number;
    nextAttemptAt?: string;
    leaseToken?: string;
    lastErrorCode?: string;
    result?: {
      schemaVersion: 'camera-moderation.v1';
      model: string;
      signal: 'flagged' | 'uncertain' | 'no_flags_detected';
      flags: string[];
      categories: Record<string, 'detected' | 'not_detected' | 'uncertain'>;
      evidence: string;
      limitations: string;
      completedAt: string;
      sourceRevision: string;
      normalizedRevision: string;
    };
  };
  shareToken?: string | null;        // Opaque share id of a vetted photo (/share/<token>); older photos use their database id
  /** Human review and optional correction of one exact Fanmass result revision; Fanmass remains the immutable source. */
  fanmassAnalysisReview?: {
    status: 'corrected' | 'confirmed';
    confirmedAt?: string;
    confirmedBy?: string;
    sourceRevision?: string;
    analysisGeneration?: number;
    correction?: {
      correctedAt: string;
      correctedBy: string;
      sourceRevision: string;
      analysisGeneration: number;
      summary: Record<string, unknown>;
      analysis: Record<string, unknown>;
      boxes: { people: Array<Record<string, unknown>>; faces: Array<Record<string, unknown>> };
    };
  };
  /** Why the photo was rejected, as keys of the `reject_reason` group of the vocabulary (issue 628); the free text of the decision stays in the review history. Missing on a photo that was not rejected (or rejected before reasons existed). */
  rejectReasons?: string[];
  /** The user's own, separate permission to show the photo in the public gallery, kept as evidence (issue 554, lib/events/gallery-consent.ts): present only when the box was ticked. */
  publicGalleryConsent?: { version: 1; grantedAt: string; required?: true } | null;
  reviewHistory?: Array<{ action: 'approve' | 'reject' | 'return_to_vetting'; by: string; at: string; reason?: string | null; reasons?: string[] }>; // `reasons`: the reject reason keys of a rejection (issue 628); older entries have none
  isShareVisible?: boolean;          // Public share-page publication flag
  isSlideshowEligible?: boolean;     // Slideshow playlist eligibility flag
  
  // Submission details
  method: SubmissionMethod;          // Camera capture or file upload
  status: SubmissionStatus;          // Processing status
  
  // User information collected from onboarding pages
  // Only present if event has 'who-are-you' pages
  // Stored here for GDPR compliance and easy data export
  userInfo?: {
    name?: string;                   // User's name from onboarding form
    email?: string;                  // User's email from onboarding form
    collectedAt: string;             // ISO 8601 timestamp when data was collected
  };
  /** Values autosaved while the post-photo contact form is being completed; promoted to userInfo on Continue. */
  userInfoDraft?: {
    name?: string;
    email?: string;
    updatedAt: string;
  };
  
  // Consent records from accept/CTA pages
  // Empty array if no consent pages in event flow
  // Each consent is immutable record of what user agreed to
  consents: UserConsent[];           // Array of user consent acceptances
  /** A capture with missing editor-required consent stays private until consent arrives or its 24-hour cleanup runs. */
  consentStatus?: 'pending' | 'expiring' | 'received' | 'expired';
  consentExpiresAt?: string;
  consentExpiredAt?: string;
  consentPendingReason?: 'gallery' | 'acceptance';
  consentShareOptIn?: boolean;
  /** Captures submitted without a user identity stay private and are erased after 24 hours. */
  retentionStatus?: 'pending_erasure' | 'erasing' | 'erased';
  retentionExpiresAt?: string;
  retentionErasedAt?: string;
  /** Event-owner media-use authorization. This is a separate rights basis and never participant consent. */
  mediaUseAuthorization?: {
    version: 1;
    status: 'active';
    source: 'event_owner_instruction';
    batchId?: string;
    authorizationId: string;
    eventId: string;
    grantedAt: string;
    scopes: Array<'storage' | 'admin_review' | 'manual_analysis' | 'analytics' | 'public_gallery' | 'public_share' | 'slideshow' | 'download'>;
    note: string;
    sourceSha256: string;
    historicalReviewStatus: 'approved' | 'rejected';
  } | null;
  /** A verified privacy request permanently fences this photo from all normal reads and writes before its record is scrubbed. */
  privacyErasure?: {
    state: 'fenced' | 'record_erased';
    requestId: string;
    fencedAt: string;
    recordErasedAt?: string;
  };
  
  // Comprehensive metadata for tracking and analytics
  metadata: {
    // Device information. New photos store only a coarse device (decision 243, issue 521 phase 2; lib/device/coarse.ts): the class and the browser family, never the user agent or an IP address.
    deviceType: DeviceType;
    deviceClass?: 'ios' | 'android' | 'desktop' | 'unknown';  // New photos: the class, made from the user agent at the request
    browserFamily?: string;          // New photos: safari, chrome, firefox, edge, samsung, opera, in-app, other (no version)
    deviceInfo?: string;             // LEGACY: the full user agent string of photos taken before decision 243; no longer written. Read only to classify the device at read time.
    browserInfo?: string;            // Declared, never filled
    
    // Location data (declared, never filled)
    ipAddress?: string;              // LEGACY: the IP address of photos taken before decision 243; no longer written, read by nothing. Old values stay until the owner decides.
    country?: string;                // Derived from IP
    city?: string;                   // Derived from IP
    geolocation?: {                  // GPS coordinates if available
      latitude: number;
      longitude: number;
      accuracy: number;
    };
    
    // Image technical details
    originalWidth: number;           // Original photo width
    originalHeight: number;          // Original photo height
    originalFileSize: number;        // Original file size in bytes
    originalMimeType: string;        // e.g., "image/jpeg"
    finalWidth: number;              // Final composed image width
    finalHeight: number;             // Final composed image height
    finalFileSize: number;           // Final file size in bytes
    
    // Processing details
    processingTimeMs?: number;       // Time taken to process (milliseconds)
    compositionEngine?: string;      // "canvas-api" or other
    identityStatus?: 'NO USER' | 'REGISTERED'; // Identity present when the capture upload was received
    
    // Email delivery
    emailSent: boolean;              // Whether email was sent
    emailSentAfterSave?: boolean;    // Whether email was sent from "after save" policy
    emailSentAfterRelatedPhotos?: boolean; // Whether email was sent from "after related photos" policy
    emailSendAfterRelatedPending?: boolean; // Whether related-photo email is waiting on publish readiness
    emailSentAt?: string;            // ISO 8601 timestamp
    emailRecipient?: string;         // Normalized recipient address
    emailProvider?: string;          // Delivery provider, e.g. "resend"
    emailMessageId?: string | null;  // Provider message id when available
    emailSkippedAt?: string;         // ISO 8601 timestamp if delivery was skipped
    emailSkipReason?: string;        // Why delivery was skipped
    emailFailedAt?: string;          // ISO 8601 timestamp if delivery failed
    emailError?: string;             // Error message if email failed
    shareUrl?: string;               // Public share URL emailed to the user
    /** A vetted decision email waits here when moderation finishes before the guest's email is collected. */
    approvalEmailPending?: boolean;
    rejectionEmailPending?: boolean;
    rejectionEmailSent?: boolean;
    rejectionEmailAt?: string;
    rejectionEmailSkipReason?: string | null;
    rejectionEmailRecipient?: string;
    rejectionEmailProvider?: string;
    rejectionEmailMessageId?: string | null;
    rejectionEmailError?: string | null;
    /** Atomic short-lived claim prevents duplicate decision emails when login callbacks race. */
    decisionEmailSending?: boolean;
    decisionEmailSendingAt?: string;
  };
  
  // Sharing and engagement
  shareCount: number;                // Number of times shared
  downloadCount: number;             // Number of times downloaded
  lastSharedAt?: string;             // ISO 8601 timestamp
  
  // Archive and visibility control (replaces soft delete)
  isArchived: boolean;               // Admin-level archive flag (hidden from all views except archived page)
  archivedAt?: string;               // ISO 8601 timestamp when archived
  archivedBy?: string;               // Admin user ID who archived this submission
  
  hiddenFromPartner: boolean;        // Hidden from partner-level views (but not deleted)
  hiddenFromEvents: string[];        // Array of event IDs where this submission is hidden
  
  // Slideshow tracking for playlist generation
  // Tracks how many times this submission has been displayed in each slideshow
  // Key = slideshowId, Value = { count, lastPlayedAt }
  slideshowPlays?: Record<string, {
    count: number;                   // Number of times shown in this specific slideshow
    lastPlayedAt: string;            // ISO 8601 timestamp of last play in this slideshow
  }>;
  
  // Global aggregates (computed from slideshowPlays for backward compatibility)
  playCount?: number;                // Total plays across all slideshows (default: 0)
  lastPlayedAt?: string;             // ISO 8601 timestamp of most recent play
  
  // Timestamps
  createdAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  updatedAt: string;                 // ISO 8601 timestamp with milliseconds UTC
}

// ============================================================================
// SLIDESHOWS COLLECTION
// ============================================================================

/**
 * Slideshow Document Interface
 * Represents a 16:9 slideshow configuration for an event
 * 
 * Why slideshows:
 * - Event organizers need to display submissions on screens during events
 * - Smart playlist algorithm ensures all submissions get displayed fairly
 * - Supports multiple slideshow instances per event for different screens
 * 
 * Playlist Logic:
 * - Always selects the 5 least-played submissions (by playCount, then createdAt)
 * - Groups submissions by aspect ratio: 16:9 (full screen), 1:1 (2x1 mosaic), 9:16 (3x1 mosaic)
 * - Skips 1:1 and 9:16 images if not enough to create complete mosaics
 * - Updates playCount and lastPlayedAt after each display
 * 
 * Display Format:
 * - 16:9 canvas at 1920x1080px
 * - 16:9 images: Full screen display
 * - 1:1 images: 2 images side-by-side (800x800px each) with equal padding
 * - 9:16 images: 3 images side-by-side (540x960px each) with equal padding
 */
export interface Slideshow {
  _id?: ObjectId;                    // MongoDB document ID
  slideshowId: string;               // Unique slideshow identifier (UUID)
  eventId: string;                   // Reference to parent event
  eventName: string;                 // Cached event name for display
  name: string;                      // User-defined slideshow name (e.g., "Main Screen", "VIP Lounge")
  
  // Slideshow settings
  isActive: boolean;                 // Whether slideshow is currently active
  transitionDurationMs: number;      // Duration each slide is displayed (milliseconds, default: 5000)
  fadeDurationMs: number;            // Duration of fade transition (milliseconds, default: 1000)
  
  // Rolling buffer settings for infinite smooth playback
  /** Upcoming slides prefetched behind the one on screen (default: 10 → 11 FIFO slots with current). */
  bufferSize: number;
  refreshStrategy: 'continuous' | 'batch'; // How to refresh playlist (default: 'continuous')
  /** Stop after one pass through the buffer, or rotate indefinitely (default: loop) */
  playMode?: 'once' | 'loop';
  /** Submission order before mosaic grouping (default: fixed = least-played sort) */
  orderMode?: 'fixed' | 'random';
  // Slideshows stored before the try-on removal may hold `submissionSourceMode` and `manualSubmissionIds`; nothing reads them: a slideshow plays the
  // approved plain photos of its event (issue 557, docs/TRYON_REMOVED.md).
  /** Two picture layers: the next picture fades in over the one before instead of replacing it (camera#476, S4b). Off until the owner has seen it. */
  crossfade?: boolean;
  /** When an admin last pressed "Reload the screen" (ISO time). Playlist answers carry it as `reloadToken`; an open full-screen player that sees a new one reloads (camera#476, S8b). */
  reloadRequestedAt?: string;

  /** Failover gradient (top-right → bottom-left): CSS hex colors */
  backgroundPrimaryColor?: string;
  backgroundAccentColor?: string;
  /** Optional image between gradient and slides (uploaded by admin) */
  backgroundImageUrl?: string | null;
  /** Letterbox stage in container vs crop to cover (browser or layout cell) */
  viewportScale?: 'fit' | 'fill';
  /**
   * Stage width ÷ height (e.g. 16/9, 4/3, 1, 9/16). When omitted or null, event default applies
   * (16:9 unless overridden here).
   */
  stageAspect?: number | null;
  /** A giant-screen design: a picture over the stage with a window for the photos, a QR code and texts (camera#309). */
  screenDesign?: import('@/lib/slideshow/screen-design').ScreenDesign | null;
  /** The slideshow the event's welcome page screen and its giant screen start from (camera#326): the generated one, or the one an editor set as default. At most one per event. */
  isDefault?: boolean;
  /** Set only while this event default is inherited from its partner's content defaults. Editing the event removes this link and creates an override. */
  inheritedFromPartnerId?: string;
  inheritedPartnerRevision?: number;
  /** Original generated/event-local settings retained so clearing a partner field can restore the event's own baseline. */
  inheritanceBaseline?: Partial<Pick<Slideshow, 'name' | 'isActive' | 'transitionDurationMs' | 'fadeDurationMs' | 'bufferSize' | 'refreshStrategy' | 'playMode' | 'orderMode' | 'crossfade' | 'backgroundPrimaryColor' | 'backgroundAccentColor' | 'backgroundImageUrl' | 'viewportScale' | 'stageAspect' | 'screenDesign'>>;
  
  // Admin tracking
  createdBy: string;                 // Admin user ID from SSO who created this slideshow
  createdAt: string;                 // ISO 8601 timestamp with milliseconds UTC
  updatedAt: string;                 // ISO 8601 timestamp with milliseconds UTC
}

// ============================================================================
// SLIDESHOW LAYOUTS COLLECTION
// ============================================================================

/**
 * One region on a grid (CardMass-style tile union). Each area plays one slideshow.
 */
export interface SlideshowLayoutArea {
  /** Stable region id; public layout player sends this as playlist `instanceKey` for independent random order per cell */
  id: string;
  label: string;
  /** Tile ids "r-c" covering this region; must not overlap other areas */
  tiles: string[];
  /** Preview color in admin builder (optional) */
  color?: string;
  slideshowId: string | null;
  /** Phase offset so duplicate slideshowIds in one layout show different slides */
  delayMs: number;
  /** FIT = contain, FILL = cover; aspect ratio always preserved */
  objectFit: 'contain' | 'cover';
}

/**
 * Composite videowall: multiple cells, each hosting an existing slideshow config.
 */
export interface SlideshowLayout {
  _id?: ObjectId;
  layoutId: string;
  eventId: string;
  eventName: string;
  name: string;
  rows: number;
  cols: number;
  /** Each grid cell is uw:uh (default 16:9); outer videowall = (cols×uw):(rows×uh) */
  cellAspect?: SlideshowLayoutCellAspect;
  areas: SlideshowLayoutArea[];
  /** Optional outer frame CSS (background-* only), same idea as CardMass boards */
  background?: string;
  /**
   * Public `/slideshow-layout/...` always scales the whole grid to fit (contain). API save normalizes to `fit`.
   * Type allows legacy `fill` in old documents; not used for the composite player.
   */
  viewportScale?: 'fit' | 'fill';
  /** Flex alignment of rigid grid in viewport (Tailwind items- / justify- utilities on public page) */
  alignVertical?: 'top' | 'middle' | 'bottom';
  alignHorizontal?: 'left' | 'center' | 'right';
  /** Letterbox safety gradient corners (#RRGGBB); empty → defaults like single slideshow */
  safetyPrimaryColor?: string;
  safetyAccentColor?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type NewSlideshowLayout = Omit<SlideshowLayout, '_id'>;

// ============================================================================
// LANDING PAGES COLLECTION
// ============================================================================

export type LandingPageTargetType = 'slideshow' | 'layout';

/**
 * Public experience landing page for an event. Today it embeds either one slideshow or one slideshow layout,
 * while optional CTA metadata can route users into related app flows such as capture.
 */
export interface LandingPage {
  _id?: ObjectId;
  landingPageId: string;
  eventMongoId: string;
  eventId: string;
  eventName: string;
  slug: string;
  title?: string | null;
  description?: string | null;
  logoId?: string | null;
  logoUrl?: string | null;
  qrCodeImageUrl?: string | null;
  url?: string | null;
  urlButtonText?: string | null;
  termsMarkdown?: string | null;
  termsFileName?: string | null;
  privacyMarkdown?: string | null;
  privacyFileName?: string | null;
  backgroundColor?: string | null;
  titleColor?: string | null;
  descriptionColor?: string | null;
  qrTitleColor?: string | null;
  cookiesTitleColor?: string | null;
  cookiesBodyColor?: string | null;
  legalTitleColor?: string | null;
  legalLinkTextColor?: string | null;
  buttonColor?: string | null;
  buttonTextColor?: string | null;
  customCssPresetId?: string | null;
  customCssClassName?: string | null;
  customCss?: string | null;
  cookieConsentEnabled: boolean;
  /** Whether the cookie checkbox must be ticked before the link works (issue 558). Missing or true: it must (what the box always did); false: the checkbox is optional and the link works without it. */
  cookieConsentRequired?: boolean;
  targetType: LandingPageTargetType;
  targetId: string;
  targetName: string;
  isActive: boolean;
  /** One event-owned landing page selected for /landing/event/<eventMongoId>. */
  isDefault?: boolean;
  /** Set only on the event-specific materialized copy of a partner landing-page default. */
  inheritedFromPartnerId?: string;
  inheritedPartnerRevision?: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface LandingPageCssPreset {
  _id?: ObjectId;
  presetId: string;
  name: string;
  className: string;
  css: string;
  isSystem: boolean;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// PARTNER USER ACCESS COLLECTION
// ============================================================================

export type PartnerAppKey = 'events';
export type PartnerAccessRole = 'viewer' | 'manager' | 'admin';

/**
 * Partner-scoped access assignment.
 * Identity still comes from SSO / Camera session, while this collection stores tenant-level permissions.
 */
export interface PartnerUserAccess {
  _id?: ObjectId;
  accessId: string;
  partnerId: string;
  partnerName: string;
  userId?: string | null;
  userEmail: string;
  userName?: string | null;
  appKey: PartnerAppKey;
  role: PartnerAccessRole;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// USERS CACHE COLLECTION (Optional)
// ============================================================================

/**
 * User Cache Document Interface
 * Optional cache of SSO user data to reduce API calls to SSO service
 * 
 * Why cache:
 * - Reduces load on SSO service
 * - Improves response time for user profile pages
 * - Provides data availability if SSO service is temporarily unavailable
 * 
 * Cache strategy:
 * - TTL: 24 hours (refresh daily)
 * - Update on user login
 * - Fallback to SSO API if cache miss
 */
export interface UserCache {
  _id?: ObjectId;                    // MongoDB document ID
  userId: string;                    // User ID from SSO (unique index)
  email: string;                     // User email
  name?: string;                     // User display name
  role?: string;                     // User role (e.g., "admin", "user")
  
  // SSO session info
  lastLoginAt?: string;              // ISO 8601 timestamp
  
  // Cache metadata
  cachedAt: string;                  // ISO 8601 timestamp when cached
  lastSyncAt: string;                // ISO 8601 timestamp of last SSO sync
  syncCount: number;                 // Number of times synced
}

// ============================================================================
// HELPER TYPES AND UTILITIES
// ============================================================================

/**
 * Omit MongoDB _id for insert operations
 */
export type NewPartner = Omit<Partner, '_id'>;
export type NewEvent = Omit<Event, '_id'>;
export type NewFrame = Omit<Frame, '_id'>;
export type NewSubmission = Omit<Submission, '_id'>;
export type NewUserCache = Omit<UserCache, '_id'>;
export type NewSlideshow = Omit<Slideshow, '_id'>;
export type NewPartnerUserAccess = Omit<PartnerUserAccess, '_id'>;

/**
 * Generate ISO 8601 timestamp with milliseconds in UTC
 * Format: YYYY-MM-DDTHH:MM:SS.sssZ
 */
export function generateTimestamp(): string {
  return new Date().toISOString();
}

/**
 * Generate a simple unique ID (UUID v4 alternative)
 * Uses crypto.randomUUID() if available, falls back to timestamp-based ID
 */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Fallback: timestamp + random string
  return `${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
}
