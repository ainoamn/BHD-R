import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import { createWorkspaceProject } from '@/lib/marketplace-store-neon';
import type { ProjectStatus } from '@/lib/development-projects-catalogue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES = new Set<ProjectStatus>(['planned', 'selling', 'delivered']);

export async function POST(request: Request) {
  try {
    const auth = await requireMarketplaceManager(request);
    if (auth instanceof NextResponse) return auth;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    const status = STATUSES.has(body.status as ProjectStatus)
      ? (body.status as ProjectStatus)
      : 'planned';
    const project = await createWorkspaceProject({
      organizationId: auth.organizationId,
      userId: auth.claims.sub,
      titleAr: String(body.titleAr ?? ''),
      cityAr: String(body.cityAr ?? ''),
      descriptionAr: String(body.descriptionAr ?? ''),
      status,
      deliveryDate: String(body.deliveryDate ?? ''),
      ...(typeof body.unitTypeAr === 'string' ? { unitTypeAr: body.unitTypeAr } : {}),
      ...(body.unitPriceOmr != null ? { unitPriceOmr: Number(body.unitPriceOmr) } : {}),
      ...(body.unitArea != null ? { unitArea: Number(body.unitArea) } : {}),
    });
    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    return marketplaceError(error);
  }
}
