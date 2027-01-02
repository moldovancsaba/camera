/**
 * Edit Logo Page
 *
 * Full CRUD — update logo details and toggle active status.
 * Uses the official GDS admin form primitives (AdminCrudForm / AdminFormSection /
 * AdminTextInput / AdminTextarea / AdminCheckbox) at parity with the frames editor.
 */

'use client';

import SemanticButton from '@/components/gds/CameraSemanticButton';
import { useState, useEffect, use } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { formatAdminDateTime } from '@/lib/gds/serialize-admin-rows';
import { PictureScope, SafePicture, WithPicture } from '@/components/public/SafePicture';
import EditorScaffold from '@/components/admin/AdminEditorScaffold';
import {
  AdminCheckbox,
  AdminCrudForm,
  AdminFormSection,
  AdminTextInput,
  AdminTextarea,
  FormSection,
} from '@sovereignsquad/gds-admin/client';
import { StateBlock, useGdsConfirm } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';
import { notifyAdminError } from '@/components/admin/notify';
import AssetUsageResolution from '@/components/admin/library/AssetUsageResolution';

interface LogoRecord {
  _id: string;
  logoId?: string;
  name: string;
  description?: string;
  isActive?: boolean;
  imageUrl: string;
  thumbnailUrl?: string;
  width?: number;
  height?: number;
  fileSize?: number;
  mimeType?: string;
  usageCount?: number;
  createdAt?: string;
  updatedAt?: string;
  createdBy?: string;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Logo request failed';
}

function isLogoRecord(value: unknown): value is LogoRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<LogoRecord>;
  return typeof candidate._id === 'string'
    && typeof candidate.name === 'string'
    && typeof candidate.imageUrl === 'string';
}

