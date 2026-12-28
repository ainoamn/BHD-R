'use client';

import { useEffect, useId, useState } from 'react';
import {
  BRAND_LOGO,
  DocLetterhead,
  contractKit,
  contractSerif,
  ltr,
  type Pair,
} from '@/components/contract-doc-parts';
import { formatMoney } from '@/lib/format';
import {
  maintenanceMethodLabel,
  maintenanceTime,
  type MaintenancePaymentSide,
  type MaintenancePaymentView,
} from '@/lib/maintenance-payment-shared';
import type { MaintenanceReceiptDocument } from '@/lib/maintenance-receipt-shared';
import '@/app/maintenance-payment.css';

function officialMoney(minor: string, currency: string): string {
  if (currency !== 'OMR') {
    return formatMoney(minor, currency, 'en');
  }
  const value = BigInt(minor);
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = (absolute / 1000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = (absolute % 1000n).toString().padStart(3, '0');
  return `${negative ? '-' : ''}${whole}.${fraction} OMR`;
}

export function MaintenanceReceipt({
  receipt,
  locale,
}: {
  receipt: MaintenanceReceiptDocument;
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const id = `maintenance-receipt-${useId().replace(/:/g, '')}`;
  const { bi, row, para } = contractKit(ar);
  const date: Pair = [maintenanceTime(receipt.issuedAt, true), maintenanceTime(receipt.issuedAt, false)];
  const status: Pair = receipt.pilot ? ['مدفوع — تجريبي', 'Paid — pilot'] : ['مدفوع بالكامل', 'Paid in full'];
  const method: Pair = [
    `${maintenanceMethodLabel(receipt.method, true)}${receipt.cardLast4 ? ` •••• ${receipt.cardLast4}` : ''}`,
    `${maintenanceMethodLabel(receipt.method, false)}${receipt.cardLast4 ? ` •••• ${receipt.cardLast4}` : ''}`,
  ];

  async function print() {
    const source = document.getElementById(id);
    if (!source) return;
    const holder = document.createElement('div');
    holder.className = 'contract-print';
    holder.setAttribute('aria-hidden', 'true');
    holder.appendChild(source.cloneNode(true));
    document.body.appendChild(holder);
    document.body.classList.add('printing-contract');
    const previousTitle = document.title;
    document.title = `${receipt.number} — ${ar ? 'إيصال استلام' : 'Payment receipt'}`;
    const cleanup = () => {
      document.body.classList.remove('printing-contract');
      holder.remove();
      document.title = previousTitle;
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup, { once: true });
    await Promise.race([
      Promise.all(
        [...holder.querySelectorAll('img')]
          .filter((image) => !image.complete)
          .map(
            (image) =>
              new Promise<void>((resolve) => {
                image.addEventListener('load', () => resolve(), { once: true });
                image.addEventListener('error', () => resolve(), { once: true });
              }),
          ),
      ),
      new Promise<void>((resolve) => window.setTimeout(resolve, 3000)),
    ]);
    try {
      window.print();
    } finally {
      // Some browsers return before printing; afterprint performs the normal cleanup.
      window.setTimeout(cleanup, 1000);
    }
  }

  return (
    <div className="maintenance-receipt">
      <div className="maintenance-receipt__toolbar">
        <span className="maintenance-payment__success" role="status">
          {ar ? 'تم الدفع بنجاح وصدر إيصال الاستلام' : 'Payment successful. Receipt issued'}{' '}
          <bdi dir="ltr">{receipt.number}</bdi>
        </span>
        <button type="button" className="button button--primary button--tiny" onClick={() => void print()}>
          {ar ? 'طباعة / حفظ PDF' : 'Print / save PDF'}
        </button>
      </div>
      <article
        id={id}
        className={`contract-doc maintenance-receipt__doc ${contractSerif.variable}`}
        dir={ar ? 'rtl' : 'ltr'}
        lang={locale}
        aria-label={receipt.number}
      >
        <div className="contract-doc__page-frame" aria-hidden="true" />
        <img className="contract-doc__watermark" src={BRAND_LOGO} alt="" aria-hidden="true" />
        <table className="contract-doc__frame">
          <thead>
            <tr>
              <td>
                <DocLetterhead
                  letterhead={{
                    nameAr: receipt.issuerAr,
                    nameEn: receipt.issuerEn,
                    logoDataUrl: null,
                    addressAr: '',
                    addressEn: '',
                    phone: '',
                    email: '',
                    registrationNumber: '',
                  }}
                  fallbackName="BHD R"
                />
              </td>
            </tr>
          </thead>
          <tfoot aria-hidden="true">
            <tr>
              <td>
                <div className="contract-doc__foot-space" />
              </td>
            </tr>
          </tfoot>
          <tbody>
            <tr>
              <td>
                <div className="contract-doc__title">
                  <h1>{ar ? 'إيصال استلام' : 'Payment receipt'}</h1>
                  <p className="contract-doc__title-alt" lang={ar ? 'en' : 'ar'}>
                    {ar ? 'Payment receipt' : 'إيصال استلام'}
                  </p>
                  <div className="contract-doc__meta">
                    <div>
                      <span>{bi(['رقم الإيصال', 'Receipt No.'])}</span>
                      <strong>{ltr(receipt.number)}</strong>
                    </div>
                    <div>
                      <span>{bi(['التاريخ', 'Date'])}</span>
                      <strong>{ar ? date[0] : date[1]}</strong>
                    </div>
                    <div>
                      <span>{bi(['الحالة', 'Status'])}</span>
                      <strong>{ar ? status[0] : status[1]}</strong>
                    </div>
                  </div>
                  <span className="contract-doc__seal contract-doc__seal--signed" aria-hidden="true">
                    <span>{receipt.pilot ? 'تجريبي' : 'مدفوع'}</span>
                    <small>{receipt.pilot ? 'PILOT' : 'PAID'}</small>
                  </span>
                  <a
                    className="contract-doc__qr"
                    href={receipt.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={ar ? 'رمز فتح الإيصال' : 'Receipt code'}
                  >
                    <span dangerouslySetInnerHTML={{ __html: receipt.qrSvg }} />
                    <small>
                      <span lang="ar">فتح الإيصال</span>
                      <span lang="en">Open receipt</span>
                    </small>
                  </a>
                </div>
                {para(
                  receipt.pilot
                    ? `صدر هذا الإيصال عن دفعة تجريبية لفاتورة الصيانة ${receipt.invoiceNumber}، ولم يُخصم مبلغ حقيقي.`
                    : `استلمنا من ${receipt.tenantName} مبلغ ${officialMoney(receipt.amountMinor, receipt.currency)} لسداد فاتورة الصيانة ${receipt.invoiceNumber}.`,
                  receipt.pilot
                    ? `This receipt records a pilot payment for maintenance invoice ${receipt.invoiceNumber}. No real money was charged.`
                    : `Received from ${receipt.tenantName} the sum of ${officialMoney(receipt.amountMinor, receipt.currency)} for maintenance invoice ${receipt.invoiceNumber}.`,
                )}
                <dl className="contract-doc__table">
                  {row(['المستأجر', 'Tenant'], <bdi>{receipt.tenantName}</bdi>)}
                  {row(['المبلغ المستلم', 'Amount received'], ltr(officialMoney(receipt.amountMinor, receipt.currency)))}
                  {row(['رقم الفاتورة', 'Invoice No.'], ltr(receipt.invoiceNumber))}
                  {row(['رقم الطلب', 'Request No.'], ltr(receipt.requestReference))}
                  {row(
                    ['العقار', 'Property'],
                    bi([receipt.propertyAr || receipt.propertyEn, receipt.propertyEn || receipt.propertyAr]),
                  )}
                  {row(['الوحدة', 'Unit'], ltr(receipt.unitCode))}
                  {row(['طريقة الدفع', 'Payment method'], bi(method))}
                  {row(['المتبقي', 'Balance'], ltr(officialMoney('0', receipt.currency)))}
                  {row(['البيان', 'Description'], <bdi>{receipt.subject}</bdi>, true)}
                  {row(['مرجع العملية', 'Transaction reference'], ltr(receipt.transactionReference), true)}
                </dl>
              </td>
            </tr>
          </tbody>
        </table>
        <footer className="contract-doc__pagefoot">
          <span>
            إيصال استلام · Payment receipt · <bdi dir="ltr">{receipt.number}</bdi>
          </span>
          <span dir="ltr">BHD R</span>
        </footer>
      </article>
    </div>
  );
}

export function MaintenanceReceiptPage({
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
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
        const response = await fetch(
          `/api/maintenance-payments/${encodeURIComponent(requestId)}?side=${side}`,
          {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: tabBoundAuthHeaders({ accept: 'application/json' }),
          },
        );
        if (!response.ok) throw new Error('load_failed');
        const data = (await response.json()) as MaintenancePaymentView;
        if (active) setView(data);
      } catch {
        if (active) setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [requestId, side]);

  return (
    <main className="maintenance-receipt-page" dir={ar ? 'rtl' : 'ltr'}>
      <a
        className="button button--quiet button--tiny"
        href={side === 'tenant' ? `/${locale}/tenant/requests` : `/${locale}/owner/requests`}
      >
        {ar ? 'العودة إلى الطلبات' : 'Back to requests'}
      </a>
      {view?.paymentReceipt ? (
        <MaintenanceReceipt receipt={view.paymentReceipt} locale={locale} />
      ) : error || view ? (
        <p role="alert">
          {ar
            ? 'إيصال الاستلام غير متاح. تأكد من تسجيل الدخول بالحساب المرتبط بالطلب.'
            : 'The receipt is unavailable. Make sure you are signed in with the account linked to this request.'}
        </p>
      ) : (
        <p>{ar ? 'جارٍ تحميل الإيصال…' : 'Loading receipt…'}</p>
      )}
    </main>
  );
}
