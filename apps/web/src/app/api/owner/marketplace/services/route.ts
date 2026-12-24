import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import {
  createWorkspaceServiceRequest,
  type MarketplaceServiceKind,
} from '@/lib/marketplace-store-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KINDS = new Set<MarketplaceServiceKind>(['office', 'appraiser', 'insurer', 'valuation']);

export async function POST(request: Request) {
  try {
    const auth = await requireMarketplaceManager(request);
    if (auth instanceof NextResponse) return auth;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || !KINDS.has(body.kind as MarketplaceServiceKind)) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const serviceRequest = await createWorkspaceServiceRequest({
      organizationId: auth.organizationId,
      userId: auth.claims.sub,
      kind: body.kind as MarketplaceServiceKind,
      ...(typeof body.entryId === 'string' && body.entryId ? { entryId: body.entryId } : {}),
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
