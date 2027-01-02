/**
 * Remove Submission from Partner API
 * 
 * DELETE /api/partners/[partnerId]/submissions/[submissionId]
 * 
 * Hides a submission from a partner and all its events by setting
 * hiddenFromPartner: true and clearing all eventIds. The submission
 * remains in the database but is hidden from partner-level views.
 * 
 * Auth: a global admin, or a manager of the partner that the photo's event belongs to. The event decides, not the partner id kept with the photo.
 */

import { NextRequest } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { ObjectId } from 'mongodb';
import { deletedCollection } from '@/lib/db/archive';
import { withErrorHandler, requireAuth, apiSuccess, apiBadRequest, apiForbidden, apiNotFound } from '@/lib/api';
import { assertPartnerWorkspaceAccess, isGlobalAdminSession } from '@/lib/partners/authorization';
import { PRIVACY_ERASURE_ACTIVE_FILTER } from '@/lib/privacy/erasure';

export const DELETE = withErrorHandler(async (
  _request: NextRequest,
  context?: { params?: Promise<{ partnerId: string; submissionId: string }> }
) => {
  const session = await requireAuth();
  const { partnerId, submissionId } = await context!.params!;

  if (!ObjectId.isValid(submissionId)) {
    throw apiBadRequest('Invalid submission ID format');
  }

  const db = await connectToDatabase();
  const globalAdmin = isGlobalAdminSession(session);
  if (!globalAdmin) {
    await assertPartnerWorkspaceAccess(db, session, partnerId, 'manager');
  }

  // Find the submission
  const submission = await db
    .collection(COLLECTIONS.SUBMISSIONS)
    .findOne({ _id: new ObjectId(submissionId), ...PRIVACY_ERASURE_ACTIVE_FILTER });

  if (!submission) {
    throw apiNotFound('Submission not found');
  }

  // Verify submission belongs to this partner
  if (submission.partnerId !== partnerId) {
    throw apiBadRequest('Submission does not belong to this partner');
  }

  if (!globalAdmin) {
    // The events the photo is or was in; "remove from event" keeps the id in hiddenFromEvents. A deleted event still says whose photo it was.
    const eventIds = [submission.eventId, ...(submission.eventIds ?? []), ...(submission.hiddenFromEvents ?? [])].filter((id): id is string => typeof id === 'string' && id !== '');
    const filter = { eventId: { $in: eventIds } };
    const options = { projection: { partnerId: 1 } };
    const events = eventIds.length === 0 ? [] : [
      ...(await db.collection(COLLECTIONS.EVENTS).find(filter, options).toArray()),
      ...(await deletedCollection(db, COLLECTIONS.EVENTS).find(filter, options).toArray()),
    ];
    if (events.length === 0) throw apiForbidden('Only a global admin can hide this photo');
    if (!events.some((event) => event.partnerId === partnerId)) throw apiBadRequest('Submission does not belong to this partner');
  }

  // Hide from partner: set hiddenFromPartner flag and clear eventIds
  const result = await db
    .collection(COLLECTIONS.SUBMISSIONS)
    .updateOne(
      { _id: new ObjectId(submissionId), ...PRIVACY_ERASURE_ACTIVE_FILTER },
      {
        $set: {
          hiddenFromPartner: true,
          eventIds: [], // Clear all event associations
          updatedAt: new Date().toISOString()
        }
      }
    );

  if (result.modifiedCount === 0) {
    throw new Error('Failed to update submission');
  }

  // Count remaining visible submissions for this partner
  const remainingCount = await db
    .collection(COLLECTIONS.SUBMISSIONS)
    .countDocuments({
      partnerId: partnerId,
      isArchived: false,
      hiddenFromPartner: false
    });

  console.log(`✓ Removed submission ${submissionId} from partner ${partnerId} by ${session.user.email}`);

  return apiSuccess({
    message: 'Submission removed from partner and all its events',
    remainingSubmissions: remainingCount
  });
});
