import { domainStatusLabel } from '@/lib/ui-labels';
import { hasNoteTranslation, noteForLocale } from '@/lib/note-translation';
import {
  TENANT_REQUEST_TYPES,
  tenantRequestTypeLabel,
} from '@/lib/tenant-requests-shared';
import { GUIDE_CATEGORIES } from '@/lib/tenant-request-guide';

type Locale = 'ar' | 'en';
type Label = { ar: string; en: string };

const LABELS: Record<string, Label> = {};
function add(entries: Record<string, string>) {
  for (const [key, ar] of Object.entries(entries)) {
    const english = key.replaceAll('_', ' ');
    LABELS[key] = { ar, en: english.charAt(0).toUpperCase() + english.slice(1) };
  }
}

for (const options of Object.values(GUIDE_CATEGORIES)) {
  for (const option of options?.options ?? []) {
    if (option.id !== 'other') LABELS[option.id] = { ar: option.ar, en: option.en };
  }
}

add({
  customer_service: 'خدمة العملاء',
  complaint: 'شكوى',
  inquiry: 'استفسار',
  enquiry: 'استفسار',
  request: 'طلب',
  requests: 'الطلبات',
  general: 'عام',
  other: 'أخرى',
  operations: 'العمليات',
  ops: 'العمليات',
  maintenance: 'صيانة',
  electricity: 'كهرباء',
  hvac: 'تكييف وتهوية',
  appliance: 'أجهزة منزلية',
  structural: 'أعمال إنشائية',
  repairs: 'إصلاحات',
  repair: 'إصلاح',
  utilities: 'الخدمات والمرافق',
  water: 'مياه',
  insurance: 'تأمين',
  taxes: 'ضرائب',
  tax: 'ضريبة',
  management: 'إدارة',
  management_fee: 'رسوم إدارة',
  commission: 'عمولة',
  salary: 'رواتب',
  salaries: 'رواتب',
  marketing: 'تسويق',
  legal: 'قانوني',
  collection: 'تحصيل',
  eviction: 'إخلاء',
  dispute: 'نزاع',
  damage: 'أضرار',
  follow_up: 'متابعة',
  inspection: 'فحص',
  leasing: 'تأجير',
  finance: 'مالية',
  accounting: 'محاسبة',
  sales: 'مبيعات',
  sale: 'بيع',
  purchase: 'شراء',
  rent: 'إيجار',
  rental: 'إيجار',
  lease: 'عقد إيجار',
  contract: 'عقد',
  contracts: 'عقود',
  contract_approval: 'اعتماد عقد',
  expense: 'مصروف',
  expenses: 'مصروفات',
  expense_approval: 'اعتماد مصروف',
  work_order: 'أمر عمل',
  work_order_approval: 'اعتماد أمر عمل',
  maintenance_approval: 'اعتماد صيانة',
  document: 'مستند',
  documents: 'مستندات',
  person: 'فرد',
  individual: 'فرد',
  company: 'شركة',
  organization: 'مؤسسة',
  government: 'جهة حكومية',
  owner: 'مالك',
  tenant: 'مستأجر',
  vendor: 'مورد',
  supplier: 'مورد',
  prospect: 'عميل محتمل',
  partner: 'شريك',
  lawyer: 'محامٍ',
  authorized_representative: 'مفوّض بالتوقيع',
  organization_owner: 'مالك المنشأة',
  property_owner: 'مالك عقار',
  organization_admin: 'مدير عام',
  developer_admin: 'مدير مشاريع التطوير',
  property_manager: 'مدير عقارات',
  finance_manager: 'محاسب',
  admin_staff: 'موظف إداري',
  legal_counsel: 'مستشار قانوني',
  maintenance_agent: 'فني صيانة',
  building_guard: 'حارس مبنى',
  auditor: 'مدقق (قراءة فقط)',
  platform_admin: 'مدير المنصة',
  platform_support: 'دعم المنصة',
  custom_member: 'عضو بدور مخصص',
  unit: 'وحدة',
  multi_unit: 'مبنى متعدد',
  single_unit: 'عقار واحد',
  building: 'مبنى',
  villa: 'فيلا',
  apartment: 'شقة',
  land: 'أرض',
  office: 'مكتب',
  shop: 'محل تجاري',
  warehouse: 'مستودع',
  property: 'عقار',
  daily: 'يومي',
  weekly: 'أسبوعي',
  monthly: 'شهري',
  yearly: 'سنوي',
  annual: 'سنوي',
  stay_booking: 'إقامة يومية',
  reservation: 'حجز إيجار',
  booking: 'حجز',
  viewing: 'معاينة',
  hold: 'حجز مؤقت',
  payment: 'دفعة',
  receipt: 'إيصال',
  cheque: 'شيك',
  check: 'شيك',
  bank_transfer: 'تحويل بنكي',
  transfer: 'تحويل',
  card: 'بطاقة',
  credit_card: 'بطاقة ائتمان',
  debit_card: 'بطاقة خصم',
  cash: 'نقداً',
  online: 'دفع إلكتروني',
  wallet: 'محفظة إلكترونية',
  manual: 'يدوي',
  website: 'الموقع',
  public: 'عام',
  tenant_portal: 'بوابة المستأجر',
  owner_portal: 'بوابة المالك',
  phone: 'الهاتف',
  email: 'البريد الإلكتروني',
  walk_in: 'زيارة مباشرة',
  stay_payment: 'تحصيل إقامة',
  reservation_deposit: 'عربون حجز',
  deposit_retained: 'دخل من خصم التأمين',
  deposit: 'تأمين',
  refund: 'استرداد',
  journal: 'قيد يومية',
  invoice: 'فاتورة',
  low: 'منخفضة',
  normal: 'عادية',
  medium: 'متوسطة',
  high: 'عالية',
  urgent: 'عاجلة',
  critical: 'حرجة',
  portfolio: 'المحفظة العقارية',
  occupancy: 'الإشغال',
  rent_roll: 'سجل الإيجارات',
  income: 'الدخل',
  arrears: 'المتأخرات',
  sales_pipeline: 'مراحل المبيعات',
  legal_cases: 'القضايا القانونية',
  task_performance: 'أداء المهام',
  trial_balance: 'ميزان المراجعة',
  general_ledger: 'الأستاذ العام',
  xlsx: 'جدول إكسل',
  pdf: 'مستند محمول',
  csv: 'ملف قيم مفصولة بفواصل',
  OMR: 'ريال عُماني',
  AED: 'درهم إماراتي',
  SAR: 'ريال سعودي',
  BHD: 'دينار بحريني',
  KWD: 'دينار كويتي',
  QAR: 'ريال قطري',
  USD: 'دولار أمريكي',
  quoted: 'مسعر',
  awaiting_approval: 'بانتظار الاعتماد',
  verified: 'مفحوص ومغلق',
  settled: 'تمت التسوية',
  archived: 'مؤرشف',
  revoked: 'ملغى',
  queued: 'في الطابور',
  processing: 'قيد المعالجة',
  ready: 'جاهز',
  in_hand: 'باليد',
  under_collection: 'قيد التحصيل',
  assessment: 'تقييم',
  notice: 'إنذار',
  filed: 'مرفوعة',
  hearing: 'جلسات',
  judgment: 'حكم',
  enforcement: 'تنفيذ',
});

