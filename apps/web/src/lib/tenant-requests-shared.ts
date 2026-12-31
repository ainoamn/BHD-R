/** Client-safe shapes and labels for the requests a tenant sends their landlord about a lease. */

import type { ChargePayment } from '@/lib/tenant-charges-shared';
import { maintenanceStage, type MaintenanceStage } from '@/lib/maintenance-workflow-shared';
import type { DebtWarningItem } from '@/lib/tenant-debt-warning';
import { leaseCancelSignOf, type LeaseCancelSign } from '@/lib/lease-cancel-undertaking';

export type { LeaseCancelSign };

export const TENANT_REQUEST_TYPES = [
  'maintenance',
  'cheque_postpone',
  'cheque_advance',
  'cheque_prepay',
  'cheque_paid',
  'cheque_stop',
  'cheque_hold',
  'cheque_release',
  'cheque_replace',
  'cheque_split',
  'cheque_merge',
  'cheque_return',
  'cheque_correct',
  'cheque_receipt',
  'cheque_dispute',
  'cheque_other',
  'lease_cancel',
  'lease_renew',
  'contract_amend',
  'payment_arrangement',
  'report_property',
  'report_staff',
  'other',
] as const;
export type TenantRequestType = (typeof TENANT_REQUEST_TYPES)[number];

/** What makes a maintenance request urgent enough to bypass the arrears rule. */
export const EMERGENCY_SCOPES = ['building', 'safety', 'occupants'] as const;
export type EmergencyScope = (typeof EMERGENCY_SCOPES)[number];

/** Photos a tenant may attach to a maintenance request or a report. */
export const TENANT_REQUEST_PHOTOS_MAX = 4;

export const TENANT_REQUEST_SOURCE = 'tenant_portal';

/**
 * Photos and videos added to a request after it is sent: the tenant's own (`report`), the
 * maintenance team's while working (`work`), and the closing proof — a photo of the fixed problem
 * (`after`) and a selfie of whoever fixed it (`selfie`).
 */
export const REQUEST_MEDIA_STAGES = ['report', 'work', 'after', 'selfie'] as const;
export type RequestMediaStage = (typeof REQUEST_MEDIA_STAGES)[number];
export const REQUEST_MEDIA_MAX = 16;
/** Uploads go through one serverless request, whose body cannot pass 4.5 MB. */
export const REQUEST_VIDEO_MAX_BYTES = 4_000_000;
export const REQUEST_PHOTO_UPLOAD_MAX_BYTES = 4_000_000;

export type RequestMedia = {
  id: string;
  kind: 'photo' | 'video' | 'document';
  stage: RequestMediaStage;
  by: 'tenant' | 'team';
  name: string | null;
  at: string;
};

export function isRequestMediaStage(value: unknown): value is RequestMediaStage {
  return typeof value === 'string' && (REQUEST_MEDIA_STAGES as readonly string[]).includes(value);
}

/** What the team still owes before a maintenance request may be closed. */
export function closureProofMissing(media: readonly RequestMedia[]): Array<'after' | 'selfie'> {
  const has = (stage: RequestMediaStage) =>
    media.some((item) => item.stage === stage && item.kind === 'photo' && item.by === 'team');
  return (['after', 'selfie'] as const).filter((stage) => !has(stage));
}

export function requestMediaStageLabel(stage: RequestMediaStage, ar: boolean): string {
  const labels: Record<RequestMediaStage, { ar: string; en: string }> = {
    report: { ar: 'من المستأجر', en: 'From the tenant' },
    work: { ar: 'أثناء العمل', en: 'During the work' },
    after: { ar: 'بعد الإصلاح', en: 'After the fix' },
    selfie: { ar: 'سيلفي من أنجز العمل', en: 'Selfie of who fixed it' },
  };
  return ar ? labels[stage].ar : labels[stage].en;
}

export type TenantRequestStatus =
  | 'draft'
  | 'pending'
  | 'approved'
  | 'in_progress'
  | 'on_hold'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export const OPEN_TENANT_REQUEST: ReadonlySet<string> = new Set([
  'pending',
  'approved',
  'in_progress',
  'on_hold',
]);

export const MAIN_TENANT_REQUEST: ReadonlySet<string> = new Set(['draft', ...OPEN_TENANT_REQUEST]);

export const CLOSED_TENANT_REQUEST: ReadonlySet<string> = new Set([
  'completed',
  'rejected',
  'cancelled',
]);

export function tenantRequestClosed(status: string): boolean {
  return CLOSED_TENANT_REQUEST.has(status);
}

export function tenantRequestOnMain(status: string): boolean {
  return !tenantRequestClosed(status) && MAIN_TENANT_REQUEST.has(status);
}

export function lastTenantRequestReply(replies: TenantRequestReply[] | undefined) {
  return replies?.length ? replies[replies.length - 1]! : null;
}

/** The tenant wrote last, so the landlord still has a follow-up to read. */
export function tenantRequestAwaitsOwnerFollowUp(request: {
  status: string;
  replies?: TenantRequestReply[];
}): boolean {
  if (!OPEN_TENANT_REQUEST.has(request.status)) return false;
  return lastTenantRequestReply(request.replies)?.by === 'tenant';
}

