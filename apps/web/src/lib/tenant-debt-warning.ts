import { chargeCategoryOf } from '@/lib/tenant-charges-shared';
import { arrearsLabel, type ArrearsCategory, type LeaseStatement } from '@/lib/tenant-ledger';

export type DebtWarningItem = {
  category: ArrearsCategory;
  amountMinor: string;
  currency: string;
  overdue: boolean;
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

/** Overdue amounts and unpaid service charges that need the landlord's and tenant's attention. */
export function statementDebtWarnings(statement: LeaseStatement, currency: string): DebtWarningItem[] {
  const items: DebtWarningItem[] = statement.arrears.items
    .filter((item) => BigInt(item.amountMinor || '0') > 0n)
    .map((item) => ({
      category: item.category,
      amountMinor: item.amountMinor,
      currency,
      overdue: true,
    }));
  for (const item of unpaidLinkedInvoices(statement)) {
    items.push({
      category: item.category,
      amountMinor: item.amountMinor,
      currency,
      overdue: true,
    });
  }
  const counted = new Set(statement.arrears.items.map((item) => item.invoiceId).filter(Boolean));
  for (const invoice of statement.otherInvoices) {
    const category = chargeCategoryOf(invoice.number);
    if (!category || counted.has(invoice.id) || !OPEN.has(invoice.status)) continue;
    const left = BigInt(invoice.totalMinor || '0') - BigInt(invoice.paidMinor || '0');
    if (left > 0n) {
      items.push({ category, amountMinor: left.toString(), currency, overdue: false });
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
    } else {
      groups.set(key, { ...item });
    }
  }
  return [...groups.values()];
}

export function debtWarningLabel(category: ArrearsCategory, ar: boolean): string {
  return arrearsLabel(category, ar) || (ar ? 'فاتورة أخرى' : 'Other invoice');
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
  }>,
  today: string,
): DebtWarningItem[] {
  return invoices.flatMap((invoice) => {
    if (!OPEN_INVOICE.has(invoice.status)) return [];
    const left = remainingMinor(invoice.totalMinor, invoice.paidMinor);
    if (left <= 0n) return [];
    return [
      {
        category: chargeCategoryOf(invoice.number) ?? 'rent',
        amountMinor: left.toString(),
        currency: invoice.currency || 'OMR',
        overdue: invoiceOverdue(invoice.status, invoice.dueOn, today),
      },
    ];
  });
}

function utilityCategory(serviceCode: string): ArrearsCategory {
  if (serviceCode === 'electricity' || serviceCode === 'water') return serviceCode;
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
  }>,
  today: string,
): DebtWarningItem[] {
  return bills.flatMap((bill) => {
    const left = remainingMinor(bill.amountMinor, bill.paidMinor);
    if (left <= 0n) return [];
    return [
      {
        category: utilityCategory(bill.serviceCode),
        amountMinor: left.toString(),
        currency: bill.currency || 'OMR',
        overdue: Boolean(bill.dueOn && bill.dueOn <= today),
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
