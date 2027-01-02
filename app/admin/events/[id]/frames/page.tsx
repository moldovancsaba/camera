'use client';

/**
 * Event library: frames (camera#361, docs/LIBRARIES.md)
 *
 * The frames of one event. "Assigned" are the frames the event uses; the event takes them from its partner's library (never straight from the
 * global library) or uploads its own. Frames the event has not taken yet are listed under "Available" with their pictures.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import SemanticButton from '@/components/gds/CameraSemanticButton';
import WorkspaceHeader from '@/components/admin/WorkspaceHeader';
import GeneratedFramePanel, { type Notice } from '@/components/admin/GeneratedFramePanel';
import FrameSelectionPanel from '@/components/admin/FrameSelectionPanel';
import LibraryItemCard from '@/components/admin/library/LibraryItemCard';
import LibraryUploadForm from '@/components/admin/library/LibraryUploadForm';
import VisualAssetPolicyActions from '@/components/admin/library/VisualAssetPolicyActions';
import LibraryUploadActiveToggle from '@/components/admin/library/LibraryUploadActiveToggle';
import AssetUsageResolution from '@/components/admin/library/AssetUsageResolution';
import MessageAreaEditor from '@/components/admin/library/MessageAreaEditor';
import FrameAssetEditor from '@/components/admin/library/FrameAssetEditor';
import EventFrameMessageUploadFields from '@/components/admin/library/EventFrameMessageUploadFields';
import AdvancedFrameLayout from '@/components/admin/AdvancedFrameLayout';
import type { MessageArea } from '@/lib/frame/message-area';
import { LabelTag, StateBlock, useGdsConfirm } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import VisibilityStatusIcon from '@/components/gds/VisibilityStatusIcon';
import type { EventLibrary } from '@/lib/library/types';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminOperationText } from '@/lib/i18n/admin-operations';

interface Payload<T> {
  data?: T;
  error?: string;
}

const GRID = { display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))' } as const;
const SECTION = { border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', overflow: 'hidden' } as const;

class AdminRequestFailure extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'An unexpected error occurred';
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response.json().catch(() => null)) as Payload<T> | null;
  if (!response.ok || !payload) throw new AdminRequestFailure(payload?.error || `Request failed (${response.status})`, response.status);
  return payload.data as T;
}

export default function EventFramesPage({ params }: { params: Promise<{ id: string }> }) {
  const language = useUiLanguage();
  const t = (source: string) => adminOperationText(source, language);
  const [eventId, setEventId] = useState('');
  const [eventName, setEventName] = useState<string | null>(null);
  const [generatedFrameEnabled, setGeneratedFrameEnabled] = useState(false);
  const [library, setLibrary] = useState<EventLibrary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editingFrame, setEditingFrame] = useState<string | null>(null);
  // What the panel said after it changed the frames: the panel starts again with the new frames, and takes the message with it.
  const [panelNotice, setPanelNotice] = useState<Notice | null>(null);
  // Bumped when the messages or their frames change, so the selection setting reads them again.
  const [designVersion, setDesignVersion] = useState(0);
  const [usageConflict, setUsageConflict] = useState<string | null>(null);
  const { confirm, confirmDestructive } = useGdsConfirm();

  useEffect(() => {
    params.then((resolved) => setEventId(resolved.id));
  }, [params]);

  const reload = useCallback(async () => {
    if (!eventId) return;
    setLibrary(await call<EventLibrary>(`/api/events/${eventId}/library?kind=frames`));
  }, [eventId]);

  const onDesignChanged = useCallback(() => setDesignVersion((version) => version + 1), []);

  useEffect(() => {
    if (!eventId) return;
    void (async () => {
      try {
        setLoading(true);
        const loaded = await call<{ event?: { name: string; generatedFrameEnabled?: boolean } }>(`/api/events/${eventId}`);
        if (!loaded.event) throw new Error('Event not found');
        setEventName(loaded.event.name);
        setGeneratedFrameEnabled(loaded.event.generatedFrameEnabled === true);
        await reload();
      } catch (loadError) {
        setError(errorText(loadError));
      } finally {
        setLoading(false);
      }
    })();
  }, [eventId, reload]);

  const act = async (run: () => Promise<unknown>) => {
    setBusy(true);
    setActionError(null);
    try {
      await run();
      await reload();
    } catch (actionFailure) {
      setActionError(errorText(actionFailure));
    } finally {
      setBusy(false);
    }
  };

  const assign = (frameId: string) =>
    act(() => call(`/api/events/${eventId}/frames`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frameId, isActive: true }) }));
  const remove = (frameId: string, name: string) => {
    return (async () => {
      const confirmed = await confirm({ title: 'Remove frame from this event', message: `The event will stop offering “${name}”. The frame remains in its source library.`, confirmAction: 'confirm' });
      if (confirmed) await act(() => call(`/api/events/${eventId}/frames/${frameId}`, { method: 'DELETE' }));
    })();
  };
  const toggle = (frameId: string) => act(() => call(`/api/events/${eventId}/frames/${frameId}/toggle`, { method: 'PATCH' }));
  const saveMessageArea = async (frameId: string, messageArea: MessageArea | null) => {
    await call(`/api/events/${eventId}/library/items/${frameId}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'frames', messageArea }) });
    setEditing(null);
    await reload();
  };
  const deleteUpload = async (frameId: string, name: string) => {
    const confirmed = await confirmDestructive({ title: 'Delete frame upload', message: 'This removes the frame from this event library. Remove or replace its event assignment, or upload a copy, before deleting.', targetName: name });
    if (!confirmed) return;
    setBusy(true);
    setActionError(null);
    try {
      await call(`/api/events/${eventId}/library/items/${frameId}?kind=frames`, { method: 'DELETE' });
      setUsageConflict(null);
      await reload();
    } catch (failure) {
      if (failure instanceof AdminRequestFailure && failure.status === 409) setUsageConflict(frameId);
      else setActionError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <StateBlock variant="loading" title="Loading frames..." />;

  if (error || !eventName || !library) {
    return (
      <div style={{ display: 'grid', gap: '1rem' }}>
        <InlineAlert title="Error" message={error || 'Event not found'} severity="error" />
        <Link href="/admin/events">← Back to Events</Link>
      </div>
    );
  }

  const partnerName = library.partner?.name ?? 'its partner';
  const hasOwnActiveFrame = library.assigned.some((entry) => entry.assignment.isActive === true && entry.messageArea === null);

  return (
    <div style={{ display: 'grid', gap: '2rem' }}>
      <nav aria-label="Breadcrumb">
        <Link href="/admin/events">Events</Link>
        <span aria-hidden> / </span>
        <Link href={`/admin/events/${eventId}`}>{eventName}</Link>
        <span aria-hidden> / </span>
        <span>Frames</span>
      </nav>

      <WorkspaceHeader
        eyebrow="Events"
        title="Manage Event Frames"
        description={`The frames of ${eventName}. It takes them from the library of ${partnerName}, or you upload frames for this event only.`}
      />
      {usageConflict ? <AssetUsageResolution kind="frames" assetId={usageConflict} /> : null}

      {/* A frame that carries messages is not a frame of the event's own (camera#366); the panel starts again when the frames change, so it offers the current ones. */}
      <GeneratedFramePanel
        key={library.assigned.map((entry) => `${entry.id}:${entry.assignment.isActive === true ? 1 : 0}:${entry.messageArea ? 1 : 0}`).join(',')}
        eventId={eventId}
        onEnabledChanged={setGeneratedFrameEnabled}
        onLibraryChanged={async (notice) => {
          setPanelNotice(notice);
          await reload();
        }}
        onDesignChanged={onDesignChanged}
        initialNotice={panelNotice}
        hasOwnActiveFrame={hasOwnActiveFrame}
      />

      {generatedFrameEnabled || hasOwnActiveFrame || library.assigned.some((entry) => entry.assignment.isActive === true) ? <FrameSelectionPanel
        key={`${designVersion}:${library.assigned.map((entry) => `${entry.id}:${entry.assignment.isActive === true ? 1 : 0}:${entry.messageArea ? 1 : 0}`).join(',')}`}
        eventId={eventId}
      /> : null}

      <AdvancedFrameLayout level={{ scope: 'event', eventId, onDesignChanged }} />

      {actionError ? <InlineAlert title="That did not work" message={actionError} severity="error" /> : null}
      {!library.partner ? <InlineAlert title="No partner" message="This event has no partner, so it has no library to take frames from. You can still upload frames for this event." severity="warning" /> : null}
      {library.missing.length > 0 ? (
        <InlineAlert
          title={`${library.missing.length} assigned frame${library.missing.length === 1 ? '' : 's'} no longer exist${library.missing.length === 1 ? 's' : ''}`}
          message={
            <span style={{ display: 'grid', gap: '0.5rem' }}>
              {library.missing.map((entry) => (
                <span key={entry.id} style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <code>{entry.id}</code>
                  <SemanticButton action="event-frames:remove" variant="danger" size="xs" disabled={busy} onClick={() => void act(() => call(`/api/events/${eventId}/frames/${entry.id}`, { method: 'DELETE' }))}>
                    Remove frame
                  </SemanticButton>
                </span>
              ))}
            </span>
          }
          severity="warning"
        />
      ) : null}

      <section style={SECTION}>
        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          <h3 style={{ margin: 0 }}>Assigned frame graphics ({library.assigned.length})</h3>
          <p style={{ color: 'var(--mantine-color-dimmed)', margin: '0.35rem 0 0' }}>These are the source graphics assigned to this event. A message editor can combine each graphic with one or more messages, so the number of ready compositions can be larger than this count. An event with its own list is no longer changed by the defaults of its partner.</p>
        </div>
        <div style={{ padding: '1rem' }}>
          {library.assigned.length === 0 ? (
            <p style={{ color: 'var(--mantine-color-dimmed)', margin: '2rem 0', textAlign: 'center' }}>No frames assigned yet</p>
          ) : (
            <div style={GRID}>
              {library.assigned.map((entry) => {
                const active = entry.assignment.isActive === true;
                return (
                  <LibraryItemCard
                    key={entry.id}
                    name={entry.name}
                    imageUrl={entry.imageUrl}
                    thumbnailUrl={entry.thumbnailUrl}
                    noun="frame"
                    scope={entry.scope}
                    wide={editing === entry.id || editingFrame === entry.id}
                    note={entry.messageArea ? 'Users never pick this frame: the messages of this event are written on it.' : undefined}
                    badges={
                      <>
                        <VisibilityStatusIcon isVisible={active} />
                        {entry.messageArea ? <LabelTag tone="info" label="Carries messages" /> : null}
                        {!entry.stillInPartnerLibrary ? <LabelTag tone="warning" label="No longer in the partner library" /> : null}
                        {!entry.itemActive ? <VisibilityStatusIcon isVisible={false} /> : null}
                      </>
                    }
                    actions={
                      <>
                        <SemanticButton action={active ? 'library:switch-off' : 'library:switch-on'} variant="secondary" size="xs" disabled={busy} onClick={() => void toggle(entry.id)}>
                          {active ? 'Switch off' : 'Switch on'}
                        </SemanticButton>
                        <SemanticButton action="event-frames:remove" variant="danger" size="xs" disabled={busy} onClick={() => void remove(entry.id, entry.name)}>
                          Remove frame
                        </SemanticButton>
                        {entry.scope === 'event' ? (
                          <SemanticButton action="library:message-area" variant="secondary" size="xs" disabled={busy} onClick={() => setEditingFrame(editingFrame === entry.id ? null : entry.id)}>
                            Edit frame name/image
                          </SemanticButton>
                        ) : null}
                        {entry.scope === 'event' ? (
                          <LibraryUploadActiveToggle level="event" ownerId={eventId} kind="frames" id={entry.id} itemActive={entry.itemActive} onSaved={reload} />
                        ) : null}
                        {entry.scope === 'event' ? (
                          <SemanticButton action="library:message-area" variant="secondary" size="xs" disabled={busy} onClick={() => setEditing(editing === entry.id ? null : entry.id)}>
                            Message area
                          </SemanticButton>
                        ) : null}
                        {entry.scope === 'event' ? (
                          <SemanticButton action="library:delete-upload" variant="danger" size="xs" disabled={busy} onClick={() => void deleteUpload(entry.id, entry.name)}>
                            Delete upload
                          </SemanticButton>
                        ) : null}
                        {entry.scope !== 'event' && entry.stillInPartnerLibrary ? <VisualAssetPolicyActions level="event" ownerId={eventId} kind="frames" id={entry.id} scope={entry.scope} hidden={library.policy?.hidden?.some((ref) => ref.kind === 'frames' && ref.id === entry.id)} onSaved={reload} /> : null}
                      </>
                    }
                  >
                    {editing === entry.id ? (
                      <MessageAreaEditor pictureUrl={entry.imageUrl} name={entry.name} value={entry.messageArea} disabled={busy} onSave={(area) => saveMessageArea(entry.id, area)} onCancel={() => setEditing(null)} />
                    ) : null}
                    {editingFrame === entry.id && entry.scope === 'event' ? (
                      <FrameAssetEditor
                        endpoint={`/api/events/${eventId}/library/items/${entry.id}`}
                        scope="event"
                        name={entry.name}
                        imageUrl={entry.imageUrl}
                        thumbnailUrl={entry.thumbnailUrl}
                        disabled={busy}
                        onSaved={async () => { setEditingFrame(null); await reload(); onDesignChanged(); }}
                        onCancel={() => setEditingFrame(null)}
                      />
                    ) : null}
                  </LibraryItemCard>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section style={SECTION}>
        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          <h3 style={{ margin: 0 }}>Available Frames ({library.available.length})</h3>
          <p style={{ color: 'var(--mantine-color-dimmed)', margin: '0.35rem 0 0' }}>
            From the library of {partnerName}, and uploads for this event, that the event has not taken yet. A frame that is not listed here has to be added to the partner library first.
            {library.partner ? (
              <>
                {' '}
                <Link href={`/admin/partners/${library.partner.adminId}/frames`}>Open the library of {library.partner.name}</Link>
              </>
            ) : null}
          </p>
        </div>
        <div style={{ padding: '1rem' }}>
          {library.available.length === 0 ? (
            <p style={{ color: 'var(--mantine-color-dimmed)', margin: '2rem 0', textAlign: 'center' }}>Nothing left to assign</p>
          ) : (
            <div style={GRID}>
              {library.available.map((item) => (
                <LibraryItemCard
                  key={item.id}
                  name={item.name}
                  imageUrl={item.imageUrl}
                  thumbnailUrl={item.thumbnailUrl}
                  noun="frame"
                  scope={item.scope}
                  wide={editingFrame === item.id}
                  badges={item.messageArea ? <LabelTag tone="info" label="Carries messages" /> : undefined}
                  actions={
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <SemanticButton action="event-frames:assign" size="xs" disabled={busy} onClick={() => void assign(item.id)}>Assign frame</SemanticButton>
                      {item.scope === 'event' ? (
                        <SemanticButton action="frames:edit" variant="secondary" size="xs" disabled={busy} onClick={() => setEditingFrame(editingFrame === item.id ? null : item.id)}>
                          Edit frame name/image
                        </SemanticButton>
                      ) : null}
                      {item.scope !== 'event' ? <VisualAssetPolicyActions level="event" ownerId={eventId} kind="frames" id={item.id} scope={item.scope} onSaved={reload} /> : null}
                    </div>
                  }
                >
                  {editingFrame === item.id && item.scope === 'event' ? (
                    <FrameAssetEditor
                      endpoint={`/api/events/${eventId}/library/items/${item.id}`}
                      scope="event"
                      name={item.name}
                      imageUrl={item.imageUrl}
                      thumbnailUrl={item.thumbnailUrl}
                      disabled={busy}
                      onSaved={async () => { setEditingFrame(null); await reload(); onDesignChanged(); }}
                      onCancel={() => setEditingFrame(null)}
                    />
                  ) : null}
                </LibraryItemCard>
              ))}
            </div>
          )}
        </div>
      </section>

      {library.inheritanceEnabled && library.hidden?.length ? <section style={SECTION} aria-labelledby="hidden-event-frames-heading">
        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          <h3 id="hidden-event-frames-heading" style={{ margin: 0 }}>Hidden at this event ({library.hidden.length})</h3>
          <p style={{ color: 'var(--mantine-color-dimmed)', margin: '0.35rem 0 0' }}>Restore a frame here without changing its partner or global sharing rules.</p>
        </div>
        <div style={{ padding: '1rem' }}><div style={GRID}>{library.hidden.map((item) => <LibraryItemCard key={item.id} name={item.name} imageUrl={item.imageUrl} thumbnailUrl={item.thumbnailUrl} noun="frame" scope={item.scope} badges={<VisibilityStatusIcon isVisible={false} />} actions={<VisualAssetPolicyActions level="event" ownerId={eventId} kind="frames" id={item.id} scope={item.scope} hidden onSaved={reload} />} />)}</div></div>
      </section> : null}

      {library.inactiveOwn.some((item) => !library.assigned.some((entry) => entry.id === item.id)) ? <section style={SECTION} aria-labelledby="inactive-event-frames-heading">
        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          <h3 id="inactive-event-frames-heading" style={{ margin: 0 }}>Switched off at this event</h3>
          <p style={{ color: 'var(--mantine-color-dimmed)', margin: '0.35rem 0 0' }}>These event uploads are not assigned. Switch one on to make it available again.</p>
        </div>
        <div style={{ padding: '1rem' }}>
          <div style={GRID}>
            {library.inactiveOwn.filter((item) => !library.assigned.some((entry) => entry.id === item.id)).map((item) => (
              <LibraryItemCard
                key={item.id}
                name={item.name}
                imageUrl={item.imageUrl}
                thumbnailUrl={item.thumbnailUrl}
                noun="frame"
                scope="event"
                wide={editingFrame === item.id}
                badges={<VisibilityStatusIcon isVisible={false} />}
                actions={
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <LibraryUploadActiveToggle level="event" ownerId={eventId} kind="frames" id={item.id} itemActive={false} onSaved={reload} />
                    <SemanticButton action="frames:edit" variant="secondary" size="xs" disabled={busy} onClick={() => setEditingFrame(editingFrame === item.id ? null : item.id)}>
                      Edit frame name/image
                    </SemanticButton>
                  </div>
                }
              >
                {editingFrame === item.id ? (
                  <FrameAssetEditor
                    endpoint={`/api/events/${eventId}/library/items/${item.id}`}
                    scope="event"
                    name={item.name}
                    imageUrl={item.imageUrl}
                    thumbnailUrl={item.thumbnailUrl}
                    disabled={busy}
                    onSaved={async () => { setEditingFrame(null); await reload(); onDesignChanged(); }}
                    onCancel={() => setEditingFrame(null)}
                  />
                ) : null}
              </LibraryItemCard>
            ))}
          </div>
        </div>
      </section> : null}

      <section style={SECTION}>
        <div style={{ padding: '1.5rem', borderBottom: '1px solid var(--mantine-color-default-border)' }}>
          <h3 style={{ margin: 0 }}>{t('Upload a frame for this event')}</h3>
          <p style={{ color: 'var(--mantine-color-dimmed)', margin: '0.35rem 0 0' }}>{t('Enter the chooser name, then optionally select an existing event message or add one here. You can adjust the message placement after upload.')}</p>
        </div>
        <div style={{ padding: '1rem' }}>
          <LibraryUploadForm endpoint={`/api/events/${eventId}/library/upload`} kind="frames" noun="frame" accept="image/png,image/svg+xml" acceptWords="PNG or SVG" onUploaded={reload}>
            {(setUploadField, resetVersion) => <EventFrameMessageUploadFields key={resetVersion} eventId={eventId} setUploadField={setUploadField} />}
          </LibraryUploadForm>
        </div>
      </section>

      <Link href={`/admin/events/${eventId}`}>← Back to Event</Link>
    </div>
  );
}
