'use client';

/**
 * Maintenance for generated default frames already opted into by event managers (camera#238). Dry run first: it writes
 * nothing and, with the messmass check, only reads. Run is enabled once a dry-run report is on screen and has been
 * ticked as read; it refreshes opted-in events a few per request until none is left, can be stopped, and can be
 * repeated. It never enables an event; events without explicit opt-in are skipped.
 */

import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import type { MessageValues } from '@/lib/i18n';
import { formatAdminDateTime } from '@/lib/gds/serialize-admin-rows';
import { useRef, useState } from 'react';
import { Button, Checkbox, Paper, Stack, Text } from '@/components/gds/PublicPrimitives';
import { useGdsConfirm } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import { FormSection } from '@sovereignsquad/gds-admin/client';
import type { BackfillReport, BatchResult } from '@/lib/frame/backfill';

const ENDPOINT = '/api/admin/frame-backfill';
const BATCH = 3;

interface Totals {
  processed: number;
  completed: number;
  imagesDrawn: number;
  imagesReused: number;
  failures: BatchResult['failures'];
  waiting: BatchResult['waiting'];
  remaining: number;
}

const zero: Totals = { processed: 0, completed: 0, imagesDrawn: 0, imagesReused: 0, failures: [], waiting: [], remaining: 0 };

async function post<T>(body: unknown): Promise<T> {
  const response = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => null)) as { data?: T; error?: string } | null;
  if (!response.ok || !payload?.data) throw new Error(payload?.error || `Request failed (${response.status})`);
  return payload.data;
}

const factRow = (label: string, value: string | number, note?: string) => (
  <>
    <dt>{label}</dt>
    <dd style={{ margin: 0 }}>
      <strong>{value}</strong>
      {note ? <span style={{ color: 'var(--mantine-color-dimmed)' }}> {note}</span> : null}
    </dd>
  </>
);

