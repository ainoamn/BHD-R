'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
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
  const [approvedCodes, setApprovedCodes] = useState<string[]>(() =>
    requirements.filter((row) => row.approved).map((row) => row.code),
  );
  const documents = requirements.filter((row) => !row.code.startsWith('rent_cheque_'));
  const cheques = requirements.filter((row) => row.code.startsWith('rent_cheque_'));
  const uploadedRows = useMemo(() => requirements.filter((row) => row.uploaded), [requirements]);
  const previewIndex = uploadedRows.findIndex((row) => row.code === previewCode);
  const previewRow = previewIndex >= 0 ? uploadedRows[previewIndex] : null;
  const approvedCount = uploadedRows.filter((row) => approvedCodes.includes(row.code)).length;

  function isApproved(code: string) {
    return approvedCodes.includes(code);
  }

  async function approveDocument(code: string) {
    const remaining = uploadedRows.filter(
      (row) => row.code !== code && !approvedCodes.includes(row.code),
    ).length;
    if (
      remaining === 0 &&
      !window.confirm(
        ar
          ? 'اعتماد هذا المستند وإرسال شيكات الإيجار للمحاسب للمطابقة والاستلام؟'
          : 'Approve this document and send the rent cheques to the accountant for matching and receipt?',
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
      setApprovedCodes((current) => (current.includes(code) ? current : [...current, code]));
      if (result.docsPendingAdminReview === false) {
        setPreviewCode(null);
      } else {
        const next = uploadedRows.find(
          (row) => row.code !== code && !approvedCodes.includes(row.code),
        );
        if (previewCode === code && next) setPreviewCode(next.code);
      }
      router.refresh();
    } catch (caught) {
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusyCode(null);
    }
  }

  function previewFile(row: Requirement): PreviewFile {
    const label = ar ? row.labelAr : row.labelEn;
    const cheque = row.code.startsWith('rent_cheque_');
    const uploadedAt = formatUploadedAt(row.uploadedAt, ar);
    const approved = isApproved(row.code);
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
            <dd>
              {approved
                ? ar
                  ? 'معتمد'
                  : 'Approved'
                : ar
                  ? 'بانتظار الاعتماد'
                  : 'Awaiting approval'}
            </dd>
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
          {approved ? (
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
        </>
      ),
    };
  }

  function renderGroup(title: string, rows: Requirement[]) {
    if (!rows.length) return null;
    return (
      <section className="renewal-upload-group">
        <header className="renewal-upload-group__head">
          <div>
            <h3>{title}</h3>
          </div>
          <span>
            {rows.filter((row) => isApproved(row.code)).length}/{rows.length}
          </span>
        </header>
        <ul className="renewal-upload-list">
          {rows.map((row) => {
            const label = ar ? row.labelAr : row.labelEn;
            const approved = isApproved(row.code);
            return (
              <li
                key={row.code}
                className={
                  row.uploaded ? `is-uploaded${approved ? ' is-approved' : ''}` : undefined
                }
              >
                <div>
                  <strong>{label}</strong>
                  <span>
                    {row.fileName || (ar ? 'غير مرفق' : 'Missing')}
                    {row.uploaded
                      ? ` · ${approved ? (ar ? 'معتمد' : 'Approved') : ar ? 'بانتظار الاعتماد' : 'Awaiting approval'}`
                      : ''}
                  </span>
                </div>
                {row.uploaded ? (
                  <div className="renewal-docs-review__actions">
                    <DocFileThumb
                      href={fileHref(contractId, row.code)}
                      label={ar ? `معاينة ${label}` : `Preview ${label}`}
                      onOpen={() => setPreviewCode(row.code)}
                    />
                    {approved ? (
                      <em>{ar ? 'معتمد' : 'Approved'}</em>
                    ) : (
                      <button
                        type="button"
                        className="button button--secondary"
                        disabled={busyCode === row.code}
                        onClick={() => void approveDocument(row.code)}
                      >
                        {busyCode === row.code
                          ? ar
                            ? 'جاري…'
                            : 'Saving…'
                          : ar
                            ? 'اعتماد'
                            : 'Approve'}
                      </button>
                    )}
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
          ? `اعتمد كل مستند على حدة من القائمة أو من شاشة العرض. المعتمد الآن ${approvedCount} من ${uploadedRows.length}. بعد اعتماد الكل ينتقل طلب مطابقة الشيك واستلامه إلى المحاسب.`
          : `Approve each document on its own from the list or the preview. ${approvedCount} of ${uploadedRows.length} approved. After every attachment is approved, cheque matching and receipt move to the accountant.`}
      </p>
      {renderGroup(ar ? 'المستندات' : 'Documents', documents)}
      {renderGroup(ar ? 'صور شيكات الإيجار' : 'Rent cheque photos', cheques)}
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
