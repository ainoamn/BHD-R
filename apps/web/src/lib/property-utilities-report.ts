import { formatMoney } from '@/lib/format';
import {
  periodLabel,
  utilityRemainingMinor,
  type UtilityBoard,
  type UtilityQuery,
} from '@/lib/property-utilities-shared';
import type { LeasingReportSheet } from '@/lib/leasing-report-files';

export type UtilityReportSheet = LeasingReportSheet & { name: string };

function money(amount: string, currency: string, locale: 'ar' | 'en'): string {
  return formatMoney(amount, currency, locale);
}

function billingLabel(mode: 'prepaid' | 'postpaid', ar: boolean): string {
  if (mode === 'prepaid') return ar ? 'مسبق الدفع' : 'Prepaid';
  return ar ? 'آجل الدفع' : 'Postpaid';
}

export function utilityReportSubtitle(board: UtilityBoard, locale: 'ar' | 'en', query: UtilityQuery = {}): string {
  const ar = locale === 'ar';
  const parts: string[] = [];
  if (board.contract) {
    parts.push(`${ar ? 'العقد' : 'Contract'} ${board.contract.reference}`);
  }
  if (query.service) {
    const service = board.services.find((row) => row.code === query.service);
    if (service) parts.push(ar ? service.nameAr : service.nameEn);
  }
  if (query.year) parts.push(`${ar ? 'السنة' : 'Year'} ${query.year}`);
  if (query.month) parts.push(`${ar ? 'الشهر' : 'Month'} ${query.month}`);
  if (query.from || query.to) {
    parts.push(`${query.from || '…'} → ${query.to || '…'}`);
  }
  if (query.view === 'arrears') parts.push(ar ? 'المتأخرات' : 'Arrears');
  if (query.view === 'payments') parts.push(ar ? 'المدفوعات' : 'Payments');
  if (!parts.length) {
    return ar ? 'حسابات الخدمة والمتأخرات والمدفوعات' : 'Service accounts, arrears and payments';
  }
  return parts.join(' · ');
}

export function utilityAccountSheet(board: UtilityBoard, locale: 'ar' | 'en'): UtilityReportSheet {
  const ar = locale === 'ar';
  return {
    name: ar ? 'الحسابات' : 'Accounts',
    title: ar ? 'حسابات خدمات العقارات' : 'Property service accounts',
    columns: ar
      ? ['م', 'العقار', 'رقم المبنى', 'الوحدة', 'الخدمة', 'رقم الحساب', 'العداد', 'نوع الدفع', 'المتبقي', 'آخر دفعة']
      : ['#', 'Property', 'Building', 'Unit', 'Service', 'Account', 'Meter', 'Billing', 'Remaining', 'Last payment'],
    rows: board.accounts.map((account, index) => [
      String(index + 1),
      ar ? account.propertyNameAr : account.propertyNameEn,
      account.buildingNumber,
      account.unitCode || (ar ? 'المبنى' : 'Building'),
      ar ? account.serviceAr : account.serviceEn,
      account.accountNumber || '—',
      account.meterNumber || '—',
      billingLabel(account.billingMode, ar),
      money(
        account.billingMode === 'prepaid' ? '0' : utilityRemainingMinor(account.billedMinor, account.paidMinor),
        account.currency,
        locale,
      ),
      account.lastPaidOn || '—',
    ]),
  };
}

