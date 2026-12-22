import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { requestRenewalDocumentOnNeon } from '@/lib/lease-renewal-neon';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ contractId: string }> };

/** POST — management asks the tenant for one extra renewal document. */
export async function POST(request: Request, context: RouteContext) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  let claims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: true });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }

  const { contractId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(contractId)) {
    return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as {
    labelAr?: unknown;
    labelEn?: unknown;
  } | null;

  try {
    const result = await requestRenewalDocumentOnNeon(claims, contractId, {
      labelAr: typeof body?.labelAr === 'string' ? body.labelAr : '',
      labelEn: typeof body?.labelEn === 'string' ? body.labelEn : undefined,
    });
    return NextResponse.json(result);
  } catch (error) {
    const mapped = clientSafeErrorCode(error, 'decision_failed');
    return NextResponse.json(
      {
        error: {
          code: mapped,
          message: mapped,
          messageAr:
            mapped === 'validation_failed'
              ? 'اكتب اسماً واضحاً للمستند الإضافي.'
              : mapped === 'renewal_not_deliverable'
                ? 'لا يمكن طلب مستند إضافي بعد إغلاق مراجعة المستندات.'
                : 'تعذّر طلب المستند الإضافي.',
        },
      },
      { status: statusForSafeCode(mapped) },
    );
  }
}
