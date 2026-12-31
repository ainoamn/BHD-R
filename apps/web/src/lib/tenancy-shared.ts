/** Client-safe shapes and alert rules for the signed-in account's own rentals and bookings. */
import { contractKindLabel, groupContractRowsByParent } from '@/lib/contract-list-facets';
import { installmentKeyOf, type LeaseStatement } from '@/lib/tenant-ledger';
import type { TenantRequest } from '@/lib/tenant-requests-shared';

export type TenancyLandlord = { organizationId: string; ar: string; en: string };

export type TenancyContract = {
  id: string;
  landlord: TenancyLandlord;
  reference: string;
  kind: string;
  /** Parent contract when this row is an amendment / renewal addendum. */
  parentContractId: string | null;
  status: string;
  tenantSigned: boolean;
  startsOn: string | null;
  endsOn: string | null;
  unitCode: string | null;
  unitAr: string | null;
  unitEn: string | null;
  amountMinor: string | null;
  currency: string | null;
  /** Reference of the daily stay booking the contract was issued for. */
  stayReference: string | null;
  /** day_use / overnight_only / overnight_stay when the contract is for a stay booking. */
  stayType: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  /** Linked stay booking status (`confirmed`, `no_show`, …) when this is a daily-stay contract. */
  stayBookingStatus: string | null;
  createdAt: string;
  /** Management returned a renewal document or cheque photo for correction. */
  renewalCorrectionNeeded?: boolean;
};

export type TenancyContractGroup = {
  root: TenancyContract;
  attachments: TenancyContract[];
};

/** One row per original contract; amendments hang off as attachments. */
export function tenancyContractGroups(contracts: TenancyContract[]): TenancyContractGroup[] {
  return groupContractRowsByParent(contracts);
}

/**
 * End date the tenant should see for a contract group: prefer a signed renewal
 * (or pending clearance end) over the original addendum dates that stay frozen.
 */
export function tenancyEffectiveContractEndsOn(
  root: TenancyContract,
  attachments: TenancyContract[],
  leases: TenancyLease[],
): string | null {
  const relatedIds = new Set<string>([root.id, ...attachments.map((row) => row.id)]);
  const lease =
    leases.find(
      (row) =>
        (row.contractId != null && relatedIds.has(row.contractId)) ||
        (row.renewalPendingContractId != null && relatedIds.has(row.renewalPendingContractId)),
    ) ?? null;

  const candidates: string[] = [];
  if (lease?.renewalPendingEndsOn) candidates.push(lease.renewalPendingEndsOn.slice(0, 10));
  if (lease?.endsOn) candidates.push(lease.endsOn.slice(0, 10));
  for (const row of attachments) {
    if (row.kind === 'renewal' && row.status === 'signed' && row.endsOn) {
      candidates.push(row.endsOn.slice(0, 10));
    }
  }
  if (root.endsOn) candidates.push(root.endsOn.slice(0, 10));
  if (!candidates.length) return null;
  return candidates.reduce((latest, day) => (day > latest ? day : latest));
}

/** Lease end date including a signed renewal still awaiting accountant clearance. */
export function tenancyEffectiveLeaseEndsOn(lease: TenancyLease): string {
  const pending = lease.renewalPendingEndsOn?.slice(0, 10) ?? null;
  const current = lease.endsOn.slice(0, 10);
  if (pending && pending > current) return pending;
  return current;
}

export function tenancyContractKindLabel(kind: string, ar: boolean): string {
  return contractKindLabel(kind, ar);
}

export type TenancyLease = {
  id: string;
  contractId: string | null;
  landlord: TenancyLandlord;
  status: string;
  startsOn: string;
  endsOn: string;
  rentMinor: string;
  currency: string;
  unitCode: string | null;
  unitAr: string | null;
  unitEn: string | null;
  /** Issued for a daily stay rather than a long-term rental. */
  fromStay: boolean;
  /** Signed renewal awaiting clearance onto this lease (suppresses “ending soon”). */
  renewalPendingContractId: string | null;
  /** End date already accepted on the pending renewal addendum. */
  renewalPendingEndsOn: string | null;
};

