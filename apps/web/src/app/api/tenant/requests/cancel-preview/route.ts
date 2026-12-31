import { NextResponse } from 'next/server';
import type { SessionClaims } from '@bhd-r/authz';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { loadLeaseCancelPreview } from '@/lib/lease-cancel-preview-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/tenant/requests/cancel-preview?leaseId= — filled cancellation letter before sending. */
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
  const leaseId = new URL(request.url).searchParams.get('leaseId') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(leaseId)) {
    return NextResponse.json({ error: { code: 'tenant_request_invalid' } }, { status: 400 });
  }
  try {
    return NextResponse.json(await loadLeaseCancelPreview(claims, leaseId), {
      headers: { 'cache-control': 'no-store' },
    });
  } catch (error) {
    const code = clientSafeErrorCode(error, 'load_failed');
    if (code === 'load_failed') console.error('GET /api/tenant/requests/cancel-preview', error);
    return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code) });
  }
}
