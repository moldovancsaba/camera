/**
 * Moves pictures that are still served from ImgBB to our own store, a small batch at a time (lib/storage/serving-move.ts). Called by the cron of vercel.json with Vercel's
 * `Authorization: Bearer <CRON_SECRET>`; fails closed (403) without it. Nothing is deleted.
 */

import { NextRequest } from 'next/server';
import { apiForbidden, apiSuccess, withErrorHandler } from '@/lib/api';
import { connectToDatabase } from '@/lib/db/mongodb';
import { checkSharedSecret, logSharedSecretRejection } from '@/lib/security/safeEqual';
import { runServingMove } from '@/lib/storage/serving-move';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = withErrorHandler(async (request: NextRequest) => {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
  const check = checkSharedSecret(process.env.CRON_SECRET?.trim(), token);
  if (check !== 'ok') {
    if (check !== 'not_configured') logSharedSecretRejection('serving move cron', 'CRON_SECRET', check);
    throw apiForbidden();
  }
  const result = await runServingMove(await connectToDatabase());
  if (result.photos.moved + result.photos.failed + result.library.moved + result.library.failed > 0) console.log('[serving-move]', JSON.stringify(result));
  return apiSuccess(result);
});
