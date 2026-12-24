import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { invoices, leases, ledgerAccounts, payments, units } from '@bhd-r/db';
import {
  ensureAccountCodeMap,
  fail,
  postSourceDocumentInTx,
  type GlTx,
} from '@/lib/accounting-gl-neon';
import { postingSelectedAccounts, type PostingDimensions } from '@/lib/accounting-posting';
import { muscatToday } from '@/lib/contract-list-facets';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ReceiptVoucherInput = {
  debitAccountId: string;
  creditAccountId: string;
  occurredOn: string;
};

export type ReceiptAccount = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
};

export function parseReceiptVoucher(body: {
  debitAccountId?: string;
  creditAccountId?: string;
  occurredOn?: string;
}): ReceiptVoucherInput {
  const debitAccountId = body.debitAccountId?.trim() ?? '';
  const creditAccountId = body.creditAccountId?.trim() ?? '';
  const occurredOn = body.occurredOn?.trim() ?? '';
  if (!UUID.test(debitAccountId) || !UUID.test(creditAccountId) || debitAccountId === creditAccountId) {
    fail('invalid_accounts');
  }
  if (!ISO_DATE.test(occurredOn) || occurredOn > muscatToday()) fail('invalid_date');
  return { debitAccountId, creditAccountId, occurredOn };
}

export function muscatNoon(occurredOn: string): Date {
  return new Date(`${occurredOn}T12:00:00+04:00`);
}

export function paymentMethodFromDebitCode(code: string): 'cash' | 'bank_transfer' | 'cheque' {
  if (code === '1000' || code.startsWith('1000-')) return 'cash';
  if (code === '1140' || code === '1150' || code.startsWith('1140-') || code.startsWith('1150-')) {
    return 'cheque';
  }
  return 'bank_transfer';
}

export async function loadReceiptVoucherAccounts(
  tx: GlTx,
  organizationId: string,
  voucher: ReceiptVoucherInput,
): Promise<{ debit: ReceiptAccount; credit: ReceiptAccount }> {
  await ensureAccountCodeMap(tx, organizationId);
  const rows = await tx
    .select({
      id: ledgerAccounts.id,
      code: ledgerAccounts.code,
      nameAr: ledgerAccounts.nameAr,
      nameEn: ledgerAccounts.nameEn,
      active: ledgerAccounts.active,
    })
    .from(ledgerAccounts)
    .where(
      and(
        eq(ledgerAccounts.organizationId, organizationId),
        inArray(ledgerAccounts.id, [voucher.debitAccountId, voucher.creditAccountId]),
      ),
    );
  const debit = rows.find((row) => row.id === voucher.debitAccountId);
  const credit = rows.find((row) => row.id === voucher.creditAccountId);
  if (!debit || !credit || !debit.active || !credit.active) fail('account_missing');
  return {
    debit: { id: debit.id, code: debit.code, nameAr: debit.nameAr, nameEn: debit.nameEn },
    credit: { id: credit.id, code: credit.code, nameAr: credit.nameAr, nameEn: credit.nameEn },
  };
}

async function invoiceDims(
  tx: GlTx,
  organizationId: string,
  leaseId: string,
  partyId: string,
): Promise<Pick<PostingDimensions, 'partyId' | 'propertyId' | 'unitId'>> {
  const [lease] = await tx
    .select({ unitId: leases.unitId, propertyId: units.propertyId })
    .from(leases)
    .innerJoin(units, eq(units.id, leases.unitId))
    .where(and(eq(leases.id, leaseId), eq(leases.organizationId, organizationId)))
    .limit(1);
  return {
    partyId,
    ...(lease?.propertyId ? { propertyId: lease.propertyId } : {}),
    ...(lease?.unitId ? { unitId: lease.unitId } : {}),
  };
}

/** Post the cash/bank receipt voucher against the invoice payment. Idempotent on payment id. */
export async function postInvoiceReceiptVoucherInTx(
  tx: GlTx,
  input: {
    organizationId: string;
    actorUserId: string;
    invoiceId: string;
    paymentId: string;
    amountMinor: string;
    currency: string;
    voucher: ReceiptVoucherInput;
    accounts: { debit: ReceiptAccount; credit: ReceiptAccount };
    note?: string | null;
    documentNumber?: string | null;
  },
): Promise<{ journalId: string; reference: string }> {
  const [inv] = await tx
    .select({
      invoiceNumber: invoices.invoiceNumber,
      leaseId: invoices.leaseId,
      tenantPartyId: invoices.tenantPartyId,
    })
    .from(invoices)
    .where(and(eq(invoices.id, input.invoiceId), eq(invoices.organizationId, input.organizationId)))
    .limit(1);
  if (!inv) fail('not_found');
  const dims = await invoiceDims(tx, input.organizationId, inv.leaseId, inv.tenantPartyId);
  const memo = [inv.invoiceNumber, input.note?.trim()].filter(Boolean).join(' — ').slice(0, 500);
  const posted = await postSourceDocumentInTx(tx, {
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    occurredOn: input.voucher.occurredOn,
    description: `سند قبض ${inv.invoiceNumber} — مدين ${input.accounts.debit.code} / دائن ${input.accounts.credit.code}`.slice(
      0,
      500,
    ),
    sourceType: 'rent_payment',
    sourceId: input.paymentId,
    documentNumber: input.documentNumber?.trim() || inv.invoiceNumber,
    lines: postingSelectedAccounts(
      input.accounts.debit.id,
      input.accounts.credit.id,
      input.amountMinor,
      { currency: input.currency, ...dims },
      memo || inv.invoiceNumber,
    ),
  });
  return { journalId: posted.id, reference: posted.reference };
}

export async function markInvoicePaidFromVoucher(
  tx: GlTx,
  input: {
    organizationId: string;
    invoice: {
      id: string;
      invoiceNumber: string;
      currency: string;
      minorUnit: number | null;
      totalMinor: bigint;
      paidMinor: bigint;
      status: string;
    };
    voucher: ReceiptVoucherInput;
    debitCode: string;
  },
): Promise<{ paymentId: string; amountMinor: string }> {
  if (!['issued', 'overdue', 'partially_paid'].includes(input.invoice.status)) {
    fail('invalid_input');
  }
  const remaining = input.invoice.totalMinor - input.invoice.paidMinor;
  if (remaining <= 0n) fail('invalid_input');
  const [payment] = await tx
    .insert(payments)
    .values({
      organizationId: input.organizationId,
      invoiceId: input.invoice.id,
      amountMinor: remaining,
      currency: input.invoice.currency,
      minorUnit: input.invoice.minorUnit ?? 3,
      provider: 'manual',
      providerReference: `ACC-${input.invoice.invoiceNumber}-${Date.now()}`,
      method: paymentMethodFromDebitCode(input.debitCode),
      status: 'succeeded',
      receivedAt: muscatNoon(input.voucher.occurredOn),
    })
    .returning({ id: payments.id });
  if (!payment) fail('invalid_input');
  await tx
    .update(invoices)
    .set({
      paidMinor: input.invoice.totalMinor,
      status: 'paid',
      updatedAt: new Date(),
    })
    .where(and(eq(invoices.id, input.invoice.id), eq(invoices.organizationId, input.organizationId)));
  return { paymentId: payment.id, amountMinor: remaining.toString() };
}
