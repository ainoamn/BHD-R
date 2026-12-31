'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useSoftPortalSearch } from '@/lib/soft-portal-nav';
import { MAINTENANCE_STAGES } from '@/lib/maintenance-workflow-shared';

const MaintenanceWorkflowDetail = dynamic(
  () =>
    import('@/components/maintenance-workflow-detail').then(
      (module) => module.MaintenanceWorkflowDetail,
    ),
  { ssr: false },
);
import { useEffect, useMemo, useState, useTransition, type ReactNode } from 'react';
import { MaintenancePaymentButton, maintenanceGet, maintenancePaymentUrl } from '@/components/maintenance-payment';
import { MaintenanceBilingualText } from '@/components/maintenance-translation';
import { maintenanceMethodLabel, maintenanceTime } from '@/lib/maintenance-payment-shared';
import { NoteTranslateBar, TENANT_NOTE_SERVICE } from '@/components/note-translate';
import { OpsThFilterHeader } from '@/components/ops-th-filter-header';
import {
  BilingualDescription,
  requestSubjectForLocale,
} from '@/components/request-description-translation';
import '@/app/tenant-request-details.css';
import { RequestMediaButton, RequestMediaGallery } from '@/components/request-media';
import { LeaseCancelLetter } from '@/components/lease-cancel-letter';
import { tenantCanWithdrawRequest } from '@/lib/lease-cancel-undertaking';
import { ApiError, browserNextMutation } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import {
  guideCategoryLabel,
  guideFieldValue,
  guideFields,
  guidePriorityLabel,
} from '@/lib/tenant-request-guide';
import { NOTE_TRANSLATE_MAX } from '@/lib/note-translation';
import {
  emptyOpsColumnFilter,
  matchesOpsColumnFilter,
  opsColumnFilterActive,
  sortOpsColumnRows,
  type OpsColumnTableFilter,
} from '@/lib/ops-column-table';
import {
  OPEN_TENANT_REQUEST,
  tenantRequestClosed,
  tenantRequestOnMain,
  emergencyScopeLabel,
  requestAwaitsPayment,
  requestTakesPhotos,
  tenantCostStatusLabel,
  tenantRequestErrorText,
  tenantRequestStatusLabel,
  tenantRequestTypeLabel,
  type TenantRequest,
  type TenantRequestStatus,
} from '@/lib/tenant-requests-shared';

const STATUS_TONE: Record<string, string> = {
  draft: 'warn',
  pending: 'warn',
  approved: 'good',
  completed: 'good',
  in_progress: 'info',
  on_hold: 'warn',
  rejected: 'bad',
  cancelled: '',
};

export function requestStamp(iso: string, ar: boolean): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    ...(iso.length > 10 ? { timeStyle: 'short' as const } : {}),
  });
}

function statusToneClass(status: string): string {
  const tone = STATUS_TONE[status];
  return tone ? `tenant-status tenant-status--${tone}` : 'tenant-status';
}

/** Compact inbox row: reference, who/what, date-time, status — expand to read the thread. */
export function RequestInboxRow({
  reference,
  party,
  kind,
  createdAt,
  status,
  ar,
  expanded,
  onToggle,
  controlsId,
  subject,
  warning,
  statusLabel,
}: {
  statusLabel?: string;
  warning?: ReactNode;
  subject?: string;
  reference: string;
  /** Tenant name (owner inbox) or request type (tenant inbox). */
  party: string;
  /** Secondary line: type/unit/subject. */
  kind: string;
  createdAt: string;
  status: TenantRequestStatus;
  ar: boolean;
  expanded: boolean;
  onToggle: () => void;
  controlsId: string;
}) {
  return (
    <div className="tenant-preview-row tenant-request__preview">
      <div className="tenant-preview-row__copy">
        <span className="tenant-preview-row__eyebrow">{party}</span>
        <strong className="tenant-preview-row__title">
          <bdi>{reference}</bdi>
        </strong>
        {expanded && subject ? (
          <h3 className="tenant-request__subject tenant-request__subject--header">
            <bdi>{subject}</bdi>
          </h3>
        ) : null}
        <span className="tenant-preview-row__summary">
          {expanded && subject
            ? requestStamp(createdAt, ar)
            : [kind, requestStamp(createdAt, ar)].filter(Boolean).join(' · ')}
        </span>
      </div>
      <div className="tenant-preview-row__side">
        {warning}
        <span className={statusToneClass(status)}>
          {statusLabel ?? tenantRequestStatusLabel(status, ar)}
        </span>
        <button
          type="button"
          className="button button--quiet"
          aria-expanded={expanded}
          aria-controls={controlsId}
          onClick={onToggle}
        >
          {expanded ? (ar ? 'إخفاء' : 'Hide') : ar ? 'استعراض' : 'Review'}
        </button>
      </div>
    </div>
  );
}

