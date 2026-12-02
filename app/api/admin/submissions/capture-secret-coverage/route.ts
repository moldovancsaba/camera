/**
 * Release gate of the photo-linking fix (P0-30 -> P0-31): how many photos captured since a given time carry a capture-secret hash.
 * Release B (link_account requires the secret) ships only when coverage = withHash / total is at least 0.99 for captures since release A
 * went live plus one hour, and at least 48 hours have passed. Global admins with app access only; counts only, writes nothing.
 *
 * GET /api/admin/submissions/capture-secret-coverage?since=<ISO time>
 *   -> { since, total, withHash, withoutHash }   (photos taken on an event, by the capture page)
 */

import { NextRequest } from 'next/server';
import { apiBadRequest, apiSuccess, checkRateLimit, RATE_LIMITS, requireAdmin, withErrorHandler } from '@/lib/api';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';

export const dynamic = 'force-dynamic';

export const GET = withErrorHandler(async (request: NextRequest) => {
  await requireAdmin(request);
  await checkRateLimit(request, RATE_LIMITS.INTERNAL_READ);
  const raw = request.nextUrl.searchParams.get('since') ?? '';
  const ms = Date.parse(raw);
  if (!raw || !Number.isFinite(ms)) throw apiBadRequest('since must be an ISO time');
  const since = new Date(ms).toISOString();
  const db = await connectToDatabase();
  const submissions = db.collection(COLLECTIONS.SUBMISSIONS);
  // Event captures only: editor gallery uploads never come from the capture page.
  const base = { createdAt: { $gte: since }, eventId: { $type: 'string' }, 'metadata.adminGalleryUpload': { $ne: true } };
  const [total, withHash] = await Promise.all([
    submissions.countDocuments(base),
    submissions.countDocuments({ ...base, captureSecretHash: { $type: 'string' } }),
  ]);
  return apiSuccess({ since, total, withHash, withoutHash: total - withHash });
});
