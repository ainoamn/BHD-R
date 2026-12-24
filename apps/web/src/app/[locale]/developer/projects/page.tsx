import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceProjectsPage } from '@/lib/marketplace-workspace-page';

async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  return renderWorkspaceProjectsPage({
    locale,
    portal: 'developer',
    view: query.view === 'mine' ? 'mine' : 'all',
    path: '/projects',
  });
}

export default persistentPortalPage('/developer/projects', Page);
