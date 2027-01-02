'use client';

/**
 * Rollout of photo vetting to the events that already exist (camera#271). Dry run first: it writes nothing. The run is enabled once a
 * dry-run report is on screen and has been ticked as read, asks for a confirmation, and can be repeated.
 */

import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import type { MessageValues } from '@/lib/i18n';
import { formatAdminDateTime } from '@/lib/gds/serialize-admin-rows';
import { useState } from 'react';
import { Button, Checkbox, Stack, Text } from '@/components/gds/PublicPrimitives';
import { useGdsConfirm } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import { FormSection } from '@sovereignsquad/gds-admin/client';
import type { RolloutReport, RolloutResult } from '@/lib/photo-vetting/rollout';

const ENDPOINT = '/api/admin/photo-vetting-rollout';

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

export default function PhotoVettingRolloutConsole() {
  const language = useUiLanguage();
  const t = (source: string, values?: MessageValues) => adminPageText(source, language, values);
  const row = (label: string, value: string | number, note?: string) => factRow(t(label), value, note === undefined ? undefined : t(note));
  const { confirm } = useGdsConfirm();
  const [report, setReport] = useState<RolloutReport | null>(null);
  const [reportAt, setReportAt] = useState<string | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RolloutResult | null>(null);
  const [dryError, setDryError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  async function dryRun() {
    setChecking(true);
    setDryError(null);
    try {
      const data = await post<{ report: RolloutReport }>({ mode: 'dry-run' });
      setReport(data.report);
      setReportAt(formatAdminDateTime(new Date(), language));
      setReviewed(false);
    } catch (e) {
      setDryError(e instanceof Error ? e.message : 'The count failed');
    } finally {
      setChecking(false);
    }
  }

  async function run() {
    if (!report) return;
    const confirmed = await confirm({
      title: t('Turn photo vetting on for every event'),
      message: `${t("From now on the photos of {events} wait for approval before the user gets a link: users see the shapes of the frame instead of the frame, and the event's managers approve the photos under the event's Photos tab.", { events: t(report.toTurnOn === 1 ? '{n} event' : '{n} events', { n: report.toTurnOn }) })} ${report.busyNow.length ? `${t('{n} of them took photos in the last 24 hours.', { n: report.busyNow.length })} ` : ''}${t('Photos made before this stay as they are. You can turn vetting off again per event.')}`,
      targetName: t(report.toTurnOn === 1 ? '{n} event' : '{n} events', { n: report.toTurnOn }),
    });
    if (!confirmed) return;
    setRunning(true);
    setRunError(null);
    try {
      const data = await post<{ result: RolloutResult }>({ mode: 'run' });
      setResult(data.result);
    } catch (e) {
      setRunError(`${t(e instanceof Error ? e.message : 'The request failed.')} ${t('Run again to continue: events that are already on are skipped.')}`);
    } finally {
      setRunning(false);
    }
    await dryRun();
  }

  return (
    <Stack gap="xl">
      <FormSection title={t('1. Count first')} description={t('Counts the events and shows which of them took photos in the last 24 hours and week. Nothing is written.')}>
        <div>
          <Button variant="light" loading={checking} disabled={running} onClick={() => void dryRun()}>
            Count
          </Button>
        </div>
        {dryError ? <InlineAlert title={t('Not done')} message={t(dryError)} severity="error" /> : null}
        {report ? (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              {t('Count made:')} {reportAt}
            </Text>
            <dl style={{ display: 'grid', gap: '0.375rem 1rem', gridTemplateColumns: 'minmax(0, 40%) minmax(0, 1fr)', overflowWrap: 'anywhere', margin: 0 }}>
              {row('Events', report.totalEvents)}
              {row('Photo vetting already on', report.alreadyOn)}
              {row('To turn on', report.toTurnOn)}
              {row('…took photos in the last 7 days', report.activeThisWeek, 'their next photos will wait for approval')}
              {row('…took photos in the last 24 hours', report.busyNow.length, 'busy right now')}
            </dl>
            {report.busyNow.length > 0 ? (
              <Stack gap={4}>
                <Text size="sm" fw={700}>
                  {t('Busy right now (photos in the last 24 hours / 7 days)')}
                </Text>
                <ul style={{ margin: 0, paddingInlineStart: '1.25rem' }}>
                  {report.busyNow.map((event) => (
                    <li key={event.id}>
                      <a href={`/admin/events/${event.id}/vetting`}>{event.name}</a>
                      {event.partnerName ? <span style={{ color: 'var(--mantine-color-dimmed)' }}> ({event.partnerName})</span> : null}: {event.photosLast24h} / {event.photosLast7d}
                    </li>
                  ))}
                </ul>
              </Stack>
            ) : null}
          </Stack>
        ) : null}
      </FormSection>

      <FormSection title={t('2. Run')} description={t('Turns photo vetting on for every event that does not have it. Count first and read the result. Photos made before this are not touched.')}>
        <Checkbox label="I have read the result of the count above" checked={reviewed} onChange={(event) => setReviewed(event.currentTarget.checked)} disabled={!report || running} />
        <div>
          <Button loading={running} disabled={!report || !reviewed || report.toTurnOn === 0 || checking} onClick={() => void run()}>
            Turn photo vetting on for every event
          </Button>
        </div>
        {runError ? <InlineAlert title={t('The run stopped')} message={runError} severity="error" /> : null}
        {result ? (
          <div role="status">
            <Text size="sm" fw={700}>
              {t('Done')}: {t('{events} switched on. {n} of {all} events have photo vetting on.', { events: t(result.turnedOn === 1 ? '{n} event' : '{n} events', { n: result.turnedOn }), n: result.alreadyOn, all: result.totalEvents })}
            </Text>
          </div>
        ) : null}
      </FormSection>
    </Stack>
  );
}