export type TenantRequestReply = {
  at: string;
  by: 'tenant' | 'owner';
  name: string | null;
  note: string;
  /** The status the owner moved the request to with this reply. */
  status?: TenantRequestStatus;
};

export type TenantRequest = {
  id: string;
  organizationId: string;
  reference: string;
  type: TenantRequestType;
  subject: string;
  description: string | null;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: TenantRequestStatus;
  createdAt: string;
  updatedAt: string;
  leaseId: string | null;
  contractId: string | null;
  chequeId: string | null;
  chequeNumber: string | null;
  chequeDueOn: string | null;
  chequeAmountMinor: string | null;
  currency: string | null;
  proposedDate: string | null;
  unitCode: string | null;
  unitAr: string | null;
  unitEn: string | null;
  replies: TenantRequestReply[];
  /** An urgent maintenance request about the building or people's safety, and management's check. */
  emergency: { scope: EmergencyScope; verified: boolean | null } | null;
  photoCount: number;
  /** For a report about the company's staff: who it is about, as the tenant wrote it. */
  staffName: string | null;
  category?: string | null;
  specifics?: Record<string, string>;
  guided?: boolean;
  /** Maintenance accepted at the tenant's cost, billed as an invoice on the lease. */
  charge: TenantRequestCharge | null;
  /** Tenant-paid maintenance: assessment by the team, then the tenant pays or rejects. */
  tenantCost: TenantCostQuote | null;
  cancelledByManagement?: boolean;
  routed?: boolean;
  maintenanceStage?: MaintenanceStage;
  media: RequestMedia[];
  /** Electronic undertaking signed before a lease-cancellation request was sent. */
  cancelSign?: LeaseCancelSign | null;
};

export type TenantCostStatus =
  | 'awaiting_assessment'
  | 'awaiting_tenant'
  | 'accepted'
  | 'rejected';

export type TenantCostLine = {
  description: string;
  amountMinor: string;
};

export type TenantCostQuote = {
  status: TenantCostStatus;
  requestedAt: string;
  assessedAt?: string | null;
  assessmentNote?: string | null;
  amountMinor?: string | null;
  subtotalMinor?: string | null;
  taxMinor?: string | null;
  taxRatePercent?: number | null;
  currency?: string | null;
  lines?: TenantCostLine[];
  tenantDecidedAt?: string | null;
  tenantNote?: string | null;
};

export function vatMinorOn(subtotalMinor: bigint, ratePercent: number): bigint {
  if (subtotalMinor <= 0n || !(ratePercent > 0)) return 0n;
  return (subtotalMinor * BigInt(Math.round(ratePercent * 10))) / 1000n;
}

export type TenantRequestCharge = {
  invoiceId: string;
  invoiceNumber: string;
  amountMinor: string;
  currency: string;
  payment: ChargePayment;
  dueOn: string;
  paidAt: string | null;
  expiresAt?: string | null;
  cancelledAt?: string | null;
  paidMethod?: string | null;
  receiptNumber?: string | null;
  transfer?: MaintenanceTransfer | null;
};

export type MaintenanceTransfer = {
  id: string;
  status: 'pending' | 'confirmed' | 'rejected';
  submittedAt: string;
  reference: string | null;
  fileName: string;
  rejection?: string | null;
};

/** Working days in Oman (three by default); Friday and Saturday are the weekend. */
export function maintenancePaymentDeadline(from: Date, days = 3): string {
  const offset = 4 * 3_600_000;
  let local = from.getTime() + offset;
  let counted = 0;
  while (counted < days) {
    local += 86_400_000;
    const day = new Date(local).getUTCDay();
    if (day !== 5 && day !== 6) counted++;
  }
  return new Date(local - offset).toISOString();
}

/** A request as the landlord's team sees it, with who sent it and from which property. */
export type OwnerTenantRequest = TenantRequest & {
  tenantName: string | null;
  propertyId: string | null;
  propertyNameAr: string | null;
  propertyNameEn: string | null;
  /** What the tenant is late on for this lease, when anything. */
  arrearsMinor: string | null;
  /** Overdue amounts and unpaid service bills across the tenant's visible leases. */
  debtWarnings?: DebtWarningItem[];
  contact?: OwnerRequestContact;
  manual?: { type: string; status: string; dueAt: string | null };
};

export type OwnerRequestContact = {
  tenantName: string | null;
  phone: string | null;
  altPhones: string[];
  email: string | null;
  propertyNameAr: string | null;
  propertyNameEn: string | null;
  propertySerial: string | null;
  propertyKind: string | null;
  address: string | null;
  buildingNumber: string | null;
  unitAr: string | null;
  unitEn: string | null;
  unitCode: string | null;
  floor: string | null;
  leaseStartsOn: string | null;
  leaseEndsOn: string | null;
};

