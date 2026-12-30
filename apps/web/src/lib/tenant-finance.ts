/** Client-safe rent, utility, and contract totals for the tenant dashboard. */

import { formatMoney } from '@/lib/format';
import {
  buildRenewalIntentItems,
  type MyTenancy,
  type TenancyInvoice,
  type TenancyUtilityBill,
} from '@/lib/tenancy-shared';

const OPEN_INVOICE = new Set(['issued', 'partially_paid', 'overdue']);
const LIVE_LEASE = new Set(['active', 'cancel_requested', 'clearance_pending']);
const ENDED_LEASE = new Set(['ended', 'cancelled', 'terminated']);

export type TenantMoneyStats = {
  paid: string;
  remaining: string;
  overdue: string;
  due: string;
  deferred: string;
  contractTotal: string;
  hasPaid: boolean;
  hasRemaining: boolean;
  hasOverdue: boolean;
  hasDue: boolean;
  hasDeferred: boolean;
  paidTotal: bigint;
  remainingTotal: bigint;
  overdueTotal: bigint;
  contractTotalMinor: bigint;
};

export type TenantContractStats = {
  contractTotal: string;
  paidToDate: string;
  active: number;
  expired: number;
  needsRenewal: number;
};

type MoneyBucket = {
  paid: bigint;
  overdue: bigint;
  due: bigint;
  deferred: bigint;
  contractTotal: bigint;
};

/** Calendar day in Oman, YYYY-MM-DD. */
export function muscatTodayIso(now = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
}

/** Normalize dates, Date strings, and ISO timestamps to YYYY-MM-DD. */
export function isoDay(value: string | Date | null | undefined): string {
  if (!value) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
  }
  return '';
}

