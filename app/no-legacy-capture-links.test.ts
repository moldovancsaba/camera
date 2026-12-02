// WHAT: no page or component links to the bare `/capture` address any more.
// WHY: `/capture` was a second, consent-less capture journey (P0-29): it told the user a photo was saved that the cleanup erased within
//      minutes. It now redirects to `/`, and every capture link must name its event (`/capture/<eventId>`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { globSync, readFileSync } from 'node:fs';

test('no source file under app, components or lib has a bare /capture string literal', () => {
  const files = globSync(['app/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}', 'lib/**/*.{ts,tsx}']).filter((file) => !/\.test\.tsx?$/.test(file));
  assert.ok(files.length > 100);
  const offenders = files.filter((file) => /['"`]\/capture['"`]/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(offenders, []);
});
