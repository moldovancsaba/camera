import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { GUEST_EVENT_FIELDS } from './guest-payload';

test('every event field the capture page reads is one the answer carries', () => {
  const page = readFileSync('app/capture/[eventId]/page.tsx', 'utf8');
  const read = new Set([...page.matchAll(/\beventData\??\.([a-zA-Z_]+)/g)].map((match) => match[1]));
  assert.ok(read.size > 20, 'the page still reads the answer as `eventData`');
  assert.deepEqual([...read].filter((field) => !(GUEST_EVENT_FIELDS as readonly string[]).includes(field)), []);
});
