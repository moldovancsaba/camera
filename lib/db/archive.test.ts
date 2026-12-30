/**
 * Deleting an event or partner can be undone (camera#812): the routes and the archive, end to end.
 * On a real MongoDB, with its transactions: start a local replica set and run with ARCHIVE_TEST_MONGO='mongodb://127.0.0.1:27099/?directConnection=true'. Any other host is refused.
 */
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { after, test, type TestContext } from 'node:test';
import { MongoClient, ObjectId, type Db } from 'mongodb';
import { NextRequest } from 'next/server';
import { fakeDb } from '@/lib/library/fake-db';

const apiReal = await import('@/lib/api');
const authorizationReal = await import('@/lib/partners/authorization');

const address = process.env.ARCHIVE_TEST_MONGO;
if (address && !address.startsWith('mongodb://127.0.0.1:')) throw new Error('ARCHIVE_TEST_MONGO must be a local database');
const client = address ? await new MongoClient(address).connect() : null;
after(() => client?.close());

const EVENT = new ObjectId();
const PARTNER = new ObjectId();
const event = { _id: EVENT, eventId: 'e1', name: 'Derby', partnerId: 'P', partnerName: 'Club', messmassEventId: 'm1', isActive: true, frames: [{ frameId: 'f1', isActive: true }] };
const partner = { _id: PARTNER, partnerId: 'P', name: 'Club', messmassPartnerId: 'mp1', isActive: true };
let run = 0;

async function setup(t: TestContext, admin = true) {
  const seed = { events: [event], partners: [partner], submissions: [{ _id: new ObjectId(), eventId: 'e1' }] };
  let db: Db;
  if (client) {
    db = client.db('camera_archive_test');
    await db.dropDatabase();
    for (const [name, docs] of Object.entries(seed)) await db.collection(name).insertMany(docs);
  } else db = fakeDb(seed).db;
  const session = { appRole: admin ? 'admin' : 'user', user: { id: 'user-1', email: 'a@example.com', name: 'A' } };
  t.mock.module('server-only', { exports: {} });
  t.mock.module('@/lib/db/mongodb', { exports: { connectToDatabase: async () => db } });
  t.mock.module('@/lib/api', {
    exports: {
      ...apiReal,
      requireAuth: async () => session,
      requireAdmin: async () => { if (!admin) throw apiReal.apiForbidden('Admin access required for this app'); return session; },
    },
  });
  t.mock.module('@/lib/partners/authorization', { exports: { ...authorizationReal, getPartnerScopedAccessForEvent: async () => ({ allowed: false }) } });
  const suffix = `?archive=${++run}`;
  const { DELETE: deleteEvent } = await import('../../app/api/events/[eventId]/route' + suffix);
  const { DELETE: deletePartner } = await import('../../app/api/partners/[partnerId]/route' + suffix);
  const { POST: restoreEvent } = await import('../../app/api/events/[eventId]/restore/route' + suffix);
  const { POST: restorePartner } = await import('../../app/api/partners/[partnerId]/restore/route' + suffix);
  const request = () => new NextRequest('http://localhost/x', { method: 'POST' });
  return {
    db,
    all: (name: string) => db.collection(name).find({}).toArray(),
    deleteEvent: (id = String(EVENT)): Promise<Response> => deleteEvent(request(), { params: Promise.resolve({ eventId: id }) }),
    restoreEvent: (id = String(EVENT)): Promise<Response> => restoreEvent(request(), { params: Promise.resolve({ eventId: id }) }),
    deletePartner: (): Promise<Response> => deletePartner(request(), { params: Promise.resolve({ partnerId: String(PARTNER) }) }),
    restorePartner: (): Promise<Response> => restorePartner(request(), { params: Promise.resolve({ partnerId: String(PARTNER) }) }),
  };
}

