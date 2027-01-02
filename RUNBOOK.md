# Operations Runbook

> **Try-on is removed from operations (issue 557).** It is switched off on every event, its worker is stopped and its cron is gone, and the integration is deleted from this app (admin, server side and guest path). Where a section below still mentions a held, queued or derived try-on, it describes what the old code did and nothing that can happen on a live event. What existed and how to read the old code: [docs/TRYON_REMOVED.md](docs/TRYON_REMOVED.md) and git tag `tryon-integration-final`.

## Branching model

Single long-lived branch `main` (production), plus short-lived per-task branches
(`feature/*`, `fix/*`, `chore/*`, `dependabot/*`, …) merged in and then
deleted; no `dev`/`preview` branch exists. Every push to `main` builds a production
deployment, and Vercel promotes it only after GitHub's `Verify` check is green
(Deployment Checks, since 2026-12-02). The owner's order of 2026-11-30 is no pull
requests: the full local gate (`npm run inventory:check`, `TZ=UTC npm run release:check`)
runs before a push straight to `main`. See the policy in
[docs/BRANCHING.md](docs/BRANCHING.md).

## Visual asset inheritance and experience defaults

The Global → Partner → Event catalog and experience-template system is described in [docs/VISUAL_ASSET_HIERARCHY.md](docs/VISUAL_ASSET_HIERARCHY.md). New partners use the version-2 catalog contract and new events inherit it. Existing partners are intentionally not migrated automatically.

To enable a legacy partner, open its Frames, Logos or Images library and use **Enable inherited catalog**. The server derives local hide references from the current catalog before it enables version 2, preserving the existing visible set. Verify all three libraries and the event's existing assignments after the save. This is an explicit partner-level opt-in; do not bulk-enable production partners from a migration script without a read-only inventory, dry run, backup and reviewed report.

Parent asset changes take effect immediately for descendants that still follow that parent. If an asset becomes unavailable, descendants cannot override that restriction; re-share or reactivate it at its owner to restore availability. Hiding an asset at a child changes only that child's catalog and never deletes media or existing assignments.

Global slideshow versions are managed from Global → Content → Global Slideshows; Partner versions are managed from the partner's Content → Partner Slideshows. Each level has one selected default. A partner may follow Global or select one of its own versions. An event receives the selected Partner version, falling back to Global, until it selects an event-owned slideshow; use **Use parent default** to explicitly apply the current parent configuration to an existing event player. The event's photos, tracked QR target, player record, and runtime URL remain event-owned. Parent edits refresh only inheriting events; event overrides are preserved. See [PARTNER_CONTENT_DEFAULTS.md](docs/PARTNER_CONTENT_DEFAULTS.md).

Deleting an asset is a two-pass operation. A 409 means Camera found references and has not deleted the catalog row or media file. Use the conflict panel's links to open each named partner/event setting, remove the reference, select a replacement, or upload a saved copy at its new owner level. Return to the original asset page, refresh the usage list, and retry Delete. The server repeats the scan at deletion time; do not manually edit MongoDB references to bypass the guard. If the list says it has more than 500 uses, resolve all pages before retrying. If a known field is missing from the list, keep the asset and report the field/path so the scanner can be updated.

The issue #753 legacy-data inventory is report-only. Provide `CAMERA_VISUAL_ASSET_MIGRATION_READONLY_URI` and `CAMERA_VISUAL_ASSET_MIGRATION_DB` from a dedicated read-only account in the execution environment; do not use or copy production write credentials. Run `npm run visual-assets:legacy-inventory` and securely retain its output. Optional `--output=/secure/path/report.json` writes a new file and refuses to overwrite one. The command caps the snapshot at 50,000 projected documents / 64 MiB / four minutes, with a 30-second server execution limit per query, and exits safely if it exceeds a bound. Exit `2` means unresolved data that needs review; exit `1` means the inventory could not be completed. The report includes no raw image URLs or contact data.

