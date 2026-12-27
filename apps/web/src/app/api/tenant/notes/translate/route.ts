import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { SessionClaims } from '@bhd-r/authz';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { NOTE_TRANSLATE_MAX } from '@/lib/note-translation';
import { translateRequestDescription } from '@/lib/request-description-translate';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const bodySchema = z
  .object({
    text: z.string().trim().min(1).max(NOTE_TRANSLATE_MAX),
    target: z.enum(['ar', 'en']),
  })
  .strict();

/** POST AI translation for notes written in the tenant portal (requests to the landlord). */
export async function POST(request: Request) {
  let claims: SessionClaims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: true });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }

  const limited = assertRouteRateLimit({
    key: hashRateKey(['tenant-note-translate', claims.sub, clientIp(request)]),
    limit: 90,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: { code: 'rate_limited' } },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSec) } },
    );
  }

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: { code: 'invalid_body' } }, { status: 400 });
  }

  try {
    const result = await translateRequestDescription(
      { oidcToken: request.headers.get('x-vercel-oidc-token') },
      body,
      claims.sub,
    );
    return NextResponse.json(result);
  } catch (error) {
    const code = clientSafeErrorCode(error, 'ai_failed');
    return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code) });
  }
}