export default function FrameBackfillConsole() {
  const language = useUiLanguage();
  const t = (source: string, values?: MessageValues) => adminPageText(source, language, values);
  const row = (label: string, value: string | number, note?: string) => factRow(t(label), value, note === undefined ? undefined : t(note));
  const { confirm } = useGdsConfirm();
  const [probe, setProbe] = useState(true);
  const [report, setReport] = useState<BackfillReport | null>(null);
  const [reportAt, setReportAt] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState(false);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [dryError, setDryError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const stop = useRef(false);

  async function dryRun(withProbe: boolean) {
    setChecking(true);
    setDryError(null);
    try {
      const data = await post<{ report: BackfillReport }>({ mode: 'dry-run', probe: withProbe });
      setReport(data.report);
      setReportAt(formatAdminDateTime(new Date(), language));
      setReviewed(false);
    } catch (e) {
      setDryError(e instanceof Error ? e.message : 'The count failed');
    } finally {
      setChecking(false);
    }
  }

  async function run(redraw = false) {
    if (!report) return;
    const confirmed = redraw
      ? await confirm({
          title: t('Redraw the older images'),
          message: t('This draws again the images of {n} events that were made with an older drawing code (for example before the event emoji was used as a logo), {batch} events at a time, and replaces them in Blob storage. The messmass data of those events is not changed. You can stop at any time and run again.', { n: report.doneStale, batch: BATCH }),
          targetName: t(report.doneStale === 1 ? '{n} event' : '{n} events', { n: report.doneStale }),
        })
      : await confirm({
          title: t('Give the events a generated frame'),
          message: t('This takes the messmass snapshot and draws the frame images for up to {n} events that explicitly enabled the generated frame and have no frame of their own, {batch} at a time, and writes them to the events and to Blob storage. Events with the generated frame off or with a frame of their own are not touched. You can stop at any time and run again; finished events are skipped.', { n: report.todo, batch: BATCH }),
          targetName: t(report.todo === 1 ? '{n} event' : '{n} events', { n: report.todo }),
        });
    if (!confirmed) return;

    stop.current = false;
    setRunning(true);
    setRunError(null);
    let sum: Totals = { ...zero };
    setTotals(sum);
    try {
      let after: string | null = null;
      while (!stop.current) {
        const answer: { batch: BatchResult } = await post<{ batch: BatchResult }>({ mode: 'run', limit: BATCH, after, redraw });
        const batch: BatchResult = answer.batch;
        sum = {
          processed: sum.processed + batch.processed,
          completed: sum.completed + batch.completed,
          imagesDrawn: sum.imagesDrawn + batch.imagesDrawn,
          imagesReused: sum.imagesReused + batch.imagesReused,
          failures: [...sum.failures, ...batch.failures],
          waiting: [...sum.waiting, ...batch.waiting],
          remaining: batch.remaining,
        };
        setTotals(sum);
        if (batch.done) break;
        after = batch.nextAfter;
      }
    } catch (e) {
      setRunError(`${t(e instanceof Error ? e.message : 'The request failed.')} ${t('Run again to continue: finished events are skipped.')}`);
    } finally {
      setRunning(false);
    }
    await dryRun(false);
  }

  return (
    <Stack gap="xl">
      <FormSection
        title={t('1. Count first')}
        description={t('Counts what a run would do. Nothing is written or drawn. With the messmass check, each linked event is asked once (a read-only request) so the report can tell how many frames will have a logo, real teams or a pairing from the name, and which theme they get.')}
      >
        <Checkbox label="Also ask messmass about each linked event (read-only, up to a minute)" checked={probe} onChange={(event) => setProbe(event.currentTarget.checked)} disabled={checking || running} />
        <div>
          <Button variant="light" loading={checking} disabled={running} onClick={() => void dryRun(probe)}>
            Count
          </Button>
        </div>
        {dryError ? <InlineAlert title={t('Not done')} message={t(dryError)} severity="error" /> : null}
        {report ? (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              {t('Count made:')} {reportAt}
            </Text>
            {!report.messmassConfigured ? (
              <InlineAlert title={t('messmass is not configured here')} message={t('Linked events would wait: no frame is drawn from camera’s fallback for them. Set the messmass URL and secret first.')} severity="warning" />
            ) : null}
            <dl style={{ display: 'grid', gap: '0.375rem 1rem', gridTemplateColumns: 'minmax(0, 40%) minmax(0, 1fr)', overflowWrap: 'anywhere', margin: 0 }}>
              {row('Events', report.total)}
              {row('With a frame of their own', report.ownFrame, 'not touched')}
              {row('Generated frame off', report.optedOut, 'not generated or redrawn')}
              {row('Already have generated images', report.done, 'skipped by the first run')}
              {row('…drawn with an older drawing code', report.doneStale, 'the redraw run draws these again')}
              {row('To do', report.todo)}
              {row('…linked to messmass', report.todoLinked, 'frame built from messmass data')}
              {row('…camera-native (no link)', report.todoNative, 'frame built from camera’s own name and partner logo, no teams, system theme')}
              {row('…of which without a partner logo', report.nativeWithoutPartnerLogo, 'the frame has no logo')}
              {row('…switched off (inactive)', report.todoInactive)}
              {row('…with a snapshot but no images', report.todoWithSnapshot)}
            </dl>
            {report.probe ? (
              <Paper withBorder p="sm">
                <Stack gap="xs">
                  <Text size="sm" fw={700}>
                    {t('messmass answered for {n} of {all} linked events asked', { n: report.probe.answered, all: report.probe.asked })}
                    {report.probe.unavailable ? ` (${t('{n} gave no usable answer and would wait', { n: report.probe.unavailable })})` : ''}
                    {report.probe.incomplete ? ` – ${t('stopped early, the numbers cover the events asked')}` : ''}
                  </Text>
                  <dl style={{ display: 'grid', gap: '0.25rem 1rem', gridTemplateColumns: 'minmax(0, 40%) minmax(0, 1fr)', overflowWrap: 'anywhere', margin: 0 }}>
                    {row('Theme from', Object.entries(report.probe.styleFrom).map(([from, n]) => `${from}: ${n}`).join(', ') || t('none'))}
                    {row('With a logo', report.probe.withLogo, t('without: {n}', { n: report.probe.withoutLogo }))}
                    {row('Teams text', t('{teams} real teams, {pairing} pairing in the name, {name} event name only', { teams: report.probe.teams.both, pairing: report.probe.teams.pairingInName, name: report.probe.teams.nameOnly }))}
                    {row('Custom partner font', report.probe.customFont)}
                  </dl>
                  {report.probe.examples.withoutLogo.length ? <Text size="xs" c="dimmed">{t('No logo, for example:')} {report.probe.examples.withoutLogo.join('; ')}</Text> : null}
                  {report.probe.examples.nameOnly.length ? <Text size="xs" c="dimmed">{t('Event name only, for example:')} {report.probe.examples.nameOnly.join('; ')}</Text> : null}
                </Stack>
              </Paper>
            ) : null}
          </Stack>
        ) : null}
      </FormSection>

      <FormSection title={t('2. Run')} description={t('Takes the snapshot and draws the images, {batch} events at a time. Count first and read the result. Linked events messmass does not answer for are left for a later run.', { batch: BATCH })}>
        <Checkbox label="I have read the result of the count above" checked={reviewed} onChange={(event) => setReviewed(event.currentTarget.checked)} disabled={!report || running} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
          <Button loading={running} disabled={!report || !reviewed || report.todo === 0 || checking} onClick={() => void run()}>
            Give the events a generated frame
          </Button>
          <Button variant="light" loading={running} disabled={!report || !reviewed || report.doneStale === 0 || checking} onClick={() => void run(true)}>
            {report ? `${t('Redraw the older images')} (${report.doneStale})` : t('Redraw the older images')}
          </Button>
          {running ? (
            <Button variant="light" onClick={() => (stop.current = true)}>
              Stop after this batch
            </Button>
          ) : null}
        </div>
        {runError ? <InlineAlert title={t('The run stopped')} message={runError} severity="error" /> : null}
        {totals ? (
          <div role="status">
            <Stack gap="xs">
              <Text size="sm" fw={700}>
                {t(running ? 'Running…' : 'Finished')}: {t('{n} events have images now, {drawn} images drawn, {reused} reused', { n: totals.completed, drawn: totals.imagesDrawn, reused: totals.imagesReused })}
                {totals.remaining ? `, ${t('{n} left in the list', { n: totals.remaining })}` : ''}.
              </Text>
              {totals.waiting.length ? (
                <InlineAlert
                  title={t(totals.waiting.length === 1 ? '{n} linked event waiting for messmass' : '{n} linked events waiting for messmass', { n: totals.waiting.length })}
                  message={`${totals.waiting.slice(0, 8).map((w) => w.name).join('; ')}${totals.waiting.length > 8 ? '; …' : ''}. ${t('Run again once messmass answers.')}`}
                  severity="warning"
                />
              ) : null}
              {totals.failures.length ? (
                <InlineAlert
                  title={t(totals.failures.length === 1 ? '{n} event failed' : '{n} events failed', { n: totals.failures.length })}
                  message={totals.failures.slice(0, 8).map((f) => `${f.name || f.id}: ${f.error}`).join('; ')}
                  severity="error"
                />
              ) : null}
            </Stack>
          </div>
        ) : null}
      </FormSection>
    </Stack>
  );
}
