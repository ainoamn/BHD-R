import { requestNeedsCheque, type TenantRequestType } from '@/lib/tenant-requests-shared';

export type Bilingual = { ar: string; en: string };
export type GuideOption = Bilingual & { id: string; icon?: string };

const o = (id: string, ar: string, en: string, icon?: string): GuideOption => ({
  id,
  ar,
  en,
  ...(icon ? { icon } : {}),
});

export type GuideField = {
  id: string;
  label: Bilingual;
  kind: 'text' | 'date' | 'select' | 'number';
  required?: boolean;
  options?: GuideOption[];
};

const PAYMENT_METHODS = [
  o('bank_transfer', 'تحويل بنكي', 'Bank transfer'),
  o('cash', 'نقداً', 'Cash'),
  o('card', 'بطاقة', 'Card'),
  o('cheque', 'شيك', 'Cheque'),
  o('other', 'طريقة أخرى', 'Other method'),
];

const VISIT_TIMES = [
  o('morning', 'صباحاً', 'Morning'),
  o('afternoon', 'بعد الظهر', 'Afternoon'),
  o('evening', 'مساءً', 'Evening'),
  o('any', 'أي وقت', 'Any time'),
];

export const GUIDE_CATEGORIES: Partial<
  Record<TenantRequestType, { title: Bilingual; options: GuideOption[] }>
