'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { browserNextMutation, humanizeBrowserError } from '@/lib/api';
import { VoidRenewalDocsButton } from '@/components/void-renewal-docs-button';
import { DocFileThumb } from '@/components/doc-file-thumb';
import { FilePreviewDialog, type PreviewFile } from '@/components/file-preview';
import { NoteTranslateBar } from '@/components/note-translate';
import { NOTE_TRANSLATE_MAX, noteForLocale } from '@/lib/note-translation';
import { StaffPhotoReplace } from '@/components/staff-photo-replace';

type Requirement = {
  code: string;
  labelAr: string;
  labelEn: string;
  uploaded: boolean;
  fileName: string | null;
  uploadedAt?: string | null;
  approved?: boolean;
  approvedAt?: string | null;
  approvedByName?: string | null;
  rejected?: boolean;
  rejectedAt?: string | null;
  rejectedByName?: string | null;
  rejectNote?: string | null;
  previousRejections?: Array<{
    rejectedAt: string;
    rejectedByName: string | null;
    rejectNote: string;
    fileName: string | null;
  }>;
};

function fileHref(contractId: string, code: string) {
  return `/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(code)}`;
}

function formatReviewStamp(iso: string | null | undefined, ar: boolean) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const locale = ar ? 'ar-OM' : 'en-GB';
  return {
    date: date.toLocaleDateString(locale, { timeZone: 'Asia/Muscat', dateStyle: 'medium' }),
    time: date.toLocaleTimeString(locale, { timeZone: 'Asia/Muscat', timeStyle: 'short' }),
    full: date.toLocaleString(locale, {
      timeZone: 'Asia/Muscat',
      dateStyle: 'medium',
      timeStyle: 'short',
    }),
  };
}

