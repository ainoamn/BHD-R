import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { cheques, invoices } from '@bhd-r/db';
import { canPostAccounting, canReadAccounting, syncOperationalGl } from '@/lib/accounting-gl-neon';
import { applyChequeOperationInTx } from '@/lib/accounting-ops-neon';
import {
  loadReceiptVoucherAccounts,
  markInvoicePaidFromVoucher,
  parseReceiptVoucher,
  postInvoiceReceiptVoucherInTx,
} from '@/lib/accounting-receipt-voucher-neon';
import {
  parseNoteAttachments,
  recordCollectionEvent,
  storeNoteAttachments,
} from '@/lib/collection-event-neon';
import { requireLiveSession } from '@/lib/next-route-guard';
import { withinViewerTenant } from '@/lib/portal-ops-data';
import { markChequeMatchMatched } from '@/lib/cheque-match-return-neon';
import { chequeHasMatchImage, loadChequeMatchPhoto } from '@/lib/renewal-cheque-photo-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

const VOUCHER_ERRORS: Record<string, { status: number; message: string }> = {
  invalid_accounts: { status: 400, message: 'اختر حساباً مديناً وحساباً دائناً مختلفين' },
  invalid_date: { status: 400, message: 'تاريخ سند القبض غير صالح' },
  invalid_input: { status: 400, message: 'لا يمكن اعتماد هذا الاستلام' },
  account_missing: { status: 400, message: 'أحد الحسابات غير موجود أو غير نشط في دليل الحسابات' },
  period_locked: { status: 409, message: 'الفترة المالية مقفلة — لا يمكن ترحيل سند القبض' },
  unbalanced: { status: 409, message: 'قيد سند القبض غير متوازن' },
  invalid_transition: { status: 409, message: 'حالة الشيك لا تسمح باعتماد الاستلام' },
  not_found: { status: 404, message: 'السجل غير موجود' },
  forbidden: { status: 403, message: 'ليست لديك صلاحية ترحيل سند القبض' },
};

function approvalError(err: unknown) {
  const code = err instanceof Error ? err.message : '';
  const known = VOUCHER_ERRORS[code] ?? (code.startsWith('account_missing') ? VOUCHER_ERRORS.account_missing : null);
  if (known) return NextResponse.json({ message: known.message }, { status: known.status });
  return NextResponse.json(
    { message: err instanceof Error ? err.message : 'Approval failed' },
    { status: 500 },
  );
}