/** Deposit-refund lifecycle mirrored from the host/accountant stay_refunds row. */
export type TenancyDepositRefund = {
  status: 'requested' | 'approved' | 'rejected' | 'executed';
  amountMinor: string;
  paidMinor: string;
  guestReceipt?: 'confirmed' | 'not_received' | null;
  /** Bank transfer slip (إيصال التحويل). */
  transferReceiptHref?: string | null;
  /** Reverse / settlement document for the guest account (إيصال الاسترداد DR-…). */
  refundDocHref?: string | null;
};

export type TenancyPremises = {
  unitCode: string | null;
  unitAr: string | null;
  unitEn: string | null;
  propertyNameAr: string | null;
  propertyNameEn: string | null;
};

export type TenancyUtilityBill = {
  id: string;
  landlord: TenancyLandlord;
  serviceCode: string;
  serviceAr: string;
  serviceEn: string;
  accountNumber: string | null;
  unitCode: string | null;
  unitAr?: string | null;
  unitEn?: string | null;
  propertyNameAr?: string | null;
  propertyNameEn?: string | null;
  periodYear: number;
  periodMonth: number;
  dueOn: string | null;
  amountMinor: string;
  paidMinor: string;
  currency: string;
  status: 'paid' | 'partial' | 'overdue' | 'due';
};

export type TenancyInvoice = {
  id: string;
  landlord: TenancyLandlord;
  number: string;
  status: string;
  issuedOn: string;
  dueOn: string;
  totalMinor: string;
  paidMinor: string;
  currency: string;
  leaseId?: string | null;
  unitCode?: string | null;
  unitAr?: string | null;
  unitEn?: string | null;
  propertyNameAr?: string | null;
  propertyNameEn?: string | null;
  /** Stay booking receipt page when this row is a daily-stay charge summary. */
  receiptHref?: string | null;
  stayReference?: string | null;
  /** Stay deposit refund progress when this invoice is a daily-stay summary. */
  depositRefund?: TenancyDepositRefund | null;
};

export type TenancyPayment = {
  id: string;
  landlord: TenancyLandlord;
  invoiceNumber: string;
  status: string;
  method: string;
  amountMinor: string;
  refundedMinor: string;
  currency: string;
  receivedAt: string;
  /** Official stay payment receipt (PDF/print page). */
  receiptHref?: string | null;
  stayReference?: string | null;
  /** Stay intent kind when this row is from a daily-stay checkout. */
  stayKind?: 'booking' | 'reschedule_topup' | 'deposit' | 'other' | null;
  /** Deposit refund progress when this row is a stay security deposit. */
  depositRefund?: TenancyDepositRefund | null;
};

export type TenancyReservation = {
  id: string;
  landlord: TenancyLandlord;
  referenceCode: string | null;
  mode: 'rent' | 'sale' | null;
  status: string;
  /** Premises handed over by scan: awaiting the tenant's acceptance, or open for defect photos. */
  handover?: 'awaiting_acceptance' | 'defects_open' | null;
  expiresAt: string;
  awaitingPayment: boolean;
  /** Deposit paid but ID upload / e-sign still outstanding — before owner review. */
  awaitingSignature: boolean;
  depositMinor: string | null;
  currency: string | null;
  unitCode: string | null;
  unitAr: string | null;
  unitEn: string | null;
};

export type TenancyStay = {
  id: string;
  referenceCode: string;
  status: string;
  checkInOn: string;
  checkOutOn: string;
  /** day_use / overnight_only / overnight_stay — drives same-day display for half-day stays. */
  stayType: string | null;
  totalMinor: string;
  currency: string;
  titleAr: string | null;
  titleEn: string | null;
  canRequestDepositRefund: boolean;
  /** Open «did not receive transfer» dispute — tenant task / follow-up. */
  depositDisputeOpen?: boolean;
};

