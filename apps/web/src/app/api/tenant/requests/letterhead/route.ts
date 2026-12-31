import { NextResponse } from 'next/server';
import type { SessionClaims } from '@bhd-r/authz';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { readTermsLetterhead } from '@/lib/booking-terms-neon';
import { loadTenancyLinks, withinTenancyLink } from '@/lib/tenancy-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tenant/requests/letterhead — company letterhead for the tenant's cancellation undertaking. */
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
  const links = await loadTenancyLinks(claims.sub);
  const link = links[0];
  if (!link) return NextResponse.json({ letterhead: null }, { headers: { 'cache-control': 'no-store' } });
  const letterhead = await withinTenancyLink(claims.sub, link, (tx) =>
    readTermsLetterhead(tx, link.organizationId),
  );
  return NextResponse.json({ letterhead }, { headers: { 'cache-control': 'no-store' } });
}
