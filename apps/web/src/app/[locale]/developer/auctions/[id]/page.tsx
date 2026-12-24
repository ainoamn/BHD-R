import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceAuctionDetailPage } from '@/lib/marketplace-workspace-page';

async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  return renderWorkspaceAuctionDetailPage({ locale, portal: 'developer', id });
}

export default persistentPortalPage('/developer/auctions/[id]', Page);
