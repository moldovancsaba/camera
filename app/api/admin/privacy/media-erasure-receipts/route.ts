/**
 * Read-only operator view of privacy media-erasure receipts (P0-25): which erasure cases still wait for their provider files to be deleted,
 * and, with `?probe=1`, whether each stored object still exists. Global admins with app access only (requireAdmin).
 * WHY: camera's production database is never read with `.env` credentials (CLAUDE.md section 10), and a deletion cannot be undone, so the
 * owner sees the stuck receipts here before they are re-driven, and the same view shows the outcome afterwards.
 * Never returns a URL, delete link, object key, name or e-mail: request ids (case UUIDs), 8-character photo refs, statuses and counts.
 * References are decrypted on the server only; without CAMERA_PRIVACY_MEDIA_KEY a receipt without tasks gets `taskCount: null`.
 *
 * GET /api/admin/privacy/media-erasure-receipts[?probe=1&limit=100]
 */

import { NextRequest } from 'next/server';
import type { Document } from 'mongodb';
import { apiBadRequest, apiSuccess, checkRateLimit, RATE_LIMITS, requireAdmin, withErrorHandler } from '@/lib/api';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { decryptMediaReferences, type EncryptedMediaReferences } from '@/lib/privacy/erasure';
import {
  MEDIA_WORKER_RELEASE,
  collectMediaReferences,
  probeMediaReference,
  type MediaDeleteTask,
  type MediaReference,
} from '@/lib/privacy/media-erasure';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const OPEN_STATUSES = ['media_pending', 'media_processing', 'media_review_required', 'media_failed'] as const;
const COUNTED_STATUSES = [...OPEN_STATUSES, 'media_erased'] as const;
const PROBE_LIMIT = 100;
const PROBE_CONCURRENCY = 3;

export interface MediaErasureReceiptRow {
  requestId: string;
  photoRef: string;
  status: string;
  createdAt: string | null;
  /** Older receipt the worker will not claim until it is approved (POST { approve_backlog: true } on the worker). */
  awaitingApproval: boolean;
  taskCount: number | null;
  tasksDone: number;
  errorCodes: string[];
  /** Only with ?probe=1, for objects not yet verified absent; left out when the call's probe budget is used up. */
  probe?: { present: number; absent: number; unknown: number };
}

function mediaKey(): string | null {
  const key = process.env.CAMERA_PRIVACY_MEDIA_KEY?.trim();
  return key && Buffer.byteLength(key, 'utf8') >= 32 ? key : null;
}

function references(receipt: Document, key: string | null): MediaReference[] | null {
  if (!key || !receipt.mediaReferences) return null;
  try {
    return collectMediaReferences(decryptMediaReferences(receipt.mediaReferences as EncryptedMediaReferences, key), process.env.BLOB_READ_WRITE_TOKEN);
  } catch {
    return null;
  }
}

async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(run))));
  return out;
}

export const GET = withErrorHandler(async (request: NextRequest) => {
  await requireAdmin(request);
  await checkRateLimit(request, RATE_LIMITS.INTERNAL_READ);
  const params = request.nextUrl.searchParams;
  const limitText = params.get('limit');
  const limit = limitText === null ? 100 : Number(limitText);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw apiBadRequest('limit must be a whole number from 1 to 200');
  const probe = params.get('probe') === '1';

  const db = await connectToDatabase();
  const receipts = db.collection(COLLECTIONS.PRIVACY_ERASURE_TOMBSTONES);
  const countValues = await Promise.all(COUNTED_STATUSES.map((status) => receipts.countDocuments({ status })));
  const counts = Object.fromEntries(COUNTED_STATUSES.map((status, i) => [status, countValues[i]]));

  const rows = await receipts
    .find(
      { status: { $in: [...OPEN_STATUSES] } },
      { projection: { _id: 1, requestId: 1, status: 1, createdAt: 1, mediaTasks: 1, mediaReferences: 1, mediaWorkerRelease: 1, mediaRedriveApprovedAt: 1, mediaLastErrorCode: 1 } },
    )
    .sort({ createdAt: 1, _id: 1 })
    .limit(limit)
    .toArray();

  const key = mediaKey();
  let probeBudget = probe ? PROBE_LIMIT : 0;
  const result: MediaErasureReceiptRow[] = [];
  for (const receipt of rows) {
    const tasks = Array.isArray(receipt.mediaTasks) ? (receipt.mediaTasks as MediaDeleteTask[]) : null;
    const refs = tasks && !probe ? null : references(receipt, key);
    const errorCodes = [
      ...new Set([
        ...(typeof receipt.mediaLastErrorCode === 'string' ? [receipt.mediaLastErrorCode] : []),
        ...(tasks ?? []).map((task) => task.lastErrorCode).filter((code): code is string => typeof code === 'string' && code !== ''),
      ]),
    ];
    const row: MediaErasureReceiptRow = {
      requestId: typeof receipt.requestId === 'string' ? receipt.requestId : '',
      photoRef: String(receipt._id).slice(-8),
      status: String(receipt.status),
      createdAt: typeof receipt.createdAt === 'string' ? receipt.createdAt : null,
      awaitingApproval: receipt.mediaWorkerRelease !== MEDIA_WORKER_RELEASE && typeof receipt.mediaRedriveApprovedAt !== 'string',
      taskCount: tasks ? tasks.length : refs ? refs.length : null,
      tasksDone: (tasks ?? []).filter((task) => task.status === 'deleted' || task.status === 'already_absent').length,
      errorCodes,
    };
    if (probe && refs) {
      // Only objects whose task is not yet verified absent are asked about, at most PROBE_LIMIT per call.
      const open = refs.filter((ref) => {
        const task = tasks?.find((t) => t.refIndex === ref.refIndex);
        return !task || (task.status !== 'deleted' && task.status !== 'already_absent');
      });
      if (open.length <= probeBudget) {
        probeBudget -= open.length;
        const states = await inBatches(open, PROBE_CONCURRENCY, (ref) => probeMediaReference(ref));
        row.probe = {
          present: states.filter((state) => state === 'present').length,
          absent: states.filter((state) => state === 'absent').length,
          unknown: states.filter((state) => state === 'unknown').length,
        };
      }
    }
    result.push(row);
  }

  return apiSuccess({ version: 1, counts, receipts: result });
});
