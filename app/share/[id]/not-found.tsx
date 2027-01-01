import NotFoundNotice from '@/components/public/NotFoundNotice';

// An unknown share id has no event to supply a partner fallback, so the notice uses the visitor's device language and the English fallback.
export default function ShareNotFound() {
  return <NotFoundNotice title="sharePage.meta.notFound" />;
}
