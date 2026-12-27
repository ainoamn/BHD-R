'use client';

import type { ReactNode } from 'react';
import { formatMoney } from '@/lib/format';
import { debtWarningLabel, groupDebtWarnings, type DebtWarningItem } from '@/lib/tenant-debt-warning';
import '@/app/tenant-debt-alert.css';

export function TenantDebtAlert({
  items,
  locale,
  audience,
  action,
}: {
  items: DebtWarningItem[];
  locale: 'ar' | 'en';
  audience: 'owner' | 'tenant';
  action?: ReactNode;
}) {
  if (!items.length) return null;
  const ar = locale === 'ar';
  const overdue = items.some((item) => item.overdue);
  const totals = new Map<string, bigint>();
  for (const item of items) {
    totals.set(item.currency, (totals.get(item.currency) ?? 0n) + BigInt(item.amountMinor));
  }
  const total = [...totals]
    .map(([currency, amount]) => formatMoney(amount.toString(), currency, locale))
    .join(' + ');

  return (
    <div className="tenant-debt-alert" role="note">
      <div className="tenant-debt-alert__message">
        <strong>
          <span aria-hidden="true">⚠ </span>
          {audience === 'owner'
            ? overdue
              ? ar
                ? 'تنبيه: على المستأجر متأخرات'
                : 'Warning: the tenant has arrears'
              : ar
                ? 'تنبيه: على المستأجر فواتير خدمات غير مسددة'
                : 'Warning: the tenant has unpaid service bills'
            : overdue
              ? ar
                ? 'تنبيه: عليك متأخرات'
                : 'Warning: you have arrears'
              : ar
                ? 'تنبيه: عليك فواتير خدمات غير مسددة'
                : 'Warning: you have unpaid service bills'}
        </strong>
        {audience === 'tenant' ? (
          <span>
            {overdue
              ? ar
                ? 'عليك متأخرات إيجار أو فواتير خدمات مثل الكهرباء والماء أو مبالغ أخرى. عليك تصفيتها لتجنب رفض طلبك من المالك.'
                : 'You have overdue rent, service bills such as electricity or water, or other amounts. Settle them to avoid having your request rejected by the landlord.'
              : ar
                ? 'عليك فواتير خدمات غير مسددة. عليك تصفيتها لتجنب رفض طلبك من المالك.'
                : 'You have unpaid service bills. Settle them to avoid having your request rejected by the landlord.'}
          </span>
        ) : null}
      </div>
      <div className="tenant-debt-alert__details">
        {groupDebtWarnings(items).map((item) => (
          <span key={`${item.category}:${item.currency}`}>
            {debtWarningLabel(item.category, ar)}:{' '}
            <b>{formatMoney(item.amountMinor, item.currency, locale)}</b>
          </span>
        ))}
        <strong>
          {ar ? 'الإجمالي' : 'Total'}: {total}
        </strong>
        {action}
      </div>
    </div>
  );
}
