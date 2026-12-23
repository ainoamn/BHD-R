import { NextResponse } from 'next/server';
import { canPostAccounting, canReadAccounting } from '@/lib/accounting-gl-neon';
import { returnChequeMatchToAdmin } from '@/lib/cheque-match-return-neon';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** POST — accountant returns a mismatched renewal cheque to management with a note. */
export async function POST(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ message: 'Database unavailable' }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    if (!claims || !claims.organizationId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (!canReadAccounting(claims) || !canPostAccounting(claims)) {
      return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
    }
    const body = (await request.json().catch(() => ({}))) as { chequeId?: string; note?: string };
    const chequeId = body.chequeId?.trim();
    if (!chequeId) return NextResponse.json({ message: 'Missing chequeId' }, { status: 400 });
    const result = await returnChequeMatchToAdmin(claims, chequeId, body.note ?? '');
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Return failed';
    const status = message === 'reason_required' ? 400 : message === 'forbidden' ? 403 : message === 'not_found' ? 404 : 400;
    return NextResponse.json(
      {
        message:
          message === 'reason_required'
            ? 'اكتب ملاحظة الإرجاع قبل إرسال الطلب إلى الإدارة.'
            : message === 'renewal_not_deliverable'
              ? 'هذا الشيك أُعيد إلى الإدارة مسبقاً وبانتظار قرارها.'
              : message,
      },
      { status },
    );
  }
}
