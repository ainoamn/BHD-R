'use client';

import {
  accountIdByCode,
  receiptVoucherReady,
  type ReceiptVoucherAccount,
} from '@/components/accounting/receipt-voucher-fields';

export { accountIdByCode };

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

export function cashChannelAccountCode(method: string): string {
  if (method === 'cheque') return '1150';
  if (method === 'cash') return '1000';
  return '1100';
}

export function expenseAccountCodeFromCategory(category: string): string {
  const value = category.toLowerCase();
  if (/صيان|maint|repair/.test(value)) return '5100';
  if (/قانون|legal|قض|court/.test(value)) return '5200';
  if (/مرفق|util|كهرب|ماء|water|elec/.test(value)) return '5300';
  if (/راتب|salary|wage/.test(value)) return '5400';
  if (/مشتري|purchas/.test(value)) return '5600';
  if (/أخرى|other/.test(value)) return '5500';
  return '5000';
}

export function AccountingVoucherAccounts({
  locale,
  accounts,
  debitAccountId,
  creditAccountId,
  amountLabel,
  debitHint,
  creditHint,
  disabled,
  onDebitAccountId,
  onCreditAccountId,
}: {
  locale: 'ar' | 'en';
  accounts: ReceiptVoucherAccount[] | null;
  debitAccountId: string;
  creditAccountId: string;
  amountLabel: string;
  debitHint: string;
  creditHint: string;
  disabled?: boolean;
  onDebitAccountId: (value: string) => void;
  onCreditAccountId: (value: string) => void;
}) {
  const ar = locale === 'ar';
  const options = accountOptions(accounts, ar);
  const balanced = receiptVoucherReady({
    debitAccountId,
    creditAccountId,
    occurredOn: '2000-01-01',
  });

  return (
    <div className="accounting-receipt-voucher">
      <div className="accounting-receipt-voucher__toolbar">
        <h3>{ar ? 'قيد اليومية' : 'Journal voucher'}</h3>
      </div>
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
              <td>{debitHint}</td>
              <td>
                <select
                  value={debitAccountId}
                  disabled={disabled || options.length === 0}
                  onChange={(event) => onDebitAccountId(event.target.value)}
                  aria-label={ar ? 'الحساب المدين' : 'Debit account'}
                  required
                >
                  <option value="">{ar ? 'اختر الحساب المدين' : 'Select debit account'}</option>
                  {options.map(({ account, label }) => (
                    <option key={account.id} value={account.id}>
                      {label}
                    </option>
                  ))}
                </select>
              </td>
              <td className="num">{debitAccountId ? amountLabel : '—'}</td>
              <td className="num">—</td>
            </tr>
            <tr>
              <td>{creditHint}</td>
              <td>
                <select
                  value={creditAccountId}
                  disabled={disabled || options.length === 0}
                  onChange={(event) => onCreditAccountId(event.target.value)}
                  aria-label={ar ? 'الحساب الدائن' : 'Credit account'}
                  required
                >
                  <option value="">{ar ? 'اختر الحساب الدائن' : 'Select credit account'}</option>
                  {options.map(({ account, label }) => (
                    <option key={`c-${account.id}`} value={account.id}>
                      {label}
                    </option>
                  ))}
                </select>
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
      ) : null}
    </div>
  );
}

export function voucherAccountName(
  accounts: ReceiptVoucherAccount[] | null,
  accountId: string,
  ar: boolean,
): string {
  const hit = accounts?.find((row) => row.id === accountId);
  if (!hit) return '—';
  return accountLabel(hit, ar);
}