/** Property viewing requests the signed-in guest submitted (or was linked to). */
export type TenancyViewing = {
  id: string;
  landlord: TenancyLandlord;
  reference: string;
  status: string;
  scheduledAt: string | null;
  preferredAt: string | null;
  createdAt: string;
  unitCode: string | null;
  unitAr: string | null;
  unitEn: string | null;
  propertyNameAr: string | null;
  propertyNameEn: string | null;
  /** Locale-less path to the visit pass when the appointment is still open. */
  passHref: string | null;
};

/** One lease's account: installments by due date, what was paid, overdue and remaining. */
export type TenancyStatement = {
  leaseId: string;
  contractId: string | null;
  contractReference: string | null;
  landlord: TenancyLandlord;
  status: string;
  startsOn: string;
  endsOn: string;
  currency: string;
  unitCode: string | null;
  unitAr: string | null;
  unitEn: string | null;
  propertyId: string | null;
  /** Daily stay contract — request-eligible while live; not a long-term cheque ledger. */
  fromStay?: boolean;
  /** The landlord stops ordinary maintenance requests until the arrears are settled. */
  maintenanceBlocked: boolean;
  /** Whether a cancellation request is blocked while arrears remain. */
  leaseCancelWithArrears?: 'allow' | 'block';
  statement: LeaseStatement;
};

export type TenancyAlertKind =
  | 'contract_sign'
  | 'rent_overdue'
  | 'invoice_overdue'
  | 'invoice_due'
  | 'utility_overdue'
  | 'utility_due'
  | 'lease_expiring'
  | 'reservation_payment'
  | 'reservation_sign'
  | 'reservation_review'
  | 'stay_payment'
  | 'stay_request'
  | 'stay_refund'
  | 'deposit_dispute'
  | 'handover_accept'
  | 'handover_defects'
  | 'viewing_scheduled'
  | 'viewing_pending'
  | 'renewal_docs_fix';

export type TenancyAlert = {
  kind: TenancyAlertKind;
  id: string;
  reference: string;
  /** Locale-less app path. */
  href: string;
  date: string | null;
  amountMinor: string | null;
  currency: string | null;
  /** The tenant has to do something (sign, pay, request). */
  action: boolean;
};

export type MyTenancy = {
  contracts: TenancyContract[];
  leases: TenancyLease[];
  invoices: TenancyInvoice[];
  utilityBills: TenancyUtilityBill[];
  payments: TenancyPayment[];
  reservations: TenancyReservation[];
  stays: TenancyStay[];
  viewings: TenancyViewing[];
  statements: TenancyStatement[];
  requests: TenantRequest[];
  alerts: TenancyAlert[];
};

export const EMPTY_TENANCY: MyTenancy = {
  contracts: [],
  leases: [],
  invoices: [],
  utilityBills: [],
  payments: [],
  reservations: [],
  stays: [],
  viewings: [],
  statements: [],
  requests: [],
  alerts: [],
};

export function viewingHref(viewing: Pick<TenancyViewing, 'passHref'>): string | null {
  return viewing.passHref;
}

const INVOICE_DUE_SOON_DAYS = 14;
/** Match visual bands (90/60/30) so tenant in-app alerts fire when the yellow window opens. */
const LEASE_EXPIRY_DAYS = 90;
const OPEN_INVOICE = new Set(['issued', 'partially_paid', 'overdue']);
const SIGNABLE_CONTRACT = new Set(['sent', 'partially_signed']);
const LIVE_LEASE = new Set(['active', 'cancel_requested', 'clearance_pending']);

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function invoiceOutstandingMinor(invoice: TenancyInvoice): string {
  const left = BigInt(invoice.totalMinor) - BigInt(invoice.paidMinor);
  return (left > 0n ? left : 0n).toString();
}

export function stayHref(stay: Pick<TenancyStay, 'id' | 'referenceCode'>): string {
  return `/guest/stays/${encodeURIComponent(stay.id)}?ref=${encodeURIComponent(stay.referenceCode)}`;
}

/** Open the booking journey; route to sign when deposit is paid but e-sign is still due. */
export function reservationHref(reservation: TenancyReservation): string | null {
  if (!reservation.referenceCode) return null;
  if (reservation.awaitingSignature) {
    return `/book/sign?ref=${encodeURIComponent(reservation.referenceCode)}`;
  }
  return `/book/confirmed?ref=${encodeURIComponent(reservation.referenceCode)}`;
}

