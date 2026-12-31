import type {
  RequestMedia,
  TenantCostQuote,
  TenantRequestCharge,
  TenantRequestReply,
} from '@/lib/tenant-requests-shared';

export const ADMIN_MAINTENANCE_SOURCE = 'maintenance_admin';

export type MaintenanceStage =
  | 'pending_admin'
  | 'new'
  | 'scheduled'
  | 'received'
  | 'en_route'
  | 'in_progress'
  | 'on_hold'
  | 'reopened'
  | 'closed'
  | 'cancelled'
  | 'rejected';

export type MaintenancePriority = 'low' | 'normal' | 'high' | 'urgent';

export const MAINTENANCE_STAGES: Record<MaintenanceStage, { ar: string; en: string; tone: string }> = {
  pending_admin: { ar: 'بانتظار اعتماد الإدارة', en: 'Awaiting management approval', tone: 'muted' },
  new: { ar: 'جديد — يحتاج إلى إجراء', en: 'New — action required', tone: 'new' },
  scheduled: { ar: 'مجدول — بانتظار استلام الفني', en: 'Scheduled — awaiting technician', tone: 'info' },
  received: { ar: 'استلمه الفني', en: 'Received by technician', tone: 'info' },
  en_route: { ar: 'الفني في الطريق', en: 'Technician on the way', tone: 'info' },
  in_progress: { ar: 'جارٍ تنفيذ الصيانة', en: 'Work in progress', tone: 'info' },
  on_hold: { ar: 'معلّق', en: 'On hold', tone: 'warn' },
  reopened: { ar: 'أُعيد فتحه — يحتاج إلى إجراء', en: 'Reopened — action required', tone: 'new' },
  closed: { ar: 'مغلق — تم الإصلاح', en: 'Closed — resolved', tone: 'good' },
  cancelled: { ar: 'ملغى', en: 'Cancelled', tone: 'muted' },
  rejected: { ar: 'مرفوض', en: 'Rejected', tone: 'bad' },
};

export const MAINTENANCE_PRIORITIES: Record<MaintenancePriority, { ar: string; en: string }> = {
  urgent: { ar: 'عاجلة', en: 'Urgent' },
  high: { ar: 'مرتفعة', en: 'High' },
  normal: { ar: 'عادية', en: 'Normal' },
  low: { ar: 'منخفضة', en: 'Low' },
};

export type MaintenanceClosure = {
  cycle: number;
  at: string;
  byId: string;
  byName: string;
  resolution: string;
  parts: string;
};

export type MaintenanceRating = {
  cycle: number;
  score: number;
  comment: string;
  at: string;
};

export type MaintenanceFlow = {
  stage: 'scheduled' | 'received' | 'en_route' | 'in_progress' | 'on_hold' | 'closed' | 'reopened';
  cycle: number;
  version: number;
  assigneeId: string | null;
  assigneeName: string | null;
  scheduledAt: string | null;
  durationMinutes: number;
  instructions: string;
  receivedAt: string | null;
  startedAt: string | null;
  holdReason: string | null;
  resumeStage: 'scheduled' | 'received' | 'in_progress' | 'new' | 'reopened' | null;
  closures: MaintenanceClosure[];
  ratings: MaintenanceRating[];
};

export type MaintenanceMedia = RequestMedia & { cycle?: number };

export type MaintenanceTask = {
  id: string;
  reference: string;
  title: string;
  status: string;
};

export type MaintenanceItem = {
  id: string;
  reference: string;
  subject: string;
  description: string | null;
  category: string | null;
  priority: MaintenancePriority;
  stage: MaintenanceStage;
  source: 'tenant' | 'admin';
  createdAt: string;
  updatedAt: string;
  propertyId: string | null;
  unitId: string | null;
  propertyAr: string | null;
  propertyEn: string | null;
  unitAr: string | null;
  unitEn: string | null;
  address: string | null;
  customerName: string | null;
  customerPhone: string | null;
  hasCustomer: boolean;
  proposedDate: string | null;
  specifics: Record<string, string>;
  emergency: string | null;
  awaitingPayment: boolean;
  awaitingCost: boolean;
  currency: string | null;
  vatEnabled?: boolean;
  vatRatePercent?: number;
  charge: TenantRequestCharge | null;
  tenantCost: TenantCostQuote | null;
  flow: MaintenanceFlow;
  photoCount: number;
  media: MaintenanceMedia[];
  tasks: MaintenanceTask[];
};

export type MaintenanceEvent = {
  id: string;
  at: string;
  type: string;
  actor: string | null;
  note: string | null;
  internal: boolean;
};

export type MaintenanceDetail = MaintenanceItem & {
  events: MaintenanceEvent[];
  hasTracking?: boolean;
};

