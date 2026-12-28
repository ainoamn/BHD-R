import 'server-only';
import { NextResponse } from 'next/server';
import type { SessionClaims } from '@bhd-r/authz';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';
import { MAINTENANCE_ERRORS } from '@/lib/maintenance-workflow-shared';

export async function maintenanceHttp(
  request: Request,
  side: 'staff' | 'tenant',
  work: (claims: SessionClaims) => Promise<unknown>,
): Promise<Response> {
  if (!hasDatabaseUrl())
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  const mutation = request.method !== 'GET';
  let claims: SessionClaims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: mutation });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  try {
    if (mutation) {
      if (side === 'tenant') {
        const { tenantCorrectionBlock } = await import('@/lib/tenant-correction-lock-neon');
        const blocked = await tenantCorrectionBlock(claims.sub);
        if (blocked) return blocked;
      }
      const translation = /\/maintenance-workflow\/[^/]+\/translate\/?$/.test(
        new URL(request.url).pathname,
      );
      const tracking = /\/maintenance-workflow\/[^/]+\/tracking\/?$/.test(
        new URL(request.url).pathname,
      );
      const limited = assertRouteRateLimit({
        key: hashRateKey([
          tracking
            ? 'maintenance-tracking'
            : translation
              ? 'maintenance-translation'
              : 'maintenance-workflow',
          claims.sub,
          clientIp(request),
        ]),
        limit: translation || tracking ? 120 : 60,
        windowMs: 60_000,
      });
      if (!limited.ok) throw new Error('rate_limited');
      const length = Number(request.headers.get('content-length') ?? 0);
      if (length > 4_400_000) throw new Error('mw_photo');
    }
    const result = await work(claims);
    if (result instanceof Response) return result;
    return NextResponse.json(result, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    const known =
      Object.prototype.hasOwnProperty.call(MAINTENANCE_ERRORS, code) ||
      ['maintenance_cancel_paid', 'tenant_request_closed', 'tenant_request_invalid'].includes(code);
    if (!known) console.error('maintenance workflow', error);
    const status =
      code === 'forbidden'
        ? 403
        : code === 'mw_not_found'
          ? 404
          : code === 'rate_limited'
            ? 429
            : ['mw_state', 'mw_conflict', 'mw_task_exists', 'mw_rated'].includes(code)
              ? 409
                : code === 'mw_translation_failed'
                ? 503
                : known
                ? 400
                : 500;
    return NextResponse.json(
      { error: { code: known ? code : 'update_failed' } },
      { status, headers: { 'cache-control': 'private, no-store' } },
    );
  }
}

export async function maintenanceBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > 4_400_000) throw new Error('mw_photo');
  try {
    const value: unknown = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value))
      return value as Record<string, unknown>;
  } catch {
    /* Invalid JSON is reported below. */
  }
  throw new Error('mw_invalid');
}
