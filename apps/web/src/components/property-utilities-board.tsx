'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ApiError, browserNextMutation } from '@/lib/api';
import { formatMoney, toMinorUnits } from '@/lib/format';
import type { CurrencyCode } from '@bhd-r/contracts';
import {
  periodLabel,
  utilityError,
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

  const waterCombined = board?.services.find((service) => service.code === 'water_sewage')?.active ?? true;
  const inactive = board?.services.filter((service) => !service.active) ?? [];

  return (
    <div className="pu">
      <div>
        <h1>{ar ? 'فواتير خدمات العقارات' : 'Property service bills'}</h1>
        <p className="pu-lead">
          {ar
            ? 'حسابات الكهرباء والماء والصرف والإنترنت وأي خدمة أخرى. تُجلب أرقام الحسابات من بيانات العقار، وتُدخل الفواتير يدوياً كل شهر.'
            : 'Electricity, water, sewage, internet and any other service. Account numbers come from the property record, and bills are entered manually each month.'}
        </p>
      </div>

      <form
        className="pu-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const next: UtilityQuery = {};
          for (const key of ['service', 'year', 'month', 'from', 'to', 'contract', 'view'] as const) {
            const value = String(data.get(key) || '').trim();
            if (value) next[key] = value;
          }
          if (query.propertyId) next.propertyId = query.propertyId;
          if (query.unitId) next.unitId = query.unitId;
          setQuery(next);
        }}
      >
        <label>
          {ar ? 'الخدمة' : 'Service'}
          <select name="service" defaultValue={query.service || ''}>
            <option value="">{ar ? 'كل الخدمات' : 'All services'}</option>
            {board?.services
              .filter((service) => service.active)
              .map((service) => (
                <option key={service.code} value={service.code}>
                  {ar ? service.nameAr : service.nameEn}
                </option>
              ))}
          </select>
        </label>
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
              {ar ? 'مسبق الدفع' : 'Prepaid'}
              <b>{board.summary.prepaid}</b>
            </span>
            <span>
              {ar ? 'آجل الدفع' : 'Postpaid'}
              <b>{board.summary.postpaid}</b>
            </span>
            <span>
              {ar ? 'الفواتير' : 'Billed'}
              <b>{money(board.summary.billedMinor)}</b>
            </span>
            <span>
              {ar ? 'المدفوع' : 'Paid'}
              <b>{money(board.summary.paidMinor)}</b>
            </span>
            <span>
              {ar ? 'المتأخرات' : 'Arrears'}
              <b className={BigInt(board.summary.arrearsMinor) > 0n ? 'pu-late' : undefined}>
                {money(board.summary.arrearsMinor)}
              </b>
            </span>
          </div>

          {board.contract ? (
            <p className="pu-chip">
              {ar ? 'العقد' : 'Contract'} <bdi dir="ltr">{board.contract.reference}</bdi>
              {' · '}
              {board.contract.tenantName || '—'}
              {' · '}
              {board.contract.startsOn} → {board.contract.endsOn}
              {' · '}
              {ar ? 'المبنى' : 'Building'} {board.contract.buildingNumber}
              {board.contract.unitCode ? ` · ${board.contract.unitCode}` : ''}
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
            {board.canWrite ? (
              <>
                <button
                  type="button"
                  className="button button--quiet button--tiny"
                  disabled={busy}
                  onClick={() => void act({ action: waterCombined ? 'split_water' : 'merge_water' })}
                >
                  {waterCombined
                    ? ar
                      ? 'فصل الماء والصرف الصحي'
                      : 'Split water and sewage'
                    : ar
                      ? 'دمج الماء والصرف الصحي'
                      : 'Combine water and sewage'}
                </button>
                {inactive.map((service) => (
                  <button
                    key={service.code}
                    type="button"
                    className="button button--quiet button--tiny"
                    disabled={busy}
                    onClick={() => void act({ action: 'activate_service', code: service.code })}
                  >
                    {ar ? `إضافة ${service.nameAr}` : `Add ${service.nameEn}`}
                  </button>
                ))}
              </>
            ) : null}
          </div>

          {board.canWrite ? (
            <form
              className="pu-form"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void act({
                  action: 'add_service',
                  code: String(data.get('code') || ''),
                  nameAr: String(data.get('nameAr') || ''),
                  nameEn: String(data.get('nameEn') || ''),
                });
                event.currentTarget.reset();
              }}
            >
              <label>
                {ar ? 'خدمة جديدة' : 'New service'}
                <input name="nameAr" required placeholder={ar ? 'الاسم بالعربية' : 'Arabic name'} />
              </label>
              <label>
                {ar ? 'الاسم بالإنجليزية' : 'English name'}
                <input name="nameEn" />
              </label>
              <label>
                {ar ? 'الرمز' : 'Code'}
                <input name="code" dir="ltr" placeholder="gas" />
              </label>
              <button type="submit" className="button button--primary button--tiny" disabled={busy}>
                {ar ? 'إضافة الخدمة' : 'Add service'}
              </button>
            </form>
          ) : null}

          <div className="pu-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{ar ? 'المبنى' : 'Building'}</th>
                  <th>{ar ? 'الوحدة' : 'Unit'}</th>
                  <th>{ar ? 'الخدمة' : 'Service'}</th>
                  <th>{ar ? 'رقم الحساب' : 'Account'}</th>
                  <th>{ar ? 'العداد' : 'Meter'}</th>
                  <th>{ar ? 'نوع العداد' : 'Meter type'}</th>
                  <th>{ar ? 'المتأخرات' : 'Arrears'}</th>
                  <th>{ar ? 'آخر دفعة' : 'Last payment'}</th>
                  {board.canWrite ? <th>{ar ? 'تعديل' : 'Edit'}</th> : null}
                </tr>
              </thead>
              <tbody>
                {board.accounts.map((account) => (
                  <tr key={account.id}>
                    <td>
                      <bdi>{account.buildingNumber}</bdi>
                      <div className="pu-muted">{ar ? account.propertyNameAr : account.propertyNameEn}</div>
                    </td>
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
                      {account.billingMode === 'prepaid' ? money('0', account.currency) : money(account.arrearsMinor, account.currency)}
                    </td>
                    <td>{account.lastPaidOn || '—'}</td>
                    {board.canWrite ? (
                      <td>
                        <button
                          type="button"
                          className="button button--quiet button--tiny"
                          onClick={() => setBillAccount(account.id)}
                        >
                          {ar ? 'فاتورة' : 'Bill'}
                        </button>
                        <button
                          type="button"
                          className="button button--quiet button--tiny"
                          disabled={busy}
                          onClick={() =>
                            void act({
                              action: 'save_account',
                              id: account.id,
                              accountNumber: account.accountNumber || '',
                              meterNumber: account.meterNumber || '',
                              provider: account.provider || '',
                              billingMode: account.billingMode === 'prepaid' ? 'postpaid' : 'prepaid',
                            })
                          }
                        >
                          {account.billingMode === 'prepaid'
                            ? ar
                              ? 'تحويل لآجل'
                              : 'Make postpaid'
                            : ar
                              ? 'تحويل لمسبق'
                              : 'Make prepaid'}
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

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
              <label>
                {ar ? 'ملاحظة' : 'Note'}
                <input name="notes" />
              </label>
              <button type="submit" className="button button--primary button--tiny" disabled={busy}>
                {ar ? 'حفظ الفاتورة' : 'Save bill'}
              </button>
            </form>
          ) : null}

          {query.view !== 'payments' ? (
            <div className="pu-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{ar ? 'الشهر' : 'Month'}</th>
                    <th>{ar ? 'المبنى' : 'Building'}</th>
                    <th>{ar ? 'الوحدة' : 'Unit'}</th>
                    <th>{ar ? 'الخدمة' : 'Service'}</th>
                    <th>{ar ? 'الحساب' : 'Account'}</th>
                    <th>{ar ? 'المبلغ' : 'Amount'}</th>
                    <th>{ar ? 'المدفوع' : 'Paid'}</th>
                    <th>{ar ? 'المتأخر' : 'Arrears'}</th>
                    <th>{ar ? 'الاستهلاك' : 'Use'}</th>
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
                      <td>{bill.consumption || '—'}</td>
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
                          ) : (
                            ar ? 'مسددة' : 'Paid'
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
                  amountMinor = toMinorUnits(String(data.get('amount') || ''), (bill?.currency || 'OMR') as CurrencyCode);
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
                {ar ? 'طريقة الدفع' : 'Method'}
                <input name="method" />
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

          <div className="pu-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{ar ? 'تاريخ الدفع' : 'Paid on'}</th>
                  <th>{ar ? 'المبنى' : 'Building'}</th>
                  <th>{ar ? 'الوحدة' : 'Unit'}</th>
                  <th>{ar ? 'الخدمة' : 'Service'}</th>
                  <th>{ar ? 'الحساب' : 'Account'}</th>
                  <th>{ar ? 'الشهر' : 'Month'}</th>
                  <th>{ar ? 'المبلغ' : 'Amount'}</th>
                  <th>{ar ? 'المرجع' : 'Reference'}</th>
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
                    <td>
                      <bdi dir="ltr">{payment.reference || payment.method || '—'}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {board.usage.length ? (
            <div className="pu-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{ar ? 'شهر الاستخدام' : 'Usage month'}</th>
                    <th>{ar ? 'الفواتير' : 'Billed'}</th>
                    <th>{ar ? 'المدفوع' : 'Paid'}</th>
                    <th>{ar ? 'الاستهلاك' : 'Consumption'}</th>
                  </tr>
                </thead>
                <tbody>
                  {board.usage.map((row) => (
                    <tr key={`${row.periodYear}-${row.periodMonth}`}>
                      <td>{periodLabel(row.periodYear, row.periodMonth, ar)}</td>
                      <td>{money(row.billedMinor)}</td>
                      <td>{money(row.paidMinor)}</td>
                      <td>{row.consumption || '—'}</td>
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
