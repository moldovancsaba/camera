'use client';

/**
 * The tabs of the Analytics view (issue 521, phase 1), each a function of the numbers of lib/analytics/report.ts: nothing here reads the database or computes a figure that the report does not
 * hold, so the page, the export and the counters for messmass say the same thing. Copy says "user" (dictionary rule).
 */

import Link from 'next/link';
import { formatHour } from '@/lib/analytics/format';
import { NOT_MEASURED, type EventReport, type EventsTableRow } from '@/lib/analytics/report';
import type { SourcesReport } from '@/lib/analytics/sources';
import { REPORT_TIME_ZONES } from '@/lib/analytics/time';
import { Bars, Columns, Metrics, Note, Panel, Table, useAnalyticsText, type BarRow } from './ui';

/** The words of this page: a count with its noun (`{n} photo` or `{n} photos`), and the rows whose names are ours, not the event's, in the language of the admin. */
function useSectionText() {
  const text = useAnalyticsText();
  return {
    ...text,
    plural: (count: number, one: string) => text.t(count === 1 ? `{n} ${one}` : `{n} ${one}s`, { n: text.formatCount(count) }),
    named: (rows: BarRow[]) => rows.map((row) => ({ ...row, label: text.t(row.label) })),
  };
}

export function OverviewSection({ report, sources, table }: { report: EventReport; sources?: SourcesReport; table?: EventsTableRow[] }) {
  const { t, plural, formatCount, formatShare, formatRate, formatDay, formatDuration } = useSectionText();
  const { photos, users, vetting, screens, emails, consents } = report;
  const days = report.activity.days;
  const hours = report.activity.hours;
  return (
    <>
      <Panel title="Photo outcomes" description="Full counts of photos approved, declined, and removed. Automatic removals are identified from captures marked NO USER; manually removed photos stay in these figures after deletion.">
        <Metrics
          items={[
            { label: 'Approved', value: formatCount(report.outcomes.approved), description: 'All approved photos, including deleted photos' },
            { label: 'Rejected', value: formatCount(report.outcomes.rejected), description: 'All rejected photos, including deleted photos' },
            { label: 'Deleted automatically (NO USER)', value: formatCount(report.scope.deletedAutomaticallyNoLogin), description: 'Automatically deleted after the 24-hour period without a registered user' },
            { label: 'Deleted automatically (other)', value: formatCount(report.scope.deletedAutomaticallyOther), description: 'Automatic deletions where a registered identity was recorded' },
            { label: 'Deleted manually', value: formatCount(report.scope.deletedManually), description: 'Archived, removed from this event, or permanently deleted by a person' },
          ]}
        />
      </Panel>

      <Metrics
        items={[
          { label: 'Users', value: formatCount(users.distinct), description: t('{returning} returned with 2+ photos; {single} had one photo in this range. {photos} without an e-mail or an account cannot be classified.', { returning: formatShare(users.returning, users.distinct), single: formatShare(users.distinct - users.returning, users.distinct), photos: plural(users.photosWithoutIdentity, 'photo') }) },
          { label: 'Approval rate', value: formatRate(photos.approvalRate), description: t('{approved} approved, {declined} declined, without the deleted photos', { approved: formatCount(photos.approved), declined: formatCount(photos.rejected) }) },
          { label: 'Time to first decision', value: formatDuration(vetting.timeToFirstDecision.avgSeconds), description: vetting.timeToFirstDecision.count > 0 ? t('Median {median}, over {photos}', { median: formatDuration(vetting.timeToFirstDecision.medianSeconds), photos: plural(vetting.timeToFirstDecision.count, 'decided photo') }) : 'No decision with a recorded time yet' },
          { label: 'Plays on the screens', value: formatCount(screens.plays), description: t('{photos} shown, {share} of those that may be shown', { photos: plural(screens.photosShown, 'photo'), share: formatShare(screens.eligibleShown, screens.eligible) }) },
          { label: 'Photo link e-mails sent', value: formatCount(emails.photoLink.sent), description: t('{failed} failed, {skipped} skipped', { failed: formatCount(emails.photoLink.failed), skipped: formatCount(emails.photoLink.skipped) }) },
          { label: 'Consents given', value: formatCount(consents.photosWithConsent), description: t('{photos} with no consent record (older ones)', { photos: plural(consents.photosWithoutConsent, 'photo') }) },
          ...(sources ? [{ label: 'Link and QR visits', value: formatCount(sources.totals.visits), description: t('{qr} through QR codes, {links} through links', { qr: formatCount(sources.totals.qr), links: formatCount(sources.totals.link) }) }] : []),
        ]}
      />

      {table ? (
        <Panel title="Events" description="The same counts for each event, the busiest first. Open one to see its tabs.">
          <Table
            caption="Photos and decisions by event"
            rows={table}
            getKey={(row) => row.key}
            empty="No event has a photo in this period."
            columns={[
              { key: 'name', header: 'Event', rowHeader: true, render: (row) => (row.id ? <Link href={`/admin/events/${row.id}/analytics`}>{row.name}</Link> : row.name) },
              { key: 'taken', header: 'Photos', numeric: true, render: (row) => formatCount(row.taken) },
              { key: 'approved', header: 'Approved', numeric: true, render: (row) => formatCount(row.approved) },
              { key: 'rejected', header: 'Declined', numeric: true, render: (row) => formatCount(row.rejected) },
              { key: 'autoNoUser', header: 'Auto-deleted (NO USER)', numeric: true, render: (row) => formatCount(row.deletedAutomaticallyNoLogin) },
              { key: 'autoOther', header: 'Auto-deleted (other)', numeric: true, render: (row) => formatCount(row.deletedAutomaticallyOther) },
              { key: 'manual', header: 'Manually deleted', numeric: true, render: (row) => formatCount(row.deletedManually) },
              { key: 'waiting', header: 'Waiting', numeric: true, render: (row) => formatCount(row.waiting) },
              { key: 'users', header: 'Users', numeric: true, render: (row) => formatCount(row.users) },
              { key: 'plays', header: 'Plays', numeric: true, render: (row) => formatCount(row.plays) },
              { key: 'time', header: 'Avg time to decision', numeric: true, render: (row) => formatDuration(row.avgDecisionSeconds) },
            ]}
          />
        </Panel>
      ) : null}

      <Panel title="Photos per day" description={t('By the day on the clock of {zone}. The table below has the number of every day.', { zone: zoneName(report) })}>
        <Columns
          columns={days.map((day) => ({ key: day.day, label: days.length <= 7 ? formatDay(day.day).replace(/^\D+ |, \D+$/, '') : day.day.slice(8), full: formatDay(day.day), value: day.photos, title: `${formatDay(day.day)}: ${plural(day.photos, 'photo')}, ${plural(day.users, 'user')}, ${t('{n} new', { n: formatCount(day.newUsers) })}` }))}
          ariaLabel="Photos per day"
          summary={report.activity.busiestDay ? t('The busiest day was {day} with {photos}.', { day: formatDay(report.activity.busiestDay.day), photos: plural(report.activity.busiestDay.photos, 'photo') }) : 'No photos.'}
          tickEvery={Math.min(5, Math.ceil(days.length / 5))}
          unit="Photos"
          min={14}
        />
        {days.length > 0 ? (
          <Table
            caption="Users and consents by day"
            rows={days}
            getKey={(row) => row.day}
            columns={[
              { key: 'day', header: 'Day', rowHeader: true, render: (row) => formatDay(row.day) },
              { key: 'photos', header: 'Photos', numeric: true, render: (row) => formatCount(row.photos) },
              { key: 'users', header: 'Users', numeric: true, render: (row) => formatCount(row.users) },
              { key: 'new', header: 'New users', numeric: true, render: (row) => formatCount(row.newUsers) },
              { key: 'consented', header: 'With consent', numeric: true, render: (row) => formatCount(row.consented) },
            ]}
          />
        ) : null}
      </Panel>

      <Panel title="Photos per hour of the day" description={t('All days together, on the clock of {zone}.', { zone: zoneName(report) })}>
        <Columns
          columns={hours.map((hour) => ({ key: String(hour.hour), label: String(hour.hour).padStart(2, '0'), full: formatHour(hour.hour), value: hour.photos, title: `${formatHour(hour.hour)}: ${plural(hour.photos, 'photo')}, ${plural(hour.users, 'user')}` }))}
          ariaLabel="Photos per hour of the day"
          summary={report.activity.busiestHour ? t('The busiest hour was {hour} with {photos}.', { hour: formatHour(report.activity.busiestHour.hour), photos: plural(report.activity.busiestHour.photos, 'photo') }) : 'No photos.'}
          tickEvery={3}
          unit="Photos"
        />
      </Panel>

      <NotMeasuredPanel />
    </>
  );
}

