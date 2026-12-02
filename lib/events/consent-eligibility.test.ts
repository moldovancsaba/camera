import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONSENT_AUDIT_ERASURE_STATUSES,
  OPT_IN_CUTOFF_ISO,
  erasureEligibleClause,
  isPreCutoffCapture,
  isProtectedFromConsentErasure,
  requiresConsentAuditErasure,
} from './consent-eligibility';

const POST = '2026-12-02T10:00:00.000Z';

const validAudit = [{
  pageId: 'terms',
  pageType: 'accept',
  checkboxText: 'I agree',
  accepted: true,
  acceptedAt: '2026-10-22T00:00:00.000Z',
}];

describe('consent audit erasure eligibility', () => {
  it('includes legacy received and expired states', () => {
    assert.deepEqual(CONSENT_AUDIT_ERASURE_STATUSES, ['received', 'expired']);
    for (const consentStatus of CONSENT_AUDIT_ERASURE_STATUSES) {
      assert.equal(requiresConsentAuditErasure({ consentStatus, consents: [], createdAt: POST }), true);
      assert.equal(requiresConsentAuditErasure({ consentStatus, consents: validAudit, createdAt: POST }), false);
    }
  });

  it('does not bypass the 24-hour pending-consent window', () => {
    assert.equal(requiresConsentAuditErasure({ consentStatus: 'pending', consents: [], createdAt: POST }), false);
    assert.equal(requiresConsentAuditErasure({ consentStatus: 'expiring', consents: [], createdAt: POST }), false);
  });

  it('never asks to erase a photo taken before the opt-in cutoff, whatever its audit', () => {
    assert.equal(requiresConsentAuditErasure({ consentStatus: 'received', consents: [], createdAt: '2026-11-30T23:59:59.999Z' }), false);
    assert.equal(requiresConsentAuditErasure({ consentStatus: 'expired', consents: [], createdAt: new Date('2026-10-01T00:00:00Z') }), false);
    assert.equal(requiresConsentAuditErasure({ consentStatus: 'received', consents: [] }), false, 'missing createdAt is kept');
  });
});

const ownerGrant = {
  version: 1,
  source: 'event_owner_instruction',
  status: 'active',
  eventId: 'event-1',
  authorizationId: '123e4567-e89b-12d3-a456-426614174000',
  grantedAt: '2026-12-01T19:22:00.000Z',
  scopes: ['storage'],
};

describe('opt-in cutoff (every photo taken until 2026-12-01 is opt-in)', () => {
  it('reads ISO strings, offsets, Dates and unknown values', () => {
    assert.equal(OPT_IN_CUTOFF_ISO, '2026-12-01T00:00:00.000Z');
    assert.equal(isPreCutoffCapture('2026-11-30T23:59:59.999Z'), true);
    assert.equal(isPreCutoffCapture('2026-12-01T00:00:00.000Z'), false, 'the cutoff itself is post-cutoff');
    assert.equal(isPreCutoffCapture('2026-12-01T00:00:00.001Z'), false);
    assert.equal(isPreCutoffCapture('2026-12-01T00:30:00+01:00'), true, 'an offset string is compared by its instant');
    assert.equal(isPreCutoffCapture(new Date('2026-11-15T00:00:00Z')), true);
    assert.equal(isPreCutoffCapture(new Date('2026-12-05T00:00:00Z')), false);
    assert.equal(isPreCutoffCapture(undefined), true);
    assert.equal(isPreCutoffCapture(null), true);
    assert.equal(isPreCutoffCapture('garbage'), true);
  });

  it('protects pre-cutoff rows and owner-authorized rows', () => {
    assert.equal(isProtectedFromConsentErasure({ createdAt: '2026-11-01T00:00:00Z' }), true);
    assert.equal(isProtectedFromConsentErasure({ createdAt: POST }), false);
    assert.equal(isProtectedFromConsentErasure({ createdAt: POST, mediaUseAuthorization: ownerGrant }), true);
    assert.equal(isProtectedFromConsentErasure({ createdAt: POST, mediaUseAuthorization: { ...ownerGrant, status: 'revoked' } }), false, 'only an active grant exempts');
  });

  it('the Mongo clause selects post-cutoff string or Date rows without an owner grant', () => {
    const text = JSON.stringify(erasureEligibleClause());
    assert.ok(text.includes('"$type":"string","$gte":"2026-12-01T00:00:00.000Z"'));
    assert.ok(text.includes('"$type":"date"'));
    assert.ok(text.includes('"$nor":[{"mediaUseAuthorization.version":1'));
  });
});
