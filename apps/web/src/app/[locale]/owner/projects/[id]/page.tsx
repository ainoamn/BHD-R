import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceProjectDetailPage } from '@/lib/marketplace-workspace-page';

async function Page({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  return renderWorkspaceProjectDetailPage({ locale, portal: 'owner', id });
}

export default persistentPortalPage('/owner/projects/[id]', Page);
