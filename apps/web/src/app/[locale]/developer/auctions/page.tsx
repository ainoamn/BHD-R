import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceAuctionsPage } from '@/lib/marketplace-workspace-page';

async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const status = typeof query.status === 'string' ? query.status : '';
  const view = status === 'upcoming' ? 'upcoming' : 'active';
  return renderWorkspaceAuctionsPage({
    locale,
    portal: 'developer',
    view,
    path: '/auctions',
  });
}

export default persistentPortalPage('/developer/auctions', Page);
