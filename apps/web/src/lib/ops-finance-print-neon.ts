import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  cheques,
  expenses,
  invoiceLines,
  invoices,
  leases,
  parties,
  payments,
  properties,
  receipts,
  reservations,
  stayBookings,
  stayPaymentIntents,
  units,
} from '@bhd-r/db';
import { readTermsLetterhead } from '@/lib/booking-terms-neon';
import { contractQrSvg } from '@/lib/contract-verify';
import {
  accountingAuditStatusLabel,
} from '@/lib/accounting-i18n';
import { loadAccountingPrintDoc } from '@/lib/accounting-letterhead-neon';
import type {
  AccountingIssuer,
  AccountingPrintDoc,
  AccountingSignature,
} from '@/lib/accounting-letterhead';
import { formatMoney } from '@/lib/format';
import type { OpsFinancePrintSection } from '@/lib/ops-finance-print';
import { ownerPartyScope, withinViewerTenant } from '@/lib/portal-ops-data';
import { publicWebOrigin } from '@/lib/seo';

export type { OpsFinancePrintSection } from '@/lib/ops-finance-print';
export { opsFinancePrintPath } from '@/lib/ops-finance-print';

const SIGNATURE_VERSION = 1;

function fingerprintOf(payload: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify({ v: SIGNATURE_VERSION, payload }))
    .digest('hex');
}

function signatureCode(fingerprint: string): string {
  return fingerprint
    .slice(0, 16)
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, '$1-');
}

function money(minor: string | null | undefined, currency: string, locale: 'ar' | 'en') {
  if (minor == null || minor === '') return '—';
  return formatMoney(minor, currency || 'OMR', locale);
}

function dayAr(value: string | null | undefined, locale: 'ar' | 'en'): string {
  if (!value) return '—';
  const raw = value.length >= 10 ? value.slice(0, 10) : value;
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(locale === 'ar' ? 'ar-OM' : 'en-GB', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function stampAr(value: string | null | undefined, locale: 'ar' | 'en'): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(locale === 'ar' ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

const CHEQUE_STATUS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'بانتظار المراجعة', en: 'Pending review' },
  in_hand: { ar: 'باليد', en: 'In hand' },
  under_collection: { ar: 'قيد التحصيل', en: 'Under collection' },
  deposited: { ar: 'مودع', en: 'Deposited' },
  cleared: { ar: 'محصّل', en: 'Cleared' },
  bounced: { ar: 'مرتجع', en: 'Bounced' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
};

const INVOICE_STATUS: Record<string, { ar: string; en: string }> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  issued: { ar: 'صادرة', en: 'Issued' },
  partially_paid: { ar: 'مدفوعة جزئياً', en: 'Part paid' },
  paid: { ar: 'مدفوعة', en: 'Paid' },
  overdue: { ar: 'متأخرة', en: 'Overdue' },
  void: { ar: 'ملغاة', en: 'Void' },
};

const PAYMENT_STATUS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'معلقة', en: 'Pending' },
  succeeded: { ar: 'ناجحة', en: 'Succeeded' },
  partially_refunded: { ar: 'مستردة جزئياً', en: 'Part refunded' },
  refunded: { ar: 'مستردة', en: 'Refunded' },
  failed: { ar: 'فاشلة', en: 'Failed' },
};

const STAY_INTENT_STATUS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'بانتظار الدفع', en: 'Pending' },
  succeeded: { ar: 'محصّل', en: 'Succeeded' },
  failed: { ar: 'فشل التحصيل', en: 'Failed' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
};

const RESERVATION_STATUS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'بانتظار', en: 'Pending' },
  confirmed: { ar: 'مؤكد', en: 'Confirmed' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
  expired: { ar: 'منتهٍ', en: 'Expired' },
  converted: { ar: 'محوّل لعقد', en: 'Converted' },
};

const METHOD_LABEL: Record<string, { ar: string; en: string }> = {
  cheque: { ar: 'شيك', en: 'Cheque' },
  cash: { ar: 'نقداً', en: 'Cash' },
  bank_transfer: { ar: 'تحويل بنكي', en: 'Bank transfer' },
  card: { ar: 'بطاقة', en: 'Card' },
  online: { ar: 'دفع إلكتروني', en: 'Online' },
};

function labelOf(
  map: Record<string, { ar: string; en: string }>,
  value: string,
  locale: 'ar' | 'en',
): string {
  const hit = map[value];
  if (!hit) return value.replaceAll('_', ' ') || '—';
  return locale === 'ar' ? hit.ar : hit.en;
}

function issuerFromLetterhead(
  letterhead: Awaited<ReturnType<typeof readTermsLetterhead>> | null,
): AccountingIssuer {
  return {
    nameAr: letterhead?.nameAr || 'BHD R',
    nameEn: letterhead?.nameEn || letterhead?.nameAr || 'BHD R',
    logoDataUrl: letterhead?.logoDataUrl ?? null,
    phone: letterhead?.phone ?? '',
    email: letterhead?.email ?? '',
    registrationNumber: letterhead?.registrationNumber ?? '',
  };
}

