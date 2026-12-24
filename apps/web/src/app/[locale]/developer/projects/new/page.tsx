import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceProjectsPage } from '@/lib/marketplace-workspace-page';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return renderWorkspaceProjectsPage({
    locale,
    portal: 'developer',
    view: 'new',
    path: '/projects/new',
  });
}

export default persistentPortalPage('/developer/projects/new', Page);
