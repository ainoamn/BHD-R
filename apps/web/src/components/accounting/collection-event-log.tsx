'use client';

import { useEffect, useState } from 'react';
import { AccountingSerialFields } from '@/components/accounting/accounting-serial-fields';
import { ModalPortal } from '@/components/modal-portal';
import { accountingChequeStatusLabel } from '@/lib/accounting-i18n';
import {
  attachmentViews,
  humanizeCollectionNote,
  type CollectionLogRecord,
} from '@/lib/collection-event';
import { formatMoney } from '@/lib/format';
import {
  buildReservationActivityLog,
  type ReservationActivityRow,
} from '@/lib/lease-reservation-timeline';

function formatDate(value: string, ar: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(ar ? 'ar-OM-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Muscat',
  }).format(date);
}

function formatTime(value: string, ar: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(ar ? 'ar-OM-u-nu-latn' : 'en-GB', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Muscat',
  }).format(date);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function recordFacts(record: CollectionLogRecord | null, ar: boolean): Array<[string, string]> {
  if (!record) return [];
  const facts: Array<[string, string]> = [];
  facts.push([
    record.kind === 'cheque'
      ? ar
        ? 'رقم الشيك'
        : 'Cheque'
      : record.kind === 'invoice'
        ? ar
          ? 'رقم الفاتورة'
          : 'Invoice'
        : ar
          ? 'رقم العقد'
          : 'Contract',
    record.reference,
  ]);
  if (record.contractRef && record.kind !== 'contract') {
    facts.push([ar ? 'العقد' : 'Contract', record.contractRef]);
  }
  if (record.partyName) facts.push([ar ? 'المستأجر' : 'Tenant', record.partyName]);
  if (record.propertyName || record.unitCode) {
    facts.push([
      ar ? 'العقار والوحدة' : 'Property and unit',
      [record.propertyName, record.unitCode].filter(Boolean).join(' · '),
    ]);
  }
  if (record.bankName && record.bankName !== '—')
    facts.push([ar ? 'البنك' : 'Bank', record.bankName]);
  if (record.amountMinor && record.currency) {
    facts.push([
      ar ? 'المبلغ' : 'Amount',
      formatMoney(record.amountMinor, record.currency, ar ? 'ar' : 'en'),
    ]);
  }
  if (record.dueOn) facts.push([ar ? 'الاستحقاق' : 'Due', record.dueOn]);
  if (record.receivedOn) facts.push([ar ? 'تاريخ الاستلام' : 'Received on', record.receivedOn]);
  if (record.status) {
    const invoiceStatus: Record<string, string> = ar
      ? {
          paid: 'مسددة',
          issued: 'صادرة',
          partially_paid: 'مسددة جزئياً',
          overdue: 'متأخرة',
          draft: 'مسودة',
          void: 'ملغاة',
        }
      : {
          paid: 'Paid',
          issued: 'Issued',
          partially_paid: 'Partly paid',
          overdue: 'Overdue',
          draft: 'Draft',
          void: 'Void',
        };
    const status =
      record.kind === 'cheque'
        ? accountingChequeStatusLabel(record.status, ar ? 'ar' : 'en')
        : (invoiceStatus[record.status] ?? record.status);
    facts.push([ar ? 'الحالة' : 'Status', status]);
  }
  return facts;
}

function eventNote(
  row: ReservationActivityRow | undefined,
  ar: boolean,
  recordReference?: string,
): string | null {
  if (!row) return null;
  const note = humanizeCollectionNote(row.note, ar);
  const subject = typeof row.metadata.subject === 'string' ? row.metadata.subject.trim() : '';
  const redundant =
    Boolean(recordReference) &&
    (subject === recordReference ||
      subject === `شيك ${recordReference}` ||
      subject === `فاتورة ${recordReference}`);
  return [note, redundant ? null : subject || null].filter(Boolean).join(' · ') || null;
}

