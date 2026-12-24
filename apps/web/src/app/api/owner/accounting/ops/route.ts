import { NextResponse } from 'next/server';
import { canManageAccounting } from '@/lib/accounting-gl-neon';
import { accountingErrorResponse } from '@/lib/accounting-gl-http';
import { createOpsEntry, type OpsEntryKind } from '@/lib/accounting-ops-neon';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';
import {
  parseNoteAttachments,
  recordJournalAttachments,
  storeNoteAttachments,
} from '@/lib/collection-event-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const KINDS = new Set<OpsEntryKind>(['income', 'purchase', 'sale']);

/** POST income / purchase / sale → balanced journal with optional property/unit. */
export async function POST(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    if (!canManageAccounting(claims)) {
      return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
    }
    const body = (await request.json().catch(() => null)) as {
      kind?: string;
      description?: string;
      amountMinor?: string;
      currency?: string;
      occurredOn?: string;
      method?: string;
      propertyId?: string;
      unitId?: string;
      partyId?: string;
      documentNumber?: string;
      debitAccountId?: string;
      creditAccountId?: string;
      lines?: Array<{ description?: string; amountMinor?: string; accountId?: string; memo?: string }>;
      attachments?: unknown;
    } | null;
    const rawLines = Array.isArray(body?.lines) ? body.lines : [];
    if (rawLines.length > 20) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const lines = rawLines.map((line) => {
      const accountId = typeof line.accountId === 'string' ? line.accountId.trim() : '';
      const amountMinor = typeof line.amountMinor === 'string' ? line.amountMinor.trim() : '';
      const memo =
        (typeof line.memo === 'string' ? line.memo : typeof line.description === 'string' ? line.description : '')
          .trim()
          .slice(0, 500);
      return { accountId, amountMinor, memo };
    });
    if (lines.some((line) => !line.accountId || !/^[1-9]\d*$/.test(line.amountMinor))) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const splitLines = lines.map((line) => ({
      accountId: line.accountId,
      amountMinor: line.amountMinor,
      ...(line.memo ? { memo: line.memo } : {}),
    }));
    const description =
      body?.description?.trim() ||
      splitLines.map((line) => line.memo).filter(Boolean).join('، ');
    const amountMinor =
      splitLines.length
        ? splitLines.reduce((sum, line) => sum + BigInt(line.amountMinor), 0n).toString()
        : body?.amountMinor || '';
    if (
      !body?.kind ||
      !KINDS.has(body.kind as OpsEntryKind) ||
      !description ||
      !amountMinor ||
      !body.occurredOn
    ) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const attachments = await storeNoteAttachments(claims, parseNoteAttachments(body.attachments));
    const result = await createOpsEntry(claims, {
      kind: body.kind as OpsEntryKind,
      description,
      amountMinor,
      occurredOn: body.occurredOn,
      ...(body.currency ? { currency: body.currency } : {}),
      ...(body.method ? { method: body.method } : {}),
      ...(body.propertyId ? { propertyId: body.propertyId } : {}),
      ...(body.unitId ? { unitId: body.unitId } : {}),
      ...(body.partyId ? { partyId: body.partyId } : {}),
      ...(body.documentNumber ? { documentNumber: body.documentNumber } : {}),
      ...(body.debitAccountId ? { debitAccountId: body.debitAccountId } : {}),
      ...(body.creditAccountId ? { creditAccountId: body.creditAccountId } : {}),
      ...(splitLines.length ? { lines: splitLines } : {}),
    });
    await recordJournalAttachments(claims, result.journal.id, attachments);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return accountingErrorResponse(error, 'POST /api/owner/accounting/ops');
  }
}
