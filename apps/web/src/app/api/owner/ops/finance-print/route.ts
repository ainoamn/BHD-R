import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';
import { isOpsFinancePrintSection } from '@/lib/ops-finance-print';
import { loadOpsFinancePrintDoc } from '@/lib/ops-finance-print-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 25;

/** GET /api/owner/ops/finance-print?section=&id=&locale= — sealed letterheaded ops voucher JSON. */
export async function GET(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request);
    const url = new URL(request.url);
    const sectionRaw = url.searchParams.get('section') ?? '';
    const id = url.searchParams.get('id')?.trim() ?? '';
    const locale = url.searchParams.get('locale') === 'en' ? 'en' : 'ar';
    if (!isOpsFinancePrintSection(sectionRaw) || !id) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const doc = await loadOpsFinancePrintDoc(claims, {
      section: sectionRaw,
      id,
      locale,
    });
    return NextResponse.json(
      { doc },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'failed';
    if (message === 'forbidden') {
      return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
    }
    if (message === 'not_found') {
      return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
    }
    console.error('GET /api/owner/ops/finance-print', error);
    return NextResponse.json({ error: { code: 'failed', message } }, { status: 500 });
  }
}
