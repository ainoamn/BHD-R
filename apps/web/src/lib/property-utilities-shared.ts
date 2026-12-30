import type { UtilityProviderPublic } from '@/lib/property-utilities-providers';

export const UTILITY_ERRORS: Record<string, [string, string]> = {
  forbidden: ['ليست لديك صلاحية حسابات الخدمة.', 'You cannot open service accounts.'],
  utility_invalid: ['تحقق من بيانات الحساب أو الفاتورة.', 'Check the account or bill details.'],
  utility_not_found: ['الحساب أو الفاتورة غير موجودة.', 'The account or bill was not found.'],
  utility_duplicate: ['توجد فاتورة لهذا الحساب في الشهر نفسه.', 'This account already has a bill for that month.'],
  utility_overpay: ['المبلغ أكبر من المتبقي على الفاتورة.', 'The amount is higher than the remaining bill.'],
  utility_conflict: ['تعذّر حفظ التغيير. حدّث الصفحة وحاول مرة أخرى.', 'The change could not be saved. Refresh and try again.'],
  update_failed: ['تعذّر حفظ الحساب. حاول مرة أخرى.', 'The account could not be saved. Try again.'],
  rate_limited: ['محاولات كثيرة خلال دقيقة. انتظر قليلاً ثم احفظ.', 'Too many attempts in one minute. Wait a moment, then save.'],
  csrf_rejected: ['رمز الحماية مرفوض. حدّث الصفحة ثم احفظ.', 'The security token was rejected. Refresh the page, then save.'],
  api_unreachable: ['انتهت مهلة الحفظ. حاول مرة أخرى.', 'Saving timed out. Try again.'],
  network_error: ['تعذر الاتصال أثناء الحفظ. تحقق من الشبكة ثم أعد المحاولة.', 'The connection failed while saving. Check the network and try again.'],
  utility_live_failed: ['تعذّر جلب الفاتورة من شركة الخدمة. يمكن فتح صفحة الاستعلام.', 'The provider bill could not be fetched. The inquiry page can still be opened.'],
};

export type UtilityBillingMode = 'prepaid' | 'postpaid';

export type UtilityService = {
  code: string;
  nameAr: string;
  nameEn: string;
  covers: string[];
  active: boolean;
  sortOrder: number;
};

export type UtilityAccountRow = {
  id: string;
  propertyId: string;
  unitId: string | null;
  buildingNumber: string;
  propertyNameAr: string;
  propertyNameEn: string;
  unitCode: string | null;
  unitNameAr: string | null;
  unitNameEn: string | null;
  serviceCode: string;
  serviceAr: string;
  serviceEn: string;
  accountNumber: string | null;
  meterNumber: string | null;
  provider: string | null;
  billingMode: UtilityBillingMode;
  source: string;
  currency: string;
  billedMinor: string;
  paidMinor: string;
  arrearsMinor: string;
  lastPaidOn: string | null;
  lastReading: string | null;
  meterPhotoAssetId: string | null;
  absent: boolean;
};

export type UtilityBillRow = {
  id: string;
  accountId: string;
  propertyId: string;
  unitId: string | null;
  buildingNumber: string;
  unitCode: string | null;
  serviceCode: string;
  serviceAr: string;
  serviceEn: string;
  accountNumber: string | null;
  billingMode: UtilityBillingMode;
  periodYear: number;
  periodMonth: number;
  dueOn: string | null;
  amountMinor: string;
  paidMinor: string;
  arrearsMinor: string;
  previousReading: string | null;
  currentReading: string | null;
  consumption: string | null;
  notes: string | null;
  currency: string;
  contractReference: string | null;
  tenantName: string | null;
  attachmentAssetId: string | null;
  updatedAt: string | null;
  enteredByName: string | null;
};

export type UtilityBillRevision = {
  id: string;
  billId: string;
  action: 'created' | 'updated';
  changedAt: string;
  changedByName: string | null;
  previousAmountMinor: string | null;
  amountMinor: string;
  periodYear: number;
  periodMonth: number;
};

export type UtilityStatement = {
  account: UtilityAccountRow;
  bills: UtilityBillRow[];
  payments: UtilityPaymentRow[];
  revisions: UtilityBillRevision[];
  billedMinor: string;
  paidMinor: string;
  remainingMinor: string;
};

export type UtilityStatementLine = {
  key: string;
  date: string;
  descriptionAr: string;
  descriptionEn: string;
  debitMinor: string;
  creditMinor: string;
  balanceMinor: string;
  billId: string | null;
  accountId: string | null;
  periodYear: number | null;
  periodMonth: number | null;
};

export type UtilityPaymentRow = {
  id: string;
  billId: string;
  accountId: string;
  paidOn: string;
  amountMinor: string;
  method: string | null;
  reference: string | null;
  buildingNumber: string;
  unitCode: string | null;
  serviceAr: string;
  serviceEn: string;
  accountNumber: string | null;
  periodYear: number;
  periodMonth: number;
  currency: string;
};

export type UtilityMonthUsage = {
  periodYear: number;
  periodMonth: number;
  billedMinor: string;
  paidMinor: string;
  consumption: string | null;
};

export type UtilityCatalog = {
  waterSewageCombined: boolean;
  enabled: string[];
};

export type { UtilityProviderPublic, UtilityProvidersPublic } from '@/lib/property-utilities-providers';

