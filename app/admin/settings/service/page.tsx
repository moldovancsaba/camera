import { redirect } from 'next/navigation';
import AdminListPageShell from '@/components/admin/AdminListPageShell';
import ServiceTools from '@/components/admin/ServiceTools';
import { getSession } from '@/lib/auth/session';
import { isGlobalAdminSession } from '@/lib/partners/authorization';

export const dynamic = 'force-dynamic';

/** Global-only home for maintenance operations and one-time backfills. */
export default async function ServicePage() {
  const session = await getSession();
  if (!isGlobalAdminSession(session)) redirect('/admin');

  return (
    <AdminListPageShell
      eyebrow="Settings"
      title="Service"
      description="Tools that repair or update many events or pictures at once. Count first, read the result, and only then run it."
      dbError={null}
    >
      <ServiceTools />
    </AdminListPageShell>
  );
}