export type MaintenancePerson = {
  id: string;
  name: string;
  role: string;
  maintenance: boolean;
};

export type MaintenanceAccess = {
  view: boolean;
  admin: boolean;
  create: boolean;
  work: boolean;
};

export type MaintenanceList = {
  items: MaintenanceItem[];
  people: MaintenancePerson[];
  properties: Array<{ id: string; nameAr: string; nameEn: string }>;
  units: Array<{
    id: string;
    propertyId: string;
    code: string;
    nameAr: string;
    nameEn: string;
    tenantName: string | null;
  }>;
  legacy: Array<{
    id: string;
    title: string;
    status: string;
    createdAt: string;
    propertyAr: string | null;
    unitAr: string | null;
  }>;
  access: MaintenanceAccess;
  userId: string;
};

export const MAINTENANCE_EVENTS: Record<string, { ar: string; en: string }> = {
  'tenant_request.created': { ar: 'قدّم العميل البلاغ', en: 'Customer submitted the report' },
  'request.created': { ar: 'فُتح البلاغ', en: 'Report opened' },
  'tenant_request.approve': { ar: 'اعتمدت الإدارة البلاغ', en: 'Management approved the report' },
  'tenant_request.reject': { ar: 'رُفض البلاغ', en: 'Report rejected' },
  'tenant_request.in_progress': { ar: 'نُقل البلاغ إلى التنفيذ', en: 'Moved to in progress' },
  'tenant_request.on_hold': { ar: 'عُلّق البلاغ', en: 'Report put on hold' },
  'tenant_request.complete': { ar: 'أُغلق البلاغ', en: 'Report closed' },
  'tenant_request.reply': { ar: 'رد من الإدارة', en: 'Management reply' },
  'tenant_request.replied': { ar: 'تعليق العميل', en: 'Customer comment' },
  'tenant_request.cancelled': { ar: 'سحب العميل البلاغ', en: 'Customer withdrew the report' },
  'tenant_request.charge_paid': { ar: 'سُددت تكلفة الصيانة', en: 'Maintenance paid' },
  'tenant_request.payment_expired': { ar: 'أُلغي البلاغ لعدم السداد', en: 'Cancelled for non-payment' },
  'tenant_request.cancelled_by_management': { ar: 'ألغت الإدارة البلاغ', en: 'Cancelled by management' },
  'tenant_request.emergency_confirm': { ar: 'تأكيد الحالة العاجلة', en: 'Emergency confirmed' },
  'tenant_request.emergency_deny': { ar: 'مراجعة الحالة العاجلة', en: 'Emergency reviewed' },
  'request.status_changed': { ar: 'تحديث حالة البلاغ', en: 'Report status updated' },
  'maintenance.created': { ar: 'فتحت الإدارة البلاغ وأرسلته إلى فريق الصيانة', en: 'Management opened the report and sent it to maintenance' },
  'maintenance.approve': { ar: 'اعتمدت الإدارة البلاغ وأرسلته إلى فريق الصيانة', en: 'Management approved and sent the report to maintenance' },
  'maintenance.reject': { ar: 'رفضت الإدارة البلاغ', en: 'Management rejected the report' },
  'maintenance.schedule': { ar: 'اعتماد فريق الصيانة وتحديد الموعد والفني', en: 'Maintenance approved, scheduled and assigned' },
  'maintenance.reschedule': { ar: 'تعديل الموعد أو الفني', en: 'Appointment or technician changed' },
  'maintenance.receive': { ar: 'استلم الفني البلاغ', en: 'Technician received the report' },
  'maintenance.drive': { ar: 'بدأ الفني القيادة إلى الموقع', en: 'Technician started driving to the property' },
  'maintenance.stop_drive': { ar: 'أوقف الفني الرحلة ومشاركة الموقع', en: 'Technician stopped the trip and location sharing' },
  'maintenance.start': { ar: 'بدأ الفني تنفيذ الصيانة', en: 'Technician started the work' },
  'maintenance.hold': { ar: 'تعليق الصيانة', en: 'Maintenance put on hold' },
  'maintenance.resume': { ar: 'استئناف الصيانة', en: 'Maintenance resumed' },
  'maintenance.close': { ar: 'أُنجزت الصيانة وأُغلق البلاغ', en: 'Maintenance completed and report closed' },
  'maintenance.reopen': { ar: 'إعادة فتح البلاغ', en: 'Report reopened' },
  'maintenance.cancel': { ar: 'إلغاء البلاغ', en: 'Report cancelled' },
  'maintenance.comment': { ar: 'تعليق', en: 'Comment' },
  'maintenance.internal': { ar: 'ملاحظة داخلية', en: 'Internal note' },
  'maintenance.rate': { ar: 'تقييم العميل', en: 'Customer rating' },
  'maintenance.task': { ar: 'تحويل البلاغ إلى مهمة', en: 'Converted to a task' },
  'maintenance.priority': { ar: 'تغيير الأولوية', en: 'Priority changed' },
  'maintenance.photo': { ar: 'إضافة صورة', en: 'Photo added' },
};

