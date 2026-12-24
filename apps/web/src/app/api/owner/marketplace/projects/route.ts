import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import { fillMarketplacePair } from '@/lib/marketplace-copy-ai';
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
    const oidcToken = request.headers.get('x-vercel-oidc-token');
    const title = await fillMarketplacePair(oidcToken, String(body.titleAr ?? ''), String(body.titleEn ?? ''));
    const city = await fillMarketplacePair(oidcToken, String(body.cityAr ?? ''), String(body.cityEn ?? ''));
    const description = await fillMarketplacePair(
      oidcToken,
      String(body.descriptionAr ?? ''),
      String(body.descriptionEn ?? ''),
    );
    const unitType =
      typeof body.unitTypeAr === 'string' || typeof body.unitTypeEn === 'string'
        ? await fillMarketplacePair(
            oidcToken,
            String(body.unitTypeAr ?? ''),
            String(body.unitTypeEn ?? ''),
          )
        : null;
    const project = await createWorkspaceProject({
      organizationId: auth.organizationId,
      userId: auth.claims.sub,
      titleAr: title.ar,
      titleEn: title.en,
      cityAr: city.ar,
      cityEn: city.en,
      descriptionAr: description.ar,
      descriptionEn: description.en,
      status,
      deliveryDate: String(body.deliveryDate ?? ''),
      ...(unitType?.ar ? { unitTypeAr: unitType.ar } : {}),
      ...(unitType?.en ? { unitTypeEn: unitType.en } : {}),
      ...(body.unitPriceOmr != null ? { unitPriceOmr: Number(body.unitPriceOmr) } : {}),
      ...(body.unitArea != null ? { unitArea: Number(body.unitArea) } : {}),
    });
    return NextResponse.json({ project }, { status: 201 });
  } catch (error) {
    return marketplaceError(error);
  }
}
