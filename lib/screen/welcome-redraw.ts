/**
 * The welcome page screen picture follows its sources (issue 327; plan items 24 and 28: "regenerated automatically whenever a source element changes. It is always the latest generated").
 *
 * The picture (`Event.welcomeScreen`, lib/screen/welcome-screen-store.ts) is drawn from the default slideshow's screen design, the event's colours and font, its frame and the sample selfie in the
 * window. A slideshow save and the buttons of the Welcome page screen card already draw it. This module draws it again when one of the other sources is **changed by an editor**: the event's
 * colours (brand colours, the Start button's colours), its generated frame (which carries the messmass style snapshot, so also the colours and the font that come from messmass), and the sample
 * selfie at the event or partner level. It is called from the places those are written (see the callers of `scheduleWelcomeRedraw`).
 *
 * **An event that has no picture gets the default one by itself (owner answer 617, 2026-12-03: the default rule, "wherever an element is missing the default is used", with nothing to run by
 * hand).** Events made before mid-October never had the picture; they got it only through the backfill card, which was never run. Now the first read of such an event (the capture page, the editor:
 * `GET /api/events/[eventId]`) asks for it with `scheduleDefaultWelcomeScreen`: after the response it makes the event's default slideshow when it has none and draws the picture, exactly as the
 * backfill and a new event do (`backfillEvent`, `lib/screen/welcome-backfill.ts`). From then on the event has the picture, its users get the default welcome page (when the event gets the journey
 * defaults) or the picture on its own welcome page that has none, and the redraw on a change below keeps it current. A page's own picture always wins and is never touched. The visit that starts
 * the draw is answered at once with what the event has now; the draw takes a few seconds and the next read shows the picture. Guards: one try per event at a time on all server instances and at
 * most one every `MISSING_RETRY_MS` (the try is recorded on the event as `welcomeScreenTriedAt`, so two instances never make two default slideshows), and nothing in the first
 * `MISSING_NEW_EVENT_GRACE_MS` of a new event (its creation draws it, lib/screen/new-event-screen.ts).
 *
 * The rules of the redraw on a change (owner, before the match of 2026-10-16: "nothing may change for any live event by itself"):
 *  - **Only on a change.** A redraw runs on no timer and on no deploy (a read only ever asks for a missing picture, above). A trigger that finds that nothing the picture is drawn from changed draws
 *    nothing: the stored picture has a `key` that is the hash of everything it is drawn from (`ensureWelcomeScreen`), so a redraw with the same sources is a read, not a draw.
 *  - **A redraw needs the picture.** `redrawEvent` never gives an event a picture it does not have; that is `drawMissingPicture`, asked for only by a read (above).
 *  - **Never blocks the save.** The work is scheduled with `after()`, so the response is already sent; every failure is logged and swallowed.
 *  - **Debounced.** The first change waits `REDRAW_DEBOUNCE_MS` and then reads the event as it is stored *then*, so an editor who changes five things in a row gets one draw; a change that comes while a
 *    draw runs gets one more after it (at most `REDRAW_MAX_RERUNS` more). The state is per server instance: two instances may both draw, which costs nothing wrong (the second sees the same key, or
 *    overwrites the same file with the same bytes).
 *  - **Bounded.** One draw at a time per server instance, each cut off after `REDRAW_TIMEOUT_MS`; at most `REDRAW_MAX_WAITING` events wait in one instance (the others keep their picture and the
 *    Draw button redraws them); a change at the partner level (it reaches all the partner's events) draws at most `REDRAW_PARTNER_MAX_EVENTS` events and stops after `REDRAW_PARTNER_BUDGET_MS`.
 *  - **A switch.** `WELCOME_SCREEN_AUTO_REDRAW=off` on the Vercel project turns all of it off at once, the draw of a missing picture too (the slideshow save, the buttons and the backfill card still draw).
 * A page's own `screenImageUrl` is never touched (ensureWelcomeScreen).
 */

import { after } from 'next/server';
import { ObjectId, type Db, type Document } from 'mongodb';
import { COLLECTIONS } from '@/lib/db/schemas';
import { connectToDatabase } from '@/lib/db/mongodb';
import { logInfo, logWarn } from '@/lib/observability/logger';
import { welcomeButtonColours } from '@/lib/theme/welcome-buttons';
import type { BackfillDeps } from './welcome-backfill';
import type { WelcomeScreenDeps } from './welcome-screen-store';