const TYPE_LABEL: Record<TenantRequestType, { ar: string; en: string }> = {
  maintenance: { ar: 'طلب صيانة', en: 'Maintenance' },
  cheque_postpone: { ar: 'تأجيل شيك', en: 'Postpone a cheque' },
  cheque_advance: { ar: 'تقديم موعد صرف الشيك', en: 'Bring forward a cheque' },
  cheque_prepay: { ar: 'دفع مقدم لقيمة الشيك', en: 'Prepay a cheque' },
  cheque_paid: { ar: 'الإبلاغ عن دفع قيمة الشيك', en: 'Report a cheque as paid' },
  cheque_stop: { ar: 'إيقاف شيك', en: 'Stop a cheque' },
  cheque_hold: { ar: 'تعليق صرف الشيك مؤقتاً', en: 'Temporarily hold a cheque' },
  cheque_release: { ar: 'رفع التعليق عن الشيك', en: 'Release a held cheque' },
  cheque_replace: { ar: 'استبدال الشيك', en: 'Replace a cheque' },
  cheque_split: { ar: 'تقسيم الشيك إلى أقساط', en: 'Split a cheque into instalments' },
  cheque_merge: { ar: 'دمج الشيك مع شيكات أخرى', en: 'Combine cheques' },
  cheque_return: { ar: 'استرداد الشيك', en: 'Return a cheque' },
  cheque_correct: { ar: 'تصحيح بيانات الشيك', en: 'Correct cheque details' },
  cheque_receipt: { ar: 'طلب إيصال أو نسخة من الشيك', en: 'Request a receipt or cheque copy' },
  cheque_dispute: { ar: 'الاعتراض على الشيك', en: 'Dispute a cheque' },
  cheque_other: { ar: 'إجراء آخر على الشيك', en: 'Other cheque action' },
  lease_cancel: { ar: 'إلغاء عقد الإيجار', en: 'Cancel the lease' },
  lease_renew: { ar: 'تجديد عقد الإيجار', en: 'Renew the lease' },
  contract_amend: { ar: 'تعديل بنود العقد', en: 'Amend the contract' },
  payment_arrangement: { ar: 'ترتيب سداد / تقسيط', en: 'Payment arrangement' },
  report_property: { ar: 'بلاغ عن العقار', en: 'Report about the property' },
  report_staff: { ar: 'بلاغ عن موظف لدى الشركة', en: 'Report about a staff member' },
  other: { ar: 'طلب آخر', en: 'Other request' },
};

const TYPE_HINT: Record<TenantRequestType, { ar: string; en: string }> = {
  maintenance: {
    ar: 'صف العطل ومكانه في العقار، ومتى يناسبك حضور الفني.',
    en: 'Describe the fault, where it is, and when a technician may come.',
  },
  cheque_postpone: {
    ar: 'اختر الشيك والتاريخ الجديد الذي تقترحه، واذكر السبب.',
    en: 'Pick the cheque and the new date you propose, with the reason.',
  },
  cheque_advance: {
    ar: 'حدّد التاريخ الأسبق الذي ترغب بصرف الشيك فيه.',
    en: 'Specify the earlier date on which you would like the cheque collected.',
  },
  cheque_prepay: {
    ar: 'اذكر كيف ومتى ترغب بسداد قيمة الشيك قبل استحقاقه.',
    en: 'Explain how and when you would like to pay this cheque before its due date.',
  },
  cheque_paid: {
    ar: 'أدخل بيانات الدفع وأرفق ما يثبت سداد قيمة الشيك.',
    en: 'Enter the payment details and attach proof that you paid this cheque.',
  },
  cheque_hold: {
    ar: 'اذكر سبب تعليق صرف الشيك مؤقتاً.',
    en: 'Explain why collection of this cheque should be temporarily held.',
  },
  cheque_release: {
    ar: 'اذكر تفاصيل طلبك لرفع التعليق عن الشيك.',
    en: 'Give the details of your request to release this cheque.',
  },
  cheque_replace: {
    ar: 'اذكر سبب استبدال الشيك وبيانات الشيك البديل إن توفرت.',
    en: 'Explain why the cheque should be replaced and give any replacement details.',
  },
  cheque_split: {
    ar: 'اذكر عدد الأقساط والمبالغ والمواعيد التي تقترحها.',
    en: 'Give the number of instalments and the amounts and dates you propose.',
  },
  cheque_merge: {
    ar: 'اذكر أرقام الشيكات الأخرى التي ترغب بدمجها مع هذا الشيك.',
    en: 'List the other cheque numbers you would like to combine with this one.',
  },
  cheque_return: {
    ar: 'اذكر سبب طلب استرداد الشيك والوقت المناسب لاستلامه.',
    en: 'Explain why you need the cheque back and when you can collect it.',
  },
  cheque_correct: {
    ar: 'حدّد البيانات غير الصحيحة والتصحيح المطلوب.',
    en: 'Identify the incorrect details and the correction needed.',
  },
  cheque_receipt: {
    ar: 'حدّد المستند الذي تحتاجه لهذا الشيك.',
    en: 'Specify which document you need for this cheque.',
  },
  cheque_dispute: {
    ar: 'اشرح سبب اعتراضك على هذا الشيك.',
    en: 'Explain why you dispute this cheque.',
  },
  cheque_other: {
    ar: 'وضّح الإجراء الذي تطلبه لهذا الشيك.',
    en: 'Explain the action you are requesting for this cheque.',
  },
  cheque_stop: {
    ar: 'اختر الشيك واذكر سبب طلب إيقافه وكيف ستسدد قيمته.',
    en: 'Pick the cheque, why it should be stopped and how you will pay it.',
  },
  lease_cancel: {
    ar: 'اذكر تاريخ الإخلاء الذي تقترحه وسبب الإلغاء. تُطبّق شروط الإنهاء في العقد.',
    en: 'Give the move-out date you propose and the reason. The contract’s exit terms apply.',
  },
  lease_renew: {
    ar: 'اذكر المدة التي ترغب بالتجديد لها وأي شروط تقترحها.',
    en: 'Say how long you would like to renew for and any terms you propose.',
  },
  contract_amend: {
    ar: 'حدّد البند الذي تريد تعديله والصياغة التي تقترحها.',
    en: 'Name the clause to change and the wording you propose.',
  },
  payment_arrangement: {
    ar: 'اذكر المبلغ والجدول الذي تقترحه للسداد.',
    en: 'Give the amount and the schedule you propose.',
  },
  report_property: {
    ar: 'صف ما لاحظته في العقار (مخالفة، إزعاج، خطر، ضرر في المرافق المشتركة) ومكانه ووقته، وأرفق صوراً إن أمكن.',
    en: 'Describe what you noticed at the property (a violation, nuisance, hazard or damage to shared areas), where and when, with photos if you can.',
  },
  report_staff: {
    ar: 'اذكر اسم الموظف أو وصفه، وما حدث ومتى. يصل البلاغ إلى إدارة الشركة فقط ويُعامل بسرية.',
    en: 'Name or describe the staff member, what happened and when. Only the company’s management sees it, in confidence.',
  },
  other: { ar: 'اكتب طلبك بوضوح.', en: 'Write your request clearly.' },
};

