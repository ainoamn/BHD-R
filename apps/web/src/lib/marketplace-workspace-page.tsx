import { notFound } from 'next/navigation';
import { WorkspaceAuctionDetailDesk, WorkspaceAuctionsDesk } from '@/components/marketplace/workspace-auctions-desk';
import { WorkspaceProjectDetailDesk, WorkspaceProjectsDesk } from '@/components/marketplace/workspace-projects-desk';
import { WorkspaceServicesDesk } from '@/components/marketplace/workspace-services-desk';
import {
  loadLiveAuction,
  loadLiveAuctions,
  loadLiveMarketplace,
  loadLiveProject,
  loadLiveProjects,
} from '@/lib/marketplace-live';
import {
  loadIncomingServiceRequests,
  loadWorkspaceServiceListings,
  loadWorkspaceServiceRequests,
} from '@/lib/marketplace-store-neon';
import type { MarketplaceKind } from '@/lib/marketplace-directory';
import { getViewer, requirePortalPath } from '@/lib/viewer';
import { assertPublicSitePage } from '@/lib/site-page-gate';

type Portal = 'owner' | 'developer';

function localeOf(raw: string): 'ar' | 'en' {
  return raw === 'en' ? 'en' : 'ar';
}

export async function renderWorkspaceAuctionsPage(input: {
  locale: string;
  portal: Portal;
  view: 'all' | 'active' | 'upcoming' | 'mine' | 'new';
  path: string;
}) {
  await requirePortalPath(input.portal, input.path);
  await assertPublicSitePage('auctions');
  const viewer = await getViewer();
  const auctions = await loadLiveAuctions();
  return (
    <WorkspaceAuctionsDesk
      locale={localeOf(input.locale)}
      portal={input.portal}
      auctions={auctions}
      view={input.view}
      organizationId={viewer?.organizationId ?? null}
    />
  );
}

export async function renderWorkspaceAuctionDetailPage(input: {
  locale: string;
  portal: Portal;
  id: string;
}) {
  await requirePortalPath(input.portal, '/auctions');
  await assertPublicSitePage('auctions');
  const viewer = await getViewer();
  const auction = await loadLiveAuction(input.id);
  if (!auction) notFound();
  return (
    <WorkspaceAuctionDetailDesk
      locale={localeOf(input.locale)}
      portal={input.portal}
      auction={auction}
      canManage={Boolean(
        auction.organizationId && viewer?.organizationId && auction.organizationId === viewer.organizationId,
      )}
    />
  );
}

export async function renderWorkspaceProjectsPage(input: {
  locale: string;
  portal: Portal;
  view: 'all' | 'mine' | 'new';
  path: string;
}) {
  await requirePortalPath(input.portal, input.path);
  await assertPublicSitePage('projects');
  const viewer = await getViewer();
  const projects = await loadLiveProjects();
  return (
    <WorkspaceProjectsDesk
      locale={localeOf(input.locale)}
      portal={input.portal}
      projects={projects}
      view={input.view}
      organizationId={viewer?.organizationId ?? null}
    />
  );
}

export async function renderWorkspaceProjectDetailPage(input: {
  locale: string;
  portal: Portal;
  id: string;
}) {
  await requirePortalPath(input.portal, '/projects');
  await assertPublicSitePage('projects');
  const viewer = await getViewer();
  const project = await loadLiveProject(input.id);
  if (!project) notFound();
  return (
    <WorkspaceProjectDetailDesk
      locale={localeOf(input.locale)}
      portal={input.portal}
      project={project}
      canManage={Boolean(
        project.organizationId && viewer?.organizationId && project.organizationId === viewer.organizationId,
      )}
    />
  );
}

export async function renderWorkspaceServicesPage(input: {
  locale: string;
  portal: Portal;
  view: 'browse' | 'requests' | 'mine' | 'new' | 'inbox';
  path: string;
  kind?: 'all' | MarketplaceKind;
  requestKind?: 'valuation' | MarketplaceKind;
  entryId?: string;
}) {
  await requirePortalPath(input.portal, input.path);
  await assertPublicSitePage('services');
  const viewer = await getViewer();
  const organizationId = viewer?.organizationId ?? null;
  const [requests, listings, catalogue, inbox] = await Promise.all([
    organizationId ? loadWorkspaceServiceRequests(organizationId) : Promise.resolve([]),
    loadWorkspaceServiceListings(),
    loadLiveMarketplace(),
    organizationId ? loadIncomingServiceRequests(organizationId) : Promise.resolve([]),
  ]);
  return (
    <WorkspaceServicesDesk
      locale={localeOf(input.locale)}
      portal={input.portal}
      view={input.view}
      requests={requests}
      listings={listings}
      inbox={inbox}
      catalogue={catalogue}
      organizationId={organizationId}
      kind={input.kind ?? 'all'}
      {...(input.requestKind ? { requestKind: input.requestKind } : {})}
      {...(input.entryId ? { entryId: input.entryId } : {})}
    />
  );
}
