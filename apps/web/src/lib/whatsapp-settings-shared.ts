export const WHATSAPP_PAYMENT_TEMPLATE = 'bhd_payment_invoice';
export const WHATSAPP_GENERAL_TEMPLATE = 'bhd_general_notification';

export const WHATSAPP_TEMPLATE_TEXT = {
  ar: {
    payment:
      'مرحباً {{1}}، تفاصيل فاتورتك رقم {{2}} هي: {{3}}. يمكنك عرض الفاتورة والدفع عبر الإنترنت من خلال الرابط التالي {{4}} وشكراً لتعاملكم مع BHD R.',
    general: 'لديك إشعار جديد من منصة BHD R: {{1}} وشكراً لتواصلكم معنا.',
  },
  en: {
    payment:
      'Hello {{1}}, the details of your invoice {{2}} are: {{3}}. You can view the invoice and pay online using {{4}} and thank you for choosing BHD R.',
    general: 'You have a new notification from BHD R: {{1}} and thank you for contacting us.',
  },
} as const;

export type WhatsAppLanguage = 'ar' | 'en';

export type WhatsAppTemplateStatus = {
  name: string;
  language: string;
  status: string;
};

export type WhatsAppDeliveryRow = {
  id: string;
  channel: 'email' | 'whatsapp';
  recipient: string;
  status: 'sent' | 'delivered' | 'read' | 'queued' | 'failed';
  error: string | null;
  at: string;
};

export type WhatsAppSettingsView = {
  enabled: boolean;
  source: 'database' | 'environment' | 'none';
  phoneNumberId: string;
  businessAccountId: string;
  hasToken: boolean;
  hasAppSecret: boolean;
  useTemplates: boolean;
  language: WhatsAppLanguage;
  paymentTemplate: string;
  generalTemplate: string;
  webhookUrl: string;
  verifyToken: string;
  recent: WhatsAppDeliveryRow[];
};

export type WhatsAppActionResult = {
  ok: boolean;
  messageAr: string;
  messageEn: string;
  settings?: WhatsAppSettingsView;
  templates?: WhatsAppTemplateStatus[];
};

export function whatsappDigits(raw: string | null | undefined): string | null {
  const normalized = (raw ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  let digits = normalized.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 8) digits = `968${digits}`;
  if (digits.length === 9 && digits.startsWith('0')) digits = `968${digits.slice(1)}`;
  return /^\d{10,15}$/.test(digits) ? digits : null;
}