test('a deleted event leaves the live collection whole, keeps its photos, and comes back exactly as it was', async (t) => {
  const at = await setup(t);
  assert.equal((await at.deleteEvent()).status, 200);
  assert.deepEqual(await at.all('events'), []);
  assert.equal((await at.all('submissions')).length, 1);
  const { listArchived } = await import('./archive');
  assert.deepEqual((await listArchived(at.db, 'events')).map(({ name, detail }) => ({ name, detail })), [{ name: 'Derby', detail: 'Club' }]);
  const [entry] = await at.all('events_deleted');
  assert.equal(entry.archive.archivedBy, 'user-1');
  assert.equal((await at.deleteEvent()).status, 404);

  assert.equal((await at.restoreEvent()).status, 200);
  assert.deepEqual(await at.all('events'), [event]);
  assert.deepEqual(await listArchived(at.db, 'events'), []);
  assert.equal((await at.restoreEvent()).status, 404);
});

test('a second delete replaces the copy and keeps the history', async (t) => {
  const at = await setup(t);
  await at.deleteEvent();
  await at.restoreEvent();
  await at.db.collection('events').updateOne({ _id: EVENT }, { $set: { name: 'Derby 2' }, $unset: { frames: '' } });
  assert.equal((await at.deleteEvent()).status, 200);
  const [entry] = await at.all('events_deleted');
  assert.equal(entry.name, 'Derby 2');
  assert.equal('frames' in entry, false);
  assert.equal(entry.archive.history.length, 1);
  assert.equal((await at.restoreEvent()).status, 200);
});

test('an event whose partner is deleted waits for the partner; a partner with events is not deleted', async (t) => {
  const at = await setup(t);
  assert.equal((await at.deletePartner()).status, 409);
  await at.deleteEvent();
  assert.equal((await at.deletePartner()).status, 200);
  const refused = await at.restoreEvent();
  assert.equal(refused.status, 409);
  assert.match(((await refused.json()) as { error: string }).error, /Restore the partner first/);
  assert.equal((await at.restorePartner()).status, 200);
  assert.deepEqual(await at.all('partners'), [partner]);
  assert.equal((await at.restoreEvent()).status, 200);
});

test('a restore that collides changes nothing', async (t) => {
  const at = await setup(t);
  await at.deleteEvent();
  await at.deletePartner();
  await at.db.collection('partners').insertMany([{ _id: new ObjectId(), partnerId: 'P2', name: 'Club', messmassPartnerId: 'mp1' }, { _id: new ObjectId(), partnerId: 'P', name: 'x' }]);
  assert.equal((await at.restorePartner()).status, 409);
  await at.db.collection('events').insertMany([{ ...event, name: 'Taken' }]);
  assert.equal((await at.restoreEvent()).status, 409);
  assert.equal((await at.all('events'))[0].name, 'Taken');
  assert.equal((await at.all('events_deleted'))[0].archive.restoredAt, undefined);
});

test('someone who is not an admin can neither delete nor restore, and a bad id is refused', async (t) => {
  const at = await setup(t, false);
  for (const response of [await at.deleteEvent(), await at.deletePartner(), await at.restoreEvent(), await at.restorePartner()]) assert.equal(response.status, 403);
  assert.equal((await at.all('events')).length, 1);
  t.mock.reset();
  const admin = await setup(t);
  assert.equal((await admin.restoreEvent('nope')).status, 400);
});

test('messmass sending a deleted event again does not make a second, empty one', async (t) => {
  const at = await setup(t);
  await at.deleteEvent();
  const { provisionEvent } = await import('../messmass/provision');
  const answer = await provisionEvent({ messmassEventId: 'm1', messmassPartnerId: 'mp1', eventName: 'Derby' });
  assert.deepEqual(answer, { eventId: 'e1', mongoId: String(EVENT), partnerId: 'P', created: false });
  assert.deepEqual(await at.all('events'), []);
});

test('no code deletes an event or partner for good (only the end-to-end test cleanup does)', () => {
  const files = execSync("git ls-files 'app/**/*.ts' 'lib/**/*.ts'", { encoding: 'utf8' }).trim().split('\n');
  const hard = /COLLECTIONS\.(EVENTS|PARTNERS)\)\s*\.(deleteOne|deleteMany|findOneAndDelete)\(/;
  assert.deepEqual(files.filter((file) => existsSync(file) && hard.test(readFileSync(file, 'utf8')) && file !== 'app/api/e2e/cleanup/route.ts'), []);
});
