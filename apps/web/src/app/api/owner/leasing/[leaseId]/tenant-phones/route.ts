import { z } from 'zod';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { updateLeaseTenantPhones } from '@/lib/lease-tenant-phone-neon';
import { guardErrorResponse, requireLiveSession, RouteGuardError } from '@/lib/next-route-guard';
import { assertRouteRateLimit, hashRateKey } from '@/lib/route-rate-limit';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

const bodySchema = z
  .object({
    phone: z.string().trim().min(8).max(40),
    altPhone: z.string().trim().max(40),
  })
  .strict();

function json(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set('cache-control', 'private, no-store');
  return response;
}

/** POST /api/owner/leasing/:leaseId/tenant-phones — update tenant phones on the address book and account. */
export async function POST(
  request: Request,
  context: { params: Promise<{ leaseId: string }> },
) {
  if (!hasDatabaseUrl()) return json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  const { leaseId } = await context.params;
  if (!z.string().uuid().safeParse(leaseId).success) {
    return json({ error: { code: 'not_found' } }, { status: 404 });
  }
  try {
    const claims = await requireLiveSession(request, {
      requireCsrf: true,
      anyPermission: ['lease.update'],
    });
    const limited = assertRouteRateLimit({
      key: hashRateKey(['lease-tenant-phones', claims.sub]),
      limit: 30,
      windowMs: 60_000,
    });
    if (!limited.ok) return json({ error: { code: 'rate_limited' } }, { status: 429 });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: { code: 'invalid_body' } }, { status: 400 });
    return json(await updateLeaseTenantPhones(claims, leaseId, parsed.data));
  } catch (error) {
    if (error instanceof RouteGuardError) {
      const guarded = guardErrorResponse(error);
      return json(guarded.body, { status: guarded.status });
    }
    const code = clientSafeErrorCode(error, 'update_failed');
    if (code === 'update_failed') console.error('tenant phone update failed', error);
    const message =
      code === 'invalid_phone'
        ? {
            en: 'Enter a valid phone number of 8 to 15 digits. The additional number must be different.',
            ar: 'أدخل رقم هاتف صحيح من 8 إلى 15 رقماً، واجعل الرقم الإضافي مختلفاً عن الأساسي.',
          }
        : code === 'forbidden'
          ? { en: 'You cannot edit this tenant phone.', ar: 'لا يمكنك تعديل هاتف هذا المستأجر.' }
          : code === 'lease_not_renewable'
            ? { en: 'This lease cannot be renewed now.', ar: 'لا يمكن تجديد هذا العقد الآن.' }
            : null;
    return json(
      {
        error: {
          code,
          ...(message ? { message: message.en, messageAr: message.ar } : {}),
        },
      },
      { status: statusForSafeCode(code) },
    );
  }
}
