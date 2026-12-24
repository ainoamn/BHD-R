import 'server-only';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { platformSettings } from '@bhd-r/db';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { elevatedTx, rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import type { AuctionListing } from '@/lib/auctions-catalogue';
import type { DevelopmentProject, DevelopmentUnit, ProjectStatus } from '@/lib/development-projects-catalogue';

const AUCTIONS_KEY = 'marketplace_workspace_auctions';
const PROJECTS_KEY = 'marketplace_workspace_projects';
const REQUESTS_KEY = 'marketplace_workspace_service_requests';

export type MarketplaceServiceKind = 'office' | 'appraiser' | 'insurer' | 'valuation';

export type MarketplaceServiceRequest = {
  id: string;
  organizationId: string;
  userId: string;
  kind: MarketplaceServiceKind;
  entryId?: string;
  fullName: string;
  phone: string;
  email: string;
  city: string;
  notes: string;
  status: 'open' | 'closed';
  createdAt: string;
};

type AuctionsStore = { items: AuctionListing[]; updatedAt: string | null };
type ProjectsStore = { items: DevelopmentProject[]; updatedAt: string | null };
type RequestsStore = { items: MarketplaceServiceRequest[]; updatedAt: string | null };

async function readJson<T>(tx: ElevatedTx, key: string, fallback: T): Promise<T> {
  const [row] = rowsOf<{ value: unknown }>(
    await tx.execute(sql`select value from platform_settings where key = ${key} limit 1`),
  );
  const value = row?.value;
  if (!value || typeof value !== 'object') return fallback;
  return value as T;
}

async function writeJson(
  tx: ElevatedTx,
  key: string,
  value: Record<string, unknown>,
  userId: string | null,
) {
  await tx
    .insert(platformSettings)
    .values({
      key,
      value,
      updatedByUserId: userId,
    })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: {
        value,
        updatedAt: new Date(),
        updatedByUserId: userId,
      },
    });
}

export async function loadWorkspaceAuctions(): Promise<AuctionListing[]> {
  if (!hasDatabaseUrl()) return [];
  try {
    return await elevatedTx(async (tx) => {
      const store = await readJson<AuctionsStore>(tx, AUCTIONS_KEY, { items: [], updatedAt: null });
      return Array.isArray(store.items) ? store.items : [];
    });
  } catch {
    return [];
  }
}

export async function loadWorkspaceProjects(): Promise<DevelopmentProject[]> {
  if (!hasDatabaseUrl()) return [];
  try {
    return await elevatedTx(async (tx) => {
      const store = await readJson<ProjectsStore>(tx, PROJECTS_KEY, { items: [], updatedAt: null });
      return Array.isArray(store.items) ? store.items : [];
    });
  } catch {
    return [];
  }
}

export async function loadWorkspaceServiceRequests(
  organizationId?: string,
): Promise<MarketplaceServiceRequest[]> {
  if (!hasDatabaseUrl()) return [];
  try {
    return await elevatedTx(async (tx) => {
      const store = await readJson<RequestsStore>(tx, REQUESTS_KEY, { items: [], updatedAt: null });
      const items = Array.isArray(store.items) ? store.items : [];
      return organizationId ? items.filter((row) => row.organizationId === organizationId) : items;
    });
  } catch {
    return [];
  }
}

