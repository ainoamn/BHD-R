'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { ApiError, browserNextMutation } from '@/lib/api';
import { downloadUtilityExport, utilityTabQuery } from '@/lib/property-utilities-download';
import { PropertyUtilitiesBillDialog } from '@/components/property-utilities-bill-dialog';
import { PropertyUtilitiesStatementDialog } from '@/components/property-utilities-statement';
import { OpsThFilterHeader } from '@/components/ops-th-filter-header';
import {
  emptyOpsColumnFilter,
  matchesOpsColumnFilter,
  opsColumnFilterActive,
  type OpsColumnFilterKind,
  type OpsColumnTableFilter,
} from '@/lib/ops-column-table';
import { formatMoney, toMinorUnits } from '@/lib/format';
import type { CurrencyCode } from '@bhd-r/contracts';
import {
  periodLabel,
  utilityAccountIncomplete,
  utilityError,
  utilityRemainingMinor,
  type UtilityAccountRow,
  type UtilityBoard,
  type UtilityQuery,
} from '@/lib/property-utilities-shared';
import {
  DEFAULT_UTILITY_PROVIDERS,
  inquiryUrlForLocale,
  utilityProviderForService,
  type UtilityInquiryResult,
} from '@/lib/property-utilities-providers';
import '@/app/property-utilities.css';

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function queryFrom(params: URLSearchParams): UtilityQuery {
  const pick = (key: string) => params.get(key)?.trim() || undefined;
  const query: UtilityQuery = {};
  const propertyId = pick('propertyId');
  const unitId = pick('unitId');
  const service = pick('service');
  const year = pick('year');
  const month = pick('month');
  const from = pick('from');
  const to = pick('to');
  const contract = pick('contract');
  const view = pick('view');
  if (propertyId) query.propertyId = propertyId;
  if (unitId) query.unitId = unitId;
  if (service) query.service = service;
  if (year) query.year = year;
  if (month) query.month = month;
  if (from) query.from = from;
  if (to) query.to = to;
  if (contract) query.contract = contract;
  if (view) query.view = view;
  return query;
}

