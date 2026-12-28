import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { listPendingAccountingMaintenance } from '@/lib/maintenance-payment-neon';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';
import { decideTenantRequest } from '@/lib/tenant-requests-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const headers = { 'cache-control': 'private, no-store' };
const schema = z
  .object({
    requestId: z.string().uuid(),
    amountMinor: z.string().regex(/^\d{1,12}$/),
    note: z.string().max(1000).optional(),
  })
  .strict();

async function handle(request: Request, mutation: boolean) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503, headers });
  }
  let claims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: mutation });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status, headers });
  }
  try {
    if (!mutation) {
      return NextResponse.json(
        { requests: await listPendingAccountingMaintenance(claims) },
        { headers },
      );
    }
    const limited = assertRouteRateLimit({
      key: hashRateKey(['accounting-maintenance-approval', claims.sub, clientIp(request)]),
      limit: 30,
      windowMs: 60_000,
    });
    if (!limited.ok) {
      return NextResponse.json(
        { error: { code: 'rate_limited' } },
        { status: 429, headers: { ...headers, 'retry-after': String(limited.retryAfterSec) } },
      );
    }
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new Error('tenant_request_invalid');
    const result = await decideTenantRequest(
      claims,
      parsed.data.requestId,
      {
        action: 'approve',
        note: parsed.data.note,
        charge: { amountMinor: parsed.data.amountMinor, payment: 'before_work' },
      },
      { accounting: true },
    );
    return NextResponse.json(result, { headers });
  } catch (error) {
    const code = clientSafeErrorCode(error, 'update_failed');
    if (code === 'update_failed') console.error('/api/accounting/maintenance-approvals', error);
    return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code), headers });
  }
}

export function GET(request: Request) {
  return handle(request, false);
}

export function POST(request: Request) {
  return handle(request, true);
}
