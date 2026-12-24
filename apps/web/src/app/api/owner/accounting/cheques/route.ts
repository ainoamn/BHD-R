import { NextResponse } from 'next/server';
import { canManageAccounting, canReadAccounting } from '@/lib/accounting-gl-neon';
import { accountingErrorResponse } from '@/lib/accounting-gl-http';
import { parseChequeImportCsv } from '@/lib/accounting-ops';
import {
  applyChequeOperation,
  confirmChequeCollected,
  createManualAccountingCheque,
  depositChequeBatch,
  importAccountingCheques,
  listAccountingCheques,
  syncAccountingChequesFromContracts,
} from '@/lib/accounting-ops-neon';
import {
  parseNoteAttachments,
  recordChequeAttachments,
  storeNoteAttachments,
} from '@/lib/collection-event-neon';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/** GET tenant cheques with PDC register status, dates, and recent operations. */
export async function GET(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request);
    if (!canReadAccounting(claims)) {
      return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
    }
    const payload = await listAccountingCheques(claims);
    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return accountingErrorResponse(error, 'GET /api/owner/accounting/cheques');
  }
}

/**
 * POST { id, operation, occurredOn?, dueOn?, bounceReason?, notes?, bankChargeMinor? }
 * runs a strict register step, or CSV import { csv } / { rows }.
 * Legacy { confirmId } still maps to collect.
 */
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
      confirmId?: string;
      id?: string;
      operation?: string;
      occurredOn?: string;
      dueOn?: string;
      bounceReason?: string;
      notes?: string;
      bankChargeMinor?: string;
      collectAmountMinor?: string;
      holdUntil?: string;
      nextFollowUpOn?: string;
      replacementChequeNumber?: string;
      replacementBankName?: string;
      replacementAmountMinor?: string;
      replacementDueOn?: string;
      documentNumber?: string;
      debitAccountId?: string;
      creditAccountId?: string;
      attachments?: unknown;
      depositBatch?: {
        chequeIds: string[];
        occurredOn?: string;
        bankName?: string;
        bankAccountMemo?: string;
        notes?: string;
      };
      csv?: string;
      rows?: Array<{
        chequeNumber: string;
        bankName: string;
        amountMinor: string;
        currency?: string;
        dueOn: string;
        leaseId?: string;
        tenantPartyId?: string;
      }>;
    } | null;
    if (body && 'syncFromContracts' in body && body.syncFromContracts) {
      return NextResponse.json(await syncAccountingChequesFromContracts(claims));
    }
    const manual = (
      body as {
        manual?: {
          chequeNumber?: string;
          bankName?: string;
          amountMinor?: string;
          dueOn?: string;
          leaseId?: string;
          currency?: string;
          purpose?: string;
          notes?: string;
          received?: boolean;
          documentNumber?: string;
          debitAccountId?: string;
          creditAccountId?: string;
          attachments?: unknown;
        };
      } | null
    )?.manual;
    if (
      manual?.chequeNumber &&
      manual.bankName !== undefined &&
      manual.amountMinor &&
      manual.dueOn &&
      manual.leaseId
    ) {
      const attachments = await storeNoteAttachments(claims, parseNoteAttachments(manual.attachments));
      const created = await createManualAccountingCheque(claims, {
        chequeNumber: manual.chequeNumber,
        bankName: manual.bankName,
        amountMinor: manual.amountMinor,
        dueOn: manual.dueOn,
        leaseId: manual.leaseId,
        ...(manual.currency !== undefined ? { currency: manual.currency } : {}),
        ...(manual.purpose
          ? {
              purpose: manual.purpose as
                | 'rent'
                | 'vat'
                | 'deposit'
                | 'maintenance'
                | 'manual'
                | 'renewal',
            }
          : {}),
        ...(manual.notes !== undefined ? { notes: manual.notes } : {}),
        ...(manual.received !== undefined ? { received: manual.received } : {}),
        ...(manual.documentNumber !== undefined ? { documentNumber: manual.documentNumber } : {}),
        ...(manual.debitAccountId !== undefined ? { debitAccountId: manual.debitAccountId } : {}),
        ...(manual.creditAccountId !== undefined ? { creditAccountId: manual.creditAccountId } : {}),
      });
      await recordChequeAttachments(claims, created.id, attachments);
      return NextResponse.json(created, { status: 201 });
    }
    if (body?.depositBatch?.chequeIds?.length) {
      return NextResponse.json(
        await depositChequeBatch(claims, {
          chequeIds: body.depositBatch.chequeIds,
          ...(body.depositBatch.occurredOn !== undefined
            ? { occurredOn: body.depositBatch.occurredOn }
            : {}),
          ...(body.depositBatch.bankName !== undefined
            ? { bankName: body.depositBatch.bankName }
            : {}),
          ...(body.depositBatch.bankAccountMemo !== undefined
            ? { bankAccountMemo: body.depositBatch.bankAccountMemo }
            : {}),
          ...(body.depositBatch.notes !== undefined ? { notes: body.depositBatch.notes } : {}),
        }),
        { status: 201 },
      );
    }
    if (body?.id && body.operation) {
      const attachments = await storeNoteAttachments(claims, parseNoteAttachments(body.attachments));
      return NextResponse.json(
        await applyChequeOperation(claims, body.id, body.operation, {
          ...(attachments.length ? { attachments } : {}),
          ...(body.occurredOn !== undefined ? { occurredOn: body.occurredOn } : {}),
          ...(body.dueOn !== undefined ? { dueOn: body.dueOn } : {}),
          ...(body.bounceReason !== undefined ? { bounceReason: body.bounceReason } : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          ...(body.bankChargeMinor !== undefined
            ? { bankChargeMinor: body.bankChargeMinor }
            : {}),
          ...(body.collectAmountMinor !== undefined
            ? { collectAmountMinor: body.collectAmountMinor }
            : {}),
          ...(body.holdUntil !== undefined ? { holdUntil: body.holdUntil } : {}),
          ...(body.nextFollowUpOn !== undefined
            ? { nextFollowUpOn: body.nextFollowUpOn }
            : {}),
          ...(body.replacementChequeNumber !== undefined
            ? { replacementChequeNumber: body.replacementChequeNumber }
            : {}),
          ...(body.replacementBankName !== undefined
            ? { replacementBankName: body.replacementBankName }
            : {}),
          ...(body.replacementAmountMinor !== undefined
            ? { replacementAmountMinor: body.replacementAmountMinor }
            : {}),
          ...(body.replacementDueOn !== undefined
            ? { replacementDueOn: body.replacementDueOn }
            : {}),
          ...(typeof body.documentNumber === 'string' && body.documentNumber.trim()
            ? { documentNumber: body.documentNumber.trim() }
            : {}),
          ...(typeof body.debitAccountId === 'string' && body.debitAccountId.trim()
            ? { debitAccountId: body.debitAccountId.trim() }
            : {}),
          ...(typeof body.creditAccountId === 'string' && body.creditAccountId.trim()
            ? { creditAccountId: body.creditAccountId.trim() }
            : {}),
        }),
      );
    }
    if (body?.confirmId) {
      return NextResponse.json(await confirmChequeCollected(claims, body.confirmId));
    }
    const rows = body?.rows?.length
      ? body.rows
      : typeof body?.csv === 'string'
        ? parseChequeImportCsv(body.csv)
        : [];
    if (!rows.length) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const result = await importAccountingCheques(claims, rows);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return accountingErrorResponse(error, 'POST /api/owner/accounting/cheques');
  }
}