/** What needs the tenant's attention, most urgent first. `today` is YYYY-MM-DD. */
export function buildTenancyAlerts(data: Omit<MyTenancy, 'alerts'>, today: string): TenancyAlert[] {
  const alerts: TenancyAlert[] = [];
  for (const contract of data.contracts) {
    if (contract.renewalCorrectionNeeded) {
      alerts.push({
        kind: 'renewal_docs_fix',
        id: contract.id,
        reference: contract.reference,
        href: `/tenant/contracts/${contract.id}`,
        date: contract.endsOn,
        amountMinor: null,
        currency: contract.currency,
        action: true,
      });
    }
    if (!SIGNABLE_CONTRACT.has(contract.status) || contract.tenantSigned) continue;
    alerts.push({
      kind: 'contract_sign',
      id: contract.id,
      reference: contract.reference,
      href: `/tenant/contracts/${contract.id}`,
      date: contract.startsOn,
      amountMinor: contract.amountMinor,
      currency: contract.currency,
      action: true,
    });
  }
  for (const item of data.statements ?? []) {
    if (item.statement.overdueMinor === '0') continue;
    alerts.push({
      kind: 'rent_overdue',
      id: item.leaseId,
      reference: item.contractReference ?? item.unitCode ?? item.leaseId.slice(0, 8),
      href: '/tenant/invoices',
      date: null,
      amountMinor: item.statement.overdueMinor,
      currency: item.currency,
      action: true,
    });
  }
  const dueSoon = addDays(today, INVOICE_DUE_SOON_DAYS);
  for (const bill of data.utilityBills ?? []) {
    const left = BigInt(bill.amountMinor || '0') - BigInt(bill.paidMinor || '0');
    if (left <= 0n || !bill.dueOn) continue;
    const overdue = bill.status === 'overdue' || bill.dueOn < today;
    if (!overdue && bill.dueOn > dueSoon) continue;
    alerts.push({
      kind: overdue ? 'utility_overdue' : 'utility_due',
      id: bill.id,
      reference: `${bill.serviceAr} ${bill.periodYear}-${String(bill.periodMonth).padStart(2, '0')}`,
      href: '/tenant/utilities',
      date: bill.dueOn,
      amountMinor: left.toString(),
      currency: bill.currency,
      action: true,
    });
  }
  for (const invoice of data.invoices) {
    if (!OPEN_INVOICE.has(invoice.status) || installmentKeyOf(invoice.number)) continue;
    const overdue = invoice.status === 'overdue' || invoice.dueOn < today;
    if (!overdue && invoice.dueOn > dueSoon) continue;
    alerts.push({
      kind: overdue ? 'invoice_overdue' : 'invoice_due',
      id: invoice.id,
      reference: invoice.number,
      href: '/tenant/invoices',
      date: invoice.dueOn,
      amountMinor: invoiceOutstandingMinor(invoice),
      currency: invoice.currency,
      action: true,
    });
  }
  const expiryCutoff = addDays(today, LEASE_EXPIRY_DAYS);
  for (const lease of data.leases) {
    if (lease.fromStay || !LIVE_LEASE.has(lease.status)) continue;
    if (lease.endsOn < today || lease.endsOn > expiryCutoff) continue;
    const openRenewal = data.contracts.find(
      (contract) =>
        contract.kind === 'renewal' &&
        contract.parentContractId === lease.contractId &&
        SIGNABLE_CONTRACT.has(contract.status),
    );
    // Still surface ending-soon when a signed renewal is pending clearance — Continue
    // opens the renewal list (shows accepted term or next choices).
    alerts.push({
      kind: 'lease_expiring',
      id: lease.id,
      reference: lease.unitCode ?? lease.id.slice(0, 8),
      href: openRenewal
        ? `/tenant/contracts?focus=renewal&renewal=${encodeURIComponent(openRenewal.id)}`
        : lease.renewalPendingContractId
          ? `/tenant/contracts?focus=renewal&renewal=${encodeURIComponent(lease.renewalPendingContractId)}`
          : '/tenant/contracts?focus=renewal',
      date: lease.endsOn,
      amountMinor: null,
      currency: null,
      action: !lease.renewalPendingContractId || Boolean(openRenewal),
    });
  }
  for (const reservation of data.reservations) {
    if (reservation.handover && reservation.referenceCode) {
      alerts.push({
        kind:
          reservation.handover === 'awaiting_acceptance' ? 'handover_accept' : 'handover_defects',
        id: reservation.id,
        reference: reservation.referenceCode,
        href: `/book/confirmed?ref=${encodeURIComponent(reservation.referenceCode)}`,
        date: null,
        amountMinor: null,
        currency: null,
        action: true,
      });
      continue;
    }
    if (reservation.status !== 'pending' && reservation.status !== 'confirmed') continue;
    const awaitingPayment = reservation.status === 'pending' && reservation.awaitingPayment;
    const awaitingSignature = !awaitingPayment && reservation.awaitingSignature;
    alerts.push({
      kind: awaitingPayment
        ? 'reservation_payment'
        : awaitingSignature
          ? 'reservation_sign'
          : 'reservation_review',
      id: reservation.id,
      reference: reservation.referenceCode ?? reservation.id.slice(0, 8),
      href: reservationHref(reservation) ?? '/tenant/reservations',
      date: reservation.expiresAt.slice(0, 10),
      amountMinor: reservation.depositMinor,
      currency: reservation.currency,
      action: awaitingPayment || awaitingSignature,
    });
  }
  for (const stay of data.stays) {
    if (stay.depositDisputeOpen) {
      alerts.push({
        kind: 'deposit_dispute',
        id: stay.id,
        reference: stay.referenceCode,
        href: stayHref(stay),
        date: stay.checkOutOn,
        amountMinor: null,
        currency: null,
        action: true,
      });
    }
    const kind: TenancyAlertKind | null =
      stay.status === 'payment_pending' || stay.status === 'payment_failed'
        ? 'stay_payment'
        : stay.status === 'request_pending'
          ? 'stay_request'
          : stay.canRequestDepositRefund
            ? 'stay_refund'
            : null;
    if (!kind) continue;
    alerts.push({
      kind,
      id: stay.id,
      reference: stay.referenceCode,
      href: stayHref(stay),
      date: stay.checkInOn,
      amountMinor: kind === 'stay_payment' ? stay.totalMinor : null,
      currency: kind === 'stay_payment' ? stay.currency : null,
      action: kind !== 'stay_request',
    });
  }
  for (const viewing of data.viewings ?? []) {
    if (viewing.status === 'scheduled') {
      alerts.push({
        kind: 'viewing_scheduled',
        id: viewing.id,
        reference: viewing.reference,
        href: viewing.passHref ?? '/tenant/reservations',
        date: viewing.scheduledAt?.slice(0, 10) ?? null,
        amountMinor: null,
        currency: null,
        action: Boolean(viewing.passHref),
      });
      continue;
    }
    if (viewing.status === 'requested') {
      alerts.push({
        kind: 'viewing_pending',
        id: viewing.id,
        reference: viewing.reference,
        href: '/tenant/reservations',
        date: (viewing.preferredAt ?? viewing.createdAt).slice(0, 10),
        amountMinor: null,
        currency: null,
        action: false,
      });
    }
  }
  const rank: Record<TenancyAlertKind, number> = {
    handover_accept: -2,
    handover_defects: -1,
    deposit_dispute: -1,
    rent_overdue: 0,
    invoice_overdue: 0,
    utility_overdue: 0,
    renewal_docs_fix: 1,
    contract_sign: 1,
    reservation_payment: 2,
    reservation_sign: 3,
    stay_payment: 4,
    viewing_scheduled: 4,
    invoice_due: 5,
    utility_due: 5,
    stay_refund: 6,
    lease_expiring: 7,
    reservation_review: 8,
    stay_request: 8,
    viewing_pending: 9,
  };
  return alerts.sort(
    (a, b) => rank[a.kind] - rank[b.kind] || (a.date ?? '').localeCompare(b.date ?? ''),
  );
}

