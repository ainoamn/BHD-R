import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import { fillMarketplacePair } from '@/lib/marketplace-copy-ai';
import { createWorkspaceAuction } from '@/lib/marketplace-store-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await requireMarketplaceManager(request);
    if (auth instanceof NextResponse) return auth;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    const oidcToken = request.headers.get('x-vercel-oidc-token');
    const title = await fillMarketplacePair(oidcToken, String(body.titleAr ?? ''), String(body.titleEn ?? ''));
    const description = await fillMarketplacePair(
      oidcToken,
      String(body.descriptionAr ?? ''),
      String(body.descriptionEn ?? ''),
    );
    const location = await fillMarketplacePair(
      oidcToken,
      String(body.locationAr ?? ''),
      String(body.locationEn ?? ''),
    );
    const auction = await createWorkspaceAuction({
      organizationId: auth.organizationId,
      userId: auth.claims.sub,
      titleAr: title.ar,
      titleEn: title.en,
      descriptionAr: description.ar,
      descriptionEn: description.en,
      locationAr: location.ar,
      locationEn: location.en,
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
