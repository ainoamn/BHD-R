import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import {
  readReservationFileForStaff,
  replaceReservationFileForStaff,
} from '@/lib/lease-reservation-lifecycle-neon';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { readClaims } from '@/lib/portal-ops-data';
import { assertRouteRateLimitAsync, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const FILE =
  /^(?:signature|id-front|id-back|selfie|contract-signature|party-civil-id|party-passport|party-cr|doc-[a-z0-9_]{2,40}|cheque-[a-z0-9_.-]{2,80}|handover-recipient|handover-[0-5]|defect-[0-5])$/;

/**
 * GET /api/owner/bookings/:reservationId/files/:file
 * E-signature captures (signature, ID front/back, selfie), the tenant's contract signature,
 * and documents the customer sent (`doc-<code>`) for a website rent / purchase booking.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ reservationId: string; file: string }> },
) {
  const { reservationId, file } = await context.params;
  if (!hasDatabaseUrl() || !FILE.test(file)) {
    return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
  }
  const claims = await readClaims();
  if (!claims) return NextResponse.json({ error: { code: 'unauthorized' } }, { status: 401 });

  try {
    const found = await readReservationFileForStaff(claims, reservationId, file);
    if (!found) return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
    const extension = found.mimeType === 'application/pdf' ? 'pdf' : found.mimeType.split('/')[1];
    const safeName = `${file}.${extension}`;
    return new NextResponse(new Uint8Array(found.bytes), {
      headers: {
        'Content-Type': found.mimeType,
        'Content-Length': String(found.bytes.length),
        // Short private cache: thumbs re-hit the same URL while the owner reviews the package.
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="${safeName}"`,
        'Content-Security-Policy':
          "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
      },
    });
  } catch (error) {
    console.error('GET /api/owner/bookings/files failed', error);
    return NextResponse.json({ error: { code: 'load_failed' } }, { status: 500 });
  }
}

/** POST multipart file — staff with document.replace edits or replaces a booking photo. */
export async function POST(
  request: Request,
  context: { params: Promise<{ reservationId: string; file: string }> },
) {
  const { reservationId, file } = await context.params;
  if (!hasDatabaseUrl() || !FILE.test(file)) {
    return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
  }
  let claims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: true });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  const limited = await assertRouteRateLimitAsync({
    key: hashRateKey(['booking-file-replace', claims.sub, reservationId, clientIp(request)]),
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
  const upload = form?.get('file');
  if (!(upload instanceof File)) {
    return NextResponse.json({ error: { code: 'validation_failed' } }, { status: 400 });
  }
  try {
    const bytes = Buffer.from(await upload.arrayBuffer());
    const result = await replaceReservationFileForStaff(claims, reservationId, file, {
      fileName: upload.name || file,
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
              : mapped === 'invalid_file'
                ? 'الملف غير صالح — استخدم صورة أو PDF بحجم مناسب.'
                : 'تعذّر استبدال الملف.',
        },
      },
      { status: statusForSafeCode(mapped) },
    );
  }
}
