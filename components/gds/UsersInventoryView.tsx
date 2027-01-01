'use client';

import Link from 'next/link';
import { useUiLanguage } from '@/components/i18n/UiLanguageProvider';
import { adminPageText } from '@/lib/i18n/admin-pages';
import type { MongoConnectionDiagnosis } from '@/lib/db/mongo-errors';
import AuthorizationMatrix from '@/components/admin/AuthorizationMatrix';
import UserManagementActions from '@/components/admin/UserManagementActions';
import AdminListPageShell from '@/components/admin/AdminListPageShell';
import { AdminDataTable } from '@sovereignsquad/gds-admin/client';
import { StateBlock, StatusBadge } from '@sovereignsquad/gds-core/client';
import { getStatusBadgeProps } from '@/lib/gds/presentation';

export interface SerializedAdminUserRow {
  email: string;
  name: string;
  type: 'administrator' | 'real' | 'pseudo' | 'anonymous';
  role?: string;
  isActive?: boolean;
  isAnonymous?: boolean;
  mergedWith?: string;
  collectedAtLabel: string;
  eventName?: string | null;
  photosCount: number;
  profileHref: string;
  emailDisplay: string;
  accessLabel: string;
  partnerAccess: Array<{
    accessId: string;
    partnerId: string;
    partnerName: string;
    appKey: 'events';
    role: 'viewer' | 'manager' | 'admin';
    isActive: boolean;
  }>;
}

/** The names the page gives to people who gave none. */
const NAMELESS = new Set(['', 'Anonymous User', 'Unknown']);

type UserTableRow = SerializedAdminUserRow & Record<string, unknown>;

export default function UsersInventoryView({
  users,
  search,
  currentUserEmail,
  stats,
  dbError,
}: {
  users: SerializedAdminUserRow[];
  search: string;
  currentUserEmail: string;
  stats: {
    accessManaged: number;
    guests: number;
    anonymous: number;
    representedSubmissions: number;
  };
  dbError?: MongoConnectionDiagnosis | null;
}) {
  const language = useUiLanguage();
  const t = (source: string) => adminPageText(source, language);
  const rows: UserTableRow[] = users.map((user, index) => ({
    ...user,
    id: `${user.email}-${index}`,
  }));

  return (
    <AdminListPageShell
      eyebrow="Camera Core"
      title="Users"
      description="Who may work in Camera, and everybody who has sent a photo. Access to one partner is given on the page of that partner."
      status="Global Admin"
      stats={[
        { label: 'People who can sign in', value: stats.accessManaged, iconKey: 'userShield' },
        { label: 'Known only from photos', value: stats.guests, iconKey: 'users' },
        { label: 'Without a name', value: stats.anonymous, iconKey: 'user' },
        { label: 'Photos', value: stats.representedSubmissions, iconKey: 'photoScan' },
      ]}
      search={{
        defaultValue: search,
        label: 'Search',
        placeholder: 'Search by name, email, partner, or event',
        clearHref: '/admin/users',
      }}
      dbError={dbError}
    >
      {users.length === 0 ? (
        <section style={{ padding: 'var(--mantine-spacing-xl)' }}>
          <StateBlock variant="empty" title={t('No users yet')} description={t('People appear here after their first photo or sign-in.')} />
        </section>
      ) : (
        <div style={{ display: 'grid', gap: 'var(--mantine-spacing-lg)' }}>
          <details>
            <summary>{t('Who may do what')}</summary>
            <div style={{ marginTop: '1rem' }}>
              <AuthorizationMatrix />
            </div>
          </details>

          <AdminDataTable<UserTableRow>
            rows={rows}
            state="ready"
            getRowKey={(row) => String(row.id)}
            columns={[
              {
                key: 'identity',
                header: t('Identity'),
                rowHeader: true,
                accessor: (row) => (
                  <div>
                    <div style={{ alignItems: 'center', display: 'flex', flexWrap: 'wrap', gap: 'var(--mantine-spacing-xs)' }}>
                      <Link href={row.profileHref} style={{ fontWeight: 600, textDecoration: 'none' }}>
                        {NAMELESS.has(row.name) ? t(row.name || 'Anonymous') : row.name}
                      </Link>
                      {row.isAnonymous ? <StatusBadge {...getStatusBadgeProps('info', t('Anonymous'))} /> : null}
                      {row.type === 'administrator' ? <StatusBadge {...getStatusBadgeProps('info', t('Admin'))} /> : null}
                      {row.type === 'pseudo' && !row.mergedWith ? <StatusBadge {...getStatusBadgeProps('info', t('From photos'))} /> : null}
                      {!row.isActive ? <StatusBadge {...getStatusBadgeProps('inactive', t('Inactive'))} /> : null}
                      {row.mergedWith ? <StatusBadge {...getStatusBadgeProps('active', t('Merged'))} /> : null}
                    </div>
                    <p style={{ color: 'var(--mantine-color-dimmed)', margin: '4px 0 0' }}>{t(row.accessLabel)}</p>
                    <p style={{ color: 'var(--mantine-color-dimmed)', margin: 0 }}>{row.emailDisplay}</p>
                  </div>
                ),
              },
              {
                key: 'participation',
                header: t('Participation'),
                accessor: (row) => (
                  <div style={{ display: 'grid', gap: 2 }}>
                    <span>{adminPageText(row.photosCount === 1 ? '{n} photo' : '{n} photos', language, { n: row.photosCount })}</span>
                    <span style={{ color: 'var(--mantine-color-dimmed)' }}>
                      {t('Last event')}: {row.eventName && row.eventName !== 'Unknown Event' ? row.eventName : t('Unknown Event')}
                    </span>
                    <span style={{ color: 'var(--mantine-color-dimmed)' }}>{t('Registered')}: {row.collectedAtLabel}</span>
                  </div>
                ),
              },
              {
                key: 'actions',
                header: t('Actions'),
                accessor: (row) => (
                  <UserManagementActions
                    user={{
                      email: row.email,
                      name: row.name,
                      type: row.type,
                      role: row.role,
                      isActive: row.isActive,
                      mergedWith: row.mergedWith,
                    }}
                    currentUserEmail={currentUserEmail}
                  />
                ),
              },
            ]}
            renderMobileCard={(row) => (
              <div style={{ display: 'grid', gap: 'var(--mantine-spacing-sm)' }}>
                <Link href={row.profileHref} style={{ fontWeight: 700, textDecoration: 'none' }}>
                  {NAMELESS.has(row.name) ? t(row.name || 'Anonymous') : row.name}
                </Link>
                <p style={{ color: 'var(--mantine-color-dimmed)', margin: 0 }}>{row.emailDisplay}</p>
                <UserManagementActions
                  user={{
                    email: row.email,
                    name: row.name,
                    type: row.type,
                    role: row.role,
                    isActive: row.isActive,
                    mergedWith: row.mergedWith,
                  }}
                  currentUserEmail={currentUserEmail}
                />
              </div>
            )}
          />
        </div>
      )}
    </AdminListPageShell>
  );
}