const EMERGENCY_LABEL: Record<EmergencyScope, { ar: string; en: string }> = {
  building: {
    ar: 'سلامة المبنى (تسرب، كهرباء، حريق، انهيار)',
    en: 'The building (leak, power, fire, structure)',
  },
  safety: { ar: 'خطر على السلامة العامة', en: 'A public-safety hazard' },
  occupants: { ar: 'خطر على القاطنين في المبنى', en: 'A danger to the building’s occupants' },
};

export function emergencyScopeLabel(scope: EmergencyScope, ar: boolean): string {
  return ar ? EMERGENCY_LABEL[scope].ar : EMERGENCY_LABEL[scope].en;
}

/** Reports carry no lease effect: they go to the people who manage the property or the staff. */
export function isTenantReport(type: TenantRequestType): boolean {
  return type === 'report_property' || type === 'report_staff';
}

/** Every request type accepts attachments. */
export function requestTakesPhotos(type: TenantRequestType): boolean {
  return isTenantRequestType(type);
}

const STATUS_LABEL: Record<TenantRequestStatus, { ar: string; en: string }> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  pending: { ar: 'بانتظار رد المالك', en: 'Awaiting the landlord' },
  approved: { ar: 'تمت الموافقة', en: 'Approved' },
  in_progress: { ar: 'قيد التنفيذ', en: 'In progress' },
  on_hold: { ar: 'معلّق', en: 'On hold' },
  completed: { ar: 'مكتمل', en: 'Completed' },
  rejected: { ar: 'مرفوض', en: 'Rejected' },
  cancelled: { ar: 'ألغاه المستأجر', en: 'Withdrawn' },
};

export function tenantRequestTypeLabel(type: TenantRequestType, ar: boolean): string {
  return ar ? TYPE_LABEL[type].ar : TYPE_LABEL[type].en;
}

export function tenantRequestTypeHint(type: TenantRequestType, ar: boolean): string {
  return ar ? TYPE_HINT[type].ar : TYPE_HINT[type].en;
}

export function tenantRequestStatusLabel(status: TenantRequestStatus, ar: boolean): string {
  return ar ? STATUS_LABEL[status].ar : STATUS_LABEL[status].en;
}

export function isTenantRequestType(value: unknown): value is TenantRequestType {
  return typeof value === 'string' && (TENANT_REQUEST_TYPES as readonly string[]).includes(value);
}

export const CHEQUE_REQUEST_TYPES = [
  'cheque_postpone',
  'cheque_advance',
  'cheque_prepay',
  'cheque_paid',
  'cheque_stop',
  'cheque_hold',
  'cheque_release',
  'cheque_replace',
  'cheque_split',
  'cheque_merge',
  'cheque_return',
  'cheque_correct',
  'cheque_receipt',
  'cheque_dispute',
  'cheque_other',
] as const satisfies readonly TenantRequestType[];
export type ChequeRequestType = (typeof CHEQUE_REQUEST_TYPES)[number];

/** Types that are about one cheque, and so need one picked. */
export function requestNeedsCheque(type: TenantRequestType): type is ChequeRequestType {
  return (CHEQUE_REQUEST_TYPES as readonly string[]).includes(type);
}

/** Cheque requests whose approval changes the cheque itself. */
export function requestChangesCheque(type: TenantRequestType): boolean {
  return type === 'cheque_postpone' || type === 'cheque_advance' || type === 'cheque_stop';
}

