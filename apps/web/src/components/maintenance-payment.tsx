'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, browserNextMutation } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import {
  MAINTENANCE_RECEIPT_MAX,
  maintenanceMethodLabel,
  maintenanceTime,
  type AccountingMaintenanceInvoice,
  type MaintenancePaymentSide,
  type MaintenancePaymentView,
} from '@/lib/maintenance-payment-shared';
import { PENDING_APPROVALS_CHANGED_EVENT } from '@/lib/pending-approvals-shared';
import { tenantRequestErrorText } from '@/lib/tenant-requests-shared';
import '@/app/maintenance-payment.css';

const CHANGED = 'bhd-r-maintenance-payment-changed';

export function maintenancePaymentUrl(
  requestId: string,
  side: MaintenancePaymentSide,
  extra = '',
): string {
  return `/api/maintenance-payments/${encodeURIComponent(requestId)}?side=${side}${extra}`;
}

export async function maintenanceGet<T>(url: string, signal?: AbortSignal): Promise<T> {
  const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: tabBoundAuthHeaders({ accept: 'application/json' }),
    ...(signal ? { signal } : {}),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error((payload as { error?: { code?: string } } | null)?.error?.code ?? 'load_failed');
  }
  return payload as T;
}

function errorText(error: unknown, ar: boolean): string {
  const code = error instanceof ApiError ? error.code : error instanceof Error ? error.message : null;
  return tenantRequestErrorText(code, ar);
}

function announce() {
  window.dispatchEvent(new Event(CHANGED));
  window.dispatchEvent(new Event(PENDING_APPROVALS_CHANGED_EVENT));
}

