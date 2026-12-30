'use client';

import { useEffect, useState } from 'react';
import { formatMoney } from '@/lib/format';
import {
  periodLabel,
  utilityError,
  type UtilityStatement,
} from '@/lib/property-utilities-shared';

function stamp(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function statementPrintHref(locale: string, portal: string, accountId: string, au: string): string {
  const params = new URLSearchParams({ statement: '1', accountId });
  if (au) params.set('au', au);
  return `/${locale}/${portal}/property-utilities/print?${params.toString()}`;
}

export function PropertyUtilitiesStatementDialog({
  locale,
  portal,
  accountId,
  au,
  canWrite = false,
  onClose,
  onEdit,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  accountId: string;
  au: string;
  canWrite?: boolean;
  onClose: () => void;
  onEdit?: (bill: { accountId: string; periodYear: number; periodMonth: number }) => void;
}) {
  const ar = locale === 'ar';
  const [statement, setStatement] = useState<UtilityStatement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
      const response = await fetch(`/api/owner/property-utilities?statement=1&accountId=${encodeURIComponent(accountId)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: tabBoundAuthHeaders({ accept: 'application/json' }),
      });
      const data = (await response.json()) as UtilityStatement & { error?: { code?: string } };
      if (cancelled) return;
      if (!response.ok) throw new Error(data.error?.code || 'update_failed');
      setStatement(data);
    })().catch((caught: unknown) => {
      if (!cancelled) setError(utilityError(caught instanceof Error ? caught.message : '', ar));
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, ar]);

  const money = (amount: string) => formatMoney(amount, statement?.account.currency || 'OMR', locale);
  let balance = 0n;
  const service =
    statement?.account.serviceCode === 'water_sewage'
      ? ar
        ? 'الماء'
        : 'Water'
      : ar
        ? statement?.account.serviceAr
        : statement?.account.serviceEn;

  return (
    <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-statement-title">
      <div className="pu-dialog__card pu-statement">
        <header className="pu-statement__head">
          <div>
            <p className="pu-statement__kicker">{ar ? 'حسابات خدمات العقارات' : 'Property service accounts'}</p>
            <h2 id="pu-statement-title">{ar ? 'كشف حساب الفواتير' : 'Bill account statement'}</h2>
          </div>
          <button type="button" className="pu-btn" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>
        {error ? <p className="pu-error">{error}</p> : null}
        {!statement && !error ? <p className="pu-muted">{ar ? 'جارٍ تحميل الكشف…' : 'Loading the statement…'}</p> : null}
        {statement ? (
          <>
            <p className="pu-bill__meta">
              <span>{ar ? statement.account.propertyNameAr : statement.account.propertyNameEn}</span>
              <span>{statement.account.unitCode || (ar ? 'المبنى' : 'Building')}</span>
              <span>{service}</span>
              <span>
                {ar ? 'رقم الحساب' : 'Account'} <bdi dir="ltr">{statement.account.accountNumber || '—'}</bdi>
              </span>
            </p>
            <div className="pu-stats pu-statement__stats">
              <div className="pu-stat">
                <span>{ar ? 'إجمالي الفواتير' : 'Billed'}</span>
                <strong>{money(statement.billedMinor)}</strong>
              </div>
              <div className="pu-stat">
                <span>{ar ? 'المدفوع' : 'Paid'}</span>
                <strong>{money(statement.paidMinor)}</strong>
              </div>
              <div className={`pu-stat${BigInt(statement.remainingMinor) > 0n ? ' pu-stat--late' : ''}`}>
                <span>{ar ? 'المتبقي' : 'Remaining'}</span>
                <strong>{money(statement.remainingMinor)}</strong>
              </div>
            </div>
            <div className="pu-table-wrap">
              <table className="pu-table">
                <thead>
                  <tr>
                    <th>{ar ? 'الشهر' : 'Month'}</th>
                    <th>{ar ? 'الفاتورة' : 'Bill'}</th>
                    <th>{ar ? 'المدفوع' : 'Paid'}</th>
                    <th>{ar ? 'المتبقي' : 'Remaining'}</th>
                    <th>{ar ? 'الرصيد' : 'Balance'}</th>
                    {canWrite ? <th>{ar ? 'تعديل' : 'Edit'}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {statement.bills.length ? (
                    statement.bills.map((bill) => {
                      const remaining = (BigInt(bill.amountMinor) - BigInt(bill.paidMinor)).toString();
                      balance += BigInt(remaining);
                      return (
                        <tr key={bill.id}>
                          <td>{periodLabel(bill.periodYear, bill.periodMonth, ar)}</td>
                          <td>{money(bill.amountMinor)}</td>
                          <td>{money(bill.paidMinor)}</td>
                          <td className={BigInt(remaining) > 0n ? 'pu-late' : undefined}>{money(remaining)}</td>
                          <td>{money(balance.toString())}</td>
                          {canWrite ? (
                            <td>
                              <button
                                type="button"
                                className="pu-btn"
                                onClick={() =>
                                  onEdit?.({
                                    accountId: bill.accountId,
                                    periodYear: bill.periodYear,
                                    periodMonth: bill.periodMonth,
                                  })
                                }
                              >
                                {ar ? 'تعديل المبلغ' : 'Edit amount'}
                              </button>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={canWrite ? 6 : 5}>{ar ? 'لا فواتير مسجّلة لهذا الحساب.' : 'No bills recorded for this account.'}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {statement.payments.length ? (
              <div className="pu-table-wrap">
                <table className="pu-table">
                  <thead>
                    <tr>
                      <th>{ar ? 'تاريخ الدفع' : 'Paid on'}</th>
                      <th>{ar ? 'الشهر' : 'Month'}</th>
                      <th>{ar ? 'المبلغ' : 'Amount'}</th>
                      <th>{ar ? 'المرجع' : 'Reference'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statement.payments.map((payment) => (
                      <tr key={payment.id}>
                        <td>{payment.paidOn}</td>
                        <td>{periodLabel(payment.periodYear, payment.periodMonth, ar)}</td>
                        <td>{money(payment.amountMinor)}</td>
                        <td>{payment.reference || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {statement.revisions.length ? (
              <div className="pu-bill-history">
                <strong>{ar ? 'سجل التعديل' : 'Edit history'}</strong>
                {statement.revisions.slice(0, 8).map((row) => (
                  <p key={row.id}>
                    {periodLabel(row.periodYear, row.periodMonth, ar)}
                    {' · '}
                    {row.action === 'created' ? (ar ? 'إدخال' : 'Entered') : ar ? 'تعديل' : 'Updated'}
                    {' · '}
                    {row.changedByName || '—'}
                    {' · '}
                    {stamp(row.changedAt, ar)}
                  </p>
                ))}
              </div>
            ) : null}
            <div className="pu-actions">
              <a className="pu-btn pu-btn--primary" href={statementPrintHref(locale, portal, accountId, au)} target="_blank" rel="noreferrer">
                {ar ? 'طباعة الكشف' : 'Print statement'}
              </a>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