/** What the request is about and what was said on it, for both the tenant and the landlord. */
export function RequestSummary({
  request,
  ar,
  locale,
  extra,
  showHead = true,
  groupReplies = false,
  hideUnit = false,
}: {
  hideUnit?: boolean;
  groupReplies?: boolean;
  request: TenantRequest;
  ar: boolean;
  locale: 'ar' | 'en';
  extra?: ReactNode;
  /** Hide the top meta row when the inbox already shows reference/status/date. */
  showHead?: boolean;
}) {
  const unit =
    (ar ? request.unitAr || request.unitEn : request.unitEn || request.unitAr) ?? request.unitCode;
  const replies = request.replies.length ? (
        <section className="request-detail-section request-detail-section--replies">
          <h4>
            {request.type === 'lease_cancel'
              ? ar
                ? `محادثة المتابعة (${request.replies.length})`
                : `Follow-up chat (${request.replies.length})`
              : `${ar ? 'الردود والمتابعة' : 'Replies and follow-up'} (${request.replies.length})`}
          </h4>
        <ol className="tenant-request__replies">
          {request.replies.map((reply, index) => (
            <li
              key={`${reply.at}-${index}`}
              className={`tenant-request__reply tenant-request__reply--${reply.by}`}
            >
              <span className="muted">
                {reply.by === 'owner'
                  ? ar
                    ? 'المالك'
                    : 'Landlord'
                  : ar
                    ? 'أنت/المستأجر'
                    : 'Tenant'}
                {reply.name ? ` (${reply.name})` : ''} · {requestStamp(reply.at, ar)}
                {reply.status ? ` · ${tenantRequestStatusLabel(reply.status, ar)}` : ''}
              </span>
              <MaintenanceBilingualText text={reply.note} />
            </li>
          ))}
        </ol>
        </section>
      ) : null;

  return (
    <>
      {showHead ? (
        <header className="tenant-request__head">
          <div>
            <strong>{tenantRequestTypeLabel(request.type, ar)}</strong>
            <span className="muted">
              {' · '}
              <bdi>{request.reference}</bdi>
              {' · '}
              {requestStamp(request.createdAt, ar)}
            </span>
          </div>
          <span className={statusToneClass(request.status)}>
            {tenantRequestStatusLabel(request.status, ar)}
          </span>
        </header>
      ) : null}
      {showHead ? (
        <h3 className="tenant-request__subject">
          <bdi>{requestSubjectForLocale(request.subject, ar)}</bdi>
        </h3>
      ) : null}
      <dl className="tenant-request__facts">
        {extra}
        {unit && !hideUnit ? (
          <div>
            <dt>{ar ? 'الوحدة' : 'Unit'}</dt>
            <dd>{unit}</dd>
          </div>
        ) : null}
        {request.category && guideCategoryLabel(request.type, request.category, ar) ? (
          <div>
            <dt>{request.type === 'maintenance' ? (ar ? 'نوع الصيانة' : 'Maintenance type') : ar ? 'التصنيف' : 'Category'}</dt>
            <dd>{guideCategoryLabel(request.type, request.category, ar)}</dd>
          </div>
        ) : null}
        {request.guided ? (
          <div>
            <dt>{ar ? 'الأولوية' : 'Priority'}</dt>
            <dd>{guidePriorityLabel(request.priority, ar)}</dd>
          </div>
        ) : null}
        {guideFields(request.type, request.category)
          .filter((def) => request.specifics?.[def.id])
          .map((def) => (
            <div key={def.id}>
              <dt>{ar ? def.label.ar : def.label.en}</dt>
              <dd>
                <bdi>{guideFieldValue(def, request.specifics![def.id]!, ar)}</bdi>
              </dd>
            </div>
          ))}
        {request.chequeNumber ? (
          <div>
            <dt>{ar ? 'الشيك' : 'Cheque'}</dt>
            <dd>
              <bdi>{request.chequeNumber}</bdi>
              {request.chequeDueOn ? ` · ${requestStamp(request.chequeDueOn, ar)}` : ''}
              {request.chequeAmountMinor && request.currency
                ? ` · ${formatMoney(request.chequeAmountMinor, request.currency, locale)}`
                : ''}
            </dd>
          </div>
        ) : null}
        {request.proposedDate ? (
          <div>
            <dt>
              {request.type === 'lease_cancel'
                ? ar
                  ? 'تاريخ الإخلاء المقترح'
                  : 'Proposed move-out'
                : ar
                  ? 'التاريخ المقترح'
                  : 'Proposed date'}
            </dt>
            <dd>{requestStamp(request.proposedDate, ar)}</dd>
          </div>
        ) : null}
        {request.emergency ? (
          <div>
            <dt>{ar ? 'مستعجل' : 'Urgent'}</dt>
            <dd>
              {emergencyScopeLabel(request.emergency.scope, ar)}
              {' · '}
              {request.emergency.verified === true
                ? ar
                  ? 'أكدته الإدارة'
                  : 'Confirmed by management'
                : request.emergency.verified === false
                  ? ar
                    ? 'لم تعتبره الإدارة مستعجلاً'
                    : 'Not considered urgent'
                  : ar
                    ? 'قيد تحقق الإدارة'
                    : 'Being verified'}
            </dd>
          </div>
        ) : null}
        {request.staffName ? (
          <div>
            <dt>{ar ? 'الموظف المعني' : 'Staff member'}</dt>
            <dd>{request.staffName}</dd>
          </div>
        ) : null}
        {request.tenantCost ? (
          <div>
            <dt>{ar ? 'مسار التكلفة' : 'Cost path'}</dt>
            <dd>{tenantCostStatusLabel(request.tenantCost, ar)}</dd>
          </div>
        ) : null}
        {request.charge ? (
          <div>
            <dt>{ar ? 'تكلفة على المستأجر' : 'Cost to the tenant'}</dt>
            <dd>
              {formatMoney(request.charge.amountMinor, request.charge.currency, locale)}
              {' · '}
              <bdi>{request.charge.invoiceNumber}</bdi>
              {' · '}
              {request.charge.paidAt
                ? `${ar ? 'مسددة' : 'Paid'}${request.charge.paidMethod ? ` (${maintenanceMethodLabel(request.charge.paidMethod, ar)})` : ''}`
                : request.charge.cancelledAt ||
                    request.status === 'cancelled' ||
                    request.status === 'rejected'
                  ? ar
                    ? 'الفاتورة ملغاة'
                    : 'Invoice cancelled'
                : request.charge.payment === 'before_work'
                  ? ar
                    ? 'تُسدد قبل بدء العمل'
                    : 'Pay before the work'
                  : ar
                    ? `مؤجلة حتى ${requestStamp(request.charge.dueOn, ar)}`
                    : `Deferred until ${requestStamp(request.charge.dueOn, ar)}`}
            </dd>
          </div>
        ) : null}
      </dl>
      {requestAwaitsPayment(request) ? (
        <p className="notice notice--error tenant-request__pay">
          {request.charge?.transfer?.status === 'pending'
            ? ar
              ? 'استُلم إيصال التحويل، ويبدأ التنفيذ بعد تأكيد الإدارة استلام المبلغ.'
              : 'The transfer receipt was received; work starts once management confirms the payment.'
            : ar
              ? 'وافقت الإدارة على الطلب، ويبدأ التنفيذ تلقائياً بعد سداد الفاتورة.'
              : 'Management approved the request; the work starts automatically once the invoice is paid.'}
          {request.charge?.expiresAt && request.charge.transfer?.status !== 'pending' ? (
            <>
              {' '}
              {ar
                ? `آخر موعد للسداد ${maintenanceTime(request.charge.expiresAt, true)}، وبعده يُلغى الطلب والفاتورة تلقائياً.`
                : `Pay by ${maintenanceTime(request.charge.expiresAt, false)}, after which the request and invoice are cancelled automatically.`}
            </>
          ) : null}
        </p>
      ) : null}
      {request.description || request.photoCount || request.media?.length || (groupReplies && request.replies.length) ? (
      <div className="request-detail-content">
      {request.description ? (
        <section className="request-detail-section request-detail-section--description">
          <h4>{ar ? 'وصف الطلب' : 'Request description'}</h4>
          <p className="tenant-request__text request-detail-description">
            <BilingualDescription text={request.description} />
          </p>
        </section>
      ) : null}
      {(request.photoCount && !request.cancelSign) || request.media?.length ? (
        <section className="request-detail-section request-detail-section--attachments">
          <h4>{ar ? 'الصور والمرفقات' : 'Photos and attachments'}</h4>
      {request.photoCount && !request.cancelSign ? (
        <div className="handover-shots tenant-request__photos">
          {Array.from({ length: request.photoCount }, (_, index) => {
            const href = `/api/tenant/requests/${encodeURIComponent(request.id)}/photos/${index}`;
            return (
              <a
                key={index}
                className="handover-shots__item"
                href={href}
                target="_blank"
                rel="noreferrer"
              >
                <img
                  src={href}
                  alt={ar ? `صورة ${index + 1}` : `Photo ${index + 1}`}
                  loading="lazy"
                />
              </a>
            );
          })}
        </div>
      ) : null}
      <RequestMediaGallery requestId={request.id} media={request.media} ar={ar} />
        </section>
      ) : null}
      {groupReplies ? replies : null}
      </div>
      ) : null}
      {!groupReplies ? replies : null}
    </>
  );
}


