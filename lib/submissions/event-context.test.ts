import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from 'mongodb';
import { findSubmissionEvent, submissionLabels } from './event-context';

const dbWith = (event: object | null, asked: unknown[] = []) => ({ collection: () => ({ findOne: async (filter: unknown) => { asked.push(filter); return event; } }) }) as unknown as Db;

test('no id asks nothing and finds nothing; a short address finds the event', async () => {
  const asked: unknown[] = [];
  for (const id of [null, undefined, '', '  ', 7, { $ne: null }]) assert.equal(await findSubmissionEvent(dbWith({ _id: 'e' }, asked), id), null);
  assert.equal(asked.length, 0);
  assert.deepEqual(await findSubmissionEvent(dbWith({ _id: 'e' }, asked), ' derby '), { _id: 'e' });
  assert.deepEqual(asked, [{ $or: [{ eventId: 'derby' }, { shortUrlSlug: 'derby' }] }]);
});

test('the stored names: the UUID of the event, the partner document before the copy on the event, nothing without a partner', () => {
  const event = { _id: 'e', eventId: 'uuid-1', name: 'Derby', partnerId: 'P1', partnerName: 'Old name' };
  assert.deepEqual(submissionLabels(event, { name: 'Club' }, 'derby'), { eventId: 'uuid-1', eventName: 'Derby', partnerId: 'P1', partnerName: 'Club' });
  assert.equal(submissionLabels(event, null, 'derby').partnerName, 'Old name');
  assert.deepEqual(submissionLabels({ _id: 'e' }, null, ' e '), { eventId: 'e', eventName: null, partnerId: null, partnerName: null });
});
