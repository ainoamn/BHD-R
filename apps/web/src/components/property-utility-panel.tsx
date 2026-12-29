'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { formatMoney } from '@/lib/format';
import { periodLabel, type UtilityBoard } from '@/lib/property-utilities-shared';
import '@/app/property-utilities.css';

export function PropertyUtilityPanel({
  locale,
  portal = 'owner',
  propertyId,
  unitId,
  contract,
  title,
}: {
  locale: 'ar' | 'en';
  portal?: 'owner' | 'developer';
  propertyId?: string;
  unitId?: string;
  contract?: string | null;
  title: string;
}) {
  const ar = locale === 'ar';
  const [board, setBoard] = useState<UtilityBoard | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (propertyId) params.set('propertyId', propertyId);
    if (unitId) params.set('unitId', unitId);
    if (contract) params.set('contract', contract);
    const controller = new AbortController();
    void fetch(`/api/owner/property-utilities?${params}`, {
      credentials: 'same-origin',
      signal: controller.signal,
      headers: { accept: 'application/json' },
    })
      .then(async (response) => (response.ok ? ((await response.json()) as UtilityBoard) : null))
      .then((data) => {
        if (data) setBoard(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [propertyId, unitId, contract]);

  if (!board) return null;
  const href = `/${portal}/property-utilities?${new URLSearchParams({
    ...(propertyId ? { propertyId } : {}),
    ...(unitId ? { unitId } : {}),
    ...(contract ? { contract } : {}),
  })}`;

  return (
    <section className="pu">
      <div className="pu-bar">
        <strong>{title}</strong>
        <Link href={href}>{ar ? 'فتح الحسابات' : 'Open accounts'}</Link>
      </div>
      <div className="pu-table-wrap">
        <table className="pu-table">
          <thead>
            <tr>
              <th>{ar ? 'الوحدة' : 'Unit'}</th>
              <th>{ar ? 'الخدمة' : 'Service'}</th>
              <th>{ar ? 'الحساب' : 'Account'}</th>
              <th>{ar ? 'العداد' : 'Meter'}</th>
              <th>{ar ? 'المتأخر' : 'Arrears'}</th>
              <th>{ar ? 'آخر دفعة' : 'Last payment'}</th>
            </tr>
          </thead>
          <tbody>
            {board.accounts.map((account) => (
              <tr key={account.id}>
                <td data-label={ar ? 'الوحدة' : 'Unit'}>{account.unitCode || (ar ? 'المبنى' : 'Building')}</td>
                <td data-label={ar ? 'الخدمة' : 'Service'}>{ar ? account.serviceAr : account.serviceEn}</td>
                <td data-label={ar ? 'الحساب' : 'Account'}>
                  <bdi dir="ltr">{account.accountNumber || '—'}</bdi>
                </td>
                <td data-label={ar ? 'العداد' : 'Meter'}>
                  <bdi dir="ltr">{account.meterNumber || '—'}</bdi>
                </td>
                <td
                  data-label={ar ? 'المتأخر' : 'Arrears'}
                  className={BigInt(account.arrearsMinor) > 0n ? 'pu-late' : undefined}
                >
                  {formatMoney(account.arrearsMinor, account.currency, locale)}
                </td>
                <td data-label={ar ? 'آخر دفعة' : 'Last payment'}>{account.lastPaidOn || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {board.payments.length ? (
        <div className="pu-table-wrap">
          <table className="pu-table">
            <thead>
              <tr>
                <th>{ar ? 'الدفع' : 'Payment'}</th>
                <th>{ar ? 'الخدمة' : 'Service'}</th>
                <th>{ar ? 'الشهر' : 'Month'}</th>
                <th>{ar ? 'المبلغ' : 'Amount'}</th>
              </tr>
            </thead>
            <tbody>
              {board.payments.slice(0, 8).map((payment) => (
                <tr key={payment.id}>
                  <td data-label={ar ? 'الدفع' : 'Payment'}>{payment.paidOn}</td>
                  <td data-label={ar ? 'الخدمة' : 'Service'}>{ar ? payment.serviceAr : payment.serviceEn}</td>
                  <td data-label={ar ? 'الشهر' : 'Month'}>{periodLabel(payment.periodYear, payment.periodMonth, ar)}</td>
                  <td data-label={ar ? 'المبلغ' : 'Amount'}>{formatMoney(payment.amountMinor, payment.currency, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="pu-muted">{ar ? 'لا مدفوعات مسجّلة في هذه الفترة.' : 'No payments recorded in this period.'}</p>
      )}
    </section>
  );
}
