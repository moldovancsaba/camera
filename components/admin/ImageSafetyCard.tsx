'use client';

/**
 * Image safety (issue 509, lib/storage/image-safety.ts; global admins): which pictures exist in only one place, and a bounded, stoppable run that makes the missing copy.
 *
 * **Count (dry run)** reads the database and writes nothing: where framed pictures and unframed crops are held and which copies were not made or could not be verified. **Check the addresses** is also read only: it asks each eligible address a one-byte question and lists the ones that did not answer; it marks nothing. Each **copy** button
 * (only after a count) asks again in the page, with the number, and only then works, a few photos per call, one kind at a time; it can be stopped. It adds or restores copies and records, never deletes a source or changes a picture address. Photos without a valid consent audit are excluded from probes and copy runs and remain for the erasure workflow. A copy that fails is listed with its reason, and running it again
 * does only what is still missing. The work is GET and POST /api/admin/image-safety.
 */

import { useRef, useState } from 'react';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import type { MessageValues, UiLanguage } from '@/lib/i18n';
import { InlineAlert } from '@sovereignsquad/gds-core/client';
import { Button, Group } from '@/components/gds/PublicPrimitives';
import type { ImageSafetyPlan, ProbeBatch, RunBatch, SafetyKind } from '@/lib/storage/image-safety';

const URL_SAFETY = '/api/admin/image-safety';

async function call<T>(query = '', init?: RequestInit): Promise<T> {
  const response = await fetch(URL_SAFETY + query, init);
  const body = (await response.json().catch(() => null)) as { data?: T; error?: string } | null;
  if (!response.ok || !body?.data) throw new Error(typeof body?.error === 'string' && body.error ? body.error : `The request did not work (HTTP ${response.status})`);
  return body.data;
}

