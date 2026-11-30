import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BULK_CONSENT_STAMP_AT, classifyStampedSubmission, isBulkStamped, submissionRepairUpdate } from './bulk-consent-stamp-repair';

const now = new Date('2026-11-30T10:00:00.000Z');
const stamped = (extra: Record<string, unknown> = {}) => ({ consentStatus: 'given', marketingConsent: true, optIn: { received: true, recordedAt: BULK_CONSENT_STAMP_AT }, ...extra });

test('only the exact bulk timestamp counts as stamped', () => {
  assert.equal(isBulkStamped(stamped()), true);
  assert.equal(isBulkStamped({ optIn: { recordedAt: '2026-11-21T17:17:00.000Z' } }), false);
  assert.equal(isBulkStamped({}), false);
});

test('surviving lack-of-consent markers win over everything, even a verified audit', () => {
  assert.equal(classifyStampedSubmission(stamped({ metadata: { consentExpiredForLackOfConsent: true } }), true), 'expired');
  assert.equal(classifyStampedSubmission(stamped({ consentExpiredAt: new Date() }), true), 'expired');
  assert.equal(classifyStampedSubmission(stamped({ metadata: { consentAuditMissing: true } }), true), 'expired');
});

test('a recorded deadline with its reason is pending; a verified audit is received; nothing else is proof', () => {
  assert.equal(classifyStampedSubmission(stamped({ consentExpiresAt: new Date(), consentPendingReason: 'acceptance' }), true), 'pending');
  assert.equal(classifyStampedSubmission(stamped(), true), 'received');
  assert.equal(classifyStampedSubmission(stamped(), false), 'unknown');
  assert.equal(classifyStampedSubmission(stamped({ consentExpiresAt: new Date() }), false), 'unknown');
});

test('every repair restores a Camera status and removes the two fields Camera never writes', () => {
  for (const group of ['expired', 'pending', 'received'] as const) {
    const update = submissionRepairUpdate(group, 'skip', now)!;
    assert.equal(update.$set.consentStatus, group);
    assert.deepEqual(update.$unset, { marketingConsent: '', optIn: '' });
    assert.equal('marketingConsent' in update.$set, false);
  }
});

test('unknown is untouched unless the owner chose pending, which hides it and starts the 24 h deadline', () => {
  assert.equal(submissionRepairUpdate('unknown', 'skip', now), null);
  const update = submissionRepairUpdate('unknown', 'pending', now)!;
  assert.equal(update.$set.consentStatus, 'pending');
  assert.equal(update.$set.consentPendingReason, 'audit');
  assert.equal(update.$set.isShareVisible, false);
  assert.equal(update.$set.isSlideshowEligible, false);
  assert.equal((update.$set.consentExpiresAt as Date).toISOString(), '2026-12-01T10:00:00.000Z');
});
