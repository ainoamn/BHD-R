import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceServicesPage } from '@/lib/marketplace-workspace-page';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return renderWorkspaceServicesPage({
    locale,
    portal: 'developer',
    view: 'inbox',
    path: '/services/inbox',
  });
}

export default persistentPortalPage('/developer/services/inbox', Page);
