'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button } from '@bhd-r/ui';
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const documents = requirements.filter((row) => !row.code.startsWith('rent_cheque_'));
  const cheques = requirements.filter((row) => row.code.startsWith('rent_cheque_'));
  const uploadedRows = useMemo(() => requirements.filter((row) => row.uploaded), [requirements]);
  const previewIndex = uploadedRows.findIndex((row) => row.code === previewCode);
  const previewRow = previewIndex >= 0 ? uploadedRows[previewIndex] : null;

  async function approve() {
    if (
      !window.confirm(
        ar
          ? 'اعتماد المستندات وإرسال شيكات الإيجار للمحاسب للمطابقة والاستلام؟'
          : 'Approve the documents and send the rent cheques to the accountant for matching and receipt?',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await browserNextMutation(
        `/api/owner/contracts/${encodeURIComponent(contractId)}/approve-renewal-docs`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      router.refresh();
    } catch (caught) {
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusy(false);
    }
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
        </dl>
      ),
      actions:
        uploadedRows.length > 1 ? (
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
        ) : null,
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
            {rows.filter((row) => row.uploaded).length}/{rows.length}
          </span>
        </header>
        <ul className="renewal-upload-list">
          {rows.map((row) => {
            const label = ar ? row.labelAr : row.labelEn;
            return (
              <li key={row.code} className={row.uploaded ? 'is-uploaded' : undefined}>
                <div>
                  <strong>{label}</strong>
                  <span>{row.fileName || (ar ? 'غير مرفق' : 'Missing')}</span>
                </div>
                {row.uploaded ? (
                  <div className="renewal-docs-review__actions">
                    <DocFileThumb
                      href={fileHref(contractId, row.code)}
                      label={ar ? `معاينة ${label}` : `Preview ${label}`}
                      onOpen={() => setPreviewCode(row.code)}
                    />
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
          ? 'اضغط مصغّرة المرفق لمعاينته مع نوع المستند. بعد الاعتماد ينتقل طلب مطابقة الشيك واستلامه إلى المحاسب.'
          : 'Tap the attachment thumbnail to preview it with the document type. After approval, cheque matching and receipt move to the accountant.'}
      </p>
      {renderGroup(ar ? 'المستندات' : 'Documents', documents)}
      {renderGroup(ar ? 'صور شيكات الإيجار' : 'Rent cheque photos', cheques)}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        <Button type="button" disabled={busy} onClick={() => void approve()}>
          {busy
            ? ar
              ? 'جاري الاعتماد…'
              : 'Approving…'
            : ar
              ? 'اعتماد المستندات وإرسال الشيكات للمحاسب'
              : 'Approve documents and send cheques to accounting'}
        </Button>
      </div>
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
