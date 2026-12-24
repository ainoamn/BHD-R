'use client';

import type { ReactNode } from 'react';
import { cashAccountCode, channelFromMethod, expenseCodeFromCategory } from '@/lib/accounting-posting';
import { formatMoney } from '@/lib/format';

export type AccountingDocFact = {
  label: string;
  value: string;
  amount?: boolean;
};

export type AccountingPostingLine = {
  narration: string;
  account: string;
  debitMinor: string;
  creditMinor: string;
};

const EXPENSE_NAMES: Record<string, { ar: string; en: string }> = {
  '5000': { ar: 'مصروفات التشغيل', en: 'Operating expenses' },
  '5100': { ar: 'مصروفات الصيانة', en: 'Maintenance expenses' },
  '5200': { ar: 'مصروفات إدارية وقانونية', en: 'Admin and legal' },
  '5300': { ar: 'مرافق وإيجارات', en: 'Utilities and rents' },
  '5500': { ar: 'مصروفات أخرى', en: 'Other expenses' },
};

export function omrInputToMinor(value: string): string {
  const cleaned = value.trim().replace(/,/g, '');
  if (!cleaned) return '0';
  if (/^\d+$/.test(cleaned)) return (BigInt(cleaned) * 1000n).toString();
  const match = cleaned.match(/^(\d+)(?:\.(\d{1,3}))?$/);
  if (!match) return '0';
  return `${match[1]}${(match[2] ?? '').padEnd(3, '0')}`.replace(/^0+(?=\d)/, '') || '0';
}

export function parseOmrInput(value: string): string | null {
  const cleaned = value.trim().replace(/,/g, '');
  if (!cleaned) return null;
  const negative = cleaned.startsWith('-');
  const raw = negative ? cleaned.slice(1).trim() : cleaned;
  if (!/^\d+$/.test(raw) && !/^\d+\.\d{1,3}$/.test(raw)) return null;
  const minor = omrInputToMinor(raw);
  return negative && minor !== '0' ? `-${minor}` : minor;
}

export function minorToOmrInput(minor: string): string {
  if (!/^\d+$/.test(minor.trim())) return '';
  const n = BigInt(minor.trim());
  const whole = n / 1000n;
  const frac = (n % 1000n).toString().padStart(3, '0');
  return `${whole}.${frac}`;
}

export function omrLabel(minor: string, ar: boolean): string {
  if (!minor || minor === '0') return '—';
  return formatMoney(minor, 'OMR', ar ? 'ar' : 'en');
}

export function cashAccountLabel(method: string, ar: boolean): string {
  const code = cashAccountCode(channelFromMethod(method));
  if (code === '1100') return ar ? 'البنوك · 1100' : 'Banks · 1100';
  if (code === '1150') return ar ? 'شيكات برسم التحصيل · 1150' : 'Cheques under collection · 1150';
  return ar ? 'الصندوق · 1000' : 'Cash · 1000';
}

export function expensePreviewLines(input: {
  category: string;
  amountMinor: string;
  ar: boolean;
}): AccountingPostingLine[] {
  const code = expenseCodeFromCategory(input.category);
  const named = EXPENSE_NAMES[code] ?? EXPENSE_NAMES['5000']!;
  const expense = `${input.ar ? named.ar : named.en} · ${code}`;
  const bank = input.ar ? 'البنوك · 1100' : 'Banks · 1100';
  return [
    {
      narration: input.ar ? 'من حـ / المصروف' : 'Dr expense',
      account: expense,
      debitMinor: input.amountMinor,
      creditMinor: '0',
    },
    {
      narration: input.ar ? 'إلى حـ / البنك' : 'Cr bank',
      account: bank,
      debitMinor: '0',
      creditMinor: input.amountMinor,
    },
  ];
}

export function incomePreviewLines(input: {
  method: string;
  amountMinor: string;
  ar: boolean;
}): AccountingPostingLine[] {
  return [
    {
      narration: input.ar ? 'من حـ / التحصيل' : 'Dr collection',
      account: cashAccountLabel(input.method, input.ar),
      debitMinor: input.amountMinor,
      creditMinor: '0',
    },
    {
      narration: input.ar ? 'إلى حـ / الإيراد' : 'Cr revenue',
      account: input.ar ? 'إيرادات أخرى · 4300' : 'Other revenue · 4300',
      debitMinor: '0',
      creditMinor: input.amountMinor,
    },
  ];
}

