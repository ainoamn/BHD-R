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

export function ReceiptVoucherFields({
  locale,
  accounts,
  debitAccountId,
  creditAccountId,
  occurredOn,
  ownerName,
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
  disabled?: boolean;
  onDebitAccountId: (value: string) => void;
  onCreditAccountId: (value: string) => void;
  onOccurredOn: (value: string) => void;
}) {
  const ar = locale === 'ar';
  const options = (accounts ?? [])
    .filter((row) => row.active)
    .slice()
    .sort((left, right) => left.code.localeCompare(right.code, 'en'));

  return (
    <div className="accounting-receipt-voucher">
      <h3>{ar ? 'سند القبض' : 'Receipt voucher'}</h3>
      <p>
        {ar
          ? 'المدين حساب الوحدة، والدائن حساب العقار. حساب العقار يظهر داخل حساب المالك، فتجتمع عقارات المالك الواحد تحت حسابه.'
          : 'Debit the unit account and credit the property account. The property account sits inside the owner account, so one owner’s properties stay together.'}
      </p>
      {ownerName ? (
        <p className="accounting-receipt-voucher__owner">
          {ar ? 'حساب المالك:' : 'Owner account:'} <strong>{ownerName}</strong>
        </p>
      ) : null}
      <div className="accounting-receipt-voucher__grid">
        <label>
          {ar ? 'الحساب المدين — الوحدة' : 'Debit account — unit'}
          <select
            value={debitAccountId}
            disabled={disabled || options.length === 0}
            onChange={(event) => onDebitAccountId(event.target.value)}
          >
            <option value="">{ar ? 'اختر الحساب المدين' : 'Select debit account'}</option>
            {options.map((account) => (
              <option key={account.id} value={account.id}>
                {account.code} — {ar ? account.nameAr : account.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ar ? 'الحساب الدائن — العقار' : 'Credit account — property'}
          <select
            value={creditAccountId}
            disabled={disabled || options.length === 0}
            onChange={(event) => onCreditAccountId(event.target.value)}
          >
            <option value="">{ar ? 'اختر الحساب الدائن' : 'Select credit account'}</option>
            {options.map((account) => (
              <option key={account.id} value={account.id}>
                {account.code} — {ar ? account.nameAr : account.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label>
          {ar ? 'تاريخ الاستلام' : 'Receipt date'}
          <input
            type="date"
            value={occurredOn}
            max={muscatTodayClient()}
            disabled={disabled}
            onChange={(event) => onOccurredOn(event.target.value)}
          />
        </label>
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
