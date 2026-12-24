'use client';

import { omrInputToMinor, omrLabel } from '@/components/accounting/accounting-document';
import { voucherAccountName } from '@/components/accounting/accounting-voucher-accounts';
import type { ReceiptVoucherAccount } from '@/components/accounting/receipt-voucher-fields';

export type AccountingEntryLineDraft = {
  description: string;
  amount: string;
  accountId: string;
};

export function emptyEntryLine(accountId = ''): AccountingEntryLineDraft {
  return { description: '', amount: '', accountId };
}

export function entryLinesTotalMinor(lines: AccountingEntryLineDraft[]): string {
  return lines
    .reduce((sum, line) => sum + BigInt(omrInputToMinor(line.amount) || '0'), 0n)
    .toString();
}

export function entryLinesReady(
  lines: AccountingEntryLineDraft[],
  counterpartAccountId: string,
): boolean {
  if (!counterpartAccountId || !lines.length) return false;
  return lines.every((line) => {
    const amountMinor = omrInputToMinor(line.amount);
    return (
      line.description.trim().length >= 2 &&
      Boolean(line.accountId) &&
      line.accountId !== counterpartAccountId &&
      /^[1-9]\d*$/.test(amountMinor)
    );
  });
}

export function parsedEntryLines(lines: AccountingEntryLineDraft[]) {
  return lines.map((line) => ({
    description: line.description.trim(),
    memo: line.description.trim(),
    amountMinor: omrInputToMinor(line.amount),
    accountId: line.accountId,
  }));
}

function accountOptions(accounts: ReceiptVoucherAccount[] | null, ar: boolean) {
  return (accounts ?? [])
    .filter((row) => row.active)
    .slice()
    .sort((left, right) => left.code.localeCompare(right.code, 'en'))
    .map((account) => ({
      id: account.id,
      label: `${ar ? account.nameAr : account.nameEn} · ${account.code}`,
    }));
}

export function AccountingEntryLines({
  locale,
  accounts,
  lines,
  counterpartAccountId,
  counterpartLabel,
  itemsAreDebit,
  disabled,
  onLines,
  onCounterpartAccountId,
}: {
  locale: 'ar' | 'en';
  accounts: ReceiptVoucherAccount[] | null;
  lines: AccountingEntryLineDraft[];
  counterpartAccountId: string;
  counterpartLabel: string;
  itemsAreDebit: boolean;
  disabled?: boolean;
  onLines: (lines: AccountingEntryLineDraft[]) => void;
  onCounterpartAccountId: (value: string) => void;
}) {
  const ar = locale === 'ar';
  const options = accountOptions(accounts, ar);
  const totalMinor = entryLinesTotalMinor(lines);
  const ready = entryLinesReady(lines, counterpartAccountId);

  return (
    <div className="accounting-receipt-voucher accounting-entry-lines">
      <div className="accounting-receipt-voucher__toolbar">
        <h3>{ar ? 'بنود المعاملة' : 'Transaction lines'}</h3>
        <button
          type="button"
          className="button button--quiet"
          disabled={disabled || lines.length >= 20}
          onClick={() =>
            onLines([...lines, emptyEntryLine(lines[0]?.accountId || '')])
          }
        >
          {ar ? '＋ بند' : '+ Line'}
        </button>
      </div>
      <div className="accounting-receipt-voucher__table-wrap">
        <table className="accounting-receipt-voucher__table accounting-journal-table">
          <thead>
            <tr>
              <th>{ar ? 'البيان' : 'Narration'}</th>
              <th>{ar ? 'الحساب' : 'Account'}</th>
              <th>{ar ? 'المبلغ' : 'Amount'}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => (
              <tr key={index}>
                <td>
                  <input
                    value={line.description}
                    disabled={disabled}
                    placeholder={ar ? 'بيان البند' : 'Line narration'}
                    onChange={(event) => {
                      const next = [...lines];
                      next[index] = { ...line, description: event.target.value };
                      onLines(next);
                    }}
                    required
                  />
                </td>
                <td>
                  <select
                    value={line.accountId}
                    disabled={disabled || options.length === 0}
                    onChange={(event) => {
                      const next = [...lines];
                      next[index] = { ...line, accountId: event.target.value };
                      onLines(next);
                    }}
                    required
                  >
                    <option value="">{ar ? 'اختر الحساب' : 'Select account'}</option>
                    {options.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    inputMode="decimal"
                    value={line.amount}
                    disabled={disabled}
                    placeholder="0.000"
                    onChange={(event) => {
                      const next = [...lines];
                      next[index] = { ...line, amount: event.target.value };
                      onLines(next);
                    }}
                    required
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    disabled={disabled || lines.length <= 1}
                    onClick={() => onLines(lines.filter((_, i) => i !== index))}
                    aria-label={ar ? 'حذف البند' : 'Remove line'}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>{ar ? 'الإجمالي' : 'Total'}</td>
              <td className="num">{omrLabel(totalMinor, ar)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <label className="accounting-entry-lines__counterpart">
        {counterpartLabel}
        <select
          value={counterpartAccountId}
          disabled={disabled || options.length === 0}
          onChange={(event) => onCounterpartAccountId(event.target.value)}
          required
        >
          <option value="">{ar ? 'اختر الحساب المقابل' : 'Select counterpart account'}</option>
          {options.map((option) => (
            <option key={`c-${option.id}`} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <div className="accounting-receipt-voucher__table-wrap">
        <table className="accounting-receipt-voucher__table">
          <thead>
            <tr>
              <th>{ar ? 'القيد' : 'Journal'}</th>
              <th>{ar ? 'الحساب' : 'Account'}</th>
              <th>{ar ? 'مدين' : 'Debit'}</th>
              <th>{ar ? 'دائن' : 'Credit'}</th>
            </tr>
          </thead>
          <tbody>
            {!itemsAreDebit ? (
              <tr>
                <td>{ar ? 'من حـ / المقابل' : 'Dr counterpart'}</td>
                <td>{voucherAccountName(accounts, counterpartAccountId, ar)}</td>
                <td className="num">{ready ? omrLabel(totalMinor, ar) : '—'}</td>
                <td className="num">—</td>
              </tr>
            ) : null}
            {lines.map((line, index) => (
              <tr key={`j-${index}`}>
                <td>{line.description.trim() || (ar ? `بند ${index + 1}` : `Line ${index + 1}`)}</td>
                <td>{voucherAccountName(accounts, line.accountId, ar)}</td>
                <td className="num">
                  {itemsAreDebit && /^[1-9]\d*$/.test(omrInputToMinor(line.amount))
                    ? omrLabel(omrInputToMinor(line.amount), ar)
                    : '—'}
                </td>
                <td className="num">
                  {!itemsAreDebit && /^[1-9]\d*$/.test(omrInputToMinor(line.amount))
                    ? omrLabel(omrInputToMinor(line.amount), ar)
                    : '—'}
                </td>
              </tr>
            ))}
            {itemsAreDebit ? (
              <tr>
                <td>{ar ? 'إلى حـ / المقابل' : 'Cr counterpart'}</td>
                <td>{voucherAccountName(accounts, counterpartAccountId, ar)}</td>
                <td className="num">—</td>
                <td className="num">{ready ? omrLabel(totalMinor, ar) : '—'}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