for (const type of TENANT_REQUEST_TYPES) {
  if (type === 'other') continue;
  LABELS[type] = {
    ar: type === 'maintenance' ? 'صيانة' : tenantRequestTypeLabel(type, true),
    en: tenantRequestTypeLabel(type, false),
  };
}

function own(key: string): Label | undefined {
  if (Object.prototype.hasOwnProperty.call(LABELS, key)) return LABELS[key];
  const lower = key.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(LABELS, lower)) return LABELS[lower];
  return undefined;
}

export function opsValueLabel(value: string, locale: Locale): string {
  const label = own(value.trim());
  if (label) return label[locale];
  if (locale === 'en') return value.replaceAll('_', ' ');
  const status = domainStatusLabel(value, locale);
  return status.startsWith('نشاط: ') ? value.replaceAll('_', ' ') : status;
}

export function opsOptionLabel(value: string, locale: Locale): string {
  if (locale === 'ar') return opsValueLabel(value, locale);
  if (['OMR', 'AED', 'SAR', 'BHD', 'KWD', 'QAR', 'USD', 'xlsx', 'pdf', 'csv'].includes(value))
    return value;
  return own(value)?.en ?? value.replaceAll('_', ' ');
}

export function opsStatusLabel(
  value: string,
  locale: Locale,
  flow?: Array<{ value: string; ar: string; en: string }>,
): string {
  const labeled = flow?.find((item) => item.value === value);
  if (labeled) return labeled[locale];
  const label = own(value.trim());
  if (locale === 'ar' && label) return label.ar;
  const status = domainStatusLabel(value, locale);
  if (locale === 'ar' && status.startsWith('نشاط: ')) return 'حالة غير معروفة';
  return status;
}

