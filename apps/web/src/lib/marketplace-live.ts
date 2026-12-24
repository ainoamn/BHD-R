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
import { loadWorkspaceAuctions, loadWorkspaceProjects } from '@/lib/marketplace-store-neon';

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