export function purchasePreviewLines(input: {
  method: string;
  amountMinor: string;
  ar: boolean;
}): AccountingPostingLine[] {
  const credit =
    input.method === 'payable'
      ? input.ar
        ? 'الموردون · 2000'
        : 'Payables · 2000'
      : cashAccountLabel(input.method, input.ar);
  return [
    {
      narration: input.ar ? 'من حـ / المشتريات' : 'Dr purchases',
      account: input.ar ? 'مشتريات · 5600' : 'Purchases · 5600',
      debitMinor: input.amountMinor,
      creditMinor: '0',
    },
    {
      narration: input.ar ? 'إلى حـ / السداد' : 'Cr payment',
      account: credit,
      debitMinor: '0',
      creditMinor: input.amountMinor,
    },
  ];
}

export function salePreviewLines(input: {
  method: string;
  amountMinor: string;
  ar: boolean;
}): AccountingPostingLine[] {
  const debit =
    input.method === 'receivable'
      ? input.ar
        ? 'ذمم المستأجرين · 1200'
        : 'Tenant receivables · 1200'
      : cashAccountLabel(input.method, input.ar);
  return [
    {
      narration: input.ar ? 'من حـ / التحصيل' : 'Dr collection',
      account: debit,
      debitMinor: input.amountMinor,
      creditMinor: '0',
    },
    {
      narration: input.ar ? 'إلى حـ / المبيعات' : 'Cr sales',
      account: input.ar ? 'مبيعات · 4400' : 'Sales · 4400',
      debitMinor: '0',
      creditMinor: input.amountMinor,
    },
  ];
}

export function AccountingDocFacts({ items }: { items: AccountingDocFact[] }) {
  return (
    <dl className="accounting-receipt-facts accounting-doc-facts">
      {items.map((item) => (
        <div key={item.label} className={item.amount ? 'is-amount' : undefined}>
          <dt>{item.label}</dt>
          <dd>{item.value || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AccountingOptionalDetails({
  locale,
  children,
}: {
  locale: 'ar' | 'en';
  children: ReactNode;
}) {
  const ar = locale === 'ar';
  return (
    <details className="accounting-optional-details">
      <summary>{ar ? 'تفاصيل إضافية' : 'More details'}</summary>
      <div className="accounting-optional-details__body">{children}</div>
    </details>
  );
}

export function AccountingPostingPreview({
  locale,
  title,
  hint,
  lines,
}: {
  locale: 'ar' | 'en';
  title: string;
  hint: string;
  lines: AccountingPostingLine[];
}) {
  const ar = locale === 'ar';
  const debit = lines.reduce((sum, line) => sum + BigInt(line.debitMinor || '0'), 0n);
  const credit = lines.reduce((sum, line) => sum + BigInt(line.creditMinor || '0'), 0n);
  const balanced = debit > 0n && debit === credit;
  const amount = debit > 0n ? omrLabel(debit.toString(), ar) : '—';

  return (
    <div className="accounting-receipt-voucher accounting-doc-voucher">
      <div className="accounting-receipt-voucher__toolbar">
        <div>
          <h3>{title}</h3>
          <p>{hint}</p>
        </div>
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
            {lines.map((line) => (
              <tr key={`${line.narration}:${line.account}`}>
                <td>{line.narration}</td>
                <td>{line.account}</td>
                <td className="num">{line.debitMinor !== '0' ? omrLabel(line.debitMinor, ar) : '—'}</td>
                <td className="num">{line.creditMinor !== '0' ? omrLabel(line.creditMinor, ar) : '—'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>{ar ? 'المجموع' : 'Total'}</td>
              <td className="num">{balanced ? amount : '—'}</td>
              <td className="num">{balanced ? amount : '—'}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {balanced ? (
        <p className="accounting-receipt-voucher__balanced">
          {ar ? 'القيد متوازن: المدين يساوي الدائن.' : 'Balanced: debit equals credit.'}
        </p>
      ) : (
        <p className="accounting-receipt-voucher__empty">
          {ar ? 'أدخل المبلغ ليظهر قيد الترحيل المتوازن.' : 'Enter the amount to show the balanced posting.'}
        </p>
      )}
    </div>
  );
}
