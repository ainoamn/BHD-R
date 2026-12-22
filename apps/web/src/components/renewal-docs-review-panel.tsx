'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@bhd-r/ui';
import { browserNextMutation, humanizeBrowserError } from '@/lib/api';
import { VoidRenewalDocsButton } from '@/components/void-renewal-docs-button';

type Requirement = {
  code: string;
  labelAr: string;
  labelEn: string;
  uploaded: boolean;
  fileName: string | null;
};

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
  const documents = requirements.filter((row) => !row.code.startsWith('rent_cheque_'));
  const cheques = requirements.filter((row) => row.code.startsWith('rent_cheque_'));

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
          {rows.map((row) => (
            <li key={row.code} className={row.uploaded ? 'is-uploaded' : undefined}>
              <div>
                <strong>{ar ? row.labelAr : row.labelEn}</strong>
                <span>{row.fileName || (ar ? 'غير مرفق' : 'Missing')}</span>
              </div>
              {row.uploaded ? (
                <a
                  className="button button--secondary"
                  href={`/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(row.code)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {ar ? 'عرض الملف' : 'View file'}
                </a>
              ) : (
                <em>{ar ? 'ناقص' : 'Missing'}</em>
              )}
            </li>
          ))}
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
          ? 'راجع المستندات وصور الشيكات. بعد الاعتماد ينتقل طلب مطابقة الشيك واستلامه إلى المحاسب.'
          : 'Review the documents and cheque photos. After approval, cheque matching and receipt move to the accountant.'}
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
    </div>
  );
}
