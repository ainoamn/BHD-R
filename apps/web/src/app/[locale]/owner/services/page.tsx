import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceServicesPage } from '@/lib/marketplace-workspace-page';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return renderWorkspaceServicesPage({
    locale,
    portal: 'owner',
    view: 'browse',
    path: '/services',
  });
}

export default persistentPortalPage('/owner/services', Page);
