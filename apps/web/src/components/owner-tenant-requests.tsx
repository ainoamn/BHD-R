'use client';

import { MaintenancePaymentLinkButton } from '@/components/maintenance-payment-link';
import { MAINTENANCE_STAGES } from '@/lib/maintenance-workflow-shared';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { CurrencyCode } from '@bhd-r/contracts';
import { ListReportButton } from '@/components/list-report-panel';
import { NoteTranslateBar, OWNER_NOTE_SERVICE } from '@/components/note-translate';
import { Link } from '@/i18n/navigation';
import {
  REQUEST_DEPARTMENTS,
  departmentHref,
  ownerRequestDepartment,
  requestWasRouted,
  type RequestDepartment,
} from '@/lib/request-routing-shared';
import '@/app/owner-request-grid.css';
import '@/app/tenant-request-details.css';
import {
  RequestSummary,
  requestStamp,
  tenantCanPayMaintenance,
} from '@/components/tenant-requests-list';
import {
  MaintenanceCancelButton,
  MaintenanceCashButton,
  MaintenancePaymentButton,
} from '@/components/maintenance-payment';
import { maintenanceMethodLabel, maintenanceTime } from '@/lib/maintenance-payment-shared';
import { requestSubjectForLocale } from '@/components/request-description-translation';
import {
  fetchTenantBackground,
  OwnerTenantBackground,
  peekTenantBackground,
} from '@/components/owner-tenant-background';
import { OwnerRequestFilters } from '@/components/owner-request-toolbar';
import { OwnerRequestContact } from '@/components/owner-request-contact';
import { OwnerManualRequestActions } from '@/components/owner-manual-request-actions';
import { opsStatusLabel, opsValueLabel } from '@/lib/ops-localized-values';
import { guidePriorityLabel } from '@/lib/tenant-request-guide';
import { TenantDebtChips } from '@/components/tenant-debt-chips';
import { LeaseCancelLetter } from '@/components/lease-cancel-letter';
import { type DebtWarningItem } from '@/lib/tenant-debt-warning';
import '@/app/tenant-debt-alert.css';
import { ApiError, browserNextMutation } from '@/lib/api';
import { formatMoney, toMinorUnits } from '@/lib/format';
import { NOTE_TRANSLATE_MAX } from '@/lib/note-translation';
import { PENDING_APPROVALS_CHANGED_EVENT } from '@/lib/pending-approvals-shared';
import {
  OPEN_TENANT_REQUEST,
  tenantRequestAwaitsOwnerFollowUp,
  tenantRequestClosed,
  tenantRequestOnMain,
  closureProofMissing,
  requestAwaitsPayment,
  isTenantReport,
  requestChangesCheque,
  requestNeedsCheque,
  tenantCostStatusLabel,
  tenantRequestErrorText,
  tenantRequestStatusLabel,
  tenantRequestTypeLabel,
  type OwnerTenantRequest,
} from '@/lib/tenant-requests-shared';

type Action =
  | 'approve'
  | 'reject'
  | 'in_progress'
  | 'on_hold'
  | 'complete'
  | 'reply'
  | 'emergency_confirm'
  | 'emergency_deny'
  | 'charge_paid';

export type PaymentMethod = 'cash' | 'bank_transfer' | 'card' | 'cheque';

/** A typed amount in minor units, or '0' when it is not a valid amount. */
export function minorOf(value: string, currency: CurrencyCode): string {
  try {
    return toMinorUnits(value, currency);
  } catch {
    return '0';
  }
}

export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, { ar: string; en: string }> = {
  cash: { ar: 'نقداً', en: 'Cash' },
  bank_transfer: { ar: 'تحويل بنكي', en: 'Bank transfer' },
  card: { ar: 'بطاقة', en: 'Card' },
  cheque: { ar: 'شيك', en: 'Cheque' },
};

function ownerStatusClass(status: string): string {
  const tone =
    status === 'approved' || status === 'completed'
      ? 'good'
      : status === 'pending' || status === 'on_hold'
        ? 'warn'
        : status === 'in_progress'
          ? 'info'
          : status === 'rejected' || status === 'cancelled'
            ? 'bad'
            : '';
  return tone ? `tenant-status tenant-status--${tone}` : 'tenant-status';
}

