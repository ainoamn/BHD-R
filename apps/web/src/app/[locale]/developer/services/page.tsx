import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceServicesPage } from '@/lib/marketplace-workspace-page';
import type { MarketplaceKind } from '@/lib/marketplace-directory';

const KINDS = new Set<MarketplaceKind>(['office', 'appraiser', 'insurer']);

async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const kindRaw = typeof query.kind === 'string' ? query.kind : '';
  const kind = KINDS.has(kindRaw as MarketplaceKind) ? (kindRaw as MarketplaceKind) : 'all';
  return renderWorkspaceServicesPage({
    locale,
    portal: 'developer',
    view: 'browse',
    path: '/services',
    kind,
  });
}

export default persistentPortalPage('/developer/services', Page);
