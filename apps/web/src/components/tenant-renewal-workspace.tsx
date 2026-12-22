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
  const allDocsUploaded = useMemo(
    () => requirements.length === 0 || requirements.every((row) => row.uploaded),
    [requirements],
  );
  const pendingReview = proposal?.status === 'pending';

  const rentAmount = contract.document?.amount;
  const rentLabel = rentAmount
    ? formatMoney(rentAmount.amountMinor, rentAmount.currency, ar ? 'ar' : 'en')
    : null;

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

  if (done || contract.status === 'signed') {
    return (
      <div className="tenant-contract-page" dir={ar ? 'rtl' : 'ltr'}>
        <header className="tenant-contract-page__head">
          <div>
            <p className="tenant-contract-page__kicker">{ar ? 'تجديد العقد' : 'Lease renewal'}</p>
            <h1>{ar ? 'الملحق موثّق إلكترونياً' : 'Addendum documented electronically'}</h1>
            <p>
              {contract.reference} · {viewerName}
            </p>
          </div>
          <StatusBadge status="positive" label={ar ? 'موثّق' : 'Documented'} />
        </header>

        <section className="tenant-contract-page__panel">
          <h2>{ar ? ELECTRONIC_RENEWAL_NOTICE.titleAr : ELECTRONIC_RENEWAL_NOTICE.titleEn}</h2>
          <p>{ar ? ELECTRONIC_RENEWAL_NOTICE.bodyAr : ELECTRONIC_RENEWAL_NOTICE.bodyEn}</p>
          <p className="muted">
            {ar
              ? 'ستراجع الإدارة المستندات. إن اختلفت يحق لها إلغاء الملحق مع تحملك المسؤولية.'
              : 'Management will review the documents and may cancel the addendum if they differ — you remain liable.'}
          </p>
          <div className="tenant-contract-page__actions">
            <Link
              className="button"
              href={`/${locale}/tenant/contracts/${contract.id}?view=full`}
            >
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
      <header className="tenant-contract-page__head">
        <div>
          <p className="tenant-contract-page__kicker">{ar ? 'تجديد العقد' : 'Lease renewal'}</p>
          <h1>{ar ? 'إكمال تجديد العقد' : 'Complete lease renewal'}</h1>
          <p>
            {ar
              ? 'راجع تاريخ النهاية، ارفع المستندات، ثم وافق على التوثيق.'
              : 'Review the end date, upload documents, then consent to documentation.'}
          </p>
        </div>
        <StatusBadge status="warning" label={ar ? 'بانتظار إكمالك' : 'Awaiting you'} />
      </header>

      <dl className="tenant-contract-page__facts" aria-label={ar ? 'ملخص الملحق' : 'Addendum summary'}>
        <div>
          <dt>{ar ? 'الرقم' : 'Reference'}</dt>
          <dd dir="ltr">{contract.reference}</dd>
        </div>
        <div>
          <dt>{ar ? 'العقار' : 'Property'}</dt>
          <dd>
            {ar
              ? contract.property?.nameAr || '—'
              : contract.property?.nameEn || contract.property?.nameAr || '—'}
          </dd>
        </div>
        <div>
          <dt>{ar ? 'الوحدة' : 'Unit'}</dt>
          <dd>
            {ar
              ? contract.unit?.nameAr || contract.unit?.code || '—'
              : contract.unit?.nameEn || contract.unit?.code || '—'}
          </dd>
        </div>
        <div>
          <dt>{ar ? 'البداية' : 'Starts'}</dt>
          <dd dir="ltr">{contract.startsOn || '—'}</dd>
        </div>
        <div>
          <dt>{ar ? 'النهاية' : 'Ends'}</dt>
          <dd dir="ltr">{systemEndsOn || '—'}</dd>
        </div>
        {rentLabel ? (
          <div>
            <dt>{ar ? 'الإيجار' : 'Rent'}</dt>
            <dd dir="ltr">{rentLabel}</dd>
          </div>
        ) : null}
      </dl>

      <section className="tenant-contract-page__panel">
          <h2>{ar ? '1) تاريخ نهاية التجديد' : '1) Renewal end date'}</h2>
          <p className="muted">
            {ar
              ? 'هذا تاريخ النظام. لتجديد أقصر استخدم «تغيير التواريخ».'
              : 'This is the system date. Use “Change dates” for a shorter term.'}
          </p>
          {pendingReview ? (
            <div className="notice notice--warning" role="status">
              {ar
                ? `طلبك لتغيير النهاية إلى ${proposal.endsOn} قيد المراجعة من قبل المؤجر.`
                : `Your request to change the end date to ${proposal.endsOn} is pending landlord review.`}
            </div>
          ) : null}
          {proposal &&
          (proposal.status === 'auto_approved' || proposal.status === 'approved') &&
          proposal.endsOn === systemEndsOn ? (
            <p className="notice notice--info" role="status">
              {ar
                ? `تم اعتماد النهاية المقترحة: ${proposal.endsOn}`
                : `Proposed end date approved: ${proposal.endsOn}`}
            </p>
          ) : null}
          {proposal?.status === 'rejected' ? (
            <p className="notice notice--danger" role="status">
              {ar
                ? `رُفض اقتراح ${proposal.endsOn}. يبقى تاريخ النظام أعلاه سارياً.`
                : `Proposal ${proposal.endsOn} was rejected. The system date above remains.`}
            </p>
          ) : null}
          {!pendingReview ? (
            <div className="tenant-contract-page__actions">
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
            </div>
          ) : null}
      </section>

      {requirements.length ? (
        <section className="tenant-contract-page__panel">
            <h2>{ar ? '2) المستندات والشيكات' : '2) Documents & cheques'}</h2>
            <p className="muted">
              {requirements.some((row) => row.code.startsWith('rent_cheque_'))
                ? ar
                  ? 'ارفع المستندات وصور شيكات الإيجار قبل التوثيق.'
                  : 'Upload the documents and rent cheque photos before documenting.'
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
            <h2>{ar ? '2) المستندات' : '2) Documents'}</h2>
            <p className="muted">
              {ar
                ? 'لا توجد مستندات إضافية مطلوبة لهذا الملحق.'
                : 'No extra documents are required for this addendum.'}
            </p>
        </section>
      )}

      <section className="tenant-contract-page__panel">
          <h2>
            {ar ? '3) التوثيق والتوقيع الإلكتروني' : '3) Electronic documentation & signature'}
          </h2>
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
                  ? `وافق المالك إلكترونياً / تلقائياً على المدة المقترحة. تاريخ نهاية التجديد أصبح ${systemEndsOn}.`
                  : `The landlord approved electronically / automatically. The renewal end date is now ${systemEndsOn}.`}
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