export function utilityBillSheet(board: UtilityBoard, locale: 'ar' | 'en'): UtilityReportSheet {
  const ar = locale === 'ar';
  return {
    name: ar ? 'الفواتير' : 'Bills',
    title: ar ? 'فواتير خدمات العقارات' : 'Property service bills',
    columns: ar
      ? ['م', 'الشهر', 'المبنى', 'الوحدة', 'الخدمة', 'رقم الحساب', 'المبلغ', 'المدفوع', 'المتبقي', 'الاستهلاك']
      : ['#', 'Month', 'Building', 'Unit', 'Service', 'Account', 'Amount', 'Paid', 'Remaining', 'Consumption'],
    rows: board.bills.map((bill, index) => [
      String(index + 1),
      periodLabel(bill.periodYear, bill.periodMonth, ar),
      bill.buildingNumber,
      bill.unitCode || '—',
      ar ? bill.serviceAr : bill.serviceEn,
      bill.accountNumber || '—',
      money(bill.amountMinor, bill.currency, locale),
      money(bill.paidMinor, bill.currency, locale),
      money(utilityRemainingMinor(bill.amountMinor, bill.paidMinor), bill.currency, locale),
      bill.consumption || '—',
    ]),
  };
}

export function utilityPaymentSheet(board: UtilityBoard, locale: 'ar' | 'en'): UtilityReportSheet {
  const ar = locale === 'ar';
  return {
    name: ar ? 'المدفوعات' : 'Payments',
    title: ar ? 'مدفوعات خدمات العقارات' : 'Property service payments',
    columns: ar
      ? ['م', 'تاريخ الدفع', 'المبنى', 'الوحدة', 'الخدمة', 'رقم الحساب', 'الشهر', 'المبلغ', 'الطريقة', 'المرجع']
      : ['#', 'Paid on', 'Building', 'Unit', 'Service', 'Account', 'Month', 'Amount', 'Method', 'Reference'],
    rows: board.payments.map((payment, index) => [
      String(index + 1),
      payment.paidOn,
      payment.buildingNumber,
      payment.unitCode || '—',
      ar ? payment.serviceAr : payment.serviceEn,
      payment.accountNumber || '—',
      periodLabel(payment.periodYear, payment.periodMonth, ar),
      money(payment.amountMinor, payment.currency, locale),
      payment.method || '—',
      payment.reference || '—',
    ]),
  };
}

export function utilityWorkbookSheets(board: UtilityBoard, locale: 'ar' | 'en'): UtilityReportSheet[] {
  const sheets = [utilityAccountSheet(board, locale)];
  if (board.bills.length) sheets.push(utilityBillSheet(board, locale));
  if (board.payments.length) sheets.push(utilityPaymentSheet(board, locale));
  return sheets;
}

export function utilityPdfSheet(board: UtilityBoard, locale: 'ar' | 'en', view?: string): UtilityReportSheet {
  if (view === 'payments') return utilityPaymentSheet(board, locale);
  return utilityAccountSheet(board, locale);
}

export function utilityPdfRows(sheet: UtilityReportSheet, locale: 'ar' | 'en'): string[][] {
  if (sheet.rows.length) return sheet.rows.map((row) => row.map((cell) => (cell == null ? '' : String(cell))));
  const empty = locale === 'ar' ? 'لا توجد بيانات مطابقة.' : 'No matching data.';
  return [[empty, ...sheet.columns.slice(1).map(() => '')]];
}

export function maskUtilityAccount(value: string | null | undefined): string {
  const text = value?.trim() ?? '';
  if (!text) return '—';
  if (text.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(6, text.length - 4))}${text.slice(-4)}`;
}

/** Public verification copies hide account and meter numbers. */
export function maskUtilityBoard(board: UtilityBoard): UtilityBoard {
  return {
    ...board,
    accounts: board.accounts.map((row) => ({
      ...row,
      accountNumber: row.accountNumber ? maskUtilityAccount(row.accountNumber) : null,
      meterNumber: row.meterNumber ? maskUtilityAccount(row.meterNumber) : null,
    })),
    bills: board.bills.map((row) => ({
      ...row,
      accountNumber: row.accountNumber ? maskUtilityAccount(row.accountNumber) : null,
    })),
    payments: board.payments.map((row) => ({
      ...row,
      accountNumber: row.accountNumber ? maskUtilityAccount(row.accountNumber) : null,
    })),
  };
}
