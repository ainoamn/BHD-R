import { stayGuestBookingLookupSchema } from '@bhd-r/contracts';
import { lookupPublicStayBookingOnNeon } from '@/lib/public-stays-guest-neon';
import {
  stayBookingDbGuard,
  stayBookingErrorResponse,
  stayBookingJson,
} from '@/lib/public-stays-booking-route';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';
import { attachGuestStayCookie, guestStayCookieAllows } from '@/lib/stay-guest-access';
import { stayGuestContactMatches } from '@/lib/stay-guest-access-rules';
import { PublicStayBookingError } from '@/lib/public-stays-booking-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/public/stays/guest/lookup?referenceCode=ST-…&contact= — Neon, no Nest BFF. */
export async function GET(request: Request) {
  const blocked = stayBookingDbGuard();
  if (blocked) return blocked;

  const limited = assertRouteRateLimit({
    key: hashRateKey(['stay-lookup', clientIp(request)]),
    limit: 12,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return stayBookingJson(
      { error: { code: 'rate_limited', messageAr: 'محاولات كثيرة — انتظر قليلاً.' } },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSec) } },
    );
  }

  const params = new URL(request.url).searchParams;
  const referenceCode = params.get('referenceCode') ?? '';
  const contact = params.get('contact')?.trim() ?? '';
  const cookieOk = await guestStayCookieAllows(referenceCode);
  const parsed = stayGuestBookingLookupSchema.safeParse(
    cookieOk && contact.length < 3
      ? { referenceCode, contact: 'cookie-ok' }
      : { referenceCode, contact },
  );
  if (!parsed.success) {
    return stayBookingJson({ error: { code: 'invalid_body' } }, { status: 400 });
  }

  try {
    const payload = await lookupPublicStayBookingOnNeon(parsed.data.referenceCode);
    const contactOk = stayGuestContactMatches(contact, {
      email: payload.guestEmail ?? null,
      phone: payload.guestPhone ?? null,
    });
    if (!cookieOk && !contactOk) {
      throw new PublicStayBookingError('not_found', 'Stay booking not found', 404);
    }
    const response = stayBookingJson(payload);
    await attachGuestStayCookie(response, payload.referenceCode);
    return response;
  } catch (error) {
    return stayBookingErrorResponse(error);
  }
}