const muted = { color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem' } as const;
// A button label that is longer than a phone is wide wraps instead of pushing the card wider (CLAUDE.md section 5).
const wrapLabel = { root: { height: 'auto', minHeight: 36, paddingBlock: 6, whiteSpace: 'normal' }, label: { overflow: 'visible', textAlign: 'center', whiteSpace: 'normal' } } as const;
const mb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

interface KindText {
  title: string;
  /** What it does, in one sentence. */
  help: string;
  /** What is counted, and the words of the button and of the question, with `{items}` for the count. */
  item: string;
  button: string;
  confirmTitle: string;
  confirm: string;
}

const KINDS: Record<SafetyKind, KindText> = {
  rescue: {
    title: 'Pictures only on ImgBB',
    help: 'ImgBB may remove a file at any time without notice. This copies each such picture into our own store (the same file), so it exists in two places.',
    item: 'picture',
    button: 'Copy {items} to our store',
    confirmTitle: 'Copy {items} from ImgBB into our store?',
    confirm: 'This writes to the live service: it downloads each picture from ImgBB and stores a copy of the same file in our store under rescue/. The address a photo shows from is not changed and nothing is deleted.',
  },
  mirror: {
    title: 'Pictures only in our store',
    help: 'This sends a copy of each such picture to ImgBB and checks that the copy is there, so it exists in two places.',
    item: 'picture',
    button: 'Copy {items} to ImgBB',
    confirmTitle: 'Copy {items} to ImgBB?',
    confirm: 'This writes to the live service: it uploads the framed picture of each photo to ImgBB (a public image host) and records the copy. Pictures that have an old ImgBB copy with no known address get a new one, so the copy can be checked. The address a photo shows from is not changed and nothing is deleted.',
  },
  unframed: {
    title: 'Unframed photos still in our store',
    help: 'The approved photo as the user saved it, before the frame, is copied from our store to ImgBB. Both source and backup are retained.',
    item: 'unframed photo',
    button: 'Copy {items} to ImgBB',
    confirmTitle: 'Copy {items} to ImgBB?',
    confirm: 'This writes to the live service: it uploads each approved unframed photo to ImgBB (a public image host), reads the copy back, and records the result. The Blob source is retained whether the copy succeeds or fails.',
  },
  'unframed-rescue': {
    title: 'Unframed photos only on ImgBB',
    help: 'This restores the approved unframed photo from its verified ImgBB copy into our store and reconnects it to the submission. The ImgBB copy is retained.',
    item: 'unframed photo',
    button: 'Restore {items}',
    confirmTitle: 'Restore {items} to our store?',
    confirm: 'This writes to the live service: it reads the verified ImgBB image, stores and verifies a Blob copy, records it, and restores the approved submission’s source-photo link if that field is still empty. It never deletes the ImgBB source.',
  },
};
const ORDER: SafetyKind[] = ['rescue', 'mirror', 'unframed', 'unframed-rescue'];

interface ProbeTotals {
  processed: number;
  addresses: number;
  ok: number;
  gone: number;
  unknown: number;
  goneList: ProbeBatch['goneList'];
  finished: boolean;
}

interface RunTotals {
  kind: SafetyKind;
  processed: number;
  copied: number;
  failed: number;
  bytes: number;
  failures: RunBatch['failures'];
  finished: boolean;
}

/** The words and the numbers of this card in the language of the admin; `plural` is a count with its noun (`{n} photo` or `{n} photos`). */
function useSafetyText() {
  const language: UiLanguage = useUiLanguage();
  const t = (source: string, values?: MessageValues) => adminPageText(source, language, values);
  const num = (n: number) => n.toLocaleString(language);
  return { t, num, plural: (n: number, one: string, many = `${one}s`) => t(`{n} ${n === 1 ? one : many}`, { n: num(n) }) };
}

const FAILURES_SHOWN = 30;
/** The first call of a run is the server's small default (so a stop after it is a quick look); the later ones are the largest the server allows. */
const LATER_BATCH = 12;

export default function ImageSafetyCard() {
  const { t, num, plural } = useSafetyText();
  const [plan, setPlan] = useState<ImageSafetyPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'count' | 'probe' | SafetyKind | null>(null);
  const [confirming, setConfirming] = useState<SafetyKind | null>(null);
  const [probe, setProbe] = useState<ProbeTotals | null>(null);
  const [run, setRun] = useState<RunTotals | null>(null);
  const stop = useRef(false);

  const count = async () => {
    setBusy('count');
    setError(null);
    setConfirming(null);
    try {
      setPlan(await call<ImageSafetyPlan>());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  };

  const check = async () => {
    stop.current = false;
    setBusy('probe');
    setError(null);
    setConfirming(null);
    let totals: ProbeTotals = { processed: 0, addresses: 0, ok: 0, gone: 0, unknown: 0, goneList: [], finished: false };
    setProbe(totals);
    let after: string | null = null;
    try {
      do {
        const batch: ProbeBatch = await call<ProbeBatch>(`?probe=1${after ? `&after=${after}` : ''}`);
        totals = {
          processed: totals.processed + batch.processed,
          addresses: totals.addresses + batch.addresses,
          ok: totals.ok + batch.ok,
          gone: totals.gone + batch.gone,
          unknown: totals.unknown + batch.unknown,
          goneList: [...totals.goneList, ...batch.goneList].slice(0, FAILURES_SHOWN),
          finished: batch.next === null,
        };
        setProbe(totals);
        after = batch.next;
      } while (after && !stop.current);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  };

  const start = async (kind: SafetyKind) => {
    stop.current = false;
    setBusy(kind);
    setError(null);
    setConfirming(null);
    let totals: RunTotals = { kind, processed: 0, copied: 0, failed: 0, bytes: 0, failures: [], finished: false };
    setRun(totals);
    let after: string | null = null;
    try {
      do {
        const batch: RunBatch = await call<RunBatch>('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true, kind, after: after ?? undefined, limit: after ? LATER_BATCH : undefined }) });
        totals = {
          kind,
          processed: totals.processed + batch.processed,
          copied: totals.copied + batch.counts.copied,
          failed: totals.failed + batch.counts.failed,
          bytes: totals.bytes + batch.bytes,
          failures: [...totals.failures, ...batch.failures].slice(0, FAILURES_SHOWN),
          finished: batch.next === null,
        };
        setRun(totals);
        after = batch.next;
      } while (after && !stop.current);
      // The count is read again, so what was made is gone from it.
      setPlan(await call<ImageSafetyPlan>());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  };

  const covered = plan ? plan.composed.both : 0;
  return (
    <section aria-labelledby="image-safety-title" style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', display: 'grid', gap: '0.75rem', marginBottom: '1rem', gridTemplateColumns: 'minmax(0, 1fr)', padding: '1rem 1.5rem' }} data-image-safety>
      <div>
        <h3 id="image-safety-title" style={{ margin: 0 }}>
          {t('Image safety')}
        </h3>
        <p style={{ ...muted, margin: '0.25rem 0 0' }}>
          {t('This checks and repairs copies of eligible photos. Counting and checking only read. Copy runs add files and records; they keep the source and do not change photo addresses. ImgBB is a public third-party host, so two copies here are redundancy, not a private independent disaster-recovery backup. Runs can be stopped and repeated; a repeat only does what is still missing.')}
        </p>
      </div>
      {error ? <InlineAlert title={t('Not done')} message={t(error)} severity="error" /> : null}
      <Group gap="xs" wrap="wrap">
        <Button type="button" styles={wrapLabel} variant="light" loading={busy === 'count'} disabled={busy !== null} onClick={() => void count()}>
          Count the copies
        </Button>
        <Button type="button" styles={wrapLabel} variant="light" loading={busy === 'probe'} disabled={busy !== null} onClick={() => void check()}>
          Check the addresses (reads only)
        </Button>
        {busy === 'probe' ? (
          <Button type="button" styles={wrapLabel} variant="light" onClick={() => (stop.current = true)}>
            Stop after this batch
          </Button>
        ) : null}
      </Group>

      {plan ? (
        <div style={{ display: 'grid', gap: '0.5rem' }} data-safety-plan>
          <span>
            {t('Photos with a framed picture: {n}; held in two places: {both}.', { n: num(plan.pictures), both: num(covered) })}
          </span>
          <dl style={{ display: 'grid', gap: '0.25rem 1rem', gridTemplateColumns: 'minmax(0, 1fr) auto', margin: 0 }}>
            <Row label="Only on ImgBB" value={plan.composed.imgbbOnly} />
            <Row label="Only in our store" value={plan.composed.blobOnly} note={plan.composed.blobOnlyOldMirror > 0 ? t('{n} of them have an old ImgBB copy whose address was not kept', { n: num(plan.composed.blobOnlyOldMirror) }) : undefined} />
            <Row label="On ImgBB and in our store" value={plan.composed.both} />
            <Row label="On another host" value={plan.composed.other} />
            <Row label="Photos excluded because consent is missing or invalid" value={plan.consentExcluded} note="not probed or copied; these must follow the erasure workflow" />
            <Row label="Unframed photos in our store only" value={plan.unframed.blobOnly} note="approved; the copy to ImgBB is still to do" />
            <Row label="Unframed photos only on ImgBB" value={plan.unframed.imgbbOnly} note="a verified Blob restore is still to do" />
            <Row label="Unframed photos in our store and on ImgBB" value={plan.unframed.both} note="both copies are retained" />
            <Row label="Unframed photos, waiting or rejected" value={plan.unframed.waiting + plan.unframed.rejected} note="not copied by this tool" />
            <Row
              label="Unframed photos kept in our store because their ImgBB copy could not be verified"
              value={plan.unframed.keptUnverified}
              note={plan.unframed.keptUnverified > 0 ? 'the Blob source remains available while the mirror issue is resolved' : undefined}
            />
            <Row label="Copies that were not made" value={plan.copies.notMade} note={plan.copies.notMade + plan.copies.couldNotVerify > 0 ? t('{photos} with a copy that was not made or could not be verified', { photos: plural(plan.copies.photosWithAProblem, 'photo') }) : undefined} />
            <Row label="Copies that could not be verified" value={plan.copies.couldNotVerify} note="the file was written, but reading it back did not confirm it" />
            <Row label="Stored try-on results (kept as they are)" value={plan.tryOnResults} />
          </dl>
        </div>
      ) : null}

      {plan ? (
        <div style={{ display: 'grid', gap: '0.75rem' }} data-safety-actions>
          {ORDER.map((kind) => {
            const n = plan.toDo[kind];
            const text = KINDS[kind];
            return (
              <div key={kind} style={{ borderTop: '1px solid var(--mantine-color-default-border)', display: 'grid', gap: '0.5rem', paddingTop: '0.75rem' }}>
                <strong>
                  {t(text.title)}: {num(n)}
                </strong>
                <span style={muted}>{t(text.help)}</span>
                <Group gap="xs" wrap="wrap">
                  <Button type="button" styles={wrapLabel} disabled={busy !== null || n === 0 || confirming === kind} onClick={() => setConfirming(kind)}>
                    {n === 0 ? t('Nothing to copy') : t(text.button, { items: plural(n, text.item) })}
                  </Button>
                  {busy === kind ? (
                    <Button type="button" styles={wrapLabel} variant="light" onClick={() => (stop.current = true)}>
                      Stop after this batch
                    </Button>
                  ) : null}
                </Group>
                {confirming === kind ? (
                  <>
                    <InlineAlert title={t(text.confirmTitle, { items: plural(n, text.item) })} message={`${t(text.confirm)} ${t('A few photos are handled per call, you can stop at any time, and you can run it again safely.')}`} severity="warning" />
                    <Group gap="xs" wrap="wrap">
                      <Button type="button" styles={wrapLabel} color="red" loading={busy === kind} disabled={busy !== null} onClick={() => void start(kind)}>
                        Yes, copy them
                      </Button>
                      <Button type="button" styles={wrapLabel} variant="light" disabled={busy !== null} onClick={() => setConfirming(null)}>
                        Cancel
                      </Button>
                    </Group>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {run ? (
        <div style={{ display: 'grid', gap: '0.5rem' }} data-safety-run>
          <span style={{ fontSize: '0.875rem' }}>
            {t(busy === run.kind ? 'Working' : run.finished ? 'Done' : 'Stopped')}:{' '}
            {t('{photos} handled, {copied} copied or restored, {failed} not made.', { photos: plural(run.processed, 'photo'), copied: num(run.copied), failed: num(run.failed) })}
            {run.bytes > 0 ? ` (${mb(run.bytes)})` : ''}
          </span>
          {run.failures.length > 0 ? (
            <ul style={{ fontSize: '0.8125rem', margin: 0, paddingLeft: '1.25rem' }}>
              {run.failures.map((failure) => (
                <li key={failure.id} style={{ overflowWrap: 'anywhere' }}>
                  {t('Photo')} {failure.id}: {failure.reason.replace(/\.$/, '')}.{failure.url ? ` ${failure.url}` : ''} {t('It is still to do: count again to see it in the list.')}
                </li>
              ))}
              {run.failed > run.failures.length ? <li>{t('and {n} more.', { n: num(run.failed - run.failures.length) })}</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}

      {probe ? (
        <div style={{ display: 'grid', gap: '0.5rem' }} data-safety-probe>
          <span style={{ fontSize: '0.875rem' }}>
            {t(busy === 'probe' ? 'Checking' : probe.finished ? 'Done' : 'Stopped')}:{' '}
            {t('{photos}, {addresses} asked: {ok} answered, {gone} gone, {unknown} could not be told (left as they were).', { photos: plural(probe.processed, 'photo'), addresses: plural(probe.addresses, 'address', 'addresses'), ok: num(probe.ok), gone: num(probe.gone), unknown: num(probe.unknown) })}
          </span>
          {probe.goneList.length > 0 ? (
            <ul style={{ fontSize: '0.8125rem', margin: 0, paddingLeft: '1.25rem' }}>
              {probe.goneList.map((item, index) => (
                <li key={`${item.id}-${index}`} style={{ overflowWrap: 'anywhere' }}>
                  {t('Photo')} {item.id}, {t(item.what)}
                  {item.store !== 'other' ? ` (${item.store === 'blob' ? t('our store') : 'ImgBB'})` : ''}: {item.reason}.{item.url ? ` ${item.url}` : ''}
                </li>
              ))}
              {probe.gone > probe.goneList.length ? <li>{t('and {n} more.', { n: num(probe.gone - probe.goneList.length) })}</li> : null}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Row({ label, value, note }: { label: string; value: number; note?: string }) {
  const { t, num } = useSafetyText();
  return (
    <>
      <dt style={{ margin: 0 }}>
        {t(label)}
        {note ? <span style={{ ...muted, display: 'block' }}>{t(note)}</span> : null}
      </dt>
      <dd style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600, margin: 0, textAlign: 'right' }}>{num(value)}</dd>
    </>
  );
}
