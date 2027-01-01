/**
 * Guard for the private full-frame original (camera#210).
 *
 * `originalImageUrl` now points at the whole camera image, which shows more of the scene (and of
 * bystanders) than the framed photo. It must never reach a public response. Rather than trusting
 * every future route to remember that, this test lists the only files allowed to mention the
 * field. A new file that reads it fails here until someone has decided, on purpose, that it is
 * not public and added it below with the reason.
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const ALLOWED: Record<string, string> = {
  'app/api/admin/events/[id]/gallery-frame/route.ts': 'admin API (Events manager role): keeps the editor\'s plain upload as the original when a frame is put on it; reads it only to frame the photo, returns the new picture and no original',
  'app/api/admin/events/[id]/gallery-upload/route.ts': 'admin API (Events manager role): stores the editor\'s own plain upload as the original of the framed picture; the answer goes to that signed-in editor',
  'app/api/admin/events/[id]/export/images/route.ts': 'manager-only event export: returns original or framed image bytes only after authentication, partner-event access, and current gallery eligibility checks; no public response exposes private originals',
  'app/api/e2e/bootstrap/route.ts': 'dev-only test fixtures, blocked in production',
  'app/api/internal/savetheworld/pledges/route.ts': 'only documents that the original is never shown on the public wall',
  'app/api/submissions/route.ts': 'writes the submission; the response goes to the fan who made it',
  'lib/storage/serving-move.ts': 'server-only job: gives the field the new address when it is the same file as the framed picture; returns counts only',
  'lib/db/schemas.ts': 'type definition',
  'lib/events/event-export.ts': 'admin event export',
  'lib/savetheworld/publishSelfies.ts': 'query that decides which submissions to publish; reads no URL out',
  'lib/savetheworld/wall.ts': 'only documents that the original is excluded from the public wall projection',
  'lib/photo-vetting/review.ts': 'approval stores the composite in the field, as for any photo without a distinct original; no URL is read out',
  'lib/photo-vetting/queue.ts': 'event-manager-authorized vetting cards use the private original only when the private moderation crop is missing; it is delivered only to the signed-in reviewer and not to a public surface',
  'lib/fanmass/photo-results.ts': 'admin-only, event-manager-authorized Fanmass review page uses the private unframed photo for per-photo analysis; the URL is sent only to that signed-in reviewer and never to a public surface',
  'lib/screen/welcome-photo.ts': 'reads it only for an editor\'s own gallery upload (`metadata.adminGalleryUpload`), whose plain upload is kept there, never for a guest\'s private original; the picture is drawn into the welcome page screen and no URL is returned to a public response (the admin picker list is behind an admin session)',
  'lib/submissions/delete-files.ts': 'reads the URL only to delete the file with the submission; returns counts, never a URL',
  'lib/submissions/public-image.ts': 'the public image resolver, which refuses the original when a reframe record exists',
  'app/api/internal/purge-unconsented-captures/route.ts': 'scheduled server-only cleanup deletes expired unconsented photos; its response contains counts only',
  'app/api/internal/privacy/process-erasure/route.ts': 'internal erasure worker reads encrypted original media references to remove provider objects; its response contains counts and states only',
  'app/api/internal/privacy/process-media-erasure/route.ts': 'internal erasure worker reads encrypted original media references to remove provider objects; its response contains counts and states only',
  'app/api/internal/purge-original-assets/route.ts': 'scheduled server-only cleanup deletes unattached originals; its response contains counts only',
  'app/api/uploads/temporary-capture/route.ts': 'server-only retake cleanup checks submission references before deleting the original; response contains no image URL',
  'app/capture/[eventId]/page.tsx': 'guest capture page uploads the original and sends its URL only to the server-side submission flow',
  'lib/privacy/erasure.ts': 'encrypts and decrypts media deletion references for the restricted erasure worker; no public surface reads the values',
  'lib/privacy/media-erasure.ts': 'server-only erasure worker reads encrypted provider references to remove exact media objects; the route returns only counts and states',
  'lib/submissions/original-image.ts': 'server-only URL and source validation helpers; URLs are delivered only to authorized reviewers or the capture owner',
};

const PUBLIC_SURFACES = [
  'app/api/share/[id]/download/route.ts',
  'app/api/slideshows/[slideshowId]/playlist/route.ts',
  'app/api/slideshows/[slideshowId]/next-candidate/route.ts',
  'app/api/slideshows/[slideshowId]/played/route.ts',
  'app/share/[id]/page.tsx',
  'lib/slideshow/playlist.ts',
];

function sourceFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.next') files.push(...sourceFiles(path));
    } else if (/\.(tsx?|mjs)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      files.push(path);
    }
  }
  return files;
}

test('only reviewed files mention originalImageUrl', () => {
  const files = ['app', 'lib', 'components', 'scripts'].flatMap(sourceFiles);

  const referencing = files.filter((file) => readFileSync(file, 'utf8').includes('originalImageUrl')).sort();
  const unexpected = referencing.filter((file) => !(file in ALLOWED));
  assert.deepEqual(
    unexpected,
    [],
    `These files read originalImageUrl, which is the private full-frame original. If a file is not public, add it to ALLOWED with the reason: ${unexpected.join(', ')}`
  );

  const stale = Object.keys(ALLOWED).filter((file) => !referencing.includes(file));
  assert.deepEqual(stale, [], `Remove from ALLOWED, they no longer mention the field: ${stale.join(', ')}`);
});

test('the public surfaces neither mention the original nor its reframe record', () => {
  for (const file of PUBLIC_SURFACES) {
    const source = readFileSync(file, 'utf8');
    assert.equal(source.includes('originalImageUrl'), false, `${file} must not read originalImageUrl`);
    assert.equal(/\breframe\b/.test(source), false, `${file} must not read the reframe record`);
  }
});

test('the slideshow slide only ever carries an id, an image URL and a size', () => {
  const source = readFileSync('lib/slideshow/playlist.ts', 'utf8');
  const slideShape = /export interface Slide \{[\s\S]*?\n\}/.exec(source)?.[0] ?? '';
  assert.ok(slideShape.includes('_id: string') && slideShape.includes('imageUrl: string'));
  assert.equal(/originalImageUrl|reframe/.test(slideShape), false);
});
