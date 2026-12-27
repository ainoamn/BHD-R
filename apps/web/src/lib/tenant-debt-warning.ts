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
