export type MaintenanceIssuedReceipt = {
  number: string;
  issuedAt: string;
  paymentId: string;
  invoiceNumber: string;
  requestReference: string;
  subject: string;
  tenantName: string;
  issuerAr: string;
  issuerEn: string;
  propertyAr: string;
  propertyEn: string;
  unitCode: string;
  amountMinor: string;
  totalMinor: string;
  currency: string;
  method: string;
  provider: string;
  transactionReference: string;
  cardLast4: string | null;
  cardBrand: string | null;
  pilot: boolean;
};

export type MaintenanceReceiptDocument = MaintenanceIssuedReceipt & {
  qrSvg: string;
  url: string;
};

export const MAINTENANCE_DEMO_CARD = '4242424242424242';
export const MAINTENANCE_DECLINED_CARD = '4000000000000002';

export const DEFAULT_MAINTENANCE_DAYS = 3;
export const MAX_MAINTENANCE_DAYS = 365;

export function validMaintenanceDays(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= DEFAULT_MAINTENANCE_DAYS &&
    value <= MAX_MAINTENANCE_DAYS
  );
}

export type MaintenanceDeadlineAdminView = {
  days: number;
  requests: Array<{
    id: string;
    organizationId: string;
    organizationAr: string;
    organizationEn: string;
    reference: string;
    subject: string;
    tenantName: string | null;
    invoiceNumber: string;
    expiresAt: string;
  }>;
};

export function maintenanceReceiptPath(
  locale: 'ar' | 'en',
  requestId: string,
  side: 'tenant' | 'staff',
): string {
  return `/${locale}/maintenance-receipt/${encodeURIComponent(requestId)}?side=${side}`;
}