This inventory does not modify MongoDB and does not prove rendered-event parity. No production run has been performed. Do not apply field normalization or enable legacy partners based only on `equivalent-by-contract`; require the reviewed inventory, a verified backup, representative before/after rendered output comparison, and a separately reviewed bounded apply and rollback procedure first. Full scope and report interpretation are in [Visual assets and experience defaults](docs/VISUAL_ASSET_HIERARCHY.md#legacy-inventory-gate-issue-753).

User journeys are managed from Global Settings → **Global User Journey**, Partner → **Partner User Journey**, and Event → **Event User Journey**. Each level starts with a list of its owned named versions and can select exactly one active default; a child either uses its own selected version or follows the current parent default. Resolution replaces the whole flow and never overlays fields: EUJ → PUJ → GUJ. Creating a version only adds it to the list; selecting it is a separate action. All owned versions at all levels use the same page editor and the current level’s shared visual-resource pickers. At desktop width, page settings sit beside a safe live preview that updates from the unsaved draft and can be switched between mobile, tablet, and desktop sizes; at narrower widths they stack. The preview reuses guest renderers for regular screens and shows action-heavy camera/upload/session steps as placeholders. It is inert and never submits, records consent, navigates, or opens the camera. Use the event capture URL for an end-to-end check. A Partner or Event must use **Customize inherited journey** to create and select a child-owned version before changing inherited content; it cannot modify a parent version. Editing a selected parent version immediately changes the flow for descendants that still follow it; descendants with their own selection stay unchanged. Event selection controls the flow at the existing capture URL, short link and QR codes without changing their addresses. New partners and events inherit. Existing events with saved legacy pages keep them until an editor snapshots those pages into a named EUJ; the editor must do this before selecting inheritance. Event presentation, branding, frames and media remain event-owned. Selected versions cannot be deleted; change all references first. Journey resolution is read-time and has no job queue or external service. See [docs/GLOBAL_DEFAULT_JOURNEY.md](docs/GLOBAL_DEFAULT_JOURNEY.md) and [docs/JOURNEY_EDITOR_PREVIEW.md](docs/JOURNEY_EDITOR_PREVIEW.md).

### Uploading an event frame with its printed message

On Event → Frames, enter the **chooser name** (the label users see when choosing a frame) separately from the optional **printed message**. Choose no message, select one of the event's existing messages, or add a new event message in the upload form. The upload assigns the frame to that event and associates the selected/new message with its text area; new text uses the lower-center area and can be repositioned with **Message area** after upload. This upload does not enable generated-frame output. If the event has not opted in, the page reports that the message is saved and linked and the editor can later click **Generate default frame**. If generation is already enabled, Camera redraws the dependent message images as part of the upload. A failed link/generation is shown beside the upload; the uploaded frame remains assigned, so return to its message settings and finish the association rather than uploading a duplicate. A concurrent edit that exhausts the bounded retry returns a conflict; reload the event's Frames page and retry the association. Global and Partner frame uploads are reusable assets and do not create event-specific wording.

For release, run `npm run db:ensure-indexes` through the normal approved database-index procedure to create the unique experience-template key. Do not run production migrations, change production defaults, or bulk-opt-in partners as part of a code-only deployment. Verify authorization, template selection, known library asset scope checks, guest response stripping, and keyboard/screen-reader states before opening the change for merge review.

## Finding every event for a partner

The partner overview shows the total event count and a compact preview of its 10 most recently created events. Use **Open Events** to open the Events inventory scoped by the partner's stable ID. The inventory shows 50 matching events per page; use the page links to continue through the full set. Event name/location search remains scoped to that partner, and the partner/search filter chips can be removed independently. The **Clear** action returns to the unfiltered Events inventory. Partner-scoped users continue to see only events covered by their active assignments. The overview count and partner-delete guard use the complete count, not the preview size. See [Partner event inventory](docs/PARTNER_EVENT_INVENTORY.md).

## Activating or deactivating an event

Global admins and partner event managers can use the eye button on an event card, in a partner's event list, or in the event workspace. A green open eye means the event is active; a red closed eye means it is inactive. The control saves through the authenticated `PATCH /api/events/[eventId]` route and refreshes the current view. If the request fails, the status remains as it was and the UI displays an error so the manager can retry. Viewers see the same status as a read-only icon. Inactive events remain in the Events inventory to allow reactivation. Their public event-specific URLs redirect to the event's Greatest Selfies page; see [Tracked short links — inactive events](docs/SHORT_LINKS.md#inactive-events). No photo or event asset is removed by this switch.

## Restoring a deleted event or partner

Deleting moves the record to `events_deleted` / `partners_deleted`; its photos, slideshows and links are never touched. A global admin finds it under **Deleted events** at the bottom of Events (or **Deleted partners** under Partners) and presses **Restore**: it comes back exactly as it was, active when it was active. Restoring is refused, with nothing changed, when the event's partner is deleted (restore the partner first) or when another record has taken its short address or messmass link. An event deleted here that messmass sends again stays deleted (`events.provision_matched_deleted` in the log). Records deleted before 2026-12-30 cannot be restored. Nothing empties the archive.

## Deploying to production

Production deploys from git: every push to `main` builds and promotes
`narimato/04_camera` via the Vercel Git integration (verified 2026-09-28:
production = `origin/main`). Vercel does not wait for GitHub Actions — run
`npm run inventory:check && npm run release:check` before pushing.
`npx vercel@latest --prod` is for manual redeploy/rollback only.

The canonical public domains are `camera.messmass.com` and `go.messmass.com`.
Newly generated e-mail, capture, share, landing-page and slideshow links use
those domains even if the app is reached through a legacy Camera hostname.
`camera.doneisbetter.com` may remain attached temporarily for older links, but
it is no longer emitted by public-link code. Do not retire the Done Is Better
DNS zone as part of this change: `sso.doneisbetter.com` is still the shared live
identity provider for the app fleet. `fff.messmass.com` was detached on
2026-09-30.

`main` has a GitHub branch protection rule that blocks force-pushes and deletion,
enforced for admins. It no longer requires a pull request (owner, 2026-11-30: push
straight to `main` after the full local gate).

**Production gate (P0-02, camera issue 809, since 2026-12-02):** Vercel project
`04_camera` has a Deployment Check on the GitHub check named `Verify`
(`.github/workflows/ci.yml`, job `verify`). A production deployment built from a
`main` commit is promoted only when that commit's `Verify` is green; a red,
cancelled or skipped `Verify` leaves camera.messmass.com and go.messmass.com on the
previous deployment. The check matches the job's display name, so renaming the
job blocks every promotion. Rollback: remove the check in Vercel, project
`04_camera` -> Settings -> Build and Deployment -> Deployment Checks.

### Verify after deploy

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://camera.messmass.com/            # expect 200
curl -s -o /dev/null -w "%{http_code}\n" https://camera.messmass.com/admin/events # expect 307 -> /admin/login
curl -s -o /dev/null -w "%{http_code}\n" https://go.messmass.com/admin/events     # expect 307 -> /admin/login
npx vercel@latest api "/v6/deployments?app=04_camera&target=production&state=READY&limit=1" --scope narimato
# -> deployments[0].meta.githubCommitSha must equal `git rev-parse origin/main`
```

Admin pages require SSO and, on both domains, 307-redirect to `/admin/login`
when unauthenticated (`proxy.ts` gate; `/admin/login` then decides how to reach
SSO) — that redirect (not a 500 / "Oops") is the healthy signal.

## Local production-parity check

To reproduce production behavior locally (catches RSC/render crashes that
`next dev` masks):

```bash
npm run build
ALLOW_DANGEROUS_DEV_ROUTES=true PORT=3001 npm start
# dev-login bypass (local/staging only):
# /api/auth/dev-login?role=admin&access=true&email=you@local&redirectTo=/admin
```

## Health checks (any environment)

```bash
npm run type-check                  # tsc --noEmit
npm run lint
npm run build
npm run verify:production-guards    # dev-login/e2e routes blocked in production
npm audit
```

GitHub Dependabot showed 0 open alerts on 2026-09-29 (`gh api
repos/moldovancsaba/camera/dependabot/alerts?state=open`): v12.3.38 (`201a4d4`)
updated `sharp`, `next`, the `postcss` override and the transitive packages, and
superseded the open Dependabot PRs.

CI (`.github/workflows/ci.yml`, job `Verify`) also runs a gitleaks secret scan of
the working tree before installing anything (since v12.3.39). A finding fails the
job and uploads a redacted `gitleaks-report` artifact. A false positive is
allowlisted by exact value (an anchored regex under `regexes`) in
`.gitleaks.toml`, with the reason written next to it; never by path, because a
path entry stops scanning that whole file.

## Rate limits (Vercel Firewall, configured outside the repo)

Camera's in-app limiter (`lib/api/rateLimiter.ts`, `RATE_LIMITS`) counts in each
serverless instance's own memory, because `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` are not set in production. A burst test on 2026-09-30
showed the effect: 130 requests to `POST /api/submissions` (limit 10 a minute)
got 67 answers from the app and 33 from the in-app limiter, so about ten times
more than intended passed. The real ceiling is a Vercel Firewall rule:

| Rule | Matches | Limit | Notes |
|---|---|---|---|
| `fan-upload-flood-ceiling` | `POST /api/submissions` (exact path, so the owner-checked `PATCH`/`DELETE` on one submission are not counted) | 100 requests per 60 s per IP, fixed window | Throttles only while over the limit, no lockout. The blocked response is a 429 with `x-vercel-mitigated: deny`, sent before any camera code runs. |

- **Why 100.** Fans at a stadium share Wi-Fi and carrier NAT addresses, so one IP
  can legitimately carry many guests. The number is a flood ceiling, not a
  per-user quota. The in-app limiter stays as a second layer.
- **Inspect.** `npx --yes vercel@latest firewall rules list --project 04_camera --scope narimato`
  and `... firewall overview` (traffic by action, busiest rules).
- **Tune or disable.** Changes are staged as a draft and only go live on
  publish: `firewall rules edit fan-upload-flood-ceiling ...` (or
  `firewall rules disable fan-upload-flood-ceiling`), review with
  `firewall diff`, then `firewall publish`; `firewall discard` throws the draft
  away. If guests report upload errors at a live event, raise the limit or
  disable the rule first, then look at `firewall overview`.
- **Not in git.** This configuration lives in the Vercel project, like the
  environment variables, so it is not restored by a redeploy. Recreate it with the
  command in `HANDOVER.md` ("Firewall") if the project is ever rebuilt.
- **Upstash.** Distributed in-app limits need the two Upstash variables above
  (`.env.example`). Not planned; if it is ever enabled, retune `RATE_LIMITS.UPLOAD`
  first, because per-IP limits that start counting globally would tighten and
  could throttle fans who share an IP.

## How the photo is taken, and what is kept (camera#257)

It works the same way for every camera (owner decision 2026-10-06): the largest still the camera can take, at the moment
of the shutter, then the guest zooms and pans anywhere in it. Pressing "Continue" confirms the framing and submits the photo through the established `/api/submissions` upload with visible progress. The flow advances only after that upload succeeds; a failure leaves the confirmed photo in place for retry. Any configured post-photo pages follow the upload, including same-tab SSO. A submission received without an authenticated account is marked `NO USER` for later review. The separate "Love it" screen is gone (camera#344).

- **Every touch device** (iPhone, iPad, Android phones and tablets, any browser): the device's own camera app, through a file
  input with `capture`. The page has one "Take photo" button; the camera app opens on the front camera and the user changes between all
  the cameras in it (the second "Use the back camera" button was removed, owner 2026-10-09). The photo is used
  as the camera gave it (an iPhone Air front camera: 18 MP, 4896 x 3672) with its EXIF orientation applied, not re-encoded;
  only a photo above 40 MP is scaled down once. There is no live view inside the page on these devices; the frame's boxes
  show in the reframe step. The camera app may add its own "Use photo" tap.
- **A desktop webcam** (no camera app exists): the live view, where the shutter takes a real photo
  (`ImageCapture.takePhoto`, Chrome and Edge) at the largest size the camera offers (at most 40 MP), and uses the video frame
  when the photo fails, takes more than 7 s, or has another shape than the live view. Safari and Firefox on a desktop have no
  `takePhoto`: the video frame, the most they can give.
- **Back to the old capture:** add `?capture=frame` to the capture link (live view and video frame on every device);
  `?capture=still` and `?capture=system` force the other two methods for testing.
- **The four front-camera views (issue 525; owner 2026-10-09, four screenshots of the iPhone's Camera app):** the newest iPhones' front camera has a square sensor and the Camera app offers **portrait or landscape** and **wide or tight**; the device's own camera that a file input opens shows only the portrait ones, and Safari gives a page no control over those modes (they are native camera features). So the page can offer the views itself on its **live view**: `?views=1` on the capture link turns the live view on (instead of the device's camera app) with two choices at the top: **Portrait | Landscape** and **Wide | Tight** (Hungarian: Álló | Fekvő, Széles | Közeli). **A press always changes the view.** The camera is asked for the shape once (**Landscape** 1920 x 1440, **Portrait** 1440 x 1920); if the picture that comes back has another shape, the page cuts the middle of it to the shape chosen (3:4 or 4:3) and does not ask again (the owner's iPhone 2026-10-09 gave the same landscape 4:3 picture for both, so the two buttons showed no difference, and each press restarted the camera twice); **Tight** keeps the middle 70 % of what is left (the phone's own zoom is not available to a page on every phone). What is shown is exactly what the shutter keeps. A line under the view says what the phone gave and what was asked (`1920×1440 (asked 1440×1920) · this phone keeps its own shape: cut to the view`) so a screenshot is enough to tell a phone's behaviour. **The live stream is the raw sensor stream**: in low light it is darker than the Camera app's picture, which the Camera app processes; a page cannot ask for that. The reframe step afterwards works as always. **It is a setting now (issue 547, owner 2026-10-10, answers 253 and 272): a selector on the partner (**Camera of the events**) and on the event (**Camera**, with Same as the partner), with four ways: *Automatic* (the standard: the phone's own camera app on phones, the live camera on computers), *The live camera with view buttons*, *The live camera, a real photo from the camera's sensor* (`still`) and *The live camera, the picture as shown on the screen* (`frame`, the older way and the way back).** The event's own choice wins, else its partner's, else automatic (`lib/camera/mode.ts`, `effectiveCameraMode` in the guest event answer); nothing is stored for any event today, so **no event changes until somebody chooses**. `?views=1` and `?capture=system|still|frame` on the capture link still win over the setting, for a try on one phone. Code: `lib/camera/view.ts`, `components/camera/CameraCapture.tsx` (`viewControls`), `captureFullFrame` (crop).
- **Diagnostics:** the `capture` record has `method` (`system`, `still`, `frame`), `nativeWidth` / `nativeHeight` (the
  photo's own size), `outputWidth` / `outputHeight` and `stillFellBack`. Use `?cameraTest=<label>` on a phone test.
- **If a phone's photo cannot be opened** (a format the browser cannot decode) the guest sees "We could not open the photo.
  Please take it again." and stays on the camera step.

## Marketing opt-in consent

The optional marketing checkbox is controlled with the other consent settings at the partner level and the event's Pages of the user journey editor. It offers only **Shown, optional** or **Not shown**; there is no required mode. By default, the default consent page includes the opt-in. When the consent page is merged into Who-are-you, the marketing checkbox appears separately below the legal acceptance. Leaving it unticked never blocks login or Continue. Check the submission's `consents` array for a `kind: "marketing"` record: `accepted: true` is opt-in, while `accepted: false` with `required: false` is a shown, declined opt-in. The record keeps the exact wording and answer time; the default Hungarian wording is `Nyitott vagyok klub és szurkolói fotó marketing kommunikációra.`

## Full-frame originals (three-provider backup)

After the guest confirms the crop, the browser uploads the unframed, full-camera JPEG to Vercel Blob at the stable path `originals/<eventId>/<captureId>.jpg`. Vercel Blob is the first landing copy, not the completed save. Its signed completion callback reads the Blob back and synchronously creates byte-identical, verified copies in the private Cloudflare R2 bucket and ImgBB. `POST /api/submissions` attaches the original only after all three providers report the expected bytes. The composed submission remains on its existing path. A storage failure returns a retryable error and leaves the capture on screen; it does not acknowledge a saved photo with a missing original backup.

**A stored original is never overwritten (P0-27, 2026-12-02).** Upload tokens set `allowOverwrite: false`, and `POST /api/uploads/original` answers 409 ("This photo was already saved. Please take the photo again.") without a token when the capture id already has a submission or an original asset past `ready` (`verified`, `attached`, `replicating`, cleanup states; `lib/submissions/original-capture-id.ts`), before any write. A browser retry reuses the stable path only until the object exists; on Blob's "already exists" or the 409 the capture page takes one new capture id (`lib/capture/original-upload.ts`) and an orphan left by the first id is removed by the 24-hour purge. Refusals log `uploads.original_capture_taken` with the last 8 characters of the event id; a spike means someone is probing share ids.

**Serving rule:** ImgBB is backup storage only. Never use an ImgBB URL as an image source in Camera or return it for production display. The Content Security Policy blocks ImgBB image requests; guest theme/logo resolution and frame-logo fetching also reject ImgBB. Fanmass review uses a first-party Blob copy and displays an unavailable state if that copy is missing. ImgBB URLs remain server-side for backup verification, copy repair, and deletion. Current photo R2 copies are private backups; do not treat their object keys as public CDN URLs. Legacy records that contain only ImgBB URLs require migration to a serving host before their pictures can be displayed.

- **Configuration:** server-side `BLOB_READ_WRITE_TOKEN`, `IMGBB_API_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PRIVATE_BUCKET=camera-photo-backups`, `R2_JURISDICTION=eu`, `MONGODB_URI`, `MONGODB_DB`, and `CRON_SECRET`. The three provider keys are never exposed to browser code. Missing/invalid R2 or ImgBB configuration makes original upload fail closed. Configure the same storage variables in Vercel Production and Preview before enabling capture there.
- **Provider records:** `submissions.imageCopies` stores verified `original` entries for Blob, R2 (private object key), and ImgBB (public URL and deletion link); `camera_original_assets` is the retry/cleanup manifest, keyed by the stable capture ObjectId. The delete link and R2 key are operational secrets and are removed from browser-facing submission responses. `npm run db:ensure-indexes` creates the manifest query indexes before rollout.
- **Retries:** browser retries reuse the same capture id and Blob path. The signed callback uses a Mongo lease to prevent duplicate mirrors; stale leases can be claimed after 150 seconds. R2 uses a deterministic content-addressed object key. Both secondary copies are read back and compared by byte count and SHA-256 before the callback succeeds. A partial secondary copy is rolled back; rollback failures are recorded for cleanup and surfaced in sanitized logs.
- **Retry of failed pushes to messmass (register 545):** `/api/internal/messmass-sync-retry` is called every 15 minutes with `CRON_SECRET`. It re-runs the counter and tracked-link sync for events marked `counterSync.retryPending` or `shortLinkSync.retryPending` (up to 20 per run) and answers with how many events it tried and each result. An event that keeps failing is tried again every run; look for `messmass.photo_stats_push` or the link push in the logs.
- **Unsubmitted capture cleanup:** `/api/internal/purge-original-assets` is called every 15 minutes with `CRON_SECRET`. Partial secondary copies are retried for cleanup after 15 minutes while Blob remains available for a guest retry. At 24 hours, an unattached original is removed from ImgBB, R2, and Blob. If a submission was committed but the attachment update was interrupted, the job detects the submission and marks its manifest attached instead of deleting it. Cleanup failures are retried every 15 minutes and logged as `original_asset.cleanup_failed`.
- **Submitted photo deletion and erasure:** the normal submission deletion and privacy media-erasure paths delete recorded Blob, R2, and ImgBB copies. A failed provider delete keeps the submission/erasure task retryable; provider keys and ImgBB deletion links remain encrypted or server-only.
- **Limits and privacy:** ImgBB is a public third-party host, so anyone holding its image URL may view the original and ImgBB may remove it. R2 is private. Vercel Blob's original URL is an unguessable URL on the Blob public host; it is not an access-controlled private object. The product's consent/privacy language must describe retention and the wider original image. The 15 MB JPEG cap is enforced before storage.
- **Operational check:** after rollout, take a consented test capture, confirm a `camera_original_assets` row reaches `attached` with three `verified` entries and the same byte count, verify the R2 object is private, then delete the test submission and confirm all three copies are absent. Do not print the ImgBB delete URL, R2 key secret, or provider credentials in logs/chat.

## Installing the capture flow as an app (camera#222)

Each event installs as its own app: `GET /capture/<eventId>/manifest.webmanifest` (public, built by
`lib/pwa/event-manifest.ts`) names the app after the event, opens at `/capture/<eventId>?source=pwa`, stays in
that event's scope, takes the event's brand colour as the status-bar colour, runs `standalone` and allows
**both orientations** (`orientation: any`). The event layout links it and adds the iOS web-app tags and
`viewport-fit=cover`; full-screen shells pad themselves with the safe-area insets (`.app-safe-area`).

- **Install:** iPhone/iPad Safari: Share, Add to Home Screen. Android Chrome: the install prompt or menu, after
  a few seconds of use. Desktop Chrome/Edge: the install icon in the address bar.
- **Check an event's manifest:** `curl -s https://<host>/capture/<eventMongoId>/manifest.webmanifest` should return
  JSON with that event's name; an unknown or malformed id is a 404. Chrome DevTools, Application, Manifest shows the
  parse and installability result.
- **No service worker, so no offline mode,** on purpose: capture and upload need the network, and a stale cache
  on a fast-moving app is a bigger risk than the benefit. Chrome does not require one to install.
- **Icons** are `public/pwa/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, generated from `app/icon.png`
  (200x200), so the 512 versions are enlarged. Drop in a 512x512 original under the same names to sharpen them
  (the files are cached for a year, so use new file names and update `PWA_ICONS`).
- **Limits to know:** the share page (`/share/<id>`) and the SSO login are outside the app's scope, so they open in
  the system's in-app browser sheet; the Android back gesture leaves the app from any step (steps are not history
  entries); the manifest is cached for 5 minutes at the edge, so a rename reaches installed apps shortly after.
- **GDS:** `getGdsWebAppManifest` cannot be imported by a Next route handler (it fails `next build`, see
  camera#225), so the same shape is built locally and a unit test compares it with the GDS generator.

## Deleting a submission (camera#211)

`DELETE /api/submissions/[submissionId]` (the owner or an admin) deletes the stored files first and
the database record second. (A stored try-on result is refused with 409: the data of the removed try-on integration is kept as it is.)

- **What is deleted:** every file of the submission in this project's own Blob store: the composite
  (`imageUrl`/`finalImageUrl`), the full-frame original (`originalImageUrl`), the preview, and the
  source photo an old try-on request stored. A URL on any other host is never touched. A file another submission still points at is
  kept and counted as `keptShared`.
- **If a file cannot be deleted:** the answer is 502 and the record stays, so the same request can be
  repeated (deleting a file that is already gone is not an error). A failure is logged as
  `Submission <id>: deleting N stored file(s) failed`. The record is never removed while a file it
  names may still be online.
- **imgbb mirror:** the stored delete link is requested (only `ibb.co` / `imgbb.com` links are ever
  called) and `files.imgbbFailed` reports a failed request, but it never blocks the delete.
  **Not verified:** whether imgbb deletes on that request, because no imgbb key was available when this
  was built. Check once with a real mirrored submission: delete it, then open its `i.ibb.co` URL.
  The mirror is only written when `IMGBB_API_KEY` is set.
- **Not covered:** a stored try-on result derived from a deleted submission stays, and so do the try-on job records with their (now dead) URLs;
  deleting an event leaves its submissions and their files; event and partner "remove" only hide a
  submission, so it keeps its files by design (restorable).
- **Orphans from before this change:** `npm run blob:orphans` (needs `MONGODB_URI`, `MONGODB_DB`,
  `BLOB_READ_WRITE_TOKEN` from `vercel env pull`) lists Blob files no document refers to, split by
  folder, and holds back files under 24 hours old as possible uploads in flight. It only reports.
  Decision for the owner: delete the orphans older than a retention period once the list is reviewed.

### Proposed wording for the privacy text (needs owner or counsel sign-off)

The privacy policy and the consent pages are written per landing page and event (database content, not
code), so the wording below is for the owner to paste where it fits; nothing here changes live text.

- "We store the full, uncropped camera image next to the framed photo. It shows everything the camera
  saw, including people and places around you. We use it only to produce your photo and never publish it."
- "We also record, without any personal data, whether your camera worked (browser, device type, camera
  settings) to fix capture problems."
- "You can delete your photo at any time. Deleting it removes the framed photo and the full camera
  image from our storage. [Retention: state how long photos are kept after the event, for example
  N months, then deleted.]"

## Generated default frame (camera#231)

Generated default frames are optional and off by default (plan: `docs/DEFAULT_FRAME_PLAN.md`). An event uses one only after a manager generates it from Event → Frames and only while no active complete event frame supersedes it. This section covers
what is built so far, the data (`events.frameDesign`, camera#234); the renderer, the capture flow, the editor
panel and the backfill follow (camera#235 to #238).

- **Snapshot:** taken from messmass `GET /api/integrations/camera/events/[id]/frame-context` only when a manager clicks
  **Generate default frame** on `/admin/events/[id]/frames` (which calls
  `POST /api/admin/events/[id]/frame-design/refresh`). Provisioning from Camera, Messmass or SaveTheWorld does not
  snapshot or draw a generated frame. There is no automatic follow of messmass changes.
- **Failure behaviour:** a slow, failing or unconfigured messmass never blocks provisioning. A refresh that gets no
  usable answer keeps the previous snapshot and answers `messmassUnavailable: true`; an event with no snapshot yet
  gets the fallback built from camera's own name and partner logo, no teams, and the system theme (Inter, light
  colours), `source: camera`. A later refresh replaces the fallback with the messmass data. A refresh/generation
  failure leaves `generatedFrameEnabled` off, so partial data cannot activate a frame.
- **`changed`:** a refresh reports `changed: true` only when something drawn differs (names, partner logo, font,
  colours); fetching the same data again is not a change.
- **Messages:** `GET` and `PUT /api/admin/events/[id]/frame-design`. At most 10, 80 characters each, placeholders
  `{partner1}` and `{partner2}` only (the two sides the frame shows: home team and visitor, or the two sides of a pairing in the event name, camera#248); `{ reset: true }` restores the five default messages.
  The default list follows the code until an event edits it.
- **Checks:** `GET /api/admin/events/<id>/frame-design` as an admin shows the snapshot; `source` tells whether it
  came from messmass; `context.style.resolvedFrom` tells which messmass level the theme came from.
- **Images (camera#235):** one transparent 1920x1080 PNG per usable message, drawn on the server
  (`lib/frame/render.ts`, `@napi-rs/canvas`) and stored in Vercel Blob under `frames/generated/<eventId>/<key>.png`;
  `frameDesign.variants[]` keeps each image's URL, message, layer boxes (for the live-view territories), font and logo
  state. They are generated after the explicit Generate default frame action and after the message list is saved
  (a `502` means the snapshot or the list is saved but the images are not: repeat the request, it is safe).
  A message whose `{partner1}` / `{partner2}` cannot be filled is skipped; with no usable message there is one image
  without a message layer.
- **Reuse:** an image is redrawn only when something that decides it changed (what is drawn, the message, the font
  actually used, the drawing code `FRAME_RENDER_VERSION`). An image made while the logo could not be fetched
  (`logo: failed`) or a custom font could not be fetched (`font.retry`) is redrawn at the next generation.
- **The event emoji as the logo (camera#274):** a partner with no logo gets the first emoji of the event title in the logo spot (see the
  plan, decision 17). Images drawn with an older drawing code are drawn again by "Redraw the older images" on `/admin/frames/generated`
  (dry run first; it only touches images, never the snapshot).
- **Maintenance of explicitly enabled events (camera#238):** `/admin/frames/generated` (Settings → Service,
  global admin only), API `POST /api/admin/frame-backfill`. The tool never enables events. It skips every event without
  `generatedFrameEnabled: true`, including legacy records, and only checks enabled events that have no active frame of
  their own. It can be repeated and continued. Order:
  1. On one event, open Event → Frames and click **Generate default frame**. Confirm the variants and capture behavior.
  2. **Dry run**, with the messmass check on. It writes and draws nothing; it reports opted-out events separately. The messmass check asks messmass once per linked
     event (read-only, up to 40 s). Read the counts: events with an own frame, with images, to do (linked, native,
     inactive, with a snapshot but no images), native events without a partner logo, and from messmass how many will
     have a logo, real teams, a pairing in the name or the event name only, which theme they get and how many use a
     custom font. The owner reviews this before the run.
  3. **Run**: tick that the report was read, confirm; it takes three events per request and continues until none is
     left; "Stop after this batch" ends it, running again continues (finished events are skipped). A **linked event
     messmass gives no usable answer for is not drawn from camera's fallback**: it is listed as waiting and stays to do
     (use the event's own Frames page, Refresh, to force the fallback for one event). Failures are listed per event and
     retried by the next run. When it ends a dry run is repeated, so "To do" is what is left.
  4. **First-day checks**: the final dry run shows `To do` equal to the waiting and failed events only and `With a frame
     of their own` unchanged from the first report; open the capture link of three events (a pairing name, real teams,
     no logo) on a phone: territories in the live view, a different message on each shutter press, the real composition on
     the preview; save and open the share page; Logs to watch: `Frame backfill: event <id> failed`, `frame images could not be generated`,
     `submissions.frame_variant_dropped`.
  5. **Rollback**: per event, assign or activate a complete frame of its own (the generated one stops applying at once). The ordinary event Frames page currently has no disable action after generation; do not unset the flag directly in production without a reviewed operational change. For all
     events, revert the capture change (camera#246) or, with the owner's approval, remove the images from the events
     (`frameDesign.variants`); the stored images stay in Blob and a later run draws them again (identical inputs reuse
     the same files).
  Timing: about 3 events per request; 219 events are about 75 requests.
- **Editing (camera#237):** while generatedFrameEnabled is off, `/admin/events/[id]/frames` shows only the
  **Generate default frame** action for this feature. After a successful action, the panel shows the images, snapshot
  and message list, with Save messages, Reset to the default list and Refresh from messmass. A save or refresh takes
  a few seconds because the images are drawn then; a red notice with "Try again" means the data is saved but the images
  are not, and repeating is safe. "Messages saved" with `N images: X drawn, Y reused` is the normal answer.
- **Capture (camera#236):** only while `generatedFrameEnabled: true`, the event has no active complete frame of its own,
  and `frameDesign.variants` has images, the
  guest page skips the frame picker, shows the layer boxes as 50% black territories in the live view and the reframe
  step, picks a variant at every shutter press and composes it on the preview step. The submission stores
  `frameVariant { index, message, imageUrl }` and `frameId: null`. An active complete event frame takes precedence while it is active; deactivating that frame makes the opted-in generated default apply again. This precedence does not turn the generated-frame opt-in off.
  A `submissions.frame_variant_dropped` warning means a client sent an image that is not one of ours; the photo was saved
  without the record. The public event response carries `generatedFrame`, not `frameDesign`.
- **Event names that are a pairing:** when there is no home and visitor team, a name like "A - B", "A x B" or "A vs B"
  is drawn as two lines without the separator (camera#244, rules in the plan, decision 15). Bumping
  `FRAME_RENDER_VERSION` is how a change to the drawing code reaches existing events: their images are redrawn at the
  next generation (refresh, message save or provisioning), not all at once.
- **Old images are never deleted:** a submission records the variant it used.
- **Logos** are drawn exactly as they are (their own transparency, nothing removed, no box behind them). Only https
  URLs on `i.ibb.co` and camera's own Blob store are fetched, with no redirects, 5 MB and 8 s limits; anything else is
  `logo: failed` and the frame is drawn without it.
- **Fonts:** Inter, Roboto, Poppins and Montserrat and the colour emoji font are bundled in `assets/frame-fonts` (OFL,
  see its README). A custom partner font is fetched from the messmass origin at render time (a plain `/fonts/` path,
  3 MB, 5 s), kept in memory only, never stored. If it cannot be had the frame uses Inter and `font.note` says why.
- **First check on Vercel:** the renderer was verified on macOS and by the Linux CI tests of the same code, but not
  yet inside a deployed function. After the first deploy, refresh one event as an admin
  (`POST /api/admin/events/<id>/frame-design/refresh`) and open `frameDesign.variants[0].imageUrl`: a frame with text
  and the logo (if the partner has one) means the canvas package and the fonts work there. A 502 with
  `frame images could not be generated` in the function log means they do not.

## Photo vetting (camera#261)

Plan and decisions: [docs/PHOTO_VETTING_PLAN.md](docs/PHOTO_VETTING_PLAN.md). The setting is `events.photoVetting.required`; it is on for new events and may be changed per event by a global admin.

- **A vetted photo** is saved `pending_review` with the plain photo in a private Blob object under `pending/<eventId>/`. No picture exists,
  nothing is mirrored to imgbb, no link is shown or emailed.
- **Approve or reject:** the event's **Vetting** tab (`/admin/events/<id>/vetting`, global admins and the event's partner Events managers; the global
  Vetting page, `/admin/vetting`, lists the events whose photos wait). Waiting / Rejected / Approved lists, approve or reject one photo, or select several and approve them together. It calls
  `POST /api/admin/submissions/<id>/review` with `{"action":"approve"}` or `{"action":"reject","reason":"..."}`. The same tab shows the
  event's setting; only a global admin can switch it (turning it off asks first).
  Approval composes the plain photo with the frame image the photo recorded (the generated variant, or the event's own frame), stores the
  picture, publishes the photo, applies the guest's pledge-wall choice, emails the share link
  (`/share/<token>`, whatever the event's own email switch says) and deletes the private photo. Rejection keeps the photo private and emails a short fixed "not approved" note with a link to take another photo. A rejected photo can still be approved.
- **If approval answers 502** ("the photo stays pending"), the frame image or the photo could not be fetched or stored; nothing changed, so
  repeat the action. A frame is never skipped silently: an unframed picture is only made for a photo that recorded no frame at all.
- **If the email did not go out** the answer says `email: failed` or `skipped` (no address, no sender configured); the photo is approved
  either way, and `metadata.emailSent*` on the submission shows what happened.
- **The share link** of a vetted photo is `/share/<shareToken>` (in the approval email). Waiting: a notice that refreshes itself; rejected: a
  notice with "Take another photo"; approved: the photo. A waiting or rejected photo is only shown to its token, never to its database id.
  Run `npm run db:ensure-indexes` once before the rollout: it adds the unique `shareToken` index the lookup uses.
- **Pending photos in the Blob store** are referenced by `photoReview.photoUrl`, so the orphan finder does not report them and deleting the
  submission deletes the file.

### Approved link says “Photo Not Found” after login-page consent

If an approved submission's thumbnail is present but its share page says the photo is unavailable, the saved record may still be awaiting required acceptance from the post-upload Who-are-you page. That acceptance must be appended to the same submission after SSO returns; until it is saved, public share routes keep the photo private. The capture flow now persists the remembered consent before advancing, and approval mail is deferred until consent is recorded. For older submissions affected before this fix, use an owner-authorized, audited recovery based on the owner's confirmation; do not invent individual checkbox text or acceptance timestamps.

### Turning photo vetting on (camera#271)

1. **One event first.** A global admin opens the event's **Vetting** tab (`/admin/events/<id>/vetting`) and presses *Turn vetting on*. Take a
   photo on that event's capture page (on a phone too): the guest first gives an email or logs in with Google / Facebook, sees the shapes
   instead of the frame, saves, and reads "waiting for approval". The photo must be on **no** public page. Then approve it on the Vetting tab:
   the guest gets the email with `/share/<token>`, the page shows the framed photo, and the photo reaches the slideshow, the wall and the
   fanmass feed only now. Reject another one and check the "not approved" email and the page's "Take another photo".
2. **Indexes.** Run `npm run db:ensure-indexes` once (production env): it adds the unique `shareToken` index and the queue index.
3. **Every event.** `/admin/photo-vetting` (global admin; done on 2026-10-06, 238 of 238 events then and every event since is on, so the page has no sidebar entry any more (owner, 2026-10-08) and is opened by its address). *Run the dry run*, read it (how many events, which took photos in the last 24
   hours and 7 days: from the moment the run finishes their next photos wait for approval, so tell their managers first), tick *I have
   read the dry-run report*, then *Turn photo vetting on for every event*. The run is repeatable; events already on are skipped, and nothing
   written before is changed. Photos made before vetting stay public: a missing review status counts as approved and no approval time is
   written (the fanmass feed would otherwise send them again).
4. **New events** start with vetting required (`PHOTO_VETTING_DEFAULT_FOR_NEW_EVENTS` in `lib/events/photo-vetting.ts` is `true`). It covers events
   created in the admin, by messmass provisioning and by savetheworld provisioning.

**Checklist for the first live event:** a test photo stays invisible (share page by id is "not found", no slideshow slide, not on the wall,
not in the fanmass feed); approval emails the guest and publishes it; the
event manager (not only a global admin) can open the Vetting tab and approve; an event that has its own frame shows the darkened
silhouette, an event with a generated frame shows the shapes.

**Rolling back.** One event: the switch on its Vetting tab (global admin) turns vetting off; photos already waiting stay on the Vetting tab and
can still be approved, and new photos are published at once as before. Everything: turn the code default back (`false`) and switch the
events off one by one, or ask for a bulk switch-off. Nothing the rollout wrote is destructive: it only sets `photoVetting` on events.

### Optional content precheck via the shared Hetzner API

The advisory screen is independent from the photo decision and is off by default. It runs only for new submissions captured while both photo vetting and the event's **Content precheck** option are on. The photo stays in the existing private pending-Blob flow; the one-photo worker asynchronously submits a normalized copy and attaches the returned signal to that submission. A vetter can continue immediately and always makes the approve/reject decision manually.

Before enabling an event option, operations must provision the Camera-specific `CAMERA_MODERATION_API_KEY` in the authorized server secret store. Do not reuse a Fanmass/Messmass key, add a `NEXT_PUBLIC_` variable, or put a populated secret in `.env.example`, logs, or commits. `CAMERA_MODERATION_BASE_URL` defaults to `https://chatbotapi.haho.ai/v1`; if explicitly set it must be an HTTPS `/v1` URL. The event API refuses to enable the option while the server configuration is absent or invalid. The key and base URL are provisioned in Vercel for Production, Development, and Preview branch `feature/camera-hetzner-moderation`; Vercel does not allow the Secret value to be pulled into local files. Redeploy a Preview deployment after changing these variables.

The scheduled `/api/internal/photo-moderation-precheck` route is protected by the existing `CRON_SECRET`; Vercel invokes it every minute from `vercel.json`. Its MongoDB global lease prevents overlapping Camera workers, and it keeps at most one unresolved Camera job active. The worker discovers `/job-types` and `/models` before submission, sends only `task: image_moderation`, `model: auto`, and `input.image_base64`, and uses the durable idempotency key when a POST outcome is ambiguous. It has bounded retries, a 42-second run budget and a 330-second maximum remote-job window. Service errors or malformed output leave the photo available for human review and are shown as unavailable/retrying; they never auto-reject or auto-approve.

Results cover exactly these service categories: `nudity`, `sexualContent`, `middleFinger`, `hateSymbols`, `hateWords`, `alcohol`, `drugs`, `violence`, and `weapons`. This is experimental screening, not a guarantee that an image is safe or a complete prohibited-content taxonomy. Current service limitations include possible false positives/negatives, no numeric confidence, and English-only hate-word coverage. It is not Fanmass person/brand analytics.

The remote API keeps completed/failed results in memory for five minutes after completion/failure; queued jobs expire after 180 seconds and inference is bounded to 120 seconds. Authenticated `DELETE /jobs/{id}` removes a result; Camera calls DELETE after consuming a terminal result. A cleanup failure is logged and the five-minute TTL remains the fallback. DELETE cleans up a result; it does not guarantee cancellation of active inference. Camera checks consent, contact, erasure fence, pending status and image hash before sending and again before applying a result. If a photo is erased after a remote job was accepted, Camera discards the result; it never changes the human decision. Confirm the applicable notice/consent and data-processing terms for the external service before enabling this feature for a real event. The current code relies on the event's existing verifiable consent audit and does not add a new guest-facing consent category.

To diagnose, open the event's Vetting tab and inspect the current one-photo screen. A result can show waiting, queued, analyzing, possible concern, uncertain, no listed concern detected, or unavailable/retrying. Check Camera function logs for the aggregate `camera.photo_moderation.run` event and only the error code for failures; logs intentionally omit credentials, image bytes, and participant data. Disabling the option affects new captures only; existing queued jobs may finish, but their human decision remains unchanged.

## Event theme (camera#285)

The guest pages are drawn with the **theme** of the event: the background, heading, card, button and radius colours of its messmass style,
the partner's logo (else the event's emoji) and the font. It is the same snapshot the generated frame is drawn from
(`events.frameDesign.context`), so `GET /api/events/<id>` returns it as `theme` and nothing is stored twice. Events whose style is the
messmass default get the default look; an event with no snapshot yet gets the default look with its brand colour on the buttons.

- **It follows messmass.** Editing a style or a partner (logo, name, style, template, team data) in messmass posts to
  `POST /api/internal/messmass/theme-updated`; camera marks the events stale and refreshes the first ones at once, and every other event on
  the next guest request (after the response). A new logo also redraws the frame images of that event. There is no cron.
- **If an event keeps the old look.** The snapshot's `fetchedAt` (admin: the event's frame design) tells when it was last taken; an event
  messmass could not answer for stays as it was and is asked again after ten minutes (`events.themeCheckedAt`). *Refresh from messmass* in
  the event's frame design forces it.
