import type { Metadata } from 'next';
import NotFoundNotice from '@/components/public/NotFoundNotice';
import { translate } from '@/lib/i18n';
import { initialUiLanguages } from '@/lib/i18n/server-language';

export async function generateMetadata(): Promise<Metadata> {
  return { title: translate((await initialUiLanguages()).interfaceLanguage, 'errorPage.notFound.title') };
}

export default function NotFound() {
  return <NotFoundNotice />;
}
