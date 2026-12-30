/** POST /api/partners/[partnerId]/restore: a deleted partner comes back exactly as it was (camera#812). Global admins only. The id is the MongoDB `_id`. */
import { NextRequest } from 'next/server';
import { ObjectId } from 'mongodb';
import { apiBadRequest, apiError, apiNotFound, apiSuccess, requireAdmin, withErrorHandler } from '@/lib/api';
import { findArchived, restoreDoc } from '@/lib/db/archive';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { logInfo } from '@/lib/observability/logger';

export const POST = withErrorHandler(async (_request: NextRequest, { params }: { params: Promise<{ partnerId: string }> }) => {
  const session = await requireAdmin();
  const { partnerId } = await params;
  if (!/^[0-9a-f]{24}$/i.test(partnerId)) throw apiBadRequest('Invalid partner ID');
  const db = await connectToDatabase();
  const id = new ObjectId(partnerId);

  const entry = await findArchived(db, COLLECTIONS.PARTNERS, id);
  if (!entry) throw apiNotFound('Deleted partner');
  // messmass makes a partner again when it sends the next event for it; two partners on one messmass link would split its events
  const twin = entry.messmassPartnerId
    ? await db.collection(COLLECTIONS.PARTNERS).findOne({ messmassPartnerId: entry.messmassPartnerId }, { projection: { _id: 1 } })
    : null;
  const outcome = twin ? 'conflict' : await restoreDoc(db, COLLECTIONS.PARTNERS, id, session.user.id);
  if (outcome === 'not_found') throw apiNotFound('Deleted partner');
  if (outcome === 'conflict') throw apiError('Another partner now has the same messmass link. Nothing was restored.', 409);
  logInfo('partners.restored', 'A deleted partner was restored', { partnerId });
  return apiSuccess({ restored: true, partnerId });
});
