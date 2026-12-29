'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CurrencyCode } from '@bhd-r/contracts';
import { toMinorUnits } from '@/lib/format';
import { periodLabel, utilityError, type UtilityAccountRow, type UtilityBillRow } from '@/lib/property-utilities-shared';

const METERED = new Set(['electricity', 'water', 'water_sewage', 'gas', 'cooling']);

function muscatMonth(): { year: number; month: number } {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}

function monthEnd(year: number, month: number): string {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function minorToInput(amountMinor: string, currency: string): string {
  const scale = currency === 'OMR' ? 3 : 2;
  const value = BigInt(amountMinor || '0');
  const factor = 10n ** BigInt(scale);
  const whole = value / factor;
  const frac = (value % factor).toString().padStart(scale, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
}

function readingDelta(previous: string, current: string): string {
  const prev = Number(previous);
  const next = Number(current);
  if (!Number.isFinite(prev) || !Number.isFinite(next) || next < prev) return '';
  const delta = next - prev;
  return Number.isInteger(delta) ? String(delta) : delta.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

export function PropertyUtilitiesBillDialog({
  locale,
  accounts,
  bills,
  initialAccountId,
  busy,
  onClose,
  onSave,
}: {
  locale: 'ar' | 'en';
  accounts: UtilityAccountRow[];
  bills: UtilityBillRow[];
  initialAccountId: string;
  busy: boolean;
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
}) {
  const ar = locale === 'ar';
  const start = muscatMonth();
  const [accountId, setAccountId] = useState(initialAccountId || accounts[0]?.id || '');
  const [year, setYear] = useState(start.year);
  const [month, setMonth] = useState(start.month);
  const account = accounts.find((row) => row.id === accountId) ?? null;
  const existing = useMemo(
    () => bills.find((bill) => bill.accountId === accountId && bill.periodYear === year && bill.periodMonth === month) ?? null,
    [accountId, bills, month, year],
  );
  const previousBill = useMemo(() => {
    const period = year * 12 + month;
    return (
      bills
        .filter((bill) => bill.accountId === accountId && bill.periodYear * 12 + bill.periodMonth < period)
        .sort((left, right) => right.periodYear * 12 + right.periodMonth - (left.periodYear * 12 + left.periodMonth))[0] ??
      null
    );
  }, [accountId, bills, month, year]);
  const [amount, setAmount] = useState('');
  const [dueOn, setDueOn] = useState(monthEnd(start.year, start.month));
  const [previousReading, setPreviousReading] = useState('');
  const [currentReading, setCurrentReading] = useState('');
  const [consumption, setConsumption] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const metered = Boolean(account && (account.meterNumber || METERED.has(account.serviceCode)));

  useEffect(() => {
    if (accountId) applyPeriod(accountId, year, month);
  }, []);

  function applyPeriod(nextAccountId: string, nextYear: number, nextMonth: number) {
    const nextExisting =
      bills.find(
        (bill) => bill.accountId === nextAccountId && bill.periodYear === nextYear && bill.periodMonth === nextMonth,
      ) ?? null;
    const nextAccount = accounts.find((row) => row.id === nextAccountId) ?? null;
    const period = nextYear * 12 + nextMonth;
    const prior =
      bills
        .filter((bill) => bill.accountId === nextAccountId && bill.periodYear * 12 + bill.periodMonth < period)
        .sort((left, right) => right.periodYear * 12 + right.periodMonth - (left.periodYear * 12 + left.periodMonth))[0] ??
      null;
    setAccountId(nextAccountId);
    setYear(nextYear);
    setMonth(nextMonth);
    setDueOn(nextExisting?.dueOn || monthEnd(nextYear, nextMonth));
    setAmount(nextExisting ? minorToInput(nextExisting.amountMinor, nextExisting.currency) : '');
    setPreviousReading(nextExisting?.previousReading || prior?.currentReading || nextAccount?.lastReading || '');
    setCurrentReading(nextExisting?.currentReading || '');
    setConsumption(nextExisting?.consumption || '');
    setNotes(nextExisting?.notes || '');
    setError(null);
  }

  const years = [start.year - 1, start.year, start.year + 1];

  return (
    <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-bill-title">
      <form
        className="pu-dialog__card pu-bill"
        onSubmit={(event) => {
          event.preventDefault();
          if (!account) {
            setError(utilityError('utility_invalid', ar));
            return;
          }
          let amountMinor = '';
          try {
            amountMinor = toMinorUnits(amount, (account.currency || 'OMR') as CurrencyCode);
          } catch {
            setError(utilityError('utility_invalid', ar));
            return;
          }
          void onSave({
            action: 'save_bill',
            accountId: account.id,
            periodYear: year,
            periodMonth: month,
            dueOn,
            amountMinor,
            previousReading,
            currentReading,
            consumption: consumption || readingDelta(previousReading, currentReading),
            notes,
          }).catch(() => undefined);
        }}
      >
        <header>
          <h2 id="pu-bill-title">{ar ? 'إدخال فاتورة شهرية' : 'Enter a monthly bill'}</h2>
          <button type="button" className="pu-btn" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>

        <div className="pu-dialog__grid">
          <label>
            {ar ? 'الحساب' : 'Account'}
            <select
              value={accountId}
              onChange={(event) => applyPeriod(event.target.value, year, month)}
              disabled={Boolean(initialAccountId)}
            >
              {accounts.map((row) => (
                <option key={row.id} value={row.id}>
                  {(ar ? row.propertyNameAr : row.propertyNameEn) +
                    ' · ' +
                    (row.unitCode || (ar ? 'المبنى' : 'Building')) +
                    ' · ' +
                    (row.serviceCode === 'water_sewage' ? (ar ? 'الماء' : 'Water') : ar ? row.serviceAr : row.serviceEn)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ar ? 'الشهر' : 'Month'}
            <select
              value={`${year}-${month}`}
              onChange={(event) => {
                const [nextYear, nextMonth] = event.target.value.split('-').map(Number);
                applyPeriod(accountId, nextYear || year, nextMonth || month);
              }}
            >
              {years.flatMap((item) =>
                Array.from({ length: 12 }, (_, index) => index + 1).map((itemMonth) => (
                  <option key={`${item}-${itemMonth}`} value={`${item}-${itemMonth}`}>
                    {periodLabel(item, itemMonth, ar)}
                  </option>
                )),
              )}
            </select>
          </label>
        </div>

        {account ? (
          <p className="pu-bill__meta">
            <span>
              {ar ? 'رقم الحساب' : 'Account'} <bdi dir="ltr">{account.accountNumber || '—'}</bdi>
            </span>
            <span>
              {ar ? 'العداد' : 'Meter'} <bdi dir="ltr">{account.meterNumber || '—'}</bdi>
            </span>
            <span>{account.billingMode === 'prepaid' ? (ar ? 'مسبق الدفع' : 'Prepaid') : ar ? 'آجل الدفع' : 'Postpaid'}</span>
          </p>
        ) : null}

        {existing ? (
          <p className="pu-chip">{ar ? 'توجد فاتورة لهذا الشهر. الحفظ يحدّثها.' : 'This month already has a bill. Saving updates it.'}</p>
        ) : previousBill ? (
          <p className="pu-muted">
            {ar ? 'آخر فاتورة' : 'Last bill'}: {periodLabel(previousBill.periodYear, previousBill.periodMonth, ar)}
          </p>
        ) : null}

        <div className="pu-dialog__grid">
          <label>
            {ar ? 'المبلغ' : 'Amount'}
            <input value={amount} onChange={(event) => setAmount(event.target.value)} required inputMode="decimal" placeholder="0.000" />
          </label>
          <label>
            {ar ? 'الاستحقاق' : 'Due date'}
            <input type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
          </label>
        </div>

        {metered ? (
          <div className="pu-dialog__grid">
            <label>
              {ar ? 'القراءة السابقة' : 'Previous reading'}
              <input
                value={previousReading}
                onChange={(event) => {
                  const next = event.target.value;
                  setPreviousReading(next);
                  const delta = readingDelta(next, currentReading);
                  if (delta) setConsumption(delta);
                }}
                inputMode="decimal"
              />
            </label>
            <label>
              {ar ? 'القراءة الحالية' : 'Current reading'}
              <input
                value={currentReading}
                onChange={(event) => {
                  const next = event.target.value;
                  setCurrentReading(next);
                  const delta = readingDelta(previousReading, next);
                  if (delta) setConsumption(delta);
                }}
                inputMode="decimal"
              />
            </label>
            <label>
              {ar ? 'الاستهلاك' : 'Consumption'}
              <input value={consumption} onChange={(event) => setConsumption(event.target.value)} inputMode="decimal" />
            </label>
          </div>
        ) : null}

        <label>
          {ar ? 'ملاحظة' : 'Note'}
          <input value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>

        {error ? (
          <p className="pu-error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="pu-btn pu-btn--primary" disabled={busy || !account}>
          {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : existing ? (ar ? 'تحديث الفاتورة' : 'Update bill') : ar ? 'حفظ الفاتورة' : 'Save bill'}
        </button>
      </form>
    </div>
  );
}
