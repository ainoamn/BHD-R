import type { PortalRole } from '@/lib/types';

export type CatalogWorkspace = 'auctions' | 'projects' | 'services';

/** Marketplace desks live under the manager portal, each as its own workspace. */
export function catalogWorkspaceOf(pathname: string, portal: PortalRole): CatalogWorkspace | null {
  if (portal !== 'owner' && portal !== 'developer') return null;
  const root = `/${portal}`;
  if (pathname === `${root}/auctions` || pathname.startsWith(`${root}/auctions/`))
    return 'auctions';
  if (pathname === `${root}/projects` || pathname.startsWith(`${root}/projects/`))
    return 'projects';
  if (pathname === `${root}/services` || pathname.startsWith(`${root}/services/`))
    return 'services';
  return null;
}

export function catalogWorkspaceHome(
  portal: 'owner' | 'developer',
  workspace: CatalogWorkspace,
): string {
  if (workspace === 'auctions') return `/${portal}/auctions?status=active`;
  if (workspace === 'projects') return `/${portal}/projects`;
  return `/${portal}/services`;
}

export function catalogWorkspaceLabel(workspace: CatalogWorkspace, ar: boolean): string {
  if (workspace === 'auctions') return ar ? 'المزادات' : 'Auctions';
  if (workspace === 'projects') return ar ? 'المشاريع' : 'Projects';
  return ar ? 'الخدمات' : 'Services';
}
