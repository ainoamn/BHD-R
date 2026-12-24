import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import { closeWorkspaceAuction } from '@/lib/marketplace-store-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireMarketplaceManager(request);
    if (auth instanceof NextResponse) return auth;
    const { id } = await context.params;
    const auction = await closeWorkspaceAuction({
      auctionId: id,
      organizationId: auth.organizationId,
      userId: auth.claims.sub,
    });
    return NextResponse.json({ auction });
  } catch (error) {
    return marketplaceError(error);
  }
}
