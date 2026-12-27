import type { ArrearsCategory } from '@/lib/tenant-ledger';
import type { DebtWarningItem } from '@/lib/tenant-debt-warning';
import type { TenantRequestStatus, TenantRequestType } from '@/lib/tenant-requests-shared';

export type TenantBackground = {
  debtWarnings?: DebtWarningItem[];
  tenant: {
    name: string | null;
    status: string | null;
    email: string | null;
    phone: string | null;
  };
  leases: Array<{
    id: string;
    contract: string | null;
    propertyAr: string | null;
    propertyEn: string | null;
    unitAr: string | null;
    unitEn: string | null;
    status: string;
    startsOn: string;
    endsOn: string;
    currency: string;
    rentMinor: string;
    paidMinor: string | null;
    remainingMinor: string | null;
    arrearsMinor: string | null;
  }>;
  arrears: Array<{
    key: string;
    leaseId: string;
    category: ArrearsCategory;
    dueOn: string;
    amountMinor: string;
    currency: string;
    invoiceNumber: string | null;
  }>;
  invoices: Array<{
    id: string;
    leaseId: string;
    number: string;
    description: string | null;
    status: string;
    dueOn: string;
    currency: string;
    totalMinor: string;
    paidMinor: string;
    remainingMinor: string;
  }>;
  cheques: Array<{
    id: string;
    leaseId: string | null;
    number: string;
    bankName: string;
    amountMinor: string;
    currency: string;
    dueOn: string;
    status: string;
  }>;
  requests: Array<{
    id: string;
    reference: string;
    type: TenantRequestType;
    category: string | null;
    subject: string;
    description: string | null;
    status: TenantRequestStatus;
    priority: string;
    createdAt: string;
    propertyAr: string | null;
    propertyEn: string | null;
    unitAr: string | null;
    unitEn: string | null;
  }>;
};
