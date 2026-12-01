/**
 * Retries the pushes to messmass that failed (register 545). A failed counter push or link stats push marks its event `counterSync.retryPending` or
 * `shortLinkSync.retryPending` (lib/analytics/counters-sync.ts, lib/short-links/sync.ts); before this job such an event kept old numbers in messmass until
 * its next photo, decision or visit. Every 15 minutes (vercel.json, CRON_SECRET) this runs the ordinary sync again for up to BATCH_SIZE marked events; a good
 * push clears the mark, a failed one leaves it for the next run. Camera sends whole totals, so a repeated push changes nothing in messmass.
 */

import { NextRequest } from 'next/server';
import type { ObjectId } from 'mongodb';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { apiForbidden, apiSuccess, withErrorHandler } from '@/lib/api';
import { checkSharedSecret, logSharedSecretRejection } from '@/lib/security/safeEqual';
import { syncEventCounters } from '@/lib/analytics/counters-sync';
import { syncLinkStats } from '@/lib/short-links/sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// ponytail: a fixed batch; an event whose push keeps failing is tried every 15 minutes forever. Add a give-up count if that ever floods the logs.
const BATCH_SIZE = 20;

type MarkedEvent = { _id: ObjectId; eventId: string; messmassEventId?: string | null; counterSync?: { retryPending?: boolean }; shortLinkSync?: { retryPending?: boolean } };

export const GET = withErrorHandler(async (request: NextRequest) => {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() || '';
  const auth = checkSharedSecret(process.env.CRON_SECRET?.trim(), token);
  if (auth !== 'ok') {
    if (auth === 'not_configured') console.warn('[internal-auth] messmass sync retry: CRON_SECRET is not configured; the retry stays disabled (fail closed)');
    else logSharedSecretRejection('messmass sync retry', 'CRON_SECRET', auth);
    throw apiForbidden();
  }

  const db = await connectToDatabase();
  const marked = await db.collection<MarkedEvent>(COLLECTIONS.EVENTS)
    .find({ $or: [{ 'counterSync.retryPending': true }, { 'shortLinkSync.retryPending': true }] }, { projection: { _id: 1, eventId: 1, messmassEventId: 1, counterSync: 1, shortLinkSync: 1 } })
    .limit(BATCH_SIZE)
    .toArray();

  const results: Record<string, number> = {};
  const count = (key: string) => { results[key] = (results[key] ?? 0) + 1; };
  const events = db.collection(COLLECTIONS.EVENTS);
  for (const event of marked) {
    if (event.counterSync?.retryPending) {
      const result = await syncEventCounters(db, event);
      count(`counters_${result}`);
      // Counters switched off or the event unlinked since the failure: nothing is owed any more, so the mark goes.
      if (result === 'disabled' || result === 'not_linked') await events.updateOne({ _id: event._id }, { $unset: { 'counterSync.retryPending': '' } });
    }
    if (event.shortLinkSync?.retryPending) {
      const result = await syncLinkStats(db, event).catch(() => 'failed' as const);
      count(`links_${result}`);
      if (result === 'not_linked' || result === 'not_tracked') await events.updateOne({ _id: event._id }, { $unset: { 'shortLinkSync.retryPending': '' } });
    }
  }
  return apiSuccess({ events: marked.length, results });
});
