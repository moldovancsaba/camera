import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorText } from './errors';

test('English says it in plain words too, never the technical text of the server or the browser', () => {
  assert.equal(errorText('en', 'userInfo must include both name and email'), 'Please give both your name and your e-mail address.');
  assert.equal(errorText('en', 'Something nobody planned'), 'An unexpected error occurred');
  for (const refused of ['This event is not taking photos right now', 'Event not found']) assert.equal(errorText('en', refused), 'This event is not taking photos right now');
  assert.match(errorText('en', 'Failed to fetch'), /internet connection/);
});

test('in Hungarian a known text is translated, a network failure gets its own text, an unknown text becomes the general one', () => {
  assert.equal(errorText('hu', 'Image data is required'), 'A kép hiányzik.');
  assert.equal(errorText('hu', 'Frame not found'), 'A keret nem található.');
  assert.equal(errorText('hu', 'Too many requests, please try again later'), 'Túl sok kérés, próbáld újra később.');
  assert.match(errorText('hu', 'Failed to fetch'), /szervert/);
  assert.match(errorText('hu', 'Load failed'), /szervert/);
  assert.equal(errorText('hu', 'Something nobody planned'), 'Váratlan hiba történt');
});
