'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  AccountingDocumentKind,
  AccountingFinancialDocuments,
} from '@/lib/accounting-financial-documents-shared';
import { ApiError, browserNextMutation } from '@/lib/api';
import '@/app/maintenance-payment.css';
import '@/app/accounting-financial-documents.css';

const ERRORS: Record<string, [string, string]> = {
  forbidden: ['ليست لديك صلاحية الوصول إلى هذه المستندات.', 'You do not have access to these documents.'],
  not_found: ['المستند غير موجود.', 'Document not found.'],
  invalid_email: ['أدخل بريداً إلكترونياً صحيحاً.', 'Enter a valid email address.'],
  invalid_phone: ['أدخل رقم واتساب صحيحاً.', 'Enter a valid WhatsApp number.'],
  no_contact: ['أدخل بيانات المستلم للقناة المختارة.', 'Enter recipient details for the selected channel.'],
  whatsapp_unavailable: [
    'واتساب غير مربوط حالياً. استخدم المشاركة اليدوية عبر واتساب.',
    'WhatsApp is not connected. Use manual WhatsApp sharing.',
  ],
  receipt_unavailable: ['لا يوجد إيصال قبض لهذه الفاتورة بعد.', 'No receipt is available for this invoice yet.'],
  cooldown: ['أُرسل هذا المستند للتو. انتظر 15 ثانية ثم أعد المحاولة.', 'This document was just sent. Wait 15 seconds and try again.'],
  rate_limited: ['تم تجاوز عدد المحاولات. انتظر قليلاً ثم أعد المحاولة.', 'Too many attempts. Wait a moment and try again.'],
};

const STATUS = {
  sent: ['أُرسلت', 'Sent'],
  delivered: ['وصلت', 'Delivered'],
  read: ['قُرئت', 'Read'],
  queued: ['في قائمة الإرسال', 'Queued'],
  failed: ['فشل الإرسال', 'Failed'],
} as const;

function errorText(error: unknown, ar: boolean) {
  const code =
    error instanceof ApiError ? error.code : error instanceof Error ? error.message : '';
  const known = ERRORS[code];
  return known
    ? known[ar ? 0 : 1]
    : ar
      ? 'تعذّر إتمام العملية. يرجى المحاولة مرة أخرى.'
      : 'The operation could not be completed. Please try again.';
}

function localPath(url: string) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

