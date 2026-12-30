'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { formatMoney } from '@/lib/format';
import { periodLabel, utilityAccountIncomplete, utilityRemainingMinor, type UtilityBoard } from '@/lib/property-utilities-shared';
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
  const search = useSearchParams();
  const tabAu = search.get('au')?.trim() || '';
  const [board, setBoard] = useState<UtilityBoard | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (propertyId) params.set('propertyId', propertyId);
    if (unitId) params.set('unitId', unitId);
    if (contract) params.set('contract', contract);
    const controller = new AbortController();

    async function load() {
      const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
      const response = await fetch(`/api/owner/property-utilities?${params}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
        headers: tabBoundAuthHeaders({ accept: 'application/json' }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as UtilityBoard;
      setBoard(data);
    }

    void load().catch(() => undefined);
    const onFocus = () => {
      void load().catch(() => undefined);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      controller.abort();
      window.removeEventListener('focus', onFocus);
    };
  }, [propertyId, unitId, contract, tabAu]);

  if (!board) return null;
  const href = `/${portal}/property-utilities?${new URLSearchParams({
    ...(propertyId ? { propertyId } : {}),
    ...(unitId ? { unitId } : {}),
    ...(contract ? { contract } : {}),
  })}`;
  const editHref = `/${portal}/property-utilities/units`;
  const groups = new Map<string, typeof board.accounts>();
  for (const account of board.accounts) {
    if (account.absent) continue;
    const key = account.unitCode || (ar ? 'المبنى' : 'Building');
    groups.set(key, [...(groups.get(key) ?? []), account]);
  }

  return (
    <section className="pu">
      <div className="pu-bar">
        <strong>{title}</strong>
        <span className="pu-actions">
          {portal === 'owner' && propertyId ? <Link href={editHref}>{ar ? 'تعديل الحسابات' : 'Edit accounts'}</Link> : null}
          <Link href={href}>{ar ? 'فتح الحسابات' : 'Open accounts'}</Link>
        </span>
      </div>
      {[...groups.entries()].map(([label, accounts]) => (
        <div key={label} className="pu-table-wrap">
          <table className="pu-table">
            <thead>
              <tr>
                <th colSpan={6}>{label}</th>
              </tr>
              <tr>
                <th>{ar ? 'الخدمة' : 'Service'}</th>
                <th>{ar ? 'الحساب' : 'Account'}</th>
                <th>{ar ? 'العداد' : 'Meter'}</th>
                <th>{ar ? 'الحالة' : 'Status'}</th>
                <th>{ar ? 'المتأخر' : 'Arrears'}</th>
                <th>{ar ? 'آخر دفعة' : 'Last payment'}</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => {
                const incomplete = utilityAccountIncomplete(account);
                return (
                  <tr key={account.id} className={incomplete ? 'pu-row--missing' : undefined}>
                    <td data-label={ar ? 'الخدمة' : 'Service'}>{ar ? account.serviceAr : account.serviceEn}</td>
                    <td data-label={ar ? 'الحساب' : 'Account'}>
                      <bdi dir="ltr">{account.accountNumber || '—'}</bdi>
                    </td>
                    <td data-label={ar ? 'العداد' : 'Meter'}>
                      <bdi dir="ltr">{account.meterNumber || '—'}</bdi>
                      {account.meterPhotoAssetId ? (
                        <a
                          href={`/api/owner/property-utilities?photo=${encodeURIComponent(account.id)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {' · '}
                          {ar ? 'صورة العداد' : 'Meter photo'}
                        </a>
                      ) : null}
                    </td>
                    <td data-label={ar ? 'الحالة' : 'Status'}>
                      {incomplete ? (ar ? 'ناقص' : 'Incomplete') : ar ? 'مكتمل' : 'Complete'}
                    </td>
                    <td
                      data-label={ar ? 'المتبقي' : 'Remaining'}
                      className={
                        BigInt(utilityRemainingMinor(account.billedMinor, account.paidMinor)) > 0n ? 'pu-late' : undefined
                      }
                    >
                      {formatMoney(utilityRemainingMinor(account.billedMinor, account.paidMinor), account.currency, locale)}
                    </td>
                    <td data-label={ar ? 'آخر دفعة' : 'Last payment'}>{account.lastPaidOn || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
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
