/**
 * Moves pictures whose SERVED address is still on ImgBB to our own Blob store (owner, 2026-11-02: ImgBB is backup only; 2027-01-01: move the older photos and frames).
 * The security rule of the site blocks ImgBB in the browser, so a photo or frame that only has such an address is not shown at all until it is moved.
 *
 * For each record: download, check it is a picture and not the host's "not found" tile, write it to Blob, read it back, and only then change the address, and only if it is still the one that was
 * copied. Nothing is deleted: the old address stays as the ImgBB copy in `imageCopies` (photos) or in `servingMove.from` (frames, landing pages, slideshows), so a move can be undone.
 * A record that fails is left as it is and tried again after a day. Run by the `serving-move` cron in small batches; with nothing left it is one cheap query per collection.
 */

import { createHash } from 'node:crypto';
import type { Db, Document, ObjectId } from 'mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { hasParticipantConsentOrOwnerMediaUse, isPreCutoffCapture } from '@/lib/events/consent-eligibility';
import { detectImageProvider } from '@/lib/imgbb/url';
import { logWarn } from '@/lib/observability/logger';
import { PRIVACY_ERASURE_ACTIVE_FILTER } from '@/lib/privacy/erasure';
import { recordImageCopy, readBackFresh } from '@/lib/storage/image-copies';
import { defaultSafetyDeps, download, type SafetyDeps } from '@/lib/storage/image-safety';

const IMGBB = /^https?:\/\/i\.ibb\.co\//;
const RETRY_MS = 24 * 60 * 60 * 1000;
const CONCURRENT = 4;
const PAGE = 40;

/** The address fields of a photo that a page or a screen shows. `originalImageUrl` only follows when it is the same file. */
const PHOTO_FIELDS = ['finalImageUrl', 'imageUrl', 'previewImageUrl', 'screenImageUrl'] as const;
const LIBRARY: Array<{ collection: string; fields: readonly string[] }> = [
  { collection: COLLECTIONS.FRAMES, fields: ['imageUrl', 'thumbnailUrl'] },
  { collection: COLLECTIONS.LANDING_PAGES, fields: ['qrCodeImageUrl', 'logoUrl'] },
  { collection: COLLECTIONS.SLIDESHOWS, fields: ['backgroundImageUrl'] },
];

export interface ServingMoveResult {
  photos: { moved: number; failed: number; notAllowed: number; remaining: number };
  library: { moved: number; failed: number; remaining: number };
}

const onImgbb = (value: unknown): value is string => typeof value === 'string' && detectImageProvider(value) === 'imgbb';
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Copies every distinct ImgBB address of `fields`; resolves to old address -> new address, or throws when one of them cannot be copied and read back. */
async function copyAddresses(row: Document, fields: readonly string[], folder: string, deps: SafetyDeps): Promise<Map<string, { url: string; bytes: number }>> {
  const moved = new Map<string, { url: string; bytes: number }>();
  for (const old of new Set(fields.map((field) => row[field]).filter(onImgbb))) {
    const file = await download(old, deps);
    // The content's hash in the path makes the address impossible to guess and the same file written twice the same address.
    const hash = createHash('sha256').update(file.buffer).digest('hex').slice(0, 32);
    const stored = await deps.putBlob(`moved/${folder}/${String(row._id)}-${hash}.${file.format === 'jpeg' ? 'jpg' : file.format}`, file.buffer, `image/${file.format}`);
    const back = await readBackFresh(stored.url, file.buffer.length, deps);
    if (back.state !== 'verified') throw new Error(back.error ?? 'the copy could not be read back');
    moved.set(old, { url: stored.url, bytes: file.buffer.length });
  }
  return moved;
}

function changes(row: Document, fields: readonly string[], moved: Map<string, { url: string }>): { was: Document; set: Document } {
  const was: Document = {};
  const set: Document = {};
  for (const field of fields) {
    const next = typeof row[field] === 'string' ? moved.get(row[field]) : undefined;
    if (!next) continue;
    was[field] = row[field];
    set[field] = next.url;
  }
  return { was, set };
}