export function RenewalDocsReviewPanel({
  contractId,
  requirements,
  locale,
  viewerName,
  canReplacePhotos = false,
}: {
  contractId: string;
  requirements: Requirement[];
  locale: string;
  viewerName?: string;
  canReplacePhotos?: boolean;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [rejectCode, setRejectCode] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [extraLabel, setExtraLabel] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);
  const [rows, setRows] = useState(requirements);
  useEffect(() => {
    setRows(requirements);
  }, [requirements]);
  const documents = rows.filter((row) => !row.code.startsWith('rent_cheque_'));
  const cheques = rows.filter((row) => row.code.startsWith('rent_cheque_'));
  const uploadedRows = useMemo(() => rows.filter((row) => row.uploaded), [rows]);
  const previewIndex = uploadedRows.findIndex((row) => row.code === previewCode);
  const previewRow = previewIndex >= 0 ? uploadedRows[previewIndex] : null;
  const approvedCount = rows.filter((row) => row.approved).length;
  const actorName = viewerName?.trim() || null;

  function nextPreviewCode(afterCode: string, currentRows: Requirement[]) {
    const pending = currentRows.filter(
      (row) => row.uploaded && !row.approved && !row.rejected && row.code !== afterCode,
    );
    return pending[0]?.code ?? null;
  }

  async function approveDocument(code: string) {
    if (
      !window.confirm(
        ar
          ? 'هل أنت متأكد من رغبتك في اعتماد المستند؟'
          : 'Are you sure you want to approve this document?',
      )
    ) {
      return;
    }
    setBusyCode(code);
    setError(null);
    const previousRows = rows;
    const previousPreview = previewCode;
    const approvedAt = new Date().toISOString();
    const nextRows = rows.map((row) =>
      row.code === code
        ? {
            ...row,
            approved: true,
            approvedAt,
            approvedByName: actorName,
            rejected: false,
            rejectedAt: null,
            rejectedByName: null,
            rejectNote: null,
          }
        : row,
    );
    setRows(nextRows);
    setPreviewCode(nextPreviewCode(code, nextRows));
    try {
      const result = await browserNextMutation<{
        docsPendingAdminReview?: boolean;
      }>(
        `/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(code)}/approve`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      if (result.docsPendingAdminReview === false) {
        setPreviewCode(null);
      }
      router.refresh();
    } catch (caught) {
      setRows(previousRows);
      setPreviewCode(previousPreview);
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusyCode(null);
    }
  }

  function openReject(code: string) {
    setPreviewCode(null);
    setRejectCode(code);
    setRejectNote('');
    setError(null);
  }

  async function rejectDocument() {
    const code = rejectCode;
    if (!code) return;
    const note = rejectNote.trim();
    if (note.length < 3) {
      setError(ar ? 'سبب الرفض مطلوب.' : 'A rejection reason is required.');
      return;
    }
    if (
      !window.confirm(
        ar
          ? 'هل أنت متأكد من رغبتك في رفض المستند وطلب إعادة رفعه؟'
          : 'Are you sure you want to reject this document and ask for a new upload?',
      )
    ) {
      return;
    }
    setBusyCode(code);
    setError(null);
    const previousRows = rows;
    const rejectedAt = new Date().toISOString();
    const nextRows = rows.map((row) =>
      row.code === code
        ? {
            ...row,
            approved: false,
            approvedAt: null,
            approvedByName: null,
            rejected: true,
            rejectedAt,
            rejectedByName: actorName,
            rejectNote: note,
          }
        : row,
    );
    setRows(nextRows);
    setRejectCode(null);
    setPreviewCode(code);
    try {
      await browserNextMutation(
        `/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(code)}/reject`,
        { method: 'POST', body: JSON.stringify({ note }) },
      );
      router.refresh();
    } catch (caught) {
      setRows(previousRows);
      setRejectCode(code);
      setRejectNote(note);
      setPreviewCode(null);
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusyCode(null);
    }
  }

  async function requestExtraDocument() {
    const label = extraLabel.trim();
    if (label.length < 2) {
      setError(ar ? 'اكتب اسم المستند الإضافي.' : 'Enter the extra document name.');
      return;
    }
    setRequestBusy(true);
    setError(null);
    try {
      const result = await browserNextMutation<{
        code: string;
        labelAr: string;
        labelEn: string;
      }>(`/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/request`, {
        method: 'POST',
        body: JSON.stringify({ labelAr: label, labelEn: label }),
      });
      setRows((current) => [
        ...current,
        {
          code: result.code,
          labelAr: result.labelAr,
          labelEn: result.labelEn,
          uploaded: false,
          fileName: null,
          uploadedAt: null,
          approved: false,
          approvedAt: null,
          approvedByName: null,
          rejected: false,
          rejectedAt: null,
          rejectedByName: null,
          rejectNote: null,
        },
      ]);
      setExtraLabel('');
      router.refresh();
    } catch (caught) {
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setRequestBusy(false);
    }
  }

  function statusLabel(row: Requirement) {
    if (!row.uploaded) return ar ? 'بانتظار رفع المستأجر' : 'Waiting for tenant upload';
    if (row.rejected) return ar ? 'مرفوض' : 'Rejected';
    if (row.approved) return ar ? 'معتمد' : 'Approved';
    return ar ? 'بانتظار المعاينة' : 'Awaiting preview';
  }

  function statusTone(row: Requirement) {
    if (row.rejected) return 'is-rejected';
    if (row.approved) return 'is-approved';
    if (row.uploaded) return 'is-pending';
    return 'is-missing';
  }

  function statusBanner(row: Requirement) {
    const stamp = formatReviewStamp(row.rejected ? row.rejectedAt : row.approvedAt, ar);
    return (
      <div className={`renewal-docs-review__status ${statusTone(row)}`} role="status">
        <strong>{statusLabel(row)}</strong>
        {row.rejected ? (
          <dl>
            <div>
              <dt>{ar ? 'تاريخ الرفض' : 'Rejected on'}</dt>
              <dd>{stamp?.date || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
            </div>
            <div>
              <dt>{ar ? 'الوقت' : 'Time'}</dt>
              <dd>{stamp?.time || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
            </div>
            <div>
              <dt>{ar ? 'بواسطة' : 'By'}</dt>
              <dd>{row.rejectedByName || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
            </div>
            {row.rejectNote ? (
              <div>
                <dt>{ar ? 'السبب' : 'Reason'}</dt>
                <dd dir="auto">{noteForLocale(row.rejectNote, ar ? 'ar' : 'en')}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        {row.previousRejections?.length ? (
          <div className="renewal-docs-review__previous">
            <strong>{ar ? 'ملاحظات الرفض السابقة' : 'Previous rejection notes'}</strong>
            {row.previousRejections.map((item) => {
              const previousStamp = formatReviewStamp(item.rejectedAt, ar);
              return (
                <dl key={`${item.rejectedAt}-${item.rejectNote}`}>
                  <div>
                    <dt>{ar ? 'تاريخ الرفض' : 'Rejected on'}</dt>
                    <dd>{previousStamp?.date || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'الوقت' : 'Time'}</dt>
                    <dd>{previousStamp?.time || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'بواسطة' : 'By'}</dt>
                    <dd>{item.rejectedByName || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'السبب' : 'Reason'}</dt>
                    <dd dir="auto">{noteForLocale(item.rejectNote, ar ? 'ar' : 'en')}</dd>
                  </div>
                </dl>
              );
            })}
          </div>
        ) : null}
        {row.approved ? (
          <dl>
            <div>
              <dt>{ar ? 'تاريخ الاعتماد' : 'Approved on'}</dt>
              <dd>{stamp?.date || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
            </div>
            <div>
              <dt>{ar ? 'الوقت' : 'Time'}</dt>
              <dd>{stamp?.time || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
            </div>
            <div>
              <dt>{ar ? 'بواسطة' : 'By'}</dt>
              <dd>{row.approvedByName || (ar ? 'غير مسجّل' : 'Not recorded')}</dd>
            </div>
          </dl>
        ) : null}
      </div>
    );
  }

  function previewFile(row: Requirement): PreviewFile {
    const label = ar ? row.labelAr : row.labelEn;
    const cheque = row.code.startsWith('rent_cheque_');
    const uploadedAt = formatReviewStamp(row.uploadedAt, ar);
    return {
      href: fileHref(contractId, row.code),
      label,
      details: (
        <>
          {statusBanner(row)}
          <dl className="lrw__cheque-facts">
            <div>
              <dt>{ar ? 'نوع المستند' : 'Document type'}</dt>
              <dd>{label}</dd>
            </div>
            <div>
              <dt>{ar ? 'المجموعة' : 'Group'}</dt>
              <dd>
                {cheque
                  ? ar
                    ? 'صورة شيك الإيجار'
                    : 'Rent cheque photo'
                  : ar
                    ? 'مستند التجديد'
                    : 'Renewal document'}
              </dd>
            </div>
            <div>
              <dt>{ar ? 'اسم الملف' : 'File name'}</dt>
              <dd dir="auto">{row.fileName || (ar ? 'غير معروف' : 'Unknown')}</dd>
            </div>
            {uploadedAt ? (
              <div>
                <dt>{ar ? 'تاريخ الرفع' : 'Uploaded at'}</dt>
                <dd>{uploadedAt.full}</dd>
              </div>
            ) : null}
          </dl>
        </>
      ),
      actions: (
        <>
          {uploadedRows.length > 1 ? (
            <div className="file-preview__group" role="group" aria-label={ar ? 'التنقل بين المستندات' : 'Document navigation'}>
              <button
                type="button"
                className="file-preview__button"
                disabled={previewIndex <= 0}
                onClick={() => setPreviewCode(uploadedRows[previewIndex - 1]?.code ?? null)}
              >
                {ar ? 'السابق' : 'Previous'}
              </button>
              <button
                type="button"
                className="file-preview__button"
                disabled={previewIndex < 0 || previewIndex >= uploadedRows.length - 1}
                onClick={() => setPreviewCode(uploadedRows[previewIndex + 1]?.code ?? null)}
              >
                {ar ? 'التالي' : 'Next'}
              </button>
            </div>
          ) : null}
          {row.rejected ? null : (
            <div className="file-preview__group" role="group" aria-label={ar ? 'قرار المستند' : 'Document decision'}>
              {row.rejected || row.approved ? null : (
                <button
                  type="button"
                  className="file-preview__button renewal-docs-review__approve"
                  disabled={busyCode === row.code}
                  onClick={() => void approveDocument(row.code)}
                >
                  {busyCode === row.code
                    ? ar
                      ? 'جاري الاعتماد…'
                      : 'Approving…'
                    : ar
                      ? 'اعتماد هذا المستند'
                      : 'Approve this document'}
                </button>
              )}
              {row.rejected ? null : (
                <button
                  type="button"
                  className="file-preview__button renewal-docs-review__reject"
                  disabled={busyCode === row.code}
                  onClick={() => openReject(row.code)}
                >
                  {ar ? 'رفض المستند' : 'Reject document'}
                </button>
              )}
              {canReplacePhotos ? (
                <StaffPhotoReplace
                  ar={ar}
                  href={fileHref(contractId, row.code)}
                  uploadPath={`/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(row.code)}`}
                  fileName={row.fileName}
                  disabled={busyCode === row.code}
                  onReplaced={() => {
                    setPreviewCode(null);
                    router.refresh();
                  }}
                />
              ) : null}
            </div>
          )}
        </>
      ),
    };
  }

  function rowMeta(row: Requirement) {
    const stamp = formatReviewStamp(row.rejected ? row.rejectedAt : row.approvedAt, ar);
    if (row.rejected) {
      return [
        stamp?.full,
        row.rejectedByName ? `${ar ? 'بواسطة' : 'By'} ${row.rejectedByName}` : null,
        row.rejectNote ? noteForLocale(row.rejectNote, ar ? 'ar' : 'en') : null,
      ]
        .filter(Boolean)
        .join(' · ');
    }
    if (row.approved) {
      return [
        stamp?.full,
        row.approvedByName ? `${ar ? 'بواسطة' : 'By'} ${row.approvedByName}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
    }
    const previous = row.previousRejections?.[0];
    if (previous) {
      const previousStamp = formatReviewStamp(previous.rejectedAt, ar);
      return [
        ar ? 'رُفض سابقاً' : 'Previously rejected',
        previousStamp?.full,
        previous.rejectedByName ? `${ar ? 'بواسطة' : 'By'} ${previous.rejectedByName}` : null,
        noteForLocale(previous.rejectNote, ar ? 'ar' : 'en'),
      ]
        .filter(Boolean)
        .join(' · ');
    }
    return row.fileName || (ar ? 'غير مرفق' : 'Missing');
  }

  function renderGroup(title: string, groupRows: Requirement[]) {
    if (!groupRows.length) return null;
    return (
      <section className="renewal-upload-group">
        <header className="renewal-upload-group__head">
          <div>
            <h3>{title}</h3>
          </div>
          <span>
            {groupRows.filter((row) => row.approved).length}/{groupRows.length}
          </span>
        </header>
        <ul className="renewal-upload-list">
          {groupRows.map((row) => {
            const label = ar ? row.labelAr : row.labelEn;
            return (
              <li
                key={row.code}
                className={
                  row.rejected
                    ? 'is-rejected'
                    : row.uploaded
                      ? `is-uploaded${row.approved ? ' is-approved' : ''}`
                      : undefined
                }
              >
                <div>
                  <strong>{label}</strong>
                  <span>
                    {row.fileName || (ar ? 'غير مرفق' : 'Missing')}
                    {rowMeta(row) && (row.approved || row.rejected || row.previousRejections?.length)
                      ? ` · ${rowMeta(row)}`
                      : ''}
                  </span>
                </div>
                {row.uploaded ? (
                  <div className="renewal-docs-review__actions">
                    <em className={`renewal-docs-review__badge ${statusTone(row)}`}>
                      {statusLabel(row)}
                    </em>
                    <DocFileThumb
                      href={fileHref(contractId, row.code)}
                      label={ar ? `معاينة ${label}` : `Preview ${label}`}
                      onOpen={() => setPreviewCode(row.code)}
                    />
                    <button
                      type="button"
                      className="button button--secondary"
                      onClick={() => setPreviewCode(row.code)}
                    >
                      {ar ? 'معاينة' : 'Preview'}
                    </button>
                    {canReplacePhotos ? (
                      <StaffPhotoReplace
                        ar={ar}
                        href={fileHref(contractId, row.code)}
                        uploadPath={`/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(row.code)}`}
                        fileName={row.fileName}
                        disabled={busyCode === row.code}
                        onReplaced={() => router.refresh()}
                      />
                    ) : null}
                  </div>
                ) : (
                  <em>{ar ? 'ناقص' : 'Missing'}</em>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );
  }

  return (
    <div
      className="renewal-docs-review"
      style={{ display: 'grid', gap: '0.75rem', marginTop: '0.85rem' }}
    >
      <p>
        {ar
          ? `عاين كل مستند ثم اعتمده أو ارفضه من داخل شاشة العرض. المعتمد الآن ${approvedCount} من ${rows.length}. بعد اعتماد الكل ينتقل طلب مطابقة الشيك واستلامه إلى المحاسب.`
          : `Preview each document, then approve or reject it inside the preview. ${approvedCount} of ${rows.length} approved. After every attachment is approved, cheque matching and receipt move to the accountant.`}
      </p>
      {renderGroup(ar ? 'المستندات' : 'Documents', documents)}
      {renderGroup(ar ? 'صور شيكات الإيجار' : 'Rent cheque photos', cheques)}
      <form
        className="renewal-docs-review__request"
        onSubmit={(event) => {
          event.preventDefault();
          void requestExtraDocument();
        }}
      >
        <label>
          <span>{ar ? 'طلب مستند إضافي' : 'Request an extra document'}</span>
          <input
            value={extraLabel}
            onChange={(event) => setExtraLabel(event.target.value)}
            placeholder={ar ? 'مثال: شهادة راتب محدّثة' : 'Example: updated salary certificate'}
            maxLength={120}
          />
        </label>
        <button type="submit" className="button button--secondary" disabled={requestBusy}>
          {requestBusy
            ? ar
              ? 'جاري الطلب…'
              : 'Requesting…'
            : ar
              ? 'طلب من المستأجر'
              : 'Ask the tenant'}
        </button>
      </form>
      {error ? (
        <div className="notice notice--danger" role="alert">
          {error}
        </div>
      ) : null}
      {rejectCode ? (
        <div
          className="renewal-docs-review__reject-note"
          role="dialog"
          aria-modal="true"
          aria-label={ar ? 'سبب رفض المستند' : 'Document rejection reason'}
          style={{
            border: '1px solid #9f1239',
            background: '#fff1f2',
            borderRadius: '12px',
            padding: '0.9rem 1rem',
            display: 'grid',
            gap: '0.55rem',
          }}
        >
          <strong>{ar ? 'سبب رفض المستند' : 'Document rejection reason'}</strong>
          <p className="muted" style={{ margin: 0 }}>
            {ar
              ? 'اكتب سبب الرفض. بعد التأكيد يُطلب من المستأجر إعادة رفع المستند.'
              : 'Write the rejection reason. After confirmation the tenant is asked to upload the document again.'}
          </p>
          <textarea
            rows={4}
            maxLength={NOTE_TRANSLATE_MAX}
            value={rejectNote}
            disabled={Boolean(busyCode)}
            onChange={(event) => setRejectNote(event.target.value)}
            placeholder={
              ar ? 'مثال: الصورة غير واضحة أو المستند منتهٍ' : 'e.g. The photo is unclear or the document has expired'
            }
            style={{
              width: '100%',
              minHeight: '6.5rem',
              border: '1px solid #fda4af',
              borderRadius: '8px',
              padding: '0.65rem 0.75rem',
              font: 'inherit',
            }}
          />
          <NoteTranslateBar
            value={rejectNote}
            onChange={setRejectNote}
            locale={ar ? 'ar' : 'en'}
            max={NOTE_TRANSLATE_MAX}
            disabled={Boolean(busyCode)}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button
              type="button"
              className="button"
              style={{ background: '#9f1239', borderColor: '#9f1239', color: '#fff' }}
              disabled={Boolean(busyCode)}
              onClick={() => void rejectDocument()}
            >
              {busyCode === rejectCode
                ? ar
                  ? 'جاري الرفض…'
                  : 'Rejecting…'
                : ar
                  ? 'رفض المستند'
                  : 'Reject document'}
            </button>
            <button
              type="button"
              className="button button--quiet"
              disabled={Boolean(busyCode)}
              onClick={() => {
                setRejectCode(null);
                setRejectNote('');
              }}
            >
              {ar ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </div>
      ) : null}
      <VoidRenewalDocsButton contractId={contractId} locale={locale} />
      {previewRow ? (
        <FilePreviewDialog
          file={previewFile(previewRow)}
          ar={ar}
          onClose={() => setPreviewCode(null)}
        />
      ) : null}
    </div>
  );
}