> = {
  maintenance: {
    title: { ar: 'اختر نوع الصيانة', en: 'Choose the type of maintenance' },
    options: [
      o('plumbing', 'سباكة', 'Plumbing', '🚰'),
      o('carpentry', 'نجارة', 'Carpentry', '🪚'),
      o('electrical', 'كهرباء', 'Electricity', '⚡'),
      o('ac', 'تكييف وتهوية', 'Air conditioning & ventilation', '❄️'),
      o('painting', 'دهانات', 'Painting', '🎨'),
      o('building', 'بناء وترميم', 'Building & repairs', '🧱'),
      o('tiles', 'بلاط وأرضيات', 'Tiles & flooring', '▦'),
      o('aluminum', 'ألمنيوم وزجاج', 'Aluminium & glass', '🪟'),
      o('locks', 'أبواب وأقفال', 'Doors & locks', '🔐'),
      o('appliances', 'أجهزة منزلية', 'Home appliances', '🔌'),
      o('water_heater', 'سخانات وخزانات المياه', 'Water heaters & tanks', '💧'),
      o('waterproofing', 'عزل ورطوبة', 'Waterproofing & damp', '🏠'),
      o('pest', 'مكافحة الحشرات', 'Pest control', '🐜'),
      o('cleaning', 'تنظيف', 'Cleaning', '🧹'),
      o('elevator', 'مصاعد', 'Elevators', '🛗'),
      o('fire', 'أنظمة الحريق والسلامة', 'Fire & safety systems', '🧯'),
      o('security', 'كاميرات وأنظمة أمنية', 'Cameras & security systems', '📹'),
      o('internet', 'إنترنت واتصالات', 'Internet & communications', '📡'),
      o('garden', 'حدائق ومساحات خارجية', 'Gardens & outdoor areas', '🌿'),
      o('furniture', 'أثاث', 'Furniture', '🛋️'),
      o('other', 'صيانة أخرى', 'Other maintenance', '🔧'),
    ],
  },
  lease_cancel: {
    title: { ar: 'اختر سبب إنهاء العقد', en: 'Choose the reason for ending the lease' },
    options: [
      o('moving', 'الانتقال إلى عقار آخر', 'Moving to another property'),
      o('work', 'تغيير العمل أو السفر', 'Job change or relocation'),
      o('financial', 'ظروف مالية', 'Financial circumstances'),
      o('property', 'حالة العقار', 'Condition of the property'),
      o('end_term', 'عدم التجديد عند انتهاء المدة', 'Leaving at the end of the term'),
      o('other', 'سبب آخر', 'Other reason'),
    ],
  },
  lease_renew: {
    title: { ar: 'اختر مدة التجديد', en: 'Choose the renewal period' },
    options: [
      o('month', 'شهر واحد', 'One month'),
      o('three_months', '3 أشهر', '3 months'),
      o('six_months', '6 أشهر', '6 months'),
      o('one_year', 'سنة واحدة', 'One year'),
      o('two_years', 'سنتان', 'Two years'),
      o('other', 'مدة أخرى', 'Other period'),
    ],
  },
  contract_amend: {
    title: { ar: 'اختر البند المراد تعديله', en: 'Choose the contract term to amend' },
    options: [
      o('rent', 'قيمة الإيجار', 'Rent amount'),
      o('payment', 'طريقة أو مواعيد الدفع', 'Payment method or schedule'),
      o('duration', 'مدة العقد', 'Contract duration'),
      o('occupants', 'عدد القاطنين أو المستخدمين', 'Occupants or users'),
      o('usage', 'استخدام العقار', 'Use of the property'),
      o('tenant_data', 'بيانات المستأجر', 'Tenant details'),
      o('utilities', 'الخدمات والمرافق', 'Utilities & services'),
      o('other', 'بند آخر', 'Other term'),
    ],
  },
  payment_arrangement: {
    title: { ar: 'اختر نوع ترتيب السداد', en: 'Choose the payment arrangement' },
    options: [
      o('instalments', 'تقسيط المبالغ المستحقة', 'Pay outstanding amounts in instalments'),
      o('defer', 'تأجيل موعد السداد', 'Defer a payment'),
      o('early', 'طلب سداد مبكر', 'Request early payment'),
      o('change_method', 'تغيير طريقة الدفع', 'Change payment method'),
      o('paid', 'الإبلاغ عن دفعة تمت', 'Report a completed payment'),
      o('deposit', 'استرداد مبلغ التأمين', 'Refund the security deposit'),
      o('dispute', 'الاعتراض على فاتورة أو مبلغ', 'Dispute an invoice or charge'),
      o('other', 'ترتيب آخر', 'Other arrangement'),
    ],
  },
  report_property: {
    title: { ar: 'اختر نوع البلاغ عن العقار', en: 'Choose the type of property report' },
    options: [
      o('safety', 'خطر على السلامة', 'Safety hazard'),
      o('noise', 'إزعاج أو ضوضاء', 'Noise or disturbance'),
      o('common', 'ضرر في المرافق المشتركة', 'Damage to shared facilities'),
      o('cleanliness', 'نظافة أو نفايات', 'Cleanliness or waste'),
      o('parking', 'مواقف السيارات', 'Parking'),
      o('security', 'أمن العقار', 'Property security'),
      o('violation', 'مخالفة لشروط السكن', 'Violation of property rules'),
      o('utilities', 'انقطاع خدمة', 'Service outage'),
      o('other', 'بلاغ آخر', 'Other report'),
    ],
  },
  report_staff: {
    title: { ar: 'اختر نوع البلاغ عن الموظف', en: 'Choose the type of staff report' },
    options: [
      o('conduct', 'سوء تعامل', 'Inappropriate conduct'),
      o('delay', 'تأخير أو عدم استجابة', 'Delay or lack of response'),
      o('work', 'جودة العمل', 'Quality of work'),
      o('privacy', 'دخول العقار أو الخصوصية', 'Property access or privacy'),
      o('financial', 'مخالفة مالية', 'Financial misconduct'),
      o('thanks', 'شكر وتقدير', 'Thanks & appreciation'),
      o('other', 'بلاغ آخر', 'Other report'),
    ],
  },
  other: {
    title: { ar: 'اختر موضوع الطلب', en: 'Choose the subject of your request' },
    options: [
      o('keys', 'مفاتيح أو بطاقات دخول', 'Keys or access cards'),
      o('documents', 'مستندات أو شهادات', 'Documents or certificates'),
      o('renovation', 'إذن بتعديلات أو ديكور', 'Permission for alterations or decoration'),
      o('parking', 'موقف سيارات', 'Parking space'),
      o('visitors', 'زوار أو دخول مقاولين', 'Visitors or contractor access'),
      o('utilities', 'خدمات الكهرباء والمياه', 'Electricity & water services'),
      o('general', 'استفسار عام', 'General enquiry'),
      o('suggestion', 'اقتراح', 'Suggestion'),
      o('other', 'موضوع آخر', 'Other subject'),
    ],
  },
};

const field = (
  id: string,
  ar: string,
  en: string,
  kind: GuideField['kind'] = 'text',
  required = false,
  options?: GuideOption[],
): GuideField => ({
  id,
  label: { ar, en },
  kind,
  required,
  ...(options ? { options } : {}),
});

