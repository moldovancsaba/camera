import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { ObjectId } from 'mongodb';
import { erasureEligibleClause } from '@/lib/events/consent-eligibility';

type Doc = Record<string, unknown>;
type RouteModule = typeof import('./route');
const importRoute = (caseId: string) => import('./route?case=' + caseId) as Promise<RouteModule>;
const CLAUSE = JSON.stringify(erasureEligibleClause());
const CRON = 'c'.repeat(40);

/**
 * A collection that hands every row to the route whatever the filter (as if a filter had let it through), so the in-loop rule is what
 * is tested, and records every filter so the test can prove each one carries the opt-in cutoff clause.
 */
function fakeDb(rows: Doc[]) {
  const findFilters: Doc[] = [];
  const updateFilters: Doc[] = [];
  const updatedIds: string[] = [];
  const submissions = {
    find(filter: Doc) {
      findFilters.push(filter);
      const chain = { sort: () => chain, limit: () => chain, toArray: async () => rows.map((row) => ({ ...row })) };
      return chain;
    },
    async updateOne(filter: Doc, update: { $set?: Doc; $unset?: Doc }) {
      updateFilters.push(filter);
      const id = String(JSON.stringify(filter).match(/"_id":"([a-f0-9]{24})"/)?.[1] ?? '');
      const row = rows.find((candidate) => String(candidate._id) === id);
      if (!row) return { matchedCount: 0, modifiedCount: 0 };
      updatedIds.push(id);
      for (const [key, value] of Object.entries(update.$set ?? {})) row[key] = value;
      for (const key of Object.keys(update.$unset ?? {})) delete row[key];
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
  return { db: { collection: () => submissions }, findFilters, updateFilters, updatedIds };
}

function setup(t: import('node:test').TestContext, rows: Doc[]) {
  const fake = fakeDb(rows);
  const deletedFiles: string[] = [];
  process.env.CRON_SECRET = CRON;
  t.mock.module('@/lib/db/mongodb', { exports: { connectToDatabase: async () => fake.db } });
  t.mock.module('@/lib/submissions/delete-files', {
    exports: { deleteSubmissionFiles: async (_db: unknown, row: Doc) => (deletedFiles.push(String(row._id)), { imgbbFailed: 0 }) },
  });
  t.mock.module('@/lib/admin/defaults-rollout', { exports: { getDefaultsRollout: async () => ({}) } });
  t.mock.module('@/lib/events/consent-audit-verification', { exports: { hasVerifiedConsentAudit: async () => false } });
  return { ...fake, deletedFiles };
}

const get = () => new NextRequest('http://localhost/api/internal/purge-unconsented-captures', { headers: { authorization: `Bearer ${CRON}` } });
const id = () => new ObjectId().toHexString();
const past = '2026-11-01T00:00:00.000Z';

test('pre-cutoff photos in every bucket are never claimed, erased or expired; a post-cutoff unaudited photo is erased as before', async (t) => {
  const protectedRows: Doc[] = [
    // audit_unverified: received without an audit, ISO string createdAt
    { _id: id(), createdAt: '2026-11-20T10:00:00.000Z', consentStatus: 'received', consents: [], userId: 'u1', imageUrl: 'https://x.example/a.jpg' },
    // consent_due: pending with a past deadline, BSON Date createdAt
    { _id: id(), createdAt: new Date('2026-11-25T10:00:00.000Z'), consentStatus: 'pending', consentExpiresAt: past, userId: 'u2', imageUrl: 'https://x.example/b.jpg' },
    // consent_unknown: no status, no createdAt at all
    { _id: id(), userId: 'u3', imageUrl: 'https://x.example/c.jpg' },
    // legacy_no_contact: anonymous, no contact, old
    { _id: id(), createdAt: '2026-10-10T10:00:00.000Z', consentStatus: 'received', consents: [{ pageId: 'p', pageType: 'accept', checkboxText: 'ok', accepted: true, acceptedAt: past }], userId: 'anonymous', imageUrl: 'https://x.example/d.jpg' },
    // identity_due: pending_erasure with a past deadline
    { _id: id(), createdAt: '2026-11-30T23:59:59.999Z', retentionStatus: 'pending_erasure', retentionExpiresAt: past, userId: 'anonymous', imageUrl: 'https://x.example/e.jpg' },
  ];
  const snapshot = JSON.stringify(protectedRows);
  const erased: Doc = { _id: id(), createdAt: '2026-12-01T08:00:00.000Z', consentStatus: 'received', consents: [], userId: 'u9', imageUrl: 'https://x.example/f.jpg' };
  const { findFilters, updateFilters, updatedIds, deletedFiles } = setup(t, [...protectedRows, erased]);
  const { GET } = await importRoute('cutoff');

  const response = await GET(get());
  assert.equal(response.status, 200);
  const data = ((await response.json()) as { data: Record<string, number> }).data;
  assert.equal(data.skippedProtected, 5);
  assert.equal(data.deleted, 1);
  assert.equal(data.erasedNoConsent, 1);

  assert.equal(JSON.stringify(protectedRows), snapshot, 'no protected row changed');
  assert.deepEqual([...new Set(updatedIds)], [String(erased._id)]);
  assert.deepEqual(deletedFiles, [String(erased._id)]);
  assert.equal(erased.consentStatus, 'expired');
  assert.equal(erased.imageUrl, undefined);

  assert.ok(findFilters.length > 0);
  for (const filter of [...findFilters, ...updateFilters]) {
    assert.ok(JSON.stringify(filter).includes(CLAUSE), 'every candidate and claim filter carries the opt-in cutoff clause');
  }
});

test('an owner-authorized post-cutoff photo is skipped', async (t) => {
  const row: Doc = {
    _id: id(),
    createdAt: '2026-12-02T08:00:00.000Z',
    consentStatus: 'received',
    consents: [],
    mediaUseAuthorization: {
      version: 1, source: 'event_owner_instruction', status: 'active', eventId: 'e1',
      authorizationId: '123e4567-e89b-12d3-a456-426614174000', grantedAt: '2026-12-02T09:00:00.000Z', scopes: ['storage'],
    },
  };
  const { updatedIds } = setup(t, [row]);
  const { GET } = await importRoute('owner');
  const data = ((await (await GET(get())).json()) as { data: Record<string, number> }).data;
  assert.equal(data.skippedProtected, 1);
  assert.equal(data.deleted, 0);
  assert.deepEqual(updatedIds, []);
  assert.equal(row.consentStatus, 'received');
});