export function chequeActionsFor(status: string | undefined): ChequeRequestType[] {
  if (!status) return [...CHEQUE_REQUEST_TYPES];
  const open = ['pending', 'accepted', 'in_hand', 'on_hold', 'postponed'].includes(status);
  return CHEQUE_REQUEST_TYPES.filter((action) => {
    if (action === 'cheque_receipt' || action === 'cheque_dispute' || action === 'cheque_other')
      return true;
    if (action === 'cheque_release') return status === 'on_hold';
    if (action === 'cheque_return') return true;
    if (open) return true;
    if (status === 'bounced' || status === 'insufficient_funds') {
      return ['cheque_paid', 'cheque_prepay', 'cheque_replace', 'cheque_split', 'cheque_correct'].includes(
        action,
      );
    }
    if (status === 'deposited' || status === 'under_collection') return action === 'cheque_paid';
    if (status === 'cancelled' || status === 'rejected') {
      return action === 'cheque_paid' || action === 'cheque_replace';
    }
    return false;
  });
}

/** Daily-stay guests: maintenance, reports, cancel, amend, other — not cheque/renew rent flows. */
const STAY_REQUEST_TYPES = new Set<TenantRequestType>([
  'maintenance',
  'lease_cancel',
  'contract_amend',
  'report_property',
  'report_staff',
  'other',
]);

export function requestAllowedForStay(type: TenantRequestType): boolean {
  return STAY_REQUEST_TYPES.has(type);
}

/** Types that carry a proposed date: the new cheque date or the move-out date. */
export function requestNeedsDate(type: TenantRequestType): boolean {
  return type === 'cheque_postpone' || type === 'cheque_advance' || type === 'lease_cancel';
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function stamp(value: unknown): string {
  return value instanceof Date ? value.toISOString() : typeof value === 'string' ? value : '';
}

const REQUEST_STATUSES: readonly TenantRequestStatus[] = [
  'draft',
  'pending',
  'approved',
  'in_progress',
  'on_hold',
  'completed',
  'rejected',
  'cancelled',
];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

function repliesOf(value: unknown): TenantRequestReply[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const reply = item as Partial<TenantRequestReply> | null;
    if (!reply || typeof reply.note !== 'string' || typeof reply.at !== 'string') return [];
    return [
      {
        at: reply.at,
        by: reply.by === 'owner' ? ('owner' as const) : ('tenant' as const),
        name: text(reply.name),
        note: reply.note,
        ...(reply.status && REQUEST_STATUSES.includes(reply.status)
          ? { status: reply.status }
          : {}),
      },
    ];
  });
}

/** A stored `operational_requests` row (plus its unit's labels) as the tenant's request. */
export function tenantRequestFromRow(
  row: {
    id: string;
    reference: string;
    type: string;
    subject: string;
    description: string | null;
    priority: string;
    status: string;
    metadata: unknown;
    createdAt: unknown;
    updatedAt: unknown;
    unitCode: string | null;
    unitAr: string | null;
    unitEn: string | null;
  },
  organizationId: string,
): TenantRequest {
  const meta =
    row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : {};
  const status = (REQUEST_STATUSES as readonly string[]).includes(row.status)
    ? (row.status as TenantRequestStatus)
    : 'pending';
  const priority = (PRIORITIES as readonly string[]).includes(row.priority)
    ? (row.priority as TenantRequest['priority'])
    : 'normal';
  return {
    id: row.id,
    organizationId,
    reference: row.reference,
    type: isTenantRequestType(row.type) ? row.type : 'other',
    subject: row.subject,
    description: row.description,
    priority,
    status,
    createdAt: stamp(row.createdAt),
    updatedAt: stamp(row.updatedAt),
    leaseId: text(meta.leaseId),
    contractId: text(meta.contractId),
    chequeId: text(meta.chequeId),
    chequeNumber: text(meta.chequeNumber),
    chequeDueOn: text(meta.chequeDueOn),
    chequeAmountMinor: text(meta.chequeAmountMinor),
    currency: text(meta.currency),
    proposedDate: text(meta.proposedDate),
    unitCode: row.unitCode,
    unitAr: row.unitAr,
    unitEn: row.unitEn,
    replies: repliesOf(meta.replies),
    emergency: emergencyOf(meta.emergency),
    photoCount:
      typeof meta.photoCount === 'number' && Number.isInteger(meta.photoCount)
        ? Math.max(0, Math.min(TENANT_REQUEST_PHOTOS_MAX, meta.photoCount))
        : 0,
    staffName: text(meta.staffName),
    category: text(meta.category),
    guided: meta.guided === true,
    specifics:
      meta.specifics && typeof meta.specifics === 'object' && !Array.isArray(meta.specifics)
        ? Object.fromEntries(
            Object.entries(meta.specifics as Record<string, unknown>).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string',
            ),
          )
        : {},
    charge: chargeOf(meta.charge),
    tenantCost: tenantCostOf(meta.tenantCost),
    ...(meta.cancelledByManagement === true ? { cancelledByManagement: true } : {}),
    ...(meta.routing && typeof meta.routing === 'object' ? { routed: true } : {}),
    ...(row.type === 'maintenance' ? { maintenanceStage: maintenanceStage(row) } : {}),
    media: mediaOf(meta.media),
    ...(row.type === 'lease_cancel' ? { cancelSign: leaseCancelSignOf(meta.cancelSign) } : {}),
  };
}

