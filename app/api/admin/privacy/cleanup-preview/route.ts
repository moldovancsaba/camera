/**
 * Read-only preview of the unconsented-capture cleanup: what the 15-minute cron would select right now, and a check that none of it is
 * protected by the owner's opt-in rule (taken before 2026-12-01 or owner-authorized). Global admins with app access only.
 * WHY: camera's production database is never read with `.env` credentials (CLAUDE.md section 10), so the production check goes through
 * this route. It answers counts and 8-character id suffixes only, never a name, e-mail, address or consent text, and writes nothing.
 *
 * GET /api/admin/privacy/cleanup-preview -> { version, cutoff, candidates, preCutoffCandidates, ownerAuthorizedCandidates, preCutoffHeld, sampleRefs }
 */

import { NextRequest } from 'next/server';
import { apiSuccess, checkRateLimit, RATE_LIMITS, requireAdmin, withErrorHandler } from '@/lib/api';
import { connectToDatabase } from '@/lib/db/mongodb';
import { buildCleanupPreview, cleanupClock } from '@/lib/privacy/consent-cleanup';

export const dynamic = 'force-dynamic';

export const GET = withErrorHandler(async (request: NextRequest) => {
  await requireAdmin(request);
  await checkRateLimit(request, RATE_LIMITS.INTERNAL_READ);
  const db = await connectToDatabase();
  return apiSuccess(await buildCleanupPreview(db, cleanupClock()));
});
