import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { rejectRenewalDocumentOnNeon } from '@/lib/lease-renewal-neon';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ contractId: string; code: string }> };

/** POST — management rejects one attachment and asks the tenant to upload it again. */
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

  const { contractId, code } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(contractId)) {
    return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as { note?: unknown } | null;
  const note = typeof body?.note === 'string' ? body.note : '';

  try {
    const result = await rejectRenewalDocumentOnNeon(claims, contractId, code, note);
    return NextResponse.json(result);
  } catch (error) {
    const mapped = clientSafeErrorCode(error, 'decision_failed');
    return NextResponse.json(
      {
        error: {
          code: mapped,
          message: mapped,
          messageAr:
            mapped === 'reason_required'
              ? 'اكتب سبب الرفض قبل إرسال الطلب.'
              : mapped === 'renewal_not_deliverable'
                ? 'لا يمكن رفض المستند في حالة الملحق الحالية.'
                : 'تعذّر رفض المستند.',
        },
      },
      { status: statusForSafeCode(mapped) },
    );
  }
}
