'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, CardContent } from '@bhd-r/ui';
import { browserNextMutation, humanizeBrowserError } from '@/lib/api';
import { noteForLocale } from '@/lib/note-translation';

type Requirement = {
  code: string;
  labelAr: string;
  labelEn: string;
  uploaded: boolean;
  fileName: string | null;
  uploadedAt: string | null;
  rejected?: boolean;
  rejectedAt?: string | null;
  rejectedByName?: string | null;
  rejectNote?: string | null;
  previousRejections?: Array<{
    rejectedAt: string;
    rejectedByName: string | null;
    rejectNote: string;
  }>;
};

function splitUploadLabel(label: string) {
  const open = label.indexOf(' (');
  const close = label.endsWith(')') ? label.length - 1 : -1;
  if (open > 0 && close > open) {
    return { title: label.slice(0, open).trim(), meta: label.slice(open + 2, close).trim() };
  }
  return { title: label, meta: null as string | null };
}

function formatStamp(iso: string | null | undefined, ar: boolean) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function ReadableNote({
  title,
  note,
  meta,
  locale,
  previous = false,
}: {
  title: string;
  note: string;
  meta?: string;
  locale: 'ar' | 'en';
  previous?: boolean;
}) {
  const text = noteForLocale(note, locale);
  if (!text) return null;
  return (
    <div className={`renewal-upload-note${previous ? ' renewal-upload-note--previous' : ''}`}>
      <strong>{title}</strong>
      {meta ? <span>{meta}</span> : null}
      <p dir="auto">{text}</p>
    </div>
  );
}

