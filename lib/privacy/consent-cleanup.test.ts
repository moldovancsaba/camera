import assert from 'node:assert/strict';
import { test } from 'node:test';
import { erasureEligibleClause } from '@/lib/events/consent-eligibility';
import { CLEANUP_BUCKETS, cleanupBucketFilters, cleanupClock, eligibleOnly } from './consent-cleanup';

const clause = JSON.stringify(erasureEligibleClause());

test('eligibleOnly wraps a filter with the opt-in cutoff clause', () => {
  assert.deepEqual(eligibleOnly({ _id: 'x' }), { $and: [{ _id: 'x' }, erasureEligibleClause()] });
});

test('every cleanup bucket filter carries the opt-in cutoff clause', () => {
  const filters = cleanupBucketFilters(cleanupClock(Date.parse('2026-12-02T12:00:00.000Z')));
  assert.deepEqual(Object.keys(filters).sort(), [...CLEANUP_BUCKETS].sort());
  for (const bucket of CLEANUP_BUCKETS) {
    assert.ok(JSON.stringify(filters[bucket]).includes(clause), `${bucket} must carry erasureEligibleClause()`);
  }
});

test('the clock gives the 24-hour contact cutoff and the 30-minute stale claim time', () => {
  const clock = cleanupClock(Date.parse('2026-12-02T12:00:00.000Z'));
  assert.equal(clock.now, '2026-12-02T12:00:00.000Z');
  assert.equal(clock.contactRetentionCutoff, '2026-12-01T12:00:00.000Z');
  assert.equal(clock.staleErasureBefore, '2026-12-02T11:30:00.000Z');
});
