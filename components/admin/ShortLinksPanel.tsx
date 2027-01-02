'use client';

/**
 * The tracked short links of one event, in the event page (camera#320): one link per placement (the giant screen QR, a poster, an email), each counted on
 * its own. Shows the address of every link (with a copy button and the QR code as an SVG file for the designers), what has been counted on it, a form to add
 * a link, and a switch to turn a link off. The totals also go to messmass as the event's QR scans and link clicks (lib/short-links/).
 *
 * Talks to GET/POST/PATCH /api/admin/events/[id]/short-links and GET .../[slug]/qr. Opening the panel pushes the latest totals to messmass.
 */

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Code, Select, Text, TextInput } from '@/components/gds/PublicPrimitives';
import { Group, StateBlock } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import VisibilityStatusIcon from '@/components/gds/VisibilityStatusIcon';
import type { ShortLinkView } from '@/lib/short-links/view';
import type { LinkCounts } from '@/lib/short-links/store';
import { formatAdminDateTime } from '@/lib/gds/serialize-admin-rows';
import { useAdminText } from '@/components/i18n/useAdminText';

interface Loaded {
  links: ShortLinkView[];
  eventShortUrl: { slug: string; url: string; counts: LinkCounts } | null;
  linkedToMessmass: boolean;
  lastPush: string | null;
  limits: { maxLinks: number; maxPlacementLength: number };
}

type Notice = { severity: 'success' | 'error'; title: string; message: string };

const section = { border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', overflow: 'hidden' } as const;
const sectionHead = { padding: '1.5rem', borderBottom: '1px solid var(--mantine-color-default-border)' } as const;
const sectionBody = { display: 'grid', gap: '1.25rem', padding: '1rem 1.5rem 1.5rem' } as const;
const muted = { color: 'var(--mantine-color-dimmed)', fontSize: '0.8125rem' } as const;
const KINDS = [
  { value: 'qr', label: 'QR code (counted as scans, with the Android / iPhone split)' },
  { value: 'link', label: 'Plain link (counted as clicks)' },
];

function errorText(body: unknown, fallback: string): string {
  const message = body && typeof body === 'object' ? (body as { error?: unknown }).error : null;
  return typeof message === 'string' && message ? message : fallback;
}

async function call<T>(url: string, init: RequestInit | undefined, fallback: string): Promise<T> {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => null)) as { data?: T } | null;
  if (!response.ok || !body?.data) throw new Error(errorText(body, fallback));
  return body.data;
}

function CountsLine({ counts, qr }: { counts: LinkCounts; qr: boolean }) {
  const { t } = useAdminText();
  return (
    <span style={muted}>
      {t('{total} counted ({today} today, UTC)', { total: counts.total, today: counts.today })}
      {qr ? `, ${t('{android} Android, {iphone} iPhone, {other} other', { android: counts.android, iphone: counts.iphone, other: counts.other })}` : ''}
    </span>
  );
}