function requestFlowTone(request: OwnerTenantRequest): string {
  const status = request.manual?.status ?? request.status;
  if (status === 'cancelled' || status === 'rejected' || request.cancelledByManagement) {
    return 'cancelled';
  }
  if (requestWasRouted(request) && ownerRequestDepartment(request) === 'maintenance') {
    return 'maintenance';
  }
  if (requestWasRouted(request)) return 'referred';
  if (status === 'pending' || status === 'draft') return 'unopened';
  if (status === 'completed') return 'closed';
  return 'referred';
}

function requestTypeTone(request: OwnerTenantRequest): string {
  const type = request.manual?.type ?? request.type;
  if (type === 'maintenance' || type.startsWith('maintenance')) return 'maintenance';
  if (type === 'lease_cancel' || type.includes('cancel')) return 'cancel';
  if (type === 'lease_renew' || type === 'contract_amend' || type.startsWith('lease')) return 'lease';
  if (type.startsWith('cheque')) return 'cheque';
  if (type === 'payment_arrangement' || type.includes('payment')) return 'payment';
  if (type === 'report_property' || type === 'report_staff') return 'report';
  return 'other';
}

function OwnerRequestItem({
  request,
  locale,
  focused,
  canRecordPayments,
  onChanged,
  departmentView = false,
}: {
  request: OwnerTenantRequest;
  locale: 'ar' | 'en';
  focused: boolean;
  canRecordPayments: boolean;
  onChanged?: (() => void) | undefined;
  departmentView?: boolean;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const refresh = onChanged ?? (() => startRefresh(() => router.refresh()));
  const proofMissing = request.type === 'maintenance' ? closureProofMissing(request.media) : [];
  const [expanded, setExpanded] = useState(false);
  const [opening, setOpening] = useState(false);
  const [note, setNote] = useState('');
  const [date, setDate] = useState(request.proposedDate ?? '');
  const [charged, setCharged] = useState(false);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = OPEN_TENANT_REQUEST.has(request.status);
  const cheque = requestChangesCheque(request.type);
  const currency = (request.currency ?? 'OMR') as CurrencyCode;
  const bodyId = `owner-request-body-${request.id}`;

  useEffect(() => {
    if (!focused) return;
    if (request.manual || peekTenantBackground(request.id)) {
      setExpanded(true);
      return;
    }
    let cancelled = false;
    setOpening(true);
    void fetchTenantBackground(request.id)
      .catch(() => undefined)
      .finally(() => {
        if (cancelled) return;
        setOpening(false);
        setExpanded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [focused, request.id, request.manual]);

  async function toggleExpanded() {
    if (expanded) {
      setExpanded(false);
      return;
    }
    if (request.manual || peekTenantBackground(request.id)) {
      setExpanded(true);
      return;
    }
    setOpening(true);
    try {
      await fetchTenantBackground(request.id);
    } catch {
      /* The opened panel shows the retry state. */
    } finally {
      setOpening(false);
      setExpanded(true);
    }
  }

  async function act(action: Action) {
    if (
      (action === 'reject' || action === 'reply' || action === 'emergency_deny') &&
      !note.trim()
    ) {
      setError(ar ? 'اكتب ملاحظة للمستأجر أولاً.' : 'Write a note for the tenant first.');
      return;
    }
    setBusy(action);
    setError(null);
    try {
      await browserNextMutation(`/api/owner/tenant-requests/${encodeURIComponent(request.id)}`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          note: note.trim() || undefined,
          ...(action === 'approve' &&
          (request.type === 'cheque_postpone' || request.type === 'cheque_advance') &&
          date
            ? { date }
            : {}),
          ...(action === 'approve' && charged ? { tenantPays: true } : {}),
        }),
      });
      setNote('');
      setCharged(false);
      window.dispatchEvent(new Event(PENDING_APPROVALS_CHANGED_EVENT));
      refresh();
    } catch (caught) {
      setError(tenantRequestErrorText(caught instanceof ApiError ? caught.code : null, ar));
    } finally {
      setBusy(null);
    }
  }

  const property = ar
    ? request.propertyNameAr || request.propertyNameEn
    : request.propertyNameEn || request.propertyNameAr;
  const unit =
    (ar ? request.unitAr || request.unitEn : request.unitEn || request.unitAr) ?? request.unitCode;
  const debt: DebtWarningItem[] = request.debtWarnings?.length
    ? request.debtWarnings
    : request.arrearsMinor && BigInt(request.arrearsMinor) > 0n
      ? [{ category: 'other', amountMinor: request.arrearsMinor, currency, overdue: true }]
      : [];
  return (
    <li
      id={`request-${request.id}`}
      className={[
        'tenant-request',
        `tenant-request--flow-${requestFlowTone(request)}`,
        focused ? 'tenant-request--focus' : '',
        expanded ? 'is-open' : '',
        debt.length ? 'tenant-request--debt' : '',
        tenantRequestAwaitsOwnerFollowUp(request) ? 'tenant-request--follow' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="owner-request-grid owner-request-grid__row" role="row">
        <div role="cell" data-label={ar ? 'المستأجر' : 'Tenant'} className="owner-request-grid__tenant">
          <strong>
            {request.tenantName?.trim() ||
              (request.manual
                ? ar
                  ? 'الإدارة'
                  : 'Management'
                : ar
                  ? 'مستأجر'
                  : 'Tenant')}
          </strong>
          <TenantDebtChips items={debt} locale={locale} />
          {tenantRequestAwaitsOwnerFollowUp(request) ? (
            <small className="tenant-request__follow">
              {ar ? 'متابعة جديدة من المستأجر' : 'New tenant follow-up'}
            </small>
          ) : null}
        </div>
        <div role="cell" data-label={ar ? 'النوع' : 'Type'} className="owner-request-grid__stack">
          <strong className={`owner-request-grid__type owner-request-grid__type--${requestTypeTone(request)}`}>
            {request.manual
              ? opsValueLabel(request.manual.type, locale)
              : tenantRequestTypeLabel(request.type, ar)}
          </strong>
          {request.subject ? <small><bdi>{requestSubjectForLocale(request.subject, ar)}</bdi></small> : null}
        </div>
        <div role="cell" data-label={ar ? 'المرجع' : 'Reference'}>
          <bdi dir="ltr" className="owner-request-grid__reference">{request.reference}</bdi>
        </div>
        <div role="cell" data-label={ar ? 'العقار والوحدة' : 'Property and unit'} className="owner-request-grid__stack">
          <span>{property || unit || '—'}</span>
          {property && unit && property !== unit ? <small>{unit}</small> : null}
        </div>
        <div role="cell" data-label={ar ? 'التاريخ' : 'Date'}>
          <time dateTime={request.createdAt}>{requestStamp(request.createdAt, ar)}</time>
        </div>
        <div role="cell" data-label={ar ? 'الحالة' : 'Status'}>
          <span className={ownerStatusClass(request.status)}>
            {request.manual &&
            (request.manual.status === 'draft' || request.manual.status === 'cancelled')
              ? opsStatusLabel(request.manual.status, locale)
              : request.cancelledByManagement && request.status === 'cancelled'
                ? ar
                  ? 'ملغى'
                  : 'Cancelled'
                  : requestAwaitsPayment(request)
                  ? ar
                    ? 'بانتظار الدفع'
                    : 'Awaiting payment'
                  : request.maintenanceStage && request.maintenanceStage !== 'pending_admin'
                    ? MAINTENANCE_STAGES[request.maintenanceStage][ar ? 'ar' : 'en']
                    : tenantRequestStatusLabel(request.status, ar)}
          </span>
        </div>
        <div role="cell" data-label={ar ? 'جهة التحويل' : 'Transferred to'}>
          {requestWasRouted(request) ? (
            departmentView ? (
              <span>
                {ar
                  ? REQUEST_DEPARTMENTS[ownerRequestDepartment(request)].ar
                  : REQUEST_DEPARTMENTS[ownerRequestDepartment(request)].en}
              </span>
            ) : (
              <Link
                className="owner-request-grid__destination"
                href={departmentHref(ownerRequestDepartment(request), request.id)}
                prefetch={false}
              >
                {ar
                  ? REQUEST_DEPARTMENTS[ownerRequestDepartment(request)].ar
                  : REQUEST_DEPARTMENTS[ownerRequestDepartment(request)].en}
              </Link>
            )
          ) : (
            <span className="muted">
              {request.status === 'pending'
                ? ar
                  ? `بعد الاعتماد: ${REQUEST_DEPARTMENTS[ownerRequestDepartment(request)].ar}`
                  : `After approval: ${REQUEST_DEPARTMENTS[ownerRequestDepartment(request)].en}`
                : '—'}
            </span>
          )}
        </div>
        <div role="cell" data-label={ar ? 'الإجراءات' : 'Actions'}>
          <button
            type="button"
            className="button button--quiet"
            aria-expanded={expanded}
            aria-controls={bodyId}
            disabled={opening}
            onPointerEnter={() => {
              if (!request.manual) void fetchTenantBackground(request.id).catch(() => undefined);
            }}
            onClick={() => void toggleExpanded()}
          >
            {opening ? (ar ? 'جارٍ الفتح…' : 'Opening…') : expanded ? (ar ? 'إخفاء' : 'Hide') : ar ? 'استعراض' : 'Review'}
          </button>
        </div>
      </div>
      {expanded ? (
        <div className="tenant-request__body tenant-request__body--owner" id={bodyId}>
          <OwnerRequestContact request={request} locale={locale} />
          {request.type === 'lease_cancel' && request.cancelSign ? (
            <LeaseCancelLetter
              request={request}
              locale={locale}
              side="owner"
              tenantName={request.tenantName}
              propertyLabel={
                [
                  ar
                    ? request.propertyNameAr || request.propertyNameEn
                    : request.propertyNameEn || request.propertyNameAr,
                  ar ? request.unitAr || request.unitEn : request.unitEn || request.unitAr,
                ]
                  .filter(Boolean)
                  .join(' · ') || null
              }
            />
          ) : null}
          <RequestSummary
            request={request}
            ar={ar}
            locale={locale}
            showHead={false}
            groupReplies
            hideUnit
            extra={
              <>
                <div>
                  <dt>{ar ? 'نوع الطلب' : 'Request type'}</dt>
                  <dd>
                    {request.manual
                      ? opsValueLabel(request.manual.type, locale)
                      : tenantRequestTypeLabel(request.type, ar)}
                  </dd>
                </div>
                {!request.guided ? (
                  <div>
                    <dt>{ar ? 'الأولوية' : 'Priority'}</dt>
                    <dd>{guidePriorityLabel(request.priority, ar)}</dd>
                  </div>
                ) : null}
                {request.manual?.dueAt ? (
                  <div>
                    <dt>{ar ? 'تاريخ الاستحقاق' : 'Due date'}</dt>
                    <dd>{requestStamp(request.manual.dueAt, ar)}</dd>
                  </div>
                ) : null}
                {request.arrearsMinor ? (
                  <div className="tenant-request__owes">
                    <dt>{ar ? 'متأخرات على المستأجر' : 'Tenant’s arrears'}</dt>
                    <dd>{formatMoney(request.arrearsMinor, currency, locale)}</dd>
                  </div>
                ) : null}
              </>
            }
          />
          {request.manual ? (
            <OwnerManualRequestActions request={request} locale={locale} onChanged={refresh} />
          ) : (
            <OwnerTenantBackground
              requestId={request.id}
              locale={locale}
              revision={`${request.status}:${request.updatedAt}:${request.charge?.paidAt ?? ''}`}
            />
          )}
          {!request.manual &&
          request.type === 'maintenance' &&
          (open || request.charge || request.tenantCost) ? (
            <div className="maintenance-payment__bar">
              {request.tenantCost ? (
                <span
                  className={
                    request.tenantCost.status === 'accepted'
                      ? 'maintenance-payment__success'
                      : request.tenantCost.status === 'rejected'
                        ? 'maintenance-payment__muted'
                        : 'maintenance-payment__due'
                  }
                >
                  {tenantCostStatusLabel(request.tenantCost, ar)}
                  {request.tenantCost.amountMinor && request.tenantCost.currency
                    ? ` · ${formatMoney(request.tenantCost.amountMinor, request.tenantCost.currency, locale)}`
                    : ''}
                </span>
              ) : null}
              {request.charge ? (
                <>
                  <span>
                    {ar ? 'فاتورة الصيانة ' : 'Maintenance invoice '}
                    <bdi>{request.charge.invoiceNumber}</bdi>
                    {' · '}
                    <strong>
                      {formatMoney(request.charge.amountMinor, request.charge.currency, locale)}
                    </strong>
                  </span>
                  <span
                    className={
                      request.charge.paidAt
                        ? 'maintenance-payment__success'
                        : request.charge.cancelledAt || !open && request.status !== 'completed'
                          ? 'maintenance-payment__muted'
                          : 'maintenance-payment__due'
                    }
                  >
                    {request.charge.paidAt
                      ? `${ar ? 'مسددة' : 'Paid'}${request.charge.paidMethod ? ` (${maintenanceMethodLabel(request.charge.paidMethod, ar)})` : ''}`
                      : request.charge.cancelledAt ||
                          request.status === 'cancelled' ||
                          request.status === 'rejected'
                        ? ar
                          ? 'الفاتورة ملغاة'
                          : 'Invoice cancelled'
                        : request.charge.transfer?.status === 'pending'
                          ? ar
                            ? 'تحويل بنكي بانتظار التأكيد'
                            : 'Bank transfer awaiting confirmation'
                          : ar
                            ? 'مطلوب الدفع من المستأجر'
                            : 'Payment required from tenant'}
                  </span>
                  {tenantCanPayMaintenance(request) && request.charge.expiresAt ? (
                    <span className="maintenance-payment__muted">
                      {ar ? 'آخر موعد: ' : 'Pay by: '}
                      {maintenanceTime(request.charge.expiresAt, ar)}
                    </span>
                  ) : null}
                  {tenantCanPayMaintenance(request) && canRecordPayments ? (
                    <MaintenanceCashButton
                      requestId={request.id}
                      invoiceNumber={request.charge.invoiceNumber}
                      locale={locale}
                      onChanged={refresh}
                    />
                  ) : null}
                  {tenantCanPayMaintenance(request) &&
                  request.charge.transfer?.status !== 'pending' ? (
                    <MaintenancePaymentLinkButton requestId={request.id} locale={locale} />
                  ) : null}
                  {request.charge.transfer ||
                  request.charge.receiptNumber ||
                  (tenantCanPayMaintenance(request) && canRecordPayments) ? (
                    <MaintenancePaymentButton
                      requestId={request.id}
                      locale={locale}
                      side="staff"
                      onChanged={refresh}
                      label={
                        request.charge.transfer?.status === 'pending'
                          ? ar
                            ? 'مراجعة التحويل'
                            : 'Review transfer'
                          : ar
                            ? 'تفاصيل الدفع'
                            : 'Payment details'
                      }
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
          {open && !request.manual ? (
            <div className="tenant-request__act">
              <h4 className="request-detail-heading">
                {ar ? 'الرد واتخاذ القرار' : 'Reply and decision'}
              </h4>
              {request.emergency && request.emergency.verified === null ? (
                <div className="tenant-request__verify">
                  <strong>
                    {ar
                      ? 'طلب مستعجل — تحقّق من صحة الحالة'
                      : 'Urgent request — verify the situation'}
                  </strong>
                  <div className="tenant-request__buttons">
                    <button
                      type="button"
                      className="button button--primary button--tiny"
                      disabled={busy !== null}
                      onClick={() => void act('emergency_confirm')}
                    >
                      {ar ? 'تأكيد أنه مستعجل' : 'Confirm urgent'}
                    </button>
                    <button
                      type="button"
                      className="button button--quiet button--tiny"
                      disabled={busy !== null}
                      onClick={() => void act('emergency_deny')}
                    >
                      {ar ? 'ليس مستعجلاً (اكتب السبب)' : 'Not urgent (write why)'}
                    </button>
                  </div>
                </div>
              ) : null}
              {request.type === 'maintenance' && request.status === 'pending' && !request.charge ? (
                <fieldset className="tenant-request__cost">
                  <label className="tenant-request-form__check">
                    <input
                      type="checkbox"
                      checked={charged}
                      onChange={(event) => setCharged(event.target.checked)}
                    />
                    <span>
                      {ar
                        ? 'الصيانة على حساب المستأجر (تكلفة يدفعها)'
                        : 'The tenant pays for this maintenance'}
                    </span>
                  </label>
                  {charged ? (
                    <p className="muted">
                      {ar
                        ? 'يُرسل الطلب أولاً إلى فريق الصيانة لتقييم الضرر وتحديد التكلفة. بعد اعتماد الفريق يصل المبلغ للمستأجر للسداد أو رفض الطلب.'
                        : 'The request first goes to the maintenance team to assess the damage and set the cost. After they approve it, the tenant can pay or reject the request.'}
                    </p>
                  ) : null}
                </fieldset>
              ) : null}
              {requestNeedsCheque(request.type) && !cheque && request.status === 'pending' ? (
                <p className="muted">
                  {ar
                    ? 'الموافقة هنا تسجّل موافقتك على الطلب. نفّذ الإجراء المالي أو تعديل الشيك من سجل الشيكات، ثم أكمل الطلب.'
                    : 'Approving here records your agreement. Carry out the financial action or cheque change in the cheque register, then complete the request.'}
                </p>
              ) : null}
              {(request.type === 'cheque_postpone' || request.type === 'cheque_advance') &&
              request.status === 'pending' ? (
                <label className="tenant-request__date">
                  <span>
                    {ar ? 'تاريخ الشيك الجديد عند الموافقة' : 'New cheque date if approved'}
                  </span>
                  <input
                    className="input"
                    type="date"
                    dir="ltr"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                  />
                </label>
              ) : null}
              {request.type === 'maintenance' && requestWasRouted(request) ? (
                <div className="tenant-request__verify">
                  <span>
                    {ar
                      ? 'تُتابع مواعيد الصيانة وتعيين الفني وإغلاق البلاغ من صفحة الصيانة.'
                      : 'Appointments, technician assignment and closure are managed on the maintenance page.'}
                  </span>
                  <Link
                    className="button button--primary button--tiny"
                    href={departmentHref('maintenance', request.id)}
                    prefetch={false}
                  >
                    {ar ? 'فتح في الصيانة' : 'Open in maintenance'}
                  </Link>
                </div>
              ) : null}
              <textarea
                className="input"
                rows={2}
                maxLength={Math.min(1000, NOTE_TRANSLATE_MAX)}
                placeholder={
                  ar
                    ? 'ملاحظة أو رد للمستأجر (مطلوب عند الرفض)…'
                    : 'Note for the tenant (required to reject)…'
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
                service={OWNER_NOTE_SERVICE}
              />
              <div className="tenant-request__buttons">
                {request.status === 'pending' ? (
                  <button
                    type="button"
                    className="button button--primary button--tiny"
                    disabled={busy !== null}
                    onClick={() => void act('approve')}
                  >
                    {cheque
                      ? request.type === 'cheque_postpone'
                        ? ar
                          ? 'موافقة وتأجيل الشيك'
                          : 'Approve and move the cheque'
                        : request.type === 'cheque_advance'
                          ? ar
                            ? 'موافقة وتقديم موعد الشيك'
                            : 'Approve and bring the cheque forward'
                          : ar
                            ? 'موافقة وإيقاف الشيك'
                            : 'Approve and stop the cheque'
                      : charged
                        ? ar
                          ? 'موافقة وإرسال للصيانة للتقييم'
                          : 'Approve and send for assessment'
                        : isTenantReport(request.type)
                          ? ar
                            ? 'تأكيد الاستلام والمتابعة'
                            : 'Acknowledge and follow up'
                          : ar
                            ? 'موافقة'
                            : 'Approve'}
                  </button>
                ) : null}
                {!cheque && request.type !== 'maintenance' && request.status !== 'in_progress' ? (
                  <button
                    type="button"
                    className="button button--quiet button--tiny"
                    disabled={busy !== null}
                    onClick={() => void act('in_progress')}
                  >
                    {ar ? 'قيد التنفيذ' : 'In progress'}
                  </button>
                ) : null}
                {!cheque && request.type !== 'maintenance' && request.status !== 'pending' ? (
                  <button
                    type="button"
                    className="button button--quiet button--tiny"
                    disabled={busy !== null || proofMissing.length > 0}
                    title={
                      proofMissing.length
                        ? ar
                          ? 'أرفق صورة بعد الإصلاح وسيلفي من أنجز العمل أولاً'
                          : 'Attach the after photo and the selfie first'
                        : undefined
                    }
                    onClick={() => void act('complete')}
                  >
                    {proofMissing.length
                      ? ar
                        ? '🔒 تم الإنجاز (يلزم الإثبات)'
                        : '🔒 Completed (proof needed)'
                      : ar
                        ? 'تم الإنجاز'
                        : 'Completed'}
                  </button>
                ) : null}
                {request.status !== 'on_hold' &&
                !(request.type === 'maintenance' && requestWasRouted(request)) ? (
                  <button
                    type="button"
                    className="button button--quiet button--tiny"
                    disabled={busy !== null}
                    onClick={() => void act('on_hold')}
                  >
                    {ar ? 'تعليق' : 'On hold'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="button button--quiet button--tiny"
                  disabled={busy !== null}
                  onClick={() => void act('reply')}
                >
                  {ar ? 'رد فقط' : 'Reply only'}
                </button>
                <button
                  type="button"
                  className="button button--danger button--tiny"
                  disabled={busy !== null}
                  onClick={() => void act('reject')}
                >
                  {ar ? 'رفض' : 'Reject'}
                </button>
                {request.type === 'maintenance' && open && !request.charge?.paidAt ? (
                  <MaintenanceCancelButton
                    requestId={request.id}
                    locale={locale}
                    hasInvoice={Boolean(request.charge)}
                    note={note}
                    onChanged={refresh}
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
      ) : null}
    </li>
  );
}

export function OwnerTenantRequests({
  requests,
  locale,
  focus,
  canRecordPayments,
  onChanged,
  showReports = true,
  department,
}: {
  requests: OwnerTenantRequest[];
  locale: 'ar' | 'en';
  focus: string | null;
  canRecordPayments: boolean;
  /** Reload after an action when the list is not server-rendered. */
  onChanged?: () => void;
  showReports?: boolean;
  department?: RequestDepartment;
}) {
  const ar = locale === 'ar';
  const requestStatus = (item: OwnerTenantRequest) => item.manual?.status ?? item.status;
  const [filter, setFilter] = useState<'main' | 'reports' | 'follow' | 'closed'>(() => {
    const target = focus ? requests.find((item) => item.id === focus) : null;
    return target && tenantRequestClosed(requestStatus(target)) ? 'closed' : 'main';
  });
  const reports = requests.filter(
    (item) => isTenantReport(item.type) && tenantRequestOnMain(requestStatus(item)),
  );
  const followUps = requests.filter((item) => tenantRequestAwaitsOwnerFollowUp(item));
  const shown = (
    filter === 'main'
      ? requests.filter((item) => tenantRequestOnMain(requestStatus(item)))
      : filter === 'reports'
        ? reports
        : filter === 'follow'
          ? followUps
          : requests.filter((item) => tenantRequestClosed(requestStatus(item)))
  )
    .slice()
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const openCount = requests.filter((item) => tenantRequestOnMain(requestStatus(item))).length;
  const closedCount = requests.filter((item) => tenantRequestClosed(requestStatus(item))).length;

  useEffect(() => {
    if (!focus) return;
    document.getElementById(`request-${focus}`)?.scrollIntoView({ block: 'center' });
  }, [focus]);

  return (
    <>
      <OwnerRequestFilters>
      <div className="tenant-requests__filter" role="tablist">
        <ListReportButton
          locale={locale}
          title={ar ? 'تقرير طلبات المستأجرين' : 'Tenant requests report'}
          subtitle={ar ? 'الطلبات الظاهرة في التصفية الحالية' : 'Requests in the current filter'}
          columns={
            ar
              ? ['المرجع', 'الموضوع', 'النوع', 'المستأجر', 'رقم الهاتف', 'العقار', 'الحالة']
              : ['Reference', 'Subject', 'Type', 'Tenant', 'Phone number', 'Property', 'Status']
          }
          rows={shown.map((request) => [
            request.reference,
            request.subject,
            request.manual
              ? opsValueLabel(request.manual.type, locale)
              : tenantRequestTypeLabel(request.type, ar),
            request.tenantName || '—',
            request.contact?.phone || '—',
            (ar ? request.propertyNameAr : request.propertyNameEn) || request.propertyNameAr || '—',
            request.manual &&
            (request.manual.status === 'draft' || request.manual.status === 'cancelled')
              ? opsStatusLabel(request.manual.status, locale)
              : request.cancelledByManagement && request.status === 'cancelled'
                ? ar
                  ? 'ملغى'
                  : 'Cancelled'
                : tenantRequestStatusLabel(request.status, ar),
          ])}
        />
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'main'}
          className={`button button--tiny ${filter === 'main' ? 'button--primary' : 'button--quiet'}`}
          onClick={() => setFilter('main')}
        >
          {ar ? `الرئيسية (${openCount})` : `Main (${openCount})`}
        </button>
        {showReports ? (
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'reports'}
            className={`button button--tiny ${filter === 'reports' ? 'button--primary' : 'button--quiet'}`}
            onClick={() => setFilter('reports')}
          >
            {ar ? `البلاغات (${reports.length})` : `Reports (${reports.length})`}
          </button>
        ) : null}
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'follow'}
          className={`button button--tiny ${filter === 'follow' ? 'button--primary' : 'button--quiet'}`}
          onClick={() => setFilter('follow')}
        >
          {ar ? `المتابعة (${followUps.length})` : `Follow-up (${followUps.length})`}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'closed'}
          className={`button button--tiny ${filter === 'closed' ? 'button--primary' : 'button--quiet'}`}
          onClick={() => setFilter('closed')}
        >
          {ar ? `المرفوضة والمغلقة (${closedCount})` : `Rejected and closed (${closedCount})`}
        </button>
      </div>
      </OwnerRequestFilters>
      <ul className="owner-request-legend" aria-label={ar ? 'دليل الألوان' : 'Colour guide'}>
        <li className="owner-request-legend__item owner-request-legend__item--unopened">
          {ar ? 'لم يُفتح' : 'Not opened'}
        </li>
        <li className="owner-request-legend__item owner-request-legend__item--referred">
          {ar ? 'فُتح وأُحيل' : 'Opened and referred'}
        </li>
        <li className="owner-request-legend__item owner-request-legend__item--maintenance">
          {ar ? 'حُوّل للصيانة' : 'Sent to maintenance'}
        </li>
        <li className="owner-request-legend__item owner-request-legend__item--cancelled">
          {ar ? 'ملغى' : 'Cancelled'}
        </li>
      </ul>
      {shown.length ? (
        <div
          className="owner-request-grid-wrap"
          role="table"
          aria-label={ar ? 'طلبات وبلاغات المستأجرين' : 'Tenant requests and reports'}
          dir={ar ? 'rtl' : 'ltr'}
        >
          <div className="owner-request-grid owner-request-grid__head" role="row">
            {(ar
              ? ['المستأجر', 'النوع', 'المرجع', 'العقار والوحدة', 'التاريخ', 'الحالة', 'جهة التحويل', 'الإجراءات']
              : ['Tenant', 'Type', 'Reference', 'Property and unit', 'Date', 'Status', 'Transferred to', 'Actions']
            ).map((label) => (
              <div role="columnheader" key={label}>
                {label}
              </div>
            ))}
          </div>
          <ul className="tenant-requests owner-request-grid__list" role="rowgroup">
            {shown.map((request) => (
              <OwnerRequestItem
                key={request.id}
                request={request}
                locale={locale}
                focused={request.id === focus}
                canRecordPayments={canRecordPayments}
                onChanged={onChanged}
                departmentView={Boolean(department)}
              />
            ))}
          </ul>
        </div>
      ) : (
        <p className="dash-alerts__empty">
          {filter === 'closed'
            ? ar
              ? 'لا طلبات مرفوضة أو مغلقة.'
              : 'No rejected or closed requests.'
            : filter === 'follow'
              ? ar
                ? 'لا طلبات بانتظار المتابعة الآن.'
                : 'No requests waiting for follow-up.'
              : ar
                ? 'لا مسودات أو طلبات مفتوحة الآن.'
                : 'No drafts or open requests right now.'}
        </p>
      )}
    </>
  );
}