async function sealOps(
  orgId: string,
  section: OpsFinancePrintSection,
  id: string,
  payload: unknown,
  issuedAt: string,
  locale: 'ar' | 'en',
): Promise<AccountingSignature> {
  const fingerprint = fingerprintOf(payload);
  const compact = orgId.replace(/-/g, '').toLowerCase();
  const idPart = id.replace(/-/g, '').toLowerCase().slice(0, 32);
  const body = `${compact}_${section[0]}_${idPart}_${fingerprint.slice(0, 16)}`;
  const check = createHash('sha256')
    .update(`bhd-r:ops:${body}:${orgId}`)
    .digest('hex')
    .slice(0, 8);
  const token = `ops_${body}_${check}`;
  const verifyUrl = `${publicWebOrigin()}/${locale}/owner/ops/print?section=${encodeURIComponent(section)}&id=${encodeURIComponent(id)}&verify=1`;
  return {
    fingerprint,
    code: signatureCode(fingerprint),
    signedAt: issuedAt,
    verifyUrl,
    qrSvg: await contractQrSvg(verifyUrl),
  };
}

function assertCanRead(claims: SessionClaims) {
  if (!claims.organizationId) throw new Error('forbidden');
  if (
    !(
      hasPermission(claims, 'invoice.read') ||
      hasPermission(claims, 'payment.read') ||
      hasPermission(claims, 'receipt.read') ||
      hasPermission(claims, 'accounting.read') ||
      hasPermission(claims, 'cheque.read')
    )
  ) {
    throw new Error('forbidden');
  }
  if (ownerPartyScope(claims)) {
    // Building owners may read ops finance for their portfolio.
  }
}

