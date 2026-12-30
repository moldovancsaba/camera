import { NextRequest } from 'next/server';
import { apiBadRequest, apiSuccess, checkRateLimit, RATE_LIMITS, withErrorHandler } from '@/lib/api';
import { connectToDatabase, connectToDatabaseByName } from '@/lib/db/mongodb';
import { PIPELINE_DATABASE } from '@/lib/fanmass/photo-results';
import { backupInventory } from '@/lib/privacy/backup-inventory';
import { requireCameraPrivacyResolver } from '@/lib/privacy/internal';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const dynamic = 'force-dynamic';

/** Read-only, service-authenticated: does any hand-made backup copy still hold a photo of this case? Counts and names only. */
export const POST = withErrorHandler(async (request: NextRequest) => {
  requireCameraPrivacyResolver(request);
  await checkRateLimit(request, RATE_LIMITS.INTERNAL_READ);
  const body = await request.json().catch(() => null) as { request_id?: unknown } | null;
  const requestId = typeof body?.request_id === 'string' ? body.request_id.trim().toLowerCase() : '';
  if (!UUID.test(requestId)) throw apiBadRequest('A valid request_id is required');

  const db = await connectToDatabase();
  const inventory = await backupInventory(db, [db, await connectToDatabaseByName(PIPELINE_DATABASE)], requestId);
  return apiSuccess({ version: 1, request_id: requestId, ...inventory });
});
