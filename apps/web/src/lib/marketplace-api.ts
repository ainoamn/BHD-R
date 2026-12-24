import { NextResponse } from 'next/server';
import { guardErrorResponse, requireLiveSession, RouteGuardError } from '@/lib/next-route-guard';
import type { SessionClaims } from '@bhd-r/authz';

export async function requireMarketplaceManager(request: Request): Promise<
  | { claims: SessionClaims; organizationId: string }
  | NextResponse
> {
  const claims = await requireLiveSession(request, {
    requireCsrf: true,
    anyPermission: ['property.create', 'property.update', 'property.read'],
  });
  if (!claims.organizationId) {
    return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
  }
  return { claims, organizationId: claims.organizationId };
}

export function marketplaceError(error: unknown) {
  if (error instanceof RouteGuardError) {
    const guarded = guardErrorResponse(error);
    return NextResponse.json(guarded.body, { status: guarded.status });
  }
  const code = error instanceof Error ? error.message : 'invalid_input';
  const status = code === 'not_found' ? 404 : code === 'forbidden' ? 403 : 400;
  return NextResponse.json({ error: { code } }, { status });
}
