'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, Field, StatusBadge } from '@bhd-r/ui';
import { browserNextMutation, humanizeBrowserError } from '@/lib/api';
import { ELECTRONIC_RENEWAL_NOTICE } from '@/lib/electronic-renewal-notice';
import { formatMoney } from '@/lib/format';
import type { ContractDetail } from '@/lib/contract-detail-neon';
import { RenewalDocumentsPanel } from '@/components/renewal-documents-panel';
import { ModalPortal } from '@/components/modal-portal';

type TermProposal = NonNullable<ContractDetail['tenantTermProposal']>;

/**
 * Focused tenant flow for a renewal addendum: system end date (with objection),
 * required attachments, and one submit that auto-documents the addendum.
 */
export function TenantRenewalWorkspace({
  contract,
  locale,
  viewerName,
}: {
  contract: ContractDetail;
  locale: string;
  viewerName: string;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(contract.status === 'signed');
  const [proposal, setProposal] = useState<TermProposal | null>(
    contract.tenantTermProposal ?? null,
  );
  const [systemEndsOn, setSystemEndsOn] = useState(contract.endsOn);
  const [objectOpen, setObjectOpen] = useState(false);
  const [proposedEndsOn, setProposedEndsOn] = useState(contract.endsOn);
  const [objectBusy, setObjectBusy] = useState(false);
  const [objectError, setObjectError] = useState<string | null>(null);
  const [congratsOpen, setCongratsOpen] = useState(false);

  const requirements = contract.renewalRequirements ?? [];
  const outstandingDocs = requirements.filter((row) => !row.uploaded || row.rejected);
  const allDocsUploaded = useMemo(
    () => requirements.length === 0 || requirements.every((row) => row.uploaded && !row.rejected),
    [requirements],
  );
  const pendingReview = proposal?.status === 'pending';

  const rentAmount = contract.document?.amount;
  const rentLabel = rentAmount
    ? formatMoney(rentAmount.amountMinor, rentAmount.currency, ar ? 'ar' : 'en')
    : null;
  const propertyName = ar
    ? contract.property?.nameAr || '—'
    : contract.property?.nameEn || contract.property?.nameAr || '—';
  const unitName = ar
    ? contract.unit?.nameAr || '—'
    : contract.unit?.nameEn || contract.unit?.nameAr || '—';
  const unitLabel = contract.unit?.code
    ? unitName && unitName !== '—' && unitName !== contract.unit.code
      ? `${contract.unit.code} · ${unitName}`
      : contract.unit.code
    : unitName;
  const documentCount = requirements.filter((row) => !row.code.startsWith('rent_cheque_')).length;
  const chequeCount = requirements.filter((row) => row.code.startsWith('rent_cheque_')).length;
  const uploadedCount = requirements.filter((row) => row.uploaded).length;

  function formatDay(iso: string | null | undefined) {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat(ar ? 'ar-OM' : 'en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Muscat',
      }).format(new Date(`${iso.slice(0, 10)}T12:00:00+04:00`));
    } catch {
      return iso;
    }
  }

  async function submitObjection() {
    setObjectBusy(true);
    setObjectError(null);
    try {
      const result = await browserNextMutation<{
        status: TermProposal['status'];
        endsOn: string;
      }>(`/api/tenant/contracts/${encodeURIComponent(contract.id)}/renewal-term`, {
        method: 'POST',
        body: JSON.stringify({ endsOn: proposedEndsOn }),
      });
      const next: TermProposal = {
        endsOn: result.endsOn,
        proposedAt: new Date().toISOString(),
        status: result.status,
        decidedAt: result.status === 'auto_approved' ? new Date().toISOString() : null,
        decisionNote: null,
      };
      setProposal(next);
      setObjectOpen(false);
      if (result.status === 'auto_approved') {
        setSystemEndsOn(result.endsOn);
        setCongratsOpen(true);
      }
      router.refresh();
    } catch (caught) {
      setObjectError(humanizeBrowserError(caught, ar));
    } finally {
      setObjectBusy(false);
    }
  }

  async function complete() {
    setBusy(true);
    setError(null);
    try {
      await browserNextMutation(
        `/api/tenant/contracts/${encodeURIComponent(contract.id)}/complete-renewal`,
        {
          method: 'POST',
          body: JSON.stringify({
            consentAccepted: true as const,
          }),
        },
      );
      setDone(true);
      router.refresh();
    } catch (caught) {
      setError(humanizeBrowserError(caught, ar));
    } finally {
      setBusy(false);
    }
  }

  const factGrid = (
    <dl
      className="tenant-contract-page__fact-grid"
      aria-label={ar ? 'بيانات الملحق' : 'Addendum details'}
    >
      <div>
        <dt>{ar ? 'العقار' : 'Property'}</dt>
        <dd>{propertyName}</dd>
      </div>
      <div>
        <dt>{ar ? 'الوحدة' : 'Unit'}</dt>
        <dd>{unitLabel}</dd>
      </div>
      <div>
        <dt>{ar ? 'المؤجر' : 'Landlord'}</dt>
        <dd>{contract.parties.owner?.displayName || '—'}</dd>
      </div>
      <div>
        <dt>{ar ? 'المستأجر' : 'Tenant'}</dt>
        <dd>{contract.parties.tenant?.displayName || viewerName || '—'}</dd>
      </div>
      <div>
        <dt>{ar ? 'الإيجار' : 'Rent'}</dt>
        <dd dir="ltr">{rentLabel || '—'}</dd>
      </div>
      <div className="tenant-contract-page__period">
        <dt>{ar ? 'فترة التجديد' : 'Renewal period'}</dt>
        <dd>
          <span>{formatDay(contract.startsOn)}</span>
          <span aria-hidden="true">{ar ? 'إلى' : 'to'}</span>
          <span>{formatDay(systemEndsOn)}</span>
        </dd>
      </div>
    </dl>
  );

  if (done || contract.status === 'signed') {
    return (
      <div className="tenant-contract-page" dir={ar ? 'rtl' : 'ltr'}>
        <section className="tenant-contract-page__summary">
          <header className="tenant-contract-page__head">
            <div>
              <p className="tenant-contract-page__kicker">
                {ar ? 'ملحق تجديد' : 'Renewal addendum'}
              </p>
              <h1>{ar ? 'الملحق موثّق إلكترونياً' : 'Addendum documented electronically'}</h1>
              <p className="tenant-contract-page__ref" dir="ltr">
                {contract.reference}
              </p>
            </div>
            <StatusBadge status="positive" label={ar ? 'موثّق' : 'Documented'} />
          </header>
          {factGrid}
        </section>

        <section className="tenant-contract-page__panel">
          <h2>{ar ? ELECTRONIC_RENEWAL_NOTICE.titleAr : ELECTRONIC_RENEWAL_NOTICE.titleEn}</h2>
          <p>{ar ? ELECTRONIC_RENEWAL_NOTICE.bodyAr : ELECTRONIC_RENEWAL_NOTICE.bodyEn}</p>
          <p className="muted">
            {ar
              ? 'ستراجع الإدارة المستندات. إن اختلفت يحق لها إلغاء الملحق مع تحملك المسؤولية.'
              : 'Management will review the documents and may cancel the addendum if they differ — you remain liable.'}
          </p>
          {outstandingDocs.length ? (
            <div className="notice notice--danger" role="alert">
              {ar
                ? 'طلبت الإدارة إعادة رفع مستند أو رفع مستند إضافي. أكمل الرفع أدناه.'
                : 'Management asked you to re-upload a document or add an extra one. Complete the upload below.'}
            </div>
          ) : null}
          {outstandingDocs.length ? (
            <RenewalDocumentsPanel
              contractId={contract.id}
              requirements={outstandingDocs}
              locale={locale}
            />
          ) : null}
          <div className="tenant-contract-page__actions">
            <Link className="button" href={`/${locale}/tenant/contracts/${contract.id}?view=full`}>
              {ar ? 'عرض الملحق الموثّق' : 'View documented addendum'}
            </Link>
            <Link className="button button--secondary" href={`/${locale}/tenant`}>
              {ar ? 'حساب المستأجر' : 'Tenant home'}
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="tenant-contract-page" dir={ar ? 'rtl' : 'ltr'}>
      <section className="tenant-contract-page__summary">
        <header className="tenant-contract-page__head">
          <div>
            <p className="tenant-contract-page__kicker">{ar ? 'ملحق تجديد' : 'Renewal addendum'}</p>
            <h1>{ar ? 'إكمال تجديد العقد' : 'Complete lease renewal'}</h1>
            <p className="tenant-contract-page__ref" dir="ltr">
              {contract.reference}
            </p>
          </div>
          <StatusBadge status="warning" label={ar ? 'بانتظار إكمالك' : 'Awaiting you'} />
        </header>

        {factGrid}

        <div className="tenant-contract-page__actions">
          <Link
            className="button button--secondary"
            href={`/${locale}/tenant/contracts/${contract.id}?view=full`}
          >
            {ar ? 'عرض نص الملحق' : 'View addendum text'}
          </Link>
          {!pendingReview ? (
            <Button
              type="button"
              className="button--secondary"
              onClick={() => {
                setProposedEndsOn(systemEndsOn);
                setObjectError(null);
                setObjectOpen(true);
              }}
            >
              {ar ? 'تغيير التواريخ' : 'Change dates'}
            </Button>
          ) : null}
        </div>

        {pendingReview ? (
          <div className="notice notice--warning" role="status">
            {ar
              ? `طلبك لتغيير النهاية إلى ${formatDay(proposal.endsOn)} قيد المراجعة من قبل المؤجر.`
              : `Your request to change the end date to ${formatDay(proposal.endsOn)} is pending landlord review.`}
          </div>
        ) : null}
        {proposal &&
        (proposal.status === 'auto_approved' || proposal.status === 'approved') &&
        proposal.endsOn === systemEndsOn ? (
          <p className="notice notice--info" role="status">
            {ar
              ? `تم اعتماد النهاية المقترحة: ${formatDay(proposal.endsOn)}`
              : `Proposed end date approved: ${formatDay(proposal.endsOn)}`}
          </p>
        ) : null}
        {proposal?.status === 'rejected' ? (
          <p className="notice notice--danger" role="status">
            {ar
              ? `رُفض اقتراح ${formatDay(proposal.endsOn)}. يبقى تاريخ النهاية المعروض سارياً.`
              : `Proposal ${formatDay(proposal.endsOn)} was rejected. The displayed end date remains.`}
          </p>
        ) : null}
      </section>

      <ol
        className="tenant-contract-page__steps"
        aria-label={ar ? 'خطوات الإكمال' : 'Completion steps'}
      >
        <li className="is-done">{ar ? 'بيانات الملحق' : 'Addendum details'}</li>
        <li className={allDocsUploaded ? 'is-done' : 'is-current'}>
          {ar ? 'المستندات والشيكات' : 'Documents and cheques'}
          {requirements.length ? ` · ${uploadedCount}/${requirements.length}` : ''}
        </li>
        <li className={allDocsUploaded && consent ? 'is-current' : undefined}>
          {ar ? 'التوثيق' : 'Documentation'}
        </li>
      </ol>

      {requirements.length ? (
        <section className="tenant-contract-page__panel">
          <h2>{ar ? 'المرفقات المطلوبة' : 'Required attachments'}</h2>
          <p className="muted">
            {chequeCount
              ? ar
                ? `${documentCount} مستندات و${chequeCount} شيك إيجار. كل مجموعة في قسم مستقل.`
                : `${documentCount} documents and ${chequeCount} rent cheque(s), each in its own group.`
              : ar
                ? 'ارفع المستندات قبل توثيق ملحق التجديد.'
                : 'Upload the documents before documenting the renewal addendum.'}
          </p>
          <RenewalDocumentsPanel
            contractId={contract.id}
            requirements={requirements}
            locale={locale}
            hideHeading
          />
        </section>
      ) : (
        <section className="tenant-contract-page__panel">
          <h2>{ar ? 'المستندات' : 'Documents'}</h2>
          <p className="muted">
            {ar
              ? 'لا توجد مستندات إضافية مطلوبة لهذا الملحق.'
              : 'No extra documents are required for this addendum.'}
          </p>
        </section>
      )}

      <section className="tenant-contract-page__panel">
        <h2>{ar ? 'التوثيق والتوقيع الإلكتروني' : 'Electronic documentation & signature'}</h2>
        <div className="notice notice--info" role="note">
          <strong>
            {ar ? ELECTRONIC_RENEWAL_NOTICE.titleAr : ELECTRONIC_RENEWAL_NOTICE.titleEn}
          </strong>
          <p>{ar ? ELECTRONIC_RENEWAL_NOTICE.bodyAr : ELECTRONIC_RENEWAL_NOTICE.bodyEn}</p>
        </div>
        <label className="tenant-contract-page__consent">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
          />
          <span>
            {ar ? ELECTRONIC_RENEWAL_NOTICE.consentAr : ELECTRONIC_RENEWAL_NOTICE.consentEn}
          </span>
        </label>
        {pendingReview ? (
          <p className="muted">
            {ar
              ? 'لا يمكن توثيق الملحق حتى يبتّ المؤجر في اعتراض المدة.'
              : 'The addendum cannot be documented until the landlord decides on the term objection.'}
          </p>
        ) : null}
        {!allDocsUploaded ? (
          <p className="muted">
            {ar
              ? 'أكمل رفع المستندات أعلاه قبل الإرسال.'
              : 'Finish uploading the documents above before submitting.'}
          </p>
        ) : null}
        {error ? (
          <div className="notice notice--danger" role="alert">
            {error}
          </div>
        ) : null}
        <div className="tenant-contract-page__actions">
          <Button
            type="button"
            disabled={busy || !consent || !allDocsUploaded || pendingReview || !systemEndsOn}
            onClick={() => void complete()}
          >
            {busy
              ? ar
                ? 'جاري التوثيق…'
                : 'Documenting…'
              : ar
                ? 'إرسال وتوثيق الملحق'
                : 'Submit and document addendum'}
          </Button>
        </div>
      </section>

      {objectOpen ? (
        <ModalPortal>
          <div className="ops-modal" onClick={() => !objectBusy && setObjectOpen(false)}>
            <div
              className="ops-modal__card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="renewal-object-title"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="ops-modal__head">
                <h2 id="renewal-object-title">
                  {ar ? 'تغير تواريخ التجديد' : 'Change renewal dates'}
                </h2>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={objectBusy}
                  onClick={() => setObjectOpen(false)}
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </header>
              <p className="muted">
                {ar
                  ? 'أدخل تاريخ النهاية الذي ترغب به. إن كانت المدة ضمن نطاق ضبط المالك تُعتمد تلقائياً؛ وإن كانت أقصر تُرسل لموافقة المالك.'
                  : 'Enter the end date you want. Within the landlord’s allowed range it is auto-approved; a shorter term needs landlord approval.'}
              </p>
              <Field
                id="tenant-object-ends"
                type="date"
                label={ar ? 'التاريخ المقترح' : 'Proposed end date'}
                value={proposedEndsOn}
                onChange={(event) => setProposedEndsOn(event.target.value)}
              />
              {objectError ? (
                <div
                  className="notice notice--danger"
                  role="alert"
                  style={{ marginTop: '0.75rem' }}
                >
                  {objectError}
                </div>
              ) : null}
              <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  disabled={objectBusy || !proposedEndsOn}
                  onClick={() => void submitObjection()}
                >
                  {objectBusy ? (ar ? 'جاري الإرسال…' : 'Sending…') : ar ? 'إرسال' : 'Send'}
                </Button>
                <Button
                  type="button"
                  className="button--secondary"
                  disabled={objectBusy}
                  onClick={() => setObjectOpen(false)}
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </Button>
              </div>
            </div>
          </div>
        </ModalPortal>
      ) : null}

      {congratsOpen ? (
        <ModalPortal>
          <div className="ops-modal" onClick={() => setCongratsOpen(false)}>
            <div
              className="ops-modal__card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="renewal-congrats-title"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="ops-modal__head">
                <h2 id="renewal-congrats-title">{ar ? 'مبروك' : 'Congratulations'}</h2>
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setCongratsOpen(false)}
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </header>
              <p>
                {ar
                  ? `وافق المالك إلكترونياً / تلقائياً على المدة المقترحة. تاريخ نهاية التجديد أصبح ${formatDay(systemEndsOn)}.`
                  : `The landlord approved electronically / automatically. The renewal end date is now ${formatDay(systemEndsOn)}.`}
              </p>
              <div style={{ marginTop: '1rem' }}>
                <Button type="button" onClick={() => setCongratsOpen(false)}>
                  {ar ? 'متابعة' : 'Continue'}
                </Button>
              </div>
            </div>
          </div>
        </ModalPortal>
      ) : null}
    </div>
  );
}