export function mwObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function maintenanceFlow(metadata: unknown): MaintenanceFlow {
  const f = mwObject(mwObject(metadata).maintenanceFlow);
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const stages = ['scheduled', 'received', 'en_route', 'in_progress', 'on_hold', 'closed', 'reopened'];
  return {
    stage: (stages.includes(String(f.stage)) ? f.stage : 'reopened') as MaintenanceFlow['stage'],
    cycle: typeof f.cycle === 'number' ? f.cycle : 1,
    version: typeof f.version === 'number' ? f.version : 0,
    assigneeId: s(f.assigneeId),
    assigneeName: s(f.assigneeName),
    scheduledAt: s(f.scheduledAt),
    durationMinutes: typeof f.durationMinutes === 'number' ? f.durationMinutes : 60,
    instructions: s(f.instructions) ?? '',
    receivedAt: s(f.receivedAt),
    startedAt: s(f.startedAt),
    holdReason: s(f.holdReason),
    resumeStage: (s(f.resumeStage) as MaintenanceFlow['resumeStage']) ?? null,
    closures: Array.isArray(f.closures) ? (f.closures as MaintenanceClosure[]) : [],
    ratings: Array.isArray(f.ratings) ? (f.ratings as MaintenanceRating[]) : [],
  };
}

export function maintenanceStage(row: {
  status: string;
  metadata: unknown;
}): MaintenanceStage {
  const data = mwObject(row.metadata);
  if (row.status === 'completed') return 'closed';
  if (row.status === 'cancelled') return 'cancelled';
  if (row.status === 'rejected') return 'rejected';
  if (row.status === 'pending' || row.status === 'draft') return 'pending_admin';
  const flow = mwObject(data.maintenanceFlow);
  if (typeof flow.stage === 'string') {
    const f = maintenanceFlow(data);
    if (f.stage !== 'closed') return f.stage;
  }
  const replies = Array.isArray(data.replies) ? (data.replies as TenantRequestReply[]) : [];
  const approved =
    row.status === 'approved' ||
    row.status === 'in_progress' ||
    Boolean(data.routing) ||
    Boolean(data.charge) ||
    replies.some((r) => r && (r.status === 'approved' || r.status === 'in_progress'));
  if (!approved) return 'pending_admin';
  // Previously approved reports that have never been scheduled still need the maintenance team.
  return 'new';
}

export function isMaintenanceClosed(stage: MaintenanceStage): boolean {
  return stage === 'closed' || stage === 'cancelled' || stage === 'rejected';
}

export function maintenanceNeedsAction(stage: MaintenanceStage): boolean {
  return stage === 'new' || stage === 'reopened';
}

export function currentClosurePhotos(
  media: readonly MaintenanceMedia[],
  cycle: number,
): MaintenanceMedia[] {
  return media.filter(
    (m) =>
      m.stage === 'after' &&
      m.kind === 'photo' &&
      m.by === 'team' &&
      (m.cycle ?? 1) === cycle,
  );
}