function paramsOf(query: UtilityQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

function scopeOf(query: UtilityQuery): UtilityQuery {
  const scope = { ...query };
  delete scope.service;
  return scope;
}

const boardCache = new Map<string, UtilityBoard>();

function printHref(locale: string, portal: string, query: UtilityQuery, au: string): string {
  const params = new URLSearchParams(paramsOf(query));
  if (au) params.set('au', au);
  const search = params.toString();
  return `/${locale}/${portal}/property-utilities/print${search ? `?${search}` : ''}`;
}

function serviceLabel(code: string, nameAr: string, nameEn: string, ar: boolean) {
  if (code === 'water_sewage') return ar ? 'الماء' : 'Water';
  return ar ? nameAr : nameEn;
}

type FilterColumn = {
  key: string;
  label: string;
  kind: OpsColumnFilterKind;
  selectOptions?: Array<{ value: string; ar: string; en: string }>;
};

function filterDefs(columns: FilterColumn[]) {
  return columns.map((column) => ({
    key: column.key,
    format:
      column.kind === 'date'
        ? 'date'
        : column.kind === 'select'
          ? 'status'
          : column.kind === 'none'
            ? 'thumb'
            : undefined,
  }));
}

function applyColumnFilter<T>(
  rows: T[],
  filter: OpsColumnTableFilter,
  columns: FilterColumn[],
  locale: 'ar' | 'en',
  valuesOf: (row: T) => Record<string, string>,
  formatOf?: (key: string) => string | undefined,
) {
  const defs = filterDefs(columns);
  const matched = rows.filter((row) =>
    matchesOpsColumnFilter(valuesOf(row), filter, defs, (item, key) => item[key]),
  );
  if (!filter.sortKey) return matched;
  const dir = filter.sortDir === 'asc' ? 1 : -1;
  const format = formatOf?.(filter.sortKey);
  return [...matched].sort((left, right) => {
    const leftValue = valuesOf(left)[filter.sortKey] ?? '';
    const rightValue = valuesOf(right)[filter.sortKey] ?? '';
    if (format === 'count' || format === 'money') {
      const leftNumber = Number(leftValue);
      const rightNumber = Number(rightValue);
      return ((Number.isFinite(leftNumber) ? leftNumber : 0) - (Number.isFinite(rightNumber) ? rightNumber : 0)) * dir;
    }
    if (format === 'date') return leftValue.slice(0, 10).localeCompare(rightValue.slice(0, 10)) * dir;
    return (
      leftValue.localeCompare(rightValue, locale === 'ar' ? 'ar' : 'en', {
        numeric: true,
        sensitivity: 'base',
      }) * dir
    );
  });
}

export function PropertyUtilitiesBoard({
  locale,
  portal,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
}) {
  const ar = locale === 'ar';
  const search = useSearchParams();
  const tabAu = search.get('au')?.trim() || '';
  const initial = useMemo(() => queryFrom(search), [search]);
  const [query, setQuery] = useState<UtilityQuery>(initial);
  const cacheKey = `${tabAu}|${paramsOf(scopeOf(initial))}`;
  const [board, setBoard] = useState<UtilityBoard | null>(() => boardCache.get(cacheKey) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [billAccount, setBillAccount] = useState<string | null>(null);
  const [billStep, setBillStep] = useState<'choose' | 'bill'>('choose');
  const [payAccount, setPayAccount] = useState<string | null>(null);
  const [statementAccount, setStatementAccount] = useState<string | null>(null);
  const [inquiry, setInquiry] = useState<UtilityInquiryResult | null>(null);
  const [inquiryBusy, setInquiryBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [payBill, setPayBill] = useState('');
  const [billPeriod, setBillPeriod] = useState<{ year: number; month: number } | null>(null);
  const [accountFilter, setAccountFilter] = useState<OpsColumnTableFilter>(() => emptyOpsColumnFilter('unit'));
  const [accountOpen, setAccountOpen] = useState<string | null>(null);
  const [billFilter, setBillFilter] = useState<OpsColumnTableFilter>(() => emptyOpsColumnFilter(''));
  const [billOpen, setBillOpen] = useState<string | null>(null);
  const [paymentFilter, setPaymentFilter] = useState<OpsColumnTableFilter>(() => emptyOpsColumnFilter('paidOn'));
  const [paymentOpen, setPaymentOpen] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const loadSeq = useRef(0);
  const claimed = useRef(false);
  const scopeKey = paramsOf(scopeOf(query));

  const load = useCallback(async (next: UtilityQuery) => {
    const seq = ++loadSeq.current;
    setError(null);
    if (!claimed.current) {
      const { claimProductSessionForActiveAu } = await import('@/lib/identity/client');
      await claimProductSessionForActiveAu();
      claimed.current = true;
    }
    const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
    const response = await fetch(`/api/owner/property-utilities?${paramsOf(scopeOf(next))}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: tabBoundAuthHeaders({ accept: 'application/json' }),
    });
    const data = (await response.json()) as UtilityBoard & { error?: { code?: string } };
    if (seq !== loadSeq.current) return;
    if (!response.ok) throw new Error(data.error?.code || 'update_failed');
    boardCache.set(`${tabAu}|${paramsOf(scopeOf(next))}`, data);
    setBoard(data);
  }, [tabAu]);

  useEffect(() => {
    void load(query).catch((caught: unknown) => {
      setError(utilityError(caught instanceof Error ? caught.message : '', ar));
    });
  }, [ar, load, scopeKey]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      void load(query).catch(() => undefined);
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('bhd-r-ops-refresh', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('bhd-r-ops-refresh', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load, query]);

  const money = (amount: string, currency = board?.summary.currency || 'OMR') =>
    formatMoney(amount, currency, locale);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await browserNextMutation('/api/owner/property-utilities', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setBillAccount(null);
      setBillPeriod(null);
      setBillStep('choose');
      setPayAccount(null);
      setPayBill('');
      await load(query);
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : '';
      setError(utilityError(code, ar));
    } finally {
      setBusy(false);
    }
  }

  const tabs = board?.services.filter((service) => service.active) ?? [];
  const visibleAccounts = useMemo(() => {
    const rows = (board?.accounts ?? []).filter((row) => !row.absent);
    return query.service ? rows.filter((row) => row.serviceCode === query.service) : rows;
  }, [board, query.service]);
  const visibleBills = useMemo(() => {
    const rows = board?.bills ?? [];
    return query.service ? rows.filter((row) => row.serviceCode === query.service) : rows;
  }, [board, query.service]);
  const visiblePayments = useMemo(() => {
    const rows = board?.payments ?? [];
    if (!query.service) return rows;
    const accountIds = new Set(visibleAccounts.map((row) => row.id));
    return rows.filter((row) => accountIds.has(row.accountId));
  }, [board, query.service, visibleAccounts]);
  const accountColumns = useMemo<FilterColumn[]>(() => {
    const columns: FilterColumn[] = [
      { key: 'unit', label: ar ? 'الوحدة' : 'Unit', kind: 'text' },
    ];
    if (!query.service) {
      columns.push({
        key: 'service',
        label: ar ? 'الخدمة' : 'Service',
        kind: 'select',
        selectOptions: (board?.services ?? []).map((service) => ({
          value: service.code,
          ar: serviceLabel(service.code, service.nameAr, service.nameEn, true),
          en: serviceLabel(service.code, service.nameAr, service.nameEn, false),
        })),
      });
    }
    columns.push(
      { key: 'account', label: ar ? 'رقم الحساب' : 'Account', kind: 'text' },
      { key: 'meter', label: ar ? 'العداد' : 'Meter', kind: 'text' },
      {
        key: 'billing',
        label: ar ? 'نوع الدفع' : 'Billing',
        kind: 'select',
        selectOptions: [
          { value: 'prepaid', ar: 'مسبق الدفع', en: 'Prepaid' },
          { value: 'postpaid', ar: 'آجل الدفع', en: 'Postpaid' },
        ],
      },
      {
        key: 'status',
        label: ar ? 'الحالة' : 'Status',
        kind: 'select',
        selectOptions: [
          { value: 'complete', ar: 'مفعل ومكتمل', en: 'Active and complete' },
          { value: 'incomplete', ar: 'نواقص', en: 'Has gaps' },
        ],
      },
      { key: 'arrears', label: ar ? 'المتبقي' : 'Remaining', kind: 'text' },
      { key: 'lastPaid', label: ar ? 'آخر دفعة' : 'Last payment', kind: 'date' },
    );
    return columns;
  }, [ar, board?.services, query.service]);
  const filteredAccounts = useMemo(
    () =>
      applyColumnFilter(
        visibleAccounts,
        accountFilter,
        accountColumns,
        locale,
        (account) => ({
          unit: account.unitCode || (ar ? 'المبنى' : 'Building'),
          service: account.serviceCode,
          account: account.accountNumber || '',
          meter: account.meterNumber || '',
          billing: account.billingMode,
          status: utilityAccountIncomplete(account) ? 'incomplete' : 'complete',
          arrears: account.billingMode === 'prepaid' ? '0' : utilityRemainingMinor(account.billedMinor, account.paidMinor),
          lastPaid: account.lastPaidOn || '',
        }),
        (key) => (key === 'arrears' ? 'count' : key === 'lastPaid' ? 'date' : undefined),
      ),
    [accountColumns, accountFilter, ar, locale, visibleAccounts],
  );
  const groups = useMemo(() => {
    const map = new Map<string, UtilityAccountRow[]>();
    for (const account of filteredAccounts) {
      map.set(account.propertyId, [...(map.get(account.propertyId) ?? []), account]);
    }
    return [...map.entries()];
  }, [filteredAccounts]);
  const billColumns = useMemo<FilterColumn[]>(
    () => [
      { key: 'month', label: ar ? 'الشهر' : 'Month', kind: 'text' },
      { key: 'property', label: ar ? 'العقار' : 'Property', kind: 'text' },
      { key: 'unit', label: ar ? 'الوحدة' : 'Unit', kind: 'text' },
      { key: 'service', label: ar ? 'الخدمة' : 'Service', kind: 'text' },
      { key: 'account', label: ar ? 'الحساب' : 'Account', kind: 'text' },
      { key: 'amount', label: ar ? 'المبلغ' : 'Amount', kind: 'text' },
      { key: 'paid', label: ar ? 'المدفوع' : 'Paid', kind: 'text' },
      { key: 'arrears', label: ar ? 'المتبقي' : 'Remaining', kind: 'text' },
    ],
    [ar],
  );
  const filteredBills = useMemo(
    () =>
      applyColumnFilter(
        visibleBills,
        billFilter,
        billColumns,
        locale,
        (bill) => ({
          month: `${bill.periodYear}-${String(bill.periodMonth).padStart(2, '0')} ${periodLabel(bill.periodYear, bill.periodMonth, ar)}`,
          property: bill.buildingNumber,
          unit: bill.unitCode || '',
          service: ar ? bill.serviceAr : bill.serviceEn,
          account: bill.accountNumber || '',
          amount: bill.amountMinor,
          paid: bill.paidMinor,
          arrears: utilityRemainingMinor(bill.amountMinor, bill.paidMinor),
        }),
        (key) => (key === 'amount' || key === 'paid' || key === 'arrears' ? 'count' : undefined),
      ),
    [ar, billColumns, billFilter, locale, visibleBills],
  );
  const paymentColumns = useMemo<FilterColumn[]>(
    () => [
      { key: 'paidOn', label: ar ? 'تاريخ الدفع' : 'Paid on', kind: 'date' },
      { key: 'property', label: ar ? 'العقار' : 'Property', kind: 'text' },
      { key: 'unit', label: ar ? 'الوحدة' : 'Unit', kind: 'text' },
      { key: 'service', label: ar ? 'الخدمة' : 'Service', kind: 'text' },
      { key: 'account', label: ar ? 'الحساب' : 'Account', kind: 'text' },
      { key: 'month', label: ar ? 'الشهر' : 'Month', kind: 'text' },
      { key: 'amount', label: ar ? 'المبلغ' : 'Amount', kind: 'text' },
    ],
    [ar],
  );
  const filteredPayments = useMemo(
    () =>
      applyColumnFilter(
        visiblePayments,
        paymentFilter,
        paymentColumns,
        locale,
        (payment) => ({
          paidOn: payment.paidOn,
          property: payment.buildingNumber,
          unit: payment.unitCode || '',
          service: ar ? payment.serviceAr : payment.serviceEn,
          account: payment.accountNumber || '',
          month: `${payment.periodYear}-${String(payment.periodMonth).padStart(2, '0')}`,
          amount: payment.amountMinor,
        }),
        (key) => (key === 'paidOn' ? 'date' : key === 'amount' ? 'count' : undefined),
      ),
    [ar, locale, paymentColumns, paymentFilter, visiblePayments],
  );
  const billAccounts = (board?.accounts ?? []).filter(
    (row) => !row.absent && (!query.service || row.serviceCode === query.service),
  );
  const payTarget = board?.bills.find((row) => row.id === payBill) ?? null;
  const payableBills = (board?.bills ?? []).filter(
    (bill) =>
      BigInt(bill.amountMinor) > BigInt(bill.paidMinor) &&
      (payAccount ? bill.accountId === payAccount : true) &&
      (!query.service || bill.serviceCode === query.service),
  );
  const showService = !query.service;
  const accountFilterOn = opsColumnFilterActive(accountFilter);
  const visibleSummary = useMemo(() => {
    const arrears = visibleAccounts.reduce(
      (sum, row) => sum + BigInt(row.billingMode === 'prepaid' ? '0' : utilityRemainingMinor(row.billedMinor, row.paidMinor)),
      0n,
    );
    const paid = visibleAccounts.reduce((sum, row) => sum + BigInt(row.paidMinor || '0'), 0n);
    return {
      accounts: visibleAccounts.length,
      arrearsMinor: arrears.toString(),
      paidMinor: paid.toString(),
    };
  }, [visibleAccounts]);

  function chooseService(code: string) {
    const next = { ...query };
    if (code) next.service = code;
    else delete next.service;
    setQuery(next);
  }

  const inquiryEnabled = board?.inquiryEnabled !== false;
  const providers = board?.providers ?? DEFAULT_UTILITY_PROVIDERS.providers;

  async function openInquiry(account: UtilityAccountRow) {
    if (!account.accountNumber || !utilityProviderForService(account.serviceCode, providers)) return;
    setInquiryBusy(true);
    setCopied(false);
    setError(null);
    try {
      const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
      const response = await fetch(
        `/api/owner/property-utilities?live=1&accountId=${encodeURIComponent(account.id)}`,
        {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: tabBoundAuthHeaders({ accept: 'application/json' }),
        },
      );
      const data = (await response.json()) as UtilityInquiryResult & { error?: { code?: string } };
      if (!response.ok) throw new Error(data.error?.code || 'utility_live_failed');
      setInquiry(data);
    } catch (caught: unknown) {
      setError(utilityError(caught instanceof Error ? caught.message : '', ar));
    } finally {
      setInquiryBusy(false);
    }
  }

  return (
    <section className="pu" aria-label={ar ? 'حسابات خدمات العقارات' : 'Property service accounts'}>
      <header className="pu-head">
        <div>
          <h1>{ar ? 'حسابات خدمات العقارات' : 'Property service accounts'}</h1>
          <p>
            {ar
              ? 'هذه الصفحة تعرض الحسابات المفعّلة لكل المباني والوحدات. زر الاستعلام يفتح صفحة المزوّد الآن، والربط المباشر يُفعّل من الإدارة بعد التصاريح.'
              : 'This page lists active accounts for every building and unit. Inquiry opens the provider page for now, and the live link is enabled from admin after approval.'}
          </p>
        </div>
        <div className="pu-actions">
          {board?.canWrite ? (
            <a
              className="pu-btn pu-btn--primary"
              href={`/${locale}/${portal}/property-utilities/units${tabAu ? `?au=${encodeURIComponent(tabAu)}` : ''}`}
            >
              {ar ? 'تعديل الحسابات' : 'Edit accounts'}
            </a>
          ) : null}
          {board?.canWrite ? (
            <button
              type="button"
              className="pu-btn pu-btn--primary"
              onClick={() => {
                setPayAccount(null);
                setBillAccount('');
                setBillPeriod(null);
                setBillStep('choose');
              }}
            >
              {ar ? 'إدخال فاتورة شهرية' : 'Enter monthly bill'}
            </button>
          ) : null}
          <a className="pu-btn" href={printHref(locale, portal, query, tabAu)} target="_blank" rel="noreferrer">
            {ar ? 'طباعة التقرير' : 'Print report'}
          </a>
          <button
            type="button"
            className="pu-btn"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              void downloadUtilityExport(utilityTabQuery(paramsOf(query)), 'xlsx', locale)
                .catch(() => setError(ar ? 'تعذّر تنزيل الملف.' : 'The file could not be downloaded.'))
                .finally(() => setBusy(false));
            }}
          >
            {ar ? 'تنزيل Excel' : 'Download Excel'}
          </button>
          <button
            type="button"
            className="pu-btn"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              void downloadUtilityExport(utilityTabQuery(paramsOf(query)), 'pdf', locale)
                .catch(() => setError(ar ? 'تعذّر تنزيل الملف.' : 'The file could not be downloaded.'))
                .finally(() => setBusy(false));
            }}
          >
            {ar ? 'تنزيل PDF' : 'Download PDF'}
          </button>
        </div>
      </header>

      <nav className="pu-tabs" aria-label={ar ? 'الخدمات' : 'Services'}>
        <button type="button" className={!query.service ? 'is-active' : undefined} onClick={() => chooseService('')}>
          {ar ? 'كل الخدمات' : 'All services'}
        </button>
        {tabs.map((service) => (
          <button
            key={service.code}
            type="button"
            className={query.service === service.code ? 'is-active' : undefined}
            onClick={() => chooseService(service.code)}
          >
            {serviceLabel(service.code, service.nameAr, service.nameEn, ar)}
          </button>
        ))}
      </nav>

      {board ? (
        <div className="pu-stats">
          <div className="pu-stat">
            <span>{ar ? 'الحسابات' : 'Accounts'}</span>
            <strong>{visibleSummary.accounts}</strong>
          </div>
          <div className={`pu-stat${BigInt(visibleSummary.arrearsMinor) > 0n ? ' pu-stat--late' : ''}`}>
            <span>{ar ? 'المتبقي' : 'Remaining'}</span>
            <strong>{money(visibleSummary.arrearsMinor)}</strong>
          </div>
          <div className="pu-stat">
            <span>{ar ? 'المدفوع' : 'Paid'}</span>
            <strong>{money(visibleSummary.paidMinor)}</strong>
          </div>
        </div>
      ) : null}

      <form
        key={paramsOf(query)}
        className="pu-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const next: UtilityQuery = {};
          if (query.service) next.service = query.service;
          for (const key of ['year', 'month', 'from', 'to', 'contract', 'view'] as const) {
            const value = String(data.get(key) || '').trim();
            if (value) next[key] = value;
          }
          if (query.propertyId) next.propertyId = query.propertyId;
          if (query.unitId) next.unitId = query.unitId;
          setQuery(next);
        }}
      >
        <label>
          {ar ? 'السنة' : 'Year'}
          <input name="year" inputMode="numeric" defaultValue={query.year || ''} placeholder="2026" />
        </label>
        <label>
          {ar ? 'الشهر' : 'Month'}
          <select name="month" defaultValue={query.month || ''}>
            <option value="">{ar ? 'كل الأشهر' : 'All months'}</option>
            {MONTHS.map((month) => (
              <option key={month} value={String(month)}>
                {month}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ar ? 'من تاريخ' : 'From'}
          <input type="date" name="from" defaultValue={query.from || ''} />
        </label>
        <label>
          {ar ? 'إلى تاريخ' : 'To'}
          <input type="date" name="to" defaultValue={query.to || ''} />
        </label>
        <label>
          {ar ? 'رقم العقد' : 'Contract'}
          <input name="contract" defaultValue={query.contract || ''} dir="ltr" />
        </label>
        <label>
          {ar ? 'العرض' : 'View'}
          <select name="view" defaultValue={query.view || ''}>
            <option value="">{ar ? 'الحسابات والفواتير' : 'Accounts and bills'}</option>
            <option value="arrears">{ar ? 'المتأخرات' : 'Arrears'}</option>
            <option value="payments">{ar ? 'المدفوعات' : 'Payments'}</option>
          </select>
        </label>
        <button type="submit" className="pu-btn pu-btn--primary">
          {ar ? 'بحث' : 'Search'}
        </button>
      </form>

      {error ? (
        <p className="pu-error" role="alert">
          {error}
        </p>
      ) : null}

      {board?.contract ? (
        <p className="pu-chip">
          {ar ? 'العقد' : 'Contract'} <bdi dir="ltr">{board.contract.reference}</bdi>
          {' · '}
          {board.contract.tenantName || '—'}
          {' · '}
          {board.contract.startsOn} → {board.contract.endsOn}
        </p>
      ) : null}

      {!board && !error ? <p className="pu-muted">{ar ? 'جارٍ تحميل حسابات الخدمة…' : 'Loading service accounts…'}</p> : null}

      {accountFilterOn ? (
        <div className="pu-filter-bar">
          <button
            type="button"
            className="pu-btn"
            onClick={() => {
              setAccountFilter(emptyOpsColumnFilter('unit'));
              setAccountOpen(null);
            }}
          >
            {ar ? 'مسح التصفية' : 'Clear filters'}
          </button>
          <span className="pu-muted">
            {filteredAccounts.length} {ar ? 'نتيجة' : 'results'}
          </span>
        </div>
      ) : null}

      {board && groups.length ? (
        <div className="pu-filter-bar">
          <button type="button" className="pu-btn" onClick={() => setCollapsed(new Set())}>
            {ar ? 'فتح الكل' : 'Open all'}
          </button>
          <button
            type="button"
            className="pu-btn"
            onClick={() => setCollapsed(new Set(groups.map(([propertyId]) => propertyId)))}
          >
            {ar ? 'طي الكل' : 'Collapse all'}
          </button>
        </div>
      ) : null}

      {board
        ? groups.map(([propertyId, accounts]) => {
            const first = accounts[0]!;
            const folded = collapsed.has(propertyId);
            return (
              <section key={propertyId} className={`pu-block${folded ? ' pu-block--folded' : ''}`}>
                <header className="pu-block__head">
                  <div>
                    <strong>{ar ? first.propertyNameAr : first.propertyNameEn}</strong>
                    <span>
                      {ar ? 'رقم المبنى' : 'Building'} <bdi>{first.buildingNumber}</bdi>
                      {' · '}
                      {accounts.length} {ar ? 'حساب' : 'accounts'}
                    </span>
                  </div>
                  <div className="pu-actions">
                    <button
                      type="button"
                      className="pu-btn"
                      aria-expanded={!folded}
                      onClick={() =>
                        setCollapsed((current) => {
                          const next = new Set(current);
                          if (next.has(propertyId)) next.delete(propertyId);
                          else next.add(propertyId);
                          return next;
                        })
                      }
                    >
                      {folded ? (ar ? 'فتح' : 'Open') : ar ? 'طي' : 'Collapse'}
                    </button>
                    <Link className="pu-btn" href={`/${portal}/properties/${propertyId}`}>
                      {ar ? 'صفحة العقار' : 'Property page'}
                    </Link>
                  </div>
                </header>
                {folded ? null : (
                <div className="pu-table-wrap">
                  <table className="pu-table pu-table--filters">
                    <thead>
                      <tr>
                        {accountColumns.map((column) => (
                          <OpsThFilterHeader
                            key={column.key}
                            label={column.label}
                            columnKey={column.key}
                            kind={column.kind}
                            ar={ar}
                            filter={accountFilter}
                            openKey={accountOpen}
                            openId={`${propertyId}:${column.key}`}
                            {...(column.selectOptions ? { selectOptions: column.selectOptions } : {})}
                            onOpenKey={setAccountOpen}
                            onFilterChange={setAccountFilter}
                          />
                        ))}
                        {inquiryEnabled ? <th>{ar ? 'استعلام' : 'Inquiry'}</th> : null}
                        {inquiryEnabled ? <th>{ar ? 'استعلام' : 'Inquiry'}</th> : null}
                        {board.canWrite ? <th>{ar ? 'فاتورة' : 'Bill'}</th> : null}
                        <th>{ar ? 'كشف الحساب' : 'Statement'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {accounts.map((account) => {
                        const incomplete = utilityAccountIncomplete(account);
                        return (
                        <tr key={account.id} className={incomplete ? 'pu-row--missing' : undefined}>
                          <td data-label={ar ? 'الوحدة' : 'Unit'}>{account.unitCode || (ar ? 'المبنى' : 'Building')}</td>
                          {showService ? (
                            <td data-label={ar ? 'الخدمة' : 'Service'}>
                              {serviceLabel(account.serviceCode, account.serviceAr, account.serviceEn, ar)}
                            </td>
                          ) : null}
                          <td data-label={ar ? 'رقم الحساب' : 'Account'}>
                            <bdi dir="ltr">{account.accountNumber || '—'}</bdi>
                          </td>
                          <td data-label={ar ? 'العداد' : 'Meter'}>
                            <bdi dir="ltr">{account.meterNumber || '—'}</bdi>
                            {account.meterPhotoAssetId ? (
                              <span className="pu-muted"> · {ar ? 'صورة' : 'Photo'}</span>
                            ) : null}
                          </td>
                          <td data-label={ar ? 'نوع الدفع' : 'Billing'}>
                            <span className={`pu-badge${account.billingMode === 'prepaid' ? ' pu-badge--ok' : ''}`}>
                              {account.billingMode === 'prepaid'
                                ? ar
                                  ? 'مسبق الدفع'
                                  : 'Prepaid'
                                : ar
                                  ? 'آجل الدفع'
                                  : 'Postpaid'}
                            </span>
                          </td>
                          <td data-label={ar ? 'الحالة' : 'Status'}>
                            <span className={`pu-badge${incomplete ? '' : ' pu-badge--ok'}`}>
                              {incomplete
                                ? ar
                                  ? 'نواقص'
                                  : 'Has gaps'
                                : ar
                                  ? 'مفعل ومكتمل'
                                  : 'Active and complete'}
                            </span>
                          </td>
                          <td
                            data-label={ar ? 'المتبقي' : 'Remaining'}
                            className={
                              BigInt(utilityRemainingMinor(account.billedMinor, account.paidMinor)) > 0n ? 'pu-late' : undefined
                            }
                          >
                            {account.billingMode === 'prepaid'
                              ? money('0', account.currency)
                              : money(utilityRemainingMinor(account.billedMinor, account.paidMinor), account.currency)}
                          </td>
                          <td data-label={ar ? 'آخر دفعة' : 'Last payment'}>{account.lastPaidOn || '—'}</td>
                          {inquiryEnabled ? (
                            <td data-label={ar ? 'استعلام' : 'Inquiry'}>
                              {account.accountNumber && utilityProviderForService(account.serviceCode, providers) ? (
                                <button
                                  type="button"
                                  className="pu-btn"
                                  disabled={inquiryBusy}
                                  onClick={() => void openInquiry(account)}
                                >
                                  {ar ? 'استعلام' : 'Inquire'}
                                </button>
                              ) : (
                                '—'
                              )}
                            </td>
                          ) : null}
                          {board.canWrite ? (
                            <td data-label={ar ? 'فاتورة' : 'Bill'}>
                              <button
                                type="button"
                                className="pu-btn"
                                onClick={() => {
                                  setPayAccount(null);
                                  setBillAccount(account.id);
                                  setBillPeriod(null);
                                  setBillStep('choose');
                                }}
                              >
                                {ar ? 'إدخال فاتورة' : 'Enter bill'}
                              </button>
                            </td>
                          ) : null}
                          <td data-label={ar ? 'كشف الحساب' : 'Statement'}>
                            <button type="button" className="pu-btn" onClick={() => setStatementAccount(account.id)}>
                              {ar ? 'كشف الحساب' : 'Statement'}
                            </button>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                )}
              </section>
            );
          })
        : null}

      {board && groups.length === 0 ? (
        <p className="pu-muted">
          {accountFilterOn
            ? ar
              ? 'لا نتائج مطابقة للتصفية.'
              : 'No rows match these filters.'
            : ar
              ? 'لا حسابات خدمة مطابقة.'
              : 'No matching service accounts.'}
        </p>
      ) : null}

      {board && query.view !== 'payments' && visibleBills.length ? (
        <section className="pu-block">
          <header className="pu-block__head">
            <strong>{ar ? 'الفواتير' : 'Bills'}</strong>
          </header>
          <div className="pu-table-wrap">
            {opsColumnFilterActive(billFilter) ? (
              <div className="pu-filter-bar">
                <button
                  type="button"
                  className="pu-btn"
                  onClick={() => {
                    setBillFilter(emptyOpsColumnFilter(''));
                    setBillOpen(null);
                  }}
                >
                  {ar ? 'مسح التصفية' : 'Clear filters'}
                </button>
                <span className="pu-muted">
                  {filteredBills.length} {ar ? 'نتيجة' : 'results'}
                </span>
              </div>
            ) : null}
            <table className="pu-table pu-table--filters">
              <thead>
                <tr>
                  {billColumns.map((column) => (
                    <OpsThFilterHeader
                      key={column.key}
                      label={column.label}
                      columnKey={column.key}
                      kind={column.kind}
                      ar={ar}
                      filter={billFilter}
                      openKey={billOpen}
                      onOpenKey={setBillOpen}
                      onFilterChange={setBillFilter}
                    />
                  ))}
                  {board.canWrite ? <th>{ar ? 'تعديل' : 'Edit'}</th> : null}
                  {board.canWrite ? <th>{ar ? 'دفع' : 'Pay'}</th> : null}
                </tr>
              </thead>
              <tbody>
                {filteredBills.length ? (
                  filteredBills.map((bill) => (
                  <tr key={bill.id}>
                    <td data-label={ar ? 'الشهر' : 'Month'}>{periodLabel(bill.periodYear, bill.periodMonth, ar)}</td>
                    <td data-label={ar ? 'العقار' : 'Property'}>{bill.buildingNumber}</td>
                    <td data-label={ar ? 'الوحدة' : 'Unit'}>{bill.unitCode || '—'}</td>
                    <td data-label={ar ? 'الخدمة' : 'Service'}>
                      {serviceLabel(bill.serviceCode, bill.serviceAr, bill.serviceEn, ar)}
                    </td>
                    <td data-label={ar ? 'الحساب' : 'Account'}>
                      <bdi dir="ltr">{bill.accountNumber || '—'}</bdi>
                    </td>
                    <td data-label={ar ? 'المبلغ' : 'Amount'}>{money(bill.amountMinor, bill.currency)}</td>
                    <td data-label={ar ? 'المدفوع' : 'Paid'}>{money(bill.paidMinor, bill.currency)}</td>
                    <td
                      data-label={ar ? 'المتبقي' : 'Remaining'}
                      className={BigInt(utilityRemainingMinor(bill.amountMinor, bill.paidMinor)) > 0n ? 'pu-late' : undefined}
                    >
                      {money(utilityRemainingMinor(bill.amountMinor, bill.paidMinor), bill.currency)}
                    </td>
                    {board.canWrite ? (
                      <td data-label={ar ? 'تعديل' : 'Edit'}>
                        <button
                          type="button"
                          className="pu-btn"
                          onClick={() => {
                            setPayAccount(null);
                            setBillAccount(bill.accountId);
                            setBillPeriod({ year: bill.periodYear, month: bill.periodMonth });
                            setBillStep('bill');
                          }}
                        >
                          {ar ? 'تعديل المبلغ' : 'Edit amount'}
                        </button>
                      </td>
                    ) : null}
                    {board.canWrite ? (
                      <td data-label={ar ? 'دفع' : 'Pay'}>
                        {BigInt(bill.amountMinor) > BigInt(bill.paidMinor) ? (
                          <button type="button" className="pu-btn" onClick={() => setPayBill(bill.id)}>
                            {ar ? 'تسجيل دفعة' : 'Record payment'}
                          </button>
                        ) : ar ? (
                          'مسددة'
                        ) : (
                          'Paid'
                        )}
                      </td>
                    ) : null}
                  </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={billColumns.length + (board.canWrite ? 2 : 0)}>
                      {ar ? 'لا نتائج مطابقة للتصفية.' : 'No rows match these filters.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {board && visiblePayments.length ? (
        <section className="pu-block">
          <header className="pu-block__head">
            <strong>{ar ? 'المدفوعات' : 'Payments'}</strong>
          </header>
          <div className="pu-table-wrap">
            {opsColumnFilterActive(paymentFilter) ? (
              <div className="pu-filter-bar">
                <button
                  type="button"
                  className="pu-btn"
                  onClick={() => {
                    setPaymentFilter(emptyOpsColumnFilter('paidOn'));
                    setPaymentOpen(null);
                  }}
                >
                  {ar ? 'مسح التصفية' : 'Clear filters'}
                </button>
                <span className="pu-muted">
                  {filteredPayments.length} {ar ? 'نتيجة' : 'results'}
                </span>
              </div>
            ) : null}
            <table className="pu-table pu-table--filters">
              <thead>
                <tr>
                  {paymentColumns.map((column) => (
                    <OpsThFilterHeader
                      key={column.key}
                      label={column.label}
                      columnKey={column.key}
                      kind={column.kind}
                      ar={ar}
                      filter={paymentFilter}
                      openKey={paymentOpen}
                      onOpenKey={setPaymentOpen}
                      onFilterChange={setPaymentFilter}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredPayments.length ? (
                  filteredPayments.map((payment) => (
                  <tr key={payment.id}>
                    <td data-label={ar ? 'تاريخ الدفع' : 'Paid on'}>{payment.paidOn}</td>
                    <td data-label={ar ? 'العقار' : 'Property'}>{payment.buildingNumber}</td>
                    <td data-label={ar ? 'الوحدة' : 'Unit'}>{payment.unitCode || '—'}</td>
                    <td data-label={ar ? 'الخدمة' : 'Service'}>{ar ? payment.serviceAr : payment.serviceEn}</td>
                    <td data-label={ar ? 'الحساب' : 'Account'}>
                      <bdi dir="ltr">{payment.accountNumber || '—'}</bdi>
                    </td>
                    <td data-label={ar ? 'الشهر' : 'Month'}>
                      {periodLabel(payment.periodYear, payment.periodMonth, ar)}
                    </td>
                    <td data-label={ar ? 'المبلغ' : 'Amount'}>{money(payment.amountMinor, payment.currency)}</td>
                  </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={paymentColumns.length}>
                      {ar ? 'لا نتائج مطابقة للتصفية.' : 'No rows match these filters.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {board?.canWrite && billAccount !== null && billStep === 'choose' ? (
        <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-bill-choice-title">
          <div className="pu-dialog__card">
            <header>
              <h2 id="pu-bill-choice-title">{ar ? 'إدخال فاتورة' : 'Enter bill'}</h2>
              <button
                type="button"
                className="pu-btn"
                onClick={() => {
                  setBillAccount(null);
                  setBillPeriod(null);
                }}
              >
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
            <div className="pu-actions">
              <button type="button" className="pu-btn pu-btn--primary" onClick={() => setBillStep('bill')}>
                {ar ? 'إدخال فاتورة جديدة' : 'Enter a new bill'}
              </button>
              <button
                type="button"
                className="pu-btn"
                onClick={() => {
                  setPayAccount(billAccount);
                  setBillAccount(null);
                }}
              >
                {ar ? 'دفع فاتورة' : 'Pay a bill'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {board?.canWrite && billAccount !== null && billStep === 'bill' ? (
        <PropertyUtilitiesBillDialog
          locale={locale}
          accounts={billAccount ? billAccounts.filter((row) => row.id === billAccount) : billAccounts}
          bills={board.bills}
          initialAccountId={billAccount}
          {...(billPeriod ? { initialYear: billPeriod.year, initialMonth: billPeriod.month } : {})}
          busy={busy}
          onClose={() => {
            setBillAccount(null);
            setBillPeriod(null);
          }}
          onSaved={async () => {
            setBillAccount(null);
            setBillPeriod(null);
            setBillStep('choose');
            await load(query);
          }}
        />
      ) : null}

      {inquiry ? (
        <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-inquiry-title">
          <div className="pu-dialog__card">
            <header>
              <h2 id="pu-inquiry-title">{ar ? 'استعلام الفاتورة' : 'Bill inquiry'}</h2>
              <button type="button" className="pu-btn" onClick={() => setInquiry(null)}>
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
            <p className="pu-muted">
              {ar ? inquiry.providerNameAr : inquiry.providerNameEn}
              {' · '}
              <bdi dir="ltr">{inquiry.accountNumber}</bdi>
            </p>
            {inquiry.live ? (
              <div className="pu-dialog__grid">
                <p>
                  {ar ? 'المستحق الحالي' : 'Current outstanding'}
                  {': '}
                  {inquiry.outstandingMinor ? money(inquiry.outstandingMinor, inquiry.currency) : '—'}
                </p>
                <p>
                  {ar ? 'أحدث فاتورة' : 'Latest bill'}
                  {': '}
                  {inquiry.latestAmountMinor ? money(inquiry.latestAmountMinor, inquiry.currency) : '—'}
                </p>
                {inquiry.dueOn ? (
                  <p>
                    {ar ? 'الاستحقاق' : 'Due'}
                    {': '}
                    {inquiry.dueOn}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="pu-muted">
                {inquiry.needsMobile
                  ? ar
                    ? 'انسخ رقم الحساب وافتح صفحة نماء، ثم أدخل رقم الهاتف المسجّل لدى المزوّد.'
                    : 'Copy the account number, open the Nama page, then enter the mobile number registered with the provider.'
                  : ar
                    ? 'انسخ رقم الحساب وافتح صفحة نماء للمياه للاستعلام عن الفاتورة.'
                    : 'Copy the account number and open the Nama Water page to inquire about the bill.'}
              </p>
            )}
            <div className="pu-actions">
              <button
                type="button"
                className="pu-btn"
                onClick={() => {
                  void navigator.clipboard.writeText(inquiry.accountNumber).then(() => setCopied(true));
                }}
              >
                {copied ? (ar ? 'تم النسخ' : 'Copied') : ar ? 'نسخ رقم الحساب' : 'Copy account number'}
              </button>
              <a
                className="pu-btn pu-btn--primary"
                href={inquiryUrlForLocale(inquiry.inquiryUrl, locale)}
                target="_blank"
                rel="noreferrer"
              >
                {ar ? 'فتح صفحة المزوّد' : 'Open provider page'}
              </a>
            </div>
          </div>
        </div>
      ) : null}

      {statementAccount ? (
        <PropertyUtilitiesStatementDialog
          locale={locale}
          portal={portal}
          accountId={statementAccount}
          au={tabAu}
          canWrite={Boolean(board?.canWrite)}
          onClose={() => setStatementAccount(null)}
          onEdit={(bill) => {
            setStatementAccount(null);
            setPayAccount(null);
            setBillAccount(bill.accountId);
            setBillPeriod({ year: bill.periodYear, month: bill.periodMonth });
            setBillStep('bill');
          }}
        />
      ) : null}

      {board?.canWrite && payAccount !== null && !payTarget ? (
        <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-pay-pick-title">
          <div className="pu-dialog__card">
            <header>
              <h2 id="pu-pay-pick-title">{ar ? 'دفع فاتورة' : 'Pay a bill'}</h2>
              <button type="button" className="pu-btn" onClick={() => setPayAccount(null)}>
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
            {payableBills.length ? (
              <label>
                {ar ? 'الفاتورة' : 'Bill'}
                <select
                  defaultValue=""
                  onChange={(event) => {
                    if (event.target.value) setPayBill(event.target.value);
                  }}
                >
                  <option value="">{ar ? 'اختر الفاتورة' : 'Choose the bill'}</option>
                  {payableBills.map((bill) => (
                    <option key={bill.id} value={bill.id}>
                      {periodLabel(bill.periodYear, bill.periodMonth, ar)}
                      {' · '}
                      {bill.unitCode || (ar ? 'المبنى' : 'Building')}
                      {' · '}
                      {serviceLabel(bill.serviceCode, bill.serviceAr, bill.serviceEn, ar)}
                      {' · '}
                      {money((BigInt(bill.amountMinor) - BigInt(bill.paidMinor)).toString(), bill.currency)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="pu-muted">{ar ? 'لا توجد فاتورة غير مسددة لهذا الحساب.' : 'This account has no unpaid bill.'}</p>
            )}
          </div>
        </div>
      ) : null}

      {board?.canWrite && payTarget ? (
        <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-pay-title">
          <form
            className="pu-dialog__card"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              let amountMinor = '';
              try {
                amountMinor = toMinorUnits(
                  String(data.get('amount') || ''),
                  (payTarget.currency || 'OMR') as CurrencyCode,
                );
              } catch {
                setError(utilityError('utility_invalid', ar));
                return;
              }
              void act({
                action: 'record_payment',
                billId: payTarget.id,
                amountMinor,
                paidOn: String(data.get('paidOn') || ''),
                method: String(data.get('method') || ''),
                reference: String(data.get('reference') || ''),
              });
            }}
          >
            <header>
              <h2 id="pu-pay-title">{ar ? 'دفع فاتورة' : 'Pay a bill'}</h2>
              <button
                type="button"
                className="pu-btn"
                onClick={() => {
                  setPayBill('');
                  setPayAccount(null);
                }}
              >
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
            <p className="pu-muted">
              {periodLabel(payTarget.periodYear, payTarget.periodMonth, ar)}
              {' · '}
              {ar ? 'المتبقي' : 'Remaining'}{' '}
              {money((BigInt(payTarget.amountMinor) - BigInt(payTarget.paidMinor)).toString(), payTarget.currency)}
            </p>
            <div className="pu-dialog__grid">
              <label>
                {ar ? 'المبلغ' : 'Amount'}
                <input name="amount" required inputMode="decimal" />
              </label>
              <label>
                {ar ? 'تاريخ الدفع' : 'Paid on'}
                <input type="date" name="paidOn" required defaultValue={new Date().toISOString().slice(0, 10)} />
              </label>
              <label>
                {ar ? 'المرجع' : 'Reference'}
                <input name="reference" dir="ltr" />
              </label>
            </div>
            <button type="submit" className="pu-btn pu-btn--primary" disabled={busy}>
              {ar ? 'حفظ الدفعة' : 'Save payment'}
            </button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
