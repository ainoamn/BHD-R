'use client';

import type { LedgerAccountType } from '@/lib/accounting-gl';

export type ReceiptVoucherAccount = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  type: LedgerAccountType;
  active: boolean;
};

export function muscatTodayClient(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Muscat',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function accountIdByCode(
  accounts: ReceiptVoucherAccount[] | null | undefined,
  code: string,
): string {
  return accounts?.find((row) => row.code === code && row.active)?.id ?? '';
}

export function receiptVoucherReady(input: {
  debitAccountId: string;
  creditAccountId: string;
  occurredOn: string;
}): boolean {
  return Boolean(
    input.debitAccountId &&
      input.creditAccountId &&
      input.debitAccountId !== input.creditAccountId &&
      /^\d{4}-\d{2}-\d{2}$/.test(input.occurredOn),
  );
}

function accountLabel(account: ReceiptVoucherAccount, ar: boolean) {
  return `${ar ? account.nameAr : account.nameEn} · ${account.code}`;
}

function accountOptions(accounts: ReceiptVoucherAccount[] | null, ar: boolean) {
  const rank = (code: string) =>
    code.startsWith('UNT-') ? 0 : code.startsWith('PRP-') ? 1 : code.startsWith('OWN-') ? 2 : 3;
  return (accounts ?? [])
    .filter((row) => row.active)
    .slice()
    .sort((left, right) => rank(left.code) - rank(right.code) || left.code.localeCompare(right.code, 'en'))
    .map((account) => ({ account, label: accountLabel(account, ar) }));
}

export function ReceiptVoucherFields({
  locale,
  accounts,
  debitAccountId,
  creditAccountId,
  occurredOn,
  ownerName,
  amountLabel,
  disabled,
  onDebitAccountId,
  onCreditAccountId,
  onOccurredOn,
}: {
  locale: string;
  accounts: ReceiptVoucherAccount[] | null;
  debitAccountId: string;
  creditAccountId: string;
  occurredOn: string;
  ownerName?: string | null;
  amountLabel: string;
  disabled?: boolean;
  onDebitAccountId: (value: string) => void;
  onCreditAccountId: (value: string) => void;
  onOccurredOn: (value: string) => void;
}) {
  const ar = locale === 'ar';
  const options = accountOptions(accounts, ar);
  const debit = accounts?.find((row) => row.id === debitAccountId) ?? null;
  const credit = accounts?.find((row) => row.id === creditAccountId) ?? null;
  const balanced = receiptVoucherReady({ debitAccountId, creditAccountId, occurredOn });

  return (
    <div className="accounting-receipt-voucher">
      <div className="accounting-receipt-voucher__toolbar">
        <div>
          <h3>{ar ? 'قيد سند القبض' : 'Receipt journal'}</h3>
          <p>
            {ar
              ? 'مدين حساب الوحدة، ودائن حساب العقار داخل حساب المالك.'
              : 'Debit the unit account and credit the property account inside the owner account.'}
          </p>
        </div>
        <label>
          {ar ? 'تاريخ السند' : 'Voucher date'}
          <input
            type="date"
            value={occurredOn}
            max={muscatTodayClient()}
            disabled={disabled}
            onChange={(event) => onOccurredOn(event.target.value)}
          />
        </label>
      </div>

      {ownerName ? (
        <p className="accounting-receipt-voucher__owner">
          {ar ? 'حساب المالك' : 'Owner account'}
          <strong>{ownerName}</strong>
        </p>
      ) : null}

      <div className="accounting-receipt-voucher__table-wrap">
        <table className="accounting-receipt-voucher__table">
          <thead>
            <tr>
              <th>{ar ? 'البيان' : 'Narration'}</th>
              <th>{ar ? 'الحساب' : 'Account'}</th>
              <th>{ar ? 'مدين' : 'Debit'}</th>
              <th>{ar ? 'دائن' : 'Credit'}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{ar ? 'من حـ / الوحدة' : 'Dr unit'}</td>
              <td>
                <select
                  value={debitAccountId}
                  disabled={disabled || options.length === 0}
                  onChange={(event) => onDebitAccountId(event.target.value)}
                  aria-label={ar ? 'الحساب المدين — الوحدة' : 'Debit account — unit'}
                >
                  <option value="">{ar ? 'اختر حساب الوحدة' : 'Select unit account'}</option>
                  {options.map(({ account, label }) => (
                    <option key={account.id} value={account.id}>
                      {label}
                    </option>
                  ))}
                </select>
                {debit ? <small>{ar ? debit.nameAr : debit.nameEn}</small> : null}
              </td>
              <td className="num">{debitAccountId ? amountLabel : '—'}</td>
              <td className="num">—</td>
            </tr>
            <tr>
              <td>{ar ? 'إلى حـ / العقار' : 'Cr property'}</td>
              <td>
                <select
                  value={creditAccountId}
                  disabled={disabled || options.length === 0}
                  onChange={(event) => onCreditAccountId(event.target.value)}
                  aria-label={ar ? 'الحساب الدائن — العقار' : 'Credit account — property'}
                >
                  <option value="">{ar ? 'اختر حساب العقار' : 'Select property account'}</option>
                  {options.map(({ account, label }) => (
                    <option key={account.id} value={account.id}>
                      {label}
                    </option>
                  ))}
                </select>
                {credit ? <small>{ar ? credit.nameAr : credit.nameEn}</small> : null}
              </td>
              <td className="num">—</td>
              <td className="num">{creditAccountId ? amountLabel : '—'}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>{ar ? 'المجموع' : 'Total'}</td>
              <td className="num">{balanced ? amountLabel : '—'}</td>
              <td className="num">{balanced ? amountLabel : '—'}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {options.length === 0 ? (
        <p className="accounting-receipt-voucher__empty">
          {ar ? 'دليل الحسابات غير محمّل بعد.' : 'The chart of accounts is not loaded yet.'}
        </p>
      ) : null}
      {debitAccountId && creditAccountId && debitAccountId === creditAccountId ? (
        <p className="accounting-receipt-voucher__empty">
          {ar ? 'الحساب المدين يجب أن يختلف عن الحساب الدائن.' : 'Debit and credit accounts must differ.'}
        </p>
      ) : balanced ? (
        <p className="accounting-receipt-voucher__balanced">
          {ar ? 'القيد متوازن: المدين يساوي الدائن.' : 'Balanced: debit equals credit.'}
        </p>
      ) : null}
    </div>
  );
}
