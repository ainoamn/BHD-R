import { NextResponse } from 'next/server';
import { accountingErrorResponse } from '@/lib/accounting-gl-http';
import { applyCollectionAction } from '@/lib/accounting-collection-action-neon';
import { parseNoteAttachments, storeNoteAttachments } from '@/lib/collection-event-neon';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Postpone, mark unpaid/unreceived, or log follow-up without settling the line. */
export async function POST(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const body = (await request.json().catch(() => null)) as {
      kind?: string;
      id?: string;
      action?: string;
      dueOn?: string;
      note?: string;
      attachments?: unknown;
    } | null;
    if ((body?.kind !== 'invoice' && body?.kind !== 'cheque') || !body.id || !body.action) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const attachments = await storeNoteAttachments(claims, parseNoteAttachments(body.attachments));
    const result = await applyCollectionAction(claims, {
      kind: body.kind,
      id: body.id,
      action: body.action,
      ...(body.dueOn ? { dueOn: body.dueOn } : {}),
      ...(body.note ? { note: body.note } : {}),
      ...(attachments.length ? { attachments } : {}),
    });
    return NextResponse.json(result);
  } catch (error) {
    return accountingErrorResponse(error, 'POST /api/owner/accounting/collection-action');
  }
}
