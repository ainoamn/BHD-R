import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import { createWorkspaceAuction } from '@/lib/marketplace-store-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await requireMarketplaceManager(request);
    if (auth instanceof NextResponse) return auth;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    const auction = await createWorkspaceAuction({
      organizationId: auth.organizationId,
      userId: auth.claims.sub,
      titleAr: String(body.titleAr ?? ''),
      titleEn: String(body.titleEn ?? ''),
      descriptionAr: String(body.descriptionAr ?? ''),
      locationAr: String(body.locationAr ?? ''),
      startingPrice: Number(body.startingPrice),
      area: Number(body.area ?? 0),
      bedrooms: Number(body.bedrooms ?? 0),
      bathrooms: Number(body.bathrooms ?? 0),
      startsAt: String(body.startsAt ?? ''),
      endsAt: String(body.endsAt ?? ''),
      featured: Boolean(body.featured),
    });
    return NextResponse.json({ auction }, { status: 201 });
  } catch (error) {
    return marketplaceError(error);
  }
}
