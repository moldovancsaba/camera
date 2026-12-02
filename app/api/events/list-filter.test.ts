import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEventListFilter } from './list-filter';

const partner = { isGlobalAdmin: false, accessiblePartnerIds: ['p1', 'p2'], partnerId: null, search: null, active: null };

test('foreign partnerId gives an empty $in for a partner user', () => {
  assert.deepEqual(buildEventListFilter({ ...partner, partnerId: 'p9' }).partnerId, { $in: [] });
});

test('own partnerId is kept', () => {
  assert.equal(buildEventListFilter({ ...partner, partnerId: 'p2' }).partnerId, 'p2');
});

test('no partnerId gives the accessible set', () => {
  assert.deepEqual(buildEventListFilter(partner).partnerId, { $in: ['p1', 'p2'] });
  assert.deepEqual(buildEventListFilter({ ...partner, accessiblePartnerIds: [] }).partnerId, { $in: [] });
});

test('global admin keeps any partnerId, and has no scope without one', () => {
  assert.equal(buildEventListFilter({ ...partner, isGlobalAdmin: true, partnerId: 'p9' }).partnerId, 'p9');
  assert.equal(buildEventListFilter({ ...partner, isGlobalAdmin: true }).partnerId, undefined);
});

test('search is escaped', () => {
  assert.deepEqual(buildEventListFilter({ ...partner, search: 'AC Milan (U19)' }).name, { $regex: 'AC Milan \\(U19\\)', $options: 'i' });
});

test('active=false is kept inside the scope', () => {
  const filter = buildEventListFilter({ ...partner, active: 'false' });
  assert.equal(filter.isActive, false);
  assert.deepEqual(filter.partnerId, { $in: ['p1', 'p2'] });
});