export function guideFields(type: TenantRequestType, category?: string | null): GuideField[] {
  switch (type) {
    case 'maintenance':
      return [
        // Retained so previously submitted requests still display their location.
        field('location', 'مكان المشكلة داخل العقار', 'Location within the property', 'text', false),
        field(
          'visitTime',
          'الوقت المناسب لزيارة الفني',
          'Preferred technician visit time',
          'select',
          false,
          VISIT_TIMES,
        ),
      ];
    case 'cheque_paid':
      return [
        field('paymentMethod', 'طريقة الدفع', 'Payment method', 'select', true, PAYMENT_METHODS),
        field('paymentDate', 'تاريخ الدفع', 'Payment date', 'date', true),
        field('paymentReference', 'رقم الحوالة أو الإيصال', 'Transfer or receipt number'),
      ];
    case 'cheque_prepay':
      return [
        field(
          'paymentMethod',
          'طريقة الدفع المقترحة',
          'Proposed payment method',
          'select',
          true,
          PAYMENT_METHODS,
        ),
        field('paymentDate', 'تاريخ الدفع المقترح', 'Proposed payment date', 'date', true),
      ];
    case 'cheque_hold':
      return [field('holdUntil', 'تعليق الصرف حتى تاريخ', 'Hold collection until', 'date', true)];
    case 'cheque_replace':
      return [
        field('replacementNumber', 'رقم الشيك البديل', 'Replacement cheque number'),
        field('replacementBank', 'بنك الشيك البديل', 'Replacement cheque bank'),
      ];
    case 'cheque_split':
      return [
        field(
          'instalments',
          'عدد الأقساط المقترح',
          'Proposed number of instalments',
          'number',
          true,
        ),
      ];
    case 'cheque_merge':
      return [field('otherCheques', 'أرقام الشيكات الأخرى', 'Other cheque numbers', 'text', true)];
    case 'cheque_correct':
      return [field('correction', 'البيان المراد تصحيحه', 'Detail to correct', 'text', true)];
    case 'lease_cancel':
      return [
        field(
          'handoverTime',
          'الوقت المناسب لتسليم العقار',
          'Preferred handover time',
          'select',
          false,
          VISIT_TIMES,
        ),
      ];
    case 'lease_renew':
      return [
        field('renewalTerms', 'شروط التجديد', 'Renewal terms', 'select', true, [
          o('same', 'بنفس الشروط الحالية', 'Same current terms'),
          o('changes', 'مع تغيير بعض الشروط', 'With changes to some terms'),
        ]),
      ];
    case 'contract_amend':
      return [
        field('proposedChange', 'التعديل المقترح', 'Proposed amendment', 'text', true),
        field('effectiveDate', 'تاريخ بدء التعديل المقترح', 'Proposed effective date', 'date'),
      ];
    case 'payment_arrangement':
      if (category === 'paid') {
        return [
          field('paymentMethod', 'طريقة الدفع', 'Payment method', 'select', true, PAYMENT_METHODS),
          field('paymentDate', 'تاريخ الدفع', 'Payment date', 'date', true),
          field('paymentReference', 'رقم الحوالة أو الإيصال', 'Transfer or receipt number'),
        ];
      }
      if (category === 'instalments') {
        return [
          field(
            'instalments',
            'عدد الأقساط المقترح',
            'Proposed number of instalments',
            'number',
            true,
          ),
          field('startDate', 'تاريخ أول قسط', 'First instalment date', 'date', true),
        ];
      }
      if (category === 'defer' || category === 'early') {
        return [field('startDate', 'تاريخ السداد المقترح', 'Proposed payment date', 'date', true)];
      }
      if (category === 'change_method') {
        return [
          field(
            'paymentMethod',
            'طريقة الدفع المطلوبة',
            'Requested payment method',
            'select',
            true,
            PAYMENT_METHODS,
          ),
        ];
      }
      if (category === 'dispute') {
        return [
          field(
            'invoice',
            'رقم الفاتورة أو المبلغ المعني',
            'Invoice number or amount concerned',
            'text',
            true,
          ),
        ];
      }
      return [];
    case 'report_property':
      return [
        field('location', 'مكان البلاغ', 'Location of the incident', 'text', true),
        field('incidentDate', 'تاريخ الواقعة', 'Date of the incident', 'date'),
      ];
    case 'report_staff':
      return [field('incidentDate', 'تاريخ الواقعة', 'Date of the incident', 'date')];
    case 'other':
      return category === 'keys'
        ? [field('keyCount', 'عدد المفاتيح أو البطاقات', 'Number of keys or cards', 'number', true)]
        : category === 'visitors' || category === 'renovation'
          ? [field('startDate', 'التاريخ المقترح', 'Proposed date', 'date', true)]
          : [];
    default:
      return [];
  }
}

