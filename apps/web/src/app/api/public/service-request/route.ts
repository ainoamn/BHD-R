import { NextResponse } from 'next/server';
import { loadLiveMarketplaceEntry } from '@/lib/marketplace-live';
import {
  createWorkspaceServiceRequest,
  type MarketplaceServiceKind,
} from '@/lib/marketplace-store-neon';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const KINDS = new Set<MarketplaceServiceKind>(['office', 'appraiser', 'insurer', 'valuation']);

export async function POST(request: Request) {
  const limited = assertRouteRateLimit({
    key: hashRateKey(['service-request', clientIp(request)]),
    limit: 8,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: { code: 'rate_limited' } },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSec) } },
    );
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
  if (String(body.website ?? '').trim()) {
    return NextResponse.json({ ok: true });
  }
  if (!KINDS.has(body.kind as MarketplaceServiceKind)) {
    return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
  }
  if (body.consent !== true) {
    return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
  }
  try {
    const entryId = typeof body.entryId === 'string' && body.entryId ? body.entryId : undefined;
    const entry = entryId ? await loadLiveMarketplaceEntry(entryId) : null;
    const serviceRequest = await createWorkspaceServiceRequest({
      organizationId: 'public',
      userId: 'public',
      kind: body.kind as MarketplaceServiceKind,
      ...(entryId ? { entryId } : {}),
      ...(entry?.organizationId ? { targetOrganizationId: entry.organizationId } : {}),
      fullName: String(body.fullName ?? ''),
      phone: String(body.phone ?? ''),
      email: String(body.email ?? ''),
      city: String(body.city ?? ''),
      notes: String(body.notes ?? ''),
    });
    return NextResponse.json({ ok: true, id: serviceRequest.id }, { status: 201 });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'invalid_input';
    return NextResponse.json({ error: { code } }, { status: 400 });
  }
}