const ALERT_LABEL: Record<TenancyAlertKind, { ar: string; en: string }> = {
  contract_sign: { ar: 'عقد بانتظار توقيعك', en: 'Contract awaiting your signature' },
  rent_overdue: { ar: 'مبالغ متأخرة على عقد الإيجار', en: 'Overdue amounts on your lease' },
  invoice_overdue: { ar: 'فاتورة متأخرة السداد', en: 'Overdue invoice' },
  invoice_due: { ar: 'فاتورة مستحقة قريباً', en: 'Invoice due soon' },
  utility_overdue: { ar: 'فاتورة خدمة متأخرة السداد', en: 'Overdue utility bill' },
  utility_due: { ar: 'فاتورة خدمة مستحقة قريباً', en: 'Utility bill due soon' },
  lease_expiring: { ar: 'عقد إيجار ينتهي قريباً', en: 'Lease ending soon' },
  reservation_payment: { ar: 'أكمل دفع ضمان الحجز', en: 'Complete the booking deposit' },
  reservation_sign: {
    ar: 'ارفع المستندات ووقّع طلب الحجز',
    en: 'Upload your documents and sign the booking',
  },
  reservation_review: {
    ar: 'حجز بانتظار إعداد العقد من المالك',
    en: 'Booking awaiting the owner’s contract',
  },
  stay_payment: { ar: 'إقامة بانتظار الدفع', en: 'Stay awaiting payment' },
  stay_request: { ar: 'طلب إقامة بانتظار موافقة المالك', en: 'Stay request awaiting the host' },
  stay_refund: { ar: 'يمكنك طلب استرداد التأمين', en: 'You can request your deposit back' },
  deposit_dispute: {
    ar: 'مهمة: لم يصل مبلغ التأمين — تابِع البلاغ من صفحة الإقامة',
    en: 'Task: deposit not received — follow up from your stay page',
  },
  handover_accept: {
    ar: 'اطّلع على محضر التسليم',
    en: 'Review the handover record',
  },
  handover_defects: {
    ar: 'اعتراض على محضر التسليم خلال 3 ساعات',
    en: 'Object to the handover within 3 hours',
  },
  viewing_scheduled: {
    ar: 'موعد معاينة مؤكّد — افتح بطاقة الزيارة',
    en: 'Viewing confirmed — open your visit pass',
  },
  viewing_pending: {
    ar: 'طلب معاينة بانتظار رد المالك',
    en: 'Viewing request awaiting the owner',
  },
  renewal_docs_fix: {
    ar: 'تم إيقاف الخدمات حتى تصحيح المستند أو صورة الشيك',
    en: 'Services are stopped until the document or cheque photo is corrected',
  },
};

