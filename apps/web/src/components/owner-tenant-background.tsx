'use client';

import React, { Children, cloneElement, useRef, isValidElement, useEffect, useId, useState, type ReactNode } from 'react';
import {
  BilingualDescription,
  requestSubjectForLocale,
} from '@/components/request-description-translation';
import { formatMoney } from '@/lib/format';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import type { TenantBackground } from '@/lib/tenant-background-shared';
import { chargeCategoryOf, chargeLabel } from '@/lib/tenant-charges-shared';
import { arrearsLabel } from '@/lib/tenant-ledger';
import {
  chequeStatusLabel,
  guideCategoryLabel,
  guidePriorityLabel,
} from '@/lib/tenant-request-guide';
import {
  OPEN_TENANT_REQUEST,
  tenantRequestStatusLabel,
  tenantRequestTypeLabel,
  type TenantRequestType,
} from '@/lib/tenant-requests-shared';

type Locale = 'ar' | 'en';

function totals(items: Array<{ amount: string; currency: string }>, locale: Locale): string {
  const sums = new Map<string, bigint>();
  for (const item of items) {
    sums.set(item.currency, (sums.get(item.currency) ?? 0n) + BigInt(item.amount || '0'));
  }
  if (!sums.size) return '';
  return [...sums].map(([currency, amount]) => formatMoney(amount.toString(), currency, locale)).join(' + ');
}

function stamp(value: string, ar: boolean): string {
  if (!value) return '—';
  const dateOnly = value.length === 10;
  const date = new Date(dateOnly ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: dateOnly ? 'UTC' : 'Asia/Muscat',
    dateStyle: 'medium',
    ...(dateOnly ? {} : { timeStyle: 'short' as const }),
  });
}

