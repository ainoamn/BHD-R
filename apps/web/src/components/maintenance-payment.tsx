'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MaintenanceReceipt } from '@/components/maintenance-receipt';
import { MaintenancePaymentLinkButton } from '@/components/maintenance-payment-link';
import { ApiError, browserNextMutation } from '@/lib/api';
import { MAINTENANCE_DECLINED_CARD, MAINTENANCE_DEMO_CARD } from '@/lib/maintenance-receipt-shared';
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
  wide = false,
}: {
  title: string;
  ar: boolean;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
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
      className={`maintenance-payment-dialog${wide ? ' maintenance-payment-dialog--wide' : ''}`}
      data-payment-side={wide ? 'payment' : undefined}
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
          <div className="maintenance-payment-dialog__heading">
            {wide ? (
              <span className="maintenance-payment-dialog__icon">
                <PaymentIcon kind="wallet" />
              </span>
            ) : null}
            <h3>{title}</h3>
          </div>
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
          wide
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

function normalizeDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
}

function PaymentIcon({ kind }: { kind: 'card' | 'bank' | 'wallet' }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === 'card' ? (
        <>
          <rect x="2.5" y="5" width="19" height="14" rx="2" />
          <path d="M2.5 10h19M6.5 15h4" />
        </>
      ) : kind === 'bank' ? (
        <>
          <path d="M3 9.5 12 4l9 5.5M4 20h16M6 11v6M10 11v6M14 11v6M18 11v6" />
        </>
      ) : (
        <>
          <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H19v4" />
          <rect x="4" y="8" width="16" height="12" rx="2" />
          <path d="M15 14h2" />
        </>
      )}
    </svg>
  );
}

export function PublicMaintenancePaymentDetails({
  token,
  locale,
  onView,
  onError,
}: {
  token: string;
  locale: 'ar' | 'en';
  onView?: (data: PublicMaintenancePaymentData) => void;
  onError?: (message: string | null) => void;
}) {
  return (
    <MaintenancePaymentDetails
      requestId={token.slice(0, 36)}
      locale={locale}
      side="tenant"
      publicToken={token}
      onPublicView={onView}
      onPublicError={onError}
    />
  );
}

export type PublicMaintenancePaymentData = {
  view: MaintenancePaymentView;
  invoice: {
    tenantName: string;
    issuerAr: string;
    issuerEn: string;
    description: string;
    issuedOn: string;
    dueOn: string;
    subtotalMinor: string;
    taxMinor: string;
    url: string;
    qrSvg: string;
  };
};

