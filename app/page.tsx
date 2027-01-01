/**
 * Camera Webapp - Homepage
 *
 * Plain public landing page -- never gated, never redirects based on
 * session state. All sign-in decisions live at /admin/login, mirroring
 * messmass's landing-page + dedicated-admin-login split. This is
 * deliberate: coupling this page to auth state (as it used to be) meant
 * any client- or session-state edge case here could bounce a visitor
 * straight back into SSO, which is exactly how the login/logout loop this
 * page used to have came about. A signed-in user only gets one more link,
 * to My Gallery; a session that cannot be read shows the page as signed out.
 */

import { AuthShell } from '@/components/gds/ClientWrappers';
import { Button, Stack, Text, Title } from '@/components/gds/PublicPrimitives';
import PublicPageShell from '@/components/public/PublicPageShell';
import { getSession } from '@/lib/auth/session';
import { translate } from '@/lib/i18n';
import { uiLanguageDirection } from '@/lib/i18n/locale-negotiation';
import { initialUiLanguages } from '@/lib/i18n/server-language';

export default async function Home() {
  const { interfaceLanguage: language } = await initialUiLanguages();
  const session = await getSession().catch(() => null);
  const title = translate(language, 'common.brand');
  const description = translate(language, 'meta.app.description');
  const adminLogin = (
    <Button component="a" href="/admin/login" size="lg" fullWidth variant={session ? 'default' : 'filled'}>
      {translate(language, 'common.adminLogin')}
    </Button>
  );
  return (
    <div lang={language} dir={uiLanguageDirection(language)}>
      {session ? (
        // Not the sign-in card: its "sign in" badge cannot be hidden.
        <PublicPageShell size="sm">
          <Stack align="center" ta="center" gap="md">
            <Title order={1}>{title}</Title>
            <Text c="dimmed">{description}</Text>
            <Button component="a" href="/profile" size="lg" fullWidth>
              {translate(language, 'common.gallery.title')}
            </Button>
            {adminLogin}
          </Stack>
        </PublicPageShell>
      ) : (
        <AuthShell title={title} description={description} intent="sign-in">
          {adminLogin}
        </AuthShell>
      )}
    </div>
  );
}