function mediaOf(value: unknown): RequestMedia[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const item = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : null;
    const id = text(item?.id);
    if (!item || !id || !isRequestMediaStage(item.stage)) return [];
    return [
      {
        id,
        kind:
          item.kind === 'video'
            ? ('video' as const)
            : item.kind === 'document'
              ? ('document' as const)
              : ('photo' as const),
        stage: item.stage,
        by: item.by === 'team' ? ('team' as const) : ('tenant' as const),
        name: text(item.name),
        at: text(item.at) ?? '',
      },
    ];
  });
}

function emergencyOf(value: unknown): TenantRequest['emergency'] {
  const item = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  if (!item || !(EMERGENCY_SCOPES as readonly unknown[]).includes(item.scope)) return null;
  return {
    scope: item.scope as EmergencyScope,
    verified: typeof item.verified === 'boolean' ? item.verified : null,
  };
}

export function tenantCostOf(value: unknown): TenantCostQuote | null {
  const item = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  const status = item?.status;
  if (
    !item ||
    (status !== 'awaiting_assessment' &&
      status !== 'awaiting_tenant' &&
      status !== 'accepted' &&
      status !== 'rejected')
  ) {
    return null;
  }
  return {
    status,
    requestedAt: text(item.requestedAt) ?? '',
    ...(text(item.assessedAt) ? { assessedAt: text(item.assessedAt) } : {}),
    ...(text(item.assessmentNote) ? { assessmentNote: text(item.assessmentNote) } : {}),
    ...(text(item.amountMinor) ? { amountMinor: text(item.amountMinor) } : {}),
    ...(text(item.subtotalMinor) ? { subtotalMinor: text(item.subtotalMinor) } : {}),
    ...(text(item.taxMinor) ? { taxMinor: text(item.taxMinor) } : {}),
    ...(typeof item.taxRatePercent === 'number' && Number.isFinite(item.taxRatePercent)
      ? { taxRatePercent: item.taxRatePercent }
      : {}),
    ...(text(item.currency) ? { currency: text(item.currency) } : {}),
    ...(Array.isArray(item.lines)
      ? {
          lines: item.lines.flatMap((entry) => {
            const line = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : null;
            const description = text(line?.description);
            const amountMinor = text(line?.amountMinor);
            return description && amountMinor ? [{ description, amountMinor }] : [];
          }),
        }
      : {}),
    ...(text(item.tenantDecidedAt) ? { tenantDecidedAt: text(item.tenantDecidedAt) } : {}),
    ...(text(item.tenantNote) ? { tenantNote: text(item.tenantNote) } : {}),
  };
}

export const TENANT_PAYS_ASSESSMENT_NOTE = {
  ar: 'أُرسل الطلب إلى فريق الصيانة لتقييم الضرر وتحديد تكلفة الصيانة. بعد اعتماد الفريق يصل الطلب للمستأجر للسداد أو الرفض.',
  en: 'The request was sent to the maintenance team to assess the damage and set the maintenance cost. After the team approves, the tenant receives the request to pay or reject.',
} as const;

export function bilingualSystemNote(arText: string, enText: string): string {
  return `— العربية —\n${arText}\n— English —\n${enText}`;
}

const KNOWN_SYSTEM_NOTES: Array<{ ar: string; en: string }> = [TENANT_PAYS_ASSESSMENT_NOTE];

/** Show known Arabic-only system notes in both languages, including notes already saved. */
export function bilingualizeKnownMaintenanceNote(text: string): string {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('— العربية —')) return text;
  for (const pair of KNOWN_SYSTEM_NOTES) {
    if (trimmed === pair.ar) return bilingualSystemNote(pair.ar, pair.en);
    const suffix = ` — ${pair.ar}`;
    if (trimmed.endsWith(suffix)) {
      return `${trimmed.slice(0, -suffix.length)}\n${bilingualSystemNote(pair.ar, pair.en)}`;
    }
  }
  return text;
}

export function tenantCostStatusLabel(cost: TenantCostQuote, ar: boolean): string {
  if (cost.status === 'awaiting_assessment') {
    return ar
      ? 'بانتظار تقييم فريق الصيانة وتحديد التكلفة'
      : 'Awaiting maintenance assessment and cost';
  }
  if (cost.status === 'awaiting_tenant') {
    return ar
      ? 'اعتمد فريق الصيانة التكلفة، وبانتظار سداد المستأجر أو رفضه'
      : 'Maintenance approved the cost; awaiting tenant payment or rejection';
  }
  if (cost.status === 'accepted') {
    return ar ? 'سدّد المستأجر تكلفة الصيانة' : 'The tenant paid the maintenance cost';
  }
  return ar ? 'رفض المستأجر تكلفة الصيانة' : 'The tenant rejected the maintenance cost';
}

