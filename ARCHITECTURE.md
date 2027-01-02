# Architecture

**Version**: 12.3.44
**Last Updated**: 2026-11-05

This document describes the current production architecture of Camera as implemented in the repository today.

## 1. Operating model

Camera is no longer just a flat event-photo tool. The system now behaves as:

- **Camera Core**
  - partners
  - visual resources with one-way Global → Partner → Event availability and local hide policies
  - reusable guest-experience defaults resolved at read time
  - landing pages
  - galleries / submissions
  - slideshow systems
  - user and access management
- **Apps**
  - Events
  - Privacy erasure: verified SSO cases resolve to exact Camera photo
    references, fence them from active photo surfaces, and scrub source rows to
    minimal tombstones. Provider media and downstream products have separate
    deletion obligations; see `docs/privacy/CAMERA_RECORD_ERASURE.md`.
  - Privacy erasure: verified SSO cases resolve to exact Camera photo
    references, fence them from active photo surfaces, and scrub source rows to
    minimal tombstones. Provider media and downstream products have separate
    deletion obligations; see `docs/privacy/CAMERA_RECORD_ERASURE.md`.

## 2. Top-level layers

```text
Browser / Public Screens
  -> Next.js App Router pages and client components
  -> API routes / the proxy (proxy.ts)
  -> business logic in lib/*
  -> MongoDB Atlas + Vercel Blob (imgbb mirror) + SSO
```

### Browser and page layer

- public capture, share, slideshow, and landing pages
- admin pages under `/admin`
- React client components for camera capture, admin forms, and slideshow playback

Event visibility is managed from the shared event inventory and event workspaces. `EventStatusToggle` sends an authenticated boolean update to `PATCH /api/events/[eventId]`; the API rechecks global-admin or partner-manager access and rejects non-boolean values. The control is a GDS button with open/closed eye icon, accessible action name, and pending/failure behavior. Read-only event contexts keep the status icon. Public inactive-event URL handling remains centralized in the existing event and short-link route rules; changing visibility does not alter photo records.

### API layer

