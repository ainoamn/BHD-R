import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import {
  maintenanceRequestForInvoice,
  readPaymentLinkStatus,
  resendPaymentLink,
} from '@/lib/maintenance-payment-neon';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const headers = { 'cache-control': 'private, no-store' };
const target = z.union([
  z.object({ requestId: z.string().uuid() }).strict(),
  z.object({ invoiceId: z.string().uuid() }).strict(),
]);
const postSchema = z
  .object({
    requestId: z.string().uuid(),
    channel: z.enum(['both', 'email', 'whatsapp']).default('both'),
    locale: z.enum(['ar', 'en']).default('ar'),
  })
  .strict();

async function handle(request: Request, mutation: boolean) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503, headers });
  }
  try {
    const claims = await requireLiveSession(request, { requireCsrf: mutation });
    const limited = assertRouteRateLimit({
      key: hashRateKey([
        mutation ? 'maintenance-link-write' : 'maintenance-link-read',
        claims.sub,
        clientIp(request),
      ]),
      limit: mutation ? 20 : 120,
      windowMs: 60_000,
    });
    if (!limited.ok) {
      return NextResponse.json(
        { error: { code: 'rate_limited' } },
        { status: 429, headers: { ...headers, 'retry-after': String(limited.retryAfterSec) } },
      );
    }
    try {
      if (mutation) {
        const parsed = postSchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success) throw new Error('tenant_request_invalid');
        return NextResponse.json(
          await resendPaymentLink(
            claims,
            parsed.data.requestId,
            parsed.data.channel,
            parsed.data.locale,
          ),
          { headers },
        );
      }
      const url = new URL(request.url);
      const requestId = url.searchParams.get('requestId');
      const invoiceId = url.searchParams.get('invoiceId');
      const parsed = target.safeParse(requestId ? { requestId } : { invoiceId });
      if (!parsed.success) throw new Error('tenant_request_invalid');
      const id =
        'requestId' in parsed.data
          ? parsed.data.requestId
          : await maintenanceRequestForInvoice(claims, parsed.data.invoiceId);
      const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'ar';
      return NextResponse.json(await readPaymentLinkStatus(claims, id, locale), { headers });
    } catch (error) {
      const code = clientSafeErrorCode(error, 'update_failed');
      if (code === 'update_failed') console.error('/api/maintenance-payments/links', error);
      return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code), headers });
    }
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status, headers });
  }
}

export function GET(request: Request) {
  return handle(request, false);
}

export function POST(request: Request) {
  return handle(request, true);
}
