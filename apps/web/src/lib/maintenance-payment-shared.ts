import type { MaintenanceReceiptDocument } from '@/lib/maintenance-receipt-shared';
import type { MaintenanceTransfer } from '@/lib/tenant-requests-shared';

export type MaintenancePaymentSide = 'tenant' | 'staff';

export type MaintenancePaymentView = {
  requestId: string;
  reference: string;
  requestStatus: string;
  invoiceId: string;
  invoiceNumber: string;
  currency: string;
  totalMinor: string;
  remainingMinor: string;
  state: 'unpaid' | 'paid' | 'cancelled';
  expiresAt: string | null;
  paidMethod: string | null;
  transfer: MaintenanceTransfer | null;
  cardAvailable: boolean;
  cardMode?: 'live' | 'sandbox' | null;
  subject?: string;
  propertyNameAr?: string | null;
  propertyNameEn?: string | null;
  unitCode?: string | null;
  issuedAt?: string;
  paidMinor?: string;
  paymentReceipt?: MaintenanceReceiptDocument | null;
  transferAvailable: boolean;
  canRecordPayments: boolean;
  canCancel: boolean;
  bank: {
    bankName: string;
    holderAr: string;
    holderEn: string;
    iban: string;
    accountNumber: string;
  } | null;
};

export type AccountingMaintenanceInvoice = {
  requestId: string;
  reference: string;
  invoiceNumber: string;
  tenantName: string | null;
  propertyNameAr: string | null;
  propertyNameEn: string | null;
  unitCode: string | null;
  currency: string;
  remainingMinor: string;
  totalMinor: string;
  expiresAt: string | null;
  transferPending: boolean;
};

export const MAINTENANCE_RECEIPT_MAX = 4_000_000;

export function maintenanceTime(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function maintenanceMethodLabel(method: string | null | undefined, ar: boolean): string {
  const labels: Record<string, [string, string]> = {
    cash: ['نقداً', 'Cash'],
    bank_transfer: ['تحويل بنكي', 'Bank transfer'],
    card: ['بطاقة', 'Card'],
    cheque: ['شيك', 'Cheque'],
  };
  const label = method ? labels[method] : undefined;
  return label ? label[ar ? 0 : 1] : '';
}
