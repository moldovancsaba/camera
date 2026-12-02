/**
 * Candidate selection of the unconsented-capture cleanup (`GET /api/internal/purge-unconsented-captures`, every 15 minutes) and its
 * read-only preview (`GET /api/admin/privacy/cleanup-preview`).
 *
 * WHY one place: the owner's opt-in rule (INV-A4) says every photo taken until 2026-12-01 counts as opt-in and is never erased for a
 * missing audit. Every bucket filter below carries `erasureEligibleClause()` (post-cutoff AND not owner-authorized), and the preview
 * reads the same filters, so what the operator sees is exactly what the cron would select.
 */

import type { Db, Document, WithId } from 'mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import {
  CONSENT_AUDIT_ERASURE_STATUSES,
  CONSENT_AUDIT_VALID_FILTER,
  CONSENT_UNKNOWN_FILTER,
  OPT_IN_CUTOFF_ISO,
  erasureEligibleClause,
  hasOwnerMediaUseAuthorization,
  isPreCutoffCapture,
} from '@/lib/events/consent-eligibility';
import { anonymousWithoutFinalContactMongoFilter } from '@/lib/submissions/guest-contact';
import { prioritizeErasureCandidates } from '@/lib/submissions/erasure-batch';
import { PRIVACY_ERASURE_ACTIVE_FILTER } from '@/lib/privacy/erasure';

export const CLEANUP_BATCH_SIZE = 40;
export const STALE_ERASURE_AFTER_MS = 30 * 60 * 1000;
const CONTACT_RETENTION_MS = 24 * 60 * 60 * 1000;
const PREVIEW_SAMPLE_LIMIT = 20;
const PREVIEW_CHECK_LIMIT = 1000;

export type CleanupBucket = 'consent_due' | 'consent_unknown' | 'audit_unverified' | 'identity_due' | 'legacy_no_contact';
export const CLEANUP_BUCKETS: readonly CleanupBucket[] = ['consent_due', 'consent_unknown', 'audit_unverified', 'identity_due', 'legacy_no_contact'];

export interface CleanupClock {
  /** ISO time of this run. */
  now: string;
  /** Anonymous captures created at or before this time are past their 24-hour contact hold. */
  contactRetentionCutoff: string;
  /** A claim older than this is stale and may be taken again. */
  staleErasureBefore: string;
}

export function cleanupClock(nowMs: number = Date.now()): CleanupClock {
  return {
    now: new Date(nowMs).toISOString(),
    contactRetentionCutoff: new Date(nowMs - CONTACT_RETENTION_MS).toISOString(),
    staleErasureBefore: new Date(nowMs - STALE_ERASURE_AFTER_MS).toISOString(),
  };
}

/** A filter narrowed to rows the cleanup may touch at all (post-cutoff, not owner-authorized). Used by every claim and state write. */
export function eligibleOnly(filter: Document): Document {
  return { $and: [filter, erasureEligibleClause()] };
}

const NOT_IN_RETENTION_ERASURE = { retentionStatus: { $nin: ['pending_erasure', 'erasing', 'erased'] } };

/** The five candidate filters; each one carries the opt-in cutoff clause. */
export function cleanupBucketFilters(clock: CleanupClock): Record<CleanupBucket, Document> {
  const { now, contactRetentionCutoff, staleErasureBefore } = clock;
  return {
    consent_due: eligibleOnly({
      $and: [
        {
          $or: [
            { consentStatus: 'pending', consentExpiresAt: { $lte: now } },
            {
              consentStatus: 'expiring',
              $or: [
                { 'metadata.consentErasureStartedAt': { $lte: staleErasureBefore } },
                { 'metadata.consentErasureStartedAt': { $exists: false } },
              ],
            },
          ],
        },
        NOT_IN_RETENTION_ERASURE,
        PRIVACY_ERASURE_ACTIVE_FILTER,
      ],
    }),
    consent_unknown: eligibleOnly({
      $and: [CONSENT_UNKNOWN_FILTER, NOT_IN_RETENTION_ERASURE, PRIVACY_ERASURE_ACTIVE_FILTER],
    }),
    audit_unverified: eligibleOnly({
      $and: [
        { consentStatus: { $in: [...CONSENT_AUDIT_ERASURE_STATUSES] }, $nor: [CONSENT_AUDIT_VALID_FILTER] },
        NOT_IN_RETENTION_ERASURE,
        PRIVACY_ERASURE_ACTIVE_FILTER,
      ],
    }),
    identity_due: eligibleOnly({
      $and: [
        {
          $or: [
            { retentionStatus: 'pending_erasure', retentionExpiresAt: { $lte: now } },
            {
              retentionStatus: 'erasing',
              $or: [
                { retentionErasureStartedAt: { $lte: staleErasureBefore } },
                { retentionErasureStartedAt: { $exists: false } },
              ],
            },
          ],
        },
        PRIVACY_ERASURE_ACTIVE_FILTER,
      ],
    }),
    // Legacy anonymous captures predate the explicit 24-hour marker. Derive the same deadline from createdAt, while excluding
    // finalized contacts and admin uploads.
    legacy_no_contact: eligibleOnly({
      $and: [
        anonymousWithoutFinalContactMongoFilter,
        { createdAt: { $lte: contactRetentionCutoff } },
        NOT_IN_RETENTION_ERASURE,
        PRIVACY_ERASURE_ACTIVE_FILTER,
      ],
    }),
  };
}