function PaymentDialog({
  title,
  ar,
  onClose,
  children,
}: {
  title: string;
  ar: boolean;
  onClose: () => void;
  children: ReactNode;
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
      className="maintenance-payment-dialog"
      dir={ar ? 'rtl' : 'ltr'}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="maintenance-payment-dialog__body">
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

export function MaintenancePaymentButton({
  requestId,
  locale,
  side,
  onChanged,
  label,
  primary = false,
  autoOpen = false,
}: {
  requestId: string;
  locale: 'ar' | 'en';
  side: MaintenancePaymentSide;
  onChanged?: (() => void) | undefined;
  label?: string;
  primary?: boolean;
  autoOpen?: boolean;
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState(autoOpen);
  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);
  return (
    <>
      <button
        type="button"
        className={`button ${primary ? 'button--primary' : 'button--quiet'} button--tiny`}
        onClick={() => setOpen(true)}
      >
        {label ?? (side === 'tenant' ? (ar ? 'دفع الفاتورة' : 'Pay invoice') : ar ? 'عرض الدفع' : 'View payment')}
      </button>
      {open ? (
        <PaymentDialog
          title={ar ? 'دفع فاتورة الصيانة' : 'Maintenance invoice payment'}
          ar={ar}
          onClose={() => {
            setOpen(false);
            onChanged?.();
          }}
        >
          <MaintenancePaymentDetails requestId={requestId} locale={locale} side={side} />
        </PaymentDialog>
      ) : null}
    </>
  );
}

function MaintenancePaymentDetails({
  requestId,
  locale,
  side,
}: {
  requestId: string;
  locale: 'ar' | 'en';
  side: MaintenancePaymentSide;
}) {
  const ar = locale === 'ar';
  const [view, setView] = useState<MaintenancePaymentView | null>(null);
  const [method, setMethod] = useState<'card' | 'transfer'>('card');
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const url = maintenancePaymentUrl(requestId, side);

  const load = useCallback(
    async (verify = false) => {
      const data = await maintenanceGet<MaintenancePaymentView>(
        maintenancePaymentUrl(requestId, side, verify ? '&verify=1' : ''),
      );
      setView(data);
      return data;
    },
    [requestId, side],
  );

  useEffect(() => {
    let active = true;
    const returned =
      side === 'tenant' &&
      new URLSearchParams(window.location.search).get('maintenancePayment') === requestId;
    load(returned)
      .then((data) => {
        if (!active) return;
        if (!data.cardAvailable) setMethod('transfer');
        if (returned && data.state === 'unpaid') {
          const cancelled = new URLSearchParams(window.location.search).get('result') === 'cancel';
          setMessage(
            cancelled
              ? ar
                ? 'لم يكتمل الدفع بالبطاقة. يمكنك إعادة المحاولة أو اختيار التحويل البنكي.'
                : 'The card payment was not completed. You can try again or use a bank transfer.'
              : ar
                ? 'لم يصل تأكيد الدفع بالبطاقة بعد. اضغط «التحقق من الدفع» لتحديث الحالة.'
                : 'Card payment confirmation has not arrived yet. Select “Check payment” to update the status.',
          );
        }
      })
      .catch((caught) => {
        if (active) setError(errorText(caught, ar));
      });
    return () => {
      active = false;
    };
  }, [load, side, requestId, ar]);

  async function run(body: Record<string, unknown> | FormData) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await browserNextMutation<{ ok: true; redirectUrl?: string }>(url, {
        method: 'POST',
        body: body instanceof FormData ? body : JSON.stringify(body),
      });
      if (result?.redirectUrl) {
        window.location.assign(result.redirectUrl);
        return;
      }
      setFile(null);
      setReference('');
      setRejecting(false);
      setReason('');
      const next = await load();
      announce();
      if (!(body instanceof FormData) && body.action === 'verify' && next.state === 'unpaid') {
        setMessage(
          ar
            ? 'لم يُسجّل دفع بالبطاقة لهذه الفاتورة حتى الآن.'
            : 'No card payment has been recorded for this invoice yet.',
        );
      }
    } catch (caught) {
      setError(errorText(caught, ar));
      await load().catch(() => null);
    } finally {
      setBusy(false);
    }
  }

  function submitTransfer() {
    if (!file || file.size < 1 || file.size > MAINTENANCE_RECEIPT_MAX) {
      setError(tenantRequestErrorText('maintenance_receipt_invalid', ar));
      return;
    }
    const form = new FormData();
    form.set('action', 'transfer');
    form.set('receipt', file);
    form.set('reference', reference.trim());
    void run(form);
  }

  if (!view) {
    return error ? (
      <p className="maintenance-payment__error" role="alert">
        {error}
      </p>
    ) : (
      <p className="maintenance-payment__muted">{ar ? 'جارٍ تحميل الفاتورة…' : 'Loading invoice…'}</p>
    );
  }

  const money = (amount: string) => formatMoney(amount, view.currency, locale);
  const pending = view.transfer?.status === 'pending';
  const receiptUrl = maintenancePaymentUrl(requestId, side, '&receipt=1');

  return (
    <div className="maintenance-payment">
      <div className="maintenance-payment__summary">
        <span>
          {ar ? 'الفاتورة: ' : 'Invoice: '}
          <bdi>{view.invoiceNumber}</bdi>
        </span>
        <strong>
          {ar ? 'المبلغ: ' : 'Amount: '}
          {money(view.state === 'unpaid' ? view.remainingMinor : view.totalMinor)}
        </strong>
        {view.state === 'unpaid' && view.expiresAt ? (
          <span>
            {ar ? 'آخر موعد للسداد: ' : 'Pay by: '}
            {maintenanceTime(view.expiresAt, ar)}
          </span>
        ) : null}
      </div>

      {view.state === 'paid' ? (
        <p className="maintenance-payment__success" role="status">
          {ar ? 'تم سداد الفاتورة' : 'Invoice paid'}
          {view.paidMethod ? ` — ${maintenanceMethodLabel(view.paidMethod, ar)}` : ''}
        </p>
      ) : null}
      {view.state === 'cancelled' ? (
        <p className="maintenance-payment__error" role="status">
          {ar ? 'أُلغيت هذه الفاتورة.' : 'This invoice has been cancelled.'}
        </p>
      ) : null}

      {view.transfer ? (
        <div className="maintenance-payment__transfer">
          <span>
            {pending
              ? ar
                ? 'إيصال التحويل بانتظار تأكيد الإدارة أو المحاسب. يتوقف الإلغاء التلقائي حتى مراجعة الإيصال.'
                : 'The transfer receipt awaits confirmation by management or the accountant. Automatic cancellation is paused until it is reviewed.'
              : view.transfer.status === 'confirmed'
                ? ar
                  ? 'تم تأكيد التحويل البنكي.'
                  : 'Bank transfer confirmed.'
                : `${ar ? 'رُفض إيصال التحويل' : 'Transfer receipt rejected'}${view.transfer.rejection ? `: ${view.transfer.rejection}` : ''}`}
          </span>
          {view.transfer.reference ? (
            <span>
              {ar ? 'مرجع التحويل: ' : 'Transfer reference: '}
              <bdi>{view.transfer.reference}</bdi>
            </span>
          ) : null}
          <a href={receiptUrl} target="_blank" rel="noreferrer">
            {ar ? 'عرض الإيصال' : 'View receipt'}
          </a>
        </div>
      ) : null}

      {view.state === 'unpaid' && side === 'tenant' && !pending ? (
        <>
          <div className="maintenance-payment__tabs" role="tablist" aria-label={ar ? 'طريقة الدفع' : 'Payment method'}>
            <button
              type="button"
              role="tab"
              aria-selected={method === 'card'}
              onClick={() => setMethod('card')}
            >
              {ar ? 'الدفع بالفيزا / البطاقة' : 'Visa / card'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={method === 'transfer'}
              onClick={() => setMethod('transfer')}
            >
              {ar ? 'تحويل بنكي' : 'Bank transfer'}
            </button>
          </div>
          {method === 'card' ? (
            <div className="maintenance-payment__panel" role="tabpanel">
              {view.cardAvailable ? (
                <>
                  <p>
                    {ar
                      ? 'ستنتقل إلى صفحة الدفع الآمنة، وتُسجّل الفاتورة مسددة بعد تأكيد بوابة الدفع.'
                      : 'You will go to the secure payment page. The invoice is marked paid once the payment gateway confirms it.'}
                  </p>
                  <div className="maintenance-payment__actions">
                    <button
                      type="button"
                      className="button button--primary button--tiny"
                      disabled={busy}
                      onClick={() => void run({ action: 'card', locale })}
                    >
                      {busy
                        ? ar
                          ? 'جارٍ المعالجة…'
                          : 'Processing…'
                        : `${ar ? 'ادفع بالبطاقة' : 'Pay by card'} ${money(view.remainingMinor)}`}
                    </button>
                    <button
                      type="button"
                      className="button button--quiet button--tiny"
                      disabled={busy}
                      onClick={() => void run({ action: 'verify' })}
                    >
                      {ar ? 'التحقق من الدفع' : 'Check payment'}
                    </button>
                  </div>
                </>
              ) : (
                <p>
                  {ar
                    ? 'الدفع بالبطاقة غير متاح حالياً. اختر التحويل البنكي وأرفق الإيصال.'
                    : 'Card payment is currently unavailable. Choose bank transfer and attach the receipt.'}
                </p>
              )}
            </div>
          ) : (
            <div className="maintenance-payment__panel" role="tabpanel">
              {view.transferAvailable ? (
                <>
                  {view.bank ? (
                    <dl className="maintenance-payment__bank">
                      <div>
                        <dt>{ar ? 'البنك' : 'Bank'}</dt>
                        <dd>{view.bank.bankName}</dd>
                      </div>
                      <div>
                        <dt>{ar ? 'اسم الحساب' : 'Account holder'}</dt>
                        <dd>{ar ? view.bank.holderAr : view.bank.holderEn}</dd>
                      </div>
                      {view.bank.iban ? (
                        <div>
                          <dt>{ar ? 'الآيبان' : 'IBAN'}</dt>
                          <dd>
                            <bdi dir="ltr">{view.bank.iban}</bdi>
                          </dd>
                        </div>
                      ) : null}
                      {view.bank.accountNumber ? (
                        <div>
                          <dt>{ar ? 'رقم الحساب' : 'Account number'}</dt>
                          <dd>
                            <bdi dir="ltr">{view.bank.accountNumber}</bdi>
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                  ) : (
                    <p>
                      {ar
                        ? 'اطلب بيانات الحساب البنكي من الإدارة، ثم أرفق إيصال التحويل هنا.'
                        : 'Ask management for the bank account details, then attach the transfer receipt here.'}
                    </p>
                  )}
                  <div className="maintenance-payment__fields">
                    <label>
                      <span>{ar ? 'إيصال التحويل (صورة أو PDF)' : 'Transfer receipt (image or PDF)'}</span>
                      <input
                        className="input"
                        type="file"
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        disabled={busy}
                        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                      />
                    </label>
                    <label>
                      <span>{ar ? 'مرجع التحويل (اختياري)' : 'Transfer reference (optional)'}</span>
                      <input
                        className="input"
                        dir="ltr"
                        maxLength={100}
                        value={reference}
                        disabled={busy}
                        onChange={(event) => setReference(event.target.value)}
                      />
                    </label>
                  </div>
                  <div className="maintenance-payment__actions">
                    <button
                      type="button"
                      className="button button--primary button--tiny"
                      disabled={busy || !file}
                      onClick={submitTransfer}
                    >
                      {busy ? (ar ? 'جارٍ الإرسال…' : 'Sending…') : ar ? 'إرسال إيصال التحويل' : 'Send transfer receipt'}
                    </button>
                  </div>
                </>
              ) : (
                <p>{ar ? 'التحويل البنكي غير متاح حالياً.' : 'Bank transfer is currently unavailable.'}</p>
              )}
            </div>
          )}
          {view.expiresAt ? (
            <p className="maintenance-payment__muted">
              {ar
                ? 'إذا لم تُسدد الفاتورة قبل انتهاء المهلة، يُلغى طلب الصيانة والفاتورة تلقائياً.'
                : 'If the invoice is not paid by the deadline, the maintenance request and invoice are cancelled automatically.'}
            </p>
          ) : null}
        </>
      ) : null}

      {view.state === 'unpaid' && side === 'staff' && view.canRecordPayments ? (
        <div className="maintenance-payment__panel">
          <div className="maintenance-payment__actions">
            {pending && view.transfer ? (
              <>
                <button
                  type="button"
                  className="button button--primary button--tiny"
                  disabled={busy}
                  onClick={() =>
                    void run({ action: 'confirm_transfer', transferId: view.transfer!.id })
                  }
                >
                  {ar ? 'تأكيد استلام التحويل' : 'Confirm transfer received'}
                </button>
                <button
                  type="button"
                  className="button button--quiet button--tiny"
                  disabled={busy}
                  onClick={() => setRejecting((value) => !value)}
                >
                  {ar ? 'رفض الإيصال' : 'Reject receipt'}
                </button>
              </>
            ) : null}
            <button
              type="button"
              className={`button ${pending ? 'button--quiet' : 'button--primary'} button--tiny`}
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    ar
                      ? `تسجيل الفاتورة ${view.invoiceNumber} كمدفوعة نقداً؟`
                      : `Mark invoice ${view.invoiceNumber} as paid in cash?`,
                  )
                ) {
                  void run({ action: 'cash' });
                }
              }}
            >
              {ar ? 'مدفوع نقداً' : 'Paid in cash'}
            </button>
          </div>
          {rejecting && view.transfer ? (
            <div className="maintenance-payment__actions">
              <input
                className="input"
                maxLength={500}
                value={reason}
                aria-label={ar ? 'سبب رفض الإيصال' : 'Reason for rejecting receipt'}
                placeholder={ar ? 'سبب رفض الإيصال' : 'Reason for rejecting receipt'}
                onChange={(event) => setReason(event.target.value)}
              />
              <button
                type="button"
                className="button button--danger button--tiny"
                disabled={busy || !reason.trim()}
                onClick={() =>
                  void run({
                    action: 'reject_transfer',
                    transferId: view.transfer!.id,
                    note: reason.trim(),
                  })
                }
              >
                {ar ? 'تأكيد الرفض' : 'Confirm rejection'}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {message ? <p className="maintenance-payment__muted" role="status">{message}</p> : null}
      {error ? (
        <p className="maintenance-payment__error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function MaintenanceCashButton({
  requestId,
  invoiceNumber,
  locale,
  onChanged,
}: {
  requestId: string;
  invoiceNumber: string;
  locale: 'ar' | 'en';
  onChanged: () => void;
}) {
  const ar = locale === 'ar';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function pay() {
    if (
      !window.confirm(
        ar
          ? `تسجيل الفاتورة ${invoiceNumber} كمدفوعة نقداً؟`
          : `Mark invoice ${invoiceNumber} as paid in cash?`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await browserNextMutation(maintenancePaymentUrl(requestId, 'staff'), {
        method: 'POST',
        body: JSON.stringify({ action: 'cash' }),
      });
      announce();
      onChanged();
    } catch (caught) {
      setError(errorText(caught, ar));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="button button--primary button--tiny"
        disabled={busy}
        onClick={() => void pay()}
      >
        {busy ? (ar ? 'جارٍ التسجيل…' : 'Saving…') : ar ? 'مدفوع نقداً' : 'Paid in cash'}
      </button>
      {error ? (
        <span className="maintenance-payment__error" role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}

export function MaintenanceCancelButton({
  requestId,
  locale,
  hasInvoice,
  note = '',
  onChanged,
}: {
  requestId: string;
  locale: 'ar' | 'en';
  hasInvoice: boolean;
  note?: string;
  onChanged: () => void;
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await browserNextMutation(maintenancePaymentUrl(requestId, 'staff'), {
        method: 'POST',
        body: JSON.stringify({ action: 'cancel', note: reason.trim() }),
      });
      setOpen(false);
      announce();
      onChanged();
    } catch (caught) {
      setError(errorText(caught, ar));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="button button--danger button--tiny"
        onClick={() => {
          setReason(note);
          setError(null);
          setOpen(true);
        }}
      >
        {ar ? 'إلغاء طلب الصيانة' : 'Cancel maintenance request'}
      </button>
      {open ? (
        <PaymentDialog
          title={ar ? 'إلغاء طلب الصيانة' : 'Cancel maintenance request'}
          ar={ar}
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <div className="maintenance-payment">
            <p>
              {hasInvoice
                ? ar
                  ? 'سيُلغى طلب الصيانة وتُلغى فاتورته غير المسددة، ويُبلّغ المستأجر بذلك.'
                  : 'The maintenance request and its unpaid invoice will be cancelled, and the tenant will be notified.'
                : ar
                  ? 'سيُلغى طلب الصيانة ويُبلّغ المستأجر بذلك.'
                  : 'The maintenance request will be cancelled and the tenant will be notified.'}
            </p>
            <label className="maintenance-payment__reason">
              <span>{ar ? 'سبب الإلغاء (اختياري)' : 'Cancellation reason (optional)'}</span>
              <input
                className="input"
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {error ? (
              <p className="maintenance-payment__error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="maintenance-payment__actions">
              <button
                type="button"
                className="button button--danger button--tiny"
                disabled={busy}
                onClick={() => void cancel()}
              >
                {busy ? (ar ? 'جارٍ الإلغاء…' : 'Cancelling…') : ar ? 'تأكيد الإلغاء' : 'Confirm cancellation'}
              </button>
              <button
                type="button"
                className="button button--quiet button--tiny"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                {ar ? 'تراجع' : 'Back'}
              </button>
            </div>
          </div>
        </PaymentDialog>
      ) : null}
    </>
  );
}

export function AccountingMaintenanceInvoices({
  locale,
  active = true,
}: {
  locale: 'ar' | 'en';
  active?: boolean;
}) {
  const ar = locale === 'ar';
  const [data, setData] = useState<{
    invoices: AccountingMaintenanceInvoice[];
    reviews: AccountingMaintenanceInvoice[];
  } | null>(null);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await maintenanceGet('/api/accounting/maintenance-invoices'));
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void load();
    const onChange = () => void load();
    window.addEventListener(CHANGED, onChange);
    window.addEventListener(LIVE_CHANGE_EVENT, onChange);
    return () => {
      window.removeEventListener(CHANGED, onChange);
      window.removeEventListener(LIVE_CHANGE_EVENT, onChange);
    };
  }, [active, load]);

  if (error && !data) {
    return (
      <p className="maintenance-payment__error" role="alert">
        {ar ? 'تعذّر تحميل فواتير الصيانة.' : 'Could not load maintenance invoices.'}{' '}
        <button type="button" className="button button--quiet button--tiny" onClick={() => void load()}>
          {ar ? 'إعادة المحاولة' : 'Retry'}
        </button>
      </p>
    );
  }
  const dialog = selected ? (
    <PaymentDialog
      title={ar ? 'دفع فاتورة الصيانة' : 'Maintenance invoice payment'}
      ar={ar}
      onClose={() => {
        setSelected(null);
        void load();
      }}
    >
      <MaintenancePaymentDetails requestId={selected} locale={locale} side="staff" />
    </PaymentDialog>
  ) : null;
  if (!data || (!data.invoices.length && !data.reviews.length)) return dialog;
  const visible = expanded ? data.invoices : data.invoices.slice(0, 3);

  return (
    <section className="maintenance-accounting" aria-label={ar ? 'فواتير الصيانة المطلوبة من المستأجرين' : 'Maintenance invoices due from tenants'}>
      <header>
        <strong>
          {ar ? 'فواتير صيانة — مطلوب الدفع من المستأجر' : 'Maintenance invoices — payment required from tenant'}{' '}
          ({data.invoices.length})
        </strong>
        {data.invoices.length > 3 ? (
          <button
            type="button"
            className="button button--quiet button--tiny"
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? (ar ? 'عرض أقل' : 'Show less') : ar ? 'عرض الكل' : 'Show all'}
          </button>
        ) : null}
      </header>
      <ul>
        {visible.map((invoice) => (
          <li key={invoice.requestId}>
            <bdi>{invoice.invoiceNumber}</bdi>
            <span>{invoice.tenantName ?? (ar ? 'مستأجر' : 'Tenant')}</span>
            <span>
              {[ar ? invoice.propertyNameAr || invoice.propertyNameEn : invoice.propertyNameEn || invoice.propertyNameAr, invoice.unitCode]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <strong>{formatMoney(invoice.remainingMinor, invoice.currency, locale)}</strong>
            <span className={invoice.transferPending ? 'maintenance-payment__pending' : 'maintenance-payment__due'}>
              {invoice.transferPending
                ? ar
                  ? 'تحويل بانتظار التأكيد'
                  : 'Transfer awaiting confirmation'
                : ar
                  ? 'مطلوب الدفع من المستأجر'
                  : 'Payment required from tenant'}
            </span>
            {invoice.expiresAt ? (
              <span className="maintenance-payment__muted">
                {ar ? 'حتى ' : 'By '}
                {maintenanceTime(invoice.expiresAt, ar)}
              </span>
            ) : null}
            <button
              type="button"
              className="button button--quiet button--tiny"
              onClick={() => setSelected(invoice.requestId)}
            >
              {invoice.transferPending
                ? ar
                  ? 'مراجعة التحويل'
                  : 'Review transfer'
                : ar
                  ? 'عرض وتسجيل الدفع'
                  : 'View and record payment'}
            </button>
          </li>
        ))}
        {data.reviews.map((invoice) => (
          <li key={`review-${invoice.requestId}`}>
            <bdi>{invoice.invoiceNumber}</bdi>
            <span className="maintenance-payment__due">
              {ar
                ? 'وصل دفع بالبطاقة يحتاج إلى مراجعة المحاسب أو استرداد المبلغ'
                : 'A card payment needs accountant review or a refund'}
            </span>
          </li>
        ))}
      </ul>
      {dialog}
    </section>
  );
}
