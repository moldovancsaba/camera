/**
 * Delete that can be undone (camera#812, register 877). A deleted event or partner moves, whole, from its live collection to `<name>_deleted` in one
 * transaction; restore moves it back exactly as it was.
 *
 * A separate collection and not a "removed" flag: about 100 places read `events`, and each would have to leave removed ones out. This way everything
 * behaves as it always did after a delete, and only the restore is new. Photos, slideshows and links are separate records; a delete never touched them.
 * messmass does the same (messmass lib/archive.ts, messmass#583).
 */
import { ObjectId, type Db, type Document } from 'mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';

export type ArchivableCollection = typeof COLLECTIONS.EVENTS | typeof COLLECTIONS.PARTNERS;

const TRANSACTION = { writeConcern: { w: 'majority' as const }, maxCommitTimeMS: 10_000 };

/** The archive entries that are still deleted (not restored since). */
export const NOT_RESTORED = { 'archive.restoredAt': { $exists: false } };

export const deletedCollection = (db: Db, name: ArchivableCollection) => db.collection(`${name}_deleted`);

/** False when the record is not there (any more). `actorId` is a user id, never an e-mail address. */
export async function archiveDoc(db: Db, name: ArchivableCollection, id: ObjectId, actorId: string): Promise<boolean> {
  return db.client.withSession((session) => session.withTransaction(async () => {
    const live = db.collection(name);
    const deleted = deletedCollection(db, name);
    const doc = await live.findOne({ _id: id }, { session });
    if (!doc) return false;
    const previous = await deleted.findOne({ _id: id }, { session, projection: { archive: 1 } });
    // Deleted, restored and deleted again: the copy is replaced (it must be exact), the earlier delete stays in `history`
    const { history = [], ...last } = (previous?.archive ?? {}) as Document;
    const archive = { archivedAt: new Date().toISOString(), archivedBy: actorId, ...(previous ? { history: [...history, last] } : {}) };
    if (previous) await deleted.replaceOne({ _id: id }, { ...doc, archive }, { session });
    else await deleted.insertOne({ ...doc, archive }, { session });
    const removed = await live.deleteOne({ _id: id }, { session });
    if (removed.deletedCount !== 1) throw new Error('archive_remove_failed');
    return true;
  }, TRANSACTION));
}

export const findArchived = (db: Db, name: ArchivableCollection, id: ObjectId) => deletedCollection(db, name).findOne({ _id: id, ...NOT_RESTORED });

/** 'conflict': another record has taken an address or link of this one since; nothing is changed. */
export async function restoreDoc(db: Db, name: ArchivableCollection, id: ObjectId, actorId: string): Promise<'restored' | 'not_found' | 'conflict'> {
  try {
    return await db.client.withSession((session) => session.withTransaction(async () => {
      const deleted = deletedCollection(db, name);
      const entry = await deleted.findOne({ _id: id, ...NOT_RESTORED }, { session });
      if (!entry) return 'not_found' as const;
      const doc: Document = { ...entry };
      delete doc.archive;
      await db.collection(name).insertOne(doc, { session });
      await deleted.updateOne({ _id: id }, { $set: { 'archive.restoredAt': new Date().toISOString(), 'archive.restoredBy': actorId } }, { session });
      return 'restored' as const;
    }, TRANSACTION));
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) return 'conflict';
    throw error;
  }
}

export interface ArchivedRow { id: string; name: string; detail: string; deletedAt: string }

/** The newest 100 deleted records, only what the "Deleted" panel shows. */
export async function listArchived(db: Db, name: ArchivableCollection): Promise<ArchivedRow[]> {
  const rows = await deletedCollection(db, name)
    .find(NOT_RESTORED, { projection: { name: 1, partnerName: 1, 'archive.archivedAt': 1 } })
    .sort({ 'archive.archivedAt': -1 })
    .limit(100)
    .toArray();
  return rows.map((row) => ({ id: String(row._id), name: String(row.name ?? ''), detail: String(row.partnerName ?? ''), deletedAt: String(row.archive.archivedAt) }));
}
