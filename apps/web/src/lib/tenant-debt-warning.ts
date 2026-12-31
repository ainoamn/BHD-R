import { chargeCategoryOf } from '@/lib/tenant-charges-shared';
import { arrearsLabel, type ArrearsCategory, type LeaseStatement } from '@/lib/tenant-ledger';

export type DebtWarningLine = {
  kind: 'invoice' | 'utility' | 'statement';
  title: string;
  amountMinor: string;
  currency: string;
  dueOn: string | null;
  overdue: boolean;
  invoiceNumber?: string | null;
  leaseId?: string | null;
  accountId?: string | null;
  propertyId?: string | null;
  unitId?: string | null;
  periodYear?: number | null;
  periodMonth?: number | null;
  serviceCode?: string | null;
};

export type DebtWarningItem = {
  category: ArrearsCategory;
  amountMinor: string;
  currency: string;
  overdue: boolean;
  lines?: DebtWarningLine[];
};

const OPEN = new Set(['issued', 'partially_paid', 'overdue']);

export function unpaidLinkedInvoices(statement: LeaseStatement) {
  return (statement.overdueLinkedInvoices ?? []).flatMap((item) => {
    const line = statement.lines.find((entry) => entry.key === item.key);
    if (!line) return [item];
    if (line.status === 'paid') return [];
    const invoice = line.linkedInvoice;
    let amount = BigInt(item.amountMinor);
    if (invoice) {
      const remaining = BigInt(invoice.totalMinor) - BigInt(line.paidMinor);
      if (remaining < amount) amount = remaining;
    }
    return amount > 0n ? [{ ...item, amountMinor: amount.toString() }] : [];
  });
}

function statementLine(
  item: { amountMinor: string; dueOn: string; invoiceNumber: string | null },
  currency: string,
  leaseId?: string | null,
): DebtWarningLine {
  return {
    kind: item.invoiceNumber ? 'invoice' : 'statement',
    title: item.invoiceNumber || item.dueOn,
    amountMinor: item.amountMinor,
    currency,
    dueOn: item.dueOn,
    overdue: true,
    invoiceNumber: item.invoiceNumber,
    leaseId: leaseId ?? null,
  };
}

/** Overdue amounts and unpaid service charges that need the landlord's and tenant's attention. */
export function statementDebtWarnings(
  statement: LeaseStatement,
  currency: string,
  leaseId?: string | null,
): DebtWarningItem[] {
  const items: DebtWarningItem[] = statement.arrears.items
    .filter((item) => BigInt(item.amountMinor || '0') > 0n)
    .map((item) => ({
      category: item.category,
      amountMinor: item.amountMinor,
      currency,
      overdue: true,
      lines: [statementLine(item, currency, leaseId)],
    }));
  for (const item of unpaidLinkedInvoices(statement)) {
    items.push({
      category: item.category,
      amountMinor: item.amountMinor,
      currency,
      overdue: true,
      lines: [statementLine(item, currency, leaseId)],
    });
  }
  const counted = new Set(statement.arrears.items.map((item) => item.invoiceId).filter(Boolean));
  for (const invoice of statement.otherInvoices) {
    const category = chargeCategoryOf(invoice.number);
    if (!category || counted.has(invoice.id) || !OPEN.has(invoice.status)) continue;
    const left = BigInt(invoice.totalMinor || '0') - BigInt(invoice.paidMinor || '0');
    if (left > 0n) {
      items.push({
        category,
        amountMinor: left.toString(),
        currency,
        overdue: false,
        lines: [
          {
            kind: 'invoice',
            title: invoice.number,
            amountMinor: left.toString(),
            currency,
            dueOn: invoice.dueOn,
            overdue: false,
            invoiceNumber: invoice.number,
            leaseId: leaseId ?? null,
          },
        ],
      });
    }
  }
  return items;
}

export function groupDebtWarnings(items: DebtWarningItem[]) {
  const groups = new Map<string, DebtWarningItem>();
  for (const item of items) {
    const key = `${item.category}:${item.currency}`;
    const current = groups.get(key);
    if (current) {
      current.amountMinor = (BigInt(current.amountMinor) + BigInt(item.amountMinor)).toString();
      current.overdue ||= item.overdue;
      current.lines = [...(current.lines ?? []), ...(item.lines ?? [])];
    } else {
      groups.set(key, { ...item, lines: item.lines ? [...item.lines] : [] });
    }
  }
  return [...groups.values()];
}

export function debtWarningLabel(category: ArrearsCategory, ar: boolean): string {
  return arrearsLabel(category, ar) || (ar ? 'فاتورة أخرى' : 'Other invoice');
}

export function debtChipLabel(category: ArrearsCategory, ar: boolean): string {
  if (category === 'rent') return ar ? 'إيجار' : 'Rent';
  if (category === 'electricity') return ar ? 'كهرباء' : 'Electricity';
  if (category === 'water') return ar ? 'ماء' : 'Water';
  if (category === 'vat') return ar ? 'ضريبة' : 'VAT';
  if (category === 'cheque') return ar ? 'شيك' : 'Cheque';
  if (category === 'maintenance') return ar ? 'صيانة' : 'Maintenance';
  return debtWarningLabel(category, ar);
}

