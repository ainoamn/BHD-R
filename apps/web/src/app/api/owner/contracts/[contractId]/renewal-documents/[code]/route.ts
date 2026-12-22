import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { readRenewalDocumentOnNeon } from '@/lib/lease-renewal-neon';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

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
