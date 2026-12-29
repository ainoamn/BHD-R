'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { ApiError, browserNextMutation } from '@/lib/api';
import { downloadUtilityExport, utilityTabQuery } from '@/lib/property-utilities-download';
import { PropertyUtilitiesBillDialog } from '@/components/property-utilities-bill-dialog';
import { formatMoney, toMinorUnits } from '@/lib/format';
import type { CurrencyCode } from '@bhd-r/contracts';
import {
  periodLabel,
  utilityAccountIncomplete,
  utilityError,
  type UtilityAccountRow,
  type UtilityBoard,
  type UtilityQuery,
} from '@/lib/property-utilities-shared';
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
  const [payBill, setPayBill] = useState('');
  const [editAccount, setEditAccount] = useState<UtilityAccountRow | null>(null);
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
      setPayBill('');
      setEditAccount(null);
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
    const rows = board?.accounts ?? [];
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
  const groups = useMemo(() => {
    const map = new Map<string, UtilityAccountRow[]>();
    for (const account of visibleAccounts) {
      map.set(account.propertyId, [...(map.get(account.propertyId) ?? []), account]);
    }
    return [...map.entries()];
  }, [visibleAccounts]);
  const billAccounts = query.service
    ? (board?.accounts ?? []).filter((row) => row.serviceCode === query.service)
    : (board?.accounts ?? []);
  const payTarget = board?.bills.find((row) => row.id === payBill) ?? null;
  const showService = !query.service;
  const visibleSummary = useMemo(() => {
    const arrears = visibleAccounts.reduce((sum, row) => sum + BigInt(row.billingMode === 'prepaid' ? '0' : row.arrearsMinor || '0'), 0n);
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

  return (
    <section className="pu" aria-label={ar ? 'حسابات خدمات العقارات' : 'Property service accounts'}>
      <header className="pu-head">
        <div>
          <h1>{ar ? 'حسابات خدمات العقارات' : 'Property service accounts'}</h1>
          <p>
            {ar
              ? 'كل مبنى وكل وحدة تظهر هنا. الحساب الناقص يمكن تعبئته من هذه الصفحة، والحسابات الإضافية من نافذة كل المباني والوحدات.'
              : 'Every building and unit is listed here. Incomplete accounts can be filled on this page, and extra accounts are added from All buildings and units.'}
          </p>
        </div>
        <div className="pu-actions">
          <a
            className="pu-btn pu-btn--primary"
            href={`/${locale}/${portal}/property-utilities/units${tabAu ? `?au=${encodeURIComponent(tabAu)}` : ''}`}
            target="_blank"
            rel="noreferrer"
          >
            {ar ? 'كل المباني والوحدات' : 'All buildings and units'}
          </a>
          {board?.canWrite ? (
            <button type="button" className="pu-btn pu-btn--primary" onClick={() => setBillAccount('')}>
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
            <span>{ar ? 'المتأخرات' : 'Arrears'}</span>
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

      {board
        ? groups.map(([propertyId, accounts]) => {
            const first = accounts[0]!;
            return (
              <section key={propertyId} className="pu-block">
                <header className="pu-block__head">
                  <div>
                    <strong>{ar ? first.propertyNameAr : first.propertyNameEn}</strong>
                    <span>
                      {ar ? 'رقم المبنى' : 'Building'} <bdi>{first.buildingNumber}</bdi>
                    </span>
                  </div>
                  <div className="pu-actions">
                    <Link className="pu-btn" href={`/${portal}/properties/${propertyId}`}>
                      {ar ? 'صفحة العقار' : 'Property page'}
                    </Link>
                    {board.canWrite && portal === 'owner' ? (
                      <Link className="pu-btn" href={`/${portal}/properties/${propertyId}/edit`}>
                        {ar ? 'تعديل الحسابات' : 'Edit accounts'}
                      </Link>
                    ) : null}
                  </div>
                </header>
                <div className="pu-table-wrap">
                  <table className="pu-table">
                    <thead>
                      <tr>
                        <th>{ar ? 'الوحدة' : 'Unit'}</th>
                        {showService ? <th>{ar ? 'الخدمة' : 'Service'}</th> : null}
                        <th>{ar ? 'رقم الحساب' : 'Account'}</th>
                        <th>{ar ? 'العداد' : 'Meter'}</th>
                        <th>{ar ? 'نوع الدفع' : 'Billing'}</th>
                        <th>{ar ? 'الحالة' : 'Status'}</th>
                        <th>{ar ? 'المتأخرات' : 'Arrears'}</th>
                        <th>{ar ? 'آخر دفعة' : 'Last payment'}</th>
                        {board.canWrite ? <th>{ar ? 'تعديل' : 'Edit'}</th> : null}
                        {board.canWrite ? <th>{ar ? 'فاتورة' : 'Bill'}</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {accounts.map((account) => {
                        const incomplete = utilityAccountIncomplete(account);
                        return (
                        <tr key={account.id} className={incomplete ? 'pu-row--missing' : undefined}>
                          <td data-label={ar ? 'الوحدة' : 'Unit'}>{account.unitCode || (ar ? 'المبنى' : 'Building')}</td>
                          {showService ? (
                            <td data-label={ar ? 'الخدمة' : 'Service'}>{ar ? account.serviceAr : account.serviceEn}</td>
                          ) : null}
                          <td data-label={ar ? 'رقم الحساب' : 'Account'}>
                            <bdi dir="ltr">{account.accountNumber || '—'}</bdi>
                          </td>
                          <td data-label={ar ? 'العداد' : 'Meter'}>
                            <bdi dir="ltr">{account.meterNumber || '—'}</bdi>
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
                              {incomplete ? (ar ? 'ناقص' : 'Incomplete') : ar ? 'مكتمل' : 'Complete'}
                            </span>
                          </td>
                          <td
                            data-label={ar ? 'المتأخرات' : 'Arrears'}
                            className={BigInt(account.arrearsMinor) > 0n ? 'pu-late' : undefined}
                          >
                            {account.billingMode === 'prepaid'
                              ? money('0', account.currency)
                              : money(account.arrearsMinor, account.currency)}
                          </td>
                          <td data-label={ar ? 'آخر دفعة' : 'Last payment'}>{account.lastPaidOn || '—'}</td>
                          {board.canWrite ? (
                            <td data-label={ar ? 'تعديل' : 'Edit'}>
                              <button type="button" className="pu-btn" onClick={() => setEditAccount(account)}>
                                {ar ? 'تعبئة' : 'Fill'}
                              </button>
                            </td>
                          ) : null}
                          {board.canWrite ? (
                            <td data-label={ar ? 'فاتورة' : 'Bill'}>
                              <button type="button" className="pu-btn" onClick={() => setBillAccount(account.id)}>
                                {ar ? 'إدخال فاتورة' : 'Enter bill'}
                              </button>
                            </td>
                          ) : null}
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })
        : null}

      {board && groups.length === 0 ? (
        <p className="pu-muted">{ar ? 'لا حسابات خدمة مطابقة.' : 'No matching service accounts.'}</p>
      ) : null}

      {board && query.view !== 'payments' && visibleBills.length ? (
        <section className="pu-block">
          <header className="pu-block__head">
            <strong>{ar ? 'الفواتير' : 'Bills'}</strong>
          </header>
          <div className="pu-table-wrap">
            <table className="pu-table">
              <thead>
                <tr>
                  <th>{ar ? 'الشهر' : 'Month'}</th>
                  <th>{ar ? 'العقار' : 'Property'}</th>
                  <th>{ar ? 'الوحدة' : 'Unit'}</th>
                  <th>{ar ? 'الخدمة' : 'Service'}</th>
                  <th>{ar ? 'الحساب' : 'Account'}</th>
                  <th>{ar ? 'المبلغ' : 'Amount'}</th>
                  <th>{ar ? 'المدفوع' : 'Paid'}</th>
                  <th>{ar ? 'المتأخر' : 'Arrears'}</th>
                  {board.canWrite ? <th>{ar ? 'دفع' : 'Pay'}</th> : null}
                </tr>
              </thead>
              <tbody>
                {visibleBills.map((bill) => (
                  <tr key={bill.id}>
                    <td data-label={ar ? 'الشهر' : 'Month'}>{periodLabel(bill.periodYear, bill.periodMonth, ar)}</td>
                    <td data-label={ar ? 'العقار' : 'Property'}>{bill.buildingNumber}</td>
                    <td data-label={ar ? 'الوحدة' : 'Unit'}>{bill.unitCode || '—'}</td>
                    <td data-label={ar ? 'الخدمة' : 'Service'}>{ar ? bill.serviceAr : bill.serviceEn}</td>
                    <td data-label={ar ? 'الحساب' : 'Account'}>
                      <bdi dir="ltr">{bill.accountNumber || '—'}</bdi>
                    </td>
                    <td data-label={ar ? 'المبلغ' : 'Amount'}>{money(bill.amountMinor, bill.currency)}</td>
                    <td data-label={ar ? 'المدفوع' : 'Paid'}>{money(bill.paidMinor, bill.currency)}</td>
                    <td
                      data-label={ar ? 'المتأخر' : 'Arrears'}
                      className={BigInt(bill.arrearsMinor) > 0n ? 'pu-late' : undefined}
                    >
                      {money(bill.arrearsMinor, bill.currency)}
                    </td>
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
                ))}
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
            <table className="pu-table">
              <thead>
                <tr>
                  <th>{ar ? 'تاريخ الدفع' : 'Paid on'}</th>
                  <th>{ar ? 'العقار' : 'Property'}</th>
                  <th>{ar ? 'الوحدة' : 'Unit'}</th>
                  <th>{ar ? 'الخدمة' : 'Service'}</th>
                  <th>{ar ? 'الحساب' : 'Account'}</th>
                  <th>{ar ? 'الشهر' : 'Month'}</th>
                  <th>{ar ? 'المبلغ' : 'Amount'}</th>
                </tr>
              </thead>
              <tbody>
                {visiblePayments.map((payment) => (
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
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {board?.canWrite && editAccount ? (
        <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-edit-title">
          <form
            className="pu-dialog__card"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void act({
                action: 'save_account',
                id: editAccount.id,
                accountNumber: String(data.get('accountNumber') || ''),
                meterNumber: String(data.get('meterNumber') || ''),
                billingMode: String(data.get('billingMode') || 'postpaid'),
              });
            }}
          >
            <header>
              <h2 id="pu-edit-title">
                {ar ? 'تعبئة حساب الخدمة' : 'Fill service account'}
                {' · '}
                {editAccount.unitCode || (ar ? 'المبنى' : 'Building')}
              </h2>
              <button type="button" className="pu-btn" onClick={() => setEditAccount(null)}>
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
            <div className="pu-dialog__grid">
              <label>
                {ar ? 'رقم الحساب' : 'Account number'}
                <input name="accountNumber" dir="ltr" defaultValue={editAccount.accountNumber || ''} />
              </label>
              <label>
                {ar ? 'العداد' : 'Meter'}
                <input name="meterNumber" dir="ltr" defaultValue={editAccount.meterNumber || ''} />
              </label>
              <label>
                {ar ? 'نوع الدفع' : 'Billing'}
                <select name="billingMode" defaultValue={editAccount.billingMode}>
                  <option value="postpaid">{ar ? 'آجل الدفع' : 'Postpaid'}</option>
                  <option value="prepaid">{ar ? 'مسبق الدفع' : 'Prepaid'}</option>
                </select>
              </label>
            </div>
            <button type="submit" className="pu-btn pu-btn--primary" disabled={busy}>
              {ar ? 'حفظ الحساب' : 'Save account'}
            </button>
          </form>
        </div>
      ) : null}

      {board?.canWrite && billAccount !== null ? (
        <PropertyUtilitiesBillDialog
          locale={locale}
          accounts={billAccount ? billAccounts.filter((row) => row.id === billAccount) : billAccounts}
          bills={board.bills}
          initialAccountId={billAccount}
          busy={busy}
          onClose={() => setBillAccount(null)}
          onSave={async (body) => {
            await act(body);
          }}
        />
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
              <h2 id="pu-pay-title">{ar ? 'تسجيل دفعة' : 'Record a payment'}</h2>
              <button type="button" className="pu-btn" onClick={() => setPayBill('')}>
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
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
