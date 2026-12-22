'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { browserNextMutation, humanizeBrowserError } from '@/lib/api';
import { VoidRenewalDocsButton } from '@/components/void-renewal-docs-button';
import { DocFileThumb } from '@/components/doc-file-thumb';
import { FilePreviewDialog, type PreviewFile } from '@/components/file-preview';

type Requirement = {
  code: string;
  labelAr: string;
  labelEn: string;
  uploaded: boolean;
  fileName: string | null;
  uploadedAt?: string | null;
  approved?: boolean;
  approvedAt?: string | null;
  rejected?: boolean;
  rejectNote?: string | null;
};

function fileHref(contractId: string, code: string) {
  return `/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(code)}`;
}

function formatUploadedAt(iso: string | null | undefined, ar: boolean) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function RenewalDocsReviewPanel({
  contractId,
  requirements,
  locale,
}: {
  contractId: string;
  requirements: Requirement[];
  locale: string;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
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

  function patchRow(code: string, patch: Partial<Requirement>) {
    setRows((current) => current.map((row) => (row.code === code ? { ...row, ...patch } : row)));
  }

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
    try {
      const result = await browserNextMutation<{
        docsPendingAdminReview?: boolean;
      }>(
        `/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(code)}/approve`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      const nextRows = rows.map((row) =>
        row.code === code ? { ...row, approved: true, rejected: false, rejectNote: null } : row,
      );
      setRows(nextRows);
      if (result.docsPendingAdminReview === false) {
        setPreviewCode(null);
      } else {
        setPreviewCode(nextPreviewCode(code, nextRows));
      }
      router.refresh();
    } catch (caught) {
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusyCode(null);
    }
  }

  async function rejectDocument(code: string) {
    const note = window.prompt(
      ar
        ? 'اكتب سبب الرفض. سيُطلب من المستأجر إعادة رفع المستند.'
        : 'Enter the rejection reason. The tenant will be asked to upload the document again.',
      '',
    );
    if (note == null) return;
    if (note.trim().length < 3) {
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
    try {
      await browserNextMutation(
        `/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(code)}/reject`,
        { method: 'POST', body: JSON.stringify({ note: note.trim() }) },
      );
      const nextRows = rows.map((row) =>
        row.code === code
          ? { ...row, approved: false, rejected: true, rejectNote: note.trim() }
          : row,
      );
      setRows(nextRows);
      setPreviewCode(nextPreviewCode(code, nextRows));
      router.refresh();
    } catch (caught) {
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
          rejected: false,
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
    if (row.rejected) {
      return ar
        ? `مرفوض — بانتظار إعادة الرفع${row.rejectNote ? ` · ${row.rejectNote}` : ''}`
        : `Rejected — waiting for a new upload${row.rejectNote ? ` · ${row.rejectNote}` : ''}`;
    }
    if (row.approved) return ar ? 'معتمد' : 'Approved';
    return ar ? 'بانتظار المعاينة' : 'Awaiting preview';
  }

  function previewFile(row: Requirement): PreviewFile {
    const label = ar ? row.labelAr : row.labelEn;
    const cheque = row.code.startsWith('rent_cheque_');
    const uploadedAt = formatUploadedAt(row.uploadedAt, ar);
    return {
      href: fileHref(contractId, row.code),
      label,
      details: (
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
              <dd>{uploadedAt}</dd>
            </div>
          ) : null}
          <div>
            <dt>{ar ? 'حالة الاعتماد' : 'Approval'}</dt>
            <dd>{statusLabel(row)}</dd>
          </div>
        </dl>
      ),
      actions: (
        <>
          {uploadedRows.length > 1 ? (
            <>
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
            </>
          ) : null}
          {row.rejected ? (
            <span className="renewal-docs-review__rejected">{ar ? 'مرفوض' : 'Rejected'}</span>
          ) : row.approved ? (
            <span className="renewal-docs-review__approved">{ar ? 'معتمد' : 'Approved'}</span>
          ) : (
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
              onClick={() => void rejectDocument(row.code)}
            >
              {ar ? 'رفض المستند' : 'Reject document'}
            </button>
          )}
        </>
      ),
    };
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
                    {` · ${statusLabel(row)}`}
                  </span>
                </div>
                {row.uploaded ? (
                  <div className="renewal-docs-review__actions">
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