export function RenewalDocumentsPanel({
  contractId,
  requirements,
  locale,
  hideHeading = false,
}: {
  contractId: string;
  requirements: Requirement[];
  locale: string;
  /** When embedded in TenantRenewalWorkspace which already shows a section title. */
  hideHeading?: boolean;
}) {
  const ar = locale === 'ar';
  const noteLocale = ar ? 'ar' : 'en';
  const router = useRouter();
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const hasChequeSlots = requirements.some((row) => row.code.startsWith('rent_cheque_'));

  if (!requirements.length) return null;

  async function onUpload(code: string, file: File | null) {
    if (!file) return;
    setBusyCode(code);
    setError(null);
    setMessage(null);
    try {
      const body = new FormData();
      body.set('code', code);
      body.set('file', file);
      await browserNextMutation(
        `/api/tenant/contracts/${encodeURIComponent(contractId)}/renewal-documents`,
        {
          method: 'POST',
          body,
        },
      );
      setMessage(ar ? 'تم رفع المستند.' : 'Document uploaded.');
      router.refresh();
    } catch (caught) {
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusyCode(null);
    }
  }

  const documentRows = requirements.filter((row) => !row.code.startsWith('rent_cheque_'));
  const chequeRows = requirements.filter((row) => row.code.startsWith('rent_cheque_'));

  function renderGroup(
    title: string,
    hint: string,
    rows: Requirement[],
    kind: 'documents' | 'cheques',
  ) {
    if (!rows.length) return null;
    const uploaded = rows.filter((row) => row.uploaded && !row.rejected).length;
    return (
      <section className={`renewal-upload-group renewal-upload-group--${kind}`}>
        <header className="renewal-upload-group__head">
          <div>
            <h3>{title}</h3>
            <p>{hint}</p>
          </div>
          <span className={uploaded === rows.length ? 'is-complete' : undefined}>
            {uploaded}/{rows.length}
          </span>
        </header>
        <ul className="renewal-upload-list">
          {rows.map((row) => {
            const label = splitUploadLabel(ar ? row.labelAr : row.labelEn);
            const previous = row.previousRejections ?? [];
            return (
              <li
                key={row.code}
                className={
                  row.rejected ? 'is-rejected' : row.uploaded ? 'is-uploaded' : 'is-pending'
                }
              >
                <div>
                  <strong>{label.title}</strong>
                  <span>
                    {label.meta ? `${label.meta} · ` : ''}
                    {row.rejected
                      ? [
                          ar ? 'مرفوض — أعد الرفع' : 'Rejected — upload again',
                          formatStamp(row.rejectedAt, ar),
                          row.rejectedByName,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : row.uploaded
                        ? `${ar ? 'مرفوع' : 'Uploaded'}${row.fileName ? ` · ${row.fileName}` : ''}`
                        : ar
                          ? 'بانتظار الرفع'
                          : 'Waiting for upload'}
                  </span>
                  {row.rejected && row.rejectNote ? (
                    <ReadableNote
                      title={ar ? 'ملاحظة الرفض' : 'Rejection note'}
                      note={row.rejectNote}
                      locale={noteLocale}
                    />
                  ) : null}
                  {previous.map((item) => (
                    <ReadableNote
                      key={`${item.rejectedAt}-${item.rejectNote}`}
                      title={ar ? 'الملاحظات السابقة' : 'Previous notes'}
                      note={item.rejectNote}
                      meta={[formatStamp(item.rejectedAt, ar), item.rejectedByName]
                        .filter(Boolean)
                        .join(' · ')}
                      locale={noteLocale}
                      previous
                    />
                  ))}
                </div>
                {row.uploaded && !row.rejected ? (
                  <em>{ar ? 'تم' : 'Done'}</em>
                ) : (
                  <label
                    className={
                      row.rejected
                        ? 'button button--primary renewal-upload-action renewal-upload-action--retry'
                        : 'button button--secondary renewal-upload-action'
                    }
                  >
                    {busyCode === row.code
                      ? ar
                        ? 'جاري الرفع…'
                        : 'Uploading…'
                      : row.rejected
                        ? ar
                          ? 'إعادة الرفع الآن'
                          : 'Upload again now'
                        : ar
                          ? 'رفع الملف'
                          : 'Upload file'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      hidden
                      disabled={busyCode === row.code}
                      onChange={(event) => {
                        const file = event.target.files?.[0] ?? null;
                        event.target.value = '';
                        void onUpload(row.code, file);
                      }}
                    />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  const body = (
    <>
      {hideHeading ? null : <h2>{ar ? 'المرفقات المطلوبة' : 'Required attachments'}</h2>}
      {renderGroup(
        ar ? 'المستندات' : 'Documents',
        ar
          ? 'الهوية والمستندات الشخصية المطلوبة للتجديد.'
          : 'Identity and personal documents required for renewal.',
        documentRows,
        'documents',
      )}
      {renderGroup(
        ar ? 'شيكات الإيجار' : 'Rent cheques',
        ar
          ? 'صورة كل شيك إيجار حسب جدول الدفع.'
          : 'A photo of each rent cheque from the payment schedule.',
        chequeRows,
        'cheques',
      )}
      {error ? (
        <div className="notice notice--danger" role="alert">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="notice notice--info" role="status">
          {message}
        </div>
      ) : null}
      {!requirements.every((row) => row.uploaded) ? (
        <p className="muted" style={{ marginTop: '0.75rem' }}>
          {hasChequeSlots
            ? ar
              ? 'لا يمكن إرسال الملحق قبل رفع كل المستندات وصور الشيكات.'
              : 'The addendum cannot be submitted until every document and cheque photo is uploaded.'
            : ar
              ? 'يمكنك التوقيع بعد رفع المستندات، أو رفعها ثم التوقيع.'
              : 'You can sign after uploading, or upload then sign.'}
        </p>
      ) : (
        <p className="muted" style={{ marginTop: '0.75rem' }}>
          {ar ? 'اكتملت المستندات المطلوبة.' : 'All required documents are on file.'}
        </p>
      )}
      <Button type="button" className="button--quiet" onClick={() => router.refresh()}>
        {ar ? 'تحديث الحالة' : 'Refresh status'}
      </Button>
    </>
  );

  if (hideHeading)
    return <div className="renewal-documents-embed renewal-documents-panel">{body}</div>;

  return (
    <Card className="renewal-documents-panel">
      <CardContent>{body}</CardContent>
    </Card>
  );
}
