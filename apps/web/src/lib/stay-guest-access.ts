import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { stayBookings } from '@bhd-r/db';
import { elevatedTx } from '@/lib/elevated-db';
import { PublicStayBookingError } from '@/lib/public-stays-booking-neon';
import { requireSessionSecret } from '@/lib/runtime-env';
import { secureCookies } from '@/lib/bhd/oauth';
import { stayBookingJson } from '@/lib/public-stays-booking-route';
import { getViewer } from '@/lib/viewer';
import { normalizeStayReference } from '@/lib/stay-guest-access-rules';

export const GUEST_STAY_COOKIE = 'bhd_stay_guest';
const MAX_REFS = 6;
const MAX_AGE_SEC = 60 * 60 * 24 * 30;

function signReference(referenceCode: string): string {
  return createHmac('sha256', requireSessionSecret())
    .update(`stay-guest:${normalizeStayReference(referenceCode)}`)
    .digest('base64url');
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function parseCookie(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split('|')
    .map((part) => part.trim())
    .filter((part) => part.includes('.'))
    .slice(0, MAX_REFS);
}

function cookieAllows(value: string | undefined, referenceCode: string): boolean {
  const ref = normalizeStayReference(referenceCode);
  const expected = `${ref}.${signReference(ref)}`;
  return parseCookie(value).some((part) => safeEqual(part, expected));
}

export async function guestStayCookieAllows(referenceCode: string): Promise<boolean> {
  try {
    const jar = await cookies();
    return cookieAllows(jar.get(GUEST_STAY_COOKIE)?.value, referenceCode);
  } catch {
    return false;
  }
}

async function viewerOwnsStay(referenceCode: string): Promise<boolean> {
  const viewer = await getViewer().catch(() => null);
  if (!viewer) return false;
  const ref = normalizeStayReference(referenceCode);
  try {
    const [row] = await elevatedTx((tx) =>
      tx
        .select({ userId: stayBookings.userId })
        .from(stayBookings)
        .where(eq(stayBookings.referenceCode, ref))
        .limit(1),
    );
    return Boolean(row?.userId && row.userId === viewer.id);
  } catch {
    return false;
  }
}

/** Cookie from a verified lookup, or the signed-in guest who already claimed the booking. */
export async function guestMayAccessStay(referenceCode: string): Promise<boolean> {
  if (await guestStayCookieAllows(referenceCode)) return true;
  return viewerOwnsStay(referenceCode);
}

export async function guestStayDeniedResponse(referenceCode: string) {
  if (await guestMayAccessStay(referenceCode)) return null;
  return stayBookingJson(
    {
      error: {
        code: 'forbidden',
        message: 'Confirm the guest email or phone with the booking reference.',
        messageAr: 'أكّد بريد الضيف أو هاتفه مع مرجع الحجز.',
      },
    },
    { status: 403 },
  );
}

export async function requireGuestStayAccess(referenceCode: string): Promise<void> {
  if (await guestMayAccessStay(referenceCode)) return;
  throw new PublicStayBookingError(
    'forbidden',
    'Confirm the guest email or phone with the booking reference.',
    403,
  );
}

export async function attachGuestStayCookie(
  response: NextResponse,
  referenceCode: string,
): Promise<void> {
  const ref = normalizeStayReference(referenceCode);
  const jar = await cookies();
  const existing = parseCookie(jar.get(GUEST_STAY_COOKIE)?.value).filter(
    (part) => !part.startsWith(`${ref}.`),
  );
  const next = [`${ref}.${signReference(ref)}`, ...existing].slice(0, MAX_REFS).join('|');
  response.cookies.set({
    name: GUEST_STAY_COOKIE,
    value: next,
    httpOnly: true,
    secure: secureCookies(),
    sameSite: 'lax',
    path: '/',
    maxAge: MAX_AGE_SEC,
  });
}
