'use client';

import { useCallback, useId, useState } from 'react';
import {
  BRAND_LOGO,
  DocLetterhead,
  contractKit,
  contractSerif,
  ltr,
} from '@/components/contract-doc-parts';
import {
  PublicMaintenancePaymentDetails,
  type PublicMaintenancePaymentData,
} from '@/components/maintenance-payment';
import { formatMoney } from '@/lib/format';
import { maintenanceTime } from '@/lib/maintenance-payment-shared';
import '@/app/maintenance-payment.css';
import '@/app/payment-links.css';

function money(minor: string, currency: string): string {
  if (currency !== 'OMR') return formatMoney(minor, currency, 'en');
  const value = BigInt(minor);
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${(absolute / 1000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(absolute % 1000n).toString().padStart(3, '0')} OMR`;
}

function PublicInvoiceDocument({
  data,
  locale,
}: {
  data: PublicMaintenancePaymentData;
  locale: 'ar' | 'en';
}) {
  const { view, invoice } = data;
  const ar = locale === 'ar';
  const id = `maintenance-invoice-${useId().replace(/:/g, '')}`;
  const { bi, row } = contractKit(ar);
  const status: [string, string] =
    view.state === 'paid'
      ? ['مدفوعة', 'Paid']
      : view.state === 'cancelled'
        ? ['ملغاة', 'Cancelled']
        : ['بانتظار السداد', 'Awaiting payment'];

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
    document.title = `${view.invoiceNumber} — ${ar ? 'فاتورة' : 'Invoice'}`;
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
        <span>
          {ar ? 'فاتورة الصيانة ' : 'Maintenance invoice '}
          <bdi dir="ltr">{view.invoiceNumber}</bdi>
        </span>
        <button type="button" className="button button--quiet button--tiny" onClick={() => void print()}>
          {ar ? 'طباعة / حفظ PDF' : 'Print / save PDF'}
        </button>
      </div>
      <article
        id={id}
        className={`contract-doc maintenance-receipt__doc ${contractSerif.variable}`}
        dir={ar ? 'rtl' : 'ltr'}
        lang={locale}
        aria-label={view.invoiceNumber}
      >
        <div className="contract-doc__page-frame" aria-hidden="true" />
        <img className="contract-doc__watermark" src={BRAND_LOGO} alt="" aria-hidden="true" />
        <table className="contract-doc__frame">
          <thead>
            <tr>
              <td>
                <DocLetterhead
                  letterhead={{
                    nameAr: invoice.issuerAr,
                    nameEn: invoice.issuerEn,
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
                  <h1>{ar ? 'فاتورة صيانة' : 'Maintenance invoice'}</h1>
                  <p className="contract-doc__title-alt" lang={ar ? 'en' : 'ar'}>
                    {ar ? 'Maintenance invoice' : 'فاتورة صيانة'}
                  </p>
                  <div className="contract-doc__meta">
                    <div>
                      <span>{bi(['رقم الفاتورة', 'Invoice No.'])}</span>
                      <strong>{ltr(view.invoiceNumber)}</strong>
                    </div>
                    <div>
                      <span>{bi(['التاريخ', 'Date'])}</span>
                      <strong>{ltr(invoice.issuedOn)}</strong>
                    </div>
                    <div>
                      <span>{bi(['الحالة', 'Status'])}</span>
                      <strong>{ar ? status[0] : status[1]}</strong>
                    </div>
                  </div>
                  <span className="contract-doc__seal" aria-hidden="true">
                    <span>{status[0]}</span>
                    <small>{view.state === 'paid' ? 'PAID' : view.state === 'cancelled' ? 'VOID' : 'DUE'}</small>
                  </span>
                  <a
                    className="contract-doc__qr"
                    href={invoice.url}
                    rel="noreferrer"
                    aria-label={ar ? 'رمز فتح الفاتورة' : 'Invoice code'}
                  >
                    <span dangerouslySetInnerHTML={{ __html: invoice.qrSvg }} />
                    <small>
                      <span lang="ar">فتح الفاتورة</span>
                      <span lang="en">Open invoice</span>
                    </small>
                  </a>
                </div>
                <dl className="contract-doc__table">
                  {row(['المستأجر', 'Tenant'], <bdi>{invoice.tenantName}</bdi>)}
                  {row(['رقم الطلب', 'Request No.'], ltr(view.reference))}
                  {row(
                    ['العقار', 'Property'],
                    bi([
                      view.propertyNameAr || view.propertyNameEn || '',
                      view.propertyNameEn || view.propertyNameAr || '',
                    ]),
                  )}
                  {row(['الوحدة', 'Unit'], ltr(view.unitCode || ''))}
                  {row(['البيان', 'Description'], <bdi>{invoice.description}</bdi>, true)}
                  {row(['المبلغ قبل الضريبة', 'Subtotal'], ltr(money(invoice.subtotalMinor, view.currency)))}
                  {row(['الضريبة', 'Tax'], ltr(money(invoice.taxMinor, view.currency)))}
                  {row(['إجمالي الفاتورة', 'Invoice total'], ltr(money(view.totalMinor, view.currency)))}
                  {row(['المدفوع', 'Paid'], ltr(money(view.paidMinor ?? '0', view.currency)))}
                  {row(['المتبقي', 'Balance'], ltr(money(view.remainingMinor, view.currency)))}
                  {row(
                    ['آخر موعد للسداد', 'Payment deadline'],
                    view.expiresAt ? maintenanceTime(view.expiresAt, ar) : ltr(invoice.dueOn),
                  )}
                </dl>
              </td>
            </tr>
          </tbody>
        </table>
        <footer className="contract-doc__pagefoot">
          <span>
            فاتورة صيانة · Maintenance invoice · <bdi dir="ltr">{view.invoiceNumber}</bdi>
          </span>
          <span dir="ltr">BHD R</span>
        </footer>
      </article>
    </div>
  );
}

export function PublicMaintenancePayment({
  token,
  locale,
  initialInvoice,
}: {
  token: string;
  locale: 'ar' | 'en';
  initialInvoice: boolean;
}) {
  const ar = locale === 'ar';
  const [tab, setTab] = useState<'payment' | 'invoice'>(initialInvoice ? 'invoice' : 'payment');
  const [data, setData] = useState<PublicMaintenancePaymentData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const onView = useCallback((next: PublicMaintenancePaymentData) => setData(next), []);
  const other = ar ? 'en' : 'ar';
  return (
    <main className="public-maintenance-payment" dir={ar ? 'rtl' : 'ltr'}>
      <header className="public-maintenance-payment__head">
        <div>
          <strong dir="ltr">BHD R</strong>
          <h1>{ar ? 'فاتورة الصيانة والدفع الإلكتروني' : 'Maintenance invoice and online payment'}</h1>
        </div>
        <div className="public-maintenance-payment__tabs">
          <button
            type="button"
            className={`button button--tiny ${tab === 'payment' ? 'button--primary' : 'button--quiet'}`}
            aria-pressed={tab === 'payment'}
            onClick={() => setTab('payment')}
          >
            {data?.view.state === 'paid' ? (ar ? 'إيصال الاستلام' : 'Receipt') : ar ? 'الدفع' : 'Payment'}
          </button>
          <button
            type="button"
            className={`button button--tiny ${tab === 'invoice' ? 'button--primary' : 'button--quiet'}`}
            aria-pressed={tab === 'invoice'}
            onClick={() => setTab('invoice')}
          >
            {ar ? 'عرض الفاتورة' : 'View invoice'}
          </button>
          <a
            className="button button--quiet button--tiny"
            href={`/${other}/pay/${token}${tab === 'invoice' ? '?view=invoice' : ''}`}
          >
            {ar ? 'English' : 'العربية'}
          </a>
        </div>
      </header>
      <section className="public-maintenance-payment__body">
        <div hidden={tab !== 'payment' && !(loadError && !data)}>
          <PublicMaintenancePaymentDetails
            token={token}
            locale={locale}
            onView={onView}
            onError={setLoadError}
          />
        </div>
        {tab === 'invoice' ? (
          data ? (
            <PublicInvoiceDocument data={data} locale={locale} />
          ) : loadError ? null : (
            <p className="maintenance-payment__muted" role="status">
              {ar ? 'جارٍ تحميل الفاتورة…' : 'Loading invoice…'}
            </p>
          )
        ) : null}
      </section>
    </main>
  );
}