export async function GET(request: Request) {
  try {
    const claims = await requireLiveSession(request);
    if (!claims || !claims.organizationId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (!canReadAccounting(claims)) {
      return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
    }
    const orgId = claims.organizationId;
    const params = new URL(request.url).searchParams;
    const chequeId = params.get('chequeId')?.trim();
    if (!chequeId) {
      return NextResponse.json({ message: 'Missing chequeId' }, { status: 400 });
    }

    if (params.get('view') === 'image') {
      const photo = await withinViewerTenant(claims, (tx) =>
        loadChequeMatchPhoto(tx, orgId, chequeId, { withBytes: true }),
      );
      if (!photo?.bytes) {
        return NextResponse.json({ message: 'Cheque image not found' }, { status: 404 });
      }
      return new NextResponse(new Uint8Array(photo.bytes), {
        headers: {
          'content-type': photo.contentType,
          'content-disposition': `inline; filename="${photo.fileName.replace(/"/g, '')}"`,
          'cache-control': 'private, max-age=120',
        },
      });
    }

    const row = await withinViewerTenant(claims, async (tx) => {
      const [chq] = await tx
        .select({
          id: cheques.id,
          leaseId: cheques.leaseId,
          chequeNumber: cheques.chequeNumber,
          bankName: cheques.bankName,
          amountMinor: cheques.amountMinor,
          currency: cheques.currency,
          dueOn: cheques.dueOn,
          reviewStatus: cheques.reviewStatus,
          reviewNotes: cheques.reviewNotes,
          internalRef: cheques.internalRef,
          purpose: cheques.purpose,
          attachmentMediaId: cheques.attachmentMediaId,
        })
        .from(cheques)
        .where(and(eq(cheques.id, chequeId), eq(cheques.organizationId, orgId)))
        .limit(1);

      if (!chq) return null;
      const photo = await loadChequeMatchPhoto(tx, orgId, chq.id);
      return {
        id: chq.id,
        chequeNumber: chq.chequeNumber,
        bankName: chq.bankName,
        amountMinor: chq.amountMinor.toString(),
        currency: chq.currency,
        dueOn: chq.dueOn,
        reviewStatus: chq.reviewStatus,
        reviewNotes: chq.reviewNotes,
        internalRef: chq.internalRef,
        purpose: chq.purpose,
        imageUrl: photo?.imageUrl ?? null,
        imageContentType: photo?.contentType ?? null,
      };
    });

    if (!row) {
      return NextResponse.json({ message: 'Cheque not found' }, { status: 404 });
    }
    return NextResponse.json(row);
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load cheque' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const claims = await requireLiveSession(request);
    if (!claims || !claims.organizationId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (!canReadAccounting(claims) || !canPostAccounting(claims)) {
      return NextResponse.json({ message: 'ليست لديك صلاحية ترحيل سند القبض' }, { status: 403 });
    }
    const orgId = claims.organizationId;

    const body = (await request.json().catch(() => ({}))) as {
      kind?: 'invoice' | 'cheque';
      id?: string;
      note?: string;
      attachments?: unknown;
      debitAccountId?: string;
      creditAccountId?: string;
      occurredOn?: string;
      documentNumber?: string;
    };

    const kind = body.kind;
    const id = body.id?.trim();
    const note = body.note?.trim() || null;
    const attachments = await storeNoteAttachments(claims, parseNoteAttachments(body.attachments));
    const voucher = parseReceiptVoucher(body);

    if (!id || (kind !== 'invoice' && kind !== 'cheque')) {
      return NextResponse.json({ message: 'Invalid approval payload' }, { status: 400 });
    }

    const result = await withinViewerTenant(claims, async (tx) => {
      const accounts = await loadReceiptVoucherAccounts(tx, orgId, voucher);

      if (kind === 'cheque') {
        const [existing] = await tx
          .select({
            id: cheques.id,
            leaseId: cheques.leaseId,
            chequeNumber: cheques.chequeNumber,
            dueOn: cheques.dueOn,
            amountMinor: cheques.amountMinor,
            purpose: cheques.purpose,
            reviewStatus: cheques.reviewStatus,
            reviewNotes: cheques.reviewNotes,
            attachmentMediaId: cheques.attachmentMediaId,
          })
          .from(cheques)
          .where(and(eq(cheques.id, id), eq(cheques.organizationId, orgId)))
          .limit(1);

        if (!existing) {
          return { status: 404 as const, payload: { message: 'Cheque not found' } };
        }
        if (existing.reviewStatus !== 'pending') {
          return { status: 409 as const, payload: { message: 'هذا الشيك مستلم مسبقاً' } };
        }
        if (!(await chequeHasMatchImage(tx, orgId, existing))) {
          return {
            status: 400 as const,
            payload: { message: 'Cheque image must be uploaded by tenant before approval' },
          };
        }

        const received = await applyChequeOperationInTx(tx, claims, id, 'receive', {
          occurredOn: voucher.occurredOn,
          ...(note ? { notes: note } : {}),
          debitAccountId: accounts.debit.id,
          creditAccountId: accounts.credit.id,
          attachments,
          ...(body.documentNumber?.trim() ? { documentNumber: body.documentNumber.trim() } : {}),
        });
        await markChequeMatchMatched(tx, orgId, existing);

        return {
          status: 200 as const,
          payload: {
            ok: true,
            kind: 'cheque',
            id,
            reviewStatus: 'in_hand',
            journalId: received.journalId ?? null,
            occurredOn: voucher.occurredOn,
            debitAccountId: accounts.debit.id,
            creditAccountId: accounts.credit.id,
          },
        };
      }

      const [inv] = await tx
        .select({
          id: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          currency: invoices.currency,
          minorUnit: invoices.minorUnit,
          totalMinor: invoices.totalMinor,
          paidMinor: invoices.paidMinor,
          status: invoices.status,
        })
        .from(invoices)
        .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)))
        .limit(1);

      if (!inv) {
        return { status: 404 as const, payload: { message: 'Invoice not found' } };
      }

      const paid = await markInvoicePaidFromVoucher(tx, {
        organizationId: orgId,
        invoice: inv,
        voucher,
        debitCode: accounts.debit.code,
      });
      const journal = await postInvoiceReceiptVoucherInTx(tx, {
        organizationId: orgId,
        actorUserId: claims.sub,
        invoiceId: inv.id,
        paymentId: paid.paymentId,
        amountMinor: paid.amountMinor,
        currency: inv.currency,
        voucher,
        accounts,
        note,
        documentNumber: body.documentNumber?.trim() || inv.invoiceNumber,
      });

      await recordCollectionEvent(tx, claims, {
        resourceType: 'invoice',
        resourceId: inv.id,
        eventType: 'collection.received',
        note,
        toStatus: 'paid',
        metadata: {
          ...(attachments.length ? { attachments } : {}),
          paymentId: paid.paymentId,
          journalId: journal.journalId,
          journalReference: journal.reference,
          occurredOn: voucher.occurredOn,
          debitAccountId: accounts.debit.id,
          debitAccountCode: accounts.debit.code,
          creditAccountId: accounts.credit.id,
          creditAccountCode: accounts.credit.code,
        },
      });

      return {
        status: 200 as const,
        payload: {
          ok: true,
          kind: 'invoice',
          id,
          status: 'paid',
          journalId: journal.journalId,
          journalReference: journal.reference,
        },
      };
    });

    if (kind === 'invoice' && result.status === 200) {
      await syncOperationalGl(claims).catch(() => undefined);
    }

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    return approvalError(err);
  }
}