export function attachmentRequired(type: TenantRequestType, category?: string | null): boolean {
  return (
    type === 'maintenance' ||
    type === 'cheque_paid' ||
    (type === 'payment_arrangement' && category === 'paid')
  );
}

export function isPaymentProof(type: TenantRequestType, category?: string | null): boolean {
  return type === 'cheque_paid' || (type === 'payment_arrangement' && category === 'paid');
}

export function validGuideDate(value: string | undefined | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function guideCategoryLabel(
  type: TenantRequestType,
  category: string | null | undefined,
  ar: boolean,
): string | null {
  const found = GUIDE_CATEGORIES[type]?.options.find((item) => item.id === category);
  return found ? (ar ? found.ar : found.en) : null;
}

export function guideFieldValue(fieldDef: GuideField, value: string, ar: boolean): string {
  const option = fieldDef.options?.find((item) => item.id === value);
  return option ? (ar ? option.ar : option.en) : value;
}

export function guidePriorityLabel(priority: string, ar: boolean): string {
  const labels: Record<string, Bilingual> = {
    low: { ar: 'منخفضة', en: 'Low' },
    normal: { ar: 'عادية', en: 'Normal' },
    high: { ar: 'عالية', en: 'High' },
    urgent: { ar: 'عاجلة', en: 'Urgent' },
  };
  const label = labels[priority];
  return label ? (ar ? label.ar : label.en) : priority;
}

export function chequeStatusLabel(status: string | undefined, ar: boolean): string {
  const labels: Record<string, Bilingual> = {
    pending: { ar: 'قيد الانتظار', en: 'Pending' },
    accepted: { ar: 'مقبول', en: 'Accepted' },
    rejected: { ar: 'مرفوض', en: 'Rejected' },
    deposited: { ar: 'مودع في البنك', en: 'Deposited' },
    cleared: { ar: 'محصّل', en: 'Cleared' },
    bounced: { ar: 'مرتجع', en: 'Bounced' },
    cancelled: { ar: 'ملغى', en: 'Cancelled' },
    postponed: { ar: 'مؤجل', en: 'Postponed' },
    insufficient_funds: { ar: 'رصيد غير كافٍ', en: 'Insufficient funds' },
    partially_cleared: { ar: 'محصّل جزئياً', en: 'Partially cleared' },
    in_hand: { ar: 'لدى المالك', en: 'Held by landlord' },
    under_collection: { ar: 'قيد التحصيل', en: 'Under collection' },
    on_hold: { ar: 'معلّق', en: 'On hold' },
  };
  const label = status ? labels[status] : undefined;
  return label ? (ar ? label.ar : label.en) : (status ?? '');
}

export function cleanSpecifics(
  type: TenantRequestType,
  category: string | null | undefined,
  input: Record<string, string> | undefined,
  today: string,
): Record<string, string> | null {
  const result: Record<string, string> = {};
  for (const def of guideFields(type, category)) {
    const value = input?.[def.id]?.trim() ?? '';
    if (!value) {
      if (def.required) return null;
      continue;
    }
    if (value.length > 300) return null;
    if (def.kind === 'date' && !validGuideDate(value)) return null;
    if (def.kind === 'select' && !def.options?.some((item) => item.id === value)) return null;
    if (def.kind === 'number' && !(/^\d{1,3}$/.test(value) && Number(value) >= 1)) return null;
    if ((def.id === 'paymentDate' && isPaymentProof(type, category)) || def.id === 'incidentDate') {
      if (value > today) return null;
    }
    result[def.id] = value;
  }
  return result;
}

export const REQUEST_PDF_MAX_BYTES = 1_500_000;

export type TenantChequeOption = {
  id: string;
  leaseId: string;
  number: string;
  dueOn: string;
  amountMinor: string;
  currency: string;
  bankName: string;
  status: string;
  propertyAr: string | null;
  propertyEn: string | null;
  unitAr: string | null;
  unitEn: string | null;
};

export type TenantPropertyOption = {
  leaseId: string;
  propertyAr: string | null;
  propertyEn: string | null;
  unitAr: string | null;
  unitEn: string | null;
  unitCode: string | null;
  startsOn: string;
  endsOn: string;
};

export function isChequeGroup(type: TenantRequestType | null | undefined): boolean {
  return Boolean(type && requestNeedsCheque(type));
}
