'use client';

import { useEffect, useState } from 'react';
import { formatMoney } from '@/lib/format';
import {
  periodLabel,
  utilityError,
  utilityStatementLines,
  type UtilityStatement,
} from '@/lib/property-utilities-shared';

export type UtilityStatementPrintPart = 'statement' | 'report' | 'both';

function stamp(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function statementPrintHref(
  locale: string,
  portal: string,
  accountId: string,
  au: string,
  part: UtilityStatementPrintPart = 'statement',
): string {
  const params = new URLSearchParams({ statement: '1', accountId, part });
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
  const [tab, setTab] = useState<'statement' | 'report'>('statement');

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
  const service =
    statement?.account.serviceCode === 'water_sewage'
      ? ar
        ? 'الماء'
        : 'Water'
      : ar
        ? statement?.account.serviceAr
        : statement?.account.serviceEn;
  const lines = statement ? utilityStatementLines(statement) : [];

  return (
    <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-statement-title">
      <div className="pu-dialog__card pu-statement">
        <header className="pu-statement__head">
          <div>
            <p className="pu-statement__kicker">{ar ? 'حسابات خدمات العقارات' : 'Property service accounts'}</p>
            <h2 id="pu-statement-title">
              {tab === 'report'
                ? ar
                  ? 'تقرير تعديل الفواتير'
                  : 'Bill edit report'
                : ar
                  ? 'كشف حساب الفواتير'
                  : 'Bill account statement'}
            </h2>
          </div>
          <button type="button" className="pu-btn" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>
        {error ? <p className="pu-error">{error}</p> : null}
        {!statement && !error ? <p className="pu-muted">{ar ? 'جارٍ تحميل الكشف…' : 'Loading the statement…'}</p> : null}
        {statement ? (
          <>
            <dl className="pu-statement__meta">
              <div>
                <dt>{ar ? 'العقار' : 'Property'}</dt>
                <dd>{ar ? statement.account.propertyNameAr : statement.account.propertyNameEn}</dd>
              </div>
              <div>
                <dt>{ar ? 'الوحدة' : 'Unit'}</dt>
                <dd>{statement.account.unitCode || (ar ? 'المبنى' : 'Building')}</dd>
              </div>
              <div>
                <dt>{ar ? 'الخدمة' : 'Service'}</dt>
                <dd>{service}</dd>
              </div>
              <div>
                <dt>{ar ? 'رقم الحساب' : 'Account'}</dt>
                <dd>
                  <bdi dir="ltr">{statement.account.accountNumber || '—'}</bdi>
                </dd>
              </div>
            </dl>
            <div className="pu-tabs pu-statement__tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'statement'}
                className={tab === 'statement' ? 'is-active' : undefined}
                onClick={() => setTab('statement')}
              >
                {ar ? 'الكشف' : 'Statement'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'report'}
                className={tab === 'report' ? 'is-active' : undefined}
                onClick={() => setTab('report')}
              >
                {ar ? 'التقرير' : 'Report'}
              </button>
            </div>
            {tab === 'statement' ? (
              <div className="pu-table-wrap pu-statement__ledger">
                <table className="pu-table pu-table--statement">
                  <thead>
                    <tr>
                      <th>{ar ? 'التاريخ' : 'Date'}</th>
                      <th>{ar ? 'البيان' : 'Description'}</th>
                      <th>{ar ? 'مدين' : 'Debit'}</th>
                      <th>{ar ? 'دائن' : 'Credit'}</th>
                      <th>{ar ? 'الرصيد' : 'Balance'}</th>
                      {canWrite ? <th>{ar ? 'تعديل' : 'Edit'}</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length ? (
                      lines.map((line) => (
                        <tr key={line.key}>
                          <td>
                            <bdi dir="ltr">{line.date}</bdi>
                          </td>
                          <td>{ar ? line.descriptionAr : line.descriptionEn}</td>
                          <td>{BigInt(line.debitMinor) > 0n ? money(line.debitMinor) : '—'}</td>
                          <td>{BigInt(line.creditMinor) > 0n ? money(line.creditMinor) : '—'}</td>
                          <td className={BigInt(line.balanceMinor) > 0n ? 'pu-late' : undefined}>{money(line.balanceMinor)}</td>
                          {canWrite ? (
                            <td>
                              {line.accountId && line.periodYear && line.periodMonth && line.debitMinor !== '0' ? (
                                <button
                                  type="button"
                                  className="pu-btn"
                                  onClick={() =>
                                    onEdit?.({
                                      accountId: line.accountId!,
                                      periodYear: line.periodYear!,
                                      periodMonth: line.periodMonth!,
                                    })
                                  }
                                >
                                  {ar ? 'تعديل المبلغ' : 'Edit amount'}
                                </button>
                              ) : (
                                '—'
                              )}
                            </td>
                          ) : null}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={canWrite ? 6 : 5}>{ar ? 'لا حركات مسجّلة لهذا الحساب.' : 'No movements recorded for this account.'}</td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2}>{ar ? 'الإجمالي' : 'Total'}</td>
                      <td>{money(statement.billedMinor)}</td>
                      <td>{money(statement.paidMinor)}</td>
                      <td>{money(statement.remainingMinor)}</td>
                      {canWrite ? <td /> : null}
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="pu-table-wrap pu-statement__ledger">
                <table className="pu-table pu-table--statement">
                  <thead>
                    <tr>
                      <th>{ar ? 'الشهر' : 'Month'}</th>
                      <th>{ar ? 'العملية' : 'Action'}</th>
                      <th>{ar ? 'من' : 'From'}</th>
                      <th>{ar ? 'إلى' : 'To'}</th>
                      <th>{ar ? 'بواسطة' : 'By'}</th>
                      <th>{ar ? 'الوقت' : 'Time'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statement.revisions.length ? (
                      statement.revisions.map((row) => (
                        <tr key={row.id}>
                          <td>{periodLabel(row.periodYear, row.periodMonth, ar)}</td>
                          <td>{row.action === 'created' ? (ar ? 'إدخال' : 'Entered') : ar ? 'تعديل' : 'Updated'}</td>
                          <td>{row.previousAmountMinor ? money(row.previousAmountMinor) : '—'}</td>
                          <td>{money(row.amountMinor)}</td>
                          <td>{row.changedByName || '—'}</td>
                          <td>{stamp(row.changedAt, ar)}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6}>{ar ? 'لا تعديلات مسجّلة لهذا الحساب.' : 'No edits recorded for this account.'}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
            <div className="pu-actions">
              <a
                className="pu-btn pu-btn--primary"
                href={statementPrintHref(locale, portal, accountId, au, tab)}
                target="_blank"
                rel="noreferrer"
              >
                {tab === 'report' ? (ar ? 'طباعة التقرير' : 'Print report') : ar ? 'طباعة الكشف' : 'Print statement'}
              </a>
              <a
                className="pu-btn"
                href={statementPrintHref(locale, portal, accountId, au, 'both')}
                target="_blank"
                rel="noreferrer"
              >
                {ar ? 'طباعة الكشف والتقرير' : 'Print statement and report'}
              </a>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
