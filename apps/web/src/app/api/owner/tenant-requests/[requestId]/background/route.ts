import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { loadTenantBackground } from '@/lib/tenant-background-neon';
import { canHandleTenantRequests } from '@/lib/tenant-requests-neon';
import { canWorkDepartmentRequests } from '@/lib/request-routing-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'cache-control': 'private, no-store' };

export async function GET(
  request: Request,
  context: { params: Promise<{ requestId: string }> },
) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503, headers });
  }
  let claims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: false });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status, headers });
  }
  if (!canHandleTenantRequests(claims) && !canWorkDepartmentRequests(claims, 'accounting')) {
    return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403, headers });
  }
  const { requestId } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) {
    return NextResponse.json(
      { error: { code: 'tenant_request_not_found' } },
      { status: 404, headers },
    );
  }
  try {
    const background = await loadTenantBackground(claims, requestId);
    if (!background) {
      return NextResponse.json(
        { error: { code: 'tenant_request_not_found' } },
        { status: 404, headers },
      );
    }
    return NextResponse.json(background, { headers });
  } catch (error) {
    const code = clientSafeErrorCode(error, 'load_failed');
    if (code === 'load_failed') console.error('GET tenant background', error);
    return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code), headers });
  }
}
