/**
 * POST /api/events/[eventId]/restore: a deleted event comes back exactly as it was (camera#812). Global admins only.
 * The id is the MongoDB `_id`, the one DELETE /api/events/[eventId] takes.
 */
import { NextRequest } from 'next/server';
import { ObjectId } from 'mongodb';
import { apiBadRequest, apiError, apiNotFound, apiSuccess, requireAdmin, withErrorHandler } from '@/lib/api';
import { findArchived, restoreDoc } from '@/lib/db/archive';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { logInfo } from '@/lib/observability/logger';

export const POST = withErrorHandler(async (_request: NextRequest, { params }: { params: Promise<{ eventId: string }> }) => {
  const session = await requireAdmin();
  const { eventId } = await params;
  if (!/^[0-9a-f]{24}$/i.test(eventId)) throw apiBadRequest('Invalid event ID format');
  const db = await connectToDatabase();
  const id = new ObjectId(eventId);

  const entry = await findArchived(db, COLLECTIONS.EVENTS, id);
  if (!entry) throw apiNotFound('Deleted event');
  if (entry.partnerId && !(await db.collection(COLLECTIONS.PARTNERS).findOne({ partnerId: entry.partnerId }, { projection: { _id: 1 } }))) {
    throw apiError('The partner of this event is deleted. Restore the partner first.', 409);
  }
  const outcome = await restoreDoc(db, COLLECTIONS.EVENTS, id, session.user.id);
  if (outcome === 'not_found') throw apiNotFound('Deleted event');
  if (outcome === 'conflict') throw apiError('Another event now uses the short address or messmass link of this event. Nothing was restored.', 409);
  logInfo('events.restored', 'A deleted event was restored', { eventId });
  return apiSuccess({ restored: true, eventId });
});
