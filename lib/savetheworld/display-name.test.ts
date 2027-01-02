import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayNameOf } from './display-name';
import { pledgeLookupKey, verifyPledgeLookupKey } from './lookup-key';

test('the name a person gave is shown; an e-mail address or a word of the system never is', () => {
  assert.equal(displayNameOf({ guestContact: { name: ' Ann ' }, userName: 'x@example.com' }), 'Ann');
  assert.equal(displayNameOf({ guestContact: { name: 'x@example.com' }, userInfo: { name: 'Bea' } }), 'Bea');
  assert.equal(displayNameOf({ guestContact: null, userName: 'Cili' }), 'Cili');
  for (const userName of ['x@example.com', 'Ann <x@example.com>', 'NO USER', 'Registered User', 'Anonymous', '', '  ', null, 7]) assert.equal(displayNameOf({ userName }), null, String(userName));
  assert.equal(displayNameOf({ userName: 'a'.repeat(200) })?.length, 60);
});

test('a lookup key opens its own photo only, and there is none without a signing key', () => {
  const signing = 'a1b2c3'.repeat(8);
  const key = pledgeLookupKey('650000000000000000000001', signing);
  assert.equal(verifyPledgeLookupKey('650000000000000000000001', key, signing), true);
  assert.equal(verifyPledgeLookupKey('650000000000000000000002', key, signing), false);
  for (const bad of [null, undefined, '', 'x']) assert.equal(verifyPledgeLookupKey('650000000000000000000001', bad, signing), false);
  assert.equal(pledgeLookupKey('650000000000000000000001', null), null);
  assert.equal(verifyPledgeLookupKey('650000000000000000000001', '', null), false);
});
