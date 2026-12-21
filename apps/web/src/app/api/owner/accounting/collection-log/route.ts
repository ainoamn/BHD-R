import { NextResponse } from 'next/server';
import { accountingErrorResponse } from '@/lib/accounting-gl-http';
import { loadCollectionLogForViewer } from '@/lib/collection-event-neon';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Dated collection trail for a contract, invoice, or cheque. */
export async function GET(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request);
    const url = new URL(request.url);
    const kind = url.searchParams.get('kind');
    const id = url.searchParams.get('id')?.trim() ?? '';
    if ((kind !== 'contract' && kind !== 'invoice' && kind !== 'cheque') || !id) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const log = await loadCollectionLogForViewer(claims, {
      ...(kind === 'contract' ? { contractId: id } : {}),
      ...(kind === 'invoice' ? { invoiceId: id } : {}),
      ...(kind === 'cheque' ? { chequeId: id } : {}),
    });
    return NextResponse.json(log, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return accountingErrorResponse(error, 'GET /api/owner/accounting/collection-log');
  }
}