/** How long the first change waits for more changes before the picture is drawn. */
export const REDRAW_DEBOUNCE_MS = 2500;
/** A draw that takes longer is given up (it is logged; the Draw button redraws). */
export const REDRAW_TIMEOUT_MS = 25_000;
/** Events that may wait for a draw in one server instance. */
export const REDRAW_MAX_WAITING = 40;
/** Draws one change may be followed by while the event keeps changing. */
export const REDRAW_MAX_RERUNS = 2;
/** A change at the partner level reaches at most this many events at once, and stops after this long. */
export const REDRAW_PARTNER_MAX_EVENTS = 25;
export const REDRAW_PARTNER_BUDGET_MS = 40_000;
/** A missing picture may also need the default slideshow made first, so it is given longer (the event route allows 60 s). */
export const MISSING_TIMEOUT_MS = 40_000;
/** After a try (drawn or failed), the same event is not tried again for this long, on any server instance. */
export const MISSING_RETRY_MS = 15 * 60_000;
/** A new event's picture is drawn by its creation; a read in its first minutes does not start a second draw. */
export const MISSING_NEW_EVENT_GRACE_MS = 5 * 60_000;

export type RedrawReason = 'frame' | 'colours' | 'style' | 'sample-selfie' | 'partner-colours' | 'partner-sample-selfie' | 'missing';

/** False when `WELCOME_SCREEN_AUTO_REDRAW` is `off`, `0`, `false` or `no`: nothing in this module then draws anything. */
export function autoRedrawEnabled(setting: string | undefined = process.env.WELCOME_SCREEN_AUTO_REDRAW): boolean {
  return !/^(off|0|false|no)$/i.test((setting ?? '').trim());
}

/** True when the event has a stored welcome page screen picture (the only kind of event an automatic redraw touches). */
export function hasStoredPicture(event: { welcomeScreen?: unknown } | null | undefined): boolean {
  const stored = event?.welcomeScreen as { url?: unknown } | undefined;
  return typeof stored?.url === 'string' && stored.url.length > 0;
}

/**
 * The colour inputs an editor can change on the event that the picture is drawn from: the brand colours and the colours of the Start button of the welcome page. Compare before and after a save:
 * different means the event's colours were changed (the style from messmass is a separate source, in the frame design).
 */
export function colourInputsOf(event: Document | null | undefined): string {
  return JSON.stringify([event?.brandColor ?? null, event?.brandBorderColor ?? null, welcomeButtonColours(event?.customPages)]);
}

export type RedrawOutcome = { status: 'redrawn'; url: string } | { status: 'unchanged' } | { status: 'skipped'; reason: string } | { status: 'failed'; reason: string };

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`took longer than ${ms} ms`)), ms);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/**
 * Draws the picture of an event now, unless it has none (then nothing is done) or it is drawn from the same things already (then it is read, not drawn). Never throws.
 */
