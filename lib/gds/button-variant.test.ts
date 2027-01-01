import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveButtonVariant } from './button-variant';

test('the admin button meanings are drawn differently, and library variants pass through', () => {
  assert.deepEqual(resolveButtonVariant({ variant: 'primary' }), { variant: 'filled' });
  assert.deepEqual(resolveButtonVariant({ variant: 'secondary' }), { variant: 'default' });
  assert.deepEqual(resolveButtonVariant({ variant: 'danger' }), { variant: 'outline', color: 'red', 'data-tone': 'danger' });
  assert.deepEqual(resolveButtonVariant({ variant: 'light', color: 'blue' }), { variant: 'light', color: 'blue' });
});