async function movePhoto(db: Db, row: Document, deps: SafetyDeps): Promise<void> {
  const moved = await copyAddresses(row, PHOTO_FIELDS, 'photos', deps);
  const id = row._id as ObjectId;
  const main = [row.finalImageUrl, row.imageUrl].find(onImgbb);
  if (main) {
    const now = deps.now();
    // The old address first: from here on the record names both files, so a deletion request reaches both whatever happens next.
    const { url, bytes } = moved.get(main)!;
    const existing = Array.isArray(row.imageCopies) ? (row.imageCopies as Document[]).find((copy) => copy?.role === 'composed' && copy.store === 'imgbb') : undefined;
    if (!existing?.url) await recordImageCopy(db, id, { role: 'composed', store: 'imgbb', state: 'verified', url: main, bytes, verifiedAt: now, recordedAt: now, error: null });
    if (!(await recordImageCopy(db, id, { role: 'composed', store: 'blob', state: 'verified', url, bytes, verifiedAt: now, recordedAt: now, error: null }))) {
      await Promise.all([...moved.values()].map((copy) => deps.deleteBlob?.(copy.url)));
      throw new Error('the photo was removed meanwhile');
    }
  }
  // With a `reframe` record the original is the distinct source Fanmass reads: a new address there would make it analyse the photo again.
  const { was, set } = changes(row, row.reframe ? PHOTO_FIELDS : [...PHOTO_FIELDS, 'originalImageUrl'], moved);
  const result = await db.collection(COLLECTIONS.SUBMISSIONS).updateOne({ _id: id, ...was, ...PRIVACY_ERASURE_ACTIVE_FILTER }, { $set: set, $unset: { servingMoveFailedAt: '' } });
  if (result.matchedCount === 0) throw new Error('the photo changed meanwhile');
}

async function moveLibraryItem(db: Db, collection: string, fields: readonly string[], row: Document, deps: SafetyDeps): Promise<void> {
  const { was, set } = changes(row, fields, await copyAddresses(row, fields, collection, deps));
  const result = await db.collection(collection).updateOne({ _id: row._id, ...was }, { $set: { ...set, servingMove: { at: deps.now(), from: was } }, $unset: { servingMoveFailedAt: '' } });
  if (result.matchedCount === 0) throw new Error('the record changed meanwhile');
}

/** One bounded run: frames and page pictures first (a missing frame stops a whole event), then photos until the time budget is used. */
export async function runServingMove(db: Db, deps: SafetyDeps = defaultSafetyDeps): Promise<ServingMoveResult> {
  const deadline = Date.now() + deps.budgetMs;
  const result: ServingMoveResult = { photos: { moved: 0, failed: 0, notAllowed: 0, remaining: 0 }, library: { moved: 0, failed: 0, remaining: 0 } };
  const due = { $or: [{ servingMoveFailedAt: { $exists: false } }, { servingMoveFailedAt: { $lt: new Date(Date.parse(deps.now()) - RETRY_MS).toISOString() } }] };
  const filterFor = (fields: readonly string[]): Document => ({ $or: fields.map((field) => ({ [field]: IMGBB })) });
  const work = async (collection: string, rows: Document[], counts: { moved: number; failed: number }, move: (row: Document) => Promise<void>) => {
    for (let i = 0; i < rows.length && Date.now() < deadline; i += CONCURRENT) {
      await Promise.all(rows.slice(i, i + CONCURRENT).map(async (row) => {
        try {
          await move(row);
          counts.moved += 1;
        } catch (error) {
          counts.failed += 1;
          logWarn('serving_move.item_failed', 'A picture could not be moved to our store; it is tried again after a day', { collection, id: String(row._id), error: errorText(error) });
          await db.collection(collection).updateOne({ _id: row._id }, { $set: { servingMoveFailedAt: deps.now() } });
        }
      }));
    }
  };

  for (const { collection, fields } of LIBRARY) {
    const filter = filterFor(fields);
    const rows = await db.collection(collection).find({ $and: [filter, due] }).limit(PAGE).toArray();
    await work(collection, rows, result.library, (row) => moveLibraryItem(db, collection, fields, row, deps));
    result.library.remaining += await db.collection(collection).countDocuments(filter);
  }

  const photos = db.collection(COLLECTIONS.SUBMISSIONS);
  // A stored result of the removed try-on integration is never shown and stays as it is.
  const photoFilter: Document = { $and: [filterFor(PHOTO_FIELDS), { submissionKind: { $ne: 'tryon_result' } }, PRIVACY_ERASURE_ACTIVE_FILTER] };
  let after: ObjectId | null = null;
  while (Date.now() < deadline) {
    const rows: Document[] = await photos.find({ $and: [photoFilter, due, ...(after ? [{ _id: { $gt: after } }] : [])] }).sort({ _id: 1 }).limit(PAGE).toArray();
    if (rows.length === 0) break;
    after = rows[rows.length - 1]._id as ObjectId;
    // Same rule as everywhere: consent, the owner's authorization, or a capture from before 2026-12-01 (INV-A4).
    const allowed = rows.filter((row) => isPreCutoffCapture(row.createdAt) || hasParticipantConsentOrOwnerMediaUse(row, 'storage'));
    result.photos.notAllowed += rows.length - allowed.length;
    await work(COLLECTIONS.SUBMISSIONS, allowed, result.photos, (row) => movePhoto(db, row, deps));
  }
  result.photos.remaining = await photos.countDocuments(photoFilter);
  return result;
}