const zoneName = (report: EventReport) => REPORT_TIME_ZONES.find((zone) => zone.id === report.options.timeZone)?.label ?? report.options.timeZone;

export function NotMeasuredPanel() {
  const { t } = useSectionText();
  return (
    <Panel title="Not measured yet" description="What the audit asks for and the data cannot give today. These are not zeros: nothing records them yet. The journey is on its own tab, from the day the recording was switched on.">
      <ul data-not-measured style={{ display: 'grid', gap: 'var(--mantine-spacing-sm)', listStyle: 'none', margin: 0, padding: 0 }}>
        {NOT_MEASURED.map((row) => (
          <li key={row.what} style={{ borderBottom: '1px solid var(--mantine-color-default-border)', display: 'grid', gap: 2, paddingBottom: 'var(--mantine-spacing-sm)' }}>
            <strong style={{ fontSize: 'var(--mantine-font-size-sm)' }}>{t(row.what)}</strong>
            <span style={{ fontSize: 'var(--mantine-font-size-sm)' }}>{t(row.why)}</span>
            <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: 'var(--mantine-font-size-xs)' }}>{t('Waits for')}: {t(row.waitsFor)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function PhotosSection({ report }: { report: EventReport }) {
  const { t, named, formatCount, formatShare } = useSectionText();
  const { users, choices, framing } = report;
  return (
    <>
      <Panel title="Users" description="A user is told apart by e-mail address or account; a photo with neither cannot be traced to anyone, so it is in the photo counts and not here.">
        <Metrics
          items={[
            { label: 'Different users', value: formatCount(users.distinct), description: t('{photos} photos, {each} a user', { photos: formatCount(report.photos.taken), each: formatCount(users.photosPerUser) }) },
            { label: 'Signed in', value: formatCount(users.signedIn), description: 'With an account (Google, Facebook or another)' },
            { label: 'Gave an e-mail', value: formatCount(users.typedEmail), description: 'Typed their e-mail and did not sign in' },
            { label: 'Returning users (2+ photos)', value: formatShare(users.returning, users.distinct), description: t('{n} of {all} identifiable users in this date range', { n: formatCount(users.returning), all: formatCount(users.distinct) }) },
            { label: 'New users (one photo)', value: formatShare(users.distinct - users.returning, users.distinct), description: t('{n} of {all} identifiable users in this date range', { n: formatCount(users.distinct - users.returning), all: formatCount(users.distinct) }) },
            { label: 'Photos with no e-mail or account', value: formatCount(users.photosWithoutIdentity), description: 'Older photos and events that do not ask' },
            { label: 'Registered', value: formatCount(users.registered), description: t('{n} of them took a photo ({share}). People who gave their e-mail at the Who-are-you step.', { n: formatCount(users.registeredWithPhoto), share: formatShare(users.registeredWithPhoto, users.registered) }) },
          ]}
        />
      </Panel>

      <Panel title="Devices and how the photo was provided" description="The device is read from the browser's own description; an iPad that asks for the desktop site counts as a desktop.">
        <Bars label="Devices" rows={named(report.devices)} total={report.photos.taken} />
        <Bars label="How the photo was provided" rows={named(report.methods)} total={report.photos.taken} />
        <Bars label="Framing of the photo" rows={named(framing.modes)} total={report.photos.taken} />
        <Note>
          {t('{n} of {all} photos with a record were taken with the front camera (mirrored).', { n: formatCount(framing.mirrored), all: formatCount(framing.mirroredKnown) })}
        </Note>
      </Panel>

      <Panel title="Frames, messages and layouts chosen" description="What each photo recorded: the event's own frame by name, or the generated default frame with its message and layout.">
        <strong style={{ fontSize: 'var(--mantine-font-size-sm)' }}>{t('Frames')}</strong>
        <Bars label="Frames chosen" rows={choices.frames.map((row) => (row.id.startsWith('own|') ? row : { ...row, label: t(row.label) }))} total={report.photos.taken} />
        <strong style={{ fontSize: 'var(--mantine-font-size-sm)' }}>{t('Messages ({n} photos carry one)', { n: formatCount(choices.withMessage) })}</strong>
        <Bars label="Messages chosen" rows={choices.messages} total={choices.withMessage} empty="No photo recorded a message." />
        <strong style={{ fontSize: 'var(--mantine-font-size-sm)' }}>{t('Layouts')}</strong>
        <Bars label="Layouts chosen" rows={choices.layouts.map((row) => ({ ...row, label: row.label.replace(/^Layout/, t('Layout')) }))} total={choices.withMessage} empty="No photo recorded a layout." />
      </Panel>
    </>
  );
}

export function VettingSection({ report }: { report: EventReport }) {
  const { t, plural, named, formatCount, formatRate, formatDay, formatDuration } = useSectionText();
  const { photos, vetting } = report;
  const time = vetting.timeToFirstDecision;
  return (
    <>
      <Metrics
        items={[
          { label: 'Waiting now', value: formatCount(photos.waiting), description: photos.oldestWaitingSeconds !== null ? t('The oldest has waited {time}', { time: formatDuration(photos.oldestWaitingSeconds) }) : 'Nothing is waiting' },
          { label: 'Approved', value: formatCount(photos.approved), description: t('{share} of the approved and declined photos; photos deleted later are not in it', { share: formatRate(photos.approvalRate) }) },
          { label: 'Declined', value: formatCount(report.outcomes.rejected), description: t('{n} still active; deleted rejections remain included in the total', { n: formatCount(photos.rejected) }) },
          { label: 'Not vetted', value: formatCount(photos.notVetted), description: 'Taken before vetting or at an event without it' },
          { label: 'Average time to first decision', value: formatDuration(time.avgSeconds), description: time.count > 0 ? t('Median {median}, longest {longest}', { median: formatDuration(time.medianSeconds), longest: formatDuration(time.maxSeconds) }) : 'No decision with a recorded time yet' },
          { label: 'Decisions', value: formatCount(vetting.decisions), description: t('{approvals} approvals, {declines} declines on {photos}', { approvals: formatCount(vetting.approvals), declines: formatCount(vetting.rejections), photos: plural(vetting.decidedPhotos, 'photo') }) },
        ]}
      />

      <Panel title="How long photos waited for the first decision" description="From the photo being handed in to the first approval or decline.">
        <Bars label="Time to first decision" rows={named(vetting.timeBuckets)} total={time.count} empty="No decision with a recorded time yet." />
        {vetting.approvedWithoutRecord > 0 ? <Note>{t('{photos} carry no record of who decided and when (approved when vetting was switched on for the event), so they have no time.', { photos: plural(vetting.approvedWithoutRecord, 'approved photo') })}</Note> : null}
        {vetting.decidedAgain > 0 ? <Note>{t(vetting.decidedAgain === 1 ? '{photos} was decided again after the first decision; only the first counts for the time.' : '{photos} were decided again after the first decision; only the first counts for the time.', { photos: plural(vetting.decidedAgain, 'photo') })}</Note> : null}
      </Panel>

      <Panel title="Current review queue age" description="How long photos still waiting for a first decision have been in the queue, measured now. The 24-hour band is an operational alert, not a promise or legal deadline.">
        <Bars label="Photos waiting by age" rows={named(photos.waitingAgeBuckets)} total={photos.waiting} empty="No photos are waiting for review." />
      </Panel>

      <Panel title="Who decided" description="Every approval and decline by the person who made it, and the time of the photos that person decided first.">
        <Table
          caption="Decisions by person"
          rows={vetting.reviewers}
          getKey={(row) => row.by}
          empty="Nobody has decided a photo yet."
          columns={[
            { key: 'by', header: 'Person', rowHeader: true, render: (row) => row.by },
            { key: 'approvals', header: 'Approved', numeric: true, render: (row) => formatCount(row.approvals) },
            { key: 'rejections', header: 'Declined', numeric: true, render: (row) => formatCount(row.rejections) },
            { key: 'first', header: 'Decided first', numeric: true, render: (row) => formatCount(row.firstDecisions) },
            { key: 'avg', header: 'Average time', numeric: true, render: (row) => formatDuration(row.avgSeconds) },
            { key: 'median', header: 'Median time', numeric: true, render: (row) => formatDuration(row.medianSeconds) },
          ]}
        />
        <Table
          caption="Decisions by day"
          rows={vetting.decisionsByDay}
          getKey={(row) => row.day}
          empty="No decisions yet."
          columns={[
            { key: 'day', header: 'Day', rowHeader: true, render: (row) => formatDay(row.day) },
            { key: 'approvals', header: 'Approved', numeric: true, render: (row) => formatCount(row.approvals) },
            { key: 'rejections', header: 'Declined', numeric: true, render: (row) => formatCount(row.rejections) },
          ]}
        />
      </Panel>

      <Panel title="Why photos were declined" description="Each reason shows its share of photos declined now. A photo can have more than one reason, so these percentages can add up to more than 100%. The words a reviewer wrote beside them are counted below.">
        <Bars label="Reasons chosen for declines" rows={named(vetting.rejectReasons)} total={photos.rejected} empty="No declined photo carries a reason from the list yet." />
        <Note>
          {t('{photos} with a reason from the list, {n} without (declined before the list existed).', { photos: plural(photos.rejected - vetting.rejectedWithoutReasons, 'declined photo'), n: formatCount(vetting.rejectedWithoutReasons) })}
        </Note>
        <strong style={{ fontSize: 'var(--mantine-font-size-sm)' }}>{t('Words written beside the decision')}</strong>
        <Bars label="Reasons written for declines" rows={vetting.reasons.top} total={vetting.reasons.rejectionsWithReason} empty="No decline has a reason written." />
        <Note>
          {t('{declines} with a reason written, {n} without.', { declines: plural(vetting.reasons.rejectionsWithReason, 'decline'), n: formatCount(vetting.reasons.rejectionsWithoutReason) })}
        </Note>
      </Panel>

    </>
  );
}

export function ScreensSection({ report }: { report: EventReport }) {
  const { t, plural, formatCount, formatShare, formatDateTime } = useSectionText();
  const { screens } = report;
  return (
    <>
      <Metrics
        items={[
          { label: 'Plays', value: formatCount(screens.plays), description: 'Photos shown on the giant screens, every time one appeared' },
          { label: 'Photos shown', value: formatCount(screens.photosShown), description: t('{share} of the {photos} the screens may show', { share: formatShare(screens.eligibleShown, screens.eligible), photos: plural(screens.eligible, 'photo') }) },
          { label: 'Plays per shown photo', value: formatCount(screens.avgPlaysPerShownPhoto), description: t('The most played photo was shown {times}', { times: plural(screens.mostPlays, 'time') }) },
          { label: 'Last play', value: formatDateTime(screens.lastPlayedAt, report.options.timeZone), description: t('On the clock of {zone}', { zone: zoneName(report) }) },
        ]}
      />
      <Panel title="Plays by slideshow" description="Only a running count and the time of the last play are kept for each photo and slideshow, so plays per hour or per screen need the journey recording of phase 2.">
        <Table
          caption="Plays by slideshow"
          rows={screens.bySlideshow}
          getKey={(row) => row.id}
          empty="No slideshow has played a photo of this event."
          columns={[
            { key: 'name', header: 'Slideshow', rowHeader: true, render: (row) => row.name },
            { key: 'plays', header: 'Plays', numeric: true, render: (row) => formatCount(row.plays) },
            { key: 'photos', header: 'Photos shown', numeric: true, render: (row) => formatCount(row.photos) },
            { key: 'last', header: 'Last play', render: (row) => formatDateTime(row.lastPlayedAt, report.options.timeZone) },
          ]}
        />
      </Panel>
    </>
  );
}

export function SourcesSection({ sources, eventId }: { sources: SourcesReport; eventId: string }) {
  const { t, plural, formatCount, formatRate, formatDay } = useSectionText();
  return (
    <>
      <Metrics
        items={[
          { label: 'Visits', value: formatCount(sources.totals.visits), description: 'People sent on through a link; one person who scans twice counts twice' },
          { label: 'Through QR codes', value: formatCount(sources.totals.qr), description: t('{iphone} iPhone, {android} Android, {other} other (all links)', { iphone: formatCount(sources.totals.iphone), android: formatCount(sources.totals.android), other: formatCount(sources.totals.other) }) },
          { label: 'Through links', value: formatCount(sources.totals.link), description: "Including the event's own short address" },
          { label: 'Attributed photo submissions', value: formatCount(sources.totals.photoSubmissions), description: 'Saved user photos whose source slug matched a tracked event link' },
          { label: 'Link-to-photo rate', value: formatRate(sources.totals.photoConversionRate), description: 'Attributed photo submissions divided by recorded link visits' },
        ]}
      />
      <Panel title="Visits and photo submissions by link" description="Tracked link visits and the saved user photos attributed through each short link. Days are UTC days; attribution is based on a validated link slug carried through the capture flow.">
        <Table
          caption="Visits by link"
          rows={sources.rows}
          getKey={(row) => row.slug}
          empty="This event has no tracked link and its short address has no visit yet."
          columns={[
            { key: 'placement', header: 'Where', rowHeader: true, render: (row) => (row.active ? row.placement : `${row.placement} (${t('switched off')})`) },
            { key: 'kind', header: 'Kind', render: (row) => t(row.kind === 'qr' ? 'QR code' : 'Link') },
            { key: 'visits', header: 'Visits', numeric: true, render: (row) => formatCount(row.visits) },
            { key: 'submissions', header: 'Photo submissions', numeric: true, render: (row) => formatCount(row.photoSubmissions) },
            { key: 'conversion', header: 'Visit-to-photo rate', numeric: true, render: (row) => formatRate(row.photoConversionRate) },
            { key: 'iphone', header: 'iPhone', numeric: true, render: (row) => formatCount(row.iphone) },
            { key: 'android', header: 'Android', numeric: true, render: (row) => formatCount(row.android) },
            { key: 'other', header: 'Other', numeric: true, render: (row) => formatCount(row.other) },
            { key: 'last', header: 'Last visit', render: (row) => (row.lastDay ? formatDay(row.lastDay) : t('n/a')) },
          ]}
        />
        <Note>
          {t('Links are made and switched off in the Short links panel:')} <Link href={`/admin/events/${eventId}`}>{t('event overview')}</Link>.
        </Note>
      </Panel>
      <Panel title="Visits per day">
        <Columns
          columns={sources.days.map((day) => ({ key: day.day, label: day.day.slice(8), full: formatDay(day.day), value: day.visits, title: `${formatDay(day.day)}: ${plural(day.visits, 'visit')}` }))}
          ariaLabel="Visits per day"
          summary={t('{n} visits in all.', { n: formatCount(sources.totals.visits) })}
          tickEvery={Math.min(5, Math.ceil(sources.days.length / 5))}
          unit="Visits"
          min={14}
        />
      </Panel>
    </>
  );
}

export function EmailsSection({ report }: { report: EventReport }) {
  const { t, named, formatCount, formatShare, formatDateTime } = useSectionText();
  const { emails, consents } = report;
  const rows = [
    { key: 'welcome', name: 'Welcome', sent: emails.welcome.sent, other: t('{n} registered', { n: formatCount(emails.welcome.registrations) }), note: 'When somebody registers at the Who-are-you step. Off unless the event switched it on.' },
    { key: 'arrived', name: 'Arrived', sent: emails.arrived.sent, other: t('n/a'), note: 'When a photo is submitted. Off unless the event switched it on.' },
    {
      key: 'link',
      name: 'Photo link (approved)',
      sent: emails.photoLink.sent,
      other: t('{failed} failed, {skipped} skipped', { failed: formatCount(emails.photoLink.failed), skipped: formatCount(emails.photoLink.skipped) }),
      note: t('{saved} after approval or saving, {related} with related photos, {tryOn} for a new try-on result.', { saved: formatCount(emails.photoLink.byKind.afterSave), related: formatCount(emails.photoLink.byKind.relatedPhotos), tryOn: formatCount(emails.photoLink.byKind.tryOnRerun) }),
    },
    { key: 'declined', name: 'Declined', sent: emails.declined.sent, other: t('{n} not sent', { n: formatCount(emails.declined.notSent) }), note: 'When a reviewer declines a photo.' },
    { key: 'follow', name: 'Follow up', sent: 0, other: t('n/a'), note: 'Not sent yet: the daily job that sends it is added later.' },
  ];
  return (
    <>
      <Panel title="E-mails sent" description="What the photos and registrations of the event record. A failed or skipped welcome or arrived e-mail leaves no trace, and nothing records opens, clicks or bounces.">
        <Table
          caption="E-mails by type"
          rows={rows}
          getKey={(row) => row.key}
          columns={[
            { key: 'name', header: 'E-mail', rowHeader: true, render: (row) => t(row.name) },
            { key: 'sent', header: 'Sent', numeric: true, render: (row) => formatCount(row.sent) },
            { key: 'other', header: 'Other', render: (row) => row.other },
            { key: 'note', header: 'Note', render: (row) => t(row.note) },
          ]}
        />
        {emails.photoLink.skippedBy.length > 0 ? (
          <>
            <strong style={{ fontSize: 'var(--mantine-font-size-sm)' }}>{t('Why the photo link e-mail was skipped')}</strong>
            <Bars label="Reasons the photo link e-mail was skipped" rows={named(emails.photoLink.skippedBy)} total={emails.photoLink.skipped} />
          </>
        ) : null}
      </Panel>

      <Panel title="Consents given" description="Each photo carries the consents the user accepted, with the exact words and the time. Only acceptances are stored: someone who leaves at the consent page leaves nothing.">
        <Metrics
          items={[
            { label: 'Photos with a consent', value: formatCount(consents.photosWithConsent), description: t('{share} of the photos taken', { share: formatShare(consents.photosWithConsent, report.photos.taken) }) },
            { label: 'Photos with no consent record', value: formatCount(consents.photosWithoutConsent), description: 'Older photos, and photos of people who signed in before the fix of 9 October' },
            { label: 'Consent records', value: formatCount(consents.records), description: 'Acceptances in all (a photo can carry several)' },
            { label: 'Allowed in the public gallery', value: formatCount(consents.galleryConsent), description: 'The separate permission, kept as evidence' },
            { label: 'Allowed on the public wall', value: formatCount(consents.wallOptIn), description: "The user's choice at capture" },
          ]}
        />
        <Table
          caption="Consents by wording"
          rows={consents.byLabel}
          getKey={(row) => row.id}
          empty="No photo carries a consent record."
          columns={[
            { key: 'label', header: 'What the user accepted', rowHeader: true, render: (row) => row.label },
            { key: 'page', header: 'Page', render: (row) => t(row.pageType === 'cta' ? 'Call to action' : 'Accept') },
            { key: 'count', header: 'Accepted', numeric: true, render: (row) => formatCount(row.count) },
            { key: 'first', header: 'First', render: (row) => formatDateTime(row.firstAt, report.options.timeZone) },
            { key: 'last', header: 'Last', render: (row) => formatDateTime(row.lastAt, report.options.timeZone) },
          ]}
        />
      </Panel>
    </>
  );
}
