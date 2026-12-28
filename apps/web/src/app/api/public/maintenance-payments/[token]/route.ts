import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import {
  actOnPublicMaintenancePayment,
  readPublicMaintenancePayment,
  type MaintenancePaymentAction,
} from '@/lib/maintenance-payment-neon';
import { MAINTENANCE_RECEIPT_MAX } from '@/lib/maintenance-payment-shared';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Context = { params: Promise<{ token: string }> };
const headers = {
  'cache-control': 'private, no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
};

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('card'), locale: z.enum(['ar', 'en']) }).strict(),
  z
    .object({
      action: z.literal('card_sandbox'),
      testCard: z.enum(['visa', 'demo', 'declined']),
      cardholderName: z.string().trim().min(2).max(100),
    })
    .strict(),
  z.object({ action: z.literal('verify') }).strict(),
]);

async function handle(request: Request, context: Context, mutation: boolean) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503, headers });
  }
  const { token } = await context.params;
  const limited = assertRouteRateLimit({
    key: hashRateKey([
      mutation ? 'public-maintenance-write' : 'public-maintenance-read',
      clientIp(request),
    ]),
    limit: mutation ? 20 : 90,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: { code: 'rate_limited' } },
      { status: 429, headers: { ...headers, 'retry-after': String(limited.retryAfterSec) } },
    );
  }
  try {
    const url = new URL(request.url);
    if (!mutation) {
      return NextResponse.json(
        await readPublicMaintenancePayment(token, url.searchParams.get('verify') === '1'),
        { headers },
      );
    }
    const origin = request.headers.get('origin');
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        throw new Error('forbidden');
      }
      const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? url.host;
      if (originHost !== host) throw new Error('forbidden');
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
    return NextResponse.json(await actOnPublicMaintenancePayment(token, input), { headers });
  } catch (error) {
    const code = clientSafeErrorCode(error, 'update_failed');
    if (code === 'update_failed') {
      console.error(
        '/api/public/maintenance-payments',
        error instanceof Error ? error.message : 'unknown',
      );
    }
    return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code), headers });
  }
}

export function GET(request: Request, context: Context) {
  return handle(request, context, false);
}

export function POST(request: Request, context: Context) {
  return handle(request, context, true);
}