export type UtilityBoard = {
  canWrite: boolean;
  catalog: UtilityCatalog;
  inquiryEnabled?: boolean;
  providers?: UtilityProviderPublic[];
  services: UtilityService[];
  accounts: UtilityAccountRow[];
  bills: UtilityBillRow[];
  payments: UtilityPaymentRow[];
  usage: UtilityMonthUsage[];
  summary: {
    accounts: number;
    prepaid: number;
    postpaid: number;
    billedMinor: string;
    paidMinor: string;
    arrearsMinor: string;
    currency: string;
  };
  contract: {
    reference: string;
    tenantName: string | null;
    startsOn: string;
    endsOn: string;
    unitCode: string | null;
    buildingNumber: string;
  } | null;
};

export type UtilityAlert = {
  arrearsMinor: string;
  currency: string;
  prepaidOnly: boolean;
  items: Array<{
    serviceAr: string;
    serviceEn: string;
    accountNumber: string | null;
    billingMode: UtilityBillingMode;
    arrearsMinor: string;
    unitCode: string | null;
  }>;
};

export type UtilityQuery = {
  propertyId?: string | undefined;
  unitId?: string | undefined;
  accountId?: string | undefined;
  service?: string | undefined;
  year?: string | undefined;
  month?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  contract?: string | undefined;
  view?: string | undefined;
  leaseId?: string | undefined;
};

export type UtilityRegistryAccount = {
  id: string;
  unitId: string | null;
  serviceCode: string;
  serviceAr: string;
  serviceEn: string;
  accountNumber: string | null;
  meterNumber: string | null;
  provider: string | null;
  billingMode: UtilityBillingMode;
  meterPhotoAssetId: string | null;
  absent: boolean;
};

export type UtilityRegistryUnit = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
};

export type UtilityRegistryProperty = {
  id: string;
  kind: string;
  buildingNumber: string;
  nameAr: string;
  nameEn: string;
  units: UtilityRegistryUnit[];
  accounts: UtilityRegistryAccount[];
};

export type UtilityRegistry = {
  canWrite: boolean;
  services: UtilityService[];
  properties: UtilityRegistryProperty[];
};

const METERED_SERVICES = new Set(['electricity', 'water', 'water_sewage', 'sewage', 'gas', 'cooling']);

export function utilityRemainingMinor(amount: string | null | undefined, paid: string | null | undefined): string {
  const left = BigInt(amount || '0') - BigInt(paid || '0');
  return (left > 0n ? left : 0n).toString();
}

export function utilityAccountIncomplete(account: {
  serviceCode: string;
  accountNumber: string | null;
  meterNumber: string | null;
}): boolean {
  if (!account.accountNumber?.trim()) return true;
  return METERED_SERVICES.has(account.serviceCode) && !account.meterNumber?.trim();
}

export function utilityError(code: string, ar: boolean): string {
  const pair = UTILITY_ERRORS[code];
  if (!pair) return ar ? 'تعذّر إكمال العملية.' : 'The action could not be completed.';
  return ar ? pair[0] : pair[1];
}

export const MONTH_NAMES_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export const MONTH_NAMES_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function monthName(month: number, ar: boolean): string {
  const names = ar ? MONTH_NAMES_AR : MONTH_NAMES_EN;
  return names[month - 1] || String(month);
}

export function periodLabel(year: number, month: number, ar: boolean): string {
  const date = new Date(Date.UTC(year, month - 1, 1));
  return date.toLocaleDateString(ar ? 'ar-OM' : 'en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function utilityStatementLines(statement: UtilityStatement): UtilityStatementLine[] {
  const events: Array<UtilityStatementLine & { sort: string }> = [];
  for (const bill of statement.bills) {
    events.push({
      key: `bill-${bill.id}`,
      date: bill.dueOn || monthEnd(bill.periodYear, bill.periodMonth),
      descriptionAr: `فاتورة ${periodLabel(bill.periodYear, bill.periodMonth, true)}`,
      descriptionEn: `${periodLabel(bill.periodYear, bill.periodMonth, false)} bill`,
      debitMinor: bill.amountMinor,
      creditMinor: '0',
      balanceMinor: '0',
      billId: bill.id,
      accountId: bill.accountId,
      periodYear: bill.periodYear,
      periodMonth: bill.periodMonth,
      sort: `${bill.dueOn || monthEnd(bill.periodYear, bill.periodMonth)}-1-${bill.id}`,
    });
  }
  for (const payment of statement.payments) {
    events.push({
      key: `pay-${payment.id}`,
      date: payment.paidOn,
      descriptionAr: `دفعة ${periodLabel(payment.periodYear, payment.periodMonth, true)}${payment.reference ? ` · ${payment.reference}` : ''}`,
      descriptionEn: `${periodLabel(payment.periodYear, payment.periodMonth, false)} payment${payment.reference ? ` · ${payment.reference}` : ''}`,
      debitMinor: '0',
      creditMinor: payment.amountMinor,
      balanceMinor: '0',
      billId: payment.billId,
      accountId: payment.accountId,
      periodYear: payment.periodYear,
      periodMonth: payment.periodMonth,
      sort: `${payment.paidOn}-2-${payment.id}`,
    });
  }
  events.sort((left, right) => left.sort.localeCompare(right.sort));
  let balance = 0n;
  return events.map((event) => {
    balance += BigInt(event.debitMinor || '0') - BigInt(event.creditMinor || '0');
    return {
      key: event.key,
      date: event.date,
      descriptionAr: event.descriptionAr,
      descriptionEn: event.descriptionEn,
      debitMinor: event.debitMinor,
      creditMinor: event.creditMinor,
      balanceMinor: balance.toString(),
      billId: event.billId,
      accountId: event.accountId,
      periodYear: event.periodYear,
      periodMonth: event.periodMonth,
    };
  });
}

export function monthEnd(year: number, month: number): string {
  const date = new Date(Date.UTC(year, month, 0));
  return date.toISOString().slice(0, 10);
}

export function monthStart(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}-01`;
}
