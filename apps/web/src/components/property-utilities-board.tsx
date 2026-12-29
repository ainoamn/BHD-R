'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { ApiError, browserNextMutation } from '@/lib/api';
import { formatMoney, toMinorUnits } from '@/lib/format';
import type { CurrencyCode } from '@bhd-r/contracts';
import {
  periodLabel,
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

export function PropertyUtilitiesBoard({
  locale,
  portal,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
}) {
  const ar = locale === 'ar';
  const search = useSearchParams();
  const initial = useMemo(() => queryFrom(search), [search]);
  const [query, setQuery] = useState<UtilityQuery>(initial);
  const [board, setBoard] = useState<UtilityBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [billAccount, setBillAccount] = useState('');
  const [payBill, setPayBill] = useState('');

  const load = useCallback(async (next: UtilityQuery) => {
    setError(null);
    const response = await fetch(`/api/owner/property-utilities?${paramsOf(next)}`, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    const data = (await response.json()) as UtilityBoard & { error?: { code?: string } };
    if (!response.ok) throw new Error(data.error?.code || 'update_failed');
    setBoard(data);
  }, []);

  useEffect(() => {
    void load(query).catch((caught: unknown) => {
      setError(utilityError(caught instanceof Error ? caught.message : '', ar));
    });
  }, [ar, load, query]);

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
      await load(query);
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : '';
      setError(utilityError(code, ar));
    } finally {
      setBusy(false);
    }
  }

  const tabs = board?.services.filter((service) => service.active) ?? [];
  const groups = useMemo(() => {
    const map = new Map<string, UtilityAccountRow[]>();
    for (const account of board?.accounts ?? []) {
      map.set(account.propertyId, [...(map.get(account.propertyId) ?? []), account]);
    }
    return [...map.entries()];
  }, [board]);

  function chooseService(code: string) {
    const next = { ...query };
    if (code) next.service = code;
    else delete next.service;
    setQuery(next);
  }

  return (
    <div className="pu">
      <div>
        <h1>{ar ? 'حسابات خدمات العقارات' : 'Property service accounts'}</h1>
        <p className="pu-lead">
          {ar
            ? 'تظهر هنا بيانات كل عقار وحسابات خدماته كما هي محفوظة في صفحة العقار. التعديل يتم من صفحة تعديل العقار.'
            : 'Each property and its service accounts appear here as saved on the property page. Edit them from the property edit page.'}
        </p>
      </div>

      <div className="pu-tabs" role="tablist" aria-label={ar ? 'الخدمات' : 'Services'}>
        <button
          type="button"
          role="tab"
          aria-selected={!query.service}
          className={!query.service ? 'is-active' : undefined}
          onClick={() => chooseService('')}
        >
          {ar ? 'كل الخدمات' : 'All services'}
        </button>
        {tabs.map((service) => (
          <button
            key={service.code}
            type="button"
            role="tab"
            aria-selected={query.service === service.code}
            className={query.service === service.code ? 'is-active' : undefined}
            onClick={() => chooseService(service.code)}
          >
            {service.code === 'water_sewage'
              ? ar
                ? 'الماء'
                : 'Water'
              : ar
                ? service.nameAr
                : service.nameEn}
          </button>
        ))}
      </div>

      <form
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
        <button type="submit" className="button button--primary button--tiny">
          {ar ? 'بحث' : 'Search'}
        </button>
      </form>

      {error ? <p className="pu-late">{error}</p> : null}

      {board ? (
        <>
          <div className="pu-summary">
            <span>
              {ar ? 'الحسابات' : 'Accounts'}
              <b>{board.summary.accounts}</b>
            </span>
            <span>
              {ar ? 'المتأخرات' : 'Arrears'}
              <b className={BigInt(board.summary.arrearsMinor) > 0n ? 'pu-late' : undefined}>
                {money(board.summary.arrearsMinor)}
              </b>
            </span>
            <span>
              {ar ? 'المدفوع' : 'Paid'}
              <b>{money(board.summary.paidMinor)}</b>
            </span>
          </div>

          {board.contract ? (
            <p className="pu-chip">
              {ar ? 'العقد' : 'Contract'} <bdi dir="ltr">{board.contract.reference}</bdi>
              {' · '}
              {board.contract.tenantName || '—'}
              {' · '}
              {board.contract.startsOn} → {board.contract.endsOn}
            </p>
          ) : null}

          <div className="pu-actions">
            <a
              className="button button--quiet button--tiny"
              href={`/${locale}/${portal}/property-utilities/print?${paramsOf(query)}`}
              target="_blank"
              rel="noreferrer"
            >
              {ar ? 'طباعة التقرير' : 'Print report'}
            </a>
            <a
              className="button button--quiet button--tiny"
              href={`/api/owner/property-utilities?${paramsOf(query)}&export=csv&lang=${locale}`}
            >
              {ar ? 'تنزيل البيانات' : 'Download data'}
            </a>
          </div>

          {groups.map(([propertyId, accounts]) => {
            const first = accounts[0]!;
            return (
              <section key={propertyId} className="pu-property">
                <header className="pu-property__head">
                  <div>
                    <strong>{ar ? first.propertyNameAr : first.propertyNameEn}</strong>
                    <small>
                      {ar ? 'رقم المبنى' : 'Building'} <bdi>{first.buildingNumber}</bdi>
                    </small>
                  </div>
                  <div className="pu-actions">
                    <Link href={`/${portal}/properties/${propertyId}`}>
                      {ar ? 'صفحة العقار' : 'Property page'}
                    </Link>
                    {board.canWrite && portal === 'owner' ? (
                      <Link href={`/${portal}/properties/${propertyId}/edit`}>
                        {ar ? 'تعديل الحسابات' : 'Edit accounts'}
                      </Link>
                    ) : null}
                  </div>
                </header>
                <div className="pu-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{ar ? 'الوحدة' : 'Unit'}</th>
                        <th>{ar ? 'الخدمة' : 'Service'}</th>
                        <th>{ar ? 'رقم الحساب' : 'Account'}</th>
                        <th>{ar ? 'العداد' : 'Meter'}</th>
                        <th>{ar ? 'نوع العداد' : 'Meter type'}</th>
                        <th>{ar ? 'المتأخرات' : 'Arrears'}</th>
                        <th>{ar ? 'آخر دفعة' : 'Last payment'}</th>
                        {board.canWrite ? <th>{ar ? 'فاتورة' : 'Bill'}</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {accounts.map((account) => (
                        <tr key={account.id}>
                          <td>{account.unitCode || (ar ? 'المبنى' : 'Building')}</td>
                          <td>{ar ? account.serviceAr : account.serviceEn}</td>
                          <td>
                            <bdi dir="ltr">{account.accountNumber || '—'}</bdi>
                          </td>
                          <td>
                            <bdi dir="ltr">{account.meterNumber || '—'}</bdi>
                          </td>
                          <td>
                            {account.billingMode === 'prepaid'
                              ? ar
                                ? 'مسبق الدفع'
                                : 'Prepaid'
                              : ar
                                ? 'آجل الدفع'
                                : 'Postpaid'}
                          </td>
                          <td className={BigInt(account.arrearsMinor) > 0n ? 'pu-late' : undefined}>
                            {account.billingMode === 'prepaid'
                              ? money('0', account.currency)
                              : money(account.arrearsMinor, account.currency)}
                          </td>
                          <td>{account.lastPaidOn || '—'}</td>
                          {board.canWrite ? (
                            <td>
                              <button
                                type="button"
                                className="button button--quiet button--tiny"
                                onClick={() => setBillAccount(account.id)}
                              >
                                {ar ? 'إدخال فاتورة' : 'Enter bill'}
                              </button>
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}

          {board.canWrite && billAccount ? (
            <form
              className="pu-form"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const account = board.accounts.find((row) => row.id === billAccount);
                const currency = (account?.currency || 'OMR') as CurrencyCode;
                let amountMinor = '';
                try {
                  amountMinor = toMinorUnits(String(data.get('amount') || ''), currency);
                } catch {
                  setError(utilityError('utility_invalid', ar));
                  return;
                }
                void act({
                  action: 'save_bill',
                  accountId: billAccount,
                  periodYear: Number(data.get('periodYear')),
                  periodMonth: Number(data.get('periodMonth')),
                  dueOn: String(data.get('dueOn') || ''),
                  amountMinor,
                  previousReading: String(data.get('previousReading') || ''),
                  currentReading: String(data.get('currentReading') || ''),
                  consumption: String(data.get('consumption') || ''),
                  notes: String(data.get('notes') || ''),
                });
              }}
            >
              <strong>{ar ? 'إدخال فاتورة شهرية' : 'Enter a monthly bill'}</strong>
              <label>
                {ar ? 'السنة' : 'Year'}
                <input name="periodYear" required defaultValue={String(new Date().getFullYear())} />
              </label>
              <label>
                {ar ? 'الشهر' : 'Month'}
                <input name="periodMonth" required defaultValue={String(new Date().getMonth() + 1)} />
              </label>
              <label>
                {ar ? 'المبلغ' : 'Amount'}
                <input name="amount" required inputMode="decimal" />
              </label>
              <label>
                {ar ? 'الاستحقاق' : 'Due date'}
                <input type="date" name="dueOn" />
              </label>
              <label>
                {ar ? 'القراءة السابقة' : 'Previous reading'}
                <input name="previousReading" />
              </label>
              <label>
                {ar ? 'القراءة الحالية' : 'Current reading'}
                <input name="currentReading" />
              </label>
              <label>
                {ar ? 'الاستهلاك' : 'Consumption'}
                <input name="consumption" />
              </label>
              <button type="submit" className="button button--primary button--tiny" disabled={busy}>
                {ar ? 'حفظ الفاتورة' : 'Save bill'}
              </button>
            </form>
          ) : null}

          {groups.length === 0 ? (
            <p className="pu-muted">{ar ? 'لا حسابات خدمة مطابقة.' : 'No matching service accounts.'}</p>
          ) : null}

          {query.view !== 'payments' && board.bills.length ? (
            <div className="pu-table-wrap">
              <table>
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
                  {board.bills.map((bill) => (
                    <tr key={bill.id}>
                      <td>{periodLabel(bill.periodYear, bill.periodMonth, ar)}</td>
                      <td>{bill.buildingNumber}</td>
                      <td>{bill.unitCode || '—'}</td>
                      <td>{ar ? bill.serviceAr : bill.serviceEn}</td>
                      <td>
                        <bdi dir="ltr">{bill.accountNumber || '—'}</bdi>
                      </td>
                      <td>{money(bill.amountMinor, bill.currency)}</td>
                      <td>{money(bill.paidMinor, bill.currency)}</td>
                      <td className={BigInt(bill.arrearsMinor) > 0n ? 'pu-late' : undefined}>
                        {money(bill.arrearsMinor, bill.currency)}
                      </td>
                      {board.canWrite ? (
                        <td>
                          {BigInt(bill.amountMinor) > BigInt(bill.paidMinor) ? (
                            <button
                              type="button"
                              className="button button--quiet button--tiny"
                              onClick={() => setPayBill(bill.id)}
                            >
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
          ) : null}

          {board.canWrite && payBill ? (
            <form
              className="pu-form"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                const bill = board.bills.find((row) => row.id === payBill);
                let amountMinor = '';
                try {
                  amountMinor = toMinorUnits(
                    String(data.get('amount') || ''),
                    (bill?.currency || 'OMR') as CurrencyCode,
                  );
                } catch {
                  setError(utilityError('utility_invalid', ar));
                  return;
                }
                void act({
                  action: 'record_payment',
                  billId: payBill,
                  amountMinor,
                  paidOn: String(data.get('paidOn') || ''),
                  method: String(data.get('method') || ''),
                  reference: String(data.get('reference') || ''),
                });
              }}
            >
              <strong>{ar ? 'تسجيل دفعة' : 'Record a payment'}</strong>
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
              <button type="submit" className="button button--primary button--tiny" disabled={busy}>
                {ar ? 'حفظ الدفعة' : 'Save payment'}
              </button>
            </form>
          ) : null}

          {board.payments.length ? (
          <div className="pu-table-wrap">
            <table>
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
                {board.payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>{payment.paidOn}</td>
                    <td>{payment.buildingNumber}</td>
                    <td>{payment.unitCode || '—'}</td>
                    <td>{ar ? payment.serviceAr : payment.serviceEn}</td>
                    <td>
                      <bdi dir="ltr">{payment.accountNumber || '—'}</bdi>
                    </td>
                    <td>{periodLabel(payment.periodYear, payment.periodMonth, ar)}</td>
                    <td>{money(payment.amountMinor, payment.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          ) : null}
        </>
      ) : (
        <p className="pu-muted">{ar ? 'جارٍ تحميل حسابات الخدمة…' : 'Loading service accounts…'}</p>
      )}
    </div>
  );
}
