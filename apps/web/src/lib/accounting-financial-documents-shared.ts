export type AccountingDocumentKind = 'invoice' | 'receipt';

export type AccountingFinancialDocuments = {
  invoiceNumber: string;
  tenantName: string;
  email: string | null;
  phone: string | null;
  whatsappConfigured: boolean;
  documents: Array<{
    kind: AccountingDocumentKind;
    number: string;
    url: string;
    shareText: string;
  }>;
  deliveries: Array<{
    id: string;
    kind: string;
    channel: 'email' | 'whatsapp';
    recipient: string;
    status: 'sent' | 'delivered' | 'read' | 'queued' | 'failed';
    error: string | null;
    at: string;
  }>;
};
