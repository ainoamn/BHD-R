import type { WhatsAppDeliveryRow } from '@/lib/whatsapp-settings-shared';

export type PaymentLinkStatus = {
  requestId: string;
  invoiceNumber: string;
  payable: boolean;
  email: string | null;
  phone: string | null;
  url: string | null;
  lastSentAt: string | null;
  whatsappConfigured: boolean;
  deliveries: WhatsAppDeliveryRow[];
};

export type PendingAccountingMaintenance = {
  requestId: string;
  reference: string;
  subject: string;
  tenantName: string | null;
  propertyNameAr: string | null;
  propertyNameEn: string | null;
  unitCode: string | null;
  currency: string;
};