function chargeOf(value: unknown): TenantRequestCharge | null {
  const item = value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  const invoiceId = text(item?.invoiceId);
  const invoiceNumber = text(item?.invoiceNumber);
  const amountMinor = text(item?.amountMinor);
  if (!item || !invoiceId || !invoiceNumber || !amountMinor) return null;
  const transfer =
    item.transfer && typeof item.transfer === 'object'
      ? (item.transfer as Record<string, unknown>)
      : null;
  return {
    invoiceId,
    invoiceNumber,
    amountMinor,
    currency: text(item.currency) ?? 'OMR',
    payment: item.payment === 'before_work' ? 'before_work' : 'deferred',
    dueOn: text(item.dueOn) ?? '',
    paidAt: text(item.paidAt),
    ...(text(item.expiresAt) ? { expiresAt: text(item.expiresAt) } : {}),
    ...(text(item.cancelledAt) ? { cancelledAt: text(item.cancelledAt) } : {}),
    ...(text(item.paidMethod) ? { paidMethod: text(item.paidMethod) } : {}),
    ...(item.paymentReceipt &&
    typeof item.paymentReceipt === 'object' &&
    text((item.paymentReceipt as Record<string, unknown>).number)
      ? { receiptNumber: text((item.paymentReceipt as Record<string, unknown>).number) }
      : {}),
    ...(transfer &&
    text(transfer.id) &&
    (transfer.status === 'pending' ||
      transfer.status === 'confirmed' ||
      transfer.status === 'rejected')
      ? {
          transfer: {
            id: String(transfer.id),
            status: transfer.status,
            submittedAt: text(transfer.submittedAt) ?? '',
            reference: text(transfer.reference),
            fileName: text(transfer.fileName) ?? '',
            rejection: text(transfer.rejection),
          } satisfies MaintenanceTransfer,
        }
      : {}),
  };
}

/** Accepted maintenance that waits for the tenant to pay its cost before the work starts. */
export function requestAwaitsPayment(request: Pick<TenantRequest, 'charge' | 'status'>): boolean {
  return (
    request.status === 'on_hold' &&
    request.charge?.payment === 'before_work' &&
    !request.charge.paidAt
  );
}

