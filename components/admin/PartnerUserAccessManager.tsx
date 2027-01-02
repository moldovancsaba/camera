'use client';

import SemanticButton from '@/components/gds/CameraSemanticButton';
import { useState } from 'react';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import { formatAdminDateTime } from '@/lib/gds/serialize-admin-rows';
import { LabelTag, StateBlock, useGdsConfirm } from '@sovereignsquad/gds-core/client';
import InlineAlert from '@/components/gds/CameraInlineAlert';

type PartnerAppKey = 'events';
type PartnerAccessRole = 'viewer' | 'manager' | 'admin';

export interface PartnerAccessAssignmentView {
  accessId: string;
  partnerId: string;
  partnerName: string;
  userId?: string | null;
  userEmail: string;
  userName?: string | null;
  appKey: PartnerAppKey;
  role: PartnerAccessRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface Props {
  partnerMongoId: string;
  initialAssignments: PartnerAccessAssignmentView[];
}

const APP_LABELS: Record<PartnerAppKey, string> = {
  events: 'Events',
};

const ROLE_LABELS: Record<PartnerAccessRole, string> = {
  viewer: 'Viewer',
  manager: 'Manager',
  admin: 'Admin',
};

/** The saved row: `apiSuccess` puts it in `data`. */
function assignmentOf(payload: { data?: { assignment?: PartnerAccessAssignmentView } }): PartnerAccessAssignmentView {
  const assignment = payload?.data?.assignment;
  if (!assignment?.accessId) throw new Error('The access was saved, but the answer was not complete. Load the page again to see it.');
  return assignment;
}

export default function PartnerUserAccessManager({
  partnerMongoId,
  initialAssignments,
}: Props) {
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  const { confirm } = useGdsConfirm();
  const [assignments, setAssignments] = useState(initialAssignments);
  const [userEmail, setUserEmail] = useState('');
  const [userName, setUserName] = useState('');
  const [appKey, setAppKey] = useState<PartnerAppKey>('events');
  const [role, setRole] = useState<PartnerAccessRole>('manager');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/partners/${partnerMongoId}/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userEmail,
          userName,
          appKey,
          role,
          isActive: true,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Failed to create partner access assignment.');
      }
      const assignment = assignmentOf(payload);
      setAssignments((current) => {
        const deduped = current.filter((item) => item.accessId !== assignment.accessId);
        return [assignment, ...deduped].sort(
          (a, b) => Number(b.isActive) - Number(a.isActive) || a.userEmail.localeCompare(b.userEmail)
        );
      });
      setUserEmail('');
      setUserName('');
      setAppKey('events');
      setRole('manager');
      setMessage('Partner access saved.');
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Failed to save partner access.');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function patchAssignment(
    accessId: string,
    patch: Partial<Pick<PartnerAccessAssignmentView, 'appKey' | 'role' | 'isActive' | 'userName'>>
  ) {
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/partners/${partnerMongoId}/users/${accessId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || 'Failed to update partner access.');
      }
      const assignment = assignmentOf(payload);
      setAssignments((current) => current.map((item) => (item.accessId === accessId ? assignment : item)));
      setMessage('Partner access updated.');
    } catch (patchError) {
      setError(patchError instanceof Error ? patchError.message : 'Failed to update partner access.');
    }
  }

  async function toggleActive(assignment: PartnerAccessAssignmentView) {
    if (assignment.isActive) {
      const confirmed = await confirm({
        title: t('Deactivate access'),
        targetName: assignment.userEmail,
        message: t('This person can no longer open this partner until you activate the access again.'),
        danger: true,
        confirmAction: 'confirm',
      });
      if (!confirmed) return;
    }
    await patchAssignment(assignment.accessId, { isActive: !assignment.isActive });
  }

  async function removeAssignment(accessId: string, email: string) {
    const confirmed = await confirm({
      title: t('Remove access'),
      targetName: email,
      message: t('This person loses access to this partner.'),
      danger: true,
      confirmAction: 'confirm',
    });
    if (!confirmed) return;
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/partners/${partnerMongoId}/users/${accessId}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || 'Failed to remove partner access.');
      }
      setAssignments((current) => current.filter((item) => item.accessId !== accessId));
      setMessage('Partner access removed.');
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Failed to remove partner access.');
    }
  }

  return (
    <section style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '1rem', overflow: 'hidden' }}>
      <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--mantine-color-default-border)' }}>
        <h3 style={{ margin: 0 }}>{t('People with access')}</h3>
        <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem', margin: '0.5rem 0 0' }}>
          {t('The people who may work on this partner and its events.')}
        </p>
      </div>

      <div style={{ display: 'grid', gap: '1.5rem', gridTemplateColumns: 'minmax(0, 1fr)', padding: '1.25rem' }}>
        <form onSubmit={(event) => void handleCreate(event)} style={{ display: 'grid', gap: '1rem' }}>
        <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))' }}>
            <label style={{ display: 'grid', gap: '0.35rem', fontWeight: 700 }}>
              {t('User email')}
              <input
              type="email"
              required
              autoComplete="off"
              placeholder="user@example.com"
              value={userEmail}
              onChange={(event) => setUserEmail(event.currentTarget.value)}
              style={{ minHeight: 44, padding: '0 0.75rem', width: '100%' }}
            />
            </label>
            <label style={{ display: 'grid', gap: '0.35rem', fontWeight: 700 }}>
              {t('Display name')}
              <input
              placeholder={t('Optional')}
              value={userName}
              onChange={(event) => setUserName(event.currentTarget.value)}
              style={{ minHeight: 44, padding: '0 0.75rem', width: '100%' }}
            />
            </label>
            <label style={{ display: 'grid', gap: '0.35rem', fontWeight: 700 }}>
              {t('App')}
              <select value={appKey} disabled style={{ minHeight: 44, padding: '0 0.75rem', width: '100%' }}>
                <option value="events">{t('Events')}</option>
              </select>
            </label>
            <label style={{ display: 'grid', gap: '0.35rem', fontWeight: 700 }}>
              {t('Role')}
              <select
              value={role}
              onChange={(event) => setRole((event.currentTarget.value as PartnerAccessRole) || 'manager')}
              style={{ minHeight: 44, padding: '0 0.75rem', width: '100%' }}
            >
                <option value="viewer">{t('Viewer')}</option>
                <option value="manager">{t('Manager')}</option>
                <option value="admin">{t('Admin')}</option>
              </select>
            </label>
        </div>

        <div style={{ alignItems: 'flex-start', display: 'flex', flexWrap: 'wrap', gap: '1rem', justifyContent: 'space-between' }}>
          <p style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.75rem', margin: 0, maxWidth: 760 }}>
            {t('You can add somebody who has never signed in: the access waits for the e-mail address.')}
          </p>
          <SemanticButton
            action="partner-users:add-access"
            type="submit"
            loading={isSubmitting}
            disabled={!userEmail.trim()}
          >
            Add Access
          </SemanticButton>
        </div>
        </form>

        {message ? (
          <InlineAlert title={t('Partner access updated')} message={t(message)} severity="success" />
        ) : null}
        {error ? (
          <InlineAlert title={t('Partner access failed')} message={t(error)} severity="error" />
        ) : null}

        {assignments.length === 0 ? (
          <StateBlock variant="empty" title={t('Nobody has access yet')} />
        ) : (
          <div style={{ display: 'grid', gap: '1rem' }}>
            {assignments.map((assignment) => (
              <article key={assignment.accessId} style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: '0.875rem', padding: '1rem' }}>
                <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))' }}>
                  <div style={{ display: 'grid', gap: '0.25rem' }}>
                    <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <strong>{assignment.userName?.trim() || assignment.userEmail}</strong>
                      <LabelTag tone={assignment.isActive ? 'success' : 'neutral'} label={t(assignment.isActive ? 'Active' : 'Inactive')} />
                    </div>
                    <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.875rem' }}>
                      {assignment.userEmail}
                    </span>
                    <span style={{ color: 'var(--mantine-color-dimmed)', fontSize: '0.75rem' }}>
                      {t('Updated')} {formatAdminDateTime(assignment.updatedAt, language)}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gap: '0.75rem' }}>
                    <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))' }}>
                      <select
                        aria-label={t('App')}
                        value={assignment.appKey}
                        onChange={(event) =>
                          void patchAssignment(assignment.accessId, { appKey: event.currentTarget.value as PartnerAppKey })
                        }
                        style={{ minHeight: 44, padding: '0 0.75rem', width: '100%' }}
                      >
                        {Object.entries(APP_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>{t(label)}</option>
                        ))}
                      </select>
                      <select
                        aria-label={t('Role')}
                        value={assignment.role}
                        onChange={(event) =>
                          void patchAssignment(assignment.accessId, { role: event.currentTarget.value as PartnerAccessRole })
                        }
                        style={{ minHeight: 44, padding: '0 0.75rem', width: '100%' }}
                      >
                        {Object.entries(ROLE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>{t(label)}</option>
                        ))}
                      </select>
                      <div style={{ display: 'grid', gap: '0.5rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))' }}>
                        <SemanticButton
                          action={assignment.isActive ? 'partner-users:deactivate' : 'partner-users:activate'}
                          variant="secondary"
                          onClick={() => void toggleActive(assignment)}
                        >
                          {assignment.isActive ? 'Deactivate' : 'Activate'}
                        </SemanticButton>
                        <SemanticButton action="partner-users:remove" variant="danger" onClick={() => void removeAssignment(assignment.accessId, assignment.userEmail)}>
                          Remove
                        </SemanticButton>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