function DetailSection({
  title,
  count,
  headers,
  children,
  empty,
}: {
  title: string;
  count: number;
  headers: string[];
  children: ReactNode;
  empty: string;
}) {
  return (
    <section className="tenant-background__section">
      <h5>
        {title} <span className="tenant-background__count">{count}</span>
      </h5>
      {count ? (
        <div className="tenant-background__table-wrap">
          <table className="tenant-background__table">
            <thead>
              <tr>
                {headers.map((header) => (
                  <th key={header} scope="col">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Children.map(children, (row) => {
                if (!isValidElement<{ children?: ReactNode }>(row)) return row;
                return cloneElement(
                  row,
                  undefined,
                  Children.map(row.props.children, (cell, index) =>
                    isValidElement<{ 'data-label'?: string }>(cell)
                      ? cloneElement(cell, { 'data-label': headers[index] ?? '' })
                      : cell,
                  ),
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="tenant-background__empty">{empty}</p>
      )}
    </section>
  );
}

export function OwnerTenantBackground({
  requestId,
  locale,
  revision,
}: {
  requestId: string;
  locale: Locale;
  revision: string;
}) {
  const ar = locale === 'ar';
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const detailsId = useId();
  const [data, setData] = useState<TenantBackground | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [full, setFull] = useState(false);
  const [filter, setFilter] = useState('all');
  const [detailTab, setDetailTab] = useState<'leases' | 'finance' | 'cheques' | 'requests'>('leases');
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void (async () => {
      try {
        const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
        const response = await fetch(
          `/api/owner/tenant-requests/${encodeURIComponent(requestId)}/background`,
          {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: tabBoundAuthHeaders({ accept: 'application/json' }),
            signal: controller.signal,
          },
        );
        if (!response.ok) throw new Error('load_failed');
        const result = (await response.json()) as TenantBackground;
        if (!controller.signal.aborted) setData(result);
      } catch {
        if (!controller.signal.aborted) {
          setData(null);
          setFailed(true);
        }
      }
    })();
    return () => controller.abort();
  }, [requestId, revision, reload]);

  useEffect(() => {
    let timer: number | undefined;
    const changed = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setReload((value) => value + 1), 500);
    };
    window.addEventListener(LIVE_CHANGE_EVENT, changed);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(LIVE_CHANGE_EVENT, changed);
    };
  }, []);

  const money = (amount: string | null, currency: string) =>
    amount === null ? '—' : formatMoney(amount, currency, locale);
  const local = (arabic: string | null, english: string | null) =>
    (ar ? arabic || english : english || arabic) || '';

  if (!data) {
    return (
      <section className="tenant-background" aria-label={t('خلفية المستأجر', 'Tenant background')}>
        <h4>{t('خلفية المستأجر وحالته', 'Tenant background and status')}</h4>
        {failed ? (
          <div className="tenant-background__load" role="alert">
            <span>{t('تعذّر تحميل بيانات المستأجر.', 'The tenant’s background could not be loaded.')}</span>
            <button
              type="button"
              className="button button--quiet button--tiny"
              onClick={() => setReload((value) => value + 1)}
            >
              {t('إعادة المحاولة', 'Try again')}
            </button>
          </div>
        ) : (
          <p className="tenant-background__empty" role="status">
            {t('جارٍ تحميل بيانات المستأجر…', 'Loading tenant background…')}
          </p>
        )}
      </section>
    );
  }

  const arrearsTotal = totals(
    data.leases.map((lease) => ({ amount: lease.arrearsMinor ?? '0', currency: lease.currency })),
    locale,
  );
  const hasArrears = data.leases.some((lease) => BigInt(lease.arrearsMinor ?? '0') > 0n);
  const financeUnknown = data.leases.some((lease) => lease.arrearsMinor === null);
  const charges = data.invoices.filter((invoice) => chargeCategoryOf(invoice.number));
  const otherInvoices = data.invoices.filter((invoice) => !chargeCategoryOf(invoice.number));
  const maintenance = data.requests.filter((request) => request.type === 'maintenance');
  const openRequests = data.requests.filter((request) => OPEN_TENANT_REQUEST.has(request.status));
  const bounced = data.cheques.filter((cheque) => cheque.status === 'bounced');

  const groupOf = (type: TenantRequestType) => (type.startsWith('cheque_') ? 'cheques' : type);
  const groupLabel = (group: string) =>
    group === 'cheques'
      ? t('طلبات الشيكات', 'Cheque requests')
      : tenantRequestTypeLabel(group as TenantRequestType, ar);
  const groups = new Map<string, number>();
  for (const request of data.requests) {
    const group = groupOf(request.type);
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  const maintenanceTypes = new Map<string, number>();
  for (const request of maintenance) {
    const label =
      (request.category && guideCategoryLabel('maintenance', request.category, ar)) ||
      t('غير مصنفة', 'Uncategorized');
    maintenanceTypes.set(label, (maintenanceTypes.get(label) ?? 0) + 1);
  }

  const activeLeases = data.leases.filter((lease) =>
    ['active', 'cancel_requested', 'clearance_pending'].includes(lease.status),
  );
  const leaseLabels: Record<string, string> = {
    draft: t('مسودة', 'Draft'),
    active: t('ساري', 'Active'),
    cancel_requested: t('طلب إلغاء', 'Cancellation requested'),
    clearance_pending: t('بانتظار إخلاء الطرف', 'Clearance pending'),
    cancelled: t('ملغى', 'Cancelled'),
    ended: t('منتهي', 'Ended'),
    terminated: t('مفسوخ', 'Terminated'),
  };
  const partyLabels: Record<string, string> = {
    draft: t('مسودة', 'Draft'),
    active: t('نشط', 'Active'),
    inactive: t('غير نشط', 'Inactive'),
    archived: t('مؤرشف', 'Archived'),
  };
  const leaseName = (id: string | null) => {
    const lease = data.leases.find((item) => item.id === id);
    if (!lease) return '—';
    return [local(lease.propertyAr, lease.propertyEn), local(lease.unitAr, lease.unitEn)]
      .filter(Boolean)
      .join(' · ');
  };
  const visibleRequests =
    filter === 'all' ? data.requests : data.requests.filter((request) => groupOf(request.type) === filter);

  const financialStatus = hasArrears
    ? t('توجد متأخرات', 'Has arrears')
    : financeUnknown
      ? t('البيانات المالية غير مكتملة', 'Financial data incomplete')
      : data.leases.length === 0
        ? t('لا توجد عقود مسجلة', 'No registered leases')
        : data.invoices.length
          ? t('توجد مطالبات غير مسددة', 'Has outstanding claims')
          : t('لا توجد متأخرات أو مطالبات', 'No arrears or outstanding claims');

  const invoiceRows = (rows: TenantBackground['invoices']) =>
    rows.map((invoice) => {
      const category = chargeCategoryOf(invoice.number);
      return (
        <tr key={invoice.id}>
          <td>
            <bdi>{invoice.number}</bdi>
          </td>
          <td>
            {category ? chargeLabel(category, ar) : t('فاتورة', 'Invoice')}
            {invoice.description ? (
              <small>
                <bdi>{invoice.description}</bdi>
              </small>
            ) : null}
          </td>
          <td>{leaseName(invoice.leaseId)}</td>
          <td>{stamp(invoice.dueOn, ar)}</td>
          <td>{money(invoice.totalMinor, invoice.currency)}</td>
          <td>{money(invoice.paidMinor, invoice.currency)}</td>
          <td>
            <strong>{money(invoice.remainingMinor, invoice.currency)}</strong>
          </td>
        </tr>
      );
    });
  const invoiceHeaders = [
    t('الرقم', 'Number'),
    t('النوع', 'Type'),
    t('العقار والوحدة', 'Property and unit'),
    t('الاستحقاق', 'Due date'),
    t('المبلغ', 'Amount'),
    t('المسدد', 'Paid'),
    t('المتبقي', 'Remaining'),
  ];

  return (
    <section className="tenant-background" aria-label={t('خلفية المستأجر', 'Tenant background')}>
      <div className="tenant-background__head">
        <div>
          <h4>
            {t('خلفية المستأجر وحالته', 'Tenant background and status')}
            {data.tenant.name ? (
              <>
                {' — '}
                <bdi>{data.tenant.name}</bdi>
              </>
            ) : null}
          </h4>
          <p>
            {t(
              `العقود السارية: ${activeLeases.length} · إجمالي العقود: ${data.leases.length}`,
              `Current leases: ${activeLeases.length} · All leases: ${data.leases.length}`,
            )}
            {data.tenant.status
              ? ` · ${t('حالة المستأجر', 'Tenant status')}: ${partyLabels[data.tenant.status] ?? data.tenant.status}`
              : ''}
          </p>
        </div>
        <span
          className={`tenant-background__badge ${
            hasArrears ? 'is-bad' : data.invoices.length || financeUnknown ? 'is-warn' : 'is-good'
          }`}
        >
          {financialStatus}
        </span>
      </div>

      <div className="tenant-background__stats">
        <div className={`tenant-background__stat${hasArrears ? ' is-bad' : ''}`}>
          <span>{t('المتأخرات', 'Arrears')}</span>
          <strong>
            {hasArrears
              ? arrearsTotal
              : financeUnknown || !data.leases.length
                ? '—'
                : t('لا توجد متأخرات', 'No arrears')}
          </strong>
          <small>{t(`عدد البنود المتأخرة: ${data.arrears.length}`, `Overdue items: ${data.arrears.length}`)}</small>
        </div>
        <div className={`tenant-background__stat${data.invoices.length ? ' is-warn' : ''}`}>
          <span>{t('مطالبات وفواتير غير مسددة', 'Outstanding claims and invoices')}</span>
          <strong>
            {data.invoices.length
              ? totals(
                  data.invoices.map((invoice) => ({
                    amount: invoice.remainingMinor,
                    currency: invoice.currency,
                  })),
                  locale,
                )
              : t('لا توجد مطالبات', 'No outstanding claims')}
          </strong>
          <small>
            {t(
              `مطالبات إضافية: ${charges.length} · فواتير أخرى: ${otherInvoices.length}`,
              `Additional charges: ${charges.length} · Other invoices: ${otherInvoices.length}`,
            )}
          </small>
        </div>
        <div className="tenant-background__stat">
          <span>{t('طلبات الصيانة', 'Maintenance requests')}</span>
          <strong>{maintenance.length}</strong>
          <small>
            {t(
              `مفتوحة: ${maintenance.filter((request) => OPEN_TENANT_REQUEST.has(request.status)).length}`,
              `Open: ${maintenance.filter((request) => OPEN_TENANT_REQUEST.has(request.status)).length}`,
            )}
          </small>
        </div>
        <div className="tenant-background__stat">
          <span>{t('جميع الطلبات والبلاغات', 'All requests and reports')}</span>
          <strong>{data.requests.length}</strong>
          <small>{t(`مفتوحة: ${openRequests.length}`, `Open: ${openRequests.length}`)}</small>
        </div>
      </div>

      <div className="tenant-background__breakdown">
        <strong>{t('أنواع الطلبات', 'Request types')}</strong>
        <div>
          {[...groups]
            .sort((a, b) => b[1] - a[1])
            .map(([group, count]) => (
              <span key={group} className="tenant-background__chip">
                {groupLabel(group)} <b>{count}</b>
              </span>
            ))}
          {bounced.length ? (
            <span className="tenant-background__chip is-bad">
              {t('شيكات مرتجعة', 'Bounced cheques')} <b>{bounced.length}</b>
            </span>
          ) : null}
        </div>
        <div className="tenant-background__toggle">
          <button
            type="button"
            className="button button--quiet button--tiny"
            aria-expanded={full}
            aria-controls={detailsId}
            onClick={() => setFull((value) => !value)}
          >
            {t('التفاصيل الكاملة', 'Full details')}
          </button>
        </div>
      </div>

      {full ? (
        <DetailsDialog
          id={detailsId}
          dialogRef={dialogRef}
          onClose={() => setFull(false)}
          dir={ar ? 'rtl' : 'ltr'}
        >
          <div className="tenant-background__dialog-head">
            <h4>
              {t('التفاصيل الكاملة للمستأجر', 'Full tenant details')}
              {data.tenant.name ? <>{' — '}<bdi>{data.tenant.name}</bdi></> : null}
            </h4>
            <button
              type="button"
              className="button button--quiet button--tiny"
              onClick={() => setFull(false)}
            >
              {t('إغلاق', 'Close')}
            </button>
          </div>
          <div className="tenant-background__tabs" role="tablist">
            {([
              ['leases', t('المستأجر والعقود', 'Tenant and leases')],
              ['finance', t('المتأخرات والمطالبات', 'Arrears and claims')],
              ['cheques', t('الشيكات', 'Cheques')],
              ['requests', t('سجل الطلبات والبلاغات', 'Request and report history')],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={detailTab === key}
                className={`button button--tiny ${detailTab === key ? 'button--primary' : 'button--quiet'}`}
                onClick={() => setDetailTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="tenant-background__dialog-body">
            <div className="tenant-background__panel" role="tabpanel" hidden={detailTab !== 'leases'}>
          <section className="tenant-background__section">
            <h5>{t('بيانات المستأجر', 'Tenant information')}</h5>
            <dl className="tenant-background__contact">
              <div>
                <dt>{t('الاسم', 'Name')}</dt>
                <dd>
                  <bdi>{data.tenant.name || '—'}</bdi>
                </dd>
              </div>
              <div>
                <dt>{t('الهاتف', 'Phone')}</dt>
                <dd>
                  <bdi dir="ltr">{data.tenant.phone || '—'}</bdi>
                </dd>
              </div>
              <div>
                <dt>{t('البريد الإلكتروني', 'Email')}</dt>
                <dd>
                  <bdi dir="ltr">{data.tenant.email || '—'}</bdi>
                </dd>
              </div>
            </dl>
          </section>

          <DetailSection
            title={t('العقود', 'Leases')}
            count={data.leases.length}
            headers={[
              t('العقد', 'Contract'),
              t('العقار والوحدة', 'Property and unit'),
              t('الحالة', 'Status'),
              t('المدة', 'Period'),
              t('الإيجار', 'Rent'),
              t('المسدد', 'Paid'),
              t('المتبقي', 'Remaining'),
              t('المتأخرات', 'Arrears'),
            ]}
            empty={t('لا توجد عقود.', 'No leases.')}
          >
            {data.leases.map((lease) => (
              <tr key={lease.id}>
                <td>
                  <bdi>{lease.contract || '—'}</bdi>
                </td>
                <td>{leaseName(lease.id)}</td>
                <td>{leaseLabels[lease.status] ?? lease.status}</td>
                <td>
                  {stamp(lease.startsOn, ar)}
                  <small>{stamp(lease.endsOn, ar)}</small>
                </td>
                <td>{money(lease.rentMinor, lease.currency)}</td>
                <td>{money(lease.paidMinor, lease.currency)}</td>
                <td>{money(lease.remainingMinor, lease.currency)}</td>
                <td>{money(lease.arrearsMinor, lease.currency)}</td>
              </tr>
            ))}
          </DetailSection>

            </div>

            <div className="tenant-background__panel" role="tabpanel" hidden={detailTab !== 'finance'}>
          <DetailSection
            title={t('المتأخرات', 'Arrears')}
            count={data.arrears.length}
            headers={[
              t('النوع', 'Type'),
              t('العقار والوحدة', 'Property and unit'),
              t('الاستحقاق', 'Due date'),
              t('الفاتورة', 'Invoice'),
              t('المبلغ المتأخر', 'Overdue amount'),
            ]}
            empty={t('لا توجد متأخرات.', 'No arrears.')}
          >
            {data.arrears.map((item) => (
              <tr key={item.key}>
                <td>{arrearsLabel(item.category, ar)}</td>
                <td>{leaseName(item.leaseId)}</td>
                <td>{stamp(item.dueOn, ar)}</td>
                <td>
                  <bdi>{item.invoiceNumber || '—'}</bdi>
                </td>
                <td>{money(item.amountMinor, item.currency)}</td>
              </tr>
            ))}
          </DetailSection>

          <DetailSection
            title={t('المطالبات الإضافية غير المسددة', 'Outstanding additional charges')}
            count={charges.length}
            headers={invoiceHeaders}
            empty={t('لا توجد مطالبات إضافية غير مسددة.', 'No outstanding additional charges.')}
          >
            {invoiceRows(charges)}
          </DetailSection>

          <DetailSection
            title={t('فواتير أخرى غير مسددة', 'Other outstanding invoices')}
            count={otherInvoices.length}
            headers={invoiceHeaders}
            empty={t('لا توجد فواتير أخرى غير مسددة.', 'No other outstanding invoices.')}
          >
            {invoiceRows(otherInvoices)}
          </DetailSection>

            </div>

            <div className="tenant-background__panel" role="tabpanel" hidden={detailTab !== 'cheques'}>
          <DetailSection
            title={t('الشيكات', 'Cheques')}
            count={data.cheques.length}
            headers={[
              t('رقم الشيك', 'Cheque number'),
              t('البنك', 'Bank'),
              t('العقار والوحدة', 'Property and unit'),
              t('الاستحقاق', 'Due date'),
              t('المبلغ', 'Amount'),
              t('الحالة', 'Status'),
            ]}
            empty={t('لا توجد شيكات.', 'No cheques.')}
          >
            {data.cheques.map((cheque) => (
              <tr key={cheque.id}>
                <td>
                  <bdi>{cheque.number}</bdi>
                </td>
                <td>
                  <bdi>{cheque.bankName}</bdi>
                </td>
                <td>{leaseName(cheque.leaseId)}</td>
                <td>{stamp(cheque.dueOn, ar)}</td>
                <td>{money(cheque.amountMinor, cheque.currency)}</td>
                <td>{chequeStatusLabel(cheque.status, ar)}</td>
              </tr>
            ))}
          </DetailSection>

            </div>

            <div className="tenant-background__panel" role="tabpanel" hidden={detailTab !== 'requests'}>
          <section className="tenant-background__section">
            <h5>
              {t('سجل الطلبات والبلاغات', 'Request and report history')}{' '}
              <span className="tenant-background__count">{data.requests.length}</span>
            </h5>
            {maintenanceTypes.size ? (
              <div className="tenant-background__breakdown">
                <strong>{t('أنواع الصيانة', 'Maintenance types')}</strong>
                <div>
                  {[...maintenanceTypes].map(([label, count]) => (
                    <span key={label} className="tenant-background__chip">
                      {label} <b>{count}</b>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            <label className="tenant-background__filter">
              <span>{t('تصفية حسب النوع', 'Filter by type')}</span>
              <select
                className="input"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              >
                <option value="all">{t('جميع الأنواع', 'All types')}</option>
                {[...groups].map(([group, count]) => (
                  <option key={group} value={group}>
                    {groupLabel(group)} ({count})
                  </option>
                ))}
              </select>
            </label>
            <ul className="tenant-background__history">
              {visibleRequests.map((request) => (
                <li key={request.id}>
                  <details>
                    <summary>
                      <span className="tenant-background__history-title">
                        <strong>
                          <bdi>{requestSubjectForLocale(request.subject, ar)}</bdi>
                        </strong>
                        <small>
                          <bdi>{request.reference}</bdi> · {tenantRequestTypeLabel(request.type, ar)} ·{' '}
                          {stamp(request.createdAt, ar)}
                          {request.id === requestId ? ` · ${t('الطلب الحالي', 'Current request')}` : ''}
                        </small>
                      </span>
                      <span className="tenant-background__badge">
                        {tenantRequestStatusLabel(request.status, ar)}
                      </span>
                    </summary>
                    <div className="tenant-background__history-body">
                      <p>
                        {[
                          local(request.propertyAr, request.propertyEn),
                          local(request.unitAr, request.unitEn),
                          request.category
                            ? guideCategoryLabel(request.type, request.category, ar)
                            : null,
                          `${t('الأولوية', 'Priority')}: ${guidePriorityLabel(request.priority, ar)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {request.description ? (
                        <p className="tenant-request__text request-detail-description">
                          <BilingualDescription text={request.description} />
                        </p>
                      ) : (
                        <p>{t('لا يوجد وصف.', 'No description.')}</p>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
            {!visibleRequests.length ? (
              <p className="tenant-background__empty">{t('لا توجد طلبات.', 'No requests.')}</p>
            ) : null}
          </section>
            </div>
          </div>
        </DetailsDialog>
      ) : null}
    </section>
  );
}

function DetailsDialog({
  id,
  dialogRef,
  onClose,
  dir,
  children,
}: {
  id: string;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  onClose: () => void;
  dir: 'rtl' | 'ltr';
  children: ReactNode;
}) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [dialogRef]);

  return (
    <dialog
      id={id}
      ref={dialogRef}
      className="tenant-background__dialog"
      dir={dir}
      aria-label={dir === 'rtl' ? 'التفاصيل الكاملة للمستأجر' : 'Full tenant details'}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="tenant-background__dialog-inner">{children}</div>
    </dialog>
  );
}
