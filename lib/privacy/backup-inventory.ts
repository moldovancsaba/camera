import { ObjectId, type Db } from 'mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';

/** Every hand-made safety copy in our clusters carries this word (`submissions_backup_<time>`); live collections never do. */
const BACKUP_NAME = /backup/i;
const PHOTO_FIELDS = ['cameraPhotoId', 'sourceMongoId', 'photoId'];

export interface BackupInventory {
  photo_count: number;
  collections: Array<{ database: string; collection: string; copies: number }>;
  remaining: number;
}

/**
 * Read-only. Counts the records of one case's erased photos that still sit in a safety copy.
 * Atlas snapshots expire by themselves; a copied collection does not, so SSO asks before it closes a case.
 */
export async function backupInventory(cameraDb: Db, databases: Db[], requestId: string): Promise<BackupInventory> {
  const erased = await cameraDb.collection(COLLECTIONS.PRIVACY_ERASURE_TOMBSTONES)
    .find({ requestId, status: 'media_erased' }).project({ _id: 1 }).toArray();
  const ids = erased.map((row) => String(row._id));
  const either = { $in: [...ids, ...ids.map((id) => new ObjectId(id))] };
  const filter = { $or: ['_id', ...PHOTO_FIELDS].map((field) => ({ [field]: either })) };

  const collections: BackupInventory['collections'] = [];
  for (const db of databases) {
    const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((row) => row.name).filter((name) => BACKUP_NAME.test(name)).sort();
    for (const name of names) {
      const copies = ids.length ? await db.collection(name).countDocuments(filter as object, { maxTimeMS: 5_000 }) : 0;
      collections.push({ database: db.databaseName, collection: name, copies });
    }
  }
  return { photo_count: ids.length, collections, remaining: collections.reduce((sum, row) => sum + row.copies, 0) };
}