const OPEN_INVOICE = new Set(['issued', 'partially_paid', 'overdue']);

function remainingMinor(total: string | number | bigint, paid: string | number | bigint): bigint {
  const left = BigInt(total || 0) - BigInt(paid || 0);
  return left > 0n ? left : 0n;
}

function invoiceOverdue(status: string, dueOn: string | null, today: string): boolean {
  return status === 'overdue' || Boolean(dueOn && dueOn < today);
}

/** Unpaid rent and charge invoices, including overdue rent whose cheque is still held. */
export function invoiceDebtWarnings(
  invoices: Array<{
    number: string;
    status: string;
    dueOn: string | null;
    totalMinor: string;
    paidMinor: string;
    currency: string;
    leaseId?: string | null;
  }>,
  today: string,
): DebtWarningItem[] {
  return invoices.flatMap((invoice) => {
    if (!OPEN_INVOICE.has(invoice.status)) return [];
    const left = remainingMinor(invoice.totalMinor, invoice.paidMinor);
    if (left <= 0n) return [];
    const currency = invoice.currency || 'OMR';
    const overdue = invoiceOverdue(invoice.status, invoice.dueOn, today);
    return [
      {
        category: chargeCategoryOf(invoice.number) ?? 'rent',
        amountMinor: left.toString(),
        currency,
        overdue,
        lines: [
          {
            kind: 'invoice' as const,
            title: invoice.number,
            amountMinor: left.toString(),
            currency,
            dueOn: invoice.dueOn,
            overdue,
            invoiceNumber: invoice.number,
            leaseId: invoice.leaseId ?? null,
          },
        ],
      },
    ];
  });
}

function utilityCategory(serviceCode: string): ArrearsCategory {
  if (serviceCode === 'electricity') return 'electricity';
  if (serviceCode === 'water' || serviceCode === 'water_sewage' || serviceCode === 'sewage') {
    return 'water';
  }
  if (serviceCode === 'internet') return 'service';
  return 'service';
}

/** Unpaid utility bills that belong to the tenant. */
export function utilityBillDebtWarnings(
  bills: Array<{
    serviceCode: string;
    dueOn: string | null;
    amountMinor: string;
    paidMinor: string;
    currency: string;
    accountId?: string | null;
    propertyId?: string | null;
    unitId?: string | null;
    periodYear?: number | null;
    periodMonth?: number | null;
  }>,
  today: string,
): DebtWarningItem[] {
  return bills.flatMap((bill) => {
    const left = remainingMinor(bill.amountMinor, bill.paidMinor);
    if (left <= 0n) return [];
    const currency = bill.currency || 'OMR';
    const overdue = Boolean(bill.dueOn && bill.dueOn <= today);
    const period =
      bill.periodYear && bill.periodMonth
        ? `${bill.periodYear}-${String(bill.periodMonth).padStart(2, '0')}`
        : bill.dueOn || '';
    return [
      {
        category: utilityCategory(bill.serviceCode),
        amountMinor: left.toString(),
        currency,
        overdue,
        lines: [
          {
            kind: 'utility' as const,
            title: period,
            amountMinor: left.toString(),
            currency,
            dueOn: bill.dueOn,
            overdue,
            accountId: bill.accountId ?? null,
            propertyId: bill.propertyId ?? null,
            unitId: bill.unitId ?? null,
            periodYear: bill.periodYear ?? null,
            periodMonth: bill.periodMonth ?? null,
            serviceCode: bill.serviceCode,
          },
        ],
      },
    ];
  });
}

/**
 * Invoice and bill amounts are the source of truth. Statement items fill gaps such as
 * bounced cheques or overdue rent that has no invoice yet.
 */
export function mergeRequestDebtWarnings(
  statementItems: DebtWarningItem[],
  invoiceItems: DebtWarningItem[],
  billItems: DebtWarningItem[],
): DebtWarningItem[] {
  const items = [...invoiceItems];
  const covered = new Set(items.map((item) => `${item.category}:${item.currency}`));
  for (const item of billItems) {
    const key = `${item.category}:${item.currency}`;
    if (covered.has(key)) continue;
    items.push(item);
    covered.add(key);
  }
  for (const item of statementItems) {
    const key = `${item.category}:${item.currency}`;
    if (covered.has(key)) continue;
    items.push(item);
    covered.add(key);
  }
  return groupDebtWarnings(items);
}

export function utilityReportHref(
  line: DebtWarningLine,
  fallbackService?: string | null,
): string | null {
  if (line.kind !== 'utility') return null;
  const params = new URLSearchParams();
  if (line.propertyId) params.set('propertyId', line.propertyId);
  if (line.unitId) params.set('unitId', line.unitId);
  const service = line.serviceCode || fallbackService;
  if (service) params.set('service', service);
  if (line.periodYear) params.set('year', String(line.periodYear));
  if (line.periodMonth) params.set('month', String(line.periodMonth));
  const query = params.toString();
  return query ? `/owner/property-utilities?${query}` : '/owner/property-utilities';
}