export function CollectionEventLog({
  locale,
  rows,
  recordReference,
}: {
  locale: 'ar' | 'en';
  rows: ReservationActivityRow[];
  recordReference?: string;
}) {
  const ar = locale === 'ar';
  const events = buildReservationActivityLog(rows, ar);
  if (!events.length) {
    return (
      <p className="accounting-hub__muted">
        {ar ? 'لا أحداث مسجّلة بعد.' : 'No events recorded yet.'}
      </p>
    );
  }
  return (
    <ol className="collection-event-log">
      {events.map((event, index) => {
        const source = rows.find((row) => row.id === event.key);
        const files = attachmentViews(source?.metadata.attachments);
        const detail = eventNote(source, ar, recordReference);
        return (
          <li key={event.key} className="collection-event-log__item">
            <div className="collection-event-log__item-head">
              <span className="collection-event-log__index">{events.length - index}</span>
              <strong>{event.title}</strong>
            </div>
            <dl className="collection-event-log__facts">
              <div>
                <dt>{ar ? 'التاريخ' : 'Date'}</dt>
                <dd>{formatDate(event.at, ar)}</dd>
              </div>
              <div>
                <dt>{ar ? 'الوقت' : 'Time'}</dt>
                <dd>{formatTime(event.at, ar)}</dd>
              </div>
              <div>
                <dt>{ar ? 'المدخل' : 'Entered by'}</dt>
                <dd>{event.by || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
              </div>
            </dl>
            {detail ? <p className="collection-event-log__detail">{detail}</p> : null}
            {files.length ? (
              <p className="collection-event-log__files">
                {files.map((file) => (
                  <a key={file.id} href={file.url} target="_blank" rel="noreferrer">
                    {file.fileName}
                  </a>
                ))}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function printEventLog(input: {
  ar: boolean;
  title: string;
  record: CollectionLogRecord | null;
  rows: ReservationActivityRow[];
  viewerName: string | null;
}) {
  const facts = recordFacts(input.record, input.ar);
  const events = buildReservationActivityLog(input.rows, input.ar).slice().reverse();
  const printedAt = `${formatDate(new Date().toISOString(), input.ar)} · ${formatTime(new Date().toISOString(), input.ar)}`;
  const rowsHtml = events
    .map((event, index) => {
      const source = input.rows.find((row) => row.id === event.key);
      const files = attachmentViews(source?.metadata.attachments)
        .map((file) => file.fileName)
        .join(input.ar ? '، ' : ', ');
      const detail = eventNote(source, input.ar, input.record?.reference) ?? '—';
      return `<tr>
        <td>${index + 1}</td>
        <td>${escapeHtml(event.title)}</td>
        <td>${escapeHtml(formatDate(event.at, input.ar))}</td>
        <td>${escapeHtml(formatTime(event.at, input.ar))}</td>
        <td>${escapeHtml(event.by || (input.ar ? 'غير مسجّل' : 'Not recorded'))}</td>
        <td>${escapeHtml(detail)}</td>
        <td>${escapeHtml(files || '—')}</td>
      </tr>`;
    })
    .join('');
  const factsHtml = facts
    .map(
      ([label, value]) =>
        `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`,
    )
    .join('');
  const logoSrc = `${window.location.origin}/brand/bhd-official-symbol.svg`;
  const html = `<!doctype html><html lang="${input.ar ? 'ar' : 'en'}" dir="${input.ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${escapeHtml(input.title)}</title>
    <style>
      body{font-family:Tahoma,Arial,sans-serif;color:#0f2433;margin:24px}
      .letterhead{display:flex;align-items:center;gap:16px;margin:0 0 14px}
      .letterhead img{width:132px;height:auto;flex:0 0 auto;print-color-adjust:exact;-webkit-print-color-adjust:exact}
      .letterhead div{flex:1;min-width:0}
      .letterhead p{margin:0;color:#174b70;font-weight:700}
      h1{margin:4px 0 0;padding:10px 14px;border:2px solid #0f766e;border-radius:10px;font-size:22px}
      .facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 16px;padding:12px;border:1.5px solid #7f97a8;border-radius:10px}
      .facts span{display:block;color:#4b635c;font-size:12px}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #c5d5cb;padding:7px 8px;text-align:start;vertical-align:top;font-size:13px}
      th{background:#f4f8f8}
      .print-meta{margin-top:16px;padding:10px 12px;border:1.5px solid #7f97a8;border-radius:10px}
    </style></head><body>
    <header class="letterhead">
      <img src="${escapeHtml(logoSrc)}" alt="BHD" width="132" height="41">
      <div>
        <p>BHD R · ${input.ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'}</p>
        <h1>${escapeHtml(input.title)}</h1>
      </div>
    </header>
    <section class="facts">${factsHtml}</section>
    <table><thead><tr>
      <th>#</th><th>${input.ar ? 'الحدث' : 'Event'}</th><th>${input.ar ? 'التاريخ' : 'Date'}</th><th>${input.ar ? 'الوقت' : 'Time'}</th>
      <th>${input.ar ? 'المدخل' : 'Entered by'}</th><th>${input.ar ? 'التفاصيل' : 'Details'}</th><th>${input.ar ? 'المرفقات' : 'Attachments'}</th>
    </tr></thead><tbody>${rowsHtml}</tbody></table>
    <p class="print-meta">${input.ar ? 'طبع بواسطة' : 'Printed by'}: ${escapeHtml(input.viewerName || '—')} · ${input.ar ? 'تاريخ ووقت الطباعة' : 'Printed at'}: ${escapeHtml(printedAt)}</p>
    </body></html>`;
  const frame = window.open('', '_blank');
  if (!frame) return;
  frame.document.write(html);
  frame.document.close();
  const logo = frame.document.querySelector('img');
  let printed = false;
  const launch = () => {
    if (printed) return;
    printed = true;
    frame.focus();
    frame.print();
  };
  if (logo && !(logo.complete && logo.naturalWidth > 0)) {
    logo.addEventListener('load', launch, { once: true });
    logo.addEventListener('error', launch, { once: true });
    window.setTimeout(launch, 1500);
  } else {
    launch();
  }
}

export function CollectionEventLogButton({
  locale,
  kind,
  id,
  title,
}: {
  locale: 'ar' | 'en';
  kind: 'invoice' | 'cheque' | 'contract';
  id: string;
  title: string;
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ReservationActivityRow[] | null>(null);
  const [record, setRecord] = useState<CollectionLogRecord | null>(null);
  const [viewerName, setViewerName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRows(null);
    setRecord(null);
    setError(null);
    void fetch(`/api/owner/accounting/collection-log?kind=${kind}&id=${encodeURIComponent(id)}`, {
      credentials: 'include',
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          rows?: ReservationActivityRow[];
          record?: CollectionLogRecord | null;
          viewerName?: string | null;
        } | null;
        if (!response.ok) throw new Error(ar ? 'تعذر تحميل السجل' : 'Could not load the log');
        setRows(payload?.rows ?? []);
        setRecord(payload?.record ?? null);
        setViewerName(payload?.viewerName ?? null);
      })
      .catch((reason: unknown) => {
        setError(
          reason instanceof Error
            ? reason.message
            : ar
              ? 'تعذر تحميل السجل'
              : 'Could not load the log',
        );
      });
  }, [open, kind, id, ar]);

  const facts = recordFacts(record, ar);
  const heading = ar ? 'سجل الأحداث' : 'Event log';

  return (
    <>
      <button
        type="button"
        role="menuitem"
        className="accounting-act"
        onClick={() => setOpen(true)}
      >
        {heading}
      </button>
      {open ? (
        <ModalPortal onClose={() => setOpen(false)}>
          <div
            className="accounting-hub__modal"
            role="presentation"
            style={{ zIndex: 1400 }}
            onClick={() => setOpen(false)}
          >
            <div
              className="accounting-hub__modal-card accounting-collection-dialog collection-event-dialog accounting-doc-modal"
              role="dialog"
              aria-modal="true"
              aria-label={heading}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="collection-event-dialog__title">
                <h2>{heading}</h2>
                <div className="collection-event-dialog__actions">
                  <button
                    type="button"
                    className="button button--quiet"
                    disabled={!rows?.length}
                    onClick={() =>
                      printEventLog({
                        ar,
                        title: `${heading} · ${record?.reference || title}`,
                        record,
                        rows: rows ?? [],
                        viewerName,
                      })
                    }
                  >
                    {ar ? 'طباعة السجل' : 'Print log'}
                  </button>
                  <button
                    type="button"
                    className="button button--quiet"
                    onClick={() => setOpen(false)}
                  >
                    {ar ? 'إغلاق' : 'Close'}
                  </button>
                </div>
              </div>
              <AccountingSerialFields
                locale={locale}
                serial={record?.journalReference || '—'}
                documentNumber={record?.documentNumber || record?.reference || title}
              />
              <section className="collection-event-dialog__record">
                <h3>{ar ? 'بيانات المعاملة' : 'Transaction details'}</h3>
                {facts.length ? (
                  <dl>
                    {facts.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p>{title}</p>
                )}
              </section>
              {error ? <p className="accounting-hub__muted">{error}</p> : null}
              {rows ? (
                <CollectionEventLog
                  locale={locale}
                  rows={rows}
                  recordReference={record?.reference || title}
                />
              ) : null}
              {!rows && !error ? (
                <p className="accounting-hub__muted">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p>
              ) : null}
            </div>
          </div>
        </ModalPortal>
      ) : null}
    </>
  );
}