function MaintenancePaymentDetails({
  requestId,
  locale,
  side,
  publicToken,
  onPublicView,
  onPublicError,
}: {
  requestId: string;
  locale: 'ar' | 'en';
  side: MaintenancePaymentSide;
  publicToken?: string;
  onPublicView?: ((data: PublicMaintenancePaymentData) => void) | undefined;
  onPublicError?: ((message: string | null) => void) | undefined;
}) {
  const ar = locale === 'ar';
  const [view, setView] = useState<MaintenancePaymentView | null>(null);
  const [method, setMethod] = useState<'card' | 'transfer'>('card');
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [cardName, setCardName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const url = publicToken
    ? `/api/public/maintenance-payments/${encodeURIComponent(publicToken)}`
    : maintenancePaymentUrl(requestId, side);
  const publicViewRef = useRef(onPublicView);
  publicViewRef.current = onPublicView;
  useEffect(() => {
    onPublicError?.(error);
  }, [error, onPublicError]);

  const load = useCallback(
    async (verify = false) => {
      if (publicToken) {
        const response = await fetch(
          `/api/public/maintenance-payments/${encodeURIComponent(publicToken)}${verify ? '?verify=1' : ''}`,
          { credentials: 'omit', cache: 'no-store', headers: { accept: 'application/json' } },
        );
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload) {
          throw new Error(
            (payload as { error?: { code?: string } } | null)?.error?.code ?? 'load_failed',
          );
        }
        const data = payload as PublicMaintenancePaymentData;
        setView(data.view);
        publicViewRef.current?.(data);
        return data.view;
      }
      const data = await maintenanceGet<MaintenancePaymentView>(
        maintenancePaymentUrl(requestId, side, verify ? '&verify=1' : ''),
      );
      setView(data);
      return data;
    },
    [requestId, side, publicToken],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const returned = side === 'tenant' && params.get('maintenancePayment') === requestId;
        let data = await load(returned);
        if (!active) return;
        const cancelled = params.get('result') === 'cancel';
        // The gateway may confirm shortly after the customer returns.
        for (let attempt = 0; returned && !cancelled && data.state === 'unpaid' && attempt < 3; attempt++) {
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
          if (!active) return;
          data = await load(true);
          if (!active) return;
        }
        if (!data.cardAvailable && data.transferAvailable) setMethod('transfer');
        if (returned && data.state === 'paid') announce();
        if (returned && data.state === 'unpaid') {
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
      } catch (caught) {
        if (active) setError(errorText(caught, ar));
      }
    })();
    return () => {
      active = false;
    };
  }, [load, side, requestId, ar]);

  async function run(body: Record<string, unknown> | FormData) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      let result: { ok: true; redirectUrl?: string };
      if (publicToken) {
        const response = await fetch(url, {
          method: 'POST',
          credentials: 'omit',
          headers:
            body instanceof FormData
              ? { accept: 'application/json' }
              : { accept: 'application/json', 'content-type': 'application/json' },
          body: body instanceof FormData ? body : JSON.stringify(body),
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            (payload as { error?: { code?: string } } | null)?.error?.code ?? 'update_failed',
          );
        }
        result = payload as { ok: true; redirectUrl?: string };
      } else {
        result = await browserNextMutation<{ ok: true; redirectUrl?: string }>(url, {
          method: 'POST',
          body: body instanceof FormData ? body : JSON.stringify(body),
        });
      }
      if (result?.redirectUrl) {
        window.location.assign(result.redirectUrl);
        return;
      }
      setFile(null);
      setReference('');
      setRejecting(false);
      setReason('');
      setCardNumber('');
      setCardCvc('');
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
      busyRef.current = false;
      setBusy(false);
    }
  }

  function chooseFile(selected: File | null) {
    if (
      selected &&
      (selected.size < 1 ||
        selected.size > MAINTENANCE_RECEIPT_MAX ||
        !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(selected.type))
    ) {
      setFile(null);
      setError(tenantRequestErrorText('maintenance_receipt_invalid', ar));
      return;
    }
    setError(null);
    setFile(selected);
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

  function submitSandboxCard() {
    const digits = normalizeDigits(cardNumber);
    const expiry = /^(\d{2})\/(\d{2})$/.exec(cardExpiry);
    const month = expiry ? Number(expiry[1]) : 0;
    const year = expiry ? 2000 + Number(expiry[2]) : 0;
    const validExpiry =
      month >= 1 && month <= 12 && new Date(year, month, 0, 23, 59, 59).getTime() >= Date.now();
    if (
      cardName.trim().length < 2 ||
      !validExpiry ||
      !/^\d{3}$/.test(cardCvc)
    ) {
      setError(
        ar
          ? 'أدخل اسم حامل البطاقة وتاريخ انتهاء صالحاً ورمز أمان من 3 أرقام.'
          : 'Enter the cardholder name, a valid expiry date, and a 3-digit security code.',
      );
      return;
    }
    const testCard =
      digits === MAINTENANCE_DEMO_CARD
        ? 'visa'
        : digits === '1001198910011989'
          ? 'demo'
          : digits === MAINTENANCE_DECLINED_CARD
            ? 'declined'
            : null;
    if (!testCard) {
      setError(
        ar
          ? 'هذا دفع تجريبي. استخدم البطاقة التجريبية الظاهرة، ولا تُدخل بطاقتك الحقيقية.'
          : 'This is a pilot payment. Use the test card shown here; do not enter your real card.',
      );
      return;
    }
    void run({ action: 'card_sandbox', testCard, cardholderName: cardName.trim() });
  }

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1800);
    } catch {
      setCopied(null);
    }
  }

  if (!view) {
    return error ? (
      <div className="maintenance-payment">
        <p className="maintenance-payment__error" role="alert">
          {error}
        </p>
        <div className="maintenance-payment__actions">
          <button
            type="button"
            className="button button--quiet button--tiny"
            onClick={() => {
              setError(null);
              void load().catch((caught) => setError(errorText(caught, ar)));
            }}
          >
            {ar ? 'إعادة المحاولة' : 'Try again'}
          </button>
        </div>
      </div>
    ) : (
      <p className="maintenance-payment__muted" role="status">
        {ar ? 'جارٍ تحميل الفاتورة…' : 'Loading invoice…'}
      </p>
    );
  }

  const money = (amount: string) => formatMoney(amount, view.currency, locale);
  const pending = view.transfer?.status === 'pending';
  const receiptUrl = maintenancePaymentUrl(requestId, side, '&receipt=1');
  const property = ar
    ? view.propertyNameAr || view.propertyNameEn
    : view.propertyNameEn || view.propertyNameAr;
  const status =
    view.state === 'paid'
      ? ar
        ? 'مدفوعة'
        : 'Paid'
      : view.state === 'cancelled'
        ? ar
          ? 'ملغاة'
          : 'Cancelled'
        : pending
          ? ar
            ? 'التحويل قيد المراجعة'
            : 'Transfer under review'
          : ar
            ? 'بانتظار السداد'
            : 'Awaiting payment';

  const feedback = (
    <>
      {message ? (
        <p className="maintenance-payment__notice" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="maintenance-payment__error maintenance-payment__notice" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );

  const transferStatus = view.transfer ? (
    <div className="maintenance-payment__transfer" data-status={view.transfer.status}>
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
      {publicToken ? null : (
        <a href={receiptUrl} target="_blank" rel="noreferrer">
          {ar ? 'عرض مرفق التحويل' : 'View transfer attachment'}
        </a>
      )}
    </div>
  ) : null;

  if (view.state === 'paid' && view.paymentReceipt) {
    return (
      <div className="maintenance-payment">
        <MaintenanceReceipt receipt={view.paymentReceipt} locale={locale} />
        {view.transfer ? transferStatus : null}
        {feedback}
      </div>
    );
  }

  const copyButton = (value: string, key: string) => (
    <button
      type="button"
      className="maintenance-payment__copy"
      onClick={() => void copy(value, key)}
      aria-label={ar ? `نسخ ${key}` : `Copy ${key}`}
    >
      {copied === key ? (ar ? 'تم النسخ' : 'Copied') : ar ? 'نسخ' : 'Copy'}
    </button>
  );

  return (
    <div className="maintenance-payment">
      <div className="maintenance-payment__layout">
        <aside className="maintenance-payment__invoice" aria-label={ar ? 'ملخص الفاتورة' : 'Invoice summary'}>
          <div className="maintenance-payment__amount">
            <span className="maintenance-payment__status" data-state={pending ? 'pending' : view.state}>
              {status}
            </span>
            <span className="maintenance-payment__muted">
              {view.state === 'unpaid' ? (ar ? 'المبلغ المستحق' : 'Amount due') : ar ? 'قيمة الفاتورة' : 'Invoice amount'}
            </span>
            <strong>{money(view.state === 'unpaid' ? view.remainingMinor : view.totalMinor)}</strong>
          </div>
          {view.subject ? <p className="maintenance-payment__subject">{view.subject}</p> : null}
          <dl>
            <div>
              <dt>{ar ? 'الفاتورة' : 'Invoice'}</dt>
              <dd><bdi dir="ltr">{view.invoiceNumber}</bdi></dd>
            </div>
            <div>
              <dt>{ar ? 'الطلب' : 'Request'}</dt>
              <dd><bdi dir="ltr">{view.reference}</bdi></dd>
            </div>
            {property || view.unitCode ? (
              <div>
                <dt>{ar ? 'العقار' : 'Property'}</dt>
                <dd>
                  {property}
                  {property && view.unitCode ? ' · ' : ''}
                  {view.unitCode ? <bdi dir="ltr">{view.unitCode}</bdi> : null}
                </dd>
              </div>
            ) : null}
            {view.issuedAt ? (
              <div>
                <dt>{ar ? 'تاريخ الإصدار' : 'Issued'}</dt>
                <dd>
                  {new Date(view.issuedAt).toLocaleDateString(ar ? 'ar-OM' : 'en-GB', {
                    timeZone: 'Asia/Muscat',
                    dateStyle: 'medium',
                  })}
                </dd>
              </div>
            ) : null}
            {view.state === 'unpaid' && view.paidMinor && view.paidMinor !== '0' ? (
              <>
                <div>
                  <dt>{ar ? 'إجمالي الفاتورة' : 'Invoice total'}</dt>
                  <dd>{money(view.totalMinor)}</dd>
                </div>
                <div>
                  <dt>{ar ? 'المدفوع سابقاً' : 'Previously paid'}</dt>
                  <dd>{money(view.paidMinor)}</dd>
                </div>
              </>
            ) : null}
          </dl>
          {view.state === 'unpaid' && view.expiresAt ? (
            <div className="maintenance-payment__deadline">
              <strong>{ar ? 'آخر موعد للسداد' : 'Pay by'}</strong>
              <span>{maintenanceTime(view.expiresAt, ar)}</span>
              <small>
                {pending
                  ? ar
                    ? 'الإلغاء التلقائي متوقف حتى مراجعة التحويل.'
                    : 'Automatic cancellation is paused during transfer review.'
                  : ar
                    ? 'بتوقيت عُمان. يُلغى الطلب والفاتورة تلقائياً إذا لم يتم السداد قبل انتهاء المهلة.'
                    : 'Muscat time. The request and invoice are cancelled automatically if unpaid by then.'}
              </small>
            </div>
          ) : null}
        </aside>

        <div className="maintenance-payment__main">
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

          {transferStatus}

          {view.state === 'unpaid' && side === 'tenant' && !pending ? (
            <>
              <div
                className="maintenance-payment__tabs"
                role="tablist"
                aria-label={ar ? 'طريقة الدفع' : 'Payment method'}
              >
                <button
                  type="button"
                  role="tab"
                  id={`mp-card-${requestId}`}
                  aria-selected={method === 'card'}
                  disabled={busy}
                  onClick={() => {
                    setMethod('card');
                    setError(null);
                  }}
                >
                  <PaymentIcon kind="card" />
                  <span>
                    <strong>{ar ? 'فيزا / بطاقة بنكية' : 'Visa / bank card'}</strong>
                    <small>{ar ? 'سداد فوري وإيصال استلام' : 'Instant payment and receipt'}</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id={`mp-transfer-${requestId}`}
                  aria-selected={method === 'transfer'}
                  disabled={busy}
                  onClick={() => {
                    setMethod('transfer');
                    setError(null);
                  }}
                >
                  <PaymentIcon kind="bank" />
                  <span>
                    <strong>{ar ? 'تحويل بنكي' : 'Bank transfer'}</strong>
                    <small>{ar ? 'إرفاق إيصال التحويل' : 'Attach transfer receipt'}</small>
                  </span>
                </button>
              </div>

              {method === 'card' ? (
                <div
                  className="maintenance-payment__panel"
                  role="tabpanel"
                  aria-labelledby={`mp-card-${requestId}`}
                >
                  {view.cardAvailable && view.cardMode === 'sandbox' ? (
                    <form
                      className="maintenance-payment__panel"
                      autoComplete="off"
                      noValidate
                      onSubmit={(event) => {
                        event.preventDefault();
                        submitSandboxCard();
                      }}
                    >
                      <div className="maintenance-payment__pilot">
                        <span>
                          <strong>{ar ? 'دفع تجريبي' : 'Pilot payment'}</strong>
                          {' — '}
                          {ar ? 'لن يُخصم مبلغ حقيقي.' : 'No real money will be charged.'}
                        </span>
                        <button
                          type="button"
                          className="button button--quiet button--tiny"
                          disabled={busy}
                          onClick={() => {
                            setCardNumber('4242 4242 4242 4242');
                            setCardExpiry('12/30');
                            setCardCvc('123');
                            if (!cardName.trim()) setCardName(ar ? 'مستخدم تجريبي' : 'TEST USER');
                            setError(null);
                          }}
                        >
                          {ar ? 'تعبئة بطاقة تجريبية' : 'Fill in test card'}
                        </button>
                      </div>
                      <label className="maintenance-payment__field">
                        <span>{ar ? 'رقم البطاقة' : 'Card number'}</span>
                        <span className="maintenance-payment__card-input" dir="ltr">
                          <input
                            className="input"
                            dir="ltr"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={19}
                            placeholder="4242 4242 4242 4242"
                            value={cardNumber}
                            disabled={busy}
                            onChange={(event) =>
                              setCardNumber(
                                normalizeDigits(event.target.value)
                                  .slice(0, 16)
                                  .replace(/(\d{4})(?=\d)/g, '$1 '),
                              )
                            }
                          />
                          <b aria-hidden="true">VISA</b>
                        </span>
                      </label>
                      <label className="maintenance-payment__field">
                        <span>{ar ? 'الاسم على البطاقة' : 'Name on card'}</span>
                        <input
                          className="input"
                          autoComplete="off"
                          maxLength={100}
                          value={cardName}
                          disabled={busy}
                          onChange={(event) => setCardName(event.target.value)}
                        />
                      </label>
                      <div className="maintenance-payment__card-row">
                        <label className="maintenance-payment__field">
                          <span>{ar ? 'تاريخ الانتهاء' : 'Expiry date'}</span>
                          <input
                            className="input"
                            dir="ltr"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={5}
                            placeholder="MM/YY"
                            value={cardExpiry}
                            disabled={busy}
                            onChange={(event) => {
                              const digits = normalizeDigits(event.target.value).slice(0, 4);
                              setCardExpiry(
                                digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits,
                              );
                            }}
                          />
                        </label>
                        <label className="maintenance-payment__field">
                          <span>{ar ? 'رمز الأمان' : 'Security code'}</span>
                          <input
                            className="input"
                            type="password"
                            dir="ltr"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={3}
                            placeholder="CVC"
                            value={cardCvc}
                            disabled={busy}
                            onChange={(event) => setCardCvc(normalizeDigits(event.target.value).slice(0, 3))}
                          />
                        </label>
                      </div>
                      <button
                        type="submit"
                        className="button button--primary maintenance-payment__submit"
                        disabled={busy}
                      >
                        {busy
                          ? ar
                            ? 'جارٍ معالجة الدفع…'
                            : 'Processing payment…'
                          : `${ar ? 'ادفع' : 'Pay'} ${money(view.remainingMinor)}`}
                      </button>
                      <p className="maintenance-payment__muted">
                        {ar
                          ? 'يصدر إيصال الاستلام فور نجاح الدفع. لا تُحفظ بيانات البطاقة.'
                          : 'A receipt is issued as soon as the payment succeeds. Card details are not stored.'}
                      </p>
                    </form>
                  ) : view.cardAvailable ? (
                    <>
                      <div className="maintenance-payment__gateway">
                        <span className="maintenance-payment__gateway-icon">
                          <PaymentIcon kind="card" />
                        </span>
                        <div>
                          <strong>{ar ? 'الدفع الآمن بالبطاقة' : 'Secure card payment'}</strong>
                          <p>
                            {ar
                              ? 'ستنتقل إلى صفحة بوابة الدفع الآمنة لإدخال بيانات بطاقتك.'
                              : 'You will enter your card details on the secure payment gateway page.'}
                          </p>
                          <span className="maintenance-payment__brands" dir="ltr">
                            <b>VISA</b>
                            <b>Mastercard</b>
                          </span>
                        </div>
                      </div>
                      <ol className="maintenance-payment__steps">
                        <li>{ar ? 'أدخل بيانات البطاقة في بوابة الدفع.' : 'Enter your card details at the payment gateway.'}</li>
                        <li>{ar ? 'يتحقق النظام من نجاح العملية.' : 'The system verifies that the payment succeeded.'}</li>
                        <li>{ar ? 'يصدر إيصال الاستلام ويبدأ تنفيذ الصيانة.' : 'A receipt is issued and maintenance proceeds.'}</li>
                      </ol>
                      <button
                        type="button"
                        className="button button--primary maintenance-payment__submit"
                        disabled={busy}
                        onClick={() => void run({ action: 'card', locale })}
                      >
                        {busy
                          ? ar
                            ? 'جارٍ المعالجة…'
                            : 'Processing…'
                          : `${ar ? 'ادفع بالبطاقة' : 'Pay by card'} ${money(view.remainingMinor)}`}
                      </button>
                      <div className="maintenance-payment__actions maintenance-payment__actions--center">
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
                    <p className="maintenance-payment__notice">
                      {ar
                        ? 'الدفع بالبطاقة غير متاح حالياً. اختر التحويل البنكي وأرفق الإيصال.'
                        : 'Card payment is currently unavailable. Choose bank transfer and attach the receipt.'}
                    </p>
                  )}
                </div>
              ) : (
                <div
                  className="maintenance-payment__panel"
                  role="tabpanel"
                  aria-labelledby={`mp-transfer-${requestId}`}
                >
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
                          {view.bank.accountNumber ? (
                            <div>
                              <dt>{ar ? 'رقم الحساب' : 'Account number'}</dt>
                              <dd>
                                <bdi dir="ltr">{view.bank.accountNumber}</bdi>
                                {copyButton(view.bank.accountNumber, ar ? 'رقم الحساب' : 'account number')}
                              </dd>
                            </div>
                          ) : null}
                          {view.bank.iban ? (
                            <div className="maintenance-payment__wide">
                              <dt>{ar ? 'الآيبان' : 'IBAN'}</dt>
                              <dd>
                                <bdi dir="ltr">{view.bank.iban}</bdi>
                                {copyButton(view.bank.iban, ar ? 'الآيبان' : 'IBAN')}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      ) : (
                        <p className="maintenance-payment__notice">
                          {ar
                            ? 'اطلب بيانات الحساب البنكي من الإدارة، ثم أرفق إيصال التحويل هنا.'
                            : 'Ask management for the bank account details, then attach the transfer receipt here.'}
                        </p>
                      )}
                      <label
                        className="maintenance-payment__upload"
                        data-selected={file ? 'true' : undefined}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          if (!busy) chooseFile(event.dataTransfer.files?.[0] ?? null);
                        }}
                      >
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                          <path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
                        </svg>
                        <span>
                          <strong>
                            {file ? <bdi>{file.name}</bdi> : ar ? 'أرفق إيصال التحويل' : 'Attach transfer receipt'}
                          </strong>
                          <small>
                            {file
                              ? `${Math.max(1, Math.round(file.size / 1024))} KB`
                              : ar
                                ? 'اختر ملفاً أو اسحبه هنا · JPG، PNG، WEBP، PDF · حتى 4 ميغابايت'
                                : 'Choose or drop a file · JPG, PNG, WEBP, PDF · up to 4 MB'}
                          </small>
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          disabled={busy}
                          aria-label={ar ? 'إيصال التحويل (صورة أو PDF)' : 'Transfer receipt (image or PDF)'}
                          onChange={(event) => {
                            chooseFile(event.target.files?.[0] ?? null);
                            event.target.value = '';
                          }}
                        />
                      </label>
                      <label className="maintenance-payment__field">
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
                      <button
                        type="button"
                        className="button button--primary maintenance-payment__submit"
                        disabled={busy || !file}
                        onClick={submitTransfer}
                      >
                        {busy ? (ar ? 'جارٍ الإرسال…' : 'Sending…') : ar ? 'إرسال إيصال التحويل' : 'Send transfer receipt'}
                      </button>
                    </>
                  ) : (
                    <p>{ar ? 'التحويل البنكي غير متاح حالياً.' : 'Bank transfer is currently unavailable.'}</p>
                  )}
                </div>
              )}
            </>
          ) : null}

          {view.state === 'unpaid' && side === 'staff' && view.canRecordPayments ? (
            <div className="maintenance-payment__panel">
              <strong>{ar ? 'تسجيل السداد' : 'Record payment'}</strong>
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
                <button
                  type="button"
                  className="button button--quiet button--tiny"
                  disabled={busy}
                  onClick={() => void run({ action: 'verify' })}
                >
                  {ar ? 'التحقق من الدفع بالبطاقة' : 'Check card payment'}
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

          {view.state === 'unpaid' && side === 'staff' && !view.canRecordPayments ? (
            <p className="maintenance-payment__muted">
              {ar ? 'الفاتورة بانتظار سداد المستأجر.' : 'The invoice is awaiting payment by the tenant.'}
            </p>
          ) : null}
          {view.state === 'unpaid' && side === 'staff' && !pending ? (
            <div className="maintenance-payment__actions">
              <MaintenancePaymentLinkButton requestId={requestId} locale={locale} />
            </div>
          ) : null}
          {feedback}
        </div>
      </div>
    </div>
  );
}

export function MaintenancePaymentPeriod({ ar }: { ar: boolean }) {
  const [days, setDays] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    maintenanceGet<{ days: number }>('/api/maintenance-payments/period')
      .then((data) => {
        if (active) setDays(data.days);
      })
      .catch(() => null);
    return () => {
      active = false;
    };
  }, []);
  return (
    <span className="maintenance-payment__muted">
      {ar
        ? `تصدر الفاتورة فوراً، ويسددها المستأجر قبل العمل ${days ? `خلال ${days} أيام عمل` : 'خلال المهلة المعتمدة'}؛ وإلا يُلغى الطلب والفاتورة تلقائياً.`
        : `The invoice is issued immediately. The tenant pays before work ${days ? `within ${days} working days` : 'within the approved period'}; otherwise the request and invoice are cancelled automatically.`}
    </span>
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
      wide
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
            {!invoice.transferPending ? (
              <MaintenancePaymentLinkButton requestId={invoice.requestId} locale={locale} />
            ) : null}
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
