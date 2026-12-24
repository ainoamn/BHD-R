import { NextResponse } from 'next/server';
import { canReadAccounting, listLedgerAccounts } from '@/lib/accounting-gl-neon';
import { receiptAccountsForSourceInTx } from '@/lib/accounting-dimension-accounts-neon';
import { requireLiveSession } from '@/lib/next-route-guard';
import { withinViewerTenant } from '@/lib/portal-ops-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const claims = await requireLiveSession(request);
    if (!claims?.organizationId || !canReadAccounting(claims)) {
      return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
    }
    const params = new URL(request.url).searchParams;
    const kind = params.get('kind');
    const id = params.get('id')?.trim();
    if ((kind !== 'invoice' && kind !== 'cheque') || !id) {
      return NextResponse.json({ message: 'Invalid receipt account request' }, { status: 400 });
    }
    const pair = await withinViewerTenant(claims, (tx) =>
      receiptAccountsForSourceInTx(tx, claims.organizationId!, kind, id),
    );
    const accounts = await listLedgerAccounts(claims);
    return NextResponse.json({ ...pair, accounts });
  } catch (err) {
    const code = err instanceof Error ? err.message : '';
    if (code === 'not_found') {
      return NextResponse.json({ message: 'السجل غير موجود' }, { status: 404 });
    }
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to open receipt accounts' },
      { status: 500 },
    );
  }
}
