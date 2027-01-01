import { initialUiLanguages } from '@/lib/i18n/server-language';
import { uiLanguageDirection } from '@/lib/i18n/locale-negotiation';
import { translate, type MessageKey } from '@/lib/i18n';
import { Button, Center, Stack, Text, Title } from '@/components/gds/PublicPrimitives';

/** The one "not found" page: what is missing in the visitor's device language, and a way on. */
export default async function NotFoundNotice({ title = 'errorPage.notFound.title' }: { title?: MessageKey }) {
  const { interfaceLanguage: language } = await initialUiLanguages();
  return (
    <Center component="main" lang={language} dir={uiLanguageDirection(language)} mih="100dvh" p="md">
      <Stack align="center" ta="center" gap="md" maw={480}>
        <Title order={1} size="1.5rem">{translate(language, title)}</Title>
        <Text c="dimmed">{translate(language, 'errorPage.notFound.text')}</Text>
        <Button component="a" href="/" mih={44}>{translate(language, 'errorPage.goHome')}</Button>
      </Stack>
    </Center>
  );
}
