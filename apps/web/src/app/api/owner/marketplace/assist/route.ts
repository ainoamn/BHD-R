import { NextResponse } from 'next/server';
import { marketplaceError, requireMarketplaceManager } from '@/lib/marketplace-api';
import {
  draftMarketplaceCopy,
  translateMarketplaceText,
  type MarketplaceCopyKind,
} from '@/lib/marketplace-copy-ai';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const KINDS = new Set<MarketplaceCopyKind>(['auction', 'project', 'service']);

export async function POST(request: Request) {
  try {
    const auth = await requireMarketplaceManager(request);
    if (auth instanceof NextResponse) return auth;
    const limited = assertRouteRateLimit({
      key: hashRateKey(['marketplace-assist', auth.claims.sub, clientIp(request)]),
      limit: 30,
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
    const oidcToken = request.headers.get('x-vercel-oidc-token');
    if (body.action === 'translate') {
      const text = String(body.text ?? '').trim();
      const target = body.target === 'en' ? 'en' : body.target === 'ar' ? 'ar' : null;
      if (!text || !target || text.length > 2000) {
        return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
      }
      const result = await translateMarketplaceText(oidcToken, text, target);
      return NextResponse.json(result);
    }
    if (body.action === 'draft') {
      const kind = KINDS.has(body.kind as MarketplaceCopyKind)
        ? (body.kind as MarketplaceCopyKind)
        : 'auction';
      const draft = await draftMarketplaceCopy(oidcToken, {
        kind,
        title: String(body.title ?? ''),
        location: String(body.location ?? ''),
        facts: String(body.facts ?? ''),
        locale: body.locale === 'en' ? 'en' : 'ar',
      });
      return NextResponse.json(draft);
    }
    return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
  } catch (error) {
    return marketplaceError(error);
  }
}
