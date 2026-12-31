import { NextResponse } from 'next/server';
import type { SessionClaims } from '@bhd-r/authz';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { readTermsLetterhead } from '@/lib/booking-terms-neon';
import { withinViewerTenant } from '@/lib/portal-ops-data';
import { canHandleTenantRequests } from '@/lib/tenant-requests-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/owner/tenant-requests/letterhead — company letterhead for a signed cancellation request. */
export async function GET(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  let claims: SessionClaims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: false });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  if (!claims.organizationId || !canHandleTenantRequests(claims)) {
    return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
  }
  const letterhead = await withinViewerTenant(claims, (tx) =>
    readTermsLetterhead(tx, claims.organizationId!),
  );
  return NextResponse.json({ letterhead }, { headers: { 'cache-control': 'no-store' } });
}
