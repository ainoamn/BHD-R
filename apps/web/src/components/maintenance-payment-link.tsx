'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CurrencyCode } from '@bhd-r/contracts';
import { ApiError, browserNextMutation } from '@/lib/api';
import { formatMoney, toMinorUnits } from '@/lib/format';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import type {
  PaymentLinkStatus,
  PendingAccountingMaintenance,
} from '@/lib/maintenance-payment-links-shared';
import { maintenanceTime } from '@/lib/maintenance-payment-shared';
import { tenantRequestErrorText } from '@/lib/tenant-requests-shared';
import '@/app/maintenance-payment.css';
import '@/app/payment-links.css';

export const MAINTENANCE_CHANGED = 'bhd-r-maintenance-payment-changed';

function messageOf(error: unknown, ar: boolean): string {
  const code =
    error instanceof ApiError ? error.code : error instanceof Error ? error.message : null;
  return tenantRequestErrorText(code, ar);
}

async function get<T>(url: string): Promise<T> {
  const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: tabBoundAuthHeaders({ accept: 'application/json' }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    throw new Error((payload as { error?: { code?: string } } | null)?.error?.code ?? 'load_failed');
  }
  return payload as T;
}

function LinkDialog({
  title,
  ar,
  onClose,
  children,
}: {
  title: string;
  ar: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return createPortal(
    <dialog
      ref={ref}
      className="maintenance-payment-dialog payment-link-dialog"
      dir={ar ? 'rtl' : 'ltr'}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="maintenance-payment-dialog__body maintenance-payment">
        <header>
          <h3>{title}</h3>
          <button type="button" className="button button--quiet button--tiny" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}

const STATUS: Record<PaymentLinkStatus['deliveries'][number]['status'], [string, string]> = {
  sent: ['أُرسلت', 'Sent'],
  delivered: ['وصلت', 'Delivered'],
  read: ['قُرئت', 'Read'],
  queued: ['في قائمة الإرسال', 'Queued'],
  failed: ['فشل الإرسال', 'Failed'],
};

export function MaintenancePaymentLinkButton({
  requestId,
  invoiceId,
  locale,
  menu = false,
}: {
  requestId?: string;
  invoiceId?: string;
  locale: 'ar' | 'en';
  menu?: boolean;
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PaymentLinkStatus | null>(null);
  const [channel, setChannel] = useState<'both' | 'email' | 'whatsapp'>('both');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const query = requestId
      ? `requestId=${encodeURIComponent(requestId)}`
      : `invoiceId=${encodeURIComponent(invoiceId ?? '')}`;
    const result = await get<PaymentLinkStatus>(
      `/api/maintenance-payments/links?${query}&locale=${locale}`,
    );
    setData(result);
    return result;
  }, [requestId, invoiceId, locale]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    load().catch((caught) => {
      if (active) setError(messageOf(caught, ar));
    });
    return () => {
      active = false;
    };
  }, [open, load, ar]);

  async function send() {
    if (!data || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await browserNextMutation<PaymentLinkStatus>('/api/maintenance-payments/links', {
        method: 'POST',
        body: JSON.stringify({ requestId: data.requestId, channel, locale }),
      });
      setData(result);
    } catch (caught) {
      setError(messageOf(caught, ar));
      await load().catch(() => null);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function show() {
    setData(null);
    setError(null);
    setChannel('both');
    setCopied(false);
    setOpen(true);
  }

  const label = ar ? 'إرسال رابط الدفع والفاتورة' : 'Send payment link and invoice';

  return (
    <>
      <button
        type="button"
        role={menu ? 'menuitem' : undefined}
        className={menu ? 'accounting-act' : 'button button--quiet button--tiny'}
        onClick={show}
      >
        {ar ? 'إعادة إرسال رابط الدفع' : 'Resend payment link'}
      </button>
      {open ? (
        <LinkDialog
          title={label}
          ar={ar}
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          {!data && !error ? (
            <p className="maintenance-payment__muted" role="status">
              {ar ? 'جارٍ التحميل…' : 'Loading…'}
            </p>
          ) : null}
          {data ? (
            <>
              <div className="payment-link__summary">
                <span>
                  {ar ? 'الفاتورة: ' : 'Invoice: '}
                  <bdi dir="ltr">{data.invoiceNumber}</bdi>
                </span>
                {data.lastSentAt ? (
                  <span className="maintenance-payment__muted">
                    {ar ? 'آخر إرسال: ' : 'Last sent: '}
                    {maintenanceTime(data.lastSentAt, ar)}
                  </span>
                ) : (
                  <span className="maintenance-payment__muted">
                    {ar ? 'لم يُرسل رابط مباشر لهذه الفاتورة بعد' : 'No direct link has been sent for this invoice yet'}
                  </span>
                )}
              </div>
              <fieldset className="payment-link__channels" disabled={busy || !data.payable}>
                <legend>{ar ? 'طريقة الإرسال' : 'Send via'}</legend>
                <label>
                  <input
                    type="radio"
                    name={`payment-channel-${data.requestId}`}
                    checked={channel === 'both'}
                    onChange={() => setChannel('both')}
                  />
                  {ar ? 'البريد الإلكتروني وواتساب' : 'Email and WhatsApp'}
                </label>
                <label>
                  <input
                    type="radio"
                    name={`payment-channel-${data.requestId}`}
                    checked={channel === 'email'}
                    onChange={() => setChannel('email')}
                  />
                  {ar ? 'البريد الإلكتروني' : 'Email'}
                </label>
                <label>
                  <input
                    type="radio"
                    name={`payment-channel-${data.requestId}`}
                    checked={channel === 'whatsapp'}
                    onChange={() => setChannel('whatsapp')}
                  />
                  {ar ? 'واتساب' : 'WhatsApp'}
                </label>
              </fieldset>
              <dl className="payment-link__contacts">
                <div>
                  <dt>{ar ? 'البريد الإلكتروني' : 'Email'}</dt>
                  <dd>
                    {data.email ? (
                      <bdi dir="ltr">{data.email}</bdi>
                    ) : (
                      <span className="maintenance-payment__muted">
                        {data.deliveries.find((item) => item.channel === 'email')?.recipient ??
                          (ar ? 'غير مسجل' : 'Not registered')}
                      </span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{ar ? 'واتساب' : 'WhatsApp'}</dt>
                  <dd>
                    {data.phone ? (
                      <bdi dir="ltr">+{data.phone}</bdi>
                    ) : (
                      <span className="maintenance-payment__muted">
                        {ar ? 'غير مسجل' : 'Not registered'}
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
              {!data.whatsappConfigured && channel !== 'email' ? (
                <p className="maintenance-payment__notice">
                  {ar
                    ? 'واتساب غير مربوط حالياً. يمكن لإدارة الموقع ربطه من صفحة «شكاوى التأمين» في لوحة تحكم الموقع.'
                    : 'WhatsApp is not connected. Site administration can connect it from Deposit complaints in the site console.'}
                </p>
              ) : null}
              {data.deliveries.length ? (
                <ul className="payment-link__deliveries" aria-live="polite">
                  {data.deliveries.map((item) => (
                    <li key={item.id}>
                      <strong>
                        {item.channel === 'email'
                          ? ar
                            ? 'البريد الإلكتروني'
                            : 'Email'
                          : ar
                            ? 'واتساب'
                            : 'WhatsApp'}
                      </strong>
                      <span
                        className={
                          item.status === 'failed'
                            ? 'maintenance-payment__error'
                            : item.status === 'queued'
                              ? 'maintenance-payment__pending'
                              : 'maintenance-payment__success'
                        }
                      >
                        {STATUS[item.status][ar ? 0 : 1]}
                      </span>
                      {item.error ? <small dir="auto">{item.error}</small> : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {data.url ? (
                <div className="payment-link__url">
                  <input
                    className="input"
                    dir="ltr"
                    readOnly
                    value={data.url}
                    aria-label={ar ? 'رابط الدفع' : 'Payment link'}
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <button
                    type="button"
                    className="button button--quiet button--tiny"
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(data.url!)
                        .then(() => setCopied(true))
                        .catch(() => setCopied(false));
                    }}
                  >
                    {copied ? (ar ? 'تم النسخ' : 'Copied') : ar ? 'نسخ الرابط' : 'Copy link'}
                  </button>
                </div>
              ) : null}
              {!data.payable ? (
                <p className="maintenance-payment__notice">
                  {ar
                    ? 'لا يمكن إرسال رابط دفع لهذه الفاتورة في حالتها الحالية.'
                    : 'A payment link cannot be sent for this invoice in its current state.'}
                </p>
              ) : null}
            </>
          ) : null}
          {error ? (
            <p className="maintenance-payment__error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="maintenance-payment__actions">
            <button
              type="button"
              className="button button--primary button--tiny"
              disabled={!data?.payable || busy}
              onClick={() => void send()}
            >
              {busy
                ? ar
                  ? 'جارٍ الإرسال…'
                  : 'Sending…'
                : data?.lastSentAt
                  ? ar
                    ? 'إعادة الإرسال الآن'
                    : 'Resend now'
                  : ar
                    ? 'إرسال الآن'
                    : 'Send now'}
            </button>
            {data ? (
              <button
                type="button"
                className="button button--quiet button--tiny"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  void load().catch((caught) => setError(messageOf(caught, ar)));
                }}
              >
                {ar ? 'تحديث الحالة' : 'Refresh status'}
              </button>
            ) : null}
          </div>
        </LinkDialog>
      ) : null}
    </>
  );
}

export function AccountingMaintenanceApprovals({
  locale,
  active = true,
}: {
  locale: 'ar' | 'en';
  active?: boolean;
}) {
  const ar = locale === 'ar';
  const [requests, setRequests] = useState<PendingAccountingMaintenance[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [selected, setSelected] = useState<PendingAccountingMaintenance | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await get<{ requests: PendingAccountingMaintenance[] }>(
        '/api/accounting/maintenance-approvals',
      );
      setRequests(result.requests);
    } catch {
      /* The accounting page remains usable if pending requests cannot be loaded. */
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void load();
    const onChange = () => void load();
    window.addEventListener(MAINTENANCE_CHANGED, onChange);
    window.addEventListener(LIVE_CHANGE_EVENT, onChange);
    return () => {
      window.removeEventListener(MAINTENANCE_CHANGED, onChange);
      window.removeEventListener(LIVE_CHANGE_EVENT, onChange);
    };
  }, [active, load]);

  function amountMinor(): string {
    if (!selected) return '0';
    try {
      const normalized = amount
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/٫/g, '.')
        .trim();
      if (!/^\d+(\.\d+)?$/.test(normalized)) return '0';
      return toMinorUnits(normalized, selected.currency as CurrencyCode);
    } catch {
      return '0';
    }
  }

  async function approve() {
    if (!selected || busy) return;
    const minor = amountMinor();
    if (!/^\d{1,12}$/.test(minor) || BigInt(minor) <= 0n) {
      setError(ar ? 'أدخل تكلفة الصيانة.' : 'Enter the maintenance cost.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await browserNextMutation('/api/accounting/maintenance-approvals', {
        method: 'POST',
        body: JSON.stringify({
          requestId: selected.requestId,
          amountMinor: minor,
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      });
      setSuccess(
        ar
          ? `تم اعتماد الطلب ${selected.reference} وإصدار الفاتورة بمبلغ ${formatMoney(minor, selected.currency, locale)}. أُدرج رابط الدفع والفاتورة للإرسال إلى العميل بالبريد الإلكتروني وواتساب.`
          : `Request ${selected.reference} was approved and invoiced for ${formatMoney(minor, selected.currency, locale)}. The payment link and invoice are queued for the customer by email and WhatsApp.`,
      );
      setSelected(null);
      setListOpen(false);
      window.dispatchEvent(new Event(MAINTENANCE_CHANGED));
    } catch (caught) {
      setError(messageOf(caught, ar));
    } finally {
      setBusy(false);
    }
  }

  if (!requests.length && !success && !listOpen && !selected) return null;

  return (
    <section className="maintenance-accounting payment-approvals">
      <header>
        <strong>
          {ar ? 'طلبات صيانة بانتظار الاعتماد' : 'Maintenance requests awaiting approval'} (
          {requests.length})
        </strong>
        <button
          type="button"
          className="button button--quiet button--tiny"
          onClick={() => {
            setSuccess(null);
            setListOpen(true);
          }}
          disabled={!requests.length}
        >
          {ar ? 'عرض الطلبات' : 'View requests'}
        </button>
      </header>
      {success ? (
        <p className="maintenance-payment__success" role="status">
          {success}
        </p>
      ) : null}
      {listOpen && !selected ? (
        <LinkDialog
          title={ar ? 'طلبات صيانة بانتظار الاعتماد' : 'Maintenance requests awaiting approval'}
          ar={ar}
          onClose={() => setListOpen(false)}
        >
          <ul className="payment-approvals__list">
            {requests.map((request) => (
              <li key={request.requestId}>
                <div>
                  <strong>
                    <bdi dir="ltr">{request.reference}</bdi> · <bdi>{request.subject}</bdi>
                  </strong>
                  <small>
                    {[
                      request.tenantName,
                      ar
                        ? request.propertyNameAr || request.propertyNameEn
                        : request.propertyNameEn || request.propertyNameAr,
                      request.unitCode,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <button
                  type="button"
                  className="button button--primary button--tiny"
                  onClick={() => {
                    setSelected(request);
                    setAmount('');
                    setNote('');
                    setError(null);
                  }}
                >
                  {ar ? 'اعتماد وإرسال رابط الدفع' : 'Approve and send payment link'}
                </button>
              </li>
            ))}
          </ul>
        </LinkDialog>
      ) : null}
      {selected ? (
        <LinkDialog
          title={ar ? `اعتماد طلب الصيانة ${selected.reference}` : `Approve maintenance ${selected.reference}`}
          ar={ar}
          onClose={() => {
            if (!busy) setSelected(null);
          }}
        >
          <form
            className="payment-approvals__form"
            onSubmit={(event) => {
              event.preventDefault();
              void approve();
            }}
          >
            <p>
              <bdi>{selected.subject}</bdi>
              {selected.tenantName ? (
                <>
                  {' · '}
                  <bdi>{selected.tenantName}</bdi>
                </>
              ) : null}
            </p>
            <div className="payment-approvals__fields">
              <label className="maintenance-payment__field">
                <span>
                  {ar
                    ? `التكلفة على المستأجر (${selected.currency})`
                    : `Cost to tenant (${selected.currency})`}
                </span>
                <input
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  required
                  value={amount}
                  disabled={busy}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </label>
              <label className="maintenance-payment__field">
                <span>{ar ? 'ملاحظة للعميل (اختياري)' : 'Note to customer (optional)'}</span>
                <input
                  className="input"
                  maxLength={1000}
                  value={note}
                  disabled={busy}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
            </div>
            <p className="maintenance-payment__muted">
              {ar
                ? 'بعد الاعتماد تصدر الفاتورة ويُرسل إلى العميل بريد إلكتروني ورسالة واتساب يحتويان على رابط الدفع والفاتورة.'
                : 'Approval issues the invoice and sends the customer an email and a WhatsApp message with the payment link and invoice.'}
            </p>
            {error ? (
              <p className="maintenance-payment__error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="maintenance-payment__actions">
              <button type="submit" className="button button--primary button--tiny" disabled={busy}>
                {busy
                  ? ar
                    ? 'جارٍ الاعتماد…'
                    : 'Approving…'
                  : ar
                    ? 'اعتماد وإرسال رابط الدفع'
                    : 'Approve and send payment link'}
              </button>
              <button
                type="button"
                className="button button--quiet button--tiny"
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                {ar ? 'رجوع' : 'Back'}
              </button>
            </div>
          </form>
        </LinkDialog>
      ) : null}
    </section>
  );
}
