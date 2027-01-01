import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placesAfter } from './journey-back';

test('a new place is one further, a place already behind the user is a return to it', () => {
  const at = ['page:accept', 'page:who', 'camera', 'reframe'];
  assert.deepEqual(placesAfter(at, 'sent'), [...at, 'sent']);
  assert.deepEqual(placesAfter([...at, 'sent'], 'camera'), ['page:accept', 'page:who', 'camera'], 'the next photo: Back then leads to the pages before the camera, not to the photo already sent');
  assert.deepEqual(placesAfter(at, 'reframe'), at);
  assert.deepEqual(placesAfter([], 'camera'), ['camera']);
});