- Next.js route handlers under `app/api/**`
- root proxy in `proxy.ts` (Next 16's name for middleware; it runs on the Node.js runtime, not the edge)
- shared API helpers in `lib/api/*`
- structured error logging in `lib/observability/*` (see §5)

### Domain / business logic

- auth and session management in `lib/auth/*`
- MongoDB access and schema helpers in `lib/db/*`
- visual-asset ownership/visibility in `lib/visual-assets/resolve.ts` and `lib/library/db.ts`; reusable experience templates resolve in `lib/visual-assets/templates.ts` without copying parent config into child records. GUJ, PUJ and EUJ each keep named versions; exactly one journey resolves for an event: event selection, otherwise partner selection, otherwise the required global default. Parent journeys replace rather than overlay one another. Journey content is separated from partner/event presentation settings. The global journey is a generic flow snapshot with translated destination copy and a messages-only frame/message step. Legacy event pages stay live until an editor snapshots them into a named EUJ. Editing an inherited flow forks it into a child-owned version; all owned versions at every level use the same full `CustomPagesManager` editor and the same level-scoped image/frame/logo/text/message libraries. Editing a selected parent version updates only descendants that still inherit it. Event User Journey displays the effective selection and stable capture/short links; the event API resolves the flow served by the capture route and its QR codes. See `docs/GLOBAL_DEFAULT_JOURNEY.md`.
- visual-asset deletion dependency discovery in `lib/library/usages.ts`; delete APIs fail with a structured 409 until the caller resolves partner/event assignments and stored picture-field references, while the authenticated usage endpoint returns scoped, paginated destination links
- slideshow generation in `lib/slideshow/*`
- partner-scoped access helpers in `lib/partners/*`
- analytics in `lib/analytics/*` (pure aggregations, the only database access is `load.ts`, read only)
- anonymous capture Journey vocabulary and aggregation in `lib/journey/*` and `lib/analytics/journey.ts` (daily aggregate counts are retained; raw rows expire after 30 days; Journey has no guest identity)
- participant contact and consent lifecycle in `lib/submissions/guest-contact.ts` and `lib/events/consent-eligibility.ts`; the current cross-product deletion inventory and unresolved provider/backup boundaries are recorded in [docs/privacy/ERASURE_DATA_INVENTORY.md](docs/privacy/ERASURE_DATA_INVENTORY.md)
- outbound call deadlines and outcome logs in `lib/observability/outbound.ts`
- transactional email (templates, per-event sender name) in `lib/email/*`
- event export logic in `lib/events/*`

### External services

- MongoDB Atlas
- Vercel Blob for live/user-facing photos, private Cloudflare R2 for durable photo copies, and ImgBB for backup copies only (`lib/imgbb/upload.ts`, `lib/storage/r2.ts`). Camera's current private R2 photo bucket is not a public CDN; the separate public R2 bucket is for logos.
- Shared Hetzner job API for the optional Camera content precheck; its service-specific key is server-only and it receives normalized pending-photo bytes, never a Blob URL or participant fields
- external SSO service
- Resend (transactional email)
- optional Upstash Redis for shared rate limiting

### Optional photo content precheck

The event's `photoModerationPrecheck.enabled` setting snapshots onto newly captured, consent-eligible photos while photo vetting is enabled. A one-minute scheduled Camera worker reads those private pending photos, normalizes one image at a time, discovers the currently permitted `image_moderation` task and selectable models, and submits `model: "auto"` to the shared job API. Camera stores the job/revision on the same submission and polls the job with a bounded run budget. A result is attached only if consent, contact, vetting state, and the exact source-image revision still match. The signal appears in the existing one-photo Vetting screen. It cannot change `reviewStatus`; a human still approves or rejects.

This precheck is separate from Fanmass's per-photo audience and brand analytics. It sends no name, email, event identifiers, or source URL, and it returns only the service's nine moderation categories plus uncertainty/evidence. Missing credentials, malformed output, service errors, and stale images never count as a clear scan or a publication decision. See [docs/PHOTO_CONTENT_PRECHECK.md](docs/PHOTO_CONTENT_PRECHECK.md) for the complete contract and limitations.

### Visual asset ownership and experience defaults

Frames, logos and images use explicit source ownership and a Global → Partner → Event visibility chain (`lib/visual-assets/`). Source-level `isActive` and `shareToChildren` govern availability; partner/event `visualAssetPolicy` records local hides and forwarding blocks. Existing partner records remain on the legacy catalog path until an administrator opts them into policy version 2, which first records hides for anything the existing partner catalog did not contain. Newly created partners use version 2; new events inherit their partner's policy.

Reusable guest journeys are stored as named versions in `experience_templates`, with a unique `templateId` index. The required global default is stored in `admin_settings`; a partner selects one PUJ or follows GUJ; an event selects one EUJ or follows its partner's current selection. There is no disable option and no field-level overlay. Template creation adds a version; explicit selection APIs set the one default for each level. Runtime resolves exactly one version and applies only journey fields to public event data; event/partner presentation and media stay outside the selected journey. Each level starts with its list of owned journey versions and opens those versions in the same shared page editor; an inherited-flow customization creates a child-owned version before opening that editor. The desktop editor pairs its page controls with a safe live preview that renders the current unsaved page draft through the guest components; camera/upload/session-dependent pages are represented by a non-interactive placeholder. The preview is inert and cannot run guest actions. At narrow widths the editor and preview stack vertically. The shared editor selects visual resources through the current level's inherited library scope and never duplicates library implementations. Existing event capture URLs, short links and QR codes serve the selected/effective journey without changing their addresses. Admin selection metadata is stripped from guest responses. Legacy event pages remain live until an editor snapshots them into an EUJ. Template config does not contain identity, consent receipts, submission records, analytics or photo data. See `docs/GLOBAL_DEFAULT_JOURNEY.md`, `docs/JOURNEY_EDITOR_PREVIEW.md`, and `docs/VISUAL_ASSET_HIERARCHY.md` for contracts, APIs, rollback and release gates.

Issue #753's `scripts/visual-assets-legacy-inventory.ts` reads a single serial MongoDB snapshot using only explicit read-only connection variables. It inventories asset, owner, assignment, picture-field and template references under document/byte bounds; output contains business IDs and address hashes, never raw media URLs or user contact fields. It has no write/apply mode and does not enable inheritance policy. Its contract-equivalence finding is not a rendered event output diff; production inventory, output comparison, backup, and any apply/rollback remain separate gates. See `docs/VISUAL_ASSET_HIERARCHY.md` for the operator command and limitations.

Partner landing-page and slideshow defaults are stored in `partners.contentDefaults` with a revision. Events materialize their own slideshow and landing-page records, preserving tracked event QR links, capture URLs, and public-page identity. Inherited records refresh from the partner revision until an event manager edits or selects an event-level override. `/landing/event/<event Mongo id>` is the stable event landing URL and resolves the event default before its partner default. See `docs/PARTNER_CONTENT_DEFAULTS.md` for API contracts, access control, failure behavior, and operations.

### Picture-backed CTA pages

`components/capture/CTAPage.tsx` composes the screen in an explicit three-row grid: a flexible, aspect-ratio-preserving image area for the artwork, the title and description below it, then a safe-area-padded action row. Both actions have equal width and height; the second button's outline is only a colour treatment. The reserved copy and action rows keep text and controls off the artwork on narrow and wide screens. `FullScreenPage` supplies the fixed, event-coloured viewport for both CTA and Welcome pages.

### Consent recorded across capture SSO

When required acceptance is attached to the post-upload Who-are-you page, ticking it is held in session storage while same-tab SSO runs. On return, `/capture/[eventId]` links the saved submission to the account, appends those exact consent records to that submission, and only then advances the journey. An approved submission whose required acceptance is still pending remains private; its approval email is sent after the consent write makes it visible. This prevents links sent before the SSO return from pointing to a photo that the public share route must hide.

## 3. Route model

### Public routes

- `/` — plain public landing page, no session logic (v2.19.0, PR #98). Never
  redirects or renders auth state; its only job is a CTA to `/admin/login`.
- `/capture/[eventId]` — event capture flow
- `/capture` (no event) — redirects to `/` (`next.config.ts`, not permanent). The legacy event-less capture page was removed in P0-29: it saved photos without an event or consent that the cleanup then erased. `/capture/[eventId]` is the one capture journey.
- `/share/[id]` — public submission share page
- `/slideshow/[slideshowId]` — public slideshow player
- `/slideshow-layout/[layoutId]` — public multi-cell slideshow layout
- `/landing/[slug]` — public landing pages
- `/landing/event/[eventMongoId]` — stable event URL that resolves the event-owned landing-page default or its inherited partner default

The event capture layout resolves the localized `capture.loading` message for the long full-screen loading state before it renders the client flow, using event → partner → global → dictionary wording. The old `Event.loadingText` migrates to this key. `event.loading` remains a separate message for event-flow loading states; the early App Router boundary displays a spinner without a second sentence.

### Admin routes

- `/admin/login` — the single SSO sign-in entry point (client component;
  see §6). Not wrapped by the admin layout's own auth gate.
- `/admin`
- `/admin/partners/**`
- `/admin/events/**`
- `/admin/analytics` (all events), `/admin/vetting` (the photos waiting across events)
- `/admin/frames/**`
- `/admin/logos/**`
- `/admin/slideshows`
- `/admin/landing-pages/**`
- `/admin/submissions`
- `/admin/users`
- `/users/[name]` — a user's history (events, consents, photos, user management), reached from `/admin/users`. It sits outside `/admin` but is admin-only since P0-28: no session goes to `/admin/login`, anyone who is not a global admin with app access gets the 404 page, and it is never indexed.

## 4. Admin information architecture

The admin UI is now structured around:

1. global operational inventory
2. partner workspaces
3. app surfaces

### Global inventory / superadmin surfaces

- dashboard
- users
- global frames
- global logos
- global galleries

### Partner workspace

Partner detail pages are the primary daily operational surface. They expose:

- partner overview
- partner resources
- partner events
- partner gallery context
- partner user assignments

The partner overview loads the 10 most recently created related events for a compact preview and separately counts all events by the partner's stable `partnerId`. **Open Events** navigates to `/admin/events?partnerId=<partnerId>`. The Events inventory applies that value as an exact ID filter, combines it with optional name/search filters, and pages results 50 at a time. Its query still intersects the signed-in user's authorized partner IDs; an unauthorized partner ID produces no event rows or partner-name lookup. Page/search/filter links preserve the partner scope, while each active filter can be removed independently.

### App surfaces

- Events inventory and event instance detail
- Photo vetting across events (`/admin/vetting`) and the analytics of all events (`/admin/analytics`)

### Contextual menus (issue 426)

The global sidebar and partner/event context sidebars share the group order `Overview → Org → Operations → Blocks → Content → Settings` from `ADMIN_NAV_GROUP_ORDER` in `lib/adminNavigation.ts`. Reusable block entries at global, partner, and event scope are ordered by `ADMIN_BLOCK_ITEM_ORDER`; changing that list changes their order at every scope. The main sidebar is assembled from `ADMIN_NAVIGATION`, while contextual menus use shared scoped definitions and only show destinations implemented at that level. The Global Admin Texts editor is not linked because no such page exists. The QR-text editor is embedded in Global Dictionary; `/admin/qr-texts` redirects there for existing links.

Inside an event or partner, the sidebar shows that workspace's grouped menu (`components/admin/AdminChrome.tsx`), with **Back to the main menu** first. The primary area also contains an access-checked relationship shortcut: events link to their partner workspace, and partners link to their events inventory filtered by stable partner ID. Workspace names and shortcut targets come from `GET /api/admin/nav-context`; links are omitted when the signed-in user cannot open the destination. Generated-frame rollout, photo-vetting rollout, welcome-screen backfill, screen-picture backfill, and media-health tools live under global **Settings → Service**. Legacy rollout URLs redirect to their matching Service section.

Partner landing-page defaults and named Global/Partner slideshow templates are implemented. Landing-page templates are inherited and materialized as event-owned pages with event-specific URLs. Slideshow templates are reusable configurations; event identity, slideshow players, photos, QR destinations, and runtime records remain event-owned. An Event-owned slideshow default overrides the selected Partner default, which overrides the selected Global default; only events still inheriting receive parent changes. See [PARTNER_CONTENT_DEFAULTS.md](docs/PARTNER_CONTENT_DEFAULTS.md). **The event gallery has its own page** (`app/admin/events/[id]/gallery/page.tsx`, `lib/gallery/submissions.ts`, and `components/admin/EventGallery.tsx`; camera#488): the overview only counts the photos and links to it. **The event's frame on a gallery photo** (camera#488): `lib/gallery/frame.ts` picks the frames the event offers (its own complete frames, else the generated frame's images, as for guests) and `composeUploadWithFrame` (`lib/photo-vetting/compose.ts`) crops the photo to the frame's shape and lays the frame over it; used when an editor uploads with the option (`POST /api/admin/events/<id>/gallery-upload`, field `withFrame`) and for selected photos (`POST /api/admin/events/<id>/gallery-frame`, at most 25, only photos uploaded in the gallery without a frame; the plain upload is kept as `originalImageUrl`, `metadata.galleryFrame` marks it). Selecting several photos (Shift+click range, a dragged box, Select mode, Ctrl+A, Esc) is `lib/gallery/selection.ts`; the research is `docs/_research/GALLERY_MULTISELECT_RESEARCH.md`. The global Settings group keeps Experience defaults, Service, and Users; Activity log is under Overview, Frame Slots and the Dictionary are under Blocks.
### Cross-cutting admin preferences

Admin preferences that belong to no partner, event or app are single global documents in the `admin_settings` collection, one per `settingId`
(`dictionary`, `email-legal`, `defaults-rollout`, `journey-recording`, `messmass-counters`, and others), read and written by their own
Settings page and route under `app/admin/settings` and `app/api/admin/settings`. They are global, not per admin user: one admin's change
affects every admin and, for the defaults, every event that follows them. (The first such page, "Vetting card display" at
`/admin/settings/card-display`, configured the try-on moderation card; it was removed with the try-on integration, issue 557. Its
`card-display` document is still in the collection, unread.)

### Try-on is not part of the camera app (issue 557, owner answer 294)

The try-on integration has been removed from the app, except the guest path that the last phase (R3, PR 576, held until after the match of 2026-10-16) deletes: the garment selector on the capture page, the try-on fields of `POST /api/submissions`, `GET /api/tryon/suits`, the rest of `lib/tryon` that those import, and the `Event.tryOn` / `Submission.tryOnRequest` types. No event enables try-on, so none of that is reachable. There are no try-on admin pages, no internal routes and no worker callback target. The separate try-on repository and service are untouched and have nothing to call. The old code is at the git tag `tryon-integration-final`; `docs/TRYON_REMOVED.md` says what existed, what it left in the database (nothing was deleted: stored `tryon_result` submissions and the try-on collections stay, unreferenced) and what a rebuild as an add-on needs (section 7: a way to attach a derived picture to a submission, a moderation hook, a share and download choice). **Public visibility is one rule** (`lib/submissions/visibility.ts`): a photo is public only if `submissionKind` is missing or `original` and it is not pending or rejected, so a stored `tryon_result` is never shown on any surface. Shared helpers that lived in the old module moved: `lib/media/image-buffer.ts`, `lib/admin/active-events.ts`, `lib/events/stats.ts`.

## 5. Authorization architecture

Camera uses two layers of authorization.

### Layer A: SSO app access

Source: session cookie hydrated from the SSO callback.

- `session.appRole`
- `session.appAccess`

Purpose:

- determine whether the identity can use Camera at all
- determine whether the identity is a global app admin

### Layer B: partner-scoped app access

Source: `partner_user_access` in Camera MongoDB.

Fields:

- `partnerId`
- `userId` or `userEmail`
- `appKey`: `events`
- `role`: `viewer`, `manager`, `admin`
- `isActive`

Purpose:

- determine which partner workspaces a non-global-admin may access
- determine which app surfaces are visible and writable

### Current enforcement model

- the proxy (`proxy.ts`) gates `/admin` on session presence/expiry
  only — it deliberately does **not** check `appAccess` there. The `v:2`
  session-pointer cookie caches `appAccess` at login time and never
  refreshes for the life of a 30-day session; gating on that cached value in
  the proxy caused a real infinite-reload bug when it went stale relative to
  the live database value (v2.19.0, PR #101). `appAccess` denial is enforced
  once, by the layout below, from a live read.
- admin layout (`app/admin/layout.tsx`) resolves global admin vs
  partner-scoped access from a live `getSession()`/`getAdminNavigationAccess()`
  read, and is the sole place that redirects on `appAccess === false`
- global admins retain bypass
- global inventory pages remain global-admin-only
- partner/app pages enforce partner-scoped access where implemented
- all API routes use withErrorHandler to catch uncaught exceptions and return typed 4xx/5xx responses

Reference:
- [docs/AUTHORIZATION.md](docs/AUTHORIZATION.md)

### Observability

- `lib/observability/logger.ts` emits single-line JSON records
  (`level`/`event`/`message`/`digest`/`stack`/`context`) to stdout/stderr —
  ingestible and alertable by Vercel or any log drain, with no external SDK.
- `withErrorHandler`, `safeAsync`, and `dbOperation` report through it
  (`api.error`, `db.operation_failed`, …) instead of ad-hoc `console.error`.
- The global client error boundary (`app/error.tsx`) beacons crashes to
  `POST /api/observability/client-error`, which re-emits them as server-side
  records keyed by the digest the user sees — so client/RSC render crashes reach
  the same alertable stream. This is the durable follow-up to the v2.14.0
  digest-4053814135 incident, which was invisible until logs were tailed by hand.
- The giant-screen player beacons what it does (slides shown, playlist calls, preloads, the refill lock, a heartbeat, stalls) to
  `POST /api/observability/slideshow-diagnostic`, which only logs `camera.slideshow_diagnostic` (camera#476; `RUNBOOK.md`,
  "Slideshow diagnostics"), like the capture diagnostics (`/api/observability/capture-diagnostic`).

## 6. Middleware and routing behavior

Root proxy in [proxy.ts](proxy.ts) (Next 16 renamed middleware to proxy and runs it on the Node.js runtime) does three important jobs:

1. gate `/admin` by session presence/expiry (not `appAccess` — see §5); explicitly
   passes `/admin/login` through unchecked, since it's the redirect target and
   does its own session check
2. rescue OAuth callback parameters returned to the wrong path
3. resolve GO short links on `GO_SHORT_HOSTNAMES` to `/api/go-short/[slug]` capture redirects

`/admin/login` (`app/admin/login/page.tsx`) is a client component, not a
Server Component `redirect()`. A Server Component `redirect()` called after
an `await` (e.g. a session read) can only be delivered as an RSC "soft
redirect" digest rather than a real HTTP 3xx; when that digest's target
itself redirects cross-origin (to SSO), the client router doesn't reliably
follow the hop. `/admin/login` instead decides via `fetch('/api/auth/session')`
and navigates with `window.location.replace()` — a genuine top-level
navigation — matching messmass's equivalent page (v2.19.0, PR #100).

`app/admin/layout.tsx` wraps every route under `app/admin/`, `/admin/login`
included — Next.js has no way to exclude one child route from an ancestor
layout. The layout skips its own auth check when the proxy-injected
`x-camera-pathname` request header (set by `proxy.ts`'s `passThroughWithPathname`)
is `/admin/login`, since that page already does its own session check and
doesn't want the authenticated `AdminShell` chrome (v2.19.0, PR #99).

## 7. Data architecture

### Event analytics and Journey recording

Event Analytics reads submission, review, consent, registration, screen and tracked-link records through `lib/analytics/load.ts`; `lib/analytics/report.ts` computes photo, vetting and photo-based user measures, and `lib/analytics/export.ts` exports the same report. The event-only Journey tab reads the allow-listed events in `lib/journey/events.ts`: visits, reached steps and transitions, upload outcomes/duration bands, bounded SSO callback outcomes, CTA actions/return signals, consent interactions and share actions. Daily rollups in `journey_daily` retain event counts plus completed-journey duration sums/sample counts; raw rows in `journey_events` have a 30-day TTL. The browser keeps only an event-scoped start timestamp in session storage to measure across an SSO reload. Journey rows do not include a person ID, IP address, retained user agent, name, e-mail, photo or URL. Tracked-link slugs are separately allow-listed and stored on attributed submissions. Global admin all-event repeat cohorts are computed in memory and returned only as aggregates. The Messmass sender uses additive `camera_` totals for the new measures and remains off by default. The admin switch can stop Journey collection. See [docs/ANALYTICS_DATA_DICTIONARY.md](docs/ANALYTICS_DATA_DICTIONARY.md) for each metric's source, denominator, limitation and retention.

Analytics duration maxima use a bounded-memory scan instead of a variadic argument spread, so large histories do not fail at the JavaScript argument-count limit. The page still reads narrow projected photo facts without a row cap and retains them in memory for exact cross-photo aggregation.

Admin interface language preferences are stored in `admin_user_preferences`, keyed by the SSO subject and containing only `uiLanguage` plus timestamps. `lib/i18n/server-language.ts` loads the preference only for a signed-in, authorized admin and resolves the locale before the root document renders. The authenticated `/api/account/preferences` endpoint can read or update only the current user's locale. The admin header provides immediate-save access to this preference across admin routes; Account settings also provides the full form. This preference does not alter partner/event guest language configuration. See `docs/ADMIN_ACCOUNT_SETTINGS.md` and `docs/UI_LANGUAGE.md`.

The system uses mixed identifier semantics by design.

### Mongo `_id`

Used for:

- admin page URLs
- many CRUD route parameters
- direct document lookup

Examples:

- `/admin/events/[id]`
- `/admin/partners/[id]`
- `/share/[id]`

### UUID-style business identifiers

Used for:

- event-level matching in submissions and slideshows
- public slideshow and layout URLs
- partner external identity
- frame and logo identifiers

Examples:

- `event.eventId`
- `slideshows.slideshowId`
- `slideshow_layouts.layoutId`
- `partner.partnerId`
- `frame.frameId`

This is intentional. Do not collapse it into a single rule. See [docs/MONGODB_CONVENTIONS.md](docs/MONGODB_CONVENTIONS.md).

## 8. Main collections

Core collections:

- `organizations`
- `partners`
- `events`
- `events_deleted`, `partners_deleted` (deleted ones, whole, with an `archive` block: when, who by id, restored when; `lib/db/archive.ts`. The live collections hold no "deleted" flag, so no reader has to filter. Nothing empties them)
- `frames`
- `logos`
- `images` (the Images library: pictures the picture fields choose; docs/LIBRARIES.md)
- `submissions`
- `slideshows`
- `slideshow_layouts`
- `short_links` (tracked short links, one per placement of an event; docs/SHORT_LINKS.md)
- `short_link_hits` (their visit counts, one row per link, UTC day and kind of phone)
- `email_registrations` (who registered at an event: one row for each event and e-mail address, with whether the welcome e-mail went; docs/EMAIL_TEMPLATES.md)
- `landing_pages`
- `landing_page_css_presets`
- `partner_user_access`
- `users_cache`
- `admin_user_preferences` (per-SSO-subject admin interface locale; no profile fields)
- `web_sessions`
- `admin_settings`

Schema definitions live in [lib/db/schemas.ts](lib/db/schemas.ts). The collections of the removed try-on integration (`leather_suits`, `tryon_jobs`, `tryon_setups`, `camera_setup_preferences`, `tryon_moderation_events`, `tryon_worker_heartbeats`) are not core collections any more: their data is kept and unread (see the try-on section above).

**Libraries.** `frames` and `logos` form three levels, Global -> Partner -> Event, one way only (camera#361): an item is global unless it carries `scope`
`partner` or `event`; a partner's library is `Partner.library` plus its own uploads; an event takes items from its partner's library or uploads its own
(`Event.frames[]`, `Event.logos[]`). See [docs/LIBRARIES.md](docs/LIBRARIES.md); the code is in `lib/library/`. `images` has the same three levels but is
not assigned to an event: a picture field keeps the plain address of one picture, chosen with the picture picker (`components/admin/library/ImagePicker.tsx`).

**Settings and levels added in October 2026** (the model is in [docs/BUILDING_BRICKS.md](docs/BUILDING_BRICKS.md)): `admin_settings` also holds `dictionary` (the global wordings, [docs/TEXT_LEVELS.md](docs/TEXT_LEVELS.md))
and `email-legal` (the general legal part of the e-mails); `Partner.texts`, `Partner.pictures`, `Partner.uiLanguage`, `Partner.emailLegal`; `Event.texts`, `Event.uiLanguage` (an event that
sets none follows its partner), `activity_log` and `activity_exports` (the activity log and its weekly CSV, `lib/activity/*`, RUNBOOK), `Event.emailLegal`, `Event.frameSelection`, `Event.frameSelectionTiles` (event-level frame/layout tile image or colour), `Event.acceptanceOnWhoAreYou` (the consent page as one checkbox on the Who-are-you page, `lib/events/acceptance.ts`, docs/JOURNEY_DEFAULT_PAGES.md), `Event.welcomeScreen`, `Event.welcomeScreenComposition` (the frame/message variant used in the welcome screen image, `lib/screen/welcome-screen-store.ts`), `Event.slotSnapshots` (the last-known-good copy of the slots an event uses),
`Event.frameDesign` (the optional generated frame: snapshot, messages, `messageFrames`, `darkArea`, one image per message and design) and `Event.generatedFrameEnabled` (only an explicit event-level Generate default frame action sets this true; absent/false means no generated frame is served or applied).

## 9. Submission pipeline

Primary path:

1. capture page collects image and optional onboarding data
2. the guest adjusts the crop; pressing Continue composites the selected frame and calls `POST /api/submissions`
   The server reads the event first (`lib/submissions/event-context.ts`): an unknown event is refused (404), a switched-off event takes no new photo (409), and the event and partner names stored with the photo come from it, never from the page
3. the established `lib/imgbb/upload.ts` pipeline stores the raster (Blob primary, imgbb best-effort mirror)
4. the server inserts the Mongo submission document; an unauthenticated capture is marked `userName: 'NO USER'` and `metadata.identityStatus: 'NO USER'`
5. only after the submission response succeeds does the guest journey continue to its next configured page; same-tab SSO carries the stable page ID, phase, and exact submission ID with the return target, resolves the page in the current order, links the record to the account, appends any login-page consent remembered before the redirect, and reloads its saved image through the owner-checked submission API before the flow can reach Preview
6. share, gallery, and slideshow flows consume that record

The capture page does not wait for temporary draft storage before the submission upload. Upload progress and failure belong to the established submission request; a failed request leaves the confirmed photo available for retry. Consent and identity pages configured after capture run only after that submission has been stored. If SSO is completed later in the same tab, the return includes the stable ID of the page where sign-in began, its phase, and the saved submission ID. The page ID is resolved against the current ordered journey; remembered login-page consent is appended to that submission before navigation continues, then the owner-checked restore endpoint reloads the stored preview image so the flow continues without re-uploading the photo or losing the Preview image.

Important implementation note:

- the persisted submission shape is leaner and more compatibility-driven than the broad TypeScript interfaces suggest
- consumers still rely on fields like `imageUrl`, `eventId`, `eventIds`, and metadata dimensions

Step 6 of the pipeline is also where the e-mails start: a saved photo may send "arrived" (`lib/email/triggers.ts`, after the answer is sent, once for each photo) and, when it is approved (at once without vetting, by a moderator with it), "approved" with the links;
a declined photo sends "declined" (section 16).

## 10. Slideshow architecture

Public slideshow behavior is driven by:

- `lib/slideshow/playlist.ts`
- `app/api/slideshows/[slideshowId]/playlist/route.ts`
- `components/slideshow/SlideshowPlayerCore.tsx`
- `lib/slideshow/queue.ts` (the queue rules of the player, pure and unit-tested)
- `lib/slideshow/resilience.ts` (deadlines for requests, retry backoff) and `lib/slideshow/preload.ts` (the picture preloader: deadline, at most 3 loads at a time, a late picture is kept, failures remembered for 2 minutes, prune); every wait of the player is bounded and the refill lock is always released (camera#476, S3). The preload is the request the screen uses (no `crossOrigin`, low priority in the background, the first 3 slides decoded ahead; S4a). The show starts on the first 2 slides and the screen design's picture; the rest of the first answer joins the queue as it loads (S5). The screen recovers from a stall by itself: next slide, then a capped reload (`lib/slideshow/watchdog.ts`), and keeps the display awake (S8). It reloads itself every 3 hours and when an admin asks (`lib/slideshow/reload.ts`, `POST /api/slideshows/<id>/reload`, `reloadRequestedAt` carried as `reloadToken` in the playlist answer; S8b). The screen is sent a screen-sized WebP of each photo, made once when the photo becomes public (`lib/submissions/screen-picture.ts`, `Submission.screenImageUrl`; S7). An optional crossfade (two picture layers, per-slideshow switch `crossfade`, off by default; S4b)
- `lib/slideshow/diagnostics.ts`, `components/slideshow/useSlideshowDiagnostics.ts`, `SlideshowDebugPanel.tsx`, `app/api/observability/slideshow-diagnostic/route.ts` (what the screen reports about itself: slides shown, playlist calls, preloads, the refill lock, heartbeat, stalls; logged only, `?debug=1` panel), `lib/slideshow/server-timing.ts` (`Server-Timing` of the playlist call)

Screen-design visual layers are independently optional: `overlayVisible`, `qr.visible`, and each text's `visible` flag are persisted with the slideshow design. Missing flags keep legacy layers visible; false hides only that layer and retains its configuration. `resolveScreenDesign` omits hidden QR SVGs, the live player and the generated Welcome-screen renderer apply the same visibility rule, and a missing or unavailable overlay no longer suppresses the QR/text layers. See [docs/SCREEN_DESIGN.md](docs/SCREEN_DESIGN.md).

Key properties:

- fairness via `playCount`
- aspect-aware single or mosaic slides
- queue-based browser playback: a refill sends `exclude` (the submission ids already queued) and appends only slides the queue does not hold, so the fixed-order screen never shows one photo for `bufferSize + 1` slides (camera#476); when the server has nothing new the loop continues from the seed (every slide received, in order). The player writes its queue in one place (`commitQueue`), the ref is the truth and the state only draws it
- composite layouts through `slideshow_layouts`
- the playlist call is lean (camera#476, S6): the pool query projects only what a slide needs before it sorts, and the inactive-accounts list is cached for a minute per instance (`lib/cache/ttl-once.ts`, `lib/db/sso.ts`)
- the research and the fix plan for the freeze: `docs/_research/SLIDESHOW_FREEZE_RESEARCH.md` (steps S1 to S8; S2 is this queue fix)

Reference:
- [docs/SLIDESHOW_LOGIC.md](docs/SLIDESHOW_LOGIC.md)

## 11. API surface summary

Major API groups:

- auth: `/api/auth/**`
- partners: `/api/partners/**`
- events: `/api/events/**`
- frames: `/api/frames/**` (the global library)
- emails: `/api/admin/emails/legal` (general legal part), `/api/admin/emails/preview` (the editor's preview), `/api/admin/emails/test` (a test e-mail to the editor), `/api/admin/events/[id]/emails` (an event's five e-mails), `/api/events/[eventId]/register` (welcome), `/api/partners/[partnerId]/email-legal`, `/api/events/[eventId]/email-legal`
- frame selection: `/api/admin/events/[id]/frame-selection`, `/api/admin/events/[id]/frame-design` (messages, their designs, the dark area)
- texts: `/api/admin/dictionary`, `/api/partners/[partnerId]/texts`, `/api/events/[eventId]/texts`
- libraries: `/api/partners/[partnerId]/library/**` and `/api/events/[eventId]/library/**` (docs/LIBRARIES.md)
- images: `/api/images/**` (the global Images library)
- logos: `/api/logos/**`
- submissions: `/api/submissions/**`
- slideshows: `/api/slideshows/**`
- slideshow layouts: `/api/slideshow-layouts/**`
- landing pages: `/api/landing-pages/**`
- admin users/submissions utilities: `/api/admin/**`
- event data exports: `/api/admin/events/[id]/export/emails` and `/api/admin/events/[id]/export/images` (manager-gated; CSV + ZIP, shared logic in `lib/events/event-export.ts`)
- go-short redirects: `/api/go-short/**`
- internal service-to-service: `/api/internal/messmass/**` (messmass provisions organisations/partners/events; messmass is master), `/api/internal/savetheworld/**` (savetheworld provisions partners/events, reads the pledge wall, bulk-publishes an event's selfies; `x-savetheworld-secret`), `/api/internal/email/send` (shared cross-app email via Resend; accepts the messmass or fanmass caller secret). Fanmass image discovery is a read-only Atlas database boundary, not a Camera HTTP API: Fanmass reads eligible Camera source records and writes only its own pipeline database. See [docs/MESSMASS_FANMASS_INTEGRATION.md](docs/MESSMASS_FANMASS_INTEGRATION.md).

The exact route list should be taken from `app/api/**/route.ts`, not from memory.

### Server/Client component boundary (RSC)

Pages are Server Components by default. A Server Component must not pass a component
*function* as a prop to a client component (e.g. `component={Link}` on a Mantine/GDS
`Button`/`Card`) — React Server Components cannot serialize a function across the
server→client boundary and the render throws "Functions cannot be passed directly to
Client Components" in production. In Server Components, use `component="a"` (a string) for
links, or render `<Link><Button/></Link>`. `component={Link}` is valid only inside
`'use client'` files. This class of crash surfaces as the global error boundary
(`app/error.tsx`) with a digest; read the real cause from Vercel runtime logs.

## 12. Deployment and operations

Expected environment shape:

- Next.js app deployed on Vercel (project `narimato/04_camera`, domains `camera.messmass.com`, `go.messmass.com`)
- MongoDB Atlas for persistence
- Vercel Blob for live/user-facing raster images, private R2 for durable photo copies, and ImgBB for backup copies only; public image responses must not point to ImgBB.
- SSO host reachable over HTTPS
- optional Upstash Redis for shared rate limits

Every push to `main` auto-deploys to production via the Vercel Git integration; the
deploy is not gated on GitHub Actions CI, so run `npm run release:check` before pushing.
Deploy/verify steps: [RUNBOOK.md](RUNBOOK.md).

**Branching model:** single long-lived branch `main` (production), plus short-lived
per-task branches (`feature/*`, `fix/*`, `chore/*`, `dependabot/*`, …) merged in via
PR and deleted; no `dev`/`preview` branch exists. Full policy in
[docs/BRANCHING.md](docs/BRANCHING.md).

Useful commands:

```bash
npm run type-check
npm run db:verify-uri
npm run db:ensure-indexes
npm run env:verify
```

## 13. Guided tour system

A from-scratch spotlight/backdrop product tour (no vendored GDS or third-party equivalent exists — see `docs/GDS_CAMERA_ADOPTION.md` "Approved exceptions"), shared by the admin panel and the public capture flow via one engine.

- `lib/tour/useTourController.ts` — step-sequencing hook: `start`/`next`/`back`/`skip`, registers with the root `OverlayManagerProvider` (`components/gds/CameraGdsProvider.tsx`) as a `popover` overlay so it coordinates with confirm dialogs/toasts instead of running an independent stack.
- `components/tour/TourOverlay.tsx` — presentational renderer: measures the target via `getBoundingClientRect()`, spotlights it with a `box-shadow` cutout, positions a `role="dialog"` tooltip. Polls briefly (up to ~3s) for a target that hasn't mounted yet before concluding it genuinely won't appear and auto-skipping the step — needed because some targets (e.g. the capture flow's shutter button) only exist once an async operation (camera stream) resolves; without the poll, a step whose target briefly doesn't exist yet would silently skip instead of waiting for it.
- `components/tour/TourReplayButton.tsx` — clears the tour's `localStorage` key and restarts it.
- `lib/tour/storage.ts` — `camera-tour:<tourId>` keys, plain `localStorage`, mirrors `components/landing/LandingPageCookieConsent.tsx`'s existing pattern (no new state framework).
- `lib/tour/config/adminTourSteps.tsx`, `lib/tour/config/captureTourSteps.tsx` — per-surface step lists.

**Targeting convention**: add `data-tour-id="<surface>-<element>"` to any element a tour should spotlight. `components/admin/SemanticNavLink.tsx` takes an optional `tourId` prop for this; elsewhere it's a plain attribute on the target (Mantine/GDS components generally forward unknown props to their root DOM node). Reuse an existing `aria-label` selector instead of adding a redundant `data-tour-id` where one already uniquely identifies the target (e.g. `[aria-label="Capture photo"]` on the camera shutter).

**Admin** (`admin:v1`) mounts once in `components/admin/AdminChrome.tsx`, auto-starting on first visit, filtered by the same `navigationAccess` the layout already computes (a partner-only admin sees a shorter tour than a global admin). **Capture** (`capture:select-frame:v1` / `capture:photo:v1` / `capture:preview:v1`) is three phase-scoped mini-tours rather than one linear tour in `app/capture/[eventId]/page.tsx`, because the underlying DOM is conditionally mounted per flow `step` — there's no single moment all targets coexist. Each mini-tour auto-starts when its phase becomes active and self-skips steps whose target will never exist for the current event (e.g. the frame-picker step for a single-frame event, which auto-selects and skips straight past `select-frame`).

## 14. Levels: slots, texts and the legal part

Everything an event shows is one of five bricks (Words, Picture, Look, Link, Switch) chosen **at the place of use**, with the default coming from above (docs/BUILDING_BRICKS.md). One rule for
every level (global, partner, event): **an event follows its partner and the partner follows the global level each time it is read; nothing is copied down; what a level sets is its own and is
never overridden by a later change above.** For text levels, a missing key inherits while an explicit empty string hides that text. Implemented for the logo slots (`lib/slots/*`), the text levels (`lib/i18n/overrides.ts`: the code dictionary, the Dictionary, a partner's Texts, an
event's Texts), the partner's default pictures (`lib/events/partner-pictures.ts`), the partner's default language (`eventLanguage`) and the legal part of the e-mails (`lib/email/legal*.ts`).

The long capture loading label is `capture.loading` at the same text levels. The legacy `Event.loadingText` is surfaced as the event's own wording until Event → Texts is saved, then removed. `event.loading` remains independently editable for event-flow loading states. The route-level loading boundary stays text-free because it runs before an event's language is known.

## 15. Frames, layouts and messages at an event

([docs/FRAME_LAYOUT_SELECTION_PLAN.md](docs/FRAME_LAYOUT_SELECTION_PLAN.md), [docs/FRAME_MESSAGE_SELECTION_CONSISTENCY.md](docs/FRAME_MESSAGE_SELECTION_CONSISTENCY.md), [docs/DEFAULT_FRAME_PLAN.md](docs/DEFAULT_FRAME_PLAN.md), [docs/LIBRARIES.md](docs/LIBRARIES.md).)

- **Layouts** are the designs of the event: library frames with a message area (text-free, carrying messages), an optional generated layout (logo, teams, bar, message from the messmass snapshot; available only after explicit event opt-in) and
  complete frames the event uploads. `Event.frameDesign.messageFrames[message]` is one frame id or a list: a message can be written on several designs; `lib/frame/variants.ts` draws one
  image for each message and design (at most 40, reused by key). `Event.frameSelection` says how users get the layout and the message, each `editor`, `random` or `user`
  (`lib/frame/selection*.ts`, panel on the event's Frames page, `GET`/`PUT /api/admin/events/<id>/frame-selection`).
- **Frame upload contract:** Global, Partner and Event frame names are chooser labels, not text composited onto a picture. Only an Event upload accepts `frameMessageMode` (`none`, `existing`, or `new`) and `frameMessage` on `POST /api/events/<id>/library/upload`; the route validates against that event's current message list and limits, assigns the uploaded frame, and, when requested, stores/links the event-owned wording via `Event.frameDesign.messages` and `messageFrames`. New message areas default to lower-center. Existing message-to-frame choices are preserved. Generated-frame output remains off until the manager explicitly generates it; if already on, the route redraws the variants. The upload response reports `messageSetup` (`ready`, `needs-generation`, `generation-failed`, `link-failed`) so the admin can recover without duplicating the media upload. Frame image/name edits are owner-scoped and preserve frame IDs and assignments.
- The **Frame and message selection** page is a built-in row anywhere in the event's ordered Pages journey (`default-frame-message-selection` in `Event.defaultPageOrders`), immediately before Take Photo by default. Every page row, including the selector, defaults, and Take Photo, can be reordered. TOVÁBB confirms the reframe and uploads immediately. Before Take Photo, the choice applies to the photo about to be taken; anywhere after Take Photo it is asked between the camera and the upload and applies to the photo just taken (2027-01-01; before, it chose for the next photo). Same-tab SSO reloads and ordinary page reloads preserve only the event-scoped layout/message identifiers in `sessionStorage` for up to 30 minutes; choices are checked against current event options before restoring, and are cleared on restart or when a new photo begins. The guest API returns the same ordered page. It shows both enabled sections together, omits a section with no choice, and skips itself when neither section has a choice. When messages are the only shown selector, its page title is the message prompt and it does not mention hidden frame choices. When guests choose a layout, message choices are limited to messages carried by that layout. The Pages option to show messages only lists every available message and uses one of the layouts carrying the chosen message; hidden layouts are randomised when there is more than one and fixed when there is only one. The guest event API passes `Event.frameSelection` into `captureFrameOf`; layout tiles use the event image library or a colour (`Event.frameSelectionTiles`), and show the layout name when no square tile image is set. The Take Photo page has no design/message change controls.
- The global reusable journey can set the built-in selector to `messages-only`; it hides frame-choice UI while retaining the guest's message choice. See [docs/GLOBAL_DEFAULT_JOURNEY.md](docs/GLOBAL_DEFAULT_JOURNEY.md) for sanitization, translated fallback copy, hierarchy behavior and the required post-deploy admin activation.
- Guest reframe permissions (`allowZoomOut`, `allowZoomIn`, `allowPan`) live in the event's Take Photo `CustomPage.config` and are enforced by `ReframeStep`. Each defaults to enabled when missing. Zooming out changes the crop to show more of the original selfie within the frame.
- **Frame slots** (issue 502, [docs/FRAME_SLOTS_PLAN.md](docs/FRAME_SLOTS_PLAN.md)): the generated layout can be composed from up to twelve optional slots, six text and six picture, at the six positions (top and
  bottom, left, centre and right). `Event.frameDesign.slots` (`lib/frame/slots.ts`: the model, `DEFAULT_SLOTS`, the defensive `parseSlots`, `resolveSlotPictures`) says what each shows; an event without
  `slots` is drawn by the old generated layout, untouched. `lib/frame/slot-layout.ts` is the geometry and the text fitting (pure; the default slots give the same numbers as `layoutFrame`, tested), `renderSlotFrame` in
  `lib/frame/render.ts` draws (the default slots are pixel-identical to the generated frame, tested with the real canvas), `lib/frame/variants.ts` uses it for a message that chose no library frame (precedence: a library frame the
  message chose, the older base picture, slots, the generated layout), the key of an image holds the slots only when the event has them. A picture slot can hold up to six pictures and say which message uses which
  (blue and pink strips). `PUT /api/admin/events/<id>/frame-slots` saves (slots equal to the default are stored as none) and draws the images, `POST .../frame-slots/preview` draws the draft as a picture with the notes
  (a text that is cut, slots that overlap); the editor is `components/admin/FrameSlotsEditor.tsx` (generic, wired by an adapter), on the event's Frames page as `FrameSlotsPanel`. The Global and Partner defaults are also managed from the collapsed **Advanced generated-frame layout** section of their Frames pages. Separate Frame Slots page routes redirect to that section; the underlying slot API and data stay supported.
  **Defaults** (segment 5, owner answer 220; the brick rule "own, else the partner's, else the general default, else built-in", no copy): `Partner.defaultFrameSlots` and the setting `frame-slots-default` (`lib/frame/slots-inherit.ts`); `generateFrameVariants` draws an event with no slots of its own with what it follows, and never stores that on the event; the key of an image holds the slots, so a changed default redraws only what changed. `GET`/`PUT`/`POST /api/partners/<id>/frame-slots` and `/api/admin/frame-slots` (global admins) read, save, preview and redraw one follower at a time (`lib/frame/default-slots.ts`). Slots an event saves that equal what it follows are stored as none.
- **Broken pictures** (owner rule 2026-10-09, CLAUDE.md section 9): `lib/media/broken.ts` asks a picture's own host (`checkPicture`), records `Submission.mediaHealth`, and the one visibility rule
  (`lib/submissions/visibility.ts`), the playlist and the gallery filter leave a broken photo out. The screens report a picture that failed (`POST /api/media/broken`, public, rate limited, the server
  checks for itself); the admin checks them all (`GET`/`POST /api/admin/media-health`, card on the Slideshows page, `scripts/scan-broken-pictures.ts`).
  **The other pictures** (issue 514): `lib/media/pictures.ts` + collection `picture_health` (one row per address: `broken`, `reason`, `checkedAt`, `where`; index on `broken`). `collectPictureAddresses` walks events, partners, logos, library images, frames, landing pages and slideshows
  for picture fields on our image hosts; `scanPictures` checks the ones not checked in 6 days in bounded batches (an unclear answer records the try, so the loop ends); `brokenAddresses` (cached a minute) feeds `withoutBroken`/`pictureOrNull`, used by the guest event API
  (`audience=guest`, also drops a frame whose picture is gone), `loadEventTheme` (logo and e-mail footer: guest pages, e-mails, share page) and the slideshow playlist (a gone overlay plays the stage plain). The same admin card checks them (`POST /api/admin/media-health {kind:'items'}`) and
  lists the gone ones with where they are used; the daily cron `GET /api/internal/pictures-scan` (05:30 UTC, `CRON_SECRET`) checks photos and these pictures until its 40 seconds are used.
- **Older pictures move to our own store (2027-01-01):** `lib/storage/serving-move.ts`, cron `GET /api/internal/serving-move` every 5 minutes. Photos, frames, landing page QR codes and slideshow backgrounds whose served address is still on ImgBB are copied to Blob, read back, and only then get the new address. Nothing is deleted; the old address stays recorded.
- **Image copies** (issue 509, `docs/STORAGE_ARCHITECTURE.md` "Built"): `Submission.imageCopies: ImageCopy[]` (`lib/db/schemas.ts`), at most one entry per `role` (`original`, `unframed`, `composed`) and `store` (`blob`, `r2`, `imgbb`): `{ role, store, state: 'verified'|'unverified'|'failed'|'deleted', url, objectKey?, bytes, verifiedAt, recordedAt, deletedAt?, deleteUrl?, externalId?, error? }`; `verified` only after a ranged read of `url` returned `bytes`. Full-frame originals can have private R2 and ImgBB backup copies; approval retains the Blob crop and may record its ImgBB backup. `recordApprovalCopies` runs after the approval via `runAfterResponse` and does not block the user decision. **ImgBB backup URLs are not browser image sources:** the Content Security Policy does not permit ImgBB image requests, guest theme/logo resolution rejects ImgBB addresses, and Fanmass photo cards/review return only first-party Vercel Blob URLs with an unavailable state when no such source remains. `uploadImageTracked` exposes `mirrorSettled` so a late backup is recorded with its actual address. `lib/submissions/delete-files.ts` deletes all recorded copies when the photo itself is deleted. The current private R2 photo copies are not a public CDN; moving long-term user-facing photos to a public R2 CDN and migrating legacy ImgBB-only assets remain separate work.
- **Image safety card** (issue 509 step 2, `docs/STORAGE_ARCHITECTURE.md` "Built"): `lib/storage/image-safety.ts` classifies framed and unframed copies, reports gaps, and offers bounded, repeatable copy repair behind `GET`/`POST /api/admin/image-safety` (global admins; explicit `confirm: true`, a kind and cursor). It can copy ImgBB-only images into Blob, Blob-only framed images to ImgBB, Blob-only approved crops to ImgBB, and restore ImgBB-only approved crops into Blob. Every new copy is read back and recorded. It never deletes an image; explicit consent erasure or photo deletion removes all recorded copies. The card is `components/admin/ImageSafetyCard.tsx` on the Slideshows page. A stored try-on result is never counted or copied.
- **The journey editor's order** (issue 535): the up and down buttons work on every page row, own and default. `moveTarget`/`moveJourneyRow`/`renumberJourney` (`lib/events/journey.ts`) number all page rows together; the places of default pages are `Event.defaultPageOrders` (PATCH `/api/events/<id>`, validated by `sanitizeDefaultPageOrders`), applied by `withDefaultJourneyPages` for the user and for the editor's journey (`journeyContext.defaultOrders`). A default page cannot cross the take-photo page, unless the event has a Submit page (below).
- **Take photo + Submit** (issue 535 step 2): `pageType: 'submit'` is a marker page after the take-photo page; `lib/capture/split-pages.ts` separates onboarding, post-upload pages before the "photo sent" screen (without a marker: up to the last page that asks for contact or consent), and the last pages after it. TOVÁBB saves through the established submission pipeline before any post-upload page, whether or not an explicit Submit marker exists. An unauthenticated record is labeled `NO USER`; a later SSO login links the saved record to the account. Social login uses the same-tab SSO redirect and resumes from the session-storage submission reference without uploading the photo again. The browser's Back goes one place back inside the journey and keeps photo, name and consent (`lib/capture/journey-back.ts`). See docs/JOURNEY_DEFAULT_PAGES.md.
- **Vetting and image analysis have one source of truth:** `components/admin/PhotoReviewStage.tsx` decides publication only. Rejection reasons remain in `Submission.rejectReasons` and review history. The standalone people-box annotation model and write endpoint are retired; `PUT /api/admin/submissions/<id>/people` returns 410. Per-photo Fanmass results and human corrections are reviewed together through the event Photo analysis page; Fanmass applies matching corrections to the same result and refreshes that photo's Messmass delivery. The old `Submission.people`, `peopleReview`, and `Event.markPeopleInVetting` fields are not part of the current schema or workflow. This source change does not assert that historical production documents are already purged; inventory and report residual keys before any database cleanup.
- **The rejection-reason vocabulary** (`docs/ANNOTATION_VOCABULARY.md`): `lib/photo-vetting/vocabulary.ts` keeps stable reason keys and labels at general, partner and event level. The admin editor only exposes rejection reasons, because gender, age, emotion and merchandise are now Fanmass result properties, not an independent Camera annotation system. `GET/PUT /api/annotation-vocabulary?level=&id=` retains its checked save and access control.
- **Reopen decisions:** `returnPhotoToVetting` conditionally moves an approved or rejected vetted submission to `pending_review`, records the decision baseline and history, and sends a further-review email only when the previously public share link becomes hidden. `shareStateOf` recognizes the reopened state by `photoReview.returnedAt`; `/share/<token>` serves the bilingual, editable event notice with no image or preview. The ordinary review routes decide again, reusing an existing approved composite.
- **Checkbox settings** (issue 558, owner answer 297; PRs 566, 569, 571): legal checkboxes have shown/required choices at partner (default), event ("Same as the partner" or its own), and per checkbox on own consent pages; nothing is copied down. The distinct `marketing` kind is shown/hidden only and is always optional. `lib/events/checkbox-settings.ts` resolves event, else partner, else standard and stores settings in `consentSettings` (plus legacy `galleryConsent` and `acceptanceOnWhoAreYou`). The default consent page includes the marketing opt-in by default. When legal consent is merged onto Who-are-you, `acceptanceSentence` excludes marketing and `WhoAreYouPage` renders the opt-in underneath as a separate checkbox. `lib/events/consent.ts` and `UserConsent` preserve `kind: 'marketing'`; checked and declined answers are recorded separately. Marketing is excluded from both the login lock and the required-consent guard. The guest event answer sends only the checkboxes that are on. **`lib/events/consent-guard.ts` is the server check** in `POST /api/submissions` (before any upload): an editor-required legal or gallery consent must have its records; the standard legal requirement remains page-only behind `ENFORCE_STANDARD_REQUIREMENTS` (off; owner answer 349, issue 578). `lib/events/baseline/*.baseline.ts` are frozen copies of the old logic for tests only; `components/capture/__golden__` and `components/landing/__golden__` hold golden markup (`--update-golden` rewrites it).
- **The public gallery permission** (issue 554, owner answer 283): `lib/events/gallery-consent.ts` (`effectiveGalleryConsent` = the event's own, else its partner's, else not; `galleryChoice` = what a saved photo gets from the request and the event's setting; `parseGalleryConsent`); `Partner.galleryConsent`, `Event.galleryConsent` (both `PATCH` routes), `Submission.publicGalleryConsent` (versioned evidence); the guest event answer carries `effectiveGalleryConsent`, the capture page shows one optional unticked checkbox above Continue in the reframe step, and `POST /api/submissions` decides from the event's setting. Editors: a select on the partner edit page and the select *Permission to show the photo in the public gallery* inside the Accept page editor (`CustomPagesManager`); when acceptance is merged into Who-are-you, the editor action still opens the Accept settings without adding a guest journey step.
- **Journey recording** (issue 521, phase 2, owner decision 241): `lib/journey/events.ts` is the one vocabulary shared by the browser (`lib/journey/client.ts`, `steps.ts`, `useJourneyRecorder.ts`) and the server. `POST /api/observability/journey` answers 204 before any write and stores after the response (`lib/journey/store.ts`) in `journey_daily` (a `$inc` count per event, UTC day, name and key; kept) and `journey_events` (one row per record, 30 days, TTL index on `at`, created by `npm run db:ensure-indexes` and by the first write); no IP address, user agent, cookie, fingerprint or person is stored. The browser side is fire-and-forget (batched, one request at a time with a 4 s abort, at most 40 records a visit, `sendBeacon` when the page is hidden, a memory-only visit id) and does nothing unless the guest event answer says `journeyRecording:true`. **Kill switch:** `lib/journey/setting.ts` (`admin_settings` document `journey-recording`, on unless switched off, cached 30 s), on the Journey tab (`PATCH /api/admin/settings/journey-recording`). The share page and the download route record `share.view` and `download` on the server after the response (`lib/short-links/device.ts` `isCountableVisit` filters bots). `lib/analytics/journey.ts` feeds the Journey tab, the CSV and the seven journey counters of `lib/analytics/counters.ts` (still off for messmass). `lib/device/coarse.ts` makes the coarse device class and browser family stored with a photo (`metadata.deviceClass`, `browserFamily`): **no IP address and no full user agent is stored with a photo any more** (decision 243); Devices reads the class, else classifies the old stored string. See `docs/JOURNEY_RECORDING.md` and `docs/PRIVACY_DATA.md`.
- **Analytics** (issue 521, phase 1): `lib/analytics/` (`facts.ts`, `report.ts`, `sources.ts`, `time.ts`, `format.ts`, `query.ts`, `export.ts`, `load.ts` with narrow read-only projections and no row cap); `components/admin/analytics/` renders event and all-event reports; routes are `/admin/events/<id>/analytics`, `/admin/analytics`, and `/api/admin/events/<id>/export/analytics`. **The optional operational counters for Messmass** are built by `counters.ts`; they use the `camera_` namespace and no per-photo image-analysis labels. Their global setting defaults off, and sync triggers run after submissions, vetting decisions and Journey updates. Fanmass per-photo results use the separate result contract and are mechanically aggregated by Messmass. Feature docs: `docs/ANALYTICS.md`, `docs/FANMASS_RESULTS_IN_CAMERA.md`.
- **Outbound calls** (issue 178): every outbound call on the login, logout and partner paths goes through `fetchBounded` and `logOutbound` (`lib/observability/outbound.ts`): a deadline, a `TimeoutError` that names the call, one structured log line per call (`sso.token_exchange`, `sso.userinfo`, `sso.token_revoke`, `messmass.session_push`, `messmass.partner_push`), never a token or a person. `lib/auth/sso-permissions.ts` is not bounded yet.
- **E-mail rendering and the follow-up job:** `lib/email/rich.ts` (`EMAIL_WRAP_STYLE`, addresses over 64 characters shown shortened, soft break points) and `themed-html.ts` (fixed table layouts) keep a long link from widening an e-mail (issue 382); `lib/email/typed-email.ts` (`prepareTypedEmail`) builds an event's typed e-mail once for the welcome and arrived triggers and the follow-up job; the job (issue 559) is `lib/email/follow-up.ts` and `follow-up-rules.ts`, the cron route `/api/internal/follow-up-emails` (daily 07:00 UTC, fails closed without `CRON_SECRET`), the admin route `/api/admin/follow-up-emails` (dry run by default), the partner default `/api/partners/[partnerId]/email-defaults` (`Partner.followUpEmail`), claims in the collection `email_follow_ups` (`_id` = event + a hash of the address, so at most one e-mail per user and event), the environment variable `FOLLOW_UP_MAX_AGE_DAYS`.
- **The camera mode of an event** (issue 547, owner answer 253): `lib/camera/mode.ts` (`CAMERA_MODES` = `device` (automatic) | `live` (view buttons) | `still` (real sensor photo) | `frame` (screen picture), `effectiveCameraMode` = the event's own, else its partner's, else `device`, `captureSettingsOf` = what a mode asks of the capture page, `parseCameraMode`); `Partner.cameraMode` and `Event.cameraMode` (both `PATCH` routes); the guest event answer carries `effectiveCameraMode` and the capture page uses the live view with the view buttons (`lib/camera/view.ts`) when it is `live` (`?views=1` still forces it). Editors: a selector on the partner edit page, a choice (with Same as the partner) on the event edit page.
- **Sample selfies** (issue 540, `docs/LIBRARIES.md`): library images with the tag `sample-selfie` (kept out of the general Images lists, `lib/library/sample-selfie.ts`); the slot `selfie` in `Partner.slots`/`Event.slots` on `lib/slots/resolve.ts` with a global level on top (`lib/slots/selfie.ts`, `selfie-store.ts`); global page Blocks > Global Selfies (`/admin/sample-selfies`) and the partner's Pictures card (`SampleSelfiePanel`); routes `/api/sample-selfies`, `/api/partners/<id>/selfie-slot`, `/api/events/<id>/selfie-slot` (+ `/upload`). The welcome page screen reads the pick (`lib/screen/welcome-window.ts`: `planWindow` without fetching, `fetchWindow`, `storePick`; `Event.welcomeWindow = { source?, pick? }`; `ensureWelcomeScreen` puts it in the key, the stand-in adds nothing); its frame and message variant is independently stored in `Event.welcomeScreenComposition` and selected in `WelcomeScreenCard`; the event card is on the Slideshows page (`GET`, `PUT /api/admin/events/<id>/welcome-window`, `GET .../welcome-photos`). New events store the selfie slot as none until an editor opts in; Event Selfies are welcome-screen samples only, and the event Gallery remains the slideshow source. Existing events retain their saved source or inheritance behavior. A photo of the event (`Event.welcomeWindow.source: 'photo'`, `photoId`; `lib/screen/welcome-photo.ts`): the one visibility rule decides, a clean upload is drawn with the frame, a framed photo as it is.
- **Stadium backgrounds and QR texts** (issue 326, `docs/LIBRARIES.md`, `docs/SCREEN_DESIGN.md`): the stage of the default slideshow is drawn on a stadium background that is a library image with the tag `stadium-background` (the sample selfie's code made once: `lib/slots/picture-slot.ts`, `tagged-store.ts`; slot `stadium` with a global level; `renderStageOverlay` in `lib/screen/default-stage.ts`, which with no picture returns the very bytes of `renderDefaultOverlay`; the pick is made once when the default slideshow is made and stored as `Event.stageBackground`, `lib/screen/stage-background.ts`; an editor draws it again with `PUT /api/admin/events/<id>/stage-background`, `lib/screen/stage-redraw.ts`, never over a stage picture an editor chose). The QR texts are the collection `qr_texts` (`lib/library/qr-texts.ts`, `/api/qr-texts`), one picked at random per default slideshow and stored as `Event.qrText`, then an ordinary text of the slideshow. Both libraries start empty, so no event changed. The welcome page screen is drawn again after an editor's change of its sources (`lib/screen/welcome-redraw.ts`, bounded and debounced, `WELCOME_SCREEN_AUTO_REDRAW=off` stops it), and an event that has no picture gets the default slideshow and the picture after its first read (`GET /api/events/<id>` calls `scheduleDefaultWelcomeScreen`; `drawMissingPicture` claims the try on `Event.welcomeScreenTriedAt` and runs `backfillEvent`; owner answer 617). The backfill card (`lib/screen/welcome-backfill.ts`) still does many at once for the events ticked.
- **The capture flow** asks `lib/frame/choose.ts` (pure) for everything: the step (design, then message, then the camera), the designs and messages to offer (messages follow a chosen layout; without a guest layout choice, every message can use one of its available designs), what a change of design keeps, and the draw of the image of a photo, which happens **when the camera step opens** so the live view and the move-and-zoom step show the dark area
  of that design. An event with no saved selection keeps the random image at every shutter press.
- **The dark area** is one method for every event (`lib/frame/dark-area.ts`): the boxes of the layers of the image (a frame's own layers, or the mask of the generated frame when
  `frameDesign.darkArea` is `generated`) and, for a complete own frame, its 50 % black silhouette in the live view and the move-and-zoom step; a vetted event never shows the real frame.

## 16. E-mails to the user

([docs/EMAIL_FORMAT_PLAN.md](docs/EMAIL_FORMAT_PLAN.md), [docs/EMAIL_TEMPLATES.md](docs/EMAIL_TEMPLATES.md).)

- **One composer.** `lib/email/compose.ts` makes the subject, the themed HTML and the plain-text part from a subject template, a message template, the legal part and the values of the
  variables; the sender (`lib/email/submission-notification.ts`, through Resend) and the editor's preview (`POST /api/admin/emails/preview`) both call it.
- **Five types** (`lib/email/types.ts`): welcome, arrived, approved, declined, follow up, each with a switch (a stored choice wins; an event with none follows the default: approved and declined on, the others off), a subject and a message, stored in `Event.notifications.types`; `PATCH /api/events/<id>` keeps only what the editor chose (`lib/email/notification-settings.ts`). Approved is the old after-save e-mail and the vetted "photo approved" e-mail; declined is the old "not approved" e-mail.
- **The words** are written in a small safe markup (`lib/email/rich.ts`): paragraphs, titles, small and large text, bold, italic, labelled links, and a paragraph that is only a picture (optionally a link; the picture must pass `allowedImage`, the app's own storage, else it is left out and reported in `warnings.refusedPictures`); nothing else is markup and HTML is escaped. The
  **variables** (`lib/email/variables.ts`: name, event, partner, home, visitor, teams, date, location, eventlink, link, terms) are filled after the text is read, so a value is never markup; one with
  no value is left out. `{eventlink}` and the "take another photo" link use the event's own short link when it has a URL slug (`lib/email/event-link.ts`).
- **The legal part** is one slot with three levels per language (general, partner, event; `lib/email/legal-rules.ts`, stores in `lib/email/legal.ts`, routes `/api/admin/emails/legal`,
  `/api/partners/<id>/email-legal`, `/api/events/<id>/email-legal`), drawn as small print after the button.
- **Triggers** (`lib/email/triggers.ts`): **welcome** when somebody registers (`POST /api/events/<id>/register`, called by the capture page once the user is identified and only when the event has welcome on; one row for each event and address in `email_registrations`, claimed before the send so it goes once), **arrived** when a photo is submitted (`dispatchArrivedEmail` after `POST /api/submissions`, and at the finalize call when the address is known only then; `metadata.arrivedEmailSentAt`). **Follow up** is sent by the daily job (`lib/email/follow-up.ts`, issue 559, see the e-mail rendering and follow-up job above), a week after the event.
- **Event page:** `Emails` in the event menu (`/admin/events/<id>/emails`, route `GET`/`PUT /api/admin/events/<id>/emails`, view in `lib/email/event-emails.ts`, merge of the stored settings in `lib/email/notification-settings.ts`): the five types, the sender and terms and the event's legal part. The e-mail fields are no longer in the event form or the new-event form.
- **Test e-mail** (`POST /api/admin/emails/test`): the e-mail as drawn, sent through the same sender to the signed-in editor's own address only.
- **Editors:** the toolbar editor (`components/admin/kit/EmailTextEditor.tsx`, pure operations in `lib/email/editor-ops.ts`) with the live preview (`EmailPreview.tsx`); pages `Emails` at the general
  level (`/admin/settings/emails`) and at the partner level (`/admin/partners/<id>/emails`).

## 17. Canonical references

- [README.md](README.md)
- [docs/BRANCHING.md](docs/BRANCHING.md)
- [TECH_STACK.md](TECH_STACK.md)
- [docs/AUTHORIZATION.md](docs/AUTHORIZATION.md)
- [docs/MONGODB_CONVENTIONS.md](docs/MONGODB_CONVENTIONS.md)
- [docs/SLIDESHOW_LOGIC.md](docs/SLIDESHOW_LOGIC.md)
- [docs/DOCUMENTATION.md](docs/DOCUMENTATION.md)
- [docs/MESSMASS_FANMASS_INTEGRATION.md](docs/MESSMASS_FANMASS_INTEGRATION.md)
- [docs/BUILDING_BRICKS.md](docs/BUILDING_BRICKS.md), [docs/TEXT_LEVELS.md](docs/TEXT_LEVELS.md), [docs/LIBRARIES.md](docs/LIBRARIES.md)
- [docs/STORAGE_ARCHITECTURE.md](docs/STORAGE_ARCHITECTURE.md) (where every picture lives, the copies, and the plan so that none is ever lost; recommendation of 2026-10-09, not built yet)
- [docs/ANALYTICS_AUDIT.md](docs/ANALYTICS_AUDIT.md) (what is recorded about the users and the service, what the Analytics menu is, the gaps, the proposal for one interaction record, the KPIs and the messmass feed; audit of 2026-10-09, nothing built yet)
- [docs/FRAME_LAYOUT_SELECTION_PLAN.md](docs/FRAME_LAYOUT_SELECTION_PLAN.md), [docs/DEFAULT_FRAME_PLAN.md](docs/DEFAULT_FRAME_PLAN.md)
- [docs/EMAIL_FORMAT_PLAN.md](docs/EMAIL_FORMAT_PLAN.md), [docs/EMAIL_TEMPLATES.md](docs/EMAIL_TEMPLATES.md)
