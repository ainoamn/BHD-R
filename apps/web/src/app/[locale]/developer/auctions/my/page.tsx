import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceAuctionsPage } from '@/lib/marketplace-workspace-page';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return renderWorkspaceAuctionsPage({
    locale,
    portal: 'developer',
    view: 'mine',
    path: '/auctions/my',
  });
}

export default persistentPortalPage('/developer/auctions/my', Page);