export async function createWorkspaceAuction(input: {
  organizationId: string;
  userId: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  locationAr: string;
  startingPrice: number;
  area: number;
  bedrooms: number;
  bathrooms: number;
  startsAt: string;
  endsAt: string;
  featured?: boolean;
}): Promise<AuctionListing> {
  const start = Date.parse(input.startsAt);
  const end = Date.parse(input.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error('invalid_schedule');
  }
  const price = Math.round(input.startingPrice);
  if (!Number.isFinite(price) || price <= 0) throw new Error('invalid_amount');
  const titleAr = input.titleAr.trim().slice(0, 160);
  if (titleAr.length < 3) throw new Error('invalid_input');
  const listing: AuctionListing = {
    id: `auc-${randomUUID().slice(0, 8)}`,
    titleAr,
    titleEn: (input.titleEn.trim() || titleAr).slice(0, 160),
    descriptionAr: input.descriptionAr.trim().slice(0, 2000) || titleAr,
    descriptionEn: input.descriptionAr.trim().slice(0, 2000) || titleAr,
    locationAr: input.locationAr.trim().slice(0, 160) || 'عُمان',
    locationEn: input.locationAr.trim().slice(0, 160) || 'Oman',
    startingPrice: price,
    currentBid: price,
    area: Math.max(0, Math.round(input.area) || 0),
    bedrooms: Math.max(0, Math.round(input.bedrooms) || 0),
    bathrooms: Math.max(0, Math.round(input.bathrooms) || 0),
    startOffsetHours: 0,
    endOffsetHours: 0,
    image:
      'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1470&q=80',
    featuresAr: [],
    featuresEn: [],
    auctionTypeAr: 'مزاد إلكتروني',
    auctionTypeEn: 'Online auction',
    coords: { lat: 23.588, lng: 58.3829 },
    featured: Boolean(input.featured),
    status: Date.now() < start ? 'upcoming' : 'active',
    organizationId: input.organizationId,
    createdByUserId: input.userId,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
  };

  await elevatedTx(async (tx) => {
    const store = await readJson<AuctionsStore>(tx, AUCTIONS_KEY, { items: [], updatedAt: null });
    const items = [listing, ...(Array.isArray(store.items) ? store.items : [])].slice(0, 200);
    await writeJson(tx, AUCTIONS_KEY, { items, updatedAt: new Date().toISOString() }, input.userId);
  });
  return listing;
}

export async function closeWorkspaceAuction(input: {
  auctionId: string;
  organizationId: string;
  userId: string;
}): Promise<AuctionListing> {
  return elevatedTx(async (tx) => {
    const store = await readJson<AuctionsStore>(tx, AUCTIONS_KEY, { items: [], updatedAt: null });
    const items = Array.isArray(store.items) ? [...store.items] : [];
    const index = items.findIndex((row) => row.id === input.auctionId);
    const current = items[index];
    if (!current || current.organizationId !== input.organizationId) {
      throw new Error('not_found');
    }
    const next = { ...current, endsAt: new Date().toISOString(), status: 'ended' as const };
    items[index] = next;
    await writeJson(tx, AUCTIONS_KEY, { items, updatedAt: new Date().toISOString() }, input.userId);
    return next;
  });
}

export async function createWorkspaceProject(input: {
  organizationId: string;
  userId: string;
  titleAr: string;
  cityAr: string;
  descriptionAr: string;
  status: ProjectStatus;
  deliveryDate: string;
  unitTypeAr?: string;
  unitPriceOmr?: number;
  unitArea?: number;
}): Promise<DevelopmentProject> {
  const titleAr = input.titleAr.trim().slice(0, 160);
  if (titleAr.length < 3) throw new Error('invalid_input');
  const units: DevelopmentUnit[] = [];
  if (input.unitTypeAr?.trim() && input.unitPriceOmr && input.unitPriceOmr > 0) {
    units.push({
      id: `u-${randomUUID().slice(0, 8)}`,
      typeAr: input.unitTypeAr.trim().slice(0, 80),
      typeEn: input.unitTypeAr.trim().slice(0, 80),
      area: Math.max(0, Math.round(input.unitArea || 0)),
      priceOmr: Math.round(input.unitPriceOmr),
      status: 'available',
    });
  }
  const project: DevelopmentProject = {
    id: `prj-${randomUUID().slice(0, 8)}`,
    titleAr,
    titleEn: titleAr,
    cityAr: input.cityAr.trim().slice(0, 120) || 'مسقط',
    cityEn: input.cityAr.trim().slice(0, 120) || 'Muscat',
    status: input.status,
    deliveryDate: /^\d{4}-\d{2}-\d{2}$/.test(input.deliveryDate)
      ? input.deliveryDate
      : new Date().toISOString().slice(0, 10),
    descriptionAr: input.descriptionAr.trim().slice(0, 2000) || titleAr,
    descriptionEn: input.descriptionAr.trim().slice(0, 2000) || titleAr,
    amenitiesAr: [],
    amenitiesEn: [],
    developerNameAr: 'مساحة العمل',
    developerNameEn: 'Workspace',
    organizationId: input.organizationId,
    coverGradient: 'linear-gradient(135deg, #0b5f5c 0%, #08a39f 55%, #c4a35a 100%)',
    paymentPlans: [],
    milestones: [],
    units,
  };
  await elevatedTx(async (tx) => {
    const store = await readJson<ProjectsStore>(tx, PROJECTS_KEY, { items: [], updatedAt: null });
    const items = [project, ...(Array.isArray(store.items) ? store.items : [])].slice(0, 100);
    await writeJson(tx, PROJECTS_KEY, { items, updatedAt: new Date().toISOString() }, input.userId);
  });
  return project;
}

