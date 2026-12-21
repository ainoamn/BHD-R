'use client';

import { attachmentViews, humanizeCollectionNote } from '@/lib/collection-event';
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

/** Owner / property-management only — full dated trail of who did what on a booking or contract. */
export function ReservationActivityLog({
  rows,
  locale,
  title,
  viewerName,
}: {
  rows: ReservationActivityRow[];
  locale: string;
  title?: { ar: string; en: string };
  viewerName?: string | null;
}) {
  const ar = locale === 'ar';
  const events = buildReservationActivityLog(rows, ar);
  const heading = title ? (ar ? title.ar : title.en) : ar ? 'سجل المعاملة' : 'Transaction log';

  const printLog = () => {
    const printedAt = `${formatDate(new Date().toISOString(), ar)} · ${formatTime(new Date().toISOString(), ar)}`;
    const body = events
      .slice()
      .reverse()
      .map((event, index) => {
        const source = rows.find((row) => row.id === event.key);
        const note = humanizeCollectionNote(source?.note, ar) ?? event.detail ?? '—';
        const files = attachmentViews(source?.metadata.attachments)
          .map((file) => file.fileName)
          .join(ar ? '، ' : ', ');
        return `<tr><td>${index + 1}</td><td>${escapeHtml(event.title)}</td><td>${escapeHtml(formatDate(event.at, ar))}</td><td>${escapeHtml(formatTime(event.at, ar))}</td><td>${escapeHtml(event.by || (ar ? 'غير مسجّل' : 'Not recorded'))}</td><td>${escapeHtml(note)}</td><td>${escapeHtml(files || '—')}</td></tr>`;
      })
      .join('');
    const frame = window.open('', '_blank');
    if (!frame) return;
    const logoSrc = `${window.location.origin}/brand/bhd-official-symbol.svg`;
    frame.document
      .write(`<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${escapeHtml(heading)}</title>
      <style>body{font-family:Tahoma,Arial,sans-serif;margin:24px;color:#0f2433}.letterhead{display:flex;align-items:center;gap:16px;margin:0 0 14px}.letterhead img{width:132px;height:auto;flex:0 0 auto;print-color-adjust:exact;-webkit-print-color-adjust:exact}.letterhead div{flex:1;min-width:0}.letterhead p{margin:0;color:#174b70;font-weight:700}h1{margin:4px 0 0;padding:10px 14px;border:2px solid #0f766e;border-radius:10px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #c5d5cb;padding:7px;text-align:start}.print-meta{margin-top:16px;padding:10px;border:1.5px solid #7f97a8;border-radius:10px}</style>
      </head><body><header class="letterhead"><img src="${escapeHtml(logoSrc)}" alt="BHD" width="132" height="41"><div><p>BHD R · ${ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'}</p><h1>${escapeHtml(heading)}</h1></div></header><table><thead><tr><th>#</th><th>${ar ? 'الحدث' : 'Event'}</th><th>${ar ? 'التاريخ' : 'Date'}</th><th>${ar ? 'الوقت' : 'Time'}</th><th>${ar ? 'المدخل' : 'Entered by'}</th><th>${ar ? 'التفاصيل' : 'Details'}</th><th>${ar ? 'المرفقات' : 'Attachments'}</th></tr></thead><tbody>${body}</tbody></table>
      <p class="print-meta">${ar ? 'طبع بواسطة' : 'Printed by'}: ${escapeHtml(viewerName || '—')} · ${ar ? 'تاريخ ووقت الطباعة' : 'Printed at'}: ${escapeHtml(printedAt)}</p></body></html>`);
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
  };

  return (
    <section
      className="stay-timeline reservation-activity-log"
      aria-labelledby="reservation-activity-title"
    >
      <div className="reservation-activity-log__title">
        <h2 id="reservation-activity-title">{heading}</h2>
        <button
          type="button"
          className="button button--quiet"
          disabled={!events.length}
          onClick={printLog}
        >
          {ar ? 'طباعة السجل' : 'Print log'}
        </button>
      </div>
      <p className="muted reservation-activity-log__hint">
        {ar
          ? 'للمالك وإدارة العقار فقط — كل خطوة بتاريخها ووقتها ومن نفّذها.'
          : 'Owner / property management only — every step with date, time, and who acted.'}
      </p>
      {events.length ? (
        <>
          <h3 className="stay-timeline__log-title">{ar ? 'الأحدث أولاً' : 'Newest first'}</h3>
          <ol className="stay-timeline__log">
            {events.map((event) => {
              const source = rows.find((row) => row.id === event.key);
              const files = attachmentViews(source?.metadata.attachments);
              const note = humanizeCollectionNote(source?.note, ar);
              return (
                <li key={event.key} className="stay-timeline__event" data-tone={event.tone}>
                  <strong>{event.title}</strong>
                  <time dateTime={event.at}>
                    {ar ? 'التاريخ' : 'Date'}: {formatDate(event.at, ar)} · {ar ? 'الوقت' : 'Time'}:{' '}
                    {formatTime(event.at, ar)}
                  </time>
                  <span className="stay-timeline__by">
                    {ar ? 'المدخل:' : 'Entered by'} {event.by || (ar ? 'غير مسجّل' : 'Not recorded')}
                  </span>
                  {note || event.detail ? (
                    <p className="stay-timeline__detail">{note || event.detail}</p>
                  ) : null}
                  {files.length ? (
                    <p className="stay-timeline__detail">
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
        </>
      ) : (
        <p className="muted" role="status">
          {ar ? 'لا أحداث مسجّلة بعد لهذا الملف.' : 'No events recorded for this file yet.'}
        </p>
      )}
    </section>
  );
}