export async function redrawEvent(db: Db, event: Document | null | undefined, options: { deps?: WelcomeScreenDeps; timeoutMs?: number } = {}): Promise<RedrawOutcome> {
  if (!event) return { status: 'skipped', reason: 'the event is gone' };
  if (!hasStoredPicture(event)) return { status: 'skipped', reason: 'the event has no welcome page screen picture' };
  try {
    // Loaded when a draw is due, not when the routes that schedule one are loaded: the renderer, the fonts and the theme loader are heavy and most requests that schedule never get here.
    const { ensureWelcomeScreen } = await import('./welcome-screen-store');
    const result = await withTimeout(ensureWelcomeScreen(db, event, options.deps), options.timeoutMs ?? REDRAW_TIMEOUT_MS);
    if (!result.ok) return { status: 'skipped', reason: result.reason };
    return result.created ? { status: 'redrawn', url: result.url } : { status: 'unchanged' };
  } catch (error) {
    return { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
}

const isoTime = (value: unknown): number => (typeof value === 'string' ? Date.parse(value) : Number.NaN);

/**
 * True when the event should be given the default picture now: it has none, it is not a new event whose creation is drawing it, and it was not tried in the last `MISSING_RETRY_MS`. Pure.
 */
export function needsDefaultPicture(event: { _id?: unknown; eventId?: unknown; createdAt?: unknown; welcomeScreen?: unknown; welcomeScreenTriedAt?: unknown } | null | undefined, nowMs: number): boolean {
  if (!event?._id || typeof event.eventId !== 'string' || !event.eventId || hasStoredPicture(event)) return false;
  const created = isoTime(event.createdAt);
  if (Number.isFinite(created) && nowMs - created < MISSING_NEW_EVENT_GRACE_MS) return false;
  const tried = isoTime(event.welcomeScreenTriedAt);
  return !(Number.isFinite(tried) && nowMs - tried < MISSING_RETRY_MS);
}

export type MissingOutcome = { status: 'drawn' } | { status: 'skipped'; reason: string } | { status: 'failed'; reason: string };

/**
 * Gives an event that has no picture the default one: its default slideshow when it has none, then the picture (`backfillEvent`, the same work as the backfill card and a new event). The try is
 * claimed on the event first (`welcomeScreenTriedAt`, a field-scoped `$set` that matches only while the event has no picture and was not tried in the last `MISSING_RETRY_MS`), so only one server
 * instance makes it. It adds and deletes nothing; a page's own picture is never touched. Never throws.
 */
export async function drawMissingPicture(
  db: Db,
  event: Document | null | undefined,
  options: { deps?: BackfillDeps; now?: () => Date; timeoutMs?: number } = {},
): Promise<MissingOutcome> {
  const now = options.now?.() ?? new Date();
  if (!event) return { status: 'skipped', reason: 'the event is gone' };
  if (!needsDefaultPicture(event, now.getTime())) return { status: 'skipped', reason: 'the event has the picture, is new, or was tried a moment ago' };
  try {
    const retryBefore = new Date(now.getTime() - MISSING_RETRY_MS).toISOString();
    const claim = await db.collection(COLLECTIONS.EVENTS).updateOne(
      { _id: event._id, 'welcomeScreen.url': { $exists: false }, $or: [{ welcomeScreenTriedAt: { $exists: false } }, { welcomeScreenTriedAt: { $lt: retryBefore } }] },
      { $set: { welcomeScreenTriedAt: now.toISOString() } },
    );
    if (claim.matchedCount === 0) return { status: 'skipped', reason: 'another server is drawing it, or it was tried a moment ago' };
    // Loaded only when a draw is due: the slideshow maker, the renderer and the fonts are heavy.
    const { backfillEvent } = await import('./welcome-backfill');
    const result = await withTimeout(backfillEvent(db, event, options.deps), options.timeoutMs ?? MISSING_TIMEOUT_MS);
    if (result.outcome === 'drawn' || result.outcome === 'already-done') return { status: 'drawn' };
    return { status: 'failed', reason: result.reason ?? result.outcome };
  } catch (error) {
    return { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
}

interface Entry {
  rerun: boolean;
  phase: 'waiting' | 'running';
  reasons: Set<string>;
  promise: Promise<void>;
}

export interface SchedulerOptions {
  debounceMs: number;
  maxWaiting: number;
  maxReruns: number;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** Draws the event with this key (its Mongo id) now, reading it as stored now. */
  run: (key: string, reasons: string[]) => Promise<void>;
  onDropped?: (key: string) => void;
}

/**
 * The debounce and the queue of one server instance. `request` returns a promise that settles when the event's draw (or its give-up) is done, so `after()` keeps the function alive for it. A request
 * for an event that is already waiting joins it (the draw reads the event when it starts, so it sees every change made while it waited); one that comes while the event is drawn asks for one more draw.
 * One draw at a time, in the order the waits end. Never rejects.
 */
export function createRedrawScheduler(options: SchedulerOptions) {
  const entries = new Map<string, Entry>();
  let chain: Promise<unknown> = Promise.resolve();

  function request(key: string, reason = 'change', notAfter = Number.POSITIVE_INFINITY): Promise<void> {
    const existing = entries.get(key);
    if (existing) {
      existing.reasons.add(reason);
      if (existing.phase === 'running') existing.rerun = true;
      return existing.promise;
    }
    if (entries.size >= options.maxWaiting) {
      options.onDropped?.(key);
      return Promise.resolve();
    }
    const entry: Entry = { rerun: false, phase: 'waiting', reasons: new Set([reason]), promise: Promise.resolve() };
    entries.set(key, entry);
    entry.promise = (async () => {
      try {
        for (let round = 0; round <= options.maxReruns; round += 1) {
          entry.phase = 'waiting';
          entry.rerun = false;
          await options.sleep(options.debounceMs);
          const turn = chain.then(async () => {
            entry.phase = 'running';
            if (options.now() > notAfter) return;
            await options.run(key, [...entry.reasons]).catch(() => undefined);
          });
          chain = turn.catch(() => undefined);
          await turn;
          if (!entry.rerun) break;
        }
      } finally {
        entries.delete(key);
      }
    })();
    return entry.promise;
  }

  return { request, waiting: () => entries.size };
}

async function runOne(mongoId: string, reasons: string[]): Promise<void> {
  try {
    const db = await connectToDatabase();
    const event = ObjectId.isValid(mongoId) ? await db.collection(COLLECTIONS.EVENTS).findOne({ _id: new ObjectId(mongoId) }) : null;
    // A read asked for a picture the event does not have: the default one is made (owner answer 617). Every other reason redraws a picture the event has.
    if (event && !hasStoredPicture(event as { welcomeScreen?: unknown }) && reasons.includes('missing')) {
      const made = await drawMissingPicture(db, event);
      if (made.status === 'drawn') logInfo('welcome_screen.default_drawn', 'The event had no welcome page screen picture; the default one was made', { eventId: String(event.eventId ?? '') });
      else if (made.status === 'failed') logWarn('welcome_screen.default_failed', 'The default welcome page screen picture could not be made; the next read after the retry time tries again', { eventId: String(event.eventId ?? ''), reason: made.reason });
      return;
    }
    const outcome = await redrawEvent(db, event);
    if (outcome.status === 'redrawn') logInfo('welcome_screen.redrawn', 'The welcome page screen picture was drawn again after a change', { eventId: String(event?.eventId ?? ''), reasons });
    else if (outcome.status === 'failed') logWarn('welcome_screen.redraw_failed', 'The welcome page screen picture could not be drawn again after a change', { eventId: String(event?.eventId ?? ''), reasons, reason: outcome.reason });
  } catch (error) {
    logWarn('welcome_screen.redraw_failed', 'The welcome page screen picture could not be drawn again after a change', { mongoId, reasons, reason: error instanceof Error ? error.message : String(error) });
  }
}

const scheduler = createRedrawScheduler({
  debounceMs: REDRAW_DEBOUNCE_MS,
  maxWaiting: REDRAW_MAX_WAITING,
  maxReruns: REDRAW_MAX_RERUNS,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  run: runOne,
  onDropped: (key) => logWarn('welcome_screen.redraw_dropped', 'Too many welcome page screens were waiting for a redraw; this one keeps its picture until the next change or the Draw button', { mongoId: key }),
});

/**
 * For after the response of a save that changed a source of the picture: the picture of this event is drawn again once the changes have stopped, if it has one. `event` is the event as the caller has
 * it (only `_id` and `welcomeScreen` are read, to decide whether there is anything to do at all). Outside a request (a script, a test) nothing is scheduled. Never throws.
 */
export function scheduleWelcomeRedraw(event: { _id?: unknown; welcomeScreen?: unknown } | null | undefined, reason: RedrawReason): void {
  try {
    if (!autoRedrawEnabled() || !event?._id || !hasStoredPicture(event)) return;
    const key = String(event._id);
    after(() => scheduler.request(key, reason));
  } catch {
    // not in a request: the picture is drawn when an admin asks for it
  }
}

/**
 * The same for a change at the partner level, which reaches every event that follows the partner: the events of the partner that have a picture are drawn again, a few at a time and within a time
 * budget (see the limits above). An event that does not follow (it has its own choice) finds that nothing it is drawn from changed and draws nothing.
 */
export function scheduleWelcomeRedrawForPartner(partnerId: string | null | undefined, reason: RedrawReason): void {
  try {
    if (!autoRedrawEnabled() || !partnerId) return;
    after(async () => {
      try {
        const db = await connectToDatabase();
        const rows = await db.collection(COLLECTIONS.EVENTS).find({ partnerId, 'welcomeScreen.url': { $exists: true } }, { projection: { _id: 1 } }).limit(REDRAW_PARTNER_MAX_EVENTS + 1).toArray();
        if (rows.length > REDRAW_PARTNER_MAX_EVENTS) logWarn('welcome_screen.redraw_capped', 'A change at the partner level reaches more events than are redrawn at once; the others keep their picture until their next change or the Draw button', { partnerId, limit: REDRAW_PARTNER_MAX_EVENTS });
        const notAfter = Date.now() + REDRAW_PARTNER_BUDGET_MS;
        await Promise.all(rows.slice(0, REDRAW_PARTNER_MAX_EVENTS).map((row) => scheduler.request(String(row._id), reason, notAfter)));
      } catch (error) {
        logWarn('welcome_screen.redraw_failed', 'The welcome page screens of a partner could not be drawn again after a change', { partnerId, reason: error instanceof Error ? error.message : String(error) });
      }
    });
  } catch {
    // not in a request
  }
}

/**
 * For a read of an event (`GET /api/events/[eventId]`): an event that has no welcome page screen picture is given the default one after the response (see the top of this file). Only the fields
 * `_id`, `eventId`, `createdAt`, `welcomeScreen` and `welcomeScreenTriedAt` are read to decide; an event that has the picture costs nothing. Outside a request nothing is scheduled. Never throws.
 */
export function scheduleDefaultWelcomeScreen(event: { _id?: unknown; eventId?: unknown; createdAt?: unknown; welcomeScreen?: unknown; welcomeScreenTriedAt?: unknown } | null | undefined): void {
  try {
    if (!autoRedrawEnabled() || !needsDefaultPicture(event, Date.now())) return;
    const key = String(event!._id);
    after(() => scheduler.request(key, 'missing'));
  } catch {
    // not in a request: the next read asks again
  }
}
