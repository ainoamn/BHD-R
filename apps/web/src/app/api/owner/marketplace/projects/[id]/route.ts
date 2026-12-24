import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import { updateWorkspaceProject } from '@/lib/marketplace-store-neon';
import type { ProjectStatus } from '@/lib/development-projects-catalogue';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUSES = new Set<ProjectStatus>(['planned', 'selling', 'delivered']);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireMarketplaceManager(request);
    if (auth instanceof NextResponse) return auth;
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const status = STATUSES.has(body?.status as ProjectStatus)
      ? (body?.status as ProjectStatus)
      : undefined;
    const unitTypeAr = typeof body?.unitTypeAr === 'string' ? body.unitTypeAr : '';
    const project = await updateWorkspaceProject({
      projectId: id,
      organizationId: auth.organizationId,
      userId: auth.claims.sub,
      ...(status ? { status } : {}),
      ...(unitTypeAr
        ? {
            unit: {
              typeAr: unitTypeAr,
              priceOmr: Number(body?.unitPriceOmr ?? 0),
              area: Number(body?.unitArea ?? 0),
            },
          }
        : {}),
    });
    return NextResponse.json({ project });
  } catch (error) {
    return marketplaceError(error);
  }
}