export function tenancyAlertLabel(kind: TenancyAlertKind, ar: boolean): string {
  const label = ALERT_LABEL[kind];
  return ar ? label.ar : label.en;
}

export function tenancyUnitLabel(
  item: { unitCode: string | null; unitAr: string | null; unitEn: string | null },
  ar: boolean,
): string {
  const name = ar ? item.unitAr || item.unitEn : item.unitEn || item.unitAr;
  return name || item.unitCode || '—';
}

/** Building and unit the invoice or bill belongs to. */
export function tenancyPremisesLabel(
  item: {
    unitCode?: string | null;
    unitAr?: string | null;
    unitEn?: string | null;
    propertyNameAr?: string | null;
    propertyNameEn?: string | null;
  },
  ar: boolean,
): string {
  const property = ar
    ? item.propertyNameAr || item.propertyNameEn
    : item.propertyNameEn || item.propertyNameAr;
  const unit = tenancyUnitLabel(
    {
      unitCode: item.unitCode ?? null,
      unitAr: item.unitAr ?? null,
      unitEn: item.unitEn ?? null,
    },
    ar,
  );
  if (property && unit && unit !== '—' && unit !== property) return `${property} — ${unit}`;
  return property || (unit !== '—' ? unit : '') || '—';
}

export function tenancyLandlordName(landlord: TenancyLandlord, ar: boolean): string {
  return ar ? landlord.ar || landlord.en : landlord.en || landlord.ar;
}

