'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FilePreviewDialog, type PreviewFile } from '@/components/file-preview';
import { NoteTranslateBar } from '@/components/note-translate';
import { browserNextMutation, humanizeBrowserError } from '@/lib/api';
import { ChequeMatchHistory } from '@/components/cheque-match-history';
import type { ChequeMatchCase } from '@/lib/cheque-match-return';
import { NOTE_TRANSLATE_MAX, noteForLocale } from '@/lib/note-translation';
import { StaffPhotoReplace } from '@/components/staff-photo-replace';

function when(iso: string | null, ar: boolean): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(ar ? 'ar-OM' : 'en-GB');
}

export function ChequeMatchAdminPanel({
  contractId,
  locale,
  chequeMatch,
  canReplacePhotos = false,
}: {
  contractId: string;
  locale: string;
  chequeMatch: ChequeMatchCase;
  canReplacePhotos?: boolean;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'return_to_accountant' | 'return_to_tenant' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  const photoHref = chequeMatch.photoCode
    ? `/api/owner/contracts/${encodeURIComponent(contractId)}/cheque-match-review`
    : null;

  async function decide(action: 'return_to_accountant' | 'return_to_tenant') {
    const reason = note.trim();
    if (reason.length < 3) {
      setError(ar ? 'اكتب ملاحظة الإدارة قبل الإرجاع.' : 'Write the management note before returning.');
      return;
    }
    setBusy(action);
    setError(null);
    try {
      await browserNextMutation(`/api/owner/contracts/${encodeURIComponent(contractId)}/cheque-match-review`, {
        method: 'POST',
        body: JSON.stringify({ action, note: reason }),
      });
      router.refresh();
    } catch (err) {
      setError(humanizeBrowserError(err, ar));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section
      className="notice"
      role="region"
      aria-label={ar ? 'مراجعة شيك معاد من المحاسب' : 'Review cheque returned by the accountant'}
      style={{
        border: '2px solid #b45309',
        background: '#fffbeb',
        borderRadius: '12px',
        padding: '1rem',
        margin: '0.75rem 0 1rem',
      }}
    >
      <h2 style={{ margin: '0 0 0.45rem', fontSize: '1.05rem', color: '#92400e' }}>
        {ar ? 'المحاسب أعاد الشيك إلى الإدارة' : 'The accountant returned this cheque to management'}
      </h2>
      <p style={{ margin: '0 0 0.65rem' }}>
        {ar
          ? `الشيك ${chequeMatch.chequeNumber} بانتظار قرار الإدارة. راجع ملاحظة المحاسب ثم أعده للمحاسب أو للمستأجر مع ملاحظتك.`
          : `Cheque ${chequeMatch.chequeNumber} is waiting for a management decision. Review the accountant note, then return it to the accountant or the tenant with your note.`}
      </p>
      <div
        style={{
          border: '1px solid #f1d7a8',
          background: '#fff',
          borderRadius: '10px',
          padding: '0.75rem 0.85rem',
          marginBottom: '0.75rem',
        }}
      >
        <strong>{ar ? 'ملاحظة المحاسب' : 'Accountant note'}</strong>
        <p dir="auto" style={{ margin: '0.35rem 0 0', whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>
          {chequeMatch.accountantNote
            ? noteForLocale(chequeMatch.accountantNote, ar ? 'ar' : 'en')
            : '—'}
        </p>
        <p className="muted" style={{ margin: '0.35rem 0 0' }}>
          {[chequeMatch.accountantName, when(chequeMatch.accountantAt, ar)].filter(Boolean).join(' · ')}
        </p>
      </div>
      <div style={{ marginBottom: '0.75rem' }}>
        <strong>{ar ? 'سجل الشيك والتعليقات' : 'Cheque log and comments'}</strong>
        <div style={{ marginTop: '0.45rem' }}>
          <ChequeMatchHistory history={chequeMatch.history} ar={ar} />
        </div>
      </div>
      {photoHref ? (
        <div style={{ marginBottom: '0.75rem' }}>
          <button
            type="button"
            className="button button--secondary"
            onClick={() =>
              setPreview({
                href: photoHref,
                label: ar ? `صورة الشيك ${chequeMatch.chequeNumber}` : `Cheque photo ${chequeMatch.chequeNumber}`,
              })
            }
          >
            {ar ? 'عرض صورة الشيك وتكبيرها' : 'View and enlarge cheque photo'}
          </button>
          {canReplacePhotos && chequeMatch.photoCode ? (
            <div style={{ marginTop: '0.5rem' }}>
              <StaffPhotoReplace
                ar={ar}
                href={photoHref}
                uploadPath={`/api/owner/contracts/${encodeURIComponent(contractId)}/renewal-documents/${encodeURIComponent(chequeMatch.photoCode)}`}
                fileName={`${chequeMatch.chequeNumber}.jpg`}
                disabled={Boolean(busy)}
                onReplaced={() => router.refresh()}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      <label style={{ display: 'grid', gap: '0.35rem', marginBottom: '0.75rem' }}>
        <strong>{ar ? 'ملاحظة الإدارة' : 'Management note'}</strong>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={4}
          maxLength={NOTE_TRANSLATE_MAX}
          disabled={Boolean(busy)}
          placeholder={
            ar
              ? 'اكتب ملاحظتك للمحاسب أو للمستأجر'
              : 'Write your note for the accountant or the tenant'
          }
          style={{
            width: '100%',
            minHeight: '6.5rem',
            border: '1px solid #d6b27a',
            borderRadius: '8px',
            padding: '0.65rem 0.75rem',
            font: 'inherit',
          }}
        />
        <NoteTranslateBar
          value={note}
          onChange={setNote}
          locale={ar ? 'ar' : 'en'}
          max={NOTE_TRANSLATE_MAX}
          disabled={Boolean(busy)}
        />
      </label>
      {error ? (
        <p role="alert" style={{ color: '#991b1b', fontWeight: 600 }}>
          {error}
        </p>
      ) : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        <button
          type="button"
          className="button button--primary"
          disabled={Boolean(busy)}
          onClick={() => void decide('return_to_accountant')}
        >
          {busy === 'return_to_accountant'
            ? ar
              ? 'جارٍ الإرجاع...'
              : 'Returning...'
            : ar
              ? 'إرجاع إلى المحاسب مع الملاحظة'
              : 'Return to accountant with note'}
        </button>
        <button
          type="button"
          className="button"
          disabled={Boolean(busy)}
          style={{ background: '#9f1239', borderColor: '#9f1239', color: '#fff' }}
          onClick={() => void decide('return_to_tenant')}
        >
          {busy === 'return_to_tenant'
            ? ar
              ? 'جارٍ الإرجاع...'
              : 'Returning...'
            : ar
              ? 'إرجاع إلى المستأجر للتصحيح'
              : 'Return to tenant for correction'}
        </button>
      </div>
      {preview ? <FilePreviewDialog file={preview} ar={ar} onClose={() => setPreview(null)} zIndex={1300} /> : null}
    </section>
  );
}