const TENANT_REQUEST_ERRORS: Record<string, { ar: string; en: string }> = {
  tenant_request_invalid: {
    ar: 'أكمل بيانات الطلب: النوع والعنوان، والشيك والتاريخ إن لزم.',
    en: 'Complete the request: type and subject, plus the cheque and date when needed.',
  },
  tenant_request_not_found: { ar: 'الطلب غير موجود.', en: 'Request not found.' },
  tenant_request_closed: {
    ar: 'أُغلق هذا الطلب ولم يعد يقبل تغييرات.',
    en: 'This request is closed.',
  },
  tenant_request_duplicate: {
    ar: 'لديك طلب مفتوح من النوع نفسه على هذا الشيك أو العقد؛ تابعه أولاً.',
    en: 'You already have an open request of this kind for this cheque or lease.',
  },
  tenant_request_cancel_open: {
    ar: 'لديك طلب إلغاء عقد مفتوح. لا يمكن تقديم طلب إلغاء آخر؛ تابع الطلب الحالي من المحادثة.',
    en: 'You already have an open lease cancellation request. Follow that request in the chat instead of filing another.',
  },
  tenant_request_arrears: {
    ar: 'عليك مبالغ متأخرة على هذا العقد؛ سدّدها أولاً لتُفتح لك طلبات الصيانة العادية. يبقى بإمكانك تقديم طلب صيانة مستعجل يخص سلامة المبنى أو القاطنين.',
    en: 'You have overdue amounts on this lease; settle them first to open ordinary maintenance requests. You can still send an urgent request about the building’s or occupants’ safety.',
  },
  tenant_request_cancel_arrears: {
    ar: 'لا يجوز تقديم طلب إلغاء عقد الإيجار قبل تصفية كافة المتأخرات حتى تاريخ الإشعار.',
    en: 'A lease cancellation request cannot be filed until all arrears as of the notice date are settled.',
  },
  tenant_request_cancel_ack: {
    ar: 'يجب الإقرار بالتنبيه القانوني قبل تقديم طلب إلغاء العقد مع وجود متأخرات.',
    en: 'The legal notice must be acknowledged before filing a cancellation request while arrears remain.',
  },
  tenant_request_cancel_sign: {
    ar: 'يجب الاطلاع على إقرار إنهاء العقد والموافقة عليه بالتوقيع الإلكتروني قبل الإرسال.',
    en: 'Read the lease-ending undertaking and sign it electronically before sending.',
  },
  tenant_request_cancel_identity: {
    ar: 'صوّر وجه البطاقة وظهرها وصورة شخصية قبل إرسال طلب إلغاء العقد.',
    en: 'Photograph the front and back of your ID and take a selfie before sending the cancellation request.',
  },
  tenant_request_photos: {
    ar: 'تعذّر قبول الصور: أرفق حتى 4 صور بصيغة JPG أو PNG وبحجم معقول.',
    en: 'The photos could not be accepted: attach up to 4 JPG or PNG photos of reasonable size.',
  },
  tenant_request_media: {
    ar: 'تعذّر قبول الملف: أرفق صورة (JPG أو PNG أو WebP) أو مقطع فيديو قصيراً (MP4 أو MOV أو WebM) لا يتجاوز 4 ميغابايت.',
    en: 'The file could not be accepted: attach a photo (JPG, PNG or WebP) or a short video (MP4, MOV or WebM) up to 4 MB.',
  },
  tenant_request_translation: {
    ar: 'تعذّرت ترجمة وصف الطلب. أعد المحاولة بعد قليل.',
    en: 'The request description could not be translated. Try again shortly.',
  },
  tenant_request_attachment_required: {
    ar: 'أرفق مرفقاً واحداً على الأقل لإرسال هذا الطلب.',
    en: 'Attach at least one file to send this request.',
  },
  tenant_request_proof: {
    ar: 'لإغلاق طلب الصيانة أرفق أولاً صورة تُثبت أن المشكلة حُلّت، وصورة سيلفي لمن أنجز العمل.',
    en: 'To close a maintenance request, first attach a photo proving the fix and a selfie of whoever did the work.',
  },
  storage_unavailable: {
    ar: 'تخزين الملفات غير متاح الآن، أعد المحاولة لاحقاً.',
    en: 'File storage is unavailable right now; try again later.',
  },
  tenant_charge_invalid: {
    ar: 'أكمل بيانات المطالبة: النوع والمبلغ وتاريخ الاستحقاق.',
    en: 'Complete the charge: category, amount and due date.',
  },
  tenant_charge_paid: {
    ar: 'هذه المطالبة مسددة بالكامل.',
    en: 'This charge is already paid in full.',
  },
  maintenance_cancel_paid: {
    ar: 'لا يمكن إلغاء طلب الصيانة بعد تسجيل دفعة على فاتورته. راجع المحاسب لتسوية المبلغ أولاً.',
    en: 'This maintenance request cannot be cancelled after a payment was recorded. Ask the accountant to settle the payment first.',
  },
  maintenance_payment_expired: {
    ar: 'انتهت مهلة سداد فاتورة الصيانة.',
    en: 'The deadline for paying this maintenance invoice has passed.',
  },
  maintenance_payment_required: {
    ar: 'يجب سداد فاتورة الصيانة قبل بدء العمل أو إكماله.',
    en: 'The maintenance invoice must be paid before starting or completing the work.',
  },
  maintenance_receipt_invalid: {
    ar: 'أرفق إيصال التحويل بصورة JPG أو PNG أو WebP أو ملف PDF لا يتجاوز 4 ميغابايت.',
    en: 'Attach the transfer receipt as a JPG, PNG, WebP image or a PDF up to 4 MB.',
  },
  maintenance_card_unavailable: {
    ar: 'الدفع بالبطاقة غير متاح حالياً. يمكنك الدفع بالتحويل البنكي وإرفاق الإيصال.',
    en: 'Card payment is currently unavailable. You can pay by bank transfer and attach the receipt.',
  },
  maintenance_card_declined: {
    ar: 'رُفضت عملية الدفع بالبطاقة التجريبية. لم يُسجّل أي دفع ولم يصدر إيصال.',
    en: 'The test card payment was declined. No payment was recorded and no receipt was issued.',
  },
  maintenance_card_invalid: {
    ar: 'تحقق من بيانات البطاقة التجريبية.',
    en: 'Check the test card details.',
  },
  maintenance_gateway_error: {
    ar: 'تعذّر التحقق من الدفع لدى بوابة الدفع. أعد المحاولة بعد قليل.',
    en: 'The payment gateway could not be checked. Try again shortly.',
  },
  maintenance_transfer_pending: {
    ar: 'إيصال التحويل بانتظار تأكيد الإدارة.',
    en: 'The transfer receipt is awaiting management confirmation.',
  },
  maintenance_link_cooldown: {
    ar: 'أُرسل رابط الدفع قبل لحظات. انتظر 30 ثانية ثم أعد الإرسال.',
    en: 'The payment link was sent moments ago. Wait 30 seconds before sending again.',
  },
  maintenance_link_no_contact: {
    ar: 'لا توجد بيانات تواصل صالحة للعميل لطريقة الإرسال المختارة. حدّث البريد الإلكتروني أو رقم الهاتف في بيانات العميل.',
    en: 'The customer has no valid contact details for the selected channel. Update the customer’s email or phone number.',
  },
  maintenance_transfer_changed: {
    ar: 'تغيّرت حالة التحويل. حدّث الصفحة وراجع البيانات.',
    en: 'The transfer status changed. Refresh and review it.',
  },
  forbidden: { ar: 'ليست لديك صلاحية على هذا الطلب.', en: 'You may not act on this request.' },
  rate_limited: { ar: 'محاولات كثيرة، انتظر دقيقة.', en: 'Too many attempts; wait a minute.' },
};

export function tenantRequestErrorText(code: string | null | undefined, ar: boolean): string {
  const text = code ? TENANT_REQUEST_ERRORS[code] : undefined;
  if (text) return ar ? text.ar : text.en;
  return ar ? 'تعذّر إتمام الطلب، أعد المحاولة.' : 'The request failed; try again.';
}