function plusDaysIso(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function emptyBucket(): MoneyBucket {
  return { paid: 0n, overdue: 0n, due: 0n, deferred: 0n, contractTotal: 0n };
}

function addMinor(map: Map<string, bigint>, currency: string, value: bigint) {
  if (!currency || value === 0n) return;
  map.set(currency, (map.get(currency) ?? 0n) + value);
}

function formatMoneyMap(
  map: Map<string, bigint>,
  locale: string,
  zeroCurrency: string | null,
): string {
  const parts = [...map.entries()]
    .filter(([, value]) => value !== 0n)
    .map(([currency, value]) => formatMoney(value.toString(), currency, locale));
  if (parts.length) return parts.join(' · ');
  return zeroCurrency ? formatMoney('0', zeroCurrency, locale) : '—';
}

function invoiceLeft(invoice: Pick<TenancyInvoice, 'totalMinor' | 'paidMinor'>): bigint {
  const left = BigInt(invoice.totalMinor || '0') - BigInt(invoice.paidMinor || '0');
  return left > 0n ? left : 0n;
}

function invoiceIsOverdue(
  invoice: Pick<TenancyInvoice, 'status' | 'dueOn'>,
  today: string,
): boolean {
  if (!OPEN_INVOICE.has(invoice.status) && invoice.status !== 'overdue') return false;
  const due = isoDay(invoice.dueOn);
  return invoice.status === 'overdue' || Boolean(due && due < today);
}

function addOpenAmount(
  row: MoneyBucket,
  left: bigint,
  dueOn: string,
  soon: string,
  overdue: boolean,
) {
  if (left <= 0n) return;
  if (overdue) row.overdue += left;
  else if (dueOn && dueOn > soon) row.deferred += left;
  else row.due += left;
}

function finishStats(
  byCurrency: Map<string, MoneyBucket>,
  locale: string,
  zeroCurrency: string | null,
): TenantMoneyStats {
  const paid = new Map<string, bigint>();
  const overdue = new Map<string, bigint>();
  const due = new Map<string, bigint>();
  const deferred = new Map<string, bigint>();
  const remaining = new Map<string, bigint>();
  const contractTotal = new Map<string, bigint>();
  for (const [currency, row] of byCurrency) {
    addMinor(paid, currency, row.paid);
    addMinor(overdue, currency, row.overdue);
    addMinor(due, currency, row.due);
    addMinor(deferred, currency, row.deferred);
    addMinor(remaining, currency, row.overdue + row.due + row.deferred);
    addMinor(contractTotal, currency, row.contractTotal);
  }
  const has = (map: Map<string, bigint>) => [...map.values()].some((value) => value !== 0n);
  const sum = (map: Map<string, bigint>) => [...map.values()].reduce((total, value) => total + value, 0n);
  return {
    paid: formatMoneyMap(paid, locale, zeroCurrency),
    remaining: formatMoneyMap(remaining, locale, zeroCurrency),
    overdue: formatMoneyMap(overdue, locale, zeroCurrency),
    due: formatMoneyMap(due, locale, zeroCurrency),
    deferred: formatMoneyMap(deferred, locale, zeroCurrency),
    contractTotal: formatMoneyMap(contractTotal, locale, zeroCurrency),
    hasPaid: has(paid),
    hasRemaining: has(remaining),
    hasOverdue: has(overdue),
    hasDue: has(due),
    hasDeferred: has(deferred),
    paidTotal: sum(paid),
    remainingTotal: sum(remaining),
    overdueTotal: sum(overdue),
    contractTotalMinor: sum(contractTotal),
  };
}

/** Rent invoices and lease statements only. Utility bills stay out of these totals. */
export function tenantRentFinance(
  data: MyTenancy,
  locale: string,
  today = muscatTodayIso(),
): TenantMoneyStats {
  const soon = plusDaysIso(today, 14);
  const byCurrency = new Map<string, MoneyBucket>();
  const bucket = (currency: string) => {
    let row = byCurrency.get(currency);
    if (!row) {
      row = emptyBucket();
      byCurrency.set(currency, row);
    }
    return row;
  };

  for (const item of data.statements) {
    if (item.fromStay) continue;
    const row = bucket(item.currency);
    const statement = item.statement;
    row.paid += BigInt(statement.paidMinor || '0');
    row.contractTotal += BigInt(statement.contractTotalMinor || '0');
    for (const line of statement.lines) {
      if (line.outsideTotal) continue;
      const left = BigInt(line.amountMinor || '0') - BigInt(line.paidMinor || '0');
      if (left <= 0n) continue;
      if (line.status === 'paid' || line.status === 'stopped') continue;
      const dueOn = isoDay(line.dueOn);
      const overdue =
        line.status === 'overdue' ||
        line.status === 'bounced' ||
        (Boolean(dueOn && dueOn < today) && line.status !== 'collecting');
      addOpenAmount(row, left, dueOn, soon, overdue);
    }
    for (const invoice of statement.otherInvoices) {
      const left = invoiceLeft(invoice);
      if (left <= 0n || (!OPEN_INVOICE.has(invoice.status) && invoice.status !== 'overdue')) continue;
      addOpenAmount(
        row,
        left,
        isoDay(invoice.dueOn),
        soon,
        invoiceIsOverdue(invoice, today),
      );
    }
  }

  const covered = new Set(
    data.statements.flatMap((item) => [
      ...item.statement.otherInvoices.map((invoice) => invoice.id),
      ...item.statement.lines
        .map((line) => line.invoiceId)
        .filter((id): id is string => Boolean(id)),
    ]),
  );
  for (const invoice of data.invoices) {
    if (covered.has(invoice.id)) continue;
    const row = bucket(invoice.currency);
    const paid = BigInt(invoice.paidMinor || '0');
    const total = BigInt(invoice.totalMinor || '0');
    row.paid += paid > total ? total : paid;
    const left = invoiceLeft(invoice);
    if (left <= 0n) continue;
    if (!OPEN_INVOICE.has(invoice.status) && invoice.status !== 'overdue') continue;
    addOpenAmount(row, left, isoDay(invoice.dueOn), soon, invoiceIsOverdue(invoice, today));
  }

  const zeroCurrency =
    data.statements[0]?.currency ?? data.invoices[0]?.currency ?? data.payments[0]?.currency ?? null;
  return finishStats(byCurrency, locale, zeroCurrency);
}

export function utilityBillIsOverdue(bill: TenancyUtilityBill, today = muscatTodayIso()): boolean {
  const left = BigInt(bill.amountMinor || '0') - BigInt(bill.paidMinor || '0');
  if (left <= 0n) return false;
  const due = isoDay(bill.dueOn);
  return bill.status === 'overdue' || Boolean(due && due < today);
}

/** Utility bills only. */
export function tenantUtilityFinance(
  data: MyTenancy,
  locale: string,
  today = muscatTodayIso(),
): TenantMoneyStats {
  const soon = plusDaysIso(today, 14);
  const byCurrency = new Map<string, MoneyBucket>();
  const bucket = (currency: string) => {
    let row = byCurrency.get(currency);
    if (!row) {
      row = emptyBucket();
      byCurrency.set(currency, row);
    }
    return row;
  };
  for (const bill of data.utilityBills ?? []) {
    const row = bucket(bill.currency);
    const total = BigInt(bill.amountMinor || '0');
    const paidAmt = BigInt(bill.paidMinor || '0');
    const settled = paidAmt > total ? total : paidAmt;
    const left = total - settled;
    row.paid += settled;
    row.contractTotal += total;
    if (left <= 0n) continue;
    addOpenAmount(row, left, isoDay(bill.dueOn), soon, utilityBillIsOverdue(bill, today));
  }
  const zeroCurrency = data.utilityBills?.[0]?.currency ?? data.statements[0]?.currency ?? null;
  return finishStats(byCurrency, locale, zeroCurrency);
}

export function tenantContractStats(
  data: MyTenancy,
  locale: string,
  today = muscatTodayIso(),
): TenantContractStats {
  const rent = tenantRentFinance(data, locale, today);
  const leases = data.leases.filter((lease) => !lease.fromStay);
  const active = leases.filter((lease) => {
    const ends = isoDay(lease.endsOn);
    return LIVE_LEASE.has(lease.status) && (!ends || ends >= today);
  }).length;
  const expired = leases.filter((lease) => {
    const ends = isoDay(lease.endsOn);
    return ENDED_LEASE.has(lease.status) || Boolean(ends && ends < today);
  }).length;
  return {
    contractTotal: rent.contractTotal,
    paidToDate: rent.paid,
    active,
    expired,
    needsRenewal: buildRenewalIntentItems(data, today).length,
  };
}

export function collectionPercent(paid: bigint, remaining: bigint): number {
  const total = paid + remaining;
  if (total <= 0n) return 100;
  return Number((paid * 100n) / total);
}