export function AccountingFinancialDocumentsButton({
  invoiceId,
  invoiceNumber,
  locale,
}: {
  invoiceId: string;
  invoiceNumber: string;
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="accounting-documents__trigger"
        onClick={() => setOpen(true)}
        aria-label={
          ar
            ? `المستندات والمشاركة ${invoiceNumber}`
            : `Documents and sharing ${invoiceNumber}`
        }
      >
        {ar ? 'المستندات والمشاركة' : 'Documents & sharing'}
      </button>
      {open
        ? createPortal(
            <DocumentsDialog
              invoiceId={invoiceId}
              invoiceNumber={invoiceNumber}
              locale={locale}
              onClose={() => setOpen(false)}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function DocumentsDialog({
  invoiceId,
  invoiceNumber,
  locale,
  onClose,
}: {
  invoiceId: string;
  invoiceNumber: string;
  locale: 'ar' | 'en';
  onClose: () => void;
}) {
  const ar = locale === 'ar';
  const ref = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<AccountingFinancialDocuments | null>(null);
  const [kind, setKind] = useState<AccountingDocumentKind>('invoice');
  const [channel, setChannel] = useState<'both' | 'email' | 'whatsapp'>('email');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [canShare, setCanShare] = useState(false);

  const load = useCallback(
    async (initial = false) => {
      const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
      const response = await fetch(
        `/api/owner/accounting/financial-documents?invoiceId=${encodeURIComponent(invoiceId)}&locale=${locale}`,
        {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: tabBoundAuthHeaders({ accept: 'application/json' }),
        },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload) {
        throw new Error((payload as { error?: { code?: string } } | null)?.error?.code ?? 'failed');
      }
      const result = payload as AccountingFinancialDocuments;
      setData(result);
      if (initial) {
        setEmail(result.email ?? '');
        setPhone(result.phone ? `+${result.phone}` : '');
        setChannel(
          result.whatsappConfigured && result.phone
            ? result.email
              ? 'both'
              : 'whatsapp'
            : 'email',
        );
        if (result.documents.some((doc) => doc.kind === 'receipt')) setKind('receipt');
      }
    },
    [invoiceId, locale],
  );

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    setCanShare(typeof navigator.share === 'function');
    void load(true).catch((caught) => setError(errorText(caught, ar)));
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [load, ar]);

  const selected = data?.documents.find((doc) => doc.kind === kind) ?? data?.documents[0];
  const receipt = data?.documents.find((doc) => doc.kind === 'receipt');

  async function send() {
    if (!selected || busyRef.current) return;
    const useEmail = channel !== 'whatsapp';
    const useWhatsApp = channel !== 'email';
    if ((useEmail && !email.trim() && channel === 'email') ||
        (useWhatsApp && !phone.trim() && channel === 'whatsapp')) {
      setError(errorText(new Error('no_contact'), ar));
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await browserNextMutation<
        AccountingFinancialDocuments & {
          notice: { email: boolean; whatsapp: boolean; skipped: string[] };
        }
      >('/api/owner/accounting/financial-documents', {
        method: 'POST',
        body: JSON.stringify({
          invoiceId,
          kind: selected.kind,
          channel,
          locale,
          ...(useEmail && email.trim() ? { email: email.trim() } : {}),
          ...(useWhatsApp && phone.trim() ? { phone: phone.trim() } : {}),
        }),
      });
      setData(result);
      const channels = [
        result.notice.email ? (ar ? 'البريد الإلكتروني' : 'email') : '',
        result.notice.whatsapp ? (ar ? 'واتساب' : 'WhatsApp') : '',
      ]
        .filter(Boolean)
        .join(ar ? ' و' : ' and ');
      const skipped = result.notice.skipped
        .map((item) =>
          item === 'email' ? (ar ? 'البريد الإلكتروني' : 'email') : ar ? 'واتساب' : 'WhatsApp',
        )
        .join(ar ? ' و' : ' and ');
      setNotice(
        (ar ? `أُدرج المستند للإرسال عبر ${channels}.` : `Document queued for sending by ${channels}.`) +
          (skipped
            ? ar
              ? ` لم يُرسل عبر ${skipped} لعدم توفر بيانات المستلم أو اتصال الخدمة.`
              : ` Not sent by ${skipped} because the recipient or service is unavailable.`
            : ''),
      );
    } catch (caught) {
      setError(errorText(caught, ar));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function copyLink() {
    if (!selected) return;
    setError(null);
    try {
      let copied = false;
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        try {
          const escape = (value: string) =>
            value
              .replaceAll('&', '&amp;')
              .replaceAll('<', '&lt;')
              .replaceAll('>', '&gt;')
              .replaceAll('"', '&quot;');
          const html = `<p dir="${ar ? 'rtl' : 'ltr'}">${escape(selected.number)} — ${
            ar ? 'لتنزيل المستند ' : 'To download the document, '
          }<a href="${escape(selected.url)}">${ar ? 'اضغط هنا' : 'click here'}</a></p>`;
          await navigator.clipboard.write([
            new ClipboardItem({
              'text/html': new Blob([html], { type: 'text/html' }),
              'text/plain': new Blob([selected.url], { type: 'text/plain' }),
            }),
          ]);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied) await navigator.clipboard.writeText(selected.url);
      setNotice(ar ? 'تم نسخ رابط المستند.' : 'Document link copied.');
    } catch {
      setError(ar ? 'تعذّر نسخ الرابط.' : 'Unable to copy the link.');
    }
  }

  async function share() {
    if (!selected) return;
    setError(null);
    try {
      await navigator.share({
        title:
          selected.kind === 'receipt'
            ? `${ar ? 'إيصال قبض' : 'Payment receipt'} ${selected.number}`
            : `${ar ? 'فاتورة' : 'Invoice'} ${selected.number}`,
        text: ar ? 'لتنزيل المستند اضغط على الرابط.' : 'Download the document using this link.',
        url: selected.url,
      });
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') return;
      setError(ar ? 'تعذّرت مشاركة المستند.' : 'Unable to share the document.');
    }
  }

  const title = ar ? `مستندات الفاتورة ${invoiceNumber}` : `Documents for invoice ${invoiceNumber}`;

  return (
    <dialog
      ref={ref}
      className="maintenance-payment-dialog accounting-documents"
      dir={ar ? 'rtl' : 'ltr'}
      aria-label={title}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!busy) onClose();
      }}
    >
      <div className="maintenance-payment-dialog__body maintenance-payment">
        <header>
          <h3>{title}</h3>
          <button
            type="button"
            className="button button--quiet button--tiny"
            disabled={busy}
            onClick={onClose}
          >
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>
        {!data && !error ? <p role="status">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p> : null}
        {data ? (
          <>
            {data.tenantName ? (
              <p>
                {ar ? 'العميل: ' : 'Customer: '}
                <strong>{data.tenantName}</strong>
              </p>
            ) : null}
            <div className="accounting-documents__grid" role="radiogroup" aria-label={ar ? 'المستند' : 'Document'}>
              {data.documents.map((doc) => (
                <div
                  key={doc.kind}
                  className="accounting-documents__card"
                  data-selected={selected?.kind === doc.kind}
                >
                  <label>
                    <input
                      type="radio"
                      name={`document-${invoiceId}`}
                      checked={selected?.kind === doc.kind}
                      disabled={busy}
                      onChange={() => {
                        setKind(doc.kind);
                        setNotice(null);
                        setError(null);
                      }}
                    />
                    <strong>
                      {doc.kind === 'receipt'
                        ? ar
                          ? 'إيصال القبض'
                          : 'Payment receipt'
                        : ar
                          ? 'الفاتورة'
                          : 'Invoice'}
                    </strong>
                  </label>
                  <bdi dir="ltr">{doc.number}</bdi>
                  <a className="button button--quiet button--tiny" href={localPath(doc.url)} download>
                    {doc.kind === 'receipt'
                      ? ar
                        ? 'تنزيل إيصال القبض PDF'
                        : 'Download receipt PDF'
                      : ar
                        ? 'تنزيل الفاتورة PDF'
                        : 'Download invoice PDF'}
                  </a>
                </div>
              ))}
              {!receipt ? (
                <div className="accounting-documents__card accounting-documents__empty">
                  <strong>{ar ? 'إيصال القبض' : 'Payment receipt'}</strong>
                  <span>
                    {ar
                      ? 'يتاح بعد تسجيل دفعة على هذه الفاتورة.'
                      : 'Available after a payment is recorded for this invoice.'}
                  </span>
                </div>
              ) : null}
            </div>
            {selected ? (
              <>
                <fieldset className="accounting-documents__section" disabled={busy}>
                  <legend>
                    {selected.kind === 'receipt'
                      ? ar
                        ? 'إرسال أو إعادة إرسال إيصال القبض'
                        : 'Send or resend receipt'
                      : ar
                        ? 'إرسال أو إعادة إرسال الفاتورة'
                        : 'Send or resend invoice'}
                  </legend>
                  <div className="accounting-documents__fields">
                    <label>
                      <span>{ar ? 'طريقة الإرسال' : 'Send via'}</span>
                      <select
                        className="input"
                        value={channel}
                        onChange={(event) => setChannel(event.target.value as typeof channel)}
                      >
                        <option value="email">{ar ? 'البريد الإلكتروني' : 'Email'}</option>
                        <option value="whatsapp" disabled={!data.whatsappConfigured}>
                          {ar ? 'واتساب' : 'WhatsApp'}
                        </option>
                        <option value="both" disabled={!data.whatsappConfigured}>
                          {ar ? 'البريد الإلكتروني وواتساب' : 'Email and WhatsApp'}
                        </option>
                      </select>
                    </label>
                    {channel !== 'whatsapp' ? (
                      <label>
                        <span>{ar ? 'البريد الإلكتروني للمستلم' : 'Recipient email'}</span>
                        <input
                          className="input"
                          type="email"
                          dir="ltr"
                          value={email}
                          onChange={(event) => setEmail(event.target.value)}
                        />
                      </label>
                    ) : null}
                    {channel !== 'email' ? (
                      <label>
                        <span>{ar ? 'رقم واتساب للمستلم' : 'Recipient WhatsApp'}</span>
                        <input
                          className="input"
                          type="tel"
                          dir="ltr"
                          value={phone}
                          onChange={(event) => setPhone(event.target.value)}
                        />
                      </label>
                    ) : null}
                  </div>
                  <div className="maintenance-payment__actions">
                    <button
                      type="button"
                      className="button button--primary button--tiny"
                      disabled={busy}
                      onClick={() => void send()}
                    >
                      {busy
                        ? ar
                          ? 'جارٍ الإرسال…'
                          : 'Sending…'
                        : ar
                          ? 'إرسال / إعادة إرسال'
                          : 'Send / resend'}
                    </button>
                  </div>
                </fieldset>
                <div className="accounting-documents__section">
                  <div className="maintenance-payment__actions">
                    <strong>{ar ? 'مشاركة المستند المحدد:' : 'Share selected document:'}</strong>
                    <button
                      type="button"
                      className="button button--quiet button--tiny"
                      onClick={() => void copyLink()}
                    >
                      {ar ? 'نسخ رابط التنزيل' : 'Copy download link'}
                    </button>
                    <a
                      className="button button--quiet button--tiny"
                      href={`https://wa.me/?text=${encodeURIComponent(selected.shareText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {ar ? 'مشاركة عبر واتساب' : 'Share on WhatsApp'}
                    </a>
                    {canShare ? (
                      <button
                        type="button"
                        className="button button--quiet button--tiny"
                        onClick={() => void share()}
                      >
                        {ar ? 'مشاركة…' : 'Share…'}
                      </button>
                    ) : null}
                  </div>
                </div>
              </>
            ) : null}
            {data.deliveries.length ? (
              <div>
                <div className="accounting-documents__history-head">
                  <strong>{ar ? 'آخر عمليات الإرسال' : 'Recent deliveries'}</strong>
                  <button
                    type="button"
                    className="button button--quiet button--tiny"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      void load().catch((caught) => setError(errorText(caught, ar)));
                    }}
                  >
                    {ar ? 'تحديث الحالة' : 'Refresh status'}
                  </button>
                </div>
                <ul className="accounting-documents__history">
                  {data.deliveries.map((item) => (
                    <li key={item.id}>
                      <span>
                        {item.kind === 'receipt'
                          ? ar
                            ? 'إيصال القبض'
                            : 'Receipt'
                          : ar
                            ? 'الفاتورة'
                            : 'Invoice'}
                      </span>
                      <bdi dir="ltr">{item.recipient}</bdi>
                      <span data-status={item.status}>{STATUS[item.status][ar ? 0 : 1]}</span>
                      {item.error ? <small dir="auto">{item.error}</small> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}
        {notice ? (
          <p className="accounting-documents__success" role="status">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p className="accounting-documents__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </dialog>
  );
}
