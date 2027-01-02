import { z } from 'zod';
import { cancelGuestStayBookingOnNeon } from '@/lib/public-stays-guest-neon';
import {
  stayBookingDbGuard,
  stayBookingErrorResponse,
  stayBookingJson,
} from '@/lib/public-stays-booking-route';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';
import { getViewer } from '@/lib/viewer';
import { guestStayDeniedResponse } from '@/lib/stay-guest-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({
    referenceCode: z.string().trim().min(4).max(40),
  })
  .strict();

/** POST /api/public/stays/guest/cancel — cancel by booking reference. */
export async function POST(request: Request) {
  const blocked = stayBookingDbGuard();
  if (blocked) return blocked;

  const limited = assertRouteRateLimit({
    key: hashRateKey(['stay-guest-cancel', clientIp(request)]),
    limit: 20,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return stayBookingJson(
      { error: { code: 'rate_limited', messageAr: 'محاولات كثيرة — انتظر قليلاً.' } },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSec) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return stayBookingJson({ error: { code: 'invalid_body' } }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return stayBookingJson({ error: { code: 'invalid_body' } }, { status: 400 });
  }

  const denied = await guestStayDeniedResponse(parsed.data.referenceCode);
  if (denied) return denied;

  try {
    const viewer = await getViewer().catch(() => null);
    const payload = await cancelGuestStayBookingOnNeon(
      parsed.data.referenceCode,
      viewer?.id ?? null,
    );
    return stayBookingJson(payload);
  } catch (error) {
    return stayBookingErrorResponse(error);
  }
}