export function tenantCanPayMaintenance(request: TenantRequest): boolean {
  return Boolean(
    request.type === 'maintenance' &&
      request.charge &&
      !request.charge.paidAt &&
      !request.charge.cancelledAt &&
      request.status !== 'cancelled' &&
      request.status !== 'rejected',
  );
}

function TenantRequestItem({
  request,
  locale,
  paymentReturn = false,
  focused = false,
  onClosed,
}: {
  request: TenantRequest;
  locale: 'ar' | 'en';
  paymentReturn?: boolean;
  focused?: boolean;
  onClosed?: () => void;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [expanded, setExpanded] = useState(paymentReturn || focused);
  useEffect(() => {
    if (focused) setExpanded(true);
  }, [focused]);
  useEffect(() => {
    if (!focused || !expanded) return;
    const node = document.getElementById(`tenant-request-${request.id}`);
    node?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const area = node?.querySelector('textarea');
    if (area instanceof HTMLTextAreaElement) area.focus();
  }, [focused, expanded, request.id]);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  useEffect(() => {
    if (paymentReturn) setExpanded(true);
  }, [paymentReturn]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'cancel' | 'reply' | 'reject_charge' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = OPEN_TENANT_REQUEST.has(request.status);
  const bodyId = `tenant-request-body-${request.id}`;
  const unit =
    (ar ? request.unitAr || request.unitEn : request.unitEn || request.unitAr) ?? request.unitCode;
  const typeLabel = tenantRequestTypeLabel(request.type, ar);
  const subject = requestSubjectForLocale(request.subject, ar);
  const statusLabel =
    request.cancelledByManagement && request.status === 'cancelled'
      ? ar
        ? 'ملغى'
        : 'Cancelled'
      : request.maintenanceStage && request.maintenanceStage !== 'pending_admin'
        ? MAINTENANCE_STAGES[request.maintenanceStage][ar ? 'ar' : 'en']
        : tenantRequestStatusLabel(request.status, ar);

  async function act(action: 'cancel' | 'reply' | 'reject_charge') {
    if (
      action === 'cancel' &&
      !window.confirm(
        request.type === 'lease_cancel'
          ? ar
            ? 'التراجع عن طلب إلغاء العقد؟ سيُسحب الطلب ما دام المالك لم يعتمدْه.'
            : 'Withdraw the lease cancellation request? You can do this while the landlord has not approved it.'
          : ar
            ? 'سحب هذا الطلب؟'
            : 'Withdraw this request?',
      )
    ) {
      return;
    }
    if (
      action === 'reject_charge' &&
      !window.confirm(
        ar
          ? 'رفض تكلفة الصيانة وإلغاء الطلب؟'
          : 'Reject the maintenance cost and cancel this request?',
      )
    ) {
      return;
    }
    setBusy(action);
    setError(null);
    try {
      await browserNextMutation(`/api/tenant/requests/${encodeURIComponent(request.id)}`, {
        method: 'POST',
        body: JSON.stringify({ action, note: note.trim() || undefined }),
      });
      setNote('');
      if (action === 'cancel' || action === 'reject_charge') {
        const { warmTenantSpace } = await import('@/lib/tenant-space-client-cache');
        await warmTenantSpace(true);
        onClosed?.();
      }
      startRefresh(() => router.refresh());
    } catch (caught) {
      setError(tenantRequestErrorText(caught instanceof ApiError ? caught.code : null, ar));
    } finally {
      setBusy(null);
    }
  }

  return (
    <tbody
      id={`tenant-request-${request.id}`}
      className={`tenant-requests-table__group tenant-request--flow-${
        request.status === 'cancelled' || request.status === 'rejected'
          ? 'cancelled'
          : request.status === 'completed'
            ? 'closed'
            : request.status === 'pending' || request.status === 'draft'
              ? 'unopened'
              : 'referred'
      }${expanded ? ' is-open' : ''}`}
      role="rowgroup"
    >
      <tr className="tenant-requests-table__row" role="row">
        <td role="cell" data-label={ar ? 'النوع' : 'Type'} className="tenant-requests-table__type">
          <div>
            <strong>{typeLabel}</strong>
            {subject && subject !== typeLabel ? (
              <small>
                <bdi>{subject}</bdi>
              </small>
            ) : null}
          </div>
        </td>
        <td role="cell" data-label={ar ? 'المرجع' : 'Reference'}>
          <bdi dir="ltr" className="tenant-requests-table__reference">
            {request.reference}
          </bdi>
        </td>
        <td role="cell" data-label={ar ? 'الوحدة' : 'Unit'}>
          <bdi>{unit || '—'}</bdi>
        </td>
        <td role="cell" data-label={ar ? 'التاريخ' : 'Date'}>
          <time dateTime={request.createdAt}>{requestStamp(request.createdAt, ar)}</time>
        </td>
        <td role="cell" data-label={ar ? 'الحالة' : 'Status'}>
          <span className={statusToneClass(request.status)}>{statusLabel}</span>
        </td>
        <td role="cell" data-label={ar ? 'الإجراءات' : 'Actions'}>
          <div className="tenant-requests-table__actions">
            {tenantCanPayMaintenance(request) ||
            paymentReturn ||
            (request.type === 'maintenance' && request.charge?.receiptNumber) ? (
              <MaintenancePaymentButton
                requestId={request.id}
                locale={locale}
                side="tenant"
                primary
                autoOpen={paymentReturn}
                {...(request.charge?.transfer?.status === 'pending'
                  ? { label: ar ? 'التحويل قيد المراجعة' : 'Transfer under review' }
                  : request.charge?.paidAt
                    ? {
                        label: request.charge.receiptNumber
                          ? ar
                            ? 'إيصال الاستلام'
                            : 'View receipt'
                          : ar
                            ? 'عرض الدفع'
                            : 'View payment',
                      }
                    : {})}
                onChanged={() => startRefresh(() => router.refresh())}
              />
            ) : null}
            {tenantCanPayMaintenance(request) ? (
              <button
                type="button"
                className="button button--danger button--tiny"
                disabled={busy !== null}
                onClick={() => void act('reject_charge')}
              >
                {ar ? 'رفض الطلب' : 'Reject request'}
              </button>
            ) : null}
            <button
              type="button"
              className="button button--quiet"
              aria-expanded={expanded}
              aria-controls={bodyId}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? (ar ? 'إخفاء' : 'Hide') : ar ? 'استعراض' : 'Review'}
            </button>
          </div>
        </td>
      </tr>
      {expanded ? (
        <tr className="tenant-requests-table__details" role="row">
          <td role="cell" colSpan={6}>
            <ul className="tenant-requests tenant-requests--details">
              <li className="tenant-request is-open">
                <div className="tenant-request__body" id={bodyId}>
                  {request.type === 'maintenance' ? (
                    <div className="mw-tenant-summary">
                      <span>
                        {request.status === 'completed'
                          ? ar
                            ? 'اطّلع على صور الإصلاح، وأضف تعليقاً أو قيّم خدمة الصيانة.'
                            : 'View the repair photos, add a comment or rate the maintenance service.'
                          : ar
                            ? 'تابع موعد الصيانة والفني المسؤول ومراحل تنفيذ البلاغ.'
                            : 'Follow the maintenance appointment, responsible technician and progress.'}
                      </span>
                      <button
                        type="button"
                        className="button button--primary button--tiny"
                        onClick={() => setMaintenanceOpen(true)}
                      >
                        {request.status === 'completed'
                          ? ar
                            ? 'متابعة البلاغ وتقييمه'
                            : 'Follow up and rate'
                          : ar
                            ? 'متابعة الصيانة'
                            : 'Follow maintenance'}
                      </button>
                    </div>
                  ) : null}
                  {maintenanceOpen ? (
                    <MaintenanceWorkflowDetail
                      id={request.id}
                      locale={locale}
                      side="tenant"
                      onClose={() => setMaintenanceOpen(false)}
                      onChanged={() => startRefresh(() => router.refresh())}
                    />
                  ) : null}
                  {request.type === 'lease_cancel' && request.cancelSign ? (
                    <LeaseCancelLetter request={request} locale={locale} side="tenant" />
                  ) : null}
                  <RequestSummary request={request} ar={ar} locale={locale} showHead={false} />
                  {open ? (
                    <div className="tenant-request__act">
                      <h4 className="request-detail-heading">
                        {request.type === 'lease_cancel'
                          ? ar
                            ? 'أرسل رسالة في محادثة المتابعة'
                            : 'Send a message in the follow-up chat'
                          : ar
                            ? 'إضافة رد أو مرفق'
                            : 'Add a reply or attachment'}
                      </h4>
                      <textarea
                        className="input"
                        rows={2}
                        maxLength={Math.min(1000, NOTE_TRANSLATE_MAX)}
                        placeholder={
                          ar
                            ? request.type === 'lease_cancel'
                              ? 'اكتب رسالة للمالك…'
                              : 'أضف رداً أو توضيحاً للمالك…'
                            : request.type === 'lease_cancel'
                              ? 'Write a message to the landlord…'
                              : 'Add a reply or detail for the landlord…'
                        }
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                      />
                      <NoteTranslateBar
                        value={note}
                        onChange={setNote}
                        locale={locale}
                        max={Math.min(1000, NOTE_TRANSLATE_MAX)}
                        disabled={busy !== null}
                        service={TENANT_NOTE_SERVICE}
                      />
                      <div className="tenant-request__buttons">
                        <button
                          type="button"
                          className="button button--primary button--tiny"
                          disabled={busy !== null || !note.trim()}
                          onClick={() => void act('reply')}
                        >
                          {busy === 'reply'
                            ? ar
                              ? 'جارٍ الإرسال…'
                              : 'Sending…'
                            : ar
                              ? request.type === 'lease_cancel'
                                ? 'إرسال الرسالة'
                                : 'إرسال الرد'
                              : request.type === 'lease_cancel'
                                ? 'Send message'
                                : 'Send reply'}
                        </button>
                        {tenantCanWithdrawRequest(request) ? (
                          <button
                            type="button"
                            className="button button--quiet button--tiny"
                            disabled={busy !== null}
                            onClick={() => void act('cancel')}
                          >
                            {request.type === 'lease_cancel'
                              ? ar
                                ? 'التراجع عن طلب الإلغاء'
                                : 'Withdraw cancellation'
                              : ar
                                ? 'سحب الطلب'
                                : 'Withdraw'}
                          </button>
                        ) : null}
                        {tenantCanPayMaintenance(request) ? (
                          <button
                            type="button"
                            className="button button--danger button--tiny"
                            disabled={busy !== null}
                            onClick={() => void act('reject_charge')}
                          >
                            {ar ? 'رفض تكلفة الصيانة' : 'Reject maintenance cost'}
                          </button>
                        ) : null}
                        {requestTakesPhotos(request.type) ? (
                          <RequestMediaButton
                            requestId={request.id}
                            stage="report"
                            ar={ar}
                            label={ar ? '📎 إرفاق صورة أو فيديو' : '📎 Add a photo or video'}
                            accept="image/*,video/mp4,video/quicktime,video/webm"
                            onAdded={() => startRefresh(() => router.refresh())}
                          />
                        ) : null}
                      </div>
                      {error ? (
                        <p className="notice notice--error" role="alert">
                          {error}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </li>
            </ul>
          </td>
        </tr>
      ) : null}
    </tbody>
  );
}

export function TenantRequestsList({
  requests,
  locale,
}: {
  requests: TenantRequest[];
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [paymentReturn, setPaymentReturn] = useState<string | null>(null);
  const [filter, setFilter] = useState<OpsColumnTableFilter>(() =>
    emptyOpsColumnFilter('createdAt'),
  );
  const [tab, setTab] = useState<'main' | 'closed'>('main');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [linkedMaintenance, setLinkedMaintenance] = useState<string | null>(null);
  const focusId = new URLSearchParams(useSoftPortalSearch()).get('focus');
  const focusedStatus = focusId
    ? requests.find((item) => item.id === focusId)?.status
    : undefined;

  useEffect(() => {
    if (!focusId || !focusedStatus) return;
    setTab(tenantRequestClosed(focusedStatus) ? 'closed' : 'main');
    setFilter(emptyOpsColumnFilter('createdAt'));
  }, [focusId, focusedStatus]);

  useEffect(() => {
    const sync = () => {
      const params = new URLSearchParams(window.location.search);
      setPaymentReturn(params.get('maintenancePayment'));
      const linked = params.get('maintenance');
      setLinkedMaintenance(linked && /^[0-9a-f-]{36}$/i.test(linked) ? linked : null);
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);

  const linkedDialog = linkedMaintenance ? (
    <MaintenanceWorkflowDetail
      id={linkedMaintenance}
      locale={locale}
      side="tenant"
      onClose={() => {
        setLinkedMaintenance(null);
        const url = new URL(window.location.href);
        url.searchParams.delete('maintenance');
        window.history.replaceState(window.history.state, '', url.toString());
      }}
      onChanged={() => router.refresh()}
    />
  ) : null;

  const syncKey = requests
    .filter(tenantCanPayMaintenance)
    .map((request) => `${request.id}:${request.charge?.expiresAt ?? ''}:${request.charge?.transfer?.status ?? ''}`)
    .join('|');
  useEffect(() => {
    if (!syncKey) return;
    let active = true;
    const due = requests.filter(
      (request) =>
        tenantCanPayMaintenance(request) &&
        request.charge?.transfer?.status !== 'pending' &&
        (!request.charge?.expiresAt || Date.now() >= Date.parse(request.charge.expiresAt)),
    );
    void (async () => {
      let changed = false;
      for (const request of due.slice(0, 5)) {
        try {
          const view = await maintenanceGet<{ state: string }>(
            maintenancePaymentUrl(request.id, 'tenant'),
          );
          if (view.state !== 'unpaid') changed = true;
        } catch {
          /* The scheduled job retries expiration. */
        }
      }
      if (active && changed) router.refresh();
    })();
    return () => {
      active = false;
    };
  }, [syncKey, router]);

  const columns = useMemo(
    () => [
      { key: 'type', label: ar ? 'النوع' : 'Type', kind: 'text' as const },
      { key: 'reference', label: ar ? 'المرجع' : 'Reference', kind: 'text' as const },
      { key: 'unit', label: ar ? 'الوحدة' : 'Unit', kind: 'text' as const },
      { key: 'createdAt', label: ar ? 'التاريخ' : 'Date', kind: 'date' as const },
      { key: 'status', label: ar ? 'الحالة' : 'Status', kind: 'text' as const },
    ],
    [ar],
  );

  const tabbed = useMemo(
    () =>
      requests.filter((request) =>
        tab === 'closed' ? tenantRequestClosed(request.status) : tenantRequestOnMain(request.status),
      ),
    [requests, tab],
  );
  const mainCount = requests.filter((request) => tenantRequestOnMain(request.status)).length;
  const closedCount = requests.filter((request) => tenantRequestClosed(request.status)).length;

  const visible = useMemo(() => {
    const records = tabbed.map((request) => ({
      id: request.id,
      type: tenantRequestTypeLabel(request.type, ar),
      reference: request.reference,
      unit:
        (ar ? request.unitAr || request.unitEn : request.unitEn || request.unitAr) ??
        request.unitCode ??
        '',
      createdAt: request.createdAt.slice(0, 10),
      status:
        request.cancelledByManagement && request.status === 'cancelled'
          ? ar
            ? 'ملغى'
            : 'Cancelled'
          : request.maintenanceStage && request.maintenanceStage !== 'pending_admin'
            ? MAINTENANCE_STAGES[request.maintenanceStage][ar ? 'ar' : 'en']
            : tenantRequestStatusLabel(request.status, ar),
      request,
    }));
    const columnDefs = columns.map((column) => ({
      key: column.key,
      format: column.kind === 'date' ? ('date' as const) : undefined,
    }));
    const matched = records.filter((row) =>
      matchesOpsColumnFilter(row, filter, columnDefs, (item, key) => item[key]),
    );
    return sortOpsColumnRows(
      matched,
      filter,
      ar ? 'ar' : 'en',
      (item, key) => item[key],
      (key) => (key === 'createdAt' ? 'date' : undefined),
    );
  }, [tabbed, filter, ar, columns]);

  if (!requests.length) {
    return (
      <>
        {linkedDialog}
        <p className="dash-alerts__empty">
          {ar
            ? 'لم ترسل أي طلب بعد. يمكنك طلب صيانة أو تأجيل شيك أو إيقافه أو إلغاء العقد، أو تقديم بلاغ عن العقار أو عن أحد العاملين لدى الشركة، ويصل مباشرة إلى المسؤولين.'
            : 'No requests yet. Ask for maintenance, to postpone or stop a cheque, to cancel the lease, or report something about the property or a staff member; it reaches the people in charge directly.'}
        </p>
      </>
    );
  }

  return (
    <div className="tenant-requests-wrap">
      {linkedDialog}
      <div className="tenant-requests__filter" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'main'}
          className={`button button--tiny ${tab === 'main' ? 'button--primary' : 'button--quiet'}`}
          onClick={() => setTab('main')}
        >
          {ar ? `الرئيسية (${mainCount})` : `Main (${mainCount})`}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'closed'}
          className={`button button--tiny ${tab === 'closed' ? 'button--primary' : 'button--quiet'}`}
          onClick={() => setTab('closed')}
        >
          {ar ? `المرفوضة والمغلقة (${closedCount})` : `Rejected and closed (${closedCount})`}
        </button>
      </div>
      <div className="data-table-wrap tenant-table-wrap">
        {opsColumnFilterActive(filter) ? (
          <div className="tenant-table-filter-bar">
            <button
              type="button"
              className="button button--quiet button--sm"
              onClick={() => {
                setFilter(emptyOpsColumnFilter('createdAt'));
                setOpenKey(null);
              }}
            >
              {ar ? 'مسح التصفية' : 'Clear filters'}
            </button>
            <span className="ops-result-count">
              {visible.length} {ar ? 'نتيجة' : 'results'}
            </span>
          </div>
        ) : null}
        <table
          className="data-table tenant-table tenant-requests-table"
          role="table"
          aria-label={ar ? 'طلباتي' : 'My requests'}
          dir={ar ? 'rtl' : 'ltr'}
        >
          <colgroup>
            <col className="tenant-requests-table__col-type" />
            <col className="tenant-requests-table__col-reference" />
            <col className="tenant-requests-table__col-unit" />
            <col className="tenant-requests-table__col-date" />
            <col className="tenant-requests-table__col-status" />
            <col className="tenant-requests-table__col-actions" />
          </colgroup>
          <thead role="rowgroup">
            <tr role="row">
              {columns.map((column) => (
                <OpsThFilterHeader
                  key={column.key}
                  label={column.label}
                  columnKey={column.key}
                  kind={column.kind}
                  ar={ar}
                  filter={filter}
                  openKey={openKey}
                  onOpenKey={setOpenKey}
                  onFilterChange={setFilter}
                />
              ))}
              <th scope="col" role="columnheader">
                {ar ? 'الإجراءات' : 'Actions'}
              </th>
            </tr>
          </thead>
          {visible.length ? (
            visible.map((row) => (
              <TenantRequestItem
                key={row.id}
                request={row.request}
                locale={locale}
                paymentReturn={paymentReturn === row.id && Boolean(row.request.charge)}
                focused={focusId === row.id}
                onClosed={() => setTab('closed')}
              />
            ))
          ) : (
            <tbody role="rowgroup">
              <tr role="row">
                <td role="cell" colSpan={6} className="tenant-requests-table__empty">
                  {tab === 'closed'
                    ? ar
                      ? 'لا طلبات مرفوضة أو مغلقة.'
                      : 'No rejected or closed requests.'
                    : ar
                      ? 'لا مسودات أو طلبات مفتوحة الآن.'
                      : 'No drafts or open requests right now.'}
                </td>
              </tr>
            </tbody>
          )}
        </table>
      </div>
    </div>
  );
}
