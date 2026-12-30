'use client';

import { useEffect, useMemo, useState } from 'react';
import type { CurrencyCode } from '@bhd-r/contracts';
import { formatMoney, toMinorUnits } from '@/lib/format';
import { ApiError, browserNextMutation } from '@/lib/api';
import {
  monthEnd,
  monthName,
  periodLabel,
  utilityError,
  type UtilityAccountRow,
  type UtilityBillRow,
  type UtilityStatement,
} from '@/lib/property-utilities-shared';

const METERED = new Set(['electricity', 'water', 'water_sewage', 'gas', 'cooling']);

function muscatMonth(): { year: number; month: number } {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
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

function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      resolve(value.replace(/^data:[^;]+;base64,/, ''));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function stamp(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function PropertyUtilitiesBillDialog({
  locale,
  accounts,
  bills,
  initialAccountId,
  initialYear,
  initialMonth,
  busy,
  onClose,
  onSaved,
}: {
  locale: 'ar' | 'en';
  accounts: UtilityAccountRow[];
  bills: UtilityBillRow[];
  initialAccountId: string;
  initialYear?: number;
  initialMonth?: number;
  busy: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const ar = locale === 'ar';
  const start = muscatMonth();
  const [accountId, setAccountId] = useState(initialAccountId || accounts[0]?.id || '');
  const [month, setMonth] = useState(initialMonth || start.month);
  const [year, setYear] = useState(initialYear || start.year);
  const [amount, setAmount] = useState('');
  const [dueOn, setDueOn] = useState(monthEnd(initialYear || start.year, initialMonth || start.month));
  const [previousReading, setPreviousReading] = useState('');
  const [currentReading, setCurrentReading] = useState('');
  const [consumption, setConsumption] = useState('');
  const [notes, setNotes] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileData, setFileData] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [statement, setStatement] = useState<UtilityStatement | null>(null);
  const account = accounts.find((row) => row.id === accountId) ?? null;
  const firstYear = start.year - 2;
  const lastYear = Math.max(2040, start.year);
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index);
  const existing = useMemo(
    () => bills.find((bill) => bill.accountId === accountId && bill.periodYear === year && bill.periodMonth === month) ?? null,
    [accountId, bills, month, year],
  );
  const billedMonths = useMemo(
    () => new Set(bills.filter((bill) => bill.accountId === accountId && bill.periodYear === year).map((bill) => bill.periodMonth)),
    [accountId, bills, year],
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
  const metered = Boolean(account && (account.meterNumber || METERED.has(account.serviceCode)));
  const revisions = (statement?.revisions ?? []).filter(
    (row) => row.periodYear === year && row.periodMonth === month,
  );

  useEffect(() => {
    applyPeriod(accountId, month, year);
  }, []);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    void (async () => {
      const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
      const response = await fetch(`/api/owner/property-utilities?statement=1&accountId=${encodeURIComponent(accountId)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: tabBoundAuthHeaders({ accept: 'application/json' }),
      });
      if (!response.ok || cancelled) return;
      setStatement((await response.json()) as UtilityStatement);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  function applyPeriod(nextAccountId: string, nextMonth: number, nextYear: number) {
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
    setMonth(nextMonth);
    setYear(nextYear);
    setDueOn(nextExisting?.dueOn || monthEnd(nextYear, nextMonth));
    setAmount(nextExisting ? minorToInput(nextExisting.amountMinor, nextExisting.currency) : '');
    setPreviousReading(nextExisting?.previousReading || prior?.currentReading || nextAccount?.lastReading || '');
    setCurrentReading(nextExisting?.currentReading || '');
    setConsumption(nextExisting?.consumption || '');
    setNotes(nextExisting?.notes || '');
    setFileName('');
    setFileData('');
    setError(null);
  }

  return (
    <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-bill-title">
      <form
        className="pu-dialog__card pu-bill"
        onSubmit={(event) => {
          event.preventDefault();
          if (!account || !month || !year) {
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
          setSaving(true);
          setError(null);
          void (async () => {
            try {
              const saved = await browserNextMutation<{ id?: string }>('/api/owner/property-utilities', {
                method: 'POST',
                body: JSON.stringify({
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
                }),
              });
              if (fileData && saved.id) {
                await browserNextMutation('/api/owner/property-utilities', {
                  method: 'POST',
                  body: JSON.stringify({
                    action: 'save_bill_attachment',
                    billId: saved.id,
                    fileName,
                    dataBase64: fileData,
                  }),
                });
              }
              await onSaved();
            } catch (caught) {
              const code = caught instanceof ApiError ? caught.code : caught instanceof Error ? caught.message : '';
              setError(utilityError(code, ar));
            } finally {
              setSaving(false);
            }
          })();
        }}
      >
        <header>
          <h2 id="pu-bill-title">
            {existing
              ? ar
                ? 'تعديل فاتورة شهرية'
                : 'Edit a monthly bill'
              : ar
                ? 'إدخال فاتورة شهرية'
                : 'Enter a monthly bill'}
          </h2>
          <button type="button" className="pu-btn" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>

        <label>
          {ar ? 'الحساب' : 'Account'}
          <select
            value={accountId}
            onChange={(event) => applyPeriod(event.target.value, month, year)}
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

        <div className="pu-dialog__grid">
          <label>
            {ar ? 'الشهر' : 'Month'}
            <select
              value={month}
              onChange={(event) => applyPeriod(accountId, Number(event.target.value), year)}
            >
              {Array.from({ length: 12 }, (_, index) => index + 1).map((item) => (
                <option key={item} value={item}>
                  {monthName(item, ar)}
                  {billedMonths.has(item) ? (ar ? ' · مسجّل' : ' · Saved') : ''}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ar ? 'السنة' : 'Year'}
            <select
              value={year}
              disabled={!month}
              onChange={(event) => applyPeriod(accountId, month, Number(event.target.value))}
            >
              {years.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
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
          <p className="pu-chip">
            {ar
              ? `توجد فاتورة لشهر ${periodLabel(year, month, true)}. الحفظ يعدّل القيمة السابقة فقط.`
              : `${periodLabel(year, month, false)} already has a bill. Saving updates that value only.`}
            {existing.enteredByName || existing.updatedAt
              ? ` ${ar ? 'آخر تعديل' : 'Last change'}: ${existing.enteredByName || '—'} · ${existing.updatedAt ? stamp(existing.updatedAt, ar) : '—'}`
              : ''}
          </p>
        ) : previousBill ? (
          <p className="pu-muted">
            {ar ? 'آخر فاتورة' : 'Last bill'}: {periodLabel(previousBill.periodYear, previousBill.periodMonth, ar)}
            {' · '}
            {formatMoney(previousBill.amountMinor, previousBill.currency, locale)}
          </p>
        ) : null}

        {existing && BigInt(existing.paidMinor || '0') > 0n ? (
          <p className="pu-bill__meta">
            <span>
              {ar ? 'المدفوع' : 'Paid'} {formatMoney(existing.paidMinor, existing.currency, locale)}
            </span>
            <span>
              {ar ? 'المتبقي' : 'Remaining'}{' '}
              {formatMoney((BigInt(existing.amountMinor) - BigInt(existing.paidMinor)).toString(), existing.currency, locale)}
            </span>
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

        <label>
          {ar ? 'مرفق الفاتورة' : 'Bill attachment'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) {
                setFileName('');
                setFileData('');
                return;
              }
              setFileName(file.name);
              void fileBase64(file).then(setFileData).catch(() => setError(utilityError('utility_invalid', ar)));
            }}
          />
        </label>
        {existing?.attachmentAssetId ? (
          <a className="pu-btn" href={`/api/owner/property-utilities?billAttachment=${encodeURIComponent(existing.id)}`} target="_blank" rel="noreferrer">
            {ar ? 'عرض المرفق الحالي' : 'Open current attachment'}
          </a>
        ) : null}

        {revisions.length ? (
          <div className="pu-bill-history">
            <strong>{ar ? 'سجل التعديل' : 'Edit history'}</strong>
            {revisions.slice(0, 6).map((row) => (
              <p key={row.id}>
                {row.action === 'created' ? (ar ? 'إدخال' : 'Entered') : ar ? 'تعديل' : 'Updated'}
                {' · '}
                {row.changedByName || '—'}
                {' · '}
                {stamp(row.changedAt, ar)}
                {' · '}
                {row.previousAmountMinor
                  ? `${formatMoney(row.previousAmountMinor, account?.currency || 'OMR', locale)} → `
                  : ''}
                {formatMoney(row.amountMinor, account?.currency || 'OMR', locale)}
              </p>
            ))}
          </div>
        ) : null}

        {error ? (
          <p className="pu-error" role="alert">
            {error}
          </p>
        ) : null}

        <button type="submit" className="pu-btn pu-btn--primary" disabled={busy || saving || !account || !month || !year}>
          {saving || busy
            ? ar
              ? 'جارٍ الحفظ…'
              : 'Saving…'
            : existing
              ? ar
                ? 'تحديث الفاتورة'
                : 'Update bill'
              : ar
                ? 'حفظ الفاتورة'
                : 'Save bill'}
        </button>
      </form>
    </div>
  );
}