type SubmissionsReader = Pick<ReturnType<Db['collection']>, 'find' | 'countDocuments'>;

/**
 * The cron's batch: consent erasure first, then identity-only retries. A large, repeatedly failing identity backlog must not occupy
 * every batch and starve photos that have no valid consent evidence.
 */
export async function selectCleanupCandidates(db: Db, clock: CleanupClock, limit: number = CLEANUP_BATCH_SIZE): Promise<WithId<Document>[]> {
  const submissions = db.collection(COLLECTIONS.SUBMISSIONS) as unknown as SubmissionsReader;
  const filters = cleanupBucketFilters(clock);
  const sort = { retentionExpiresAt: 1, consentExpiresAt: 1, createdAt: 1 } as const;
  const consentPriorityDue = await submissions
    .find({ $or: [filters.consent_due, filters.consent_unknown, filters.audit_unverified] })
    .sort(sort)
    .limit(limit)
    .toArray();
  let lowerPriorityDue: WithId<Document>[] = [];
  if (consentPriorityDue.length < limit) {
    lowerPriorityDue = await submissions
      .find({
        $and: [
          { $or: [filters.identity_due, filters.legacy_no_contact] },
          ...(consentPriorityDue.length ? [{ _id: { $nin: consentPriorityDue.map((row) => row._id) } }] : []),
        ],
      })
      .sort(sort)
      .limit(limit - consentPriorityDue.length)
      .toArray();
  }
  return prioritizeErasureCandidates(consentPriorityDue, lowerPriorityDue, limit);
}

export interface CleanupPreview {
  version: 1;
  cutoff: string;
  candidates: Record<CleanupBucket, number>;
  /** Candidates the in-loop rule would refuse because they were taken before the cutoff. Must be 0. */
  preCutoffCandidates: number;
  /** Candidates the in-loop rule would refuse because they carry an owner authorization. Must be 0. */
  ownerAuthorizedCandidates: number;
  /** Pre-cutoff photos still held private by an older state; a release of them is a separate, owner-approved data step. */
  preCutoffHeld: { consentPending: number; consentExpiring: number; retentionPendingErasure: number; consentExpired: number };
  /** Last 8 characters of candidate ids (never a name, e-mail or address). */
  sampleRefs: string[];
}

/** Rows taken before the cutoff: the exact complement of the post-cutoff branch of `erasureEligibleClause` (missing createdAt included). */
const PRE_CUTOFF_FILTER: Document = {
  $nor: [
    { createdAt: { $type: 'string', $gte: OPT_IN_CUTOFF_ISO } },
    { createdAt: { $type: 'date', $gte: new Date(OPT_IN_CUTOFF_ISO) } },
  ],
};

/** Read-only: counts what the cron would select now, and checks the selection against the authoritative in-loop rule. Writes nothing. */
export async function buildCleanupPreview(db: Db, clock: CleanupClock): Promise<CleanupPreview> {
  const submissions = db.collection(COLLECTIONS.SUBMISSIONS) as unknown as SubmissionsReader;
  const filters = cleanupBucketFilters(clock);
  const counts = await Promise.all(CLEANUP_BUCKETS.map((bucket) => submissions.countDocuments(filters[bucket])));
  const candidates = Object.fromEntries(CLEANUP_BUCKETS.map((bucket, i) => [bucket, counts[i]])) as Record<CleanupBucket, number>;

  const rows = await submissions
    .find({ $or: CLEANUP_BUCKETS.map((bucket) => filters[bucket]) }, { projection: { _id: 1, createdAt: 1, mediaUseAuthorization: 1 } })
    .sort({ createdAt: 1 })
    .limit(PREVIEW_CHECK_LIMIT)
    .toArray();
  const preCutoffCandidates = rows.filter((row) => isPreCutoffCapture(row.createdAt)).length;
  const ownerAuthorizedCandidates = rows.filter((row) => hasOwnerMediaUseAuthorization(row, 'storage')).length;

  const held = (clause: Document) => submissions.countDocuments({ $and: [PRE_CUTOFF_FILTER, clause, PRIVACY_ERASURE_ACTIVE_FILTER] });
  const [consentPending, consentExpiring, retentionPendingErasure, consentExpired] = await Promise.all([
    held({ consentStatus: 'pending' }),
    held({ consentStatus: 'expiring' }),
    held({ retentionStatus: { $in: ['pending_erasure', 'erasing'] } }),
    held({ consentStatus: 'expired' }),
  ]);

  return {
    version: 1,
    cutoff: OPT_IN_CUTOFF_ISO,
    candidates,
    preCutoffCandidates,
    ownerAuthorizedCandidates,
    preCutoffHeld: { consentPending, consentExpiring, retentionPendingErasure, consentExpired },
    sampleRefs: rows.slice(0, PREVIEW_SAMPLE_LIMIT).map((row) => String(row._id).slice(-8)),
  };
}
