'use client';

import { useEffect, useState } from 'react';
import { ModalPortal } from '@/components/modal-portal';
import { attachmentViews } from '@/lib/collection-event';
import {
  buildReservationActivityLog,
  type ReservationActivityRow,
} from '@/lib/lease-reservation-timeline';

function formatStamp(value: string, ar: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(ar ? 'ar-OM-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Muscat',
  }).format(date);
}

export function CollectionEventLog({
  locale,
  rows,
}: {
  locale: 'ar' | 'en';
  rows: ReservationActivityRow[];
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
    <ol className="accounting-drawer__trail collection-event-log">
      {events.map((event) => {
        const source = rows.find((row) => row.id === event.key);
        const files = attachmentViews(source?.metadata.attachments);
        return (
          <li key={event.key}>
            <strong>{event.title}</strong>
            <span>{formatStamp(event.at, ar)}</span>
            {event.by ? <span>{ar ? `المدخل: ${event.by}` : `Entered by ${event.by}`}</span> : null}
            {event.detail ? <em>{event.detail}</em> : null}
            {files.length ? (
              <span className="collection-event-log__files">
                {files.map((file) => (
                  <a key={file.id} href={file.url} target="_blank" rel="noreferrer">
                    {file.fileName}
                  </a>
                ))}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRows(null);
    setError(null);
    void fetch(`/api/owner/accounting/collection-log?kind=${kind}&id=${encodeURIComponent(id)}`, {
      credentials: 'include',
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          rows?: ReservationActivityRow[];
        } | null;
        if (!response.ok) throw new Error(ar ? 'تعذر تحميل السجل' : 'Could not load the log');
        setRows(payload?.rows ?? []);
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

  return (
    <>
      <button
        type="button"
        role="menuitem"
        className="accounting-act"
        onClick={() => setOpen(true)}
      >
        {ar ? 'سجل الأحداث' : 'Event log'}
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
              className="accounting-hub__modal-card accounting-collection-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={ar ? 'سجل الأحداث' : 'Event log'}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="accounting-hub__modal-head">
                <h2>{ar ? 'سجل الأحداث' : 'Event log'}</h2>
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setOpen(false)}
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </div>
              <p className="accounting-collection-dialog__meta">{title}</p>
              {error ? <p className="accounting-hub__muted">{error}</p> : null}
              {rows ? <CollectionEventLog locale={locale} rows={rows} /> : null}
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