const CATEGORY_COLUMNS = new Set([
  'type',
  'kind',
  'recordKind',
  'bookingPurpose',
  'category',
  'caseType',
  'method',
  'roleKey',
  'format',
  'provider',
  'priority',
]);
const TEXT_COLUMNS = new Set(['subject', 'title', 'description', 'scope']);

export function opsLocalizedText(value: string, locale: Locale): string {
  const parts = value.split(' | ');
  if (
    parts.length === 2 &&
    /[\u0600-\u06FF]/.test(parts[0]!) &&
    /[A-Za-z]/.test(parts[1]!) &&
    !/[\u0600-\u06FF]/.test(parts[1]!)
  ) {
    return (locale === 'ar' ? parts[0]! : parts[1]!).trim();
  }
  if (hasNoteTranslation(value)) return noteForLocale(value, locale);
  if (locale === 'ar') {
    const label = own(value.trim());
    if (label) return label.ar;
  }
  return value;
}

/** Localized display value; stored values and filters continue to use the original codes. */
export function opsLocalizedCell(
  key: string,
  format: string | undefined,
  value: unknown,
  locale: Locale,
): string | null {
  if (typeof value !== 'string') return null;
  if (TEXT_COLUMNS.has(key)) {
    const localized = opsLocalizedText(value, locale);
    return localized !== value ? localized : null;
  }
  if (CATEGORY_COLUMNS.has(key) || format === 'kind') {
    if (key === 'category' && value.trim() === 'building') {
      return locale === 'ar' ? 'بناء وترميم' : null;
    }
    const label = own(value.trim());
    if (label) return locale === 'ar' ? label.ar : null;
    if (locale === 'ar') {
      const status = domainStatusLabel(value, locale);
      if (!status.startsWith('نشاط: ') && status !== '—') return status;
    }
  }
  return null;
}

export function opsErrorLabel(error: string, locale: Locale): string {
  if (locale !== 'ar' || /[\u0600-\u06FF]/.test(error)) return error;
  const code = error.toLowerCase();
  if (/forbidden|unauthorized|permission/.test(code)) return 'ليست لديك صلاحية لتنفيذ هذا الإجراء.';
  if (/not_found|not found/.test(code)) return 'تعذّر العثور على السجل المطلوب.';
  if (/network|failed to fetch|offline/.test(code)) return 'تعذّر الاتصال بالخادم. أعد المحاولة.';
  if (/download/.test(code)) return 'تعذّر تنزيل الملف. أعد المحاولة.';
  if (/validation|invalid/.test(code)) return 'تحقق من البيانات المدخلة ثم أعد المحاولة.';
  if (/rate_limit|too many/.test(code)) return 'تم تجاوز عدد المحاولات المسموح. أعد المحاولة بعد قليل.';
  return 'تعذّر إتمام العملية. أعد المحاولة.';
}
