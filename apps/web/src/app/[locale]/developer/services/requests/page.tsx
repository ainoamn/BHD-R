import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { renderWorkspaceServicesPage } from '@/lib/marketplace-workspace-page';
import type { MarketplaceKind } from '@/lib/marketplace-directory';

const KINDS = new Set(['valuation', 'office', 'appraiser', 'insurer']);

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
  const requestKind = KINDS.has(kindRaw)
    ? (kindRaw as 'valuation' | MarketplaceKind)
    : undefined;
  const entryId = typeof query.entry === 'string' ? query.entry : undefined;
  return renderWorkspaceServicesPage({
    locale,
    portal: 'developer',
    view: 'requests',
    path: '/services/requests',
    ...(requestKind ? { requestKind } : {}),
    ...(entryId ? { entryId } : {}),
  });
}

export default persistentPortalPage('/developer/services/requests', Page);