export default function EditLogoPage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const { id } = use(params);
  const [logo, setLogo] = useState<LogoRecord | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [usageConflict, setUsageConflict] = useState(false);
  const { confirmDestructive } = useGdsConfirm();
  const language = useUiLanguage();

  useEffect(() => {
    async function fetchLogo() {
      setLogo(null);
      setIsLoading(true);
      setNotFound(false);
      setError(null);
      try {
        const response = await fetch(`/api/logos/${id}`);
        const payload = await response.json().catch(() => null) as {
          data?: { logo?: unknown };
          error?: string;
        } | null;
        if (!response.ok) {
          setNotFound(response.status === 404);
          throw new Error(payload?.error || (response.status === 404 ? 'Logo not found' : 'Could not load logo'));
        }

        const logoData = payload?.data?.logo;
        if (!isLogoRecord(logoData)) {
          throw new Error('The logo response was incomplete. Refresh the page and try again.');
        }
        setLogo(logoData);
        setName(logoData.name);
        setDescription(logoData.description ?? '');
        setIsActive(Boolean(logoData.isActive));
      } catch (err: unknown) {
        setError(getErrorMessage(err));
      } finally {
        setIsLoading(false);
      }
    }

    void fetchLogo();
  }, [id, loadAttempt]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setError(null);

    try {
      const response = await fetch(`/api/logos/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description,
          isActive,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to update logo');
      }

      router.push('/admin/logos');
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
      const response = await fetch(`/api/logos/${id}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        const data = await response.json();
        if (response.status === 409) {
          setUsageConflict(true);
          setIsDeleting(false);
          return;
        }
        throw new Error(data.error || 'Failed to delete logo');
      }

      router.push('/admin/logos');
      router.refresh();
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      setError(message);
      notifyAdminError({ title: 'Delete failed', message });
      setIsDeleting(false);
    }
  };

  const confirmDelete = async () => {
    if (!logo) return;
    const confirmed = await confirmDestructive({
      title: 'Delete logo',
      message: 'Are you sure you want to delete this logo? This cannot be undone.',
      targetName: logo.name,
    });
    if (confirmed) {
      await handleDelete();
    }
  };

  if (isLoading) {
    return <StateBlock variant="loading" title="Loading logo…" />;
  }

  if (!logo) {
    return (
      <StateBlock
        variant="error"
        title={notFound ? 'Logo not found' : 'Could not load logo'}
        description={error || undefined}
        action={
          notFound ? (
            <Link href="/admin/logos" style={{ textDecoration: 'none' }}>
              <SemanticButton action="logos:back-to-list" variant="secondary">
                Back to logos
              </SemanticButton>
            </Link>
          ) : (
            <SemanticButton
              action="logos:retry-load"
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
      title="Edit Logo"
      description="Update logo details and settings."
      breadcrumbs={
        <nav aria-label="Breadcrumb">
          <Link href="/admin/logos">Logos</Link>
          <span aria-hidden> / </span>
          <span>Edit</span>
        </nav>
      }
      maxWidth={960}
    >
      {error ? <InlineAlert title="Error" message={error} severity="error" /> : null}
      {usageConflict && logo.logoId ? <AssetUsageResolution kind="logos" assetId={logo.logoId} /> : null}

      <form onSubmit={handleSubmit}>
        <AdminCrudForm title="Logo settings" description="Change the name and settings of this logo.">
          <FormSection title="Logo preview" description="To change the image, delete this logo and upload a new one.">
            <PictureScope key={logo.thumbnailUrl || logo.imageUrl}>
              <WithPicture fallback={<p style={{ color: 'var(--mantine-color-dimmed)', margin: 0 }}>The picture of this logo cannot be shown.</p>}>
                <div style={{ aspectRatio: '1 / 1', borderRadius: 12, maxWidth: 320, overflow: 'hidden', position: 'relative' }}>
                  <SafePicture src={logo.thumbnailUrl || logo.imageUrl} alt={logo.name} fill style={{ objectFit: 'contain', padding: 24 }} />
                </div>
              </WithPicture>
            </PictureScope>
          </FormSection>

          <AdminFormSection title="Logo details">
            <AdminTextInput name="name" label="Logo name" value={name} onChange={setName} required />
            <AdminTextarea name="description" label="Description" value={description} onChange={setDescription} />
            <AdminCheckbox
              name="isActive"
              label="Make logo active (available for assignment to events)"
              checked={isActive}
              onChange={setIsActive}
            />
          </AdminFormSection>

          <AdminFormSection title="About the file">
            <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' }}>
              <div>Size in pixels: {logo.width || 'unknown'} × {logo.height || 'unknown'} px</div>
              <div>File size: {logo.fileSize ? `${(logo.fileSize / 1024).toFixed(2)} KB` : 'unknown'}</div>
              <div>Used: {logo.usageCount || 0}</div>
              <div>Created: {logo.createdAt ? formatAdminDateTime(logo.createdAt, language) : 'unknown'}</div>
              <div>Updated: {logo.updatedAt ? formatAdminDateTime(logo.updatedAt, language) : 'unknown'}</div>
            </div>
            <a href={logo.imageUrl} target="_blank" rel="noopener noreferrer">
              Open the picture
            </a>
            {logo.thumbnailUrl ? (
              <a href={logo.thumbnailUrl} target="_blank" rel="noopener noreferrer">
                Open the small picture
              </a>
            ) : null}
          </AdminFormSection>

          <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
              <SemanticButton action="logos:save" type="submit" loading={isSaving}>
                {isSaving ? 'Saving…' : 'Save changes'}
              </SemanticButton>
              <Link href="/admin/logos" style={{ textDecoration: 'none' }}>
                <SemanticButton action="logos:cancel-edit" variant="secondary">
                  Cancel
                </SemanticButton>
              </Link>
            </div>
            <SemanticButton
              action="logos:delete"
              type="button"
              variant="danger"
              loading={isDeleting}
              disabled={isDeleting}
              onClick={() => void confirmDelete()}
            >
              Delete logo
            </SemanticButton>
          </div>
        </AdminCrudForm>
      </form>
    </EditorScaffold>
  );
}
