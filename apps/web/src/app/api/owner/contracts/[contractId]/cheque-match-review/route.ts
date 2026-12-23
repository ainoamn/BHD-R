import { NextResponse } from 'next/server';
import { and, eq, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import { contracts } from '@bhd-r/db';
import { readChequeMatchCase } from '@/lib/cheque-match-return';
import { reviewReturnedChequeMatch } from '@/lib/cheque-match-return-neon';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { withinViewerTenant } from '@/lib/portal-ops-data';
import { loadRenewalDocumentBytes } from '@/lib/renewal-cheque-photo-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ contractId: string }> };

function canAdminReview(claims: SessionClaims): boolean {
  return hasPermission(claims, 'lease.update') || hasPermission(claims, 'contract.sign');
}

/** GET — staff views the returned cheque photo without loading the full contract snapshot. */
export async function GET(request: Request, context: RouteContext) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  let claims;
  try {
    claims = await requireLiveSession(request);
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  const orgId = claims.organizationId;
  if (!orgId || !canAdminReview(claims)) {
    return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
  }
  const { contractId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(contractId)) {
    return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
  }
  try {
    const photo = await withinViewerTenant(claims, async (tx) => {
      const [contract] = await tx
        .select({
          payloadSnapshot: sql<unknown>`jsonb_build_object('chequeMatch', ${contracts.payloadSnapshot}->'chequeMatch')`,
        })
        .from(contracts)
        .where(and(eq(contracts.id, contractId), eq(contracts.organizationId, orgId), eq(contracts.kind, 'renewal')))
        .limit(1);
      const chequeMatch = readChequeMatchCase(contract?.payloadSnapshot);
      if (!chequeMatch?.photoCode) return null;
      return loadRenewalDocumentBytes(tx, orgId, contractId, chequeMatch.photoCode);
    });
    if (!photo?.bytes) {
      return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(photo.bytes), {
      headers: {
        'content-type': photo.contentType,
        'content-disposition': `inline; filename="${photo.fileName.replace(/"/g, '')}"`,
        'cache-control': 'private, max-age=120',
      },
    });
  } catch (error) {
    const mapped = clientSafeErrorCode(error, 'not_found');
    return NextResponse.json(
      { error: { code: mapped, message: mapped } },
      { status: statusForSafeCode(mapped) },
    );
  }
}

/** POST — management returns a cheque match to the accountant or to the tenant. */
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
  const body = (await request.json().catch(() => null)) as
    | { action?: unknown; note?: unknown }
    | null;
  const action = body?.action === 'return_to_tenant' ? 'return_to_tenant' : body?.action === 'return_to_accountant' ? 'return_to_accountant' : null;
  const note = typeof body?.note === 'string' ? body.note : '';
  if (!action) {
    return NextResponse.json({ error: { code: 'validation_failed' } }, { status: 400 });
  }

  try {
    const result = await reviewReturnedChequeMatch(claims, contractId, { action, note });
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
              ? 'اكتب ملاحظة الإدارة قبل الإرجاع.'
              : 'تعذّر إرجاع الشيك.',
        },
      },
      { status: statusForSafeCode(mapped) },
    );
  }
}