export function maintenanceDate(value: string | null | undefined, ar: boolean): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(ar ? 'ar-OM-u-nu-latn' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Oman has a fixed UTC+4 offset. */
export function parseMaintenanceAppointment(date: unknown, time: unknown): string | null {
  if (typeof date !== 'string' || typeof time !== 'string') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const parsed = new Date(`${date}T${time}:00+04:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const local = new Date(parsed.getTime() + 4 * 3_600_000).toISOString();
  if (local.slice(0, 10) !== date || local.slice(11, 16) !== time) return null;
  return parsed.toISOString();
}

export function maintenanceLocalParts(value: string | null | undefined): {
  date: string;
  time: string;
} {
  if (!value) return { date: '', time: '' };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: '', time: '' };
  const local = new Date(date.getTime() + 4 * 3_600_000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

export function maintenanceLocation(
  item: Pick<MaintenanceItem, 'propertyAr' | 'propertyEn' | 'unitAr' | 'unitEn' | 'unitId'>,
  ar: boolean,
): string {
  const property = ar ? item.propertyAr || item.propertyEn : item.propertyEn || item.propertyAr;
  const unit = ar ? item.unitAr || item.unitEn : item.unitEn || item.unitAr;
  return [property, unit || (item.unitId ? null : ar ? 'المبنى بالكامل' : 'Entire building')]
    .filter(Boolean)
    .join(' · ');
}

export const MAINTENANCE_ERRORS: Record<string, { ar: string; en: string }> = {
  forbidden: { ar: 'ليست لديك صلاحية لتنفيذ هذا الإجراء.', en: 'You do not have permission for this action.' },
  mw_not_found: { ar: 'بلاغ الصيانة غير موجود.', en: 'Maintenance report not found.' },
  mw_invalid: { ar: 'تحقق من البيانات المدخلة وأكمل الحقول المطلوبة.', en: 'Check the entered data and complete the required fields.' },
  mw_state: { ar: 'تغيّرت حالة البلاغ أو لا يسمح هذا الإجراء في حالته الحالية. حدّث البلاغ.', en: 'The report changed or this action is unavailable in its current state. Refresh the report.' },
  mw_appointment: { ar: 'اختر تاريخاً ووقتاً حاليين أو مستقبليين بتوقيت عُمان.', en: 'Choose a current or future date and time in Oman time.' },
  mw_assignee: { ar: 'اختر شخصاً فعّالاً من فريق الصيانة أو الإدارة.', en: 'Choose an active person from the maintenance team or management.' },
  mw_conflict: { ar: 'لدى الفني موعد آخر في الوقت نفسه. اختر وقتاً آخر أو فنياً آخر، أو أكّد المتابعة.', en: 'The technician has another appointment at this time. Choose another time or technician, or confirm to continue.' },
  mw_photo: { ar: 'أرفق صورة واضحة للحل بصيغة JPG أو PNG أو WebP.', en: 'Attach a clear JPG, PNG or WebP photo of the completed fix.' },
  mw_payment: { ar: 'يجب سداد فاتورة الصيانة قبل بدء العمل أو إغلاق البلاغ.', en: 'The maintenance invoice must be paid before starting or closing the work.' },
  mw_cost: { ar: 'قيّم الضرر وحدّد تكلفة الصيانة أولاً، ثم ينتظر النظام قرار المستأجر.', en: 'Assess the damage and set the maintenance cost first; the tenant then pays or rejects.' },
  mw_reason: { ar: 'اكتب السبب أو التفاصيل المطلوبة.', en: 'Enter the required reason or details.' },
  mw_task_exists: { ar: 'توجد مهمة مرتبطة بهذا البلاغ.', en: 'A task is already linked to this report.' },
  mw_rated: { ar: 'سجّلت تقييمك لهذا الإصلاح من قبل.', en: 'You have already rated this repair.' },
  mw_location: { ar: 'اختر المبنى ووحدة تابعة له إن أردت تحديد وحدة.', en: 'Choose a building and, optionally, a unit within it.' },
  mw_media_limit: { ar: 'وصل البلاغ إلى الحد الأقصى للصور.', en: 'This report has reached its photo limit.' },
  mw_use_workflow: { ar: 'أكمل إجراءات هذا البلاغ من صفحة الصيانة.', en: 'Complete this report through the maintenance page.' },
  mw_location_permission: {
    ar: 'تعذّر تحديد موقعك. فعّل خدمة الموقع واسمح للمتصفح باستخدامه ثم أعد المحاولة.',
    en: 'Your location could not be determined. Enable location services, allow the browser to use them, and try again.',
  },
  mw_trip_active: {
    ar: 'لديك رحلة نشطة إلى بلاغ صيانة آخر. أنهِ الرحلة الحالية قبل بدء رحلة جديدة.',
    en: 'You already have an active trip to another maintenance report. Finish it before starting a new trip.',
  },
  mw_driver: {
    ar: 'يبدأ الفني المسؤول عن البلاغ القيادة من حسابه.',
    en: 'The technician assigned to this report starts driving from their own account.',
  },
  mw_translation_required: {
    ar: 'يجب إكمال الترجمة بالذكاء الاصطناعي إلى العربية والإنجليزية قبل الإرسال.',
    en: 'Complete the AI translation into Arabic and English before sending.',
  },
  mw_translation_failed: {
    ar: 'تعذّرت الترجمة بالذكاء الاصطناعي. أعد المحاولة؛ لن تُرسل الرسالة قبل ترجمتها.',
    en: 'AI translation failed. Try again; the message will be sent only after it is translated.',
  },
  rate_limited: { ar: 'محاولات كثيرة، أعد المحاولة بعد دقيقة.', en: 'Too many attempts. Try again in a minute.' },
};

export function maintenanceError(code: string | null | undefined, ar: boolean): string {
  const known = code ? MAINTENANCE_ERRORS[code] : undefined;
  if (known) return ar ? known.ar : known.en;
  return ar ? 'تعذّر إتمام العملية، أعد المحاولة.' : 'The operation failed. Please try again.';
}