/** Official letterheaded slip for owner ops finance lists (invoices/payments/accounting/expenses). */
export async function loadOpsFinancePrintDoc(
  claims: SessionClaims,
  input: { section: OpsFinancePrintSection; id: string; locale: 'ar' | 'en' },
): Promise<AccountingPrintDoc> {
  assertCanRead(claims);
  const orgId = claims.organizationId!;
  const locale = input.locale;
  const ar = locale === 'ar';
  const issuedAt = new Date().toISOString();

  if (
    input.section === 'accounting' &&
    !input.id.startsWith('reservation-deposit-') &&
    !input.id.startsWith('stay-booking-')
  ) {
    // Prefer sealed journal letterhead when the row is a journal entry.
    try {
      const doc = await loadAccountingPrintDoc(claims, {
        kind: 'journal',
        id: input.id,
        locale,
      });
      return {
        ...doc,
        status: accountingAuditStatusLabel(doc.status, locale) || doc.status,
        meta: doc.meta.map((row) =>
          row.labelEn === 'Status'
            ? {
                ...row,
                value: accountingAuditStatusLabel(row.value, locale) || row.value,
              }
            : row,
        ),
      };
    } catch {
      // Fall through to stay-payment / ops row builder below.
    }
  }

  const letterhead = await withinViewerTenant(claims, (tx) =>
    readTermsLetterhead(tx, orgId).catch(() => null),
  );
  const issuer = issuerFromLetterhead(letterhead);

  return withinViewerTenant(claims, async (tx) => {
    if (input.section === 'invoices') {
      const [row] = await tx
        .select({
          id: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          status: invoices.status,
          currency: invoices.currency,
          subtotalMinor: invoices.subtotalMinor,
          taxMinor: invoices.taxMinor,
          totalMinor: invoices.totalMinor,
          paidMinor: invoices.paidMinor,
          issuedOn: invoices.issuedOn,
          dueOn: invoices.dueOn,
          notes: invoices.notes,
          billingPeriodStart: invoices.billingPeriodStart,
          billingPeriodEnd: invoices.billingPeriodEnd,
          tenantName: parties.displayName,
          unitCode: units.code,
          unitNameAr: units.nameAr,
          unitNameEn: units.nameEn,
          propertyNameAr: properties.nameAr,
          propertyNameEn: properties.nameEn,
          leaseStartsOn: leases.startsOn,
          leaseEndsOn: leases.endsOn,
          rentMinor: leases.rentMinor,
        })
        .from(invoices)
        .leftJoin(parties, eq(parties.id, invoices.tenantPartyId))
        .leftJoin(leases, eq(leases.id, invoices.leaseId))
        .leftJoin(units, eq(units.id, leases.unitId))
        .leftJoin(properties, eq(properties.id, units.propertyId))
        .where(and(eq(invoices.organizationId, orgId), eq(invoices.id, input.id)))
        .limit(1);
      if (!row) throw new Error('not_found');

      const lines = await tx
        .select({
          description: invoiceLines.description,
          quantity: invoiceLines.quantity,
          unitAmountMinor: invoiceLines.unitAmountMinor,
          subtotalMinor: invoiceLines.subtotalMinor,
          taxMinor: invoiceLines.taxMinor,
          totalMinor: invoiceLines.totalMinor,
        })
        .from(invoiceLines)
        .where(and(eq(invoiceLines.organizationId, orgId), eq(invoiceLines.invoiceId, row.id)))
        .orderBy(asc(invoiceLines.createdAt));

      const currency = row.currency || 'OMR';
      const amountText = money(row.totalMinor.toString(), currency, locale);
      const place = [ar ? row.propertyNameAr : row.propertyNameEn, ar ? row.unitNameAr : row.unitNameEn]
        .filter(Boolean)
        .join(' — ');
      const payload = {
        section: 'invoices',
        id: row.id,
        number: row.invoiceNumber,
        total: row.totalMinor.toString(),
        paid: row.paidMinor.toString(),
        status: row.status,
      };
      return {
        kind: 'document',
        number: row.invoiceNumber,
        titleAr: 'فاتورة مطالبة',
        titleEn: 'Demand invoice',
        status: labelOf(INVOICE_STATUS, row.status, locale),
        occurredOn: dayAr(row.issuedOn, locale),
        description: ar
          ? `فاتورة إيجار رسمية صادرة عبر منصة BHD R للمستأجر ${row.tenantName ?? '—'} عن الفترة ${dayAr(row.billingPeriodStart, locale)} إلى ${dayAr(row.billingPeriodEnd, locale)}.`
          : `Official rent invoice issued via BHD R to ${row.tenantName ?? '—'} for ${dayAr(row.billingPeriodStart, locale)} to ${dayAr(row.billingPeriodEnd, locale)}.`,
        amountText,
        currency,
        partyName: row.tenantName ?? null,
        propertyLabel: place || row.unitCode || null,
        issuer,
        lines: lines.map((line) => ({
          account: line.description,
          dimension: ar ? `الكمية ${line.quantity}` : `Qty ${line.quantity}`,
          memo:
            Number(line.taxMinor) > 0
              ? ar
                ? `ضريبة ${money(line.taxMinor.toString(), currency, locale)}`
                : `Tax ${money(line.taxMinor.toString(), currency, locale)}`
              : '—',
          debit: money(line.totalMinor.toString(), currency, locale),
          credit: '—',
        })),
        meta: [
          { labelAr: 'رقم الفاتورة', labelEn: 'Invoice No.', value: row.invoiceNumber },
          { labelAr: 'المستأجر', labelEn: 'Tenant', value: row.tenantName ?? '—' },
          { labelAr: 'العقار / الوحدة', labelEn: 'Property / unit', value: place || row.unitCode || '—' },
          {
            labelAr: 'مدة الإيجار',
            labelEn: 'Lease term',
            value: `${dayAr(row.leaseStartsOn, locale)} ← ${dayAr(row.leaseEndsOn, locale)}`,
          },
          {
            labelAr: 'الإيجار الشهري',
            labelEn: 'Monthly rent',
            value: row.rentMinor ? money(row.rentMinor.toString(), currency, locale) : '—',
          },
          {
            labelAr: 'فترة الفوترة',
            labelEn: 'Billing period',
            value: `${dayAr(row.billingPeriodStart, locale)} – ${dayAr(row.billingPeriodEnd, locale)}`,
          },
          { labelAr: 'تاريخ الإصدار', labelEn: 'Issued', value: dayAr(row.issuedOn, locale) },
          { labelAr: 'تاريخ الاستحقاق', labelEn: 'Due', value: dayAr(row.dueOn, locale) },
          { labelAr: 'الحالة', labelEn: 'Status', value: labelOf(INVOICE_STATUS, row.status, locale) },
          {
            labelAr: 'الإجمالي قبل الضريبة',
            labelEn: 'Subtotal',
            value: money(row.subtotalMinor.toString(), currency, locale),
          },
          {
            labelAr: 'الضريبة',
            labelEn: 'Tax',
            value: money(row.taxMinor.toString(), currency, locale),
          },
          { labelAr: 'الإجمالي', labelEn: 'Total', value: amountText },
          {
            labelAr: 'المدفوع',
            labelEn: 'Paid',
            value: money(row.paidMinor.toString(), currency, locale),
          },
          {
            labelAr: 'المتبقي',
            labelEn: 'Outstanding',
            value: money(
              (row.totalMinor - row.paidMinor).toString(),
              currency,
              locale,
            ),
          },
          { labelAr: 'ملاحظات', labelEn: 'Notes', value: row.notes?.trim() || '—' },
        ],
        signature: await sealOps(orgId, 'invoices', row.id, payload, issuedAt, locale),
        issuedAt,
      };
    }

    if (input.section === 'expenses') {
      const [row] = await tx
        .select({
          id: expenses.id,
          reference: expenses.reference,
          category: expenses.category,
          description: expenses.description,
          amountMinor: expenses.amountMinor,
          taxMinor: expenses.taxMinor,
          currency: expenses.currency,
          status: expenses.status,
          issuedOn: expenses.issuedOn,
          dueOn: expenses.dueOn,
          paidAt: expenses.paidAt,
          notes: expenses.notes,
          propertyNameAr: properties.nameAr,
          propertyNameEn: properties.nameEn,
          unitCode: units.code,
        })
        .from(expenses)
        .leftJoin(properties, eq(properties.id, expenses.propertyId))
        .leftJoin(units, eq(units.id, expenses.unitId))
        .where(and(eq(expenses.organizationId, orgId), eq(expenses.id, input.id)))
        .limit(1);
      if (!row) throw new Error('not_found');
      const currency = row.currency || 'OMR';
      const total = row.amountMinor + row.taxMinor;
      const amountText = money(total.toString(), currency, locale);
      const place = [ar ? row.propertyNameAr : row.propertyNameEn, row.unitCode]
        .filter(Boolean)
        .join(' — ');
      const payload = {
        section: 'expenses',
        id: row.id,
        reference: row.reference,
        amount: total.toString(),
        status: row.status,
      };
      return {
        kind: 'document',
        number: row.reference,
        titleAr: 'سند مصروف',
        titleEn: 'Expense voucher',
        status: accountingAuditStatusLabel(row.status, locale),
        occurredOn: dayAr(row.issuedOn, locale),
        description: ar
          ? `سند مصروف رسمي ضمن محاسبة العقار عبر منصة BHD R: ${row.description}`
          : `Official property expense voucher via BHD R: ${row.description}`,
        amountText,
        currency,
        partyName: null,
        propertyLabel: place || null,
        issuer,
        lines: [
          {
            account: row.description,
            dimension: row.category.replaceAll('_', ' '),
            memo: ar ? 'أصل المصروف' : 'Expense base',
            debit: money(row.amountMinor.toString(), currency, locale),
            credit: '—',
          },
          ...(Number(row.taxMinor) > 0
            ? [
                {
                  account: ar ? 'ضريبة المصروف' : 'Expense tax',
                  dimension: row.category.replaceAll('_', ' '),
                  memo: '—',
                  debit: money(row.taxMinor.toString(), currency, locale),
                  credit: '—',
                },
              ]
            : []),
        ],
        meta: [
          { labelAr: 'رقم السند', labelEn: 'Voucher No.', value: row.reference },
          { labelAr: 'البيان', labelEn: 'Description', value: row.description },
          {
            labelAr: 'الفئة',
            labelEn: 'Category',
            value: row.category.replaceAll('_', ' '),
          },
          { labelAr: 'العقار / الوحدة', labelEn: 'Property / unit', value: place || '—' },
          { labelAr: 'تاريخ الإصدار', labelEn: 'Issued', value: dayAr(row.issuedOn, locale) },
          { labelAr: 'الاستحقاق', labelEn: 'Due', value: dayAr(row.dueOn, locale) },
          {
            labelAr: 'تاريخ الدفع',
            labelEn: 'Paid at',
            value: stampAr(row.paidAt?.toISOString() ?? null, locale),
          },
          {
            labelAr: 'الحالة',
            labelEn: 'Status',
            value: accountingAuditStatusLabel(row.status, locale),
          },
          {
            labelAr: 'المبلغ',
            labelEn: 'Amount',
            value: money(row.amountMinor.toString(), currency, locale),
          },
          {
            labelAr: 'الضريبة',
            labelEn: 'Tax',
            value: money(row.taxMinor.toString(), currency, locale),
          },
          { labelAr: 'الإجمالي', labelEn: 'Total', value: amountText },
          { labelAr: 'ملاحظات', labelEn: 'Notes', value: row.notes?.trim() || '—' },
        ],
        signature: await sealOps(orgId, 'expenses', row.id, payload, issuedAt, locale),
        issuedAt,
      };
    }

    if (input.section === 'payments') {
      let paymentId = input.id;
      const [byReceipt] = await tx
        .select({ paymentId: receipts.paymentId })
        .from(receipts)
        .where(and(eq(receipts.organizationId, orgId), eq(receipts.id, input.id)))
        .limit(1);
      if (byReceipt?.paymentId) paymentId = byReceipt.paymentId;

      const [payment] = await tx
        .select({
          id: payments.id,
          status: payments.status,
          amountMinor: payments.amountMinor,
          currency: payments.currency,
          provider: payments.provider,
          providerReference: payments.providerReference,
          method: payments.method,
          receivedAt: payments.receivedAt,
          refundedMinor: payments.refundedMinor,
          invoiceNumber: invoices.invoiceNumber,
          tenantName: parties.displayName,
          unitCode: units.code,
          unitNameAr: units.nameAr,
          unitNameEn: units.nameEn,
          propertyNameAr: properties.nameAr,
          propertyNameEn: properties.nameEn,
        })
        .from(payments)
        .leftJoin(invoices, eq(invoices.id, payments.invoiceId))
        .leftJoin(parties, eq(parties.id, invoices.tenantPartyId))
        .leftJoin(leases, eq(leases.id, invoices.leaseId))
        .leftJoin(units, eq(units.id, leases.unitId))
        .leftJoin(properties, eq(properties.id, units.propertyId))
        .where(and(eq(payments.organizationId, orgId), eq(payments.id, paymentId)))
        .limit(1);

      if (payment) {
        const [receipt] = await tx
          .select({
            receiptNumber: receipts.receiptNumber,
            issuedAt: receipts.issuedAt,
          })
          .from(receipts)
          .where(and(eq(receipts.organizationId, orgId), eq(receipts.paymentId, payment.id)))
          .limit(1);
        const currency = payment.currency || 'OMR';
        const number = receipt?.receiptNumber || payment.providerReference || payment.id.slice(0, 8);
        const amountText = money(payment.amountMinor.toString(), currency, locale);
        const place = [
          ar ? payment.propertyNameAr : payment.propertyNameEn,
          ar ? payment.unitNameAr : payment.unitNameEn,
        ]
          .filter(Boolean)
          .join(' — ');
        const payload = {
          section: 'payments',
          id: payment.id,
          number,
          amount: payment.amountMinor.toString(),
          status: payment.status,
        };
        return {
          kind: 'journal',
          number,
          titleAr: 'إيصال قبض',
          titleEn: 'Payment receipt',
          status: labelOf(PAYMENT_STATUS, payment.status, locale),
          occurredOn: stampAr(payment.receivedAt.toISOString(), locale),
          description: ar
            ? `إيصال قبض رسمي باستلام مبلغ ${amountText} من ${payment.tenantName ?? 'العميل'} عبر منصة BHD R.`
            : `Official receipt for ${amountText} received from ${payment.tenantName ?? 'the client'} via BHD R.`,
          amountText,
          currency,
          partyName: payment.tenantName ?? null,
          propertyLabel: place || payment.unitCode || null,
          issuer,
          lines: [
            {
              account: ar ? 'تحصيل دفعة' : 'Payment received',
              dimension: labelOf(METHOD_LABEL, payment.method, locale),
              memo: payment.providerReference || '—',
              debit: amountText,
              credit: '—',
            },
          ],
          meta: [
            { labelAr: 'رقم الإيصال', labelEn: 'Receipt No.', value: number },
            {
              labelAr: 'رقم الفاتورة',
              labelEn: 'Invoice No.',
              value: payment.invoiceNumber ?? '—',
            },
            { labelAr: 'المستأجر', labelEn: 'Tenant', value: payment.tenantName ?? '—' },
            {
              labelAr: 'العقار / الوحدة',
              labelEn: 'Property / unit',
              value: place || payment.unitCode || '—',
            },
            {
              labelAr: 'طريقة الدفع',
              labelEn: 'Method',
              value: labelOf(METHOD_LABEL, payment.method, locale),
            },
            { labelAr: 'المزود', labelEn: 'Provider', value: payment.provider || '—' },
            {
              labelAr: 'مرجع المزود',
              labelEn: 'Provider ref',
              value: payment.providerReference || '—',
            },
            {
              labelAr: 'تاريخ الاستلام',
              labelEn: 'Received',
              value: stampAr(payment.receivedAt.toISOString(), locale),
            },
            {
              labelAr: 'الحالة',
              labelEn: 'Status',
              value: labelOf(PAYMENT_STATUS, payment.status, locale),
            },
            { labelAr: 'المبلغ', labelEn: 'Amount', value: amountText },
            {
              labelAr: 'المسترد',
              labelEn: 'Refunded',
              value: money(payment.refundedMinor.toString(), currency, locale),
            },
            {
              labelAr: 'تاريخ إصدار الإيصال',
              labelEn: 'Receipt issued',
              value: stampAr(receipt?.issuedAt?.toISOString() ?? null, locale),
            },
          ],
          signature: await sealOps(orgId, 'payments', payment.id, payload, issuedAt, locale),
          issuedAt,
        };
      }

      const [cheque] = await tx
        .select({
          id: cheques.id,
          chequeNumber: cheques.chequeNumber,
          bankName: cheques.bankName,
          amountMinor: cheques.amountMinor,
          currency: cheques.currency,
          dueOn: cheques.dueOn,
          receivedOn: cheques.receivedOn,
          depositedOn: cheques.depositedOn,
          clearedOn: cheques.clearedOn,
          reviewStatus: cheques.reviewStatus,
          reviewNotes: cheques.reviewNotes,
          bounceReason: cheques.bounceReason,
          bankAccountMemo: cheques.bankAccountMemo,
          tenantName: parties.displayName,
          unitCode: units.code,
          propertyNameAr: properties.nameAr,
          propertyNameEn: properties.nameEn,
        })
        .from(cheques)
        .leftJoin(leases, eq(leases.id, cheques.leaseId))
        .leftJoin(parties, eq(parties.id, leases.tenantPartyId))
        .leftJoin(units, eq(units.id, leases.unitId))
        .leftJoin(properties, eq(properties.id, units.propertyId))
        .where(and(eq(cheques.organizationId, orgId), eq(cheques.id, input.id)))
        .limit(1);
      if (!cheque) throw new Error('not_found');
      const currency = cheque.currency || 'OMR';
      const amountText = money(cheque.amountMinor.toString(), currency, locale);
      const place = [ar ? cheque.propertyNameAr : cheque.propertyNameEn, cheque.unitCode]
        .filter(Boolean)
        .join(' — ');
      const payload = {
        section: 'payments',
        id: cheque.id,
        chequeNumber: cheque.chequeNumber,
        amount: cheque.amountMinor.toString(),
        status: cheque.reviewStatus,
      };
      return {
        kind: 'journal',
        number: cheque.chequeNumber,
        titleAr: 'إيصال / سند شيك',
        titleEn: 'Cheque voucher',
        status: labelOf(CHEQUE_STATUS, cheque.reviewStatus, locale),
        occurredOn: dayAr(cheque.receivedOn ?? cheque.dueOn, locale),
        description: ar
          ? `سند شيك رسمي برقم ${cheque.chequeNumber} بمبلغ ${amountText} ضمن محفظة الإيجار في منصة BHD R.`
          : `Official cheque voucher ${cheque.chequeNumber} for ${amountText} in the BHD R rent wallet.`,
        amountText,
        currency,
        partyName: cheque.tenantName ?? null,
        propertyLabel: place || null,
        issuer,
        lines: [
          {
            account: ar ? 'شيك إيجار' : 'Rent cheque',
            dimension: cheque.bankName || '—',
            memo: cheque.chequeNumber,
            debit: amountText,
            credit: '—',
          },
        ],
        meta: [
          { labelAr: 'رقم الشيك', labelEn: 'Cheque No.', value: cheque.chequeNumber },
          { labelAr: 'البنك', labelEn: 'Bank', value: cheque.bankName || '—' },
          { labelAr: 'الطرف', labelEn: 'Party', value: cheque.tenantName ?? '—' },
          { labelAr: 'العقار / الوحدة', labelEn: 'Property / unit', value: place || '—' },
          { labelAr: 'تاريخ الاستحقاق', labelEn: 'Due', value: dayAr(cheque.dueOn, locale) },
          {
            labelAr: 'تاريخ الاستلام',
            labelEn: 'Received',
            value: dayAr(cheque.receivedOn, locale),
          },
          {
            labelAr: 'تاريخ الإيداع',
            labelEn: 'Deposited',
            value: dayAr(cheque.depositedOn, locale),
          },
          {
            labelAr: 'تاريخ التحصيل',
            labelEn: 'Cleared',
            value: dayAr(cheque.clearedOn, locale),
          },
          {
            labelAr: 'الحالة',
            labelEn: 'Status',
            value: labelOf(CHEQUE_STATUS, cheque.reviewStatus, locale),
          },
          { labelAr: 'المبلغ', labelEn: 'Amount', value: amountText },
          {
            labelAr: 'مذكرة الحساب',
            labelEn: 'Account memo',
            value: cheque.bankAccountMemo?.trim() || '—',
          },
          {
            labelAr: 'ملاحظات المراجعة',
            labelEn: 'Review notes',
            value: cheque.reviewNotes?.trim() || '—',
          },
          {
            labelAr: 'سبب الارتجاع',
            labelEn: 'Bounce reason',
            value: cheque.bounceReason?.trim() || '—',
          },
        ],
        signature: await sealOps(orgId, 'payments', cheque.id, payload, issuedAt, locale),
        issuedAt,
      };
    }

    // accounting fallback: reservation deposit (synthetic id)
    if (input.id.startsWith('reservation-deposit-')) {
      const reservationId = input.id.slice('reservation-deposit-'.length);
      const snapshot = reservations.termsSnapshot;
      const [row] = await tx
        .select({
          id: reservations.id,
          status: reservations.status,
          currency: reservations.currency,
          referenceCode: sql<string | null>`${snapshot}->>'referenceCode'`,
          mode: sql<string | null>`${snapshot}->>'mode'`,
          depositMinor: sql<string | null>`${snapshot}->>'depositMinor'`,
          paidAt: sql<string | null>`${snapshot}->>'depositPaidAt'`,
          provider: sql<string | null>`${snapshot}->'payment'->>'provider'`,
          contactName: sql<string | null>`${snapshot}->'contact'->>'fullName'`,
          unitCode: units.code,
          propertyNameAr: properties.nameAr,
          propertyNameEn: properties.nameEn,
        })
        .from(reservations)
        .innerJoin(units, eq(units.id, reservations.unitId))
        .innerJoin(properties, eq(properties.id, units.propertyId))
        .where(and(eq(reservations.organizationId, orgId), eq(reservations.id, reservationId)))
        .limit(1);
      if (!row?.depositMinor) throw new Error('not_found');
      const currency = row.currency || 'OMR';
      const number = row.referenceCode || row.id.slice(0, 8).toUpperCase();
      const amountText = money(row.depositMinor, currency, locale);
      const place = [ar ? row.propertyNameAr : row.propertyNameEn, row.unitCode]
        .filter(Boolean)
        .join(' — ');
      const kindLabel =
        row.mode === 'sale'
          ? ar
            ? 'عربون حجز شراء'
            : 'Purchase booking deposit'
          : ar
            ? 'عربون حجز إيجار'
            : 'Rent booking deposit';
      const payload = {
        section: 'accounting',
        id: input.id,
        reference: number,
        amount: row.depositMinor,
        status: row.status,
      };
      return {
        kind: 'journal',
        number,
        titleAr: 'إيصال عربون حجز',
        titleEn: 'Booking deposit receipt',
        status: labelOf(RESERVATION_STATUS, row.status, locale),
        occurredOn: stampAr(row.paidAt, locale),
        description: ar
          ? `${kindLabel} رسمي برقم ${number} بمبلغ ${amountText} عبر منصة BHD R.`
          : `Official ${kindLabel.toLowerCase()} ${number} for ${amountText} via BHD R.`,
        amountText,
        currency,
        partyName: row.contactName ?? null,
        propertyLabel: place || null,
        issuer,
        lines: [
          {
            account: kindLabel,
            dimension: row.provider || '—',
            memo: number,
            debit: amountText,
            credit: '—',
          },
        ],
        meta: [
          { labelAr: 'رقم الحجز', labelEn: 'Booking ref', value: number },
          { labelAr: 'النوع', labelEn: 'Kind', value: kindLabel },
          { labelAr: 'العميل', labelEn: 'Client', value: row.contactName ?? '—' },
          { labelAr: 'العقار / الوحدة', labelEn: 'Property / unit', value: place || '—' },
          { labelAr: 'المزود', labelEn: 'Provider', value: row.provider || '—' },
          {
            labelAr: 'حالة الحجز',
            labelEn: 'Reservation status',
            value: labelOf(RESERVATION_STATUS, row.status, locale),
          },
          { labelAr: 'المبلغ', labelEn: 'Amount', value: amountText },
          {
            labelAr: 'تاريخ الدفع',
            labelEn: 'Paid at',
            value: stampAr(row.paidAt, locale),
          },
        ],
        signature: await sealOps(orgId, 'accounting', input.id, payload, issuedAt, locale),
        issuedAt,
      };
    }

    // accounting fallback: confirmed stay booking total (synthetic id)
    const stayBookingId = input.id.startsWith('stay-booking-')
      ? input.id.slice('stay-booking-'.length)
      : null;
    if (stayBookingId) {
      const [booking] = await tx
        .select({
          id: stayBookings.id,
          status: stayBookings.status,
          amountMinor: stayBookings.totalMinor,
          currency: stayBookings.currency,
          updatedAt: stayBookings.updatedAt,
          referenceCode: stayBookings.referenceCode,
          checkInOn: stayBookings.checkInOn,
          checkOutOn: stayBookings.checkOutOn,
          guestName: parties.displayName,
          propertyNameAr: properties.nameAr,
          propertyNameEn: properties.nameEn,
          unitCode: units.code,
        })
        .from(stayBookings)
        .leftJoin(parties, eq(parties.id, stayBookings.guestPartyId))
        .leftJoin(properties, eq(properties.id, stayBookings.propertyId))
        .leftJoin(units, eq(units.id, stayBookings.unitId))
        .where(and(eq(stayBookings.organizationId, orgId), eq(stayBookings.id, stayBookingId)))
        .limit(1);
      if (!booking) throw new Error('not_found');
      const currency = booking.currency || 'OMR';
      const number = booking.referenceCode;
      const amountText = money(booking.amountMinor.toString(), currency, locale);
      const place = [ar ? booking.propertyNameAr : booking.propertyNameEn, booking.unitCode]
        .filter(Boolean)
        .join(' — ');
      const payload = {
        section: 'accounting',
        id: input.id,
        reference: number,
        amount: booking.amountMinor.toString(),
        status: booking.status,
      };
      return {
        kind: 'journal',
        number,
        titleAr: 'إيصال قبض · إقامة',
        titleEn: 'Payment receipt · Stay',
        status: booking.status,
        occurredOn: stampAr(booking.updatedAt.toISOString(), locale),
        description: ar
          ? `إيصال قبض رسمي لتحصيل إقامة ${number} بمبلغ ${amountText} عبر منصة BHD R.`
          : `Official stay payment receipt ${number} for ${amountText} via BHD R.`,
        amountText,
        currency,
        partyName: booking.guestName ?? null,
        propertyLabel: place || null,
        issuer,
        lines: [
          {
            account: ar ? 'إجمالي حجز الإقامة' : 'Stay booking total',
            dimension: ar ? 'إجمالي الحجز' : 'Booking total',
            memo: number,
            debit: amountText,
            credit: '—',
          },
        ],
        meta: [
          { labelAr: 'رقم الحجز', labelEn: 'Booking ref', value: number },
          { labelAr: 'الضيف', labelEn: 'Guest', value: booking.guestName ?? '—' },
          { labelAr: 'العقار / الوحدة', labelEn: 'Property / unit', value: place || '—' },
          {
            labelAr: 'الوصول / المغادرة',
            labelEn: 'Check-in / out',
            value: `${dayAr(booking.checkInOn, locale)} → ${dayAr(booking.checkOutOn, locale)}`,
          },
          { labelAr: 'حالة الحجز', labelEn: 'Booking status', value: booking.status },
          { labelAr: 'المبلغ', labelEn: 'Amount', value: amountText },
          {
            labelAr: 'تاريخ السجل',
            labelEn: 'Recorded at',
            value: stampAr(booking.updatedAt.toISOString(), locale),
          },
        ],
        signature: await sealOps(orgId, 'accounting', input.id, payload, issuedAt, locale),
        issuedAt,
      };
    }

    // accounting fallback: stay payment intent
    const [stay] = await tx
      .select({
        id: stayPaymentIntents.id,
        status: stayPaymentIntents.status,
        amountMinor: stayPaymentIntents.amountMinor,
        currency: stayPaymentIntents.currency,
        provider: stayPaymentIntents.provider,
        updatedAt: stayPaymentIntents.updatedAt,
        referenceCode: stayBookings.referenceCode,
        checkInOn: stayBookings.checkInOn,
        checkOutOn: stayBookings.checkOutOn,
        guestName: parties.displayName,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
      })
      .from(stayPaymentIntents)
      .innerJoin(stayBookings, eq(stayBookings.id, stayPaymentIntents.bookingId))
      .leftJoin(parties, eq(parties.id, stayBookings.guestPartyId))
      .leftJoin(properties, eq(properties.id, stayBookings.propertyId))
      .leftJoin(units, eq(units.id, stayBookings.unitId))
      .where(and(eq(stayPaymentIntents.organizationId, orgId), eq(stayPaymentIntents.id, input.id)))
      .limit(1);
    if (!stay) throw new Error('not_found');
    const currency = stay.currency || 'OMR';
    const number = stay.referenceCode || stay.id.slice(0, 8).toUpperCase();
    const amountText = money(stay.amountMinor.toString(), currency, locale);
    const place = [ar ? stay.propertyNameAr : stay.propertyNameEn, stay.unitCode]
      .filter(Boolean)
      .join(' — ');
    const payload = {
      section: 'accounting',
      id: stay.id,
      reference: number,
      amount: stay.amountMinor.toString(),
      status: stay.status,
    };
    return {
      kind: 'journal',
      number,
      titleAr: 'إيصال قبض · إقامة',
      titleEn: 'Payment receipt · Stay',
      status: labelOf(STAY_INTENT_STATUS, stay.status, locale),
      occurredOn: stampAr(stay.updatedAt.toISOString(), locale),
      description: ar
        ? `إيصال قبض رسمي لتحصيل إقامة ${number} بمبلغ ${amountText} عبر منصة BHD R.`
        : `Official stay payment receipt ${number} for ${amountText} via BHD R.`,
      amountText,
      currency,
      partyName: stay.guestName ?? null,
      propertyLabel: place || null,
      issuer,
      lines: [
        {
          account: ar ? 'تحصيل إقامة' : 'Stay collection',
          dimension: stay.provider || '—',
          memo: number,
          debit: amountText,
          credit: '—',
        },
      ],
      meta: [
        { labelAr: 'رقم الحجز', labelEn: 'Booking ref', value: number },
        { labelAr: 'الضيف', labelEn: 'Guest', value: stay.guestName ?? '—' },
        { labelAr: 'العقار / الوحدة', labelEn: 'Property / unit', value: place || '—' },
        {
          labelAr: 'الوصول / المغادرة',
          labelEn: 'Check-in / out',
          value: `${dayAr(stay.checkInOn, locale)} → ${dayAr(stay.checkOutOn, locale)}`,
        },
        { labelAr: 'المزود', labelEn: 'Provider', value: stay.provider || '—' },
        {
          labelAr: 'الحالة',
          labelEn: 'Status',
          value: labelOf(STAY_INTENT_STATUS, stay.status, locale),
        },
        { labelAr: 'المبلغ', labelEn: 'Amount', value: amountText },
        {
          labelAr: 'تاريخ التحصيل',
          labelEn: 'Collected at',
          value: stampAr(stay.updatedAt.toISOString(), locale),
        },
      ],
      signature: await sealOps(orgId, 'accounting', stay.id, payload, issuedAt, locale),
      issuedAt,
    };
  });
}
