import 'server-only';
import { sql } from 'drizzle-orm';
import { rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import {
  financialDocumentUrl,
  isDocumentUuid,
  type FinancialDocumentRef,
} from '@/lib/financial-document-links';
import type { EmailDocumentLink } from '@/lib/email-template';
import { findRentDocSubject, isRentDocKey, rentDocNumber } from '@/lib/rent-documents';

export type FinancialRow = { ar: string; en: string; value: string };

export type FinancialDocument = {
  kind: 'invoice' | 'receipt';
  number: string;
  date: string;
  statusAr: string;
  statusEn: string;
  cancelled: boolean;
  issuer: string;
  rows: FinancialRow[];
  totals: FinancialRow[];
  note?: string | undefined;
};

export type InvoiceRecord = {
  id: string;
  organization_id: string;
  lease_id: string | null;
  tenant_party_id: string | null;
  invoice_number: string;
  status: string;
  currency: string;
  minor_unit: number;
  subtotal_minor: string;
  tax_minor: string;
  total_minor: string;
  paid_minor: string;
  issued_on: string;
  due_on: string;
  tenant_name: string | null;
  email: string | null;
  phone: string | null;
  issuer_ar: string | null;
  issuer_en: string | null;
  property_ar: string | null;
  owner_party_id: string | null;
  unit_code: string | null;
  contract_reference: string | null;
};

export function documentMoney(minor: string | number | bigint, currency = 'OMR', unit?: number) {
  const value = BigInt(minor || 0);
  const digits =
    unit ??
    (['OMR', 'KWD', 'BHD'].includes(currency) ? 3 : currency === 'JPY' ? 0 : 2);
  const negative = value < 0n;
  const abs = (negative ? -value : value).toString().padStart(digits + 1, '0');
  const whole = digits ? abs.slice(0, -digits) : abs;
  const fraction = digits ? `.${abs.slice(-digits)}` : '';
  return `${negative ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction} ${currency}`;
}

function day(value: Date | string | null | undefined): string {
  if (!value) return '—';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
}

const METHODS: Record<string, string> = {
  cash: 'نقداً',
  bank_transfer: 'تحويل بنكي',
  card: 'بطاقة',
  cheque: 'شيك',
  online: 'دفع إلكتروني',
};

const STATUS: Record<string, [string, string]> = {
  paid: ['مسددة', 'Paid'],
  issued: ['مستحقة', 'Issued'],
  partially_paid: ['مسددة جزئياً', 'Partially paid'],
  overdue: ['متأخرة', 'Overdue'],
  cancelled: ['ملغاة', 'Cancelled'],
  canceled: ['ملغاة', 'Cancelled'],
  void: ['ملغاة', 'Void'],
  draft: ['مسودة', 'Draft'],
};

export async function loadInvoiceRecord(
  tx: ElevatedTx,
  orgId: string,
  invoiceId: string,
): Promise<InvoiceRecord | null> {
  if (!isDocumentUuid(orgId) || !isDocumentUuid(invoiceId)) return null;
  const [row] = rowsOf<InvoiceRecord>(
    await tx.execute(sql`
      select i.id, i.organization_id, i.lease_id, i.tenant_party_id, i.invoice_number,
             i.status::text as status, i.currency, i.minor_unit,
             i.subtotal_minor::text, i.tax_minor::text, i.total_minor::text, i.paid_minor::text,
             i.issued_on::text, i.due_on::text,
             p.display_name as tenant_name,
             coalesce(
               case when p.email ilike '%@identity.bhd-om.local' then null else nullif(p.email, '') end,
               (select u.email from users u
                 where u.disabled_at is null and (
                   u.id::text = p.metadata->>'userId'
                   or exists (select 1 from memberships m
                     where m.user_id = u.id and m.organization_id = p.organization_id
                       and m.party_id = p.id and m.status = 'active' and m.role_key = 'tenant')
                 )
                 order by (u.id::text = p.metadata->>'userId') desc nulls last
                 limit 1)
             ) as email,
             p.phone,
             o.display_name_ar as issuer_ar, o.display_name_en as issuer_en,
             pr.name_ar as property_ar, pr.owner_party_id,
             un.code as unit_code, c.reference as contract_reference
      from invoices i
      join organizations o on o.id = i.organization_id
      left join parties p on p.id = i.tenant_party_id and p.organization_id = i.organization_id
      left join leases l on l.id = i.lease_id and l.organization_id = i.organization_id
      left join contracts c on c.id = l.contract_id and c.organization_id = i.organization_id
      left join units un on un.id = l.unit_id and un.organization_id = i.organization_id
      left join properties pr on pr.id = un.property_id and pr.organization_id = i.organization_id
      where i.id = ${invoiceId}::uuid and i.organization_id = ${orgId}::uuid
      limit 1
    `),
  );
  return row ?? null;
}

type PaymentRow = {
  id: string;
  amount_minor: string;
  method: string;
  provider: string;
  received_at: Date | string;
  receipt_number: string | null;
};

async function invoiceDocument(
  tx: ElevatedTx,
  ref: FinancialDocumentRef,
): Promise<FinancialDocument | null> {
  const invoice = await loadInvoiceRecord(tx, ref.orgId, ref.id);
  if (!invoice || invoice.status === 'draft') return null;
  const money = (value: string | bigint) =>
    documentMoney(value, invoice.currency, Number(invoice.minor_unit));
  const lines = rowsOf<{ description: string; total_minor: string }>(
    await tx.execute(sql`
      select description, total_minor::text from invoice_lines
      where invoice_id = ${invoice.id}::uuid and organization_id = ${ref.orgId}::uuid
      order by created_at, id
    `),
  );
  const [request] = rowsOf<{
    reference: string;
    receipt_number: string | null;
    pilot: string | null;
  }>(
    await tx.execute(sql`
      select reference,
             metadata->'charge'->'paymentReceipt'->>'number' as receipt_number,
             metadata->'charge'->'paymentReceipt'->>'pilot' as pilot
      from operational_requests
      where organization_id = ${ref.orgId}::uuid
        and metadata->'charge'->>'invoiceId' = ${invoice.id}
      limit 1
    `),
  );
  const rows: FinancialRow[] = [];
  const add = (ar: string, en: string, value: string | null | undefined) => {
    if (value && value.trim()) rows.push({ ar, en, value });
  };
  add('العميل', 'Customer', invoice.tenant_name);
  add('رقم العقد', 'Contract', invoice.contract_reference);
  add(
    'العقار والوحدة',
    'Property and unit',
    [invoice.property_ar, invoice.unit_code].filter(Boolean).join(' - '),
  );
  add('رقم الفاتورة', 'Invoice number', invoice.invoice_number);
  add('رقم الطلب', 'Request number', request?.reference);
  const issuer = invoice.issuer_ar || invoice.issuer_en || 'شركة بن حمود للتطوير';

  if (ref.kind === 'receipt') {
    const payments = rowsOf<PaymentRow>(
      await tx.execute(sql`
        select p.id, p.amount_minor::text, p.method, p.provider, p.received_at,
               r.receipt_number
        from payments p
        left join receipts r on r.payment_id = p.id and r.organization_id = p.organization_id
        where p.invoice_id = ${invoice.id}::uuid and p.organization_id = ${ref.orgId}::uuid
          and p.status = 'succeeded'
          ${ref.paymentId ? sql`and p.id = ${ref.paymentId}::uuid` : sql``}
        order by p.received_at, p.id
      `),
    );
    if (!payments.length && BigInt(invoice.paid_minor) <= 0n) return null;
    if (ref.paymentId && !payments.length) return null;
    const last = payments.at(-1);
    const received = last ? new Date(last.received_at) : new Date(invoice.issued_on);
    const fallback = last
      ? `RCP-${day(received).replaceAll('-', '').slice(2)}-${last.id.replaceAll('-', '').slice(0, 10).toUpperCase()}`
      : `RCP-${invoice.invoice_number}`;
    const number =
      last?.receipt_number ||
      (!ref.paymentId || request?.receipt_number === fallback
        ? request?.receipt_number
        : null) ||
      fallback;
    for (const line of lines) add('البيان', 'Description', line.description);
    for (const payment of payments) {
      add('تاريخ الدفعة', 'Payment date', day(payment.received_at));
      add('طريقة الدفع', 'Payment method', METHODS[payment.method] ?? payment.method);
      add('مبلغ الدفعة', 'Payment amount', money(payment.amount_minor));
    }
    const receivedAmount = ref.paymentId
      ? payments.reduce((sum, payment) => sum + BigInt(payment.amount_minor), 0n)
      : BigInt(invoice.paid_minor) > 0n
        ? BigInt(invoice.paid_minor)
        : payments.reduce((sum, payment) => sum + BigInt(payment.amount_minor), 0n);
    const remaining = BigInt(invoice.total_minor) - BigInt(invoice.paid_minor);
    const pilot =
      request?.pilot === 'true' || payments.some((payment) => payment.provider === 'bhd_pay_sandbox');
    return {
      kind: 'receipt',
      number,
      date: day(received),
      statusAr: 'تم الاستلام',
      statusEn: 'Received',
      cancelled: false,
      issuer,
      rows,
      totals: [
        { ar: 'المبلغ المستلم', en: 'Amount received', value: money(receivedAmount) },
        { ar: 'إجمالي الفاتورة', en: 'Invoice total', value: money(invoice.total_minor) },
        {
          ar: 'المبلغ المتبقي',
          en: 'Remaining balance',
          value: money(remaining > 0n ? remaining : 0n),
        },
      ],
      note: pilot ? 'دفعة تجريبية لم يُخصم فيها مبلغ حقيقي. / Test payment; no actual amount was charged.' : undefined,
    };
  }

  add('تاريخ الاستحقاق', 'Due date', day(invoice.due_on));
  for (const line of lines) {
    add('البيان', 'Description', `${line.description} — ${money(line.total_minor)}`);
  }
  const remaining = BigInt(invoice.total_minor) - BigInt(invoice.paid_minor);
  const status = STATUS[invoice.status] ?? [invoice.status, invoice.status];
  const cancelled = ['cancelled', 'canceled', 'void'].includes(invoice.status);
  return {
    kind: 'invoice',
    number: invoice.invoice_number,
    date: day(invoice.issued_on),
    statusAr: status[0],
    statusEn: status[1],
    cancelled,
    issuer,
    rows,
    totals: [
      { ar: 'المجموع قبل الضريبة', en: 'Subtotal', value: money(invoice.subtotal_minor) },
      { ar: 'الضريبة', en: 'Tax', value: money(invoice.tax_minor) },
      { ar: 'إجمالي الفاتورة', en: 'Invoice total', value: money(invoice.total_minor) },
      { ar: 'المدفوع', en: 'Paid', value: money(invoice.paid_minor) },
      {
        ar: 'المبلغ المستحق',
        en: 'Amount due',
        value: money(cancelled || remaining < 0n ? 0n : remaining),
      },
    ],
  };
}

async function leaseDocument(
  tx: ElevatedTx,
  ref: FinancialDocumentRef,
): Promise<FinancialDocument | null> {
  if (!ref.key || !isRentDocKey(ref.key)) return null;
  const [lease] = rowsOf<{
    tenant_party_id: string;
    tenant_name: string | null;
    issuer_ar: string | null;
    property_ar: string | null;
    unit_code: string | null;
    contract_reference: string | null;
  }>(
    await tx.execute(sql`
      select l.tenant_party_id, p.display_name as tenant_name,
             o.display_name_ar as issuer_ar, pr.name_ar as property_ar,
             un.code as unit_code, c.reference as contract_reference
      from leases l
      join organizations o on o.id = l.organization_id
      left join parties p on p.id = l.tenant_party_id and p.organization_id = l.organization_id
      left join units un on un.id = l.unit_id and un.organization_id = l.organization_id
      left join properties pr on pr.id = un.property_id and pr.organization_id = l.organization_id
      left join contracts c on c.id = l.contract_id and c.organization_id = l.organization_id
      where l.id = ${ref.id}::uuid and l.organization_id = ${ref.orgId}::uuid
    `),
  );
  if (!lease) return null;
  const { leaseStatementsInTx } = await import('@/lib/tenancy-neon');
  const statement = (
    await leaseStatementsInTx(tx, ref.orgId, [ref.id], lease.tenant_party_id)
  ).get(ref.id);
  if (!statement) return null;
  const subject = findRentDocSubject(statement.statement, ref.key);
  if (!subject) return null;
  if (subject.invoiceId) {
    const actual = await invoiceDocument(tx, {
      orgId: ref.orgId,
      source: 'invoice',
      id: subject.invoiceId,
      kind: ref.kind,
    });
    if (actual) return actual;
  }
  if (ref.kind === 'receipt' && BigInt(subject.paidMinor) <= 0n) return null;
  const money = (value: string) => documentMoney(value, statement.currency);
  const rows: FinancialRow[] = [
    { ar: 'العميل', en: 'Customer', value: lease.tenant_name || '—' },
    { ar: 'رقم العقد', en: 'Contract', value: lease.contract_reference || '—' },
    {
      ar: 'العقار والوحدة',
      en: 'Property and unit',
      value: [lease.property_ar, lease.unit_code].filter(Boolean).join(' - ') || '—',
    },
    { ar: 'البيان', en: 'Description', value: subject.label.ar },
    { ar: 'تاريخ الاستحقاق', en: 'Due date', value: day(subject.dueOn) },
  ];
  if (subject.periodFrom && subject.periodTo) {
    rows.push({
      ar: 'الفترة',
      en: 'Period',
      value: `${day(subject.periodFrom)} — ${day(subject.periodTo)}`,
    });
  }
  return {
    kind: ref.kind,
    number: rentDocNumber(ref.kind, lease.contract_reference, ref.id, ref.key),
    date: day(new Date()),
    statusAr: subject.status.ar,
    statusEn: subject.status.en,
    cancelled: false,
    issuer: lease.issuer_ar || 'شركة بن حمود للتطوير',
    rows,
    totals: [
      { ar: 'الإجمالي', en: 'Total', value: money(subject.amountMinor) },
      { ar: 'المدفوع', en: 'Paid', value: money(subject.paidMinor) },
      { ar: 'المبلغ المتبقي', en: 'Remaining balance', value: money(subject.outstandingMinor) },
    ],
  };
}

async function stayDocument(
  tx: ElevatedTx,
  ref: FinancialDocumentRef,
): Promise<FinancialDocument | null> {
  const [stay] = rowsOf<{
    reference_code: string;
    check_in_on: string;
    check_out_on: string;
    currency: string;
    minor_unit: number;
    subtotal_minor: string;
    fees_minor: string | null;
    tax_minor: string | null;
    total_minor: string;
    guest: string | null;
    property_ar: string | null;
    issuer_ar: string | null;
    paid_minor: string | null;
    paid_at: Date | string | null;
  }>(
    await tx.execute(sql`
      select b.reference_code, b.check_in_on::text, b.check_out_on::text,
             b.currency, b.minor_unit, b.subtotal_minor::text, b.fees_minor::text,
             b.tax_minor::text, b.total_minor::text,
             coalesce(nullif(b.pricing_snapshot_json->'guestContact'->>'displayName', ''), p.display_name) as guest,
             pr.name_ar as property_ar, o.display_name_ar as issuer_ar,
             (select sum(pi.amount_minor)::text from stay_payment_intents pi
               where pi.booking_id = b.id and pi.organization_id = b.organization_id
                 and pi.status = 'succeeded') as paid_minor,
             (select max(pi.updated_at) from stay_payment_intents pi
               where pi.booking_id = b.id and pi.organization_id = b.organization_id
                 and pi.status = 'succeeded') as paid_at
      from stay_bookings b
      join organizations o on o.id = b.organization_id
      left join properties pr on pr.id = b.property_id and pr.organization_id = b.organization_id
      left join parties p on p.id = b.guest_party_id and p.organization_id = b.organization_id
      where b.id = ${ref.id}::uuid and b.organization_id = ${ref.orgId}::uuid
    `),
  );
  if (!stay) return null;
  const paid = BigInt(stay.paid_minor ?? '0');
  if (ref.kind === 'receipt' && paid <= 0n) return null;
  const money = (value: string | bigint) =>
    documentMoney(value, stay.currency, Number(stay.minor_unit));
  const remaining = BigInt(stay.total_minor) - paid;
  return {
    kind: ref.kind,
    number: `${ref.kind === 'receipt' ? 'RCP' : 'INV'}-${stay.reference_code}`,
    date: day(stay.paid_at ?? new Date()),
    statusAr: ref.kind === 'receipt' ? 'تم الاستلام' : remaining <= 0n ? 'مسددة' : 'مستحقة',
    statusEn: ref.kind === 'receipt' ? 'Received' : remaining <= 0n ? 'Paid' : 'Issued',
    cancelled: false,
    issuer: stay.issuer_ar || 'شركة بن حمود للتطوير',
    rows: [
      { ar: 'العميل', en: 'Customer', value: stay.guest || '—' },
      { ar: 'رقم الحجز', en: 'Booking reference', value: stay.reference_code },
      { ar: 'العقار', en: 'Property', value: stay.property_ar || '—' },
      { ar: 'تاريخ الوصول', en: 'Check-in', value: day(stay.check_in_on) },
      { ar: 'تاريخ المغادرة', en: 'Check-out', value: day(stay.check_out_on) },
    ],
    totals: [
      { ar: 'إجمالي الحجز', en: 'Booking total', value: money(stay.total_minor) },
      { ar: 'المدفوع', en: 'Paid', value: money(paid) },
      {
        ar: 'المبلغ المتبقي',
        en: 'Remaining balance',
        value: money(remaining > 0n ? remaining : 0n),
      },
    ],
  };
}

export async function loadFinancialDocument(
  tx: ElevatedTx,
  ref: FinancialDocumentRef,
): Promise<FinancialDocument | null> {
  if (ref.source === 'invoice') return invoiceDocument(tx, ref);
  if (ref.source === 'lease') return leaseDocument(tx, ref);
  return stayDocument(tx, ref);
}

export type DeliveryContext = {
  orgId: string | null;
  aggregateType: string;
  aggregateId: string;
  occurredAt: Date | string;
};

const RECEIPT_WORDS =
  /تم سداد|تم استلام الدفعة|استلمنا دفعتك|سجّلنا دفعة|تم تسجيل دفعة|إيصال قبض|إيصال استلام|تم السداد|تم دفع عربون|عربون مدفوع|payment received|payment confirmation|receipt for/i;
const CLAIM_WORDS =
  /مطالبة|فاتورة|مستحقات|موعد السداد|دفعة.*تستحق|سداد|payment link|invoice|amount due|overdue/i;

/**
 * Finds the invoices or receipts an outgoing message refers to, restricted to its organization.
 * Explicit references are preferred; older queued messages are resolved from their content.
 */
export async function resolveDeliveryDocuments(
  tx: ElevatedTx,
  context: DeliveryContext,
  content: {
    subject?: string | undefined;
    title?: string | undefined;
    text: string;
    urls?: readonly string[] | undefined;
    /** System-generated details; user-written message text must not grant access to documents. */
    documentDetails?: readonly { label: string; value: string }[] | undefined;
    paymentInvoiceId?: string | undefined;
    financialDocuments?: FinancialDocumentRef[] | undefined;
    templateId?: string | undefined;
  },
): Promise<EmailDocumentLink[]> {
  const orgId = context.orgId;
  if (!orgId || !isDocumentUuid(orgId)) return [];
  const found: FinancialDocumentRef[] = [];
  const add = (ref: FinancialDocumentRef) => {
    if (ref.orgId !== orgId) return;
    if (
      !found.some(
        (item) =>
          item.source === ref.source &&
          item.id === ref.id &&
          item.kind === ref.kind &&
          item.key === ref.key &&
          item.paymentId === ref.paymentId,
      )
    ) {
      found.push(ref);
    }
  };

  const heading = `${content.subject ?? ''} ${content.title ?? ''}`;
  const all = `${heading}\n${content.text}\n${(content.urls ?? []).join('\n')}`;
  const receipt =
    RECEIPT_WORDS.test(heading) ||
    ['rent-collection-neon-1', 'tenant-charges-neon-2', 'maintenance-payment-core-3', 'stay-payment-receipt'].includes(
      content.templateId ?? '',
    );
  const kind: 'invoice' | 'receipt' = receipt ? 'receipt' : 'invoice';

  if (content.financialDocuments?.length) {
    content.financialDocuments.forEach(add);
  } else {
    if (content.paymentInvoiceId) {
      add({ orgId, source: 'invoice', id: content.paymentInvoiceId, kind: 'invoice' });
    }
    const rentPattern =
      /\/(?:tenant\/invoices|owner\/rent-documents)\/([0-9a-f-]{36})\/([a-z0-9-]+)\?doc=(invoice|receipt)/gi;
    for (const match of all.matchAll(rentPattern)) {
      if (isDocumentUuid(match[1]) && isRentDocKey(match[2]!)) {
        add({
          orgId,
          source: 'lease',
          id: match[1]!,
          key: match[2]!,
          kind: match[3] === 'receipt' ? 'receipt' : 'invoice',
        });
      }
    }
    const maintenanceReceipt =
      /\/maintenance-receipt\/([0-9a-f-]{36})/i.exec(all)?.[1] ?? null;
    if (maintenanceReceipt && isDocumentUuid(maintenanceReceipt)) {
      const [request] = rowsOf<{ invoice_id: string | null }>(
        await tx.execute(sql`
          select metadata->'charge'->>'invoiceId' as invoice_id
          from operational_requests
          where id = ${maintenanceReceipt}::uuid and organization_id = ${orgId}::uuid
        `),
      );
      if (isDocumentUuid(request?.invoice_id)) {
        add({ orgId, source: 'invoice', id: request.invoice_id, kind: 'receipt' });
      }
    }

    if (receipt || CLAIM_WORDS.test(heading) || CLAIM_WORDS.test(content.text)) {
      const trusted = [
        heading,
        ...(content.documentDetails ?? [])
          .filter((item) => /فاتورة|فواتير|إيصال|invoice|receipt/i.test(item.label))
          .map((item) => item.value),
      ].join('\n');
      const candidates = [
        ...new Set(
          (trusted.match(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/g) ?? []).filter(
            (value) => value.length <= 100,
          ),
        ),
      ].slice(0, 30);
      if (candidates.length) {
        const rows = rowsOf<{ id: string; status: string; paid_minor: string }>(
          await tx.execute(sql`
            select id, status::text as status, paid_minor::text
            from invoices
            where organization_id = ${orgId}::uuid
              and invoice_number = any(${`{${candidates.map((c) => `"${c}"`).join(',')}}`}::text[])
              and status::text <> 'draft'
            limit 10
          `),
        );
        for (const row of rows) {
          if (receipt) {
            if (BigInt(row.paid_minor) > 0n) {
              add({ orgId, source: 'invoice', id: row.id, kind: 'receipt' });
            }
          } else if (
            ['issued', 'partially_paid', 'overdue'].includes(row.status) &&
            (CLAIM_WORDS.test(heading) || /سداد|دفع|مستحق|payment|pay\b/i.test(content.text))
          ) {
            add({ orgId, source: 'invoice', id: row.id, kind: 'invoice' });
          }
        }
      }

      if (
        !found.length &&
        isDocumentUuid(context.aggregateId) &&
        ['invoice', 'accounting_invoice', 'accounting_receipt'].includes(context.aggregateType)
      ) {
        const invoice = await loadInvoiceRecord(tx, orgId, context.aggregateId);
        if (invoice) {
          const wanted =
            context.aggregateType === 'accounting_receipt'
              ? 'receipt'
              : context.aggregateType === 'accounting_invoice'
                ? 'invoice'
                : kind;
          if (wanted === 'invoice' || BigInt(invoice.paid_minor) > 0n) {
            add({ orgId, source: 'invoice', id: invoice.id, kind: wanted });
          }
        }
      }
      if (
        !found.length &&
        context.aggregateType === 'stay_booking' &&
        receipt &&
        isDocumentUuid(context.aggregateId)
      ) {
        add({ orgId, source: 'stay', id: context.aggregateId, kind: 'receipt' });
      }
    }
  }

  const links: EmailDocumentLink[] = [];
  for (const ref of found.slice(0, 10)) {
    // Resolve a lightweight reference for the label; the download route builds the full document.
    let reference: string | undefined;
    if (ref.source === 'invoice') {
      const [row] = rowsOf<{ invoice_number: string; status: string; paid_minor: string }>(
        await tx.execute(sql`
          select invoice_number, status::text as status, paid_minor::text
          from invoices where id = ${ref.id}::uuid and organization_id = ${orgId}::uuid
        `),
      );
      if (!row || row.status === 'draft') continue;
      if (ref.kind === 'receipt' && BigInt(row.paid_minor) <= 0n) continue;
      reference = row.invoice_number;
    } else if (ref.source === 'lease') {
      const [row] = rowsOf<{ id: string }>(
        await tx.execute(sql`
          select id from leases where id = ${ref.id}::uuid and organization_id = ${orgId}::uuid
        `),
      );
      if (!row) continue;
    } else {
      const [row] = rowsOf<{ reference_code: string }>(
        await tx.execute(sql`
          select reference_code from stay_bookings
          where id = ${ref.id}::uuid and organization_id = ${orgId}::uuid
        `),
      );
      if (!row) continue;
      reference = row.reference_code;
    }
    links.push({
      kind: ref.kind,
      url: financialDocumentUrl(ref, context.occurredAt),
      ...(reference ? { reference } : {}),
    });
  }
  return links;
}
