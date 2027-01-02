/**
 * Edit Frame Page
 */

'use client';

import SemanticButton from '@/components/gds/CameraSemanticButton';
import { useEffect, useState, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { PictureScope, SafePicture, WithPicture } from '@/components/public/SafePicture';
import EditorScaffold from '@/components/admin/AdminEditorScaffold';
import {
  AdminCheckbox,
  AdminCrudForm,
  AdminFormSection,
  AdminSelect,
  AdminTextInput,
  AdminTextarea,
  FormSection,
} from '@sovereignsquad/gds-admin/client';
import { StateBlock, useGdsConfirm } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import { notifyAdminError } from '@/components/admin/notify';
import MessageAreaEditor from '@/components/admin/library/MessageAreaEditor';
import AssetUsageResolution from '@/components/admin/library/AssetUsageResolution';
import FrameAssetEditor from '@/components/admin/library/FrameAssetEditor';
import { parseMessageArea, type MessageArea } from '@/lib/frame/message-area';

interface FrameRecord {
  _id: string;
  frameId?: string;
  name: string;
  description?: string;
  category?: string;
  isActive?: boolean;
  thumbnailUrl?: string;
  imageUrl: string;
  width?: number;
  height?: number;
  fileSize?: number;
  mimeType?: string;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
  /** Where a message is written on this frame (camera#366); the frame then carries the messages of an event. */
  messageArea?: unknown;
}

const CATEGORY_OPTIONS = [
  { value: 'general', label: 'General' },
  { value: 'holiday', label: 'Holiday' },
  { value: 'birthday', label: 'Birthday' },
  { value: 'wedding', label: 'Wedding' },
  { value: 'corporate', label: 'Corporate' },
];

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Frame request failed';
}

function isFrameRecord(value: unknown): value is FrameRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<FrameRecord>;
  return typeof candidate._id === 'string'
    && typeof candidate.name === 'string'
    && typeof candidate.imageUrl === 'string';
}