- **Where it shows.** `app/capture/[eventId]/layout.tsx` wraps the whole guest journey in `EventThemeScope`, and `/share/<id>` and its
  notices are wrapped the same way; the cards (Mantine Paper, so the GDS flow shell too), buttons, inputs, headings and the public shell header
  take the theme through CSS variables (`lib/theme/css.ts`). A page without an event (or an event without a snapshot) keeps the default look.
- **Fonts.** Google fonts load from fonts.googleapis.com; custom fonts from `www.messmass.com/fonts/` (the CSP in `next.config.ts` allows
  both). A font that cannot load falls back to the system stack, so the page always renders.
- **Logos.** The theme shows the partner logo only from i.ibb.co, imgbb.com or the project's Blob store (the image CSP); anything else shows
  the event's emoji instead.
- **Contrast is enforced in code**, not in the style: text that would not read is shown in white or black, so a bad style costs the look,
  never the page.

## Capture diagnostics (anonymous)

The capture screen reports how each capture went so the rate of black or near-black photos can
be compared per device and browser (camera#204, plan `docs/CAMERA_MODULE_PLAN.md`).

- **What is sent** (`lib/camera/diagnostics.ts`): requested and granted camera mode, front or
  back camera, number of cameras, time to first frame, time until the shutter unlocked, time
  from unlock to the tap, number of attempts and broken-frame retries, brightness mean and
  spread of the captured frame, video and output size, page orientation, viewport and pixel
  ratio, and a random per-page-load session id. The server adds the user agent (200 characters).
- **What is never sent or kept:** images, names, emails, IP addresses, cookies, camera labels or
  device ids. Records are only written as a structured log line (`camera.capture_diagnostic`),
  never to the database. Unknown fields are dropped by an allowlist on the server.
- **Reading it:** export the runtime logs from Vercel (project `04_camera`) and run
  `npm run camera:diagnostics-report -- [--by browser|device|testRun] <logfile>`, or pipe the log
  text in. It groups records and prints broken-frame rate, dark photos, "no frame event" streams,
  and median timings. Lines without `camera.capture_diagnostic` are ignored.
- **Phone tests:** add `?cameraTest=<label>` to the capture URL (for example
  `?cameraTest=iphone-15-safari`); the label appears in every record of that page load and
  `--by testRun` separates those runs.
- **Privacy text:** landing-page privacy text is authored per landing page in the admin, so add
  this sentence to each one that is in use (wording to be confirmed by the owner or counsel):
  "When you use the camera we collect anonymous technical information about how it worked, such as
  the browser, the camera resolution and timings. It contains no photo and nothing that identifies
  you, and it is used only to make the camera more reliable."
- **Limits:** the beacon is rate limited to 300 requests a minute per IP (a venue can share one
  IP); excess records are dropped. It never blocks or delays capture.

## Slideshow diagnostics (anonymous, camera#476)

The giant-screen player reports what it does, so a freeze leaves evidence (`docs/_research/SLIDESHOW_FREEZE_RESEARCH.md`, step S1).

- **What is sent** (`lib/slideshow/diagnostics.ts`, `components/slideshow/useSlideshowDiagnostics.ts`): in batches of at most 100 events, every minute, when 90 are waiting, when the page is hidden or closed, and at once on a stall.
  - `slide_shown`: the photo (last 6 characters of its id), whether it is the same as the one before (`dup`), the queue length, the gap since the previous slide, how often the browser fetched its picture (`fetches`, 2 or more means the preload did not serve the screen), the load time and size where the browser says them, the picture's size, its host (never the path).
  - `playlist`: the call (`limit`, `excl` = ids sent as exclude), status, round trip `ms`, `serverMs` (the route's own `generationMs`), `got` and `fresh` slides.
  - `preload`: time and outcome (ok, error) of each image preload. `lock`: how long one refill held the single-flight lock.
  - `heartbeat` every 10 s: visibility, the longest gap between two animation frames (`rafGapMs`, a page that stops painting shows here), long tasks, JS heap (Chrome), preloaded pictures, queue length, online, network class.
  - `stall`: the show should be moving and no slide became current for two holds and five seconds (not while the page is hidden or paused); `error`: a window error or an unhandled rejection (80 characters).
- **What is never sent or kept:** pictures, addresses with paths or queries, names, e-mails, cookies, IP addresses, device ids. A record is only a structured log line (`camera.slideshow_diagnostic`, a warning when the batch has a stall or an error), never in the database; unknown fields are dropped by an allowlist. The server adds the user agent (200 characters).
- **Reading it:** Vercel runtime logs of project `04_camera`, filter `camera.slideshow_diagnostic`; group by `batch.session` (one page load) and read the 30 events around each `stall`. Did the same id repeat (`dup`)? Was a call or the lock stuck (`ms`, `lock`)? Was a picture fetched twice or late (`fetches`, `loadMs`)? Did the page stop painting (`rafGapMs`, `vis`)? Was memory climbing (`heapMb`, `preloaded`)? There is no report script yet (the capture one is `npm run camera:diagnostics-report`).
- **On the screen:** open the screen with `?debug=1` for a small panel with the last events in the corner, and `window.__slideshowLog` in the developer tools holds the last 300. Without `?debug=1` nothing is shown.
- **Server side:** `GET /api/slideshows/<id>/playlist` answers with a `Server-Timing` header (phases `rate`, `slideshow`, `event`, `inactive`, `aggregate`, `theme`, `total`), visible in the network tab, and a call over one second leaves one `slideshow.playlist_slow` warning with the phases, the pool size and the limit.
- **Limits:** the beacon is rate limited to 300 requests a minute per IP, a layout page with many cells sends one stream for each cell, and a stall is not reported while the page is hidden.

## Giant-screen operator checklist (camera#476)

For whoever sets up the screen that shows `/slideshow/<id>` at a venue. The player now recovers from a stall by itself, but a good setup prevents most of them.

- **What the page does by itself:** it keeps the display awake (Screen Wake Lock, re-asked when the page becomes visible again; needs https, which production has); if no slide has changed for two holds and five seconds while the page is visible it reports the stall and goes to the next slide; if the picture has not moved a minute after the stall began it **reloads the page** (the show restarts from the server's queue, nothing is lost), **at most 3 times in 10 minutes**, after that it only keeps skipping; a request to our server gives up after 8 s and a picture after 20 s, and a screen that cannot start retries by itself.
- **Set up the screen's computer:** wired network if there is any; no display sleep and no screen saver (the wake lock helps but the operating system's own settings are the first line); the browser's window **full screen** (the **Full screen** button that appears in the top-right corner when the pointer moves, a **double-click** on the picture, or the F key; or the browser's kiosk mode) and **nothing laid over it**: a window that is covered counts as hidden, and a hidden page's timers are slowed or stopped (on Windows Chromium treats a fully covered window as hidden; the flag `--disable-features=CalculateNativeWinOcclusion` turns that off, **to be tested on the Chrome build in use**, I have not run it); no other app popping notifications over the show; browser auto-update not scheduled during the event.
- **Check before the event:** open the screen's address once with `?debug=1` and look at the corner panel for a minute: `slide_shown` lines with `dup=false`, `fetches=1`, a `heartbeat` every 10 s with `vis=visible` and a small `rafGapMs`, no `stall` or `error`.
- **After a freeze:** Vercel runtime logs of `04_camera`, filter `camera.slideshow_diagnostic` (see "Slideshow diagnostics" above); a watchdog action appears as an `error` event with `watchdog: next slide` or `watchdog: reload`.
- **It reloads itself every 3 hours** (owner answer 212), at a slide boundary, so a picture is never cut: the show restarts from the server's queue in a moment. A layout cell never reloads. **Reload the screen now:** the **Reload the screen** button on the slideshow's card in the event's slideshows list (an Events manager of the partner, or a global admin): every open copy reloads at its next picture, a few seconds later. **Saving the slideshow does the same** (every save in the slideshow editor sets the same reload token, owner 2026-10-09), so a changed text, colour or setting shows on the screens that are already open without anybody pressing the button. The reload is an `error` event in the diagnostics (`reload: scheduled`, `reload: admin`).
- **Not built yet:** an editor guide of the giant screen (it comes in one messmass PR with the other guides).

## Screen pictures (camera#476, step S7)

The giant screen is sent a **screen-sized WebP** of each photo (longest edge at most 1920 px, quality 80), not the full-size photo (a composed JPEG of a megabyte or more). `lib/submissions/screen-picture.ts` makes it once when a photo becomes public, after the answer, and stores it as `screen-pictures/<submission id>.webp` (one-year cache) with its address in `Submission.screenImageUrl`.

- **Check one:** the photo's document has `screenImageUrl`; the playlist answer (`/api/slideshows/<id>/playlist`) shows it as the slide's `imageUrl`. A photo without one is sent as before.
- **Failure:** a warning `screen_picture.failed` in the Vercel logs (the photo is unaffected; the screen keeps the original). It is made again by the backfill below.
- **Existing photos, from the admin (owner answers 211 b and 219 b: all photos on the slideshow events):** the card **Screen-sized pictures** on the **Slideshows** page (global admins) shows how many photos still lack one and has the button **Make the screen pictures**: it works in batches of 24 on the server (`POST /api/admin/screen-pictures/backfill`, which uses the server's own Blob credentials, so nobody needs a token), shows the progress, can be stopped and pressed again, and a photo that cannot be made (a dead old link) is passed over once. It only adds the picture and its fields; nothing is deleted or changed.
- **Existing photos, from a terminal (needs the owner's go):** `npx tsx scripts/backfill-screen-pictures.ts` is a **dry run** (counts per event, writes nothing; `--measure=12` downloads 12 samples to measure the saving; `--event=<uuid>` for one event). `--apply --event=<uuid> [--limit=200]` makes them (needs `BLOB_READ_WRITE_TOKEN`; three at a time; safe to repeat, a photo that has one is skipped). It only adds `screenImageUrl` (and `screenImageBytes`, `metadata.screenWidth/Height`) and new files under `screen-pictures/`; no original is touched, nothing is deleted. First dry run (2026-10-09): 352 photos on 10 slideshow events, 157.6 MB stored; 12 measured samples 8.1 MB to 1.1 MB (14 %); MTK x Vasas has 23 photos (11.2 MB), MTK x ETO 5 (2.3 MB).
- **Undo:** unset `screenImageUrl` on the photos (the playlist then sends the original again) and delete the `screen-pictures/` files if you want the space back.

## Activity log and its weekly CSV (issue 517; owner 2026-10-09)

"Log activities, error feedbacks, who did and when. Weekly send it as csv to moldovancsaba@gmail.com so we have archived, and keep for a week then delete when the next you send out."

- **What is recorded (`lib/activity/log.ts`):** a record for **every change the people who manage the service make** (a request that changes something on a management path: `/api/admin/*`, events, partners, slideshows, layouts, frames, images, logos, landing pages, hashtags, try-on, answered ok, by a signed-in person) and for **every refused (4xx) or failed (5xx) request**, by anybody. Page views, the photos guests take and the beacons the screens and phones send are not activities (the analytics of issue 521 are for those). A record holds: when, who (the account's id, e-mail and role; empty for an anonymous failure), the method, the path with only its ids (`id`, `eventId`, `slug`, `slideshowId`), the status, the outcome (`ok`, `refused`, `error`) and, for a failure, the reason the answer gave (300 characters at most). **Never** a request body, an IP address, a device or anything a guest typed; for a crash the answer's words ("Internal server error"), never the stack. The same failure of the same person on the same path is written once a minute.
- **Coverage is guarded:** every route on a management path must use `withErrorHandler` (`lib/activity/coverage.test.ts` fails otherwise; the playlist and next-candidate routes of the screens are the two public exceptions). The slideshow editor's save, layouts, frames, logos and the users' role, status and merge routes were found outside it on 2026-10-09 and are wrapped now.
- **How:** `withErrorHandler` hands every answer to `observeApiRequest` (`lib/activity/observe.ts`), which writes after the answer was sent and never fails a request. It writes **only on the production deployment** (`VERCEL_ENV=production`; `ACTIVITY_LOG=1` turns it on elsewhere, `0` off) because a preview or a local run uses the same database. Collection `activity_log` (index on `at`).
- **The weekly mail:** `vercel.json` has a cron, **Mondays 06:00 UTC**, calling `GET /api/internal/activity-export` (`lib/activity/export.ts`): the records written since the previous export are mailed as one CSV attachment (`when, who, user id, role, method, path, status, outcome, message`; a message that starts with `=`, `+`, `-` or `@` is defused so a spreadsheet never reads it as a formula) to `ACTIVITY_EXPORT_TO` (default **moldovancsaba@gmail.com**) through Resend; a row in `activity_exports` records the period; **only after the mail went**, the records the **previous** export carried are deleted. So a record is mailed before it is ever deleted and is kept one to two weeks. A week with no records is still mailed (an empty CSV), so the owner knows it ran. A mail that fails writes and deletes nothing: the next run covers the same period again (and the answer is 502, in the Vercel log).
- **Owner step, once: set `CRON_SECRET` on project `04_camera`** (`openssl rand -hex 32 | npx --yes vercel@latest env add CRON_SECRET production --scope narimato`, then redeploy): Vercel then sends `Authorization: Bearer <CRON_SECRET>` to the cron, and only to the production deployment. Without it the route answers 403 (fail closed, a warning in the log) and nothing is mailed. The same variable serves the daily picture check (see Scheduled jobs).
- **Admin:** **Settings > Activity log** (global admins): records waiting for the next mail, records kept, the last mail, the address, and **Send now** (`POST /api/admin/activity-log`: the same export at once; the first one before the match on 16 October does not have to wait for Monday or for `CRON_SECRET`).
- **Privacy:** the log names the people who manage the service (their e-mail and role) and what they did, and holds nothing about a guest beyond an anonymous failure; the CSV goes to the owner's own address. Tell the people who manage the service that their actions are logged.

## Outbound calls: deadlines and the outcome log (issue 178)

Every outbound call on the login, logout and partner paths has a fixed deadline and writes one structured log line per attempt (`lib/observability/outbound.ts`): `sso.token_exchange` (10 s; a timeout fails the sign-in with the message "SSO token exchange did not answer within 10000 ms"), `sso.userinfo` (5 s; the sign-in carries on without it), `sso.token_revoke` (3 s, logout), `messmass.session_push` (3 s, every login) and `messmass.partner_push` (8 s, a partner create or update). In the Vercel runtime logs of project `04_camera` filter by the event name and read `context.outcome`: `ok`, `empty` (answered 2xx with nothing usable), `refused` (`context.status` says which; a 403 on `messmass.session_push` is the expected answer for a user without messmass access), `timeout`, `failed` (`context.code` is a short network code). A line holds the outcome, the status, the time taken and the deadline, and nothing else: no token, secret, e-mail, name or address.

**The keep-or-drop decision on the messmass login push** (owner's call, issue 178): after a few days of logins, count `messmass.session_push` by `context.outcome`. If `ok` is (almost) never there, the push costs every login up to 3 s for nothing and can be removed; if it is there for the people who use both apps, keep it. The permission calls in `lib/auth/sso-permissions.ts` are not bounded yet.

## Analytics view and Journey recording (issue 521)

The event menu **Analytics** and the Operations hub **Analytics** show the measures documented in `docs/ANALYTICS.md`; `docs/ANALYTICS_DATA_DICTIONARY.md` lists each source, retention, denominator and limitation. Operating notes:

- **Read only.** Opening the page, changing the days or the clock and downloading the CSV (`/api/admin/events/<id>/export/analytics`) only read records. Analytics never pushes to messmass.
- **No cap, one pass.** A report reads the event's photos once with a narrow projection (no row limit). At a match-day size (thousands of photos) it is a few megabytes and well under a second on the database; an event with hundreds of thousands of photos would need an aggregation pipeline instead, and the page would say nothing about it: watch the load time of `/admin/events/<id>/analytics` after a very large event.
- **Who sees it:** the event's managers and global admins (the Vetting tab's rule); the Operations page (`/admin/analytics`) is for global admins. The Try-on tab (the try-on moderation report) went with the try-on integration, issue 557.
- **A number looks wrong?** Check the line above the tabs first (what is counted, and what was left out: removed from the event, and photos whose picture is gone), then the clock (Budapest or UTC) and the days; photos an editor added in the gallery are counted apart. A user is counted only when an e-mail or an account tells them apart.
- **Messmass counter delivery is available but off by default.** The document `messmass-counters` in `admin_settings` is the switch (off unless `enabled` is the boolean `true`). If enabled, vetting/marking, new submissions, journey batches and tracked-link hits schedule a coalesced whole-event snapshot. The payload contains only aggregate counters under `camera_`; it never contains images, names, e-mails, account IDs or journey IDs. Review [docs/ANALYTICS_DATA_DICTIONARY.md](docs/ANALYTICS_DATA_DICTIONARY.md) for the counter families and limits. Do not send production test data; use the Messmass Analytics tab preview to inspect values before enabling.
- **Time to first decision** needs `photoReview.submittedAt` and a `reviewHistory` entry; photos approved when vetting was switched on for the event have no record and no time (the Vetting tab says how many).
- **Journey switch and retention.** The Journey recorder uses the global Admin Analytics switch. When it is off, no Journey event is written. Daily aggregates, including completed-duration sum/sample counts, are retained for reporting; raw timing/event rows expire after 30 days through Mongo's `journey_events_at_ttl` index (`npm run db:ensure-indexes` creates or verifies it). Average completion duration remains available from daily totals; median and duration distribution are limited to the 30-day raw window.

## Admin interface language preference

Each signed-in admin can set an interface language from the selector in the admin header or from **Account settings** in the account panel. The header selector saves immediately; the account page also supports an explicit save action. A setting is keyed by the SSO subject in `admin_user_preferences`; selecting **Use device language** saves `uiLanguage: null`. Resolution is saved preference → supported `Accept-Language` preference → English. The setting is user-specific and does not change partner/event guest languages. Both account-preference API routes require a Camera admin workspace session, are rate-limited, and send private/no-store responses. If the preference database read fails, admin rendering falls back to the device language. See `docs/ADMIN_ACCOUNT_SETTINGS.md`.
- **Interpret the measures carefully.** Transition edges show observed next steps, not why a guest left. CTA return means the capture tab became visible/focused after an external action, not proof the external destination completed. Provider-choice percentages are distinct from bounded SSO callback outcomes. Rejection reason percentages can add above 100% because a photo can carry several reasons. Within-event and all-event returning/new reports describe photo submitters, not repeat website visits; the all-event cohort is computed in memory for global admins and is not persisted as a person map.

## Scheduled jobs and workers

**Scheduled jobs in `vercel.json` use `CRON_SECRET`.** This includes the weekly activity export (issue 517, Mondays 06:00 UTC), daily picture check (issue 514, 05:30 UTC, `GET /api/internal/pictures-scan`), and unconsented capture cleanup (every 15 minutes, `GET /api/internal/purge-unconsented-captures`). The cleanup deletes the stored photo files 24 hours after capture when an editor-required consent is still absent; it retains the submission row with `consentStatus: expired` for audit and analytics. A consent received before the cleanup clears the deadline. **Opt-in rule (owner, INV-A4, 2026-12-01):** every photo taken before `2026-12-01T00:00:00.000Z` (`OPT_IN_CUTOFF_ISO`, `lib/events/consent-eligibility.ts`), and every photo with an active owner media-use authorization (`mediaUseAuthorization`, scope `storage`), counts as opt-in. The cleanup never claims, erases or marks such a photo `expired` for a missing or unverifiable audit or a missing contact: every candidate and claim filter carries `erasureEligibleClause()` and the loop re-checks each row (`isProtectedFromConsentErasure`; a missing or unreadable `createdAt` counts as pre-cutoff). Only an explicit privacy-erasure request (`/api/internal/privacy/*`) still erases such a photo. A global admin can see what the cleanup would select, without a database login, at `GET /api/admin/privacy/cleanup-preview` (counts and 8-character id suffixes; `preCutoffCandidates` and `ownerAuthorizedCandidates` must be 0; `preCutoffHeld` counts pre-cutoff photos still held private by an older state, whose release is a separate owner-approved data step). Without `CRON_SECRET`, these endpoints answer 403 and do nothing. The picture check asks hosts of photos, logos, frames, page pictures and e-mail pictures that have not been checked for a week, until 40 seconds are used (photos at most 25 of them) and the next day with what is left, and marks gone pictures hidden until they answer again. That check also runs by hand from **Broken pictures** on the Slideshows page. A broken picture is hidden, never deleted.

**Older pictures still on ImgBB** are moved by `GET /api/internal/serving-move` (every 5 minutes, `CRON_SECRET`). Progress: search the Vercel logs for `[serving-move]` (moved, failed, `remaining`); no such line means there was nothing to do. A picture that fails is tried again after a day (`serving_move.item_failed` names it). Undo: the old address is in `imageCopies` (photos) or `servingMove.from` (frames, landing pages, slideshows). Remove the cron when `remaining` has been 0 for a while.

**Try-on: no cron and no worker (removed).** The try-on completion backstop cron was removed from `vercel.json` in v12.3.40 and Camera never ran a worker process; the separate try-on service that did the rendering is stopped, and the whole integration is being deleted from this app (issue 557). Nothing here needs restoring: how the sync cron, the completion webhook and the worker worked, and which settings they used, is recorded in [docs/TRYON_REMOVED.md](docs/TRYON_REMOVED.md); the old routes and the old version of this section are at git tag `tryon-integration-final`.

## Verified right-to-erasure subject resolver

`POST /api/internal/privacy/resolve-subject` is a read-only Camera endpoint called by SSO's erasure coordinator. It accepts only the opaque request UUID and an optional signed pagination cursor; it does not accept an e-mail, social-provider ID, SSO user ID, photo URL, or deletion instruction. Camera fetches the case-bound verified proof from SSO with a dedicated machine client, then returns opaque Camera photo/submission/event references. It does not erase rows or media.

Before enabling SSO to call it, configure the dedicated `CAMERA_PRIVACY_RESOLVER_SECRET` on Camera and the coordinator, configure the confidential `SSO_PRIVACY_RESOLVER_CLIENT_ID` / `SSO_PRIVACY_RESOLVER_CLIENT_SECRET` pair on Camera, and set the same resolver client ID in SSO. Allow only `sso:privacy.resolve`; do not reuse broad Messmass, Fanmass, or savetheworld credentials. Verify SSO's privacy case keyring is healthy. Do not put secret values in GitHub issues, the project board, or release notes. Missing or mismatched credentials fail closed.

The record-erasure intake and scrubber also require a separate high-entropy
`CAMERA_PRIVACY_MEDIA_KEY` (at least 32 UTF-8 bytes). It encrypts provider media
references in `privacy_erasure_tombstones` and must not be reused as the resolver
caller credential. The intake returns 503 before fencing if it is unavailable.
The scheduled scrubber runs every two minutes; an orphan fence without a
durable receipt stays private and is retried after the key is configured.

An authorized operator provisions the documented case-insensitive e-mail indexes with `npm run db:ensure-indexes` after reviewing the index plan and current Atlas load. This PR deliberately does not run that command against production. Test the endpoint only with a synthetic approved case and synthetic records in a non-production database. SSO must fetch every page until `complete: true` before scheduling target work. `ambiguous` and `invalid_proof` are review states, not permission to guess. `503` and `429` are retryable with bounded backoff. A successful resolution is not a deletion receipt; do not tell a requester that erasure is complete until all product, provider, export, and backup targets have receipts. Camera #509 still blocks backup/restore completeness.

## Photo linking: capture secret coverage (P0-30 -> P0-31)

Release A (2026-12-02) makes the capture page send a capture secret and the server store its hash, refusing nothing. Before release B
(`link_account` requires the secret), a global admin opens
`https://camera.messmass.com/api/admin/submissions/capture-secret-coverage?since=<release A go-live + 1 h, ISO>`: B ships only when
`withHash / total >= 0.99`, at least 48 hours after release A, and with no camera event live. `submissions.capture_secret_check` log
lines (action, outcome) show `mismatch` outcomes, which mean someone is probing photo ids.

## User history page `/users/[name]` (P0-28)

Admin-only since 2026-12-02: no session is sent to `/admin/login`, anyone who is not a global admin with app access gets the 404 page (it
does not say whether a name exists), and the page is `noindex`. It reads one projected query of the newest 500 photos of that name and logs
only `users.profile.viewed` (row count, whether the limit was hit) or `users.profile.load_failed`, never a name or e-mail. Two indexes
serve it (`submissions_userInfo_name_createdAt`, `submissions_userName_createdAt` in `lib/db/ensure-indexes.ts`); they exist only after an
owner-approved `npm run db:ensure-indexes` run. Without them the page is correct, only slower. Live check:
`curl -s -o /dev/null -w "%{http_code}\n" https://camera.messmass.com/users/Anonymous_User` answers 307.

## Stuck media erasure (P0-25)

Until 2026-12-02 the privacy media worker (`/api/internal/privacy/process-media-erasure`) read the wrong result shape from the database
driver and deleted no file: every receipt it touched sat in `media_pending`/`media_processing` and `erasure-status` answered `in_progress`.
The fix ships with a hold, so nothing older is deleted before the owner has seen it:

1. Signed in as a global admin, open `https://camera.messmass.com/api/admin/privacy/media-erasure-receipts?probe=1`. Send the owner the
   counts, the request ids, the task counts and `probe.present` (objects still online). `awaitingApproval: true` marks the older receipts.
2. Release them (the people concerned asked for these deletions; the owner sees the list first):
   `curl -sS -X POST -H "Authorization: Bearer $CRON_SECRET" -H 'Content-Type: application/json' -d '{"approve_backlog":true}' https://camera.messmass.com/api/internal/privacy/process-media-erasure`
   It sets only `mediaRedriveApprovedAt` on those receipts; the every-minute worker then drains about one receipt a minute.
3. Re-open the admin view once a day until `media_pending + media_processing = 0`; every task ends `deleted` or `already_absent` with
   `verifiedAbsentAt`. A receipt left in `media_failed`/`media_review_required` carries error codes; fix the cause and use the per-photo
   retry (`POST { request_id, photo_id }`).

## Bulk consent stamp of 2026-11-21 (history)

A script outside this repo stamped every submission with `consentStatus: 'given'` on 2026-11-21. It was resolved by the owner's data fix of
2026-12-01 (every photo opt-in, batch `owner-optin-all-2026-12-01`); the repair script that would have removed the opt-in records
(`scripts/repair-bulk-consent-stamp.ts`) contradicted the opt-in rule and was deleted (P0-07).
