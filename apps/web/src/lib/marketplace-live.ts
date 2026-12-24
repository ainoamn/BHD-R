import 'server-only';
import {
  AUCTIONS_CATALOGUE,
  resolveAuction,
  type ResolvedAuction,
} from '@/lib/auctions-catalogue';
import { loadAuctionBids, loadAuctionBidsMap } from '@/lib/auctions-bids-neon';
import {
  DEVELOPMENT_PROJECTS,
  type DevelopmentProject,
} from '@/lib/development-projects-catalogue';
import {
  MARKETPLACE_CATALOGUE,
  type MarketplaceEntry,
  type MarketplaceKind,
} from '@/lib/marketplace-directory';
import {
  loadWorkspaceAuctions,
  loadWorkspaceProjects,
  loadWorkspaceServiceListings,
} from '@/lib/marketplace-store-neon';

export async function loadLiveAuctions(now = Date.now()): Promise<ResolvedAuction[]> {
  const [custom, bids] = await Promise.all([loadWorkspaceAuctions(), loadAuctionBidsMap()]);
  return [...custom, ...AUCTIONS_CATALOGUE].map((item) =>
    resolveAuction(item, now, bids[item.id] ?? []),
  );
}

export async function loadLiveAuction(
  id: string,
  now = Date.now(),
): Promise<ResolvedAuction | null> {
  const [custom, bids] = await Promise.all([loadWorkspaceAuctions(), loadAuctionBids(id)]);
  const listing = custom.find((item) => item.id === id) ?? AUCTIONS_CATALOGUE.find((item) => item.id === id);
  if (!listing) return null;
  return resolveAuction(listing, now, bids);
}

export async function loadLiveProjects(): Promise<DevelopmentProject[]> {
  const custom = await loadWorkspaceProjects();
  return [...custom, ...DEVELOPMENT_PROJECTS];
}

export async function loadLiveProject(id: string): Promise<DevelopmentProject | null> {
  const projects = await loadLiveProjects();
  return projects.find((item) => item.id === id) ?? null;
}

export async function loadLiveMarketplace(kind?: MarketplaceKind): Promise<MarketplaceEntry[]> {
  const custom = await loadWorkspaceServiceListings();
  const merged = [...custom, ...MARKETPLACE_CATALOGUE];
  return kind ? merged.filter((row) => row.kind === kind) : merged;
}

export async function loadLiveMarketplaceEntry(id: string): Promise<MarketplaceEntry | null> {
  const rows = await loadLiveMarketplace();
  return rows.find((row) => row.id === id) ?? null;
}