/** Open renewal addendum the tenant can complete or adjust. */
export type TenancyRenewalIntent = {
  key: string;
  /** Open addendum, waiting for owner offer, or signed renewal awaiting clearance. */
  phase: 'open_renewal' | 'awaiting_offer' | 'renewed_pending';
  leaseId: string;
  leaseEndsOn: string;
  renewalContractId: string | null;
  reference: string;
  systemEndsOn: string | null;
  landlord: TenancyLandlord;
  unitCode: string | null;
  unitAr: string | null;
  unitEn: string | null;
};

/**
 * Renewals the tenant should decide on: open addenda first, then leases ending soon
 * that do not yet have an offer (and are not already cleared by a signed renewal).
 */
export function buildRenewalIntentItems(
  data: Pick<MyTenancy, 'leases' | 'contracts'>,
  today: string,
): TenancyRenewalIntent[] {
  const expiryCutoff = addDays(today, LEASE_EXPIRY_DAYS);
  const items: TenancyRenewalIntent[] = [];
  const coveredLeaseIds = new Set<string>();

  for (const contract of data.contracts) {
    if (contract.kind !== 'renewal' || !SIGNABLE_CONTRACT.has(contract.status)) continue;
    const lease =
      data.leases.find((row) => row.contractId && row.contractId === contract.parentContractId) ??
      null;
    if (!lease || lease.fromStay) continue;
    coveredLeaseIds.add(lease.id);
    items.push({
      key: `renewal:${contract.id}`,
      phase: 'open_renewal',
      leaseId: lease.id,
      leaseEndsOn: lease.endsOn,
      renewalContractId: contract.id,
      reference: contract.reference,
      systemEndsOn: contract.endsOn,
      landlord: lease.landlord,
      unitCode: lease.unitCode ?? contract.unitCode,
      unitAr: lease.unitAr ?? contract.unitAr,
      unitEn: lease.unitEn ?? contract.unitEn,
    });
  }

  for (const lease of data.leases) {
    if (lease.fromStay || !LIVE_LEASE.has(lease.status)) continue;
    if (lease.endsOn < today || lease.endsOn > expiryCutoff) continue;
    if (coveredLeaseIds.has(lease.id)) continue;
    if (lease.renewalPendingContractId) {
      const pending = data.contracts.find((row) => row.id === lease.renewalPendingContractId);
      items.push({
        key: `pending:${lease.id}`,
        phase: 'renewed_pending',
        leaseId: lease.id,
        leaseEndsOn: lease.endsOn,
        renewalContractId: lease.renewalPendingContractId,
        reference: pending?.reference ?? lease.unitCode ?? lease.id.slice(0, 8).toUpperCase(),
        systemEndsOn: lease.renewalPendingEndsOn,
        landlord: lease.landlord,
        unitCode: lease.unitCode,
        unitAr: lease.unitAr,
        unitEn: lease.unitEn,
      });
      continue;
    }
    items.push({
      key: `lease:${lease.id}`,
      phase: 'awaiting_offer',
      leaseId: lease.id,
      leaseEndsOn: lease.endsOn,
      renewalContractId: null,
      reference: lease.unitCode ?? lease.id.slice(0, 8).toUpperCase(),
      systemEndsOn: null,
      landlord: lease.landlord,
      unitCode: lease.unitCode,
      unitAr: lease.unitAr,
      unitEn: lease.unitEn,
    });
  }

  return items.sort((a, b) => a.leaseEndsOn.localeCompare(b.leaseEndsOn));
}

export function hasTenancy(data: MyTenancy): boolean {
  return Boolean(
    data.contracts.length ||
    data.leases.length ||
    data.invoices.length ||
    data.reservations.length ||
    data.stays.length ||
    data.viewings.length,
  );
}
