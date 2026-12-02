/**
 * Server-only check of the original upload token route (P0-27): may this capture id still receive an upload?
 * WHY: the original's path is `originals/<eventUUID>/<captureId>.jpg`, and after the save the capture id is the submission `_id`, which is
 * also the public share id. A token for a capture id that is already saved or replicated would let anyone replace a stored original that
 * approvers judge and Fanmass analyses. Kept apart from lib/submissions/original-image.ts because that module is also bundled for the browser.
 */

import { ObjectId, type Db } from 'mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';

/** True when a submission has `_id = captureId`, or an original asset exists whose state is not `ready` or `failed`. Reads only. */
export async function captureIdInUse(db: Db, captureId: string): Promise<boolean> {
  if (!/^[a-f0-9]{24}$/i.test(captureId)) return false;
  const _id = new ObjectId(captureId);
  if (await db.collection(COLLECTIONS.SUBMISSIONS).findOne({ _id }, { projection: { _id: 1 } })) return true;
  const asset = await db.collection(COLLECTIONS.ORIGINAL_ASSETS).findOne({ _id }, { projection: { state: 1 } });
  // A `ready` asset is allowed: the callback may have recorded the object while the browser saw a network error. Blob's own
  // allowOverwrite: false then refuses the PUT, and the page moves to a new id.
  return Boolean(asset && asset.state !== 'ready' && asset.state !== 'failed');
}