export default function EditFramePage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const { id } = use(params);
  const [frame, setFrame] = useState<FrameRecord | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('general');
  const [isActive, setIsActive] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [usageConflict, setUsageConflict] = useState(false);
  const { confirmDestructive } = useGdsConfirm();

  useEffect(() => {
    async function fetchFrame() {
      setFrame(null);
      setIsLoading(true);
      setNotFound(false);
      setError(null);
      try {
        const response = await fetch(`/api/frames/${id}`);
        const payload = await response.json().catch(() => null) as {
          data?: { frame?: unknown };
          error?: string;
        } | null;
        if (!response.ok) {
          setNotFound(response.status === 404);
          throw new Error(payload?.error || (response.status === 404 ? 'Frame not found' : 'Could not load frame'));
        }

        // apiSuccess wraps route payloads in a data object; validate it before updating editor state.
        const nextFrame = payload?.data?.frame;
        if (!isFrameRecord(nextFrame)) {
          throw new Error('The frame response was incomplete. Refresh the page and try again.');
        }
        setFrame(nextFrame);
        setName(nextFrame.name);
        setDescription(nextFrame.description ?? '');
        setCategory(nextFrame.category || 'general');
        setIsActive(Boolean(nextFrame.isActive));
      } catch (err: unknown) {
        setError(getErrorMessage(err));
      } finally {
        setIsLoading(false);
      }
    }

    void fetchFrame();
  }, [id, loadAttempt]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);

    try {
      const response = await fetch(`/api/frames/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description,
          category,
          isActive,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to update frame');
      }

      router.push('/admin/frames');
      router.refresh();
    } catch (err: unknown) {
      setError(getErrorMessage(err));
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    setError(null);

    try {
      const response = await fetch(`/api/frames/${id}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = await response.json();
        if (response.status === 409) {
          setUsageConflict(true);
          setIsDeleting(false);
          return;
        }
        throw new Error(data.error || 'Failed to delete frame');
      }

      router.push('/admin/frames');
      router.refresh();
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setError(message);
      notifyAdminError({ title: 'Delete failed', message });
      setIsDeleting(false);
    }
  };

  const confirmDelete = async () => {
    if (!frame) return;
    const confirmed = await confirmDestructive({
      title: 'Delete frame',
      message: 'Are you sure you want to delete this frame? This cannot be undone.',
      targetName: frame.name,
    });
    if (confirmed) {
      await handleDelete();
    }
  };

  if (isLoading) {
    return <StateBlock variant="loading" title="Loading frame…" />;
  }

  if (!frame) {
    return (
      <StateBlock
        variant="error"
        title={notFound ? 'Frame not found' : 'Could not load frame'}
        description={error || undefined}
        action={
          notFound ? (
            <Link href="/admin/frames" style={{ textDecoration: 'none' }}>
              <SemanticButton action="frames:back-to-list" variant="secondary">
                Back to frames
              </SemanticButton>
            </Link>
          ) : (
            <SemanticButton
              action="frames:retry-load"
              variant="secondary"
              onClick={() => {
                setError(null);
                setIsLoading(true);
                setLoadAttempt((attempt) => attempt + 1);
              }}
            >
              Try again
            </SemanticButton>
          )
        }
      />
    );
  }

  return (
    <EditorScaffold
      eyebrow="Camera Core"
      title="Edit Frame"
      description="Update frame details and settings."
      breadcrumbs={
        <nav aria-label="Breadcrumb">
          <Link href="/admin/frames">Frames</Link>
          <span aria-hidden> / </span>
          <span>Edit</span>
        </nav>
      }
      maxWidth={960}
    >
      {error ? <InlineAlert title="Error" message={error} severity="error" /> : null}
      {usageConflict && frame.frameId ? <AssetUsageResolution kind="frames" assetId={frame.frameId} /> : null}

      <form onSubmit={handleSubmit}>
        <AdminCrudForm title="Frame settings" description="Change the name and settings of this frame.">
          <FormSection title="Frame preview" description="The frame name is the label users see in the chooser; it is not printed on the photo.">
            <PictureScope key={frame.thumbnailUrl || frame.imageUrl}>
              <WithPicture fallback={<p style={{ color: 'var(--mantine-color-dimmed)', margin: 0 }}>The picture of this frame cannot be shown.</p>}>
                <div style={{ aspectRatio: '1 / 1', borderRadius: 12, maxWidth: 320, overflow: 'hidden', position: 'relative' }}>
                  <SafePicture src={frame.thumbnailUrl || frame.imageUrl} alt={frame.name} fill style={{ objectFit: 'contain', padding: 24 }} />
                </div>
              </WithPicture>
            </PictureScope>
            <FrameAssetEditor
              endpoint={`/api/frames/${id}`}
              scope="global"
              name={name}
              imageUrl={frame.imageUrl}
              thumbnailUrl={frame.thumbnailUrl}
              allowNameEdit={false}
              disabled={isSaving || isDeleting}
              onSaved={(updated) => {
                setFrame((current) => current ? {
                  ...current,
                  ...updated,
                  thumbnailUrl: updated.thumbnailUrl ?? undefined,
                } : current);
                setName(updated.name);
              }}
            />
          </FormSection>

          <AdminFormSection title="Frame details">
            <AdminTextInput name="name" label="Frame name users see in the chooser" description="This is the chooser label. It is not printed on the photo." value={name} onChange={setName} required />
            <AdminTextarea name="description" label="Description" value={description} onChange={setDescription} />
            <AdminSelect
              name="category"
              label="Category"
              value={category}
              onChange={(value) => setCategory(value ?? 'general')}
              data={CATEGORY_OPTIONS}
            />
            <AdminCheckbox
              name="isActive"
              label="Make frame active (visible to users)"
              checked={isActive}
              onChange={setIsActive}
            />
          </AdminFormSection>

          <AdminFormSection title="About the file">
            <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' }}>
              <div>Size in pixels: {frame.width || 'unknown'} × {frame.height || 'unknown'} px</div>
              <div>File size: {frame.fileSize ? `${(frame.fileSize / 1024).toFixed(2)} KB` : 'unknown'}</div>
            </div>
            <a href={frame.imageUrl} target="_blank" rel="noopener noreferrer">
              Open the picture
            </a>
          </AdminFormSection>

          <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <SemanticButton action="frames:save" type="submit" loading={isSaving}>
                {isSaving ? 'Saving…' : 'Save changes'}
              </SemanticButton>
              <Link href="/admin/frames" style={{ textDecoration: 'none' }}>
                <SemanticButton action="frames:cancel-edit" variant="secondary">
                  Cancel
                </SemanticButton>
              </Link>
            </div>
            <SemanticButton
              action="frames:delete"
              type="button"
              variant="danger"
              loading={isDeleting}
              disabled={isDeleting}
              onClick={() => void confirmDelete()}
            >
              Delete frame
            </SemanticButton>
          </div>
        </AdminCrudForm>
      </form>

      <FormSection
        title="Message area"
        description="For a text-free frame that carries the messages of an event: where the message is written on it. Leave it off for a complete frame."
      >
        <MessageAreaEditor
          pictureUrl={frame.imageUrl}
              name={name}
          value={parseMessageArea(frame.messageArea)}
          onSave={async (area: MessageArea | null) => {
            const response = await fetch(`/api/frames/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageArea: area }) });
            if (!response.ok) {
              const payload = (await response.json().catch(() => null)) as { error?: string } | null;
              throw new Error(payload?.error || 'The message area could not be saved');
            }
            setFrame((current) => (current ? { ...current, messageArea: area ?? undefined } : current));
          }}
        />
      </FormSection>
    </EditorScaffold>
  );
}
