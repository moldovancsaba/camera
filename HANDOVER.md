# Handover

## Current change — Vercel production waits for Verify (P0-02, camera issue 809)

Since 2026-12-02 Vercel project `04_camera` holds every production deployment until the GitHub check named `Verify` (`.github/workflows/ci.yml`, job `verify`) is green for its commit; a red, cancelled or skipped `Verify` leaves production on the previous deployment. The job name is load-bearing (comment in the workflow). `main` blocks force-push and deletion but needs no pull request (owner, 2026-11-30). Rollback: remove the check in Vercel, project `04_camera` -> Settings -> Build and Deployment -> Deployment Checks. Details: RUNBOOK.md "Production gate", docs/BRANCHING.md.

## Current change — fleet version lockstep v12.3.51

Merged to main 2026-11-20 (commit `5faf08d3`). Synchronized `camera` package version from `12.3.47` to `12.3.51` in strict lockstep with the connected workspace fleet (`messmass`, `fanmass`, `savetheworld`) per [fleet-version-policy.md](file:///Users/Shared/Projects/messmass/docs/_audit/fleet-version-policy.md). Passed `npm run type-check`. No breaking API changes.

## Current change — optional photo content precheck

Merged to main 2026-11-15 (PR #735); off by default, so events without the setting are unchanged. The Preview test (docs/PHOTO_CONTENT_PRECHECK.md) switched the precheck on for the `messmass.com - DEMO` event in the shared production database; unless it has since been switched off, the production worker screens that event's new consent-eligible pending photos. Check that event's Vetting panel and switch it off if it should not run. Camera has an event-level optional content-precheck setting and a server-only, one-photo-at-a-time worker that uses the shared Hetzner job API. It attaches only validated signals for the exact photo revision and displays them in the existing Vetting screen; human approval/rejection remains authoritative. The Camera key and base URL are provisioned in Vercel for the moderation Preview; the secret remains server-side. Preview requests are marked with `X-Request-Purpose: test`. Consumed remote results are deleted after Camera persists or discards them; the API's five-minute TTL is fallback cleanup. Redeployment and the test-event end-to-end check remain required. Full details and service limits: `docs/PHOTO_CONTENT_PRECHECK.md`.

## Current change — legacy visual asset inventory, issue #753

Added a read-only, single-snapshot inventory planner and CLI for legacy frames, logos, images, partner/event catalogs, picture fields, and experience templates. The command uses explicit read-only connection variables, does not load app `.env` or normal Mongo variables, caps projected reads at 50,000 documents / 64 MiB, writes no data, and avoids raw media URLs and participant/contact fields in its report. The planner proposes only asset field defaults matching existing runtime behavior; unresolved ownership/references block the contract-equivalence status. It explicitly reports that rendered event output comparison was not run. TypeScript, full lint, GDS checks, documentation inventory/link checks, and production build passed. Unit tests were not rerun after final edits; GitHub Verify is the full test gate. No database was connected; no production records were read or changed. Apply, rollback, backup proof, actual inventory counts and rendered output parity remain open gates; issue #753 is not complete.

## Current change — named Global and Partner slideshow defaults

Global and Partner Slideshow workspaces now manage named reusable configurations with list, create, edit, rename, delete and one selected default. Partners can follow Global or select their own. Events resolve their local override first, then the Partner selection, then Global; parent updates reach only events still inheriting. The editor keeps event runtime data and tracked QR destinations event-owned. The Experience journey list registers the runtime-composed test actions and only offers testing when an active event exists, preventing an unknown-action render failure and a no-op test control. See `docs/PARTNER_CONTENT_DEFAULTS.md`. This branch still needs local release checks and GitHub Verify; live production behavior is not claimed as verified here.

## Current change — responsive live preview for journey pages

The shared Global, Partner, and Event journey page editor now places the editable page settings beside a live preview on desktop; narrower layouts stack the two. The preview renders from the current unsaved draft, reuses guest components where available, and offers Mobile, Tablet, and Desktop proportions. Camera/Submit/frame-message steps use placeholders. Preview content is inert, and preview-aware renderers do not navigate or run guest-flow side effects. Local regression and full release checks are recorded in the release notes after completion. See `docs/JOURNEY_EDITOR_PREVIEW.md`.

## Current change — one selected Global → Partner → Event journey

Global, Partner and Event journey workspaces open on the version list: one radio-selected default, with owned-version Edit/Rename/Delete actions and creation below. The Partner list has its own route instead of being embedded into the partner overview. All three scopes open the same full-width page editor, backed by the same scope-aware image/frame/logo/text/message resources. Partners and events cannot edit a parent journey in place; customizing inheritance creates a child-owned journey. Only the selected parent journey flows down, and only to descendants still inheriting. Editing a selected version warns that saving changes the live guest flow. Legacy event pages stay active until snapshotted as a named EUJ and selected; afterward the event can switch to inheritance without losing the snapshot. Stable capture, short-link and QR addresses do not change. Journey templates store page flow/order and share-page settings only; event branding, frames and media remain at their owning level. Details: `docs/GLOBAL_DEFAULT_JOURNEY.md`, `docs/VISUAL_ASSET_HIERARCHY.md`, `ARCHITECTURE.md`, and `RUNBOOK.md`. Local checks and GitHub `Verify` status are recorded after this branch's verification.

## Current change — event visibility eye button

Event managers can toggle active/inactive from the Events inventory cards, the partner event list, and event workspace headers. A green open eye is active; a red closed eye is inactive. The API accepts only boolean state changes and rechecks manager permissions. Viewers retain a read-only icon. Inactive events stay in the admin inventory and public event-specific URLs continue to redirect to Greatest Selfies. Focused UI, API, and translation tests pass, as do `npm run release:check` and `npm run inventory:check`. A local mocked-API browser check passed at desktop and mobile widths. The database-backed Playwright test was not run because no disposable local `MONGODB_URI` is configured; GitHub Verify remains the merge gate.

## Current change — optional slideshow screen layers

The slideshow screen-design editor now has reversible visibility controls for the overlay image, dynamic QR code and each text line. Hidden layers keep their saved URL/text and can be restored without re-uploading or retyping. The screen design can also run without an overlay while retaining its photo-window, QR and text layers. Existing designs without visibility flags remain visually unchanged. The live slideshow, generated Welcome image and broken-overlay fallback all use the same layer rules. New controls and guidance are translated across all 23 admin locales. `npm run release:check` and `npm run inventory:check` passed. A Chromium interaction smoke check at 390px verified all three switches and confirmed no horizontal overflow. The full safe E2E suite was not run because no MongoDB URI is configured for a disposable local test database. No production settings or data have been changed.

## Current change — ImgBB backup URLs are not production image sources

The shared Fanmass photo URL resolver now accepts only first-party Vercel Blob sources. Fanmass photo cards and the one-photo review do not render ImgBB backup links; when no Blob copy or eligible Blob original is recorded, the existing photo-unavailable state is shown. Guest theme/logo resolution and frame-logo fetching also reject ImgBB, while CSP and the Next image optimizer allowlist block it as an image source. Regression coverage covers the legacy ImgBB cases and first-party fallbacks. The owner’s serving rule is documented in `docs/FANMASS_RESULTS_IN_CAMERA.md`, `RUNBOOK.md`, `ARCHITECTURE.md`, and `docs/STORAGE_ARCHITECTURE.md`. Focused tests passed; full checks and GitHub Verify are pending. This does not add the still-missing general public R2 CDN for event photos or migrate legacy ImgBB-only records. No production data or deployment was changed.

## Current change — replace the generated Welcome image from User Journey

The event's Welcome composition now explains that its default picture follows the event's generated default slideshow and offers **Choose or upload a different image** directly beside that explanation. The manager can choose an active event or partner image, upload a new image to the event Images library and use it, or explicitly apply an HTTPS address. A replacement changes only the Welcome page's stored image; opening or cancelling the picker preserves the slideshow-generated source. **Event Slideshows** links to the shared source configuration. Guidance and actions are translated across all 23 admin locales. No API, event schema or production data changed. Verification passed: `npm run inventory:check` (718 links, no broken references), `npm run release:check` (including all 383 unit-test files and production build), and the focused Chromium test at 390px mobile width. The browser test used Webpack dev mode because the repository's default Turbopack dev startup hits the known GDS stylesheet import issue before rendering. GitHub Verify remains the merge gate; no deployment was performed.

## Current change — clearer frame upload and event-message setup

Global, Partner and Event frame libraries now share the Frames workspace with the advanced layout controls; legacy Frame Slots page URLs redirect to the corresponding Frames workspace. Frame uploads identify the chooser name separately from optional text printed on the photo. Event frame uploads can leave the frame without a message, select an existing event message, or add one during the same upload. New event wording is linked to the uploaded frame and gets a lower-center text area; generated-frame output remains opt-in. Partner/Event-owned frame editors can change the chooser name or replace the image without changing the frame ID or assignments. New events start without a sample selfie; that sample is separate from slideshow Gallery photos. Dictionary help text distinguishes fallback dictionary copy from page-specific copy in User Journey. `npm run release:check` passed with all 382 unit-test files, production guards and a production build; `npm run inventory:check` passed. A local browser run verified existing/new message entry, chooser/message separation, and a 390px layout using API fixtures. Camera issue #775 is on project #24. No production records were changed; GitHub Verify is the merge gate.

## Current change — generated default frame opt-in

Event-level generated default frames now require an explicit Generate default frame action. New and imported events start with `generatedFrameEnabled: false`; older records without the flag are treated as off. Event provisioning no longer snapshots Messmass or generates frame images. Capture, frame selection, gallery and welcome composition, and submitted frame claims all honor the opt-in. The global rollout skips events that did not opt in. Verification passed: `npm run inventory:check` (718 links, no broken references), `npm run release:check` (including all 378 unit-test files and production build), and the focused Playwright browser test at desktop (1440 px) and mobile (390 px) widths using an isolated `camera_test` database. The normal Turbopack dev runner hit a GDS stylesheet parse error before rendering; the browser check passed with Webpack dev mode. No production event settings or images were changed, and no deployment was performed.

## Current change — global asset inventory, editors and cross-level sharing

The Global Frames inventory's six legacy records were assigned to verified partner/event owners; one cross-partner frame received an event-owned catalog copy. All 21 frame assignments and partner defaults/library references remain intact. The four legacy global logo records were moved to their verified partner/event owners; the MotoGP logo used by a second partner received a partner-owned catalog copy, with all event and default assignments preserved. The Global Frames and Global Logos inventories are empty; no image files were deleted. Private EJSON snapshots were written before both transactional data changes. The frame and logo editors validate API responses and distinguish true 404s from retryable load errors. Global → Partner and Partner → Event share controls are available for frames, logos, images and tagged pictures, including legacy catalogs; event hide actions preserve the current catalog during the compatibility transition. Static checks and the production build passed on this branch; tests were not run in this pass. Tracked by Camera issue #759 on project #24.
## Current change — analytics scale failure and per-user admin language

The all-events analytics report no longer spreads unbounded duration arrays into
`Math.max`; that could throw at JavaScript's argument-count limit on a large
history. Locale selectors now show each native name with its English name in
parentheses. Signed-in admins can choose a persistent interface language from
the admin header or Account settings; header changes save immediately, and the
preference is stored by SSO subject only and remains independent from guest
language. The preference API and language resolver have unit coverage. A
local production-build browser check passed at 1440px and 390px, including the
save interaction; the Analytics page rendered its database-failure state without
reaching the global error page when tested without a database. Production
analytics logs were not available, so the scale defect is verified from the code
path and regression tests; a different production error would need its specific
server diagnostic to identify. See `docs/ANALYTICS.md`,
`docs/ADMIN_ACCOUNT_SETTINGS.md`, and `docs/UI_LANGUAGE.md`.

## Current change — partner-scoped event inventory

The partner overview now reports the full event count, previews the 10 most
recent events, and links to a paginated Events inventory filtered by the
partner's stable ID. The inventory returns all matching events in pages of 50,
retains search and filter state, and intersects results with each user's active
partner permissions. Partner deletion guards use the full event count. TypeScript,
lint, GDS, inventory, production guards, and build passed; unit tests were not run
in this session. No production data was changed. See
`docs/PARTNER_EVENT_INVENTORY.md`.

## Current change — dependency-aware asset deletion

Global, partner and event asset delete paths now share a read-only reference scan for frames, logos and images. Conflicts return exact partner/event/field references; the admin shows paginated deep links and a source-file link for making a copy. Resolve every use in its owner workspace, then retry; the delete endpoint rechecks. No asset files are deleted by this flow, and no production data was changed. Updated runbook, library reference, architecture, audit, release notes and endpoint inventory. Static checks passed: type-check, lint, GDS, inventory and production build. The test suite was not run. No production data was changed; no push, merge or deployment was performed.

## Current change — visual asset inheritance and reusable experience defaults

This branch implements the Global → Partner → Event asset sharing/visibility policy for logos, frames and images, plus identity-free guest-experience templates. Source sharing flags work at both hierarchy boundaries for legacy and new catalogs. A partner or event local-hide action on a legacy catalog first records compatibility hides to preserve the current catalog, then enables the needed inherited policy. New events and newly provisioned events start by inheriting their parent experience. Existing events retain their stored setup until an editor snapshots it as a named Event Journey or selects a local Event Journey. Template presets are flow-only, reject forbidden identity/consent/photo data, and reject known library images that are inactive, private or unavailable at their destination level. Global frame/logo ownership normalization is recorded above; no experience-template default changed. See `docs/VISUAL_ASSET_HIERARCHY.md` and `docs/LIBRARIES.md`.

`npm run release:check` passed, including all 363 unit-test files, production guards and the production build. `npm run inventory:check` passed with 714 links and no broken references. A local production-build browser smoke test confirmed the template selector and save interaction with a mocked API on desktop and at 390 px mobile width (no horizontal overflow). The repository's disposable-database Playwright suite was not run because this worktree has no `MONGODB_URI`; no production database was used. Version remains 12.3.42 pending the coordinated fleet release decision. Project #24 issues #747–#754 track the independently executable architecture, catalog, runtime, provisioning, migration, verification and release work; migration and production rollout remain gated.

## Current change — case-bound Camera photo erasure

Camera now has an internal, SSO-case-bound erasure intake, an immediate
read/write fence, encrypted media-reference tombstones, and a bounded scheduled
worker that scrubs source rows. This is only the Camera database stage. Blob and
ImgBB deletion, Fanmass and Messmass cleanup, and backup restore/replay remain
separate sequenced stages; do not describe a request as complete until those
systems return verifiable deletion receipts. No production data was changed.
See `docs/privacy/CAMERA_RECORD_ERASURE.md` and `docs/PRIVACY_DATA.md`.

## Current change — case-bound Camera photo erasure

Camera now has an internal, SSO-case-bound erasure intake, an immediate
read/write fence, encrypted media-reference tombstones, and a bounded scheduled
worker that scrubs source rows. This is only the Camera database stage. Blob and
ImgBB deletion, Fanmass and Messmass cleanup, and backup restore/replay remain
separate sequenced stages; do not describe a request as complete until those
systems return verifiable deletion receipts. No production data was changed.
See `docs/privacy/CAMERA_RECORD_ERASURE.md` and `docs/PRIVACY_DATA.md`.

## Current change — verified erasure subject resolver (2026-10-23)

Camera now has a read-only `POST /api/internal/privacy/resolve-subject` implementation in `app/api/internal/privacy/resolve-subject/route.ts`. The caller supplies only the opaque SSO case UUID; Camera obtains the case-bound proof from SSO with its dedicated resolver client, looks up Camera submissions using exact account/verified-email/photo fields, and returns opaque product references without contact data. Competing stable account IDs for a verified-email match return `ambiguous` with no IDs. Results use a signed case-bound cursor capped at 100 per page.

The resolver fails closed until operations configures `CAMERA_PRIVACY_RESOLVER_SECRET`, `SSO_PRIVACY_RESOLVER_CLIENT_ID`, `SSO_PRIVACY_RESOLVER_CLIENT_SECRET`, and matching SSO-side keyring/client settings. The code does not set or rotate secrets, run production index creation, inspect or alter production photo rows, or prove photo deletion. Full release gates and GitHub Verify are pending. Camera #509 still blocks complete backup and restore-replay assurance.

## Current change — right-to-erasure inventory (2026-10-23)

Added a source-verified cross-product inventory and `privacy.erasure.inventory.v1` snapshot in `docs/privacy/ERASURE_DATA_INVENTORY.md` and `.v1.json`. The inventory, SSO case ledger, verified SSO subject proof, and Camera subject resolver have now merged. This remains a source-code baseline; it does not assert production row counts, database parity, completed provider deletion, or backup coverage. The most material blocker is still Camera issue #509: independent image backup and complete provider inventory are not verified.

**Version**: 12.3.44
**Last Updated**: 2026-11-04

## Current change

The capture start prompt no longer places a brand-colour wash over the entire camera stage. It uses a readable event-coloured card for both the live-camera and device-camera routes, with distinct default instructions. The marketing opt-in checkbox matches the required-consent control size and uses 14px text. In Partner/Event Texts, `capture.loading` is grouped beside Photo position and Event; searching for loading explains how it differs from `event.loading` and `reframe.uploading`. See the newest entry in `RELEASE_NOTES.md` and `docs/CAPTURE_MESSAGES.md`.

Picture-backed CTA pages now place the title and description below the artwork and above the actions. The visit and continue buttons have matching dimensions; the outlined appearance of the second button no longer makes it smaller.

When the built-in selector shows messages only, it now titles the page “Choose your message” / “Válaszd ki az üzeneted” and removes the duplicate subsection heading. The hidden frame selector is no longer mentioned.

The legal acceptance checkbox on Who-are-you is now a larger control with 16px text and a 44px minimum-height label row. The whole sentence toggles consent when tapped; its legal links remain independently tappable.

Picture-backed CTA pages use an explicit grid row for the image and a separate row for visit and Continue actions, with safe-area spacing. The actions cannot overlap the fitted image. The CTA editor tells designers to keep button labels and controls out of the artwork to avoid duplicate-looking buttons. See `docs/JOURNEY_IMAGES.md` and the newest entry in `RELEASE_NOTES.md`.

The long, full-screen capture loading message is `capture.loading`; edit it under **Partner → Texts** or **Event → Texts** by searching for `capture.loading`. The distinct `event.loading` key remains available for event-flow loading states. A custom value from the old `Event.loadingText` field appears under `capture.loading` until Texts are next saved. See `docs/CAPTURE_MESSAGES.md`, `docs/TEXT_LEVELS.md`, and the newest entry in `RELEASE_NOTES.md`.

Marketing opt-in is a distinct checkbox kind with show/hide settings at partner and event level. It is always optional, defaults to shown on the generated consent page, and appears below legal acceptance as a separate checkbox when acceptance is merged into Who-are-you. Its checked and declined answers are saved as `kind: marketing` consent records; neither login nor photo submission is gated by it. Client Hungarian wording is the default `consent.marketing` text. See the newest entry in `RELEASE_NOTES.md` and the consent section in `docs/JOURNEY_DEFAULT_PAGES.md`.

The owner confirms all photos in the affected event received the required consent on the login page. The stored submissions did not contain the consent records, so their public share links returned “Photo Not Found.” The current fix appends the exact browser-retained consent to the same saved submission after SSO returns, defers approval links until consent is persisted, and lets authorized admins inspect the image while consent is pending. Existing affected rows need an owner-authorized, audited recovery; this code does not fabricate per-checkbox evidence. This change's full release check and GitHub Verify passed. See the newest entry in `RELEASE_NOTES.md`.

Analytics now includes average and median time from the first capture page to the first saved photo, CTA click-through, selected sign-in/identity method shares, rejection-reason percentages, and returning/new shares among identifiable photo submitters. Exact denominators, collection fields and retention are in `docs/ANALYTICS_DATA_DICTIONARY.md`. Journey remains anonymous; Google/Facebook values are provider-route selections, not confirmed authentication results.

The current analytics follow-up adds direct step transitions/drop-off, upload outcome and duration bands, SSO callback outcome categories, CTA action and return signals, review-queue age buckets, allow-listed tracked-link-to-photo attribution, and an all-events repeat-submitter cohort. Camera Analytics displays the event-level cuts; Messmass receives additive `camera_` totals, including duration sum/sample count for a valid weighted average. The all-events repeat cohort is computed in memory and returns aggregate counts only. Raw Journey events retain their 30-day TTL; durable completion averages use aggregate daily totals. Details and data limitations are in `docs/ANALYTICS_DATA_DICTIONARY.md` and `docs/JOURNEY_RECORDING.md`.

Analytics now includes average and median selfie-flow time from the first capture page through the final configured page, CTA click-through, selected sign-in/identity method shares and bounded SSO outcomes, rejection-reason percentages, and returning/new shares among identifiable photo submitters. Exact denominators, collection fields and retention are in `docs/ANALYTICS_DATA_DICTIONARY.md`. Journey remains anonymous; Google/Facebook route selections and callback outcomes are separate measures.

The guest photo is uploaded through the established `/api/submissions` flow when they confirm the crop with **TOVÁBB**. The reframe screen shows upload progress, and the flow advances only after the submission is stored. A failed upload leaves the photo on screen for retry. An unauthenticated record is flagged `NO USER`; a later SSO login links it to the account.

The Pages editor lets event editors move every journey page, including Take Photo, the frame/message selector, and default consent/login pages. **TOVÁBB uploads immediately after the guest confirms the crop.** Pages ordered after that point, including consent/login and selectors, run after upload. A selector before Take Photo chooses the current photo; after TOVÁBB it chooses the next one. See the newest entry in `RELEASE_NOTES.md`.

The built-in frame/message selector can move anywhere in the Pages journey.
Before Take Photo, it selects the current photo; after TOVÁBB uploads, it selects
the next photo, including when placed before the Submit marker. Its message
choices use the event's established pill buttons, with one full-width choice per
row. Frame visibility and message selection remain independent. When frame
choices are hidden, multiple layouts are randomized and a sole layout is fixed.
The guest's selected layout/message identifiers survive same-tab SSO or reload
for 30 minutes and are checked against current event options; the saved submission
continues to use the exact uploaded image. Social sign-in after the photo resumes
from the saved submission without re-uploading. A server-owned photo attempt is
the recommended next hardening step for idempotent retries and callback recovery.
See `docs/FRAME_MESSAGE_SELECTION_CONSISTENCY.md` and the newest entry in
`RELEASE_NOTES.md`.

The current unreleased camera change lets event editors choose the frame and
message variant in the Welcome page screen composition. That event-specific
choice redraws the welcome composition and does not change guest capture
settings. See the 2026-10-14 entry at the top of `RELEASE_NOTES.md`.

The event admin now has separate **Edit** and **Pages of the user journey**
menu entries. The page list and its save action live at
`/admin/events/<id>/pages`; event details stay at `/admin/events/<id>/edit`.

Public links generated by Camera now target `camera.messmass.com` and
`go.messmass.com`, including when a visitor opens the app through the old
Camera host. Existing links remain valid while their old host is attached.
The shared production identity provider remains `sso.doneisbetter.com`; the
Done Is Better DNS zone cannot be retired until the app fleet migrates SSO.
See the 2026-10-14 entry in `RELEASE_NOTES.md`.

`RELEASE_NOTES.md` is kept current on every release and is the detailed record;
this file is the short current-state summary. Previous rewrite: 2026-08-17
(v2.23.0 era); everything from v12.2.0 to v12.3.37 is in `RELEASE_NOTES.md`.
Open work is tracked on the GitHub project board, not in this file (next section).

## Status 2026-10-13, after PR #642 (v12.3.42 plus the unreleased entries)

One page to start from: **what is done, what happens next, what is still not delivered but needed.** The detail of each item is in `RELEASE_NOTES.md` (the "v12.3.42" entry and the "Unreleased" entries above it); the open work and its order is the board (project #24, **Order** column; rules and waves in `docs/EXECUTION_ORDER.md`). The last fleet-wide read was on 2026-10-13 about 05:00 UTC; see its recorded counts below. **Camera checked again on 2026-10-13 at 13:38 UTC:** `main` is `908f70c0` after PR #642; the version remains 12.3.42 through the match freeze; issue #641 is closed and its project #24 item is Done. Production returned HTTP 200 for `/`, 404 for an unknown share token, and 307 to login for `/admin/events`. No real event photo or email was changed. The held try-on draft #576 remains open.

### 1. Done since 12.3.41 (all merged, all live)
1. **Fleet release 12.3.42** in camera, messmass, fanmass, try-on and savetheworld (version-only in the four; `docs/_audit/fleet-version-policy.md` in messmass).
2. **Analytics, phases 1 and 2** (issue 521): the Analytics menu rebuilt on the data that exists; the anonymous **journey recording** with a kill switch on the Journey tab; no IP address and no full user agent stored with a photo any more (`docs/ANALYTICS.md`, `docs/JOURNEY_RECORDING.md`, `docs/PRIVACY_DATA.md`).
3. **Consent settings** (issue 558): every kind of checkbox is shown or not and required or optional, per partner, event and checkbox; the public gallery permission is a setting; the sentence says "public campaign wall". No setting is stored, so no event changed.
4. **Camera mode** selector (device, live, still, frame) and **marking the people** in each photo at vetting (required in the big view and on the server), both live.
5. **Try-on removed from the camera app** except the guest path (R0, R1, R2, R4 merged; R3 is the held draft #576, issue 579); `docs/TRYON_REMOVED.md`, tag `tryon-integration-final`.
6. **Outbound deadlines and outcome logs** (issue 178), **long links in e-mails** (issue 382), **the follow-up e-mail job** (issue 559; built and dormant), **Hungarian for the pages above the event** (issue 352).
7. **Welcome page screen and default slideshow** (issues 326, 327): the redraw after an editor's change, the backfill card for existing events (not run), the **stadium backgrounds** and **QR texts** libraries (empty), and the slideshow's **look at the crossfade** (`?crossfade=1`) and **reload guard**. #476 (the slideshow freeze) is complete on main; the crossfade is off until a slideshow ticks it.
8. **Tooling and rules:** the stable inventory and `npm run sync:main`, the playbook `docs/PR_AND_MERGE_PLAYBOOK.md` (why green pull requests could not merge, why conflicts happened, what the permission system refuses, the lessons of the fleet release), CLAUDE.md sections 3, 5 and 10, the dependency audit (`docs/DEPENDENCIES.md`), the obsolete and deprecated sweep, the CI actions moved to Node 24 versions in all five repos, the messmass drift register re-verified (80 entries).
9. **messmass guides:** approving photos, camera mode, analytics, checkbox settings, gallery permission, sample selfies, giant screen, and one for the stadium backgrounds and QR texts. The approving-photos guide now documents PR #642 in English and Hungarian (messmass PR #487, merged 2026-10-13).
10. **Image safety (issue 509, PRs 609 and 612, 2026-10-12):** approval no longer loses the unframed photo: it is copied to ImgBB, read back, and only after that verified copy is the private Blob file deleted (owner decision 295, "variant B"); every copy is recorded on the submission (`Submission.imageCopies`); deleting a submission deletes every recorded copy. The admin card **Image safety** on the Slideshows page counts where every picture is held (a dry run that writes nothing), checks addresses, and runs bounded batches that copy ImgBB-only pictures into our store and finish the unframed copies. **Not run:** the owner reads the count first (test plan T53 to T55); the run writes about 580 MB into the Blob store, so it needs the Vercel plan and size check first (T03).
11. **Client feedback of 2026-10-12, both fixed (PR 620, issues 618 and 619):** the camera hint line, the capture notice and the readout sit at the top of the live view, so the fixed shutter button never covers them; from 1280 px wide in landscape the waiting, share and saved pages use the window (photo up to the window height, card 26 to 36 rem); at 1024 px and below every element rect is identical to before. Only the owner's own Safari window can confirm it (T52). Known and left: a phone of 375 px or less with the live view on and several frames can run the top line under the Change frame button.
12. **Admin notices (PR 622, issue 229):** the saved and failed notices of the admin were drawn by nothing, so nobody saw them (proved in a test page); one helper, `components/admin/notify.ts`, now draws them and a guard test stops the old call from coming back. Reported upstream with the design-system server-entry finding (general-design-system issue 942; camera#225 closed).
13. **Dependencies (camera 610, 611, 613; messmass 478, 479, 476, 477; sso 131, 132):** camera 622 to 581 packages and no advisory; the sprintf-js alerts of messmass and sso are closed at the root; ESLint 9 in messmass; the messmass jest crash is a V8 garbage-collector bug in Node 24.19.0 on macOS, worked around with `node --no-sparkplug` in `npm test` (to retire after a Node update); the clipboard in two messmass dialogs uses `navigator.clipboard`; CI runs on `ubuntu-26.04` (tried, passes). ESLint 10 is blocked by three plugins with no release (`eslint-plugin-react`, `-import`, `-jsx-a11y`).
14. **messmass fixes (PRs 474 and 475):** the report template and style find an event's partner through `partner1Id` (an event whose partner has a template now shows it: look at one, T50); the read rate limit is 120 a minute (was 500), report pages are the public class (60 a minute); about 15 wrong statements in `architecture.md` and the READMEs fixed; the drift register is at 85 entries.
15. **Owner consent of 2026-10-12** ("I give you my consent to do, you have GH CLI full access"): used for the merges of 620, 622, 609 and 612, Dependabot alerts on in savetheworld, and the upstream design-system issue. Before that consent the permission system refused a merge of a guest-path pull request ("Modify Shared Resources"); the rule stands that such a pull request is named by the owner in chat.
16. **Vetting reworked, the annotation words and the `camera_` counters (issue 628; owner answers 452 to 463 in the chat of 2026-10-12; camera PRs 629, 630, 631, 632, 633 and messmass PRs 481, 482, 483, all merged on 2026-10-12 and 2026-10-13; `RELEASE_NOTES.md`, the two newest "Unreleased" entries):**
    - **The screen** (`components/admin/PhotoReviewStage.tsx`, rules in `lib/photo-vetting/review-state.ts`, `docs/PHOTO_VETTING_PLAN.md`): the Waiting list of an event's Vetting tab is the one-photo screen (`?view=list` is the card list). Press and drag on the photo to add a person; gender and age are required, emotion and items optional; plain text buttons, no emoji. **Approve** (green), **Reject** (red; needs at least one of twelve reasons, an optional note) and **Skip for now** (outline; disabled while only one photo is left); after a decision the next photo appears. The people must be marked before any first decision, a rejection included, and rejected photos are annotated (owner answer 453); the server answers 409 without the marking and 400 for a rejection without a known, offered reason. After a decision the screen says when the e-mail to the user failed or was not sent (PR 632).
    - **The words** (`docs/ANNOTATION_VOCABULARY.md`): a list with three levels (general, partner, event), create, read, update and delete (= hide: nothing is lost from old photos), keys that never change meaning, the version of the list stored with each marking; the editor is at Settings > Vetting words and "Vetting words" in the partner's and the event's menu. Excited, Surprised, Face paint and Banner exist but are off until somebody switches them on (owner answer 461).
    - **The counters for messmass** (`docs/ANALYTICS.md`, `lib/analytics/counters*.ts`): every name starts with `camera_`; each is a whole running total over all annotated photos of the event; none is sent before a photo is annotated; no average is sent (`camera_images_decided` and `camera_vetting_seconds_total` instead: the lead applied the default of question 465, which the owner did not answer). They are **built and off**; a global admin switches them on and off with the button on the Messmass tab (`PATCH /api/admin/settings/messmass-counters`), which asks before switching on. The receiving route in messmass (`photo-stats`, PR 481) is deployed; the messmass guides (PRs 482 and 483) are in.
    - **AI training:** a draft for legal (`docs/AI_TRAINING_PURPOSE_AND_CONSENT_DRAFT.md`) and three Dictionary draft texts shown nowhere. The owner says the terms users accept already cover it (answer 462); those terms are a document outside this repository and were not read. Nothing is exported.
    - **Looked at live, read only (2026-10-12 and 2026-10-13):** without a login the vetting-words route, the review route and the people route answer 401, the vetting-words page redirects to the login, and the messmass `photo-stats` route answers 401 `invalid_camera_secret`. **Not verified:** the screen on a real phone or behind a login, the failed-e-mail warning (never provoked), and anything of the counters against a database or messmass.
    - **Decided by the owner in the chat:** to leave the Google Sheets sync problem (question 464) and the older hashtag routes (466) as they are for now; to use the new checklist page (472); the order of the merges (473).
17. **The wall and the bulk publish follow the public-gallery setting** (issue 554, owner answer 446; PR 627, merged 2026-10-12 13:47 UTC): when an event (or its partner) asks for the gallery permission, `buildWallFilter` and `buildPublishSelfiesFilter` (`lib/savetheworld/`) also require the ticked-box evidence `publicGalleryConsent.version` 1; when it does not ask, which is the standard, both filters are unchanged (a unit test compares them). A photo of an event that asks and that is on the wall without the evidence leaves the wall. The first version of this rule (PR 429, branch `codex/public-gallery-consent`) was closed unmerged; the branch was deleted on 2026-10-12 and its commit is still reachable through `refs/pull/429/head`.
18. **Match selfie choices and framing, plus email links and CTA** (PR #636, merged and live 2026-10-13): available frame/layout and message choices share one guest page, with unavailable single-option selectors omitted; each frame can use an image tile or color. Event page settings can allow zooming out, zooming in, and moving the selfie. Email authors can insert labeled text links and a separately addressed CTA button. The production deployment succeeded. **Not verified:** authenticated event settings, a real phone capture, and a real delivered email.
19. **Vetting rejection feedback** (owner feedback, 2026-10-13): make clear that **Reject…** opens a step and leaves the photo in Waiting until a reason is selected, marking requirements are met, and **Reject photo** is pressed. A live event rejection remains unverified; no production photo was changed.
20. **Return a decided photo to review and correct analysis silently** (camera PR #642, issue #641, merged 2026-10-13 13:37 UTC): event managers can use **Back to vetting** from Gallery for approved photos and from Vetting for approved or rejected photos. The photo returns to Waiting; its existing share link shows only the editable English/Hungarian further-review notice. Email is sent only when public visibility changes. **Update analysis** on an approved photo saves its people marks without changing visibility or emailing. Re-approval reuses the framed composite if the private source was already cleaned up. The full release gate and inventory check passed before push; Vercel deployed successfully. The authenticated preview required a Vercel login, so a browser walkthrough of authenticated event UI was not available. No real-event review or email was run.


### 2. Next required steps, in time order
The owner's step-by-step list is the checklist page `https://claude.ai/artifact/UKEArrRynvGWtArN4He6Nm` (61 steps: T01 to T57 and M1 to M4; it replaces the page of 59 steps, which lives in another of the owner's organisations) and `docs/OWNER_TEST_PLAN.md`; the owner answers by step number. The approver steps T14 to T17, T22 and T33 are written for the one-photo screen, and T56 (the vetting words) and T57 (the counters preview) are new at the end. The capture path, the live giant screen and the approver's screens are **frozen from Wednesday 2026-10-14**: only fixes found in the rehearsal.

**Monday 12 and Tuesday 13 October (owner):**
1. Platform steps T01 to T06: delete the eight unused Vercel variables, the Vercel Node setting, **the Vercel plan and Blob size (T03; it gates the Image safety run)**, the Atlas backups, the ImgBB limits, see that Dependabot alerts are on in savetheworld (switched on by the lead). `CRON_SECRET` (T07) is after the match.
2. Privacy: compare the privacy notice with `docs/PRIVACY_DATA.md` (T08) and decide about the IP addresses and user agents stored with earlier photos (T09, default: remove them after the match).
3. The approver and the rehearsal on a throw-away event (T10 to T20; issue 373, owner tasks 403 to 407), the phone checks (T21 to T33), the look-and-confirm steps (T34 to T41, including the admin notice T37, the hidden pictures T38, the images ZIP T51 and the messmass steps T48 to T50) and **T52, the big-screen look in Safari**. The rehearsal photos are the first real approvals under the image-safety change.
4. **T53 and T54:** read the Image safety counts (read only). **T55:** decide the first run (default: after the match).
5. Answers: START or INDÍTÁS (T42), MTK's Hungarian suggestions by **Tuesday noon** (T43), the welcome-screen backfill (T44, default later), T45 (the 609 B way is already merged; the answer only confirms it), the colour-roles finding for the design-system repository (T47).

**Wednesday 14 to Friday 16 October:** freeze; the rehearsal's fixes only; the run sheet M1 to M4 for the day (journey recording off from the Journey tab within 30 seconds if anything looks wrong; first-day checks, issue 271; the Vercel runtime logs `camera.slideshow_diagnostic` and the `image_copy.*` lines). **Do not** run the welcome-screen backfill, switch the follow-up e-mail on, merge #576 or merge sso #133/#134 before the match. **Do not** scan the QR code or type a name on the real event.

**After the match (from Saturday 2026-10-17), in this order:**
1. Server also refuses the standard required checkboxes (issue 578, owner answer 349): then turn `ENFORCE_STANDARD_REQUIREMENTS` on (the switch is off now, so nothing is refused).
2. The Image safety run, if not done (T55), and the first look at the `imageCopies` of a real approved photo; then try-on R3 (PR 576, issue 579) with the cleanup that goes with it (issue 561: the original-upload route and its claim handling, `ORIGINAL_UPLOAD_ENDPOINT`, `npm run blob:orphans`, the old logo fields and routes, `config/leather-suits.example.json`, the 8 places listed on PR 594), and sso #133/#134 (Next 15.5.27). Only on the owner's go.
3. The welcome-screen backfill for existing events: the dry run first, then the events the owner names (issues 326, 327); the screen-sized pictures backfill of existing photos (#476 S7).
4. `CRON_SECRET` on the Vercel project (issue 529): until then the follow-up e-mail job, the weekly activity log mail and the daily scan for gone pictures answer 403.
5. **Fleet release 12.3.43** (lockstep): everything merged since 12.3.42 is in `RELEASE_NOTES.md` as "Unreleased" (image safety, big screen, admin notices, dependencies, e-mail label, welcome and slideshow work, the wall and bulk publish following the gallery setting, the vetting rework and the `camera_` counters, and camera PR #636); version-only in the other four repos. Keep the current version through the match freeze.
6. The admin kit, the gate and the fail-safe snapshot (issues 415, 418, 421), then the page defaults 3a, 3b, 3f (issues 330, 333, 339), the welcome page composition (issue 412) and the rest of the default slideshow and global defaults (issues 326, 327, 332).
7. Then the I cards and the P cards in Order.

### 3. Not delivered yet, but needed
1. **Needed for legal and privacy:** the server-side enforcement of required checkboxes (578); the privacy notice matching `docs/PRIVACY_DATA.md`; the decision about old IP addresses; the profile across events (purposes A, B and C decided on 2026-10-10 in `docs/PROFILE_PURPOSE_AND_CONSENT_DRAFT.md`, the texts are Dictionary drafts and are shown nowhere, the profile itself, its consent checkbox, the user's page to see, export and delete it, and the 24-month deletion job are **not built**); the AI-training use of annotated photos (`docs/AI_TRAINING_PURPOSE_AND_CONSENT_DRAFT.md`): legal has to confirm that the terms users accept cover it before anything is exported (the owner says they do).
2. **Needed so the service runs by itself:** `CRON_SECRET` (529); the follow-up e-mail's test send with a real address; the push of the `camera_` counters to messmass: the trigger (`scheduleCounterSync`) and the receiving route (messmass PR 481, deployed) are built; the switch is the button on the Messmass tab (`PATCH /api/admin/settings/messmass-counters`, global admins; before it existed the only way was to write the `admin_settings` document by hand). Open: the owner's look at the preview on a real event, and a daily catch-up push (needs `CRON_SECRET`), because messmass's Google Sheets sync replaces the whole `stats` of a sheet-linked event (item 11).
3. **Analytics phase 3 (issue 521):** which QR or poster a visit came from, plays by hour, sign-ins by provider, the fixed decline reasons.
4. **Storage beyond the first fix (issue 509 and owner decision 295):** done: the unframed crop is kept until its ImgBB copy is verified, every copy is recorded, and the card exists. Not done: R2 as the primary store and the media domain, the third copy at another provider, the manifest collection with its retrying queue and nightly verification, the 90-day retention deletion of unframed photos on ImgBB, the original-size picture, and the scheduled scan for gone pictures (needs `CRON_SECRET`). The first run of the card is the owner's decision after reading its count (T53 to T55).
5. **Vetting:** a keyboard way to mark people, an accessibility audit, editing the people of an approved photo (560), a second reviewer on a sample and an "unsure" mark (for the training quality). The rejection reason (442) is built: a required list, issue 628. The new screen has not been looked at on a real phone yet (steps T14 to T17, T22, T33).
6. **Layouts and messages at an event** (epic 444): PR #636 delivers the combined guest selector for available layouts and messages, plus per-page zoom-in, zoom-out, and pan settings. Remaining epic work is S6 to S9 (issues 450 to 453, 331); **a partner URL** (374); and the **library audit leftovers** (393 to 396).
7. **Selfie in the photo window:** the remaining steps (issues 540, 328). PR #636 delivers guest zoom and pan permissions.
8. **Hardening and cleanup found by the dependency work:** Tailwind (35 packages, 227 utility classes still used on the capture path), `axios` and `qrcode` (live capture and QR paths) and the majors (Next 16.4, React 19.3, Mantine 9, mongodb 7, TypeScript 7) wait for after the match with real-output tests; 40 unused source files in messmass need a code review; the images ZIP is built by archiver 8 (look at one real ZIP, T51; an optional node:zlib version was closed unmerged, PR 616).
9. **Testing and hardening:** the fake-camera test harness and a canary rollout (205, 213), the export end-to-end proof (198), image optimizer hosts, SSO hardening, the environment prefix decision, react-hooks rules (193 to 196), the capture module overhaul (203, 207).
10. **Design system:** GDS work packages A and B and the upstream tracker (185 to 187), the owner decisions D1 to D10 (188), the sidebar row height on the deployed admin (184), camera's own tour onto the GDS tour (S22).
11. **In messmass:** issue 430 is fixed and waits for the owner's look at one event (T50); `/admin/project-partners` still writes only the legacy `partner1`/`partner2` (a data-write decision); issue 465 keeps `middleware.ts` to `proxy.ts` and ESLint 10; issue 470 keeps four small decisions (the debug notifications route, an unused admin component, two login-page codes); issue 469 (the Bitly status call on the strict connection) is closed for now; messmass is still on GDS 6.3.0 (a trial of 6.8.0 passes type-check, lint, all tests and the build; the open cost is a visual click-through); sign-in limit 5 per 15 minutes per IP can lock out an office where more than five people sign in. The route for the `camera_` counters is live (item 16 of the done list); known limits, read in the code: the Google Sheets sync (`lib/googleSheets/pullEvents.ts`, cron `30 4 * * *` in `vercel.json`, and the single-event pull in the same file) writes `stats` as the object built from the sheet's columns, so it replaces the whole `stats` of a sheet-linked event and removes `camera_*` there until camera's next push; the hashtag report route `app/api/hashtags/[hashtag]` adds a fixed list of keys and so does not add `camera_*`; the owner said to leave both for now; the other points of the investigation of PR 481 are in messmass `docs/features/features-camera-photo-counters.md`.
12. **Roadmap, later:** the try-on add-on and image.direct (the rebuild from zero is camera#607: it carries over what the closed cards 192, 197, 180 and 506 taught; image.direct 14 to 43; try-on 51, 52), the default event frame backfill (231, 238), the ideabank (323 to 325 are future options: the stage showing the event logo and teams, more kinds of bricks, an event language setting, a Known issues menu, fonts and colours as library items, a garment library, an app icon per event, `public/fff`).

### 4. Rules in force
1. **Merging:** after `Verify` and the full local chain with the real exit code; one `gh pr merge` per command, by the lead; a live guest-path, giant-screen, consent or production-data pull request only after the owner names it in chat (or gives the explicit consent of item 15; on 2026-10-12 the permission system also refused the merge of documentation-only pull requests, 626 and 631, until the owner named them in chat); a red `Vercel` on an otherwise green pull request: check that main's deployments are green, then retrigger once with an empty commit (playbook; messmass PR 482 on 2026-10-12 failed with a TypeError in `next/font`'s Google font loader during the preview build, not in the change, and passed after the retrigger); when a command is refused, stop and tell the owner (`docs/PR_AND_MERGE_PLAYBOOK.md`, CLAUDE.md section 10).
2. **Production data:** no test data into production messmass, no database read with the `.env` credentials from here, live looks are read-only (`curl`, the guest event answer needs `?audience=guest`).
3. **The 19 October runner change:** `ubuntu-latest` starts moving to Ubuntu 26.04 on 2026-10-19. Camera's `Verify` passed on `ubuntu-26.04` on 2026-10-12, so the workflows stay unpinned; the other four repos were not tried (a one-line throwaway pull request each); if a `Verify` fails for the image, pin `runs-on: ubuntu-24.04` until it is understood.
4. **Numbering:** every list and question sent to the owner is numbered from the continuous register; the owner answers by number.

## Status 2026-10-10 (v12.3.41)

- **Version 12.3.41 (fleet release 2026-10-10, owner answer 265):** camera, messmass, fanmass and try-on carry 12.3.41 (savetheworld has since 2026-10-05); everything since 12.3.40 is in `RELEASE_NOTES.md` under "v12.3.41" and the dated "Unreleased" entries below it. Marking the people at vetting is **on for every event and required before a first decision** (issue 542, answers 262 to 264 and 267), and the **camera mode** is a setting on the partner and on the event (issue 547, answer 253); no event has a camera choice stored, so none changed.

- **Public gallery permission (issue [#554](https://github.com/moldovancsaba/camera/issues/554), owner answer 283, replaces camera#429):** a setting, not a rule: the partner has a default (ask or not), the event follows or chooses (the consent page settings in the journey editor); when it asks, one optional unticked checkbox sits above Continue in the reframe step and only a ticked box puts the photo on the wall, kept as versioned evidence (`Submission.publicGalleryConsent`); the server decides from the event's setting. Standard: do not ask, so no event changed. The wording is the Dictionary texts `share.publicGalleryConsent` and `share.publicGalleryConsentHelp`; whoever can edit it validates it (answer 251).

- **Wave 1 of the execution order (2026-10-10; the order is the board's Order column and `docs/EXECUTION_ORDER.md`):**
  - **Analytics phase 1 is live** (issue 521, PRs 567 and 572): the event's Analytics tab and the all-events page `/admin/analytics`, on the data that exists; `docs/ANALYTICS.md` has every figure, its definition and source, and what is not measured (it waits for phase 2: journey recording and the photo IP change, after the match). The counters for messmass are prepared and OFF (setting `admin_settings.messmass-counters`, no caller, no screen, no messmass `photo-stats` route yet); the first real push is the owner's decision. Owner step: look at the Analytics tab of a real event (it needs a login).
  - **Try-on is removed from the camera app** (issue 557, PRs 564, 568, 574, 575 live; the guest-path phase is PR 576, green and held until after the match): `docs/TRYON_REMOVED.md`, the tag `tryon-integration-final`. `/admin/tryon/vetting` is now `/admin/vetting` and the old address and the messmass link redirect; nothing was deleted from the database. **Owner steps:** delete the 8 Vercel variables listed in `docs/TRYON_REMOVED.md` section 3.11 (`CRON_SECRET` stays); decide later about the stored try-on data, files, collections and indexes (section 5).
  - **Outbound timeouts and logs** (issue 178, PR 563) and **long links in e-mails** (issue 382, PR 565) are live. Owner decision pending: keep or drop the messmass login push, from the `messmass.session_push` counts in the runtime logs after a few days (RUNBOOK); the permission calls in `lib/auth/sso-permissions.ts` are still unbounded; the real-phone mail check of 382.
  - **The follow-up e-mail a week after the event is built and dormant** (issue 559, PR 570): no event has it on, and its daily cron (07:00 UTC) and the activity log's weekly cron both answer 403 until `CRON_SECRET` is set on the Vercel project (issue 529, important). To use it: switch it on in an event's or a partner's Emails page (the event needs a date), press "Count what would be sent" in Settings > Emails, then Send now or set `CRON_SECRET`. Owner decisions pending: an unsubscribe, a separate opt-in, the window (day 7 to day 21).
  - **Hungarian for the pages above the event** (issue 352, PR 573) and the closing of the cards the audit found delivered (answer 313).

- **Checkbox settings are live** (issue 558, owner answer 297; PRs 566, 569, 571): every kind of checkbox is shown or not and required or optional, set at the partner, the event and per checkbox; **no setting is stored anywhere, so no live event changed** (proven by tests that run the same inputs through the frozen old logic and the new, golden markup of the guest pages, and 70 + 44 browser checks; a read-only look at the MTK guest answer shows it unchanged). Setting something in the partner or event editor changes the guest pages at once, and "Required" is also enforced by the server. Owner decisions: the server also refusing the standard required checkboxes **after the match** (answer 349, issue 578, one switch `ENFORCE_STANDARD_REQUIREMENTS`, off now); validating the new Dictionary wording (`accept.optional`, `share.publicGalleryConsentRequired`, `share.publicGalleryConsentHelpRequired`, `err.consentRequired`, `err.galleryRequired`; answer 251). Page defaults 3a and 3b are done, 3f has no checkbox (step 2 stays deferred). Known: the partner editor overflows a phone width because of the long option texts of its Camera select (pre-existing).

- **Analytics phase 2 is live** (issue 521, owner answer 346 "now"; PRs 580, 582, 581): anonymous **journey recording** (the capture page, the camera, the share page and the download send small fire-and-forget records; no IP address, user agent, cookie or person; daily counts kept, raw rows 30 days) with the **Journey** tab and the seven journey counters (computed, still off for messmass); and **no IP address and no full user agent is stored with a photo any more** (decision 243; a coarse device class and a browser family instead; nothing stored was deleted). **Kill switch:** the Journey tab ("Switch the recording off", global admins) or `PATCH /api/admin/settings/journey-recording`; recording is ON by default; it takes effect within 30 s without a deploy. A read-only look after the deployment: the MTK guest answer carries `journeyRecording:true` and its journey, consent boxes and gallery setting are unchanged. **Owner steps:** run `npm run db:ensure-indexes` once (the 30-day retention index; the first write also creates it); decide what to do with the IP addresses and user agents of earlier photos (`scripts/count-stored-photo-addresses.ts` counts them, read-only); the privacy notice must match `docs/PRIVACY_DATA.md`; the first real iPhone run of the beacons. **Open:** which QR or poster a visit came from, plays by hour, sign-ins by provider, the fixed decline reasons, the messmass `photo-stats` route and the triggers and switch for the push (the counters stay off until the owner decides).
- **#476 slideshow freeze: complete on main** (the crossfade S4b off until seen, S8b reload every 3 hours, S7 screen pictures with the owner's backfill of 361, no partial index by owner answer 213 a). The function region is iad1 (from `x-vercel-id`; owner reads the Atlas and Blob regions). Caution: every save in the slideshow editor reloads open screens, and the screen reloads itself every 3 hours.

- **Parallel work in worktrees (2026-10-11):** use `npm run sync:main` before the last push; the generated `docs/_audit/*.json` are stable (no timestamp, commit or counts); a worktree under `.claude` is fine for `inventory:check`. The long story of what failed and why (including why `gh pr merge` failed: GitHub's up-to-date rule and the permission system) is `docs/PR_AND_MERGE_PLAYBOOK.md`; the short rules are CLAUDE.md sections 3, 5 and 10. **Open:** sync the scanner patch to messmass, fanmass, try-on and savetheworld as one coordinated change (issue 383 box 2); try-on's route `file` values carry line numbers (still a conflict source there).
- **Dependencies (2026-10-11):** audited and cleaned (`docs/DEPENDENCIES.md`): no production advisory in camera or messmass; owner decisions pending: the Vercel Node setting (issue 182) and the major updates listed there (ESLint 10, Next 16.4, Mantine 9, archiver 8, TypeScript 7), messmass on GDS 6.3.0.

## Standing facts from the older status sections

The status sections of 2026-10-09, 2026-10-06 and 2026-09-28 were moved word for word to `RELEASE_NOTES.md` ("Archive: handover status sections of 2026-09-28, 2026-10-06 and 2026-10-09") on 2026-10-12. Some of their statements are superseded by the sections above; what is still true and needed day to day is here.

- **Production = git `main`.** Every push to `main` deploys project `narimato/04_camera` through the Vercel Git integration, and Vercel does not wait for GitHub Actions. The protection on `main` (a pull request and a passing `Verify`, for admins too, no force-push) is what keeps a red commit out. Steps and post-deploy checks: `RUNBOOK.md`.
- **Firewall:** the rate-limit rule `fan-upload-flood-ceiling` (100 `POST /api/submissions` a minute per IP) lives in Vercel, not in git; the table and the command that recreates it are in `RUNBOOK.md` "Rate limits".
- **Logins:** messmass and camera keep separate logins (owner decision 2026-09-30). A messmass login mints no camera session, so the 403 from `POST /api/internal/messmass/sso-session` is expected. A `CAMERA_` environment prefix is an open owner decision (camera#195).
- **Dependabot:** "0 open alerts" has been wrong before (axios 1.18.1 sat inside twelve advisories and Dependabot raised none, camera#177), so run `npm audit --omit=dev` as well. Since 2026-10-12 camera has no advisory (`docs/DEPENDENCIES.md`).
- **Design system:** GDS 6.8.0, installed from the vendored tarballs `vendor/gds/*.tgz` (`file:` specs in `package.json`), no registry token needed. The `light-dark()` role-token finding is still to be reported to the design-system repository (T47 asks the owner); admin code uses `--mantine-*` tokens (`CLAUDE.md` section 5, `gds_fix_handover.md`).
- **Licence:** MIT (`LICENSE`, camera#176).

## Open items

Each item has a board issue; see the board for current status.

- **Vercel Node setting** (camera#182). Project `04_camera` is set to Node 22.x;
  builds run on 24 because `package.json` `engines.node` (`>=24.0.0 <25.0.0`)
  overrides it. Set the dashboard to 24.x.
- **Secret scanning settings (owner)** (camera#182). Non-provider patterns and
  validity checks are off for this public repo (Settings > Code security). The CI
  gitleaks step covers the working tree only, not history.
- **`CameraCapture` `autoStart` unreliable under `next dev`** (FRONT-008, camera#191) —
  found, not fixed. A `useRef` double-invoke guard survives React StrictMode's
  dev-only mount→cleanup→remount cycle, but the `setTimeout(startCamera, 0)`
  it guards does not, so the first mount's cleanup cancels the pending timer
  and the real mount sees the ref already `true` and returns early —
  `autoStart` never fires under `next dev`. Not yet verified whether this
  reproduces in a production build. Likely fix: don't gate the timer's
  *scheduling* on a ref that survives remounts.
- **partner edit page** — still raw `FormSection` + inputs
  (`app/admin/partners/[id]/edit/page.tsx`), unlike its migrated `new`
  counterpart (`AdminCrudForm`). Covered by GDS work package A (camera#185,
  handover PRs 5 and 6). (The try-on garment edit page that was listed with it is gone, issue 557.)
- Two `react-hooks` advisory ESLint rules (`set-state-in-effect`,
  `preserve-manual-memoization`) still off in `eslint.config.mjs:78-79` —
  revisit under a React Compiler adoption (camera#194).

Older follow-ups from the 2026-08-17 handover:
- GDS `AdminResourceCard`/`MediaPreviewCard` workarounds. Re-checked 2026-10-06
  against the installed 6.3.0 (not measured again at 6.8.0): the forced "edit" label and the double-wrapped
  `Badge` are still present (upstream `sovereignsquad/general-design-system#755`,
  tracked in camera#187); the missing "omit the media block" option was fixed
  upstream in 3.10.0 (`hideWhenNoMedia`). Details:
  `docs/GDS_CAMERA_ADOPTION.md`.
- The E2E export suite (#84, closed 2026-07-08) should be run green against a
  MongoDB-backed environment before trusting that closure (camera#198).

## Branching

Single long-lived branch `main` (production), plus short-lived per-task branches
(`feature/*`, `fix/*`, `chore/*`, `dependabot/*`, …). There is no
`dev`/`preview` branch. Policy and current practice:
[docs/BRANCHING.md](docs/BRANCHING.md).

## Docs map

`README.md` · `ARCHITECTURE.md` · `TECH_STACK.md` · `RUNBOOK.md` · `RELEASE_NOTES.md` ·
`TASKLIST.md` · `ROADMAP.md` · `gds_fix_handover.md` · `docs/*` (index: `docs/DOCUMENTATION.md`). Project board: [#24](https://github.com/users/moldovancsaba/projects/24).
