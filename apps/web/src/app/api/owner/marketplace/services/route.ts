import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import { fillMarketplacePair } from '@/lib/marketplace-copy-ai';
import { loadLiveMarketplaceEntry } from '@/lib/marketplace-live';
import {
  createWorkspaceServiceListing,
  createWorkspaceServiceRequest,
  type MarketplaceServiceKind,
} from '@/lib/marketplace-store-neon';
import type { MarketplaceKind } from '@/lib/marketplace-directory';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KINDS = new Set<MarketplaceServiceKind>(['office', 'appraiser', 'insurer', 'valuation']);
const LISTING_KINDS = new Set<MarketplaceKind>(['office', 'appraiser', 'insurer']);

export async function POST(request: Request) {
  try {
    const auth = await requireMarketplaceManager(request);
    if (auth instanceof NextResponse) return auth;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    if (body.action === 'list') {
      if (!LISTING_KINDS.has(body.kind as MarketplaceKind)) {
        return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
      }
      const oidcToken = request.headers.get('x-vercel-oidc-token');
      const name = await fillMarketplacePair(oidcToken, String(body.nameAr ?? ''), String(body.nameEn ?? ''));
      const tagline = await fillMarketplacePair(
        oidcToken,
        String(body.taglineAr ?? ''),
        String(body.taglineEn ?? ''),
      );
      const specialties = await fillMarketplacePair(
        oidcToken,
        String(body.specialtiesAr ?? ''),
        String(body.specialtiesEn ?? ''),
      );
      const listing = await createWorkspaceServiceListing({
        organizationId: auth.organizationId,
        userId: auth.claims.sub,
        kind: body.kind as MarketplaceKind,
        nameAr: name.ar,
        nameEn: name.en,
        taglineAr: tagline.ar,
        taglineEn: tagline.en,
        city: String(body.city ?? 'muscat'),
        specialtiesAr: specialties.ar,
        specialtiesEn: specialties.en,
        phone: String(body.phone ?? ''),
        email: String(body.email ?? ''),
      });
      return NextResponse.json({ listing }, { status: 201 });
    }
    if (!KINDS.has(body.kind as MarketplaceServiceKind)) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const entryId = typeof body.entryId === 'string' && body.entryId ? body.entryId : undefined;
    const entry = entryId ? await loadLiveMarketplaceEntry(entryId) : null;
    const serviceRequest = await createWorkspaceServiceRequest({
      organizationId: auth.organizationId,
      userId: auth.claims.sub,
      kind: body.kind as MarketplaceServiceKind,
      ...(entryId ? { entryId } : {}),
      ...(entry?.organizationId ? { targetOrganizationId: entry.organizationId } : {}),
      fullName: String(body.fullName ?? ''),
      phone: String(body.phone ?? ''),
      email: String(body.email ?? ''),
      city: String(body.city ?? ''),
      notes: String(body.notes ?? ''),
    });
    return NextResponse.json({ request: serviceRequest }, { status: 201 });
  } catch (error) {
    return marketplaceError(error);
  }
}