export default function ShortLinksPanel({ eventId }: { eventId: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const { language, t } = useAdminText();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [placement, setPlacement] = useState('');
  const [kind, setKind] = useState<string>('qr');
  const [slug, setSlug] = useState('');

  const endpoint = `/api/admin/events/${eventId}/short-links`;

  const load = useCallback(async () => {
    try {
      setLoaded(await call<Loaded>(endpoint, undefined, 'Could not load the tracked links'));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load the tracked links');
    }
  }, [endpoint]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setNotice(null);
    try {
      setNotice({ severity: 'success', title: 'Done', message: await action() });
      await load();
    } catch (error) {
      setNotice({ severity: 'error', title: 'Not done', message: error instanceof Error ? error.message : 'Something went wrong' });
    } finally {
      setBusy(false);
    }
  };

  const add = () =>
    run(async () => {
      const data = await call<{ link: ShortLinkView }>(
        endpoint,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ placement, kind, ...(slug.trim() ? { slug } : {}) }) },
        'The link could not be added',
      );
      setPlacement('');
      setSlug('');
      return t('Added {url}', { url: data.link.url });
    });

  const toggle = (link: ShortLinkView) =>
    run(async () => {
      await call(endpoint, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug: link.slug, active: !link.active }) }, 'The link could not be changed');
      return t(link.active ? '{url} is off: it answers “not found” until it is switched on again; its counts stay.' : '{url} is on.', { url: link.url });
    });

  const copy = (url: string) =>
    run(async () => {
      await navigator.clipboard.writeText(url);
      return t('Copied {url}', { url });
    });

  if (loadError) return <InlineAlert title="Tracked links" message={loadError} severity="error" />;
  if (!loaded) return <StateBlock variant="loading" title={t('Loading the tracked links…')} />;

  const full = loaded.links.length >= loaded.limits.maxLinks;
  return (
    <section aria-labelledby="short-links-title" style={section}>
      <div style={sectionHead}>
        <h3 id="short-links-title" style={{ margin: 0 }}>
          {t('Tracked links')}
        </h3>
        <p style={{ ...muted, margin: '0.5rem 0 0' }}>
          {t('One link per placement (the giant screen, a poster, an email), each counted on its own. A count is a person’s browser being sent on, not a different person: previews made by chat apps, crawlers and prefetches are left out. QR versus link is based on the tracked URL’s configured kind, not on detecting how someone opened it. Use a separate QR-kind URL wherever a QR is displayed; older visits through a shared event URL cannot be split later. The totals are added to the event’s QR scans and link clicks in messmass')}
          {loaded.linkedToMessmass
            ? loaded.lastPush
              ? t('; last sent {time}.', { time: formatAdminDateTime(loaded.lastPush, language) })
              : t('; nothing has been sent yet.')
            : t(', but this event is not linked to messmass, so nothing is sent.')}
        </p>
      </div>

      <div style={sectionBody}>
        {notice ? (
          <div role="status">
            <InlineAlert title={notice.title} message={notice.message} severity={notice.severity} />
          </div>
        ) : null}

        {loaded.links.length === 0 ? (
          <p style={muted}>{t('No tracked links yet. Add one below, then use its address (or its QR code) in the placement it is named after.')}</p>
        ) : (
          <ul style={{ display: 'grid', gap: '0.75rem', listStyle: 'none', margin: 0, padding: 0 }}>
            {loaded.links.map((link) => (
              <li key={link.slug} style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 8, display: 'grid', gap: '0.5rem', padding: '0.75rem 1rem' }}>
                <Group gap="xs" wrap="wrap">
                  <Text fw={600}>{link.placement}</Text>
                  <Badge variant="light">{t(link.kind === 'qr' ? 'QR code' : 'Link')}</Badge>
                  <VisibilityStatusIcon isVisible={link.active} />
                </Group>
                <Group gap="xs" wrap="wrap">
                  <Code>{link.url}</Code>
                  <Button type="button" variant="light" size="xs" disabled={busy} onClick={() => void copy(link.url)}>
                    {t('Copy address')}
                  </Button>
                  <Button component="a" href={`${endpoint}/${link.slug}/qr?download=1`} variant="light" size="xs">
                    {t('QR code (SVG)')}
                  </Button>
                  <Button type="button" variant="light" size="xs" disabled={busy} onClick={() => void toggle(link)}>
                    {t(link.active ? 'Switch off' : 'Switch on')}
                  </Button>
                </Group>
                <CountsLine counts={link.counts} qr={link.kind === 'qr'} />
              </li>
            ))}
          </ul>
        )}

        {loaded.eventShortUrl ? (
          <div style={{ display: 'grid', gap: '0.25rem' }}>
            <Text fw={600}>{t('The event’s own short URL')}</Text>
            <Group gap="xs" wrap="wrap">
              <Code>{loaded.eventShortUrl.url}</Code>
            </Group>
            <CountsLine counts={loaded.eventShortUrl.counts} qr={false} />
          </div>
        ) : null}

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void add();
          }}
          style={{ display: 'grid', gap: '0.75rem' }}
        >
          <h4 style={{ margin: 0 }}>{t('Add a link')}</h4>
          <TextInput
            label={t('Placement')}
            description={t('Where this link is used, in your words, e.g. Giant screen, Poster, Email footer.')}
            value={placement}
            onChange={(event) => setPlacement(event.currentTarget.value)}
            maxLength={loaded.limits.maxPlacementLength}
            disabled={busy || full}
            required
          />
          <Select label="Kind" data={KINDS} localizeOptionLabels value={kind} onChange={(value) => setKind(value ?? 'qr')} allowDeselect={false} disabled={busy || full} />
          <TextInput
            label={t('Slug (optional)')}
            description={t('The end of the address. Leave empty for a short random one, which keeps a QR code coarse and easy to scan.')}
            value={slug}
            onChange={(event) => setSlug(event.currentTarget.value)}
            disabled={busy || full}
          />
          <div>
            <Button type="submit" loading={busy} disabled={busy || full || !placement.trim()}>
              {t('Add link')}
            </Button>
            {full ? <p style={muted}>{t('An event can have at most {max} tracked links.', { max: loaded.limits.maxLinks })}</p> : null}
          </div>
        </form>
      </div>
    </section>
  );
}
