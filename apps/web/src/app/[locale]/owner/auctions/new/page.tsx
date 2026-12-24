import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceAuctionsPage } from '@/lib/marketplace-workspace-page';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return renderWorkspaceAuctionsPage({
    locale,
    portal: 'owner',
    view: 'new',
    path: '/auctions/new',
  });
}

export default persistentPortalPage('/owner/auctions/new', Page);