export async function updateWorkspaceProject(input: {
  projectId: string;
  organizationId: string;
  userId: string;
  status?: ProjectStatus;
  unit?: { typeAr: string; priceOmr: number; area: number };
}): Promise<DevelopmentProject> {
  return elevatedTx(async (tx) => {
    const store = await readJson<ProjectsStore>(tx, PROJECTS_KEY, { items: [], updatedAt: null });
    const items = Array.isArray(store.items) ? [...store.items] : [];
    const index = items.findIndex((row) => row.id === input.projectId);
    const current = items[index];
    if (!current || current.organizationId !== input.organizationId) {
      throw new Error('not_found');
    }
    const units = [...current.units];
    if (input.unit?.typeAr.trim() && input.unit.priceOmr > 0) {
      units.push({
        id: `u-${randomUUID().slice(0, 8)}`,
        typeAr: input.unit.typeAr.trim().slice(0, 80),
        typeEn: input.unit.typeAr.trim().slice(0, 80),
        area: Math.max(0, Math.round(input.unit.area) || 0),
        priceOmr: Math.round(input.unit.priceOmr),
        status: 'available',
      });
    }
    const next: DevelopmentProject = {
      ...current,
      ...(input.status ? { status: input.status } : {}),
      units,
    };
    items[index] = next;
    await writeJson(tx, PROJECTS_KEY, { items, updatedAt: new Date().toISOString() }, input.userId);
    return next;
  });
}

export async function createWorkspaceServiceRequest(input: {
  organizationId: string;
  userId: string;
  kind: MarketplaceServiceKind;
  entryId?: string;
  fullName: string;
  phone: string;
  email: string;
  city: string;
  notes: string;
}): Promise<MarketplaceServiceRequest> {
  const fullName = input.fullName.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 40);
  if (fullName.length < 2 || phone.length < 6) throw new Error('invalid_input');
  const request: MarketplaceServiceRequest = {
    id: `svc-${randomUUID().slice(0, 8)}`,
    organizationId: input.organizationId,
    userId: input.userId,
    kind: input.kind,
    ...(input.entryId ? { entryId: input.entryId } : {}),
    fullName,
    phone,
    email: input.email.trim().slice(0, 160),
    city: input.city.trim().slice(0, 80),
    notes: input.notes.trim().slice(0, 1000),
    status: 'open',
    createdAt: new Date().toISOString(),
  };
  await elevatedTx(async (tx) => {
    const store = await readJson<RequestsStore>(tx, REQUESTS_KEY, { items: [], updatedAt: null });
    const items = [request, ...(Array.isArray(store.items) ? store.items : [])].slice(0, 300);
    await writeJson(tx, REQUESTS_KEY, { items, updatedAt: new Date().toISOString() }, input.userId);
  });
  return request;
}
