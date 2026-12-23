import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { readRenewalDocumentOnNeon, replaceRenewalDocumentOnNeon } from '@/lib/lease-renewal-neon';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimitAsync, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type RouteContext = { params: Promise<{ contractId: string; code: string }> };

/** GET — staff views one uploaded renewal document or cheque photo. */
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

  const { contractId, code } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(contractId)) {
    return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
  }

  try {
    const file = await readRenewalDocumentOnNeon(claims, contractId, code);
    return new NextResponse(new Uint8Array(file.bytes), {
      headers: {
        'content-type': file.contentType,
        'content-disposition': `inline; filename="${file.fileName.replace(/"/g, '')}"`,
        'cache-control': 'private, no-store',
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

/** POST multipart file — staff with document.replace edits or replaces the uploaded photo. */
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

  const limited = await assertRouteRateLimitAsync({
    key: hashRateKey(['renewal-doc-replace', claims.sub, contractId, clientIp(request)]),
    limit: 20,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: { code: 'rate_limited' } },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSec) } },
    );
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: { code: 'validation_failed' } }, { status: 400 });
  }

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const result = await replaceRenewalDocumentOnNeon(claims, contractId, {
      code,
      fileName: file.name || code,
      bytes,
    });
    return NextResponse.json(result);
  } catch (error) {
    const mapped = clientSafeErrorCode(error, 'upload_failed');
    return NextResponse.json(
      {
        error: {
          code: mapped,
          message: mapped,
          messageAr:
            mapped === 'forbidden'
              ? 'لا تملك صلاحية تعديل الصورة وإعادة رفعها.'
              : mapped === 'renewal_document_invalid'
                ? 'الملف غير صالح — استخدم صورة أو PDF بحجم مناسب.'
                : mapped === 'renewal_document_storage'
                  ? 'تعذّر حفظ الملف الآن — أعد المحاولة لاحقاً.'
                  : 'تعذّر استبدال الملف.',
        },
      },
      { status: statusForSafeCode(mapped) },
    );
  }
}
