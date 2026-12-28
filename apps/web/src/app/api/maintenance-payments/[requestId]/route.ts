import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { SessionClaims } from '@bhd-r/authz';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import {
  actOnMaintenancePayment,
  readMaintenancePayment,
  readMaintenanceReceipt,
  type MaintenancePaymentAction,
} from '@/lib/maintenance-payment-neon';
import { MAINTENANCE_RECEIPT_MAX } from '@/lib/maintenance-payment-shared';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Context = { params: Promise<{ requestId: string }> };
const headers = { 'cache-control': 'no-store' };

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('card'), locale: z.enum(['ar', 'en']) }).strict(),
  z
    .object({
      action: z.literal('card_sandbox'),
      testCard: z.enum(['visa', 'demo', 'declined']),
      cardholderName: z.string().trim().min(2).max(100),
    })
    .strict(),
  z.object({ action: z.literal('cash') }).strict(),
  z.object({ action: z.literal('confirm_transfer'), transferId: z.string().uuid() }).strict(),
  z
    .object({
      action: z.literal('reject_transfer'),
      transferId: z.string().uuid(),
      note: z.string().trim().min(1).max(500),
    })
    .strict(),
  z.object({ action: z.literal('cancel'), note: z.string().max(1000).default('') }).strict(),
  z.object({ action: z.literal('verify') }).strict(),
]);

function errorResponse(error: unknown) {
  const code = clientSafeErrorCode(error, 'update_failed');
  if (code === 'update_failed') console.error('/api/maintenance-payments', error);
  return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code), headers });
}

async function handle(request: Request, context: Context, mutation: boolean) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  let claims: SessionClaims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: mutation });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  const { requestId } = await context.params;
  const url = new URL(request.url);
  const side = url.searchParams.get('side');
  if (!z.string().uuid().safeParse(requestId).success || (side !== 'tenant' && side !== 'staff')) {
    return NextResponse.json({ error: { code: 'tenant_request_invalid' } }, { status: 400 });
  }
  const limited = assertRouteRateLimit({
    key: hashRateKey([
      mutation ? 'maintenance-payment-write' : 'maintenance-payment-read',
      claims.sub,
      clientIp(request),
    ]),
    limit: mutation ? 20 : 90,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: { code: 'rate_limited' } },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSec) } },
    );
  }
  try {
    if (!mutation) {
      if (url.searchParams.get('receipt') === '1') {
        const receipt = await readMaintenanceReceipt(claims, requestId, side);
        if (!receipt) return new NextResponse(null, { status: 404 });
        const responseHeaders: Record<string, string> = {
          'content-type': receipt.mime,
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; img-src 'self' data:; sandbox",
        };
        if (receipt.mime === 'application/pdf') {
          responseHeaders['content-disposition'] = 'attachment; filename="transfer-receipt.pdf"';
        }
        return new NextResponse(new Uint8Array(receipt.bytes), { headers: responseHeaders });
      }
      return NextResponse.json(
        await readMaintenancePayment(
          claims,
          requestId,
          side,
          url.searchParams.get('verify') === '1',
        ),
        { headers },
      );
    }

    if (side === 'tenant') {
      const { tenantCorrectionBlock } = await import('@/lib/tenant-correction-lock-neon');
      const blocked = await tenantCorrectionBlock(claims.sub);
      if (blocked) return blocked;
    }
    let input: MaintenancePaymentAction;
    if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
      const length = Number(request.headers.get('content-length') ?? 0);
      if (length > MAINTENANCE_RECEIPT_MAX + 100_000) {
        throw new Error('maintenance_receipt_invalid');
      }
      const form = await request.formData().catch(() => null);
      const file = form?.get('receipt');
      if (!form || form.get('action') !== 'transfer' || !(file instanceof File)) {
        throw new Error('maintenance_receipt_invalid');
      }
      if (file.size > MAINTENANCE_RECEIPT_MAX) throw new Error('maintenance_receipt_invalid');
      const reference = form.get('reference');
      input = {
        action: 'transfer',
        bytes: Buffer.from(await file.arrayBuffer()),
        fileName: file.name,
        reference: typeof reference === 'string' ? reference : '',
      };
    } else {
      const parsed = schema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) throw new Error('tenant_request_invalid');
      input = parsed.data;
    }
    return NextResponse.json(await actOnMaintenancePayment(claims, requestId, side, input), {
      headers,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export function GET(request: Request, context: Context) {
  return handle(request, context, false);
}

export function POST(request: Request, context: Context) {
  return handle(request, context, true);
}
