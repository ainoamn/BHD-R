import { NextResponse } from 'next/server';
import {
  canManageAccounting,
  canReadAccounting,
  getJournal,
  updateJournalDocumentNumber,
} from '@/lib/accounting-gl-neon';
import { accountingErrorResponse } from '@/lib/accounting-gl-http';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request);
    if (!canReadAccounting(claims)) {
      return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
    }
    const { id } = await params;
    return NextResponse.json(
      { journal: await getJournal(claims, id) },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return accountingErrorResponse(error, 'GET /api/owner/accounting/journals/[id]');
  }
}

export async function PATCH(request: Request, { params }: Params) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    if (!canManageAccounting(claims)) {
      return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
    }
    const { id } = await params;
    const body = (await request.json().catch(() => null)) as { documentNumber?: string | null } | null;
    if (!body || !('documentNumber' in body)) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    return NextResponse.json({
      journal: await updateJournalDocumentNumber(claims, id, body.documentNumber ?? null),
    });
  } catch (error) {
    return accountingErrorResponse(error, 'PATCH /api/owner/accounting/journals/[id]');
  }
}
