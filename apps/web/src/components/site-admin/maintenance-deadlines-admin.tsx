'use client';

import { useEffect, useRef, useState } from 'react';
import { browserNextMutation } from '@/lib/api';
import { maintenanceTime } from '@/lib/maintenance-payment-shared';
import {
  DEFAULT_MAINTENANCE_DAYS,
  MAX_MAINTENANCE_DAYS,
  validMaintenanceDays,
  type MaintenanceDeadlineAdminView,
} from '@/lib/maintenance-receipt-shared';
import { maintenancePaymentDeadline } from '@/lib/tenant-requests-shared';
import { adminErrorText, adminGet, type AdminNotice } from './admin-fetch';
import '@/app/maintenance-payment.css';

const URL = '/api/site-admin/maintenance-deadlines';

export function MaintenanceDeadlinesAdmin({ locale }: { locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const [data, setData] = useState<MaintenanceDeadlineAdminView | null>(null);
  const [days, setDays] = useState(String(DEFAULT_MAINTENANCE_DAYS));
  const [applyToCurrent, setApplyToCurrent] = useState(true);
  const [extra, setExtra] = useState('3');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    adminGet<MaintenanceDeadlineAdminView>(URL)
      .then((result) => {
        if (!active) return;
        setData(result);
        setDays(String(result.days));
      })
      .catch((error) => {
        if (active) {
          setNotice({
            tone: 'error',
            text: adminErrorText(error, ar, 'تعذّر تحميل مهلة الطلبات.', 'Could not load the request period.'),
          });
        }
      });
    return () => {
      active = false;
    };
  }, [ar]);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => {
      if (element?.open) element.close();
    };
  }, [open]);

  async function save(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await browserNextMutation<MaintenanceDeadlineAdminView & { extended: number }>(
        URL,
        { method: 'PUT', body: JSON.stringify(body) },
      );
      setData(result);
      if (body.action === 'set_period') setDays(String(result.days));
      setNotice({
        tone: 'success',
        text: ar
          ? `تم الحفظ. عدد الطلبات التي مُدّدت مهلتها: ${result.extended}.`
          : `Saved. Requests extended: ${result.extended}.`,
      });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: adminErrorText(error, ar, 'تعذّر حفظ المهلة.', 'Could not save the period.'),
      });
      await adminGet<MaintenanceDeadlineAdminView>(URL).then(setData).catch(() => null);
    } finally {
      setBusy(false);
    }
  }

  const period = Number(days);
  const additional = Number(extra);
  const extraValid = Number.isInteger(additional) && additional >= 1 && additional <= MAX_MAINTENANCE_DAYS;
  const query = search.trim().toLowerCase();
  const requests = (data?.requests ?? []).filter(
    (item) =>
      !query ||
      [item.reference, item.subject, item.tenantName, item.invoiceNumber, item.organizationAr, item.organizationEn]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
  );
  const feedback = notice ? (
    <span
      role={notice.tone === 'error' ? 'alert' : 'status'}
      className={notice.tone === 'error' ? 'maintenance-payment__error' : 'maintenance-payment__success'}
    >
      {notice.text}
    </span>
  ) : null;

  return (
    <section className="maintenance-deadlines" dir={ar ? 'rtl' : 'ltr'} aria-label={ar ? 'مهلة طلبات العملاء' : 'Customer request period'}>
      <form
        className="maintenance-deadlines__bar"
        onSubmit={(event) => {
          event.preventDefault();
          if (validMaintenanceDays(period)) {
            void save({ action: 'set_period', days: period, applyToCurrent });
          }
        }}
      >
        <div className="maintenance-deadlines__title">
          <strong>{ar ? 'مهلة سداد طلبات العملاء' : 'Customer request payment period'}</strong>
          <span className="maintenance-payment__muted">
            {data
              ? ar
                ? `المعتمدة الآن: ${data.days} أيام عمل`
                : `Current: ${data.days} working days`
              : ar
                ? 'جارٍ التحميل…'
                : 'Loading…'}
          </span>
        </div>
        <label>
          <span>{ar ? 'المهلة (أيام عمل)' : 'Period (working days)'}</span>
          <input
            className="input"
            type="number"
            min={DEFAULT_MAINTENANCE_DAYS}
            max={MAX_MAINTENANCE_DAYS}
            step={1}
            required
            dir="ltr"
            value={days}
            disabled={!data || busy}
            onChange={(event) => setDays(event.target.value)}
          />
        </label>
        <label className="maintenance-deadlines__check">
          <input
            type="checkbox"
            checked={applyToCurrent}
            disabled={busy}
            onChange={(event) => setApplyToCurrent(event.target.checked)}
          />
          <span>{ar ? 'تمديد الطلبات الحالية غير المنتهية' : 'Extend current unexpired requests'}</span>
        </label>
        <button
          type="submit"
          className="button button--primary button--tiny"
          disabled={!data || busy || !validMaintenanceDays(period)}
        >
          {ar ? 'حفظ المهلة' : 'Save period'}
        </button>
        <button
          type="button"
          className="button button--quiet button--tiny"
          disabled={!data || busy}
          onClick={() => {
            setNotice(null);
            void adminGet<MaintenanceDeadlineAdminView>(URL).then(setData).catch(() => null);
            setOpen(true);
          }}
        >
          {ar
            ? `تمديد طلب محدد (${data?.requests.length ?? 0})`
            : `Extend a specific request (${data?.requests.length ?? 0})`}
        </button>
        {!open ? feedback : null}
      </form>

      {open ? (
        <dialog
          ref={dialog}
          className="maintenance-payment-dialog maintenance-payment-dialog--wide"
          dir={ar ? 'rtl' : 'ltr'}
          aria-label={ar ? 'تمديد مهلة طلبات العملاء' : 'Extend customer requests'}
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) setOpen(false);
          }}
        >
          <div className="maintenance-payment-dialog__body maintenance-payment">
            <header>
              <h3>{ar ? 'تمديد مهلة طلبات العملاء قبل انتهائها' : 'Extend customer requests before expiry'}</h3>
              <button
                type="button"
                className="button button--quiet button--tiny"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </header>
            <div className="maintenance-deadlines__bar">
              <input
                className="input maintenance-deadlines__search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={ar ? 'بحث بالطلب أو العميل أو الفاتورة' : 'Search request, customer, or invoice'}
                aria-label={ar ? 'بحث' : 'Search'}
              />
              <label>
                <span>{ar ? 'إضافة أيام عمل' : 'Add working days'}</span>
                <input
                  className="input maintenance-deadlines__number"
                  type="number"
                  min={1}
                  max={MAX_MAINTENANCE_DAYS}
                  step={1}
                  dir="ltr"
                  value={extra}
                  disabled={busy}
                  onChange={(event) => setExtra(event.target.value)}
                />
              </label>
            </div>
            {feedback}
            {requests.length ? (
              <div className="maintenance-deadlines__table">
                <table>
                  <thead>
                    <tr>
                      <th>{ar ? 'الطلب' : 'Request'}</th>
                      <th>{ar ? 'العميل' : 'Customer'}</th>
                      <th>{ar ? 'آخر موعد للسداد' : 'Payment deadline'}</th>
                      <th>{ar ? 'الموعد بعد التمديد' : 'Extended deadline'}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {requests.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <bdi dir="ltr">{item.reference}</bdi>
                          <small>{item.subject}</small>
                        </td>
                        <td>
                          {item.tenantName ?? '—'}
                          <small>{ar ? item.organizationAr : item.organizationEn}</small>
                        </td>
                        <td>{maintenanceTime(item.expiresAt, ar)}</td>
                        <td>
                          {extraValid
                            ? maintenanceTime(
                                maintenancePaymentDeadline(new Date(item.expiresAt), additional),
                                ar,
                              )
                            : '—'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="button button--primary button--tiny"
                            disabled={busy || !extraValid}
                            onClick={() =>
                              void save({
                                action: 'extend',
                                requestId: item.id,
                                organizationId: item.organizationId,
                                days: additional,
                              })
                            }
                          >
                            {ar ? 'تمديد' : 'Extend'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="maintenance-payment__muted">
                {ar ? 'لا توجد طلبات متاحة للتمديد.' : 'No requests are available to extend.'}
              </p>
            )}
            <p className="maintenance-payment__muted">
              {ar
                ? 'تُحسب المهلة بأيام العمل، ولا تشمل الجمعة والسبت. إذا لم تُسدد الفاتورة قبل انتهاء المهلة يُلغى الطلب والفاتورة تلقائياً.'
                : 'The period is counted in working days, excluding Friday and Saturday. If unpaid by the deadline, the request and invoice are cancelled automatically.'}
            </p>
          </div>
        </dialog>
      ) : null}
    </section>
  );
}
