import 'server-only';
import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  approvalRequests,
  contractSignatures,
  contractTemplates,
  contracts,
  leases,
  outboxEvents,
  parties,
  properties,
  units,
  users,
  workflowEvents,
} from '@bhd-r/db';
import { formatChildContractReference, nextChildContractSequence } from '@bhd-r/domain';
import { sanitizeRichText } from '@bhd-r/security';
import {
  ELECTRONIC_RENEWAL_NOTICE,
  ELECTRONIC_RENEWAL_NOTICE_VERSION,
  type ElectronicRenewalDocumentation,
} from '@/lib/electronic-renewal-notice';
import { appLink, notifyInTx } from '@/lib/email-notify';
import { formatMoney } from '@/lib/format';
import { buildRenewalTermsDraft, type RenewalPreviousMeters } from '@/lib/lease-terms-draft-from';
import {
  buildRentSchedule,
  type LeaseTermsDraft,
  type PaymentFrequency,
  type PaymentMethod,
} from '@/lib/lease-terms';
import type { PropertyRecordTenant, PropertyRecordUnit } from '@/lib/property-records-neon';
import {
  canRenewLeaseEarlyException,
  isLeaseRenewalWindowOpen,
  leaseDaysRemaining,
  RENEWAL_OPEN_WITHIN_DAYS,
} from '@/lib/lease-renewal-window';
import {
  bankAccountPayeeName,
  isRentBankAccountComplete,
  normalizeAccountingSettings,
  resolveRentBankAccount,
} from '@/lib/accounting-integrity';
import { resolveApprovalPolicy } from '@/lib/approval-policy-neon';
import { syncLeaseChequesFromRenewalSnapshotInTx } from '@/lib/accounting-ops-neon';
import { applySessionSettings, viewerTenantSettings } from '@/lib/db-session-settings';
import { withinViewerTenant } from '@/lib/portal-ops-data';
import { muscatToday } from '@/lib/tenant-charges-neon';
import { loadTenantContactChanges } from '@/lib/lease-tenant-phone-neon';
import {
  assertMeterRecording,
  loadUnitMeterFacts,
  persistMeterDetails,
  readMeterSideFromTerms,
  stampMeterDetails,
} from '@/lib/unit-meter-facts-neon';
import { cleanMeterText } from '@/lib/meter-reading';
import type { ReservationActivityRow } from '@/lib/lease-reservation-timeline';

function fail(code: string): never {
  throw new Error(code);
}

type RenewalReviewHistoryEntry = {
  rejectedAt: string;
  rejectedByName: string | null;
  rejectNote: string;
  fileName: string | null;
};

function previousReviewHistory(
  existing:
    | {
        fileName?: string | null;
        adminRejectedAt?: string | null;
        adminRejectedByName?: string | null;
        adminRejectNote?: string | null;
        reviewHistory?:
          | Array<{
              rejectedAt?: string;
              rejectedByName?: string | null;
              rejectNote?: string;
              fileName?: string | null;
            }>
          | undefined;
      }
    | undefined,
): RenewalReviewHistoryEntry[] {
  const history: RenewalReviewHistoryEntry[] = [];
  if (Array.isArray(existing?.reviewHistory)) {
    for (const row of existing.reviewHistory) {
      const rejectedAt = typeof row.rejectedAt === 'string' ? row.rejectedAt : '';
      const rejectNote = typeof row.rejectNote === 'string' ? row.rejectNote.trim() : '';
      if (!rejectedAt || !rejectNote) continue;
      history.push({
        rejectedAt,
        rejectedByName: row.rejectedByName?.trim() || null,
        rejectNote,
        fileName: row.fileName?.trim() || null,
      });
    }
  }
  const note = existing?.adminRejectNote?.trim();
  const rejectedAt = existing?.adminRejectedAt;
  if (rejectedAt && note) {
    const duplicate = history.some(
      (row) => row.rejectedAt === rejectedAt && row.rejectNote === note,
    );
    if (!duplicate) {
      history.push({
        rejectedAt,
        rejectedByName: existing?.adminRejectedByName?.trim() || null,
        rejectNote: note,
        fileName: existing?.fileName ?? null,
      });
    }
  }
  return history.slice(-20);
}

/**
 * Owner rent bank for cheque payee — used when previous lease terms omit the link.
 * Accounting settings live in workflow_events with staff-only RLS (`NOT is_tenant()`),
 * so we briefly elevate platform_admin for this read only. Only payee fields leave this helper.
 */
async function loadOrgRentBankForProperty(
  tx: Parameters<Parameters<typeof withinViewerTenant>[1]>[0],
  orgId: string,
  propertyId: string,
): Promise<{
  id: string;
  bankName: string;
  accountHolderName: string;
  complete: boolean;
} | null> {
  const priorRows = (await tx.execute(
    sql`select current_setting('app.platform_admin', true) as value`,
  )) as unknown as Array<{ value?: string }> | { rows?: Array<{ value?: string }> };
  const priorList = Array.isArray(priorRows) ? priorRows : (priorRows.rows ?? []);
  const priorAdmin = priorList[0]?.value ?? 'false';
  await tx.execute(sql`select set_config('app.platform_admin', 'true', true)`);
  try {
    const latest = await tx
      .select({ metadata: workflowEvents.metadata })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.organizationId, orgId),
          eq(workflowEvents.resourceType, 'accounting_settings'),
          eq(workflowEvents.eventType, 'settings.updated'),
        ),
      )
      .orderBy(desc(workflowEvents.occurredAt))
      .limit(1);
    const settings = normalizeAccountingSettings(latest[0]?.metadata);
    const bank = resolveRentBankAccount(settings.bankAccounts, propertyId);
    if (!bank) return null;
    return {
      id: bank.id,
      bankName: bank.bankName,
      accountHolderName: bankAccountPayeeName(bank, false),
      complete: isRentBankAccountComplete(bank),
    };
  } finally {
    await tx.execute(sql`select set_config('app.platform_admin', ${priorAdmin}, true)`);
  }
}

function applyRentBankToDraft(
  draft: LeaseTermsDraft,
  bank: { id: string; bankName: string; accountHolderName: string } | null,
  options?: { forceCheque?: boolean },
): LeaseTermsDraft {
  if (!bank) return draft;
  const forceCheque = Boolean(options?.forceCheque) && draft.paymentMethod !== 'cash';
  if (draft.paymentMethod !== 'cheque' && !forceCheque) return draft;
  return {
    ...draft,
    paymentMethod: 'cheque',
    rentBankAccountId: draft.rentBankAccountId?.trim() || bank.id,
    chequeBankName: draft.chequeBankName?.trim() || bank.bankName,
    chequeAccountName: draft.chequeAccountName?.trim() || bank.accountHolderName,
    schedule: draft.schedule.map((row) => ({
      ...row,
      bankName: row.bankName?.trim() || bank.bankName,
    })),
  };
}

function signatureHash(parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

function provisionalDocumentHash(parts: string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

function arDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

const DEFAULT_RENEWAL_REQUIREMENTS: RenewalRequirement[] = [
  { code: 'civil_id', labelAr: 'البطاقة الشخصية', labelEn: 'Civil ID card' },
  { code: 'salary_certificate', labelAr: 'شهادة راتب', labelEn: 'Salary certificate' },
  { code: 'bank_statement', labelAr: 'كشف حساب بنكي', labelEn: 'Bank statement' },
];

export type RenewalRequirement = {
  code: string;
  labelAr: string;
  labelEn: string;
};

type RenewalChequeInput = {
  bankName: string;
  chequeNumber: string;
  amount: { amountMinor: string; currency: string };
  dueOn: string;
};

/** One photo upload slot per rent/VAT PDC on cheque renewals. */
function chequePhotoRequirements(
  cheques: ReadonlyArray<{
    dueOn: string;
    amount?: { amountMinor?: string };
    chequeNumber?: string;
  }>,
): RenewalRequirement[] {
  return cheques.slice(0, 48).map((row, index) => {
    const n = index + 1;
    const due = arDate(row.dueOn);
    const number = (row.chequeNumber || '').trim();
    return {
      code: `rent_cheque_${n}`,
      labelAr: number
        ? `صورة شيك الإيجار #${n} (رقم ${number} · استحقاق ${due})`
        : `صورة شيك الإيجار #${n} (استحقاق ${due})`,
      labelEn: number
        ? `Rent cheque photo #${n} (no. ${number} · due ${row.dueOn})`
        : `Rent cheque photo #${n} (due ${row.dueOn})`,
    };
  });
}

/** Renewals default to cheque PDCs unless the term is explicitly cash. */
function effectiveRenewalPaymentMethod(
  raw: string | null | undefined,
): 'cheque' | 'cash' | 'bank_transfer' {
  if (raw === 'cash') return 'cash';
  if (raw === 'cheque' || raw === 'bank_transfer' || !raw) return 'cheque';
  return 'cheque';
}

function deriveRenewalChequeInputs(input: {
  cheques?: RenewalChequeInput[] | undefined;
  leaseTerms?: unknown;
  chequeBankName?: string | null | undefined;
  startsOn: string;
  endsOn: string;
  rentMinor: string;
  currency: string;
  billingDay: number;
  paymentFrequency?: string | null | undefined;
}): RenewalChequeInput[] {
  const fromInput = [...(input.cheques ?? [])].filter(
    (row) => row?.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(row.dueOn),
  );
  if (fromInput.length) return fromInput.slice(0, 48);

  const terms =
    input.leaseTerms && typeof input.leaseTerms === 'object'
      ? (input.leaseTerms as {
          schedule?: Array<{
            dueOn?: string;
            rent?: string;
            chequeNumber?: string;
            bankName?: string;
            totalMinor?: number;
          }>;
          chequeBankName?: string;
          paymentFrequency?: string;
          paymentDay?: string | number;
        })
      : null;
  const schedule = Array.isArray(terms?.schedule) ? terms.schedule : [];
  const defaultBank = (input.chequeBankName || terms?.chequeBankName || 'Bank').trim() || 'Bank';
  const fromSchedule: RenewalChequeInput[] = [];
  for (const row of schedule) {
    if (!row?.dueOn || !/^\d{4}-\d{2}-\d{2}$/.test(row.dueOn)) continue;
    const amountMinor =
      typeof row.totalMinor === 'number' && Number.isFinite(row.totalMinor)
        ? String(Math.round(row.totalMinor))
        : typeof row.rent === 'string' && /^\d+$/.test(row.rent.replace(/\D/g, ''))
          ? row.rent.replace(/\D/g, '')
          : input.rentMinor;
    fromSchedule.push({
      bankName: (row.bankName || defaultBank).trim() || defaultBank,
      chequeNumber: (row.chequeNumber || '').trim() || `RNW-${fromSchedule.length + 1}`,
      amount: { amountMinor, currency: input.currency },
      dueOn: row.dueOn,
    });
  }
  if (fromSchedule.length) return fromSchedule.slice(0, 48);

  const rawFrequency = input.paymentFrequency || terms?.paymentFrequency || 'monthly';
  const frequency: PaymentFrequency =
    rawFrequency === 'bimonthly'
      ? 'bimonthly'
      : rawFrequency === 'quarterly'
        ? 'quarterly'
        : rawFrequency === 'semiannual' || rawFrequency === 'semi_annual'
          ? 'semiannual'
          : rawFrequency === 'annual'
            ? 'annual'
            : 'monthly';
  const paymentDay = Number(terms?.paymentDay ?? input.billingDay) || input.billingDay || 5;
  const built = buildRentSchedule({
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    monthlyRentMinor: Number(input.rentMinor) || 0,
    paymentDay,
    frequency,
  });
  return built.slice(0, 48).map((row, index) => ({
    bankName: defaultBank,
    chequeNumber: `RNW-${String(index + 1).padStart(2, '0')}`,
    amount: { amountMinor: String(row.rentMinor), currency: input.currency },
    dueOn: row.dueOn,
  }));
}

/** Ensure cheque renewals always require rent cheque photo uploads before e-sign. */
function requirementsWithChequePhotos(
  base: RenewalRequirement[],
  snapshot: Record<string, unknown>,
): RenewalRequirement[] {
  const method = effectiveRenewalPaymentMethod(
    typeof snapshot.paymentMethod === 'string'
      ? snapshot.paymentMethod
      : snapshot.leaseTerms &&
          typeof snapshot.leaseTerms === 'object' &&
          typeof (snapshot.leaseTerms as { paymentMethod?: unknown }).paymentMethod === 'string'
        ? (snapshot.leaseTerms as { paymentMethod: string }).paymentMethod
        : null,
  );
  if (method === 'cash') return base;

  const cheques = Array.isArray(snapshot.cheques) ? snapshot.cheques : [];
  const instructions = Array.isArray(snapshot.chequeInstructions)
    ? snapshot.chequeInstructions
    : [];
  const rows =
    cheques.length > 0
      ? cheques
      : instructions.map((row) => {
          const item = row as {
            dueOn?: string;
            suggestedChequeNumber?: string;
            amountMinor?: number;
          };
          return {
            dueOn: item.dueOn || '',
            chequeNumber: item.suggestedChequeNumber,
            amount: { amountMinor: String(item.amountMinor ?? 0) },
          };
        });
  const usable = rows.filter(
    (row) =>
      row &&
      typeof row === 'object' &&
      typeof (row as { dueOn?: unknown }).dueOn === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test((row as { dueOn: string }).dueOn),
  ) as Array<{ dueOn: string; chequeNumber?: string; amount?: { amountMinor?: string } }>;
  if (!usable.length) return base;
  return mergeRenewalRequirements(base, chequePhotoRequirements(usable));
}

function mergeRenewalRequirements(
  base: RenewalRequirement[],
  extra: RenewalRequirement[],
): RenewalRequirement[] {
  const seen = new Set(base.map((row) => row.code));
  const out = [...base];
  for (const row of extra) {
    if (seen.has(row.code) || out.length >= 48) continue;
    seen.add(row.code);
    out.push(row);
  }
  return out;
}

export type RenewalDocumentUpload = {
  code: string;
  fileName: string;
  contentType: string;
  objectKey: string | null;
  uploadedAt: string;
  note: string | null;
  adminApprovedAt?: string | null;
  adminApprovedByUserId?: string | null;
  adminApprovedByName?: string | null;
  adminRejectedAt?: string | null;
  adminRejectedByUserId?: string | null;
  adminRejectedByName?: string | null;
  adminRejectNote?: string | null;
  reviewHistory?: Array<{
    rejectedAt: string;
    rejectedByName: string | null;
    rejectNote: string;
    fileName: string | null;
  }>;
};

export type CreateLeaseRenewalInput = {
  templateVersionId: string;
  endsOn: string;
  rent?: { amountMinor: string; currency: string } | undefined;
  additionalTerms?: string | undefined;
  graceDays?: number | undefined;
  graceAsDiscount?: boolean | undefined;
  graceAmount?: { amountMinor: string; currency: string } | undefined;
  adjustments?: ReadonlyArray<{
    kind: 'add' | 'discount';
    title: string;
    amount: { amountMinor: string; currency: string };
  }>;
  paymentMethod?: 'cheque' | 'cash' | 'bank_transfer' | undefined;
  paymentFrequency?: 'monthly' | 'bimonthly' | 'quarterly' | 'semiannual' | 'annual' | undefined;
  months?: number | undefined;
  cheques?: ReadonlyArray<{
    bankName: string;
    chequeNumber: string;
    amount: { amountMinor: string; currency: string };
    dueOn: string;
  }>;
  leaseTerms?: Record<string, unknown> | null | undefined;
  chequeAccountName?: string | null | undefined;
  chequeBankName?: string | null | undefined;
  rentBankAccountId?: string | null | undefined;
  /** Documents the tenant must attach before / with e-sign. */
  requirements?: RenewalRequirement[] | undefined;
  /**
   * Owner/admin exception: renew while more than 90 days remain.
   * Required when outside the normal window; ignored inside it.
   */
  earlyException?: boolean | undefined;
};

export type LeaseRenewalTenantSeed = {
  partyId: string;
  entityType: 'person' | 'company';
  nameAr: string;
  nameEn: string;
  civilId: string;
  passport: string;
  nationality: string;
  crNumber: string;
  crExpiry: string;
  signatoryName: string;
  signatoryCivilId: string;
  signatoryNationality: string;
  phone: string;
  altPhone: string;
  email: string;
};

export type LeaseRenewalWindowInfo = {
  open: boolean;
  daysRemaining: number;
  opensWithinDays: number;
  /** Org owner / org admin / property owner may renew early with acknowledgement. */
  canEarlyException: boolean;
};

export type LeaseRenewalContext = {
  renewalWindow: LeaseRenewalWindowInfo;
  lease: {
    id: string;
    status: string;
    startsOn: string;
    endsOn: string;
    rentMinor: string;
    depositMinor: string | null;
    currency: string;
    billingDay: number;
    contractId: string | null;
    unitId: string;
    ownerPartyId: string;
    tenantPartyId: string;
  };
  contract: {
    id: string;
    reference: string | null;
    status: string;
    graceDays: number;
    graceAmountMinor: string | null;
  } | null;
  property: { id: string; nameAr: string; nameEn: string };
  unit: PropertyRecordUnit;
  ownerName: string;
  tenantName: string;
  tenant: PropertyRecordTenant;
  initialTenant: LeaseRenewalTenantSeed;
  /** Phone edits recorded on the current contract. */
  contactChanges: ReservationActivityRow[];
  /** Prefill for LeaseContractForm — VAT, extras, payee, deposit from previous contract. */
  initialTerms: LeaseTermsDraft;
  /** Landlord cheque payee for this property (tenant sees name to write PDCs). */
  rentChequePayee: {
    accountName: string;
    bankName: string;
    complete: boolean;
  };
  /** Prior meter readings kept on the renewal form while optional new ones can be added. */
  previousMeters: RenewalPreviousMeters;
  defaultTemplateVersionId: string;
  /** Day after current endsOn — start of the renewed period. */
  renewalStartsOn: string;
  templates: Array<{
    id: string;
    key: string;
    version: number;
    language: string;
  }>;
  /** Incomplete sibling renewal — continue editing fields or void before creating another. */
  pendingRenewal: {
    id: string;
    reference: string | null;
    status: string;
    updatedAt: string;
    templateVersionId: string | null;
    /** Terms saved on the incomplete addendum — used to reopen the renewal form. */
    initialTerms: LeaseTermsDraft;
    /** Tenant started this draft from their portal. */
    initiatedByTenant: boolean;
  } | null;
};

function snapshotNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return null;
}

function snapshotText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** Placeholder leftovers such as "0" are not a real phone number. */
function snapshotPhone(value: unknown): string | null {
  const text =
    typeof value === 'number' && Number.isFinite(value) ? String(value) : snapshotText(value);
  if (!text) return null;
  const digits = text.replace(/\D/g, '');
  if (digits.length < 8 || /^0+$/.test(digits)) return null;
  return text;
}

function asPaymentMethod(value: unknown): PaymentMethod | null {
  return value === 'cheque' || value === 'cash' || value === 'bank_transfer' ? value : null;
}

function asPaymentFrequency(value: unknown): PaymentFrequency | null {
  return value === 'monthly' ||
    value === 'bimonthly' ||
    value === 'quarterly' ||
    value === 'semiannual' ||
    value === 'annual'
    ? value
    : null;
}

export async function loadLeaseRenewalContext(
  claims: SessionClaims,
  leaseId: string,
): Promise<LeaseRenewalContext | null> {
  const loaded = await withinViewerTenant(claims, async (tx) => {
    const orgId = claims.organizationId!;
    const lease = await tx.query.leases.findFirst({
      where: and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)),
    });
    if (!lease || lease.status !== 'active' || !lease.contractId) return null;

    const [contract, unit, owner, tenant, templateRows] = await Promise.all([
      tx.query.contracts.findFirst({
        where: and(eq(contracts.id, lease.contractId), eq(contracts.organizationId, orgId)),
      }),
      tx.query.units.findFirst({
        where: and(eq(units.id, lease.unitId), eq(units.organizationId, orgId)),
      }),
      tx.query.parties.findFirst({
        where: and(eq(parties.id, lease.ownerPartyId), eq(parties.organizationId, orgId)),
      }),
      tx.query.parties.findFirst({
        where: and(eq(parties.id, lease.tenantPartyId), eq(parties.organizationId, orgId)),
      }),
      tx
        .select({
          id: contractTemplates.id,
          key: contractTemplates.key,
          version: contractTemplates.version,
          language: contractTemplates.language,
        })
        .from(contractTemplates)
        .where(and(eq(contractTemplates.organizationId, orgId), eq(contractTemplates.active, true)))
        .orderBy(desc(contractTemplates.version)),
    ]);
    if (!unit || !owner || !tenant) return null;

    const property = await tx.query.properties.findFirst({
      where: and(eq(properties.id, unit.propertyId), eq(properties.organizationId, orgId)),
    });
    if (!property) return null;

    const snapshot =
      contract?.payloadSnapshot && typeof contract.payloadSnapshot === 'object'
        ? (contract.payloadSnapshot as Record<string, unknown>)
        : {};
    const nestedTerms =
      snapshot.leaseTerms && typeof snapshot.leaseTerms === 'object'
        ? snapshot.leaseTerms
        : snapshot.terms && typeof snapshot.terms === 'object'
          ? snapshot.terms
          : null;
    const graceDays =
      snapshotNumber(snapshot.graceDays) ??
      snapshotNumber((nestedTerms as { graceDays?: unknown } | null)?.graceDays) ??
      0;
    const graceAmount =
      snapshotText((snapshot.graceAmount as { amountMinor?: unknown } | undefined)?.amountMinor) ??
      (typeof snapshot.graceAmountMinor === 'string' ||
      typeof snapshot.graceAmountMinor === 'number'
        ? String(snapshot.graceAmountMinor)
        : null);

    const end = new Date(`${lease.endsOn}T00:00:00.000Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    const renewalStartsOn = end.toISOString().slice(0, 10);

    const fallbackAdjustments: Array<{
      kind: 'add' | 'discount';
      title: string;
      amountMinor: string;
    }> = [];
    const rawAdjustments = Array.isArray(snapshot.adjustments) ? snapshot.adjustments : [];
    for (const row of rawAdjustments) {
      if (!row || typeof row !== 'object') continue;
      const item = row as Record<string, unknown>;
      const kind = item.kind === 'discount' ? 'discount' : item.kind === 'add' ? 'add' : null;
      const title = snapshotText(item.title);
      const amountMinor =
        snapshotText((item.amount as { amountMinor?: unknown } | undefined)?.amountMinor) ??
        (typeof item.amountMinor === 'string' || typeof item.amountMinor === 'number'
          ? String(item.amountMinor)
          : null);
      if (!kind || !title || !amountMinor) continue;
      fallbackAdjustments.push({ kind, title, amountMinor });
    }

    const tenantDetails =
      snapshot.tenantDetails && typeof snapshot.tenantDetails === 'object'
        ? (snapshot.tenantDetails as Record<string, unknown>)
        : {};

    const meterFacts = await loadUnitMeterFacts(tx, orgId, property.id, unit.id);
    const unitRecord: PropertyRecordUnit = {
      id: unit.id,
      code: unit.code,
      rentMinor: lease.rentMinor.toString(),
      salePriceMinor: null,
      depositMinor: lease.depositMinor?.toString() ?? null,
      currency: lease.currency,
      floor: unit.floor ?? null,
      areaSquareMeters: unit.areaSquareMeters?.toString() ?? null,
      electricityMeter: meterFacts.electricity.meterNumber,
      waterMeter: meterFacts.water.meterNumber,
      electricityAccount: meterFacts.electricity.accountNumber,
      waterAccount: meterFacts.water.accountNumber,
      previousElectricityReading: meterFacts.electricity.previousReading,
      previousWaterReading: meterFacts.water.previousReading,
    };

    const tenantRecord: PropertyRecordTenant = {
      id: tenant.id,
      displayName: tenant.displayName,
      type: tenant.type === 'company' ? 'company' : 'person',
      email: tenant.email,
      phone: tenant.phone,
    };

    const tenantMeta =
      tenant.metadata && typeof tenant.metadata === 'object'
        ? (tenant.metadata as Record<string, unknown>)
        : {};
    const identityAccount =
      tenantMeta.identityAccount && typeof tenantMeta.identityAccount === 'object'
        ? (tenantMeta.identityAccount as Record<string, unknown>)
        : null;
    const bookingPerson =
      tenantMeta.bookingParty &&
      typeof tenantMeta.bookingParty === 'object' &&
      (tenantMeta.bookingParty as { person?: unknown }).person &&
      typeof (tenantMeta.bookingParty as { person?: unknown }).person === 'object'
        ? (tenantMeta.bookingParty as { person: Record<string, unknown> }).person
        : null;
    const initialTenant: LeaseRenewalTenantSeed = {
      partyId: tenant.id,
      entityType: tenant.type === 'company' ? 'company' : 'person',
      nameAr:
        snapshotText(tenantDetails.nameAr) ??
        snapshotText(tenantDetails.displayName) ??
        snapshotText(identityAccount?.nameAr) ??
        tenant.displayName,
      nameEn:
        snapshotText(tenantDetails.nameEn) ??
        snapshotText(tenantMeta.nameEn) ??
        snapshotText(identityAccount?.nameEn) ??
        '',
      civilId:
        snapshotText(tenantDetails.civilId) ??
        snapshotText(identityAccount?.civilId) ??
        snapshotText(bookingPerson?.civilId) ??
        '',
      passport:
        snapshotText(tenantDetails.passport) ??
        snapshotText(identityAccount?.passportNumber) ??
        snapshotText(bookingPerson?.passport) ??
        '',
      nationality:
        snapshotText(tenantDetails.nationality) ??
        snapshotText(identityAccount?.nationality) ??
        snapshotText(bookingPerson?.nationality) ??
        '',
      crNumber:
        snapshotText(tenantDetails.crNumber) ??
        snapshotText(identityAccount?.crNumber) ??
        snapshotText(bookingPerson?.crNumber) ??
        '',
      crExpiry:
        snapshotText(tenantDetails.crExpiry) ??
        snapshotText(identityAccount?.crExpires) ??
        snapshotText(bookingPerson?.crExpiry) ??
        '',
      signatoryName:
        snapshotText(tenantDetails.signatoryName) ??
        snapshotText(bookingPerson?.signatoryName) ??
        '',
      signatoryCivilId:
        snapshotText(tenantDetails.signatoryCivilId) ??
        snapshotText(bookingPerson?.signatoryCivilId) ??
        '',
      signatoryNationality:
        snapshotText(tenantDetails.signatoryNationality) ??
        snapshotText(bookingPerson?.signatoryNationality) ??
        '',
      phone:
        snapshotText(tenantDetails.phone) ??
        snapshotText(identityAccount?.phone) ??
        tenant.phone ??
        '',
      altPhone:
        snapshotPhone(tenantDetails.altPhone) ??
        snapshotPhone(tenantMeta.altPhone) ??
        snapshotPhone(tenantMeta.phone2) ??
        snapshotPhone(identityAccount?.phone2) ??
        snapshotPhone(bookingPerson?.altPhone) ??
        '',
      email:
        snapshotText(tenantDetails.email) ??
        snapshotText(identityAccount?.email) ??
        snapshotText(bookingPerson?.email) ??
        tenant.email ??
        '',
    };

    const leaseTermsNested =
      nestedTerms && typeof nestedTerms === 'object'
        ? (nestedTerms as Record<string, unknown>)
        : null;

    const seeded = buildRenewalTermsDraft({
      currency: lease.currency,
      renewalStartsOn,
      months: 12,
      rentMinor: lease.rentMinor.toString(),
      depositMinor: lease.depositMinor?.toString() ?? null,
      billingDay: lease.billingDay,
      leaseTermsRaw: nestedTerms,
      fallbackAdjustments,
      fallbackPaymentMethod:
        asPaymentMethod(snapshot.paymentMethod) ?? asPaymentMethod(leaseTermsNested?.paymentMethod),
      fallbackPaymentFrequency:
        asPaymentFrequency(snapshot.paymentFrequency) ??
        asPaymentFrequency(leaseTermsNested?.paymentFrequency),
      fallbackVatEnabled:
        typeof leaseTermsNested?.vat === 'object' && leaseTermsNested.vat
          ? Boolean((leaseTermsNested.vat as { enabled?: unknown }).enabled)
          : typeof leaseTermsNested?.vatEnabled === 'boolean'
            ? leaseTermsNested.vatEnabled
            : null,
      fallbackContractType:
        leaseTermsNested?.contractType === 'commercial' ||
        leaseTermsNested?.contractType === 'residential'
          ? leaseTermsNested.contractType
          : '',
      fallbackChequeBankName:
        snapshotText(leaseTermsNested?.chequeBankName) ?? snapshotText(snapshot.chequeBankName),
      fallbackChequeAccountName:
        snapshotText(leaseTermsNested?.chequeAccountName) ??
        snapshotText(snapshot.chequeAccountName),
      fallbackRentBankAccountId:
        snapshotText(leaseTermsNested?.rentBankAccountId) ??
        snapshotText(snapshot.rentBankAccountId),
    });
    const seededTerms = seeded.draft;
    const previousMeters = {
      ...seeded.previousMeters,
      electricityReading:
        cleanMeterText(seeded.previousMeters.electricityReading, 40) ??
        meterFacts.electricity.previousReading ??
        undefined,
      waterReading:
        cleanMeterText(seeded.previousMeters.waterReading, 40) ??
        meterFacts.water.previousReading ??
        undefined,
    };
    unitRecord.previousElectricityReading = previousMeters.electricityReading ?? null;
    unitRecord.previousWaterReading = previousMeters.waterReading ?? null;
    const orgRentBank = await loadOrgRentBankForProperty(tx, orgId, property.id);
    // Oman renewals default to cheque PDCs unless the prior term was cash — seed payee even
    // when the previous contract used bank_transfer and left cheque fields empty.
    const initialTerms = applyRentBankToDraft(seededTerms, orgRentBank, { forceCheque: true });

    const leaseTemplates = templateRows.filter(
      (row) =>
        row.key.includes('lease') ||
        row.key.includes('renew') ||
        row.key.includes('addendum') ||
        row.key.includes('annex'),
    );
    const defaultTemplateVersionId = leaseTemplates[0]?.id ?? templateRows[0]?.id ?? '';

    const today = muscatToday();
    const daysRemaining = leaseDaysRemaining(lease.endsOn, today);
    const pendingRenewalRow = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.organizationId, orgId),
        eq(contracts.parentContractId, lease.contractId),
        eq(contracts.kind, 'renewal'),
        inArray(contracts.status, ['draft', 'sent', 'partially_signed']),
      ),
      columns: {
        id: true,
        reference: true,
        status: true,
        updatedAt: true,
        templateVersionId: true,
        payloadSnapshot: true,
      },
      orderBy: [desc(contracts.updatedAt)],
    });
    let pendingRenewal: LeaseRenewalContext['pendingRenewal'] = null;
    if (pendingRenewalRow) {
      const pendingSnap =
        pendingRenewalRow.payloadSnapshot && typeof pendingRenewalRow.payloadSnapshot === 'object'
          ? (pendingRenewalRow.payloadSnapshot as Record<string, unknown>)
          : {};
      const pendingNested =
        pendingSnap.leaseTerms && typeof pendingSnap.leaseTerms === 'object'
          ? pendingSnap.leaseTerms
          : pendingSnap.terms && typeof pendingSnap.terms === 'object'
            ? pendingSnap.terms
            : null;
      const pendingNestedObj =
        pendingNested && typeof pendingNested === 'object'
          ? (pendingNested as Record<string, unknown>)
          : null;
      const pendingAdjustments: Array<{
        kind: 'add' | 'discount';
        title: string;
        amountMinor: string;
      }> = [];
      const pendingRawAdjustments = Array.isArray(pendingSnap.adjustments)
        ? pendingSnap.adjustments
        : [];
      for (const row of pendingRawAdjustments) {
        if (!row || typeof row !== 'object') continue;
        const item = row as Record<string, unknown>;
        const kind = item.kind === 'discount' ? 'discount' : item.kind === 'add' ? 'add' : null;
        const title = snapshotText(item.title);
        const amountMinor =
          snapshotText((item.amount as { amountMinor?: unknown } | undefined)?.amountMinor) ??
          (typeof item.amountMinor === 'string' || typeof item.amountMinor === 'number'
            ? String(item.amountMinor)
            : null);
        if (!kind || !title || !amountMinor) continue;
        pendingAdjustments.push({ kind, title, amountMinor });
      }
      const pendingEndsOn =
        snapshotText(pendingSnap.endsOn) ||
        snapshotText(pendingNestedObj?.endsOn) ||
        initialTerms.endsOn;
      const pendingStartsOn =
        snapshotText(pendingSnap.startsOn) ||
        snapshotText(pendingNestedObj?.startsOn) ||
        renewalStartsOn;
      const pendingRent =
        snapshotText((pendingSnap.rent as { amountMinor?: unknown } | undefined)?.amountMinor) ||
        snapshotText(pendingNestedObj?.monthlyRent) ||
        lease.rentMinor.toString();
      const pendingMonths =
        pendingStartsOn && pendingEndsOn && pendingStartsOn < pendingEndsOn
          ? Math.max(
              1,
              Math.round(
                (Date.parse(`${pendingEndsOn}T00:00:00.000Z`) -
                  Date.parse(`${pendingStartsOn}T00:00:00.000Z`)) /
                  (30.4375 * 86_400_000),
              ),
            )
          : 12;
      const { draft: pendingTerms } = buildRenewalTermsDraft({
        currency: lease.currency,
        renewalStartsOn: pendingStartsOn,
        months: pendingMonths,
        rentMinor: pendingRent,
        depositMinor: lease.depositMinor?.toString() ?? null,
        billingDay: lease.billingDay,
        leaseTermsRaw: pendingNested ?? nestedTerms,
        fallbackAdjustments: pendingAdjustments.length ? pendingAdjustments : fallbackAdjustments,
        fallbackPaymentMethod:
          asPaymentMethod(pendingSnap.paymentMethod) ??
          asPaymentMethod(pendingNestedObj?.paymentMethod) ??
          asPaymentMethod(snapshot.paymentMethod),
        fallbackPaymentFrequency:
          asPaymentFrequency(pendingSnap.paymentFrequency) ??
          asPaymentFrequency(pendingNestedObj?.paymentFrequency),
        fallbackVatEnabled:
          typeof pendingNestedObj?.vat === 'object' && pendingNestedObj.vat
            ? Boolean((pendingNestedObj.vat as { enabled?: unknown }).enabled)
            : typeof pendingNestedObj?.vatEnabled === 'boolean'
              ? pendingNestedObj.vatEnabled
              : null,
        fallbackContractType:
          pendingNestedObj?.contractType === 'commercial' ||
          pendingNestedObj?.contractType === 'residential'
            ? pendingNestedObj.contractType
            : '',
        fallbackChequeBankName:
          snapshotText(pendingNestedObj?.chequeBankName) ??
          snapshotText(pendingSnap.chequeBankName),
        fallbackChequeAccountName:
          snapshotText(pendingNestedObj?.chequeAccountName) ??
          snapshotText(pendingSnap.chequeAccountName),
        fallbackRentBankAccountId:
          snapshotText(pendingNestedObj?.rentBankAccountId) ??
          snapshotText(pendingSnap.rentBankAccountId),
      });
      pendingRenewal = {
        id: pendingRenewalRow.id,
        reference: pendingRenewalRow.reference,
        status: pendingRenewalRow.status,
        updatedAt: pendingRenewalRow.updatedAt.toISOString(),
        templateVersionId: pendingRenewalRow.templateVersionId,
        initialTerms: applyRentBankToDraft(
          { ...pendingTerms, endsOn: pendingEndsOn, startsOn: pendingStartsOn },
          orgRentBank,
          { forceCheque: true },
        ),
        initiatedByTenant: pendingSnap.initiatedBy === 'tenant',
      };
    }
    return {
      renewalWindow: {
        open: isLeaseRenewalWindowOpen(lease.endsOn, today),
        daysRemaining,
        opensWithinDays: RENEWAL_OPEN_WITHIN_DAYS,
        canEarlyException: canRenewLeaseEarlyException(claims.roles),
      },
      lease: {
        id: lease.id,
        status: lease.status,
        startsOn: lease.startsOn,
        endsOn: lease.endsOn,
        rentMinor: lease.rentMinor.toString(),
        depositMinor: lease.depositMinor?.toString() ?? null,
        currency: lease.currency,
        billingDay: lease.billingDay,
        contractId: lease.contractId,
        unitId: lease.unitId,
        ownerPartyId: lease.ownerPartyId,
        tenantPartyId: lease.tenantPartyId,
      },
      contract: contract
        ? {
            id: contract.id,
            reference: contract.reference,
            status: contract.status,
            graceDays,
            graceAmountMinor: graceAmount,
          }
        : null,
      property: {
        id: property.id,
        nameAr: property.nameAr,
        nameEn: property.nameEn,
      },
      unit: unitRecord,
      ownerName: owner.displayName,
      tenantName: tenant.displayName,
      tenant: tenantRecord,
      initialTenant,
      initialTerms,
      rentChequePayee: {
        accountName:
          initialTerms.chequeAccountName?.trim() || orgRentBank?.accountHolderName?.trim() || '',
        bankName: initialTerms.chequeBankName?.trim() || orgRentBank?.bankName?.trim() || '',
        complete: Boolean(
          orgRentBank?.complete ||
          (initialTerms.chequeAccountName?.trim() &&
            initialTerms.chequeBankName?.trim() &&
            initialTerms.rentBankAccountId?.trim()),
        ),
      },
      previousMeters,
      defaultTemplateVersionId,
      renewalStartsOn,
      templates: templateRows.map((row) => ({
        id: row.id,
        key: row.key,
        version: row.version,
        language: row.language,
      })),
      pendingRenewal,
      contactChanges: [],
    };
  });
  if (!loaded) return null;
  const contactChanges = loaded.contract
    ? await loadTenantContactChanges(claims, loaded.contract.id)
    : [];
  return { ...loaded, contactChanges };
}

/**
 * Create a renewal addendum on Neon (Vercel) — bypasses Nest so owner save
 * does not depend on Render cold starts.
 */
export async function createLeaseRenewalOnNeon(
  claims: SessionClaims,
  leaseId: string,
  input: CreateLeaseRenewalInput,
  options?: { initiatedByTenant?: boolean },
): Promise<{
  contractId: string;
  reference: string | null;
  leaseId: string;
  proposedStartsOn: string;
  chequeCount: number;
}> {
  const asTenant = options?.initiatedByTenant === true;
  if (asTenant) {
    if (!claims.partyId) fail('forbidden');
  } else if (!hasPermission(claims, 'lease.update') || !hasPermission(claims, 'contract.create')) {
    fail('forbidden');
  }
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.endsOn)) fail('renewal_date_invalid');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${leaseId}, 19))`);
    const lease = await tx.query.leases.findFirst({
      where: and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)),
    });
    if (!lease || lease.status !== 'active' || !lease.contractId) fail('lease_not_renewable');
    if (asTenant && lease.tenantPartyId !== claims.partyId) fail('forbidden');
    const today = muscatToday();
    const windowOpen = isLeaseRenewalWindowOpen(lease.endsOn, today);
    const earlyException =
      !asTenant &&
      !windowOpen &&
      input.earlyException === true &&
      canRenewLeaseEarlyException(claims.roles);
    if (!windowOpen && !earlyException) {
      fail(
        !asTenant && canRenewLeaseEarlyException(claims.roles)
          ? 'renewal_exception_required'
          : 'renewal_too_early',
      );
    }
    if (input.endsOn <= lease.endsOn) fail('renewal_date_invalid');
    if (input.rent?.currency && input.rent.currency !== lease.currency) {
      fail('renewal_currency_mismatch');
    }
    const daysRemainingAtCreate = leaseDaysRemaining(lease.endsOn, today);

    const [signedParent, template, owner, tenant, unit] = await Promise.all([
      tx.query.contracts.findFirst({
        where: and(
          eq(contracts.id, lease.contractId),
          eq(contracts.organizationId, orgId),
          eq(contracts.status, 'signed'),
        ),
      }),
      tx.query.contractTemplates.findFirst({
        where: and(
          eq(contractTemplates.id, input.templateVersionId),
          eq(contractTemplates.organizationId, orgId),
        ),
      }),
      tx.query.parties.findFirst({ where: eq(parties.id, lease.ownerPartyId) }),
      tx.query.parties.findFirst({ where: eq(parties.id, lease.tenantPartyId) }),
      tx.query.units.findFirst({ where: eq(units.id, lease.unitId) }),
    ]);

    const parentContract =
      signedParent ??
      (await tx.query.contracts.findFirst({
        where: and(
          eq(contracts.id, lease.contractId),
          eq(contracts.organizationId, orgId),
          ne(contracts.status, 'void'),
        ),
      }));
    if (!parentContract) fail('contract_not_found');
    if (!template) fail('renewal_template_missing');
    if (!owner || !tenant || !unit) fail('party_not_found');

    const pendingRenewal = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.organizationId, orgId),
        eq(contracts.parentContractId, parentContract.id),
        eq(contracts.kind, 'renewal'),
        inArray(contracts.status, ['draft', 'sent', 'partially_signed']),
      ),
      columns: { id: true, reference: true, status: true },
    });
    if (pendingRenewal) {
      throw new Error(
        `renewal_pending:${pendingRenewal.id}:${pendingRenewal.reference || ''}:${pendingRenewal.status}`,
      );
    }

    const property = await tx.query.properties.findFirst({
      where: and(eq(properties.id, unit.propertyId), eq(properties.organizationId, orgId)),
    });
    if (!property) fail('property_not_found');

    const parentPayload =
      parentContract.payloadSnapshot && typeof parentContract.payloadSnapshot === 'object'
        ? (parentContract.payloadSnapshot as Record<string, unknown>)
        : {};
    const parentTerms = parentPayload.leaseTerms ?? parentPayload;
    const previousElectricity = readMeterSideFromTerms(parentTerms, 'electricity');
    const previousWater = readMeterSideFromTerms(parentTerms, 'water');
    const meterFacts = await loadUnitMeterFacts(tx, orgId, property.id, unit.id);
    const submittedTerms =
      input.leaseTerms && typeof input.leaseTerms === 'object'
        ? (input.leaseTerms as Record<string, unknown>)
        : {};
    const submittedMeters =
      submittedTerms.meters && typeof submittedTerms.meters === 'object'
        ? (submittedTerms.meters as Record<string, unknown>)
        : null;
    const ownerSuppliedMeterDetails = Boolean(
      submittedMeters &&
      ('electricityAccountNumber' in submittedMeters ||
        'electricityMeterNumber' in submittedMeters),
    );
    const recordedMeters = assertMeterRecording({
      facts: meterFacts,
      electricity: readMeterSideFromTerms(submittedTerms, 'electricity'),
      water: readMeterSideFromTerms(submittedTerms, 'water'),
      previousElectricity: previousElectricity.reading,
      previousWater: previousWater.reading,
      requireDetails: !asTenant && ownerSuppliedMeterDetails,
      keepPreviousWhenBlank: true,
    });
    input = {
      ...input,
      leaseTerms: stampMeterDetails(
        Object.keys(submittedTerms).length ? submittedTerms : { ...(parentTerms as object) },
        recordedMeters,
      ),
    };
    await persistMeterDetails(tx, {
      orgId,
      propertyId: property.id,
      unitId: unit.id,
      electricity: recordedMeters.electricity,
      water: recordedMeters.water,
    });

    const orgRentBank = await loadOrgRentBankForProperty(tx, orgId, property.id);
    const chequeAccountName =
      input.chequeAccountName?.trim() || orgRentBank?.accountHolderName || null;
    const chequeBankName = input.chequeBankName?.trim() || orgRentBank?.bankName || null;
    const rentBankAccountId = input.rentBankAccountId?.trim() || orgRentBank?.id || null;

    const effectiveDate = new Date(`${lease.endsOn}T00:00:00.000Z`);
    effectiveDate.setUTCDate(effectiveDate.getUTCDate() + 1);
    const startsOn = effectiveDate.toISOString().slice(0, 10);
    const parentReference =
      parentContract.reference?.trim() ||
      `CTR-${parentContract.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${parentContract.id}, 41))`);
    const siblings = await tx
      .select({ reference: contracts.reference })
      .from(contracts)
      .where(
        and(eq(contracts.organizationId, orgId), eq(contracts.parentContractId, parentContract.id)),
      );
    const contractReference = formatChildContractReference(
      parentReference,
      nextChildContractSequence(
        parentReference,
        siblings.map((row) => row.reference).filter((value): value is string => Boolean(value)),
      ),
    );

    const rentMinor = input.rent?.amountMinor ?? lease.rentMinor.toString();
    const graceDays = input.graceDays ?? 0;
    const graceAsDiscount = input.graceAsDiscount ?? true;
    const graceAmountMinor =
      input.graceAmount?.amountMinor ??
      (graceDays > 0 ? String(Math.round((Number(rentMinor) / 30) * graceDays)) : '0');
    const adjustments = (input.adjustments ?? []).map((row) => ({
      kind: row.kind,
      title: row.title,
      amount: row.amount,
    }));
    const leaseTermsMethod =
      input.leaseTerms &&
      typeof input.leaseTerms === 'object' &&
      (input.leaseTerms as { paymentMethod?: unknown }).paymentMethod;
    // Renewals use cheque PDCs unless explicitly cash — do not inherit bank_transfer from
    // the previous term or tenants can complete without uploading rent cheque photos.
    const paymentMethod = effectiveRenewalPaymentMethod(
      input.paymentMethod || (typeof leaseTermsMethod === 'string' ? leaseTermsMethod : null),
    );
    const chequeInputs =
      paymentMethod === 'cheque'
        ? deriveRenewalChequeInputs({
            cheques: input.cheques as RenewalChequeInput[] | undefined,
            leaseTerms: input.leaseTerms,
            chequeBankName: input.chequeBankName ?? chequeBankName,
            startsOn,
            endsOn: input.endsOn,
            rentMinor,
            currency: lease.currency,
            billingDay: lease.billingDay,
            paymentFrequency: input.paymentFrequency,
          })
        : [];
    if (paymentMethod === 'cheque' && chequeInputs.length === 0) {
      fail('renewal_cheques_required');
    }
    // Tenant proposals always wait for the landlord. Owners deliver immediately only when
    // rent approval policy.contract is auto (settings → issue to tenant after e-approval).
    const rentPolicy = asTenant
      ? null
      : await resolveApprovalPolicy(tx, orgId, property.id, 'rent');
    const ownerSignsNow =
      !asTenant && hasPermission(claims, 'contract.sign') && rentPolicy?.policy.contract === 'auto';
    const now = new Date();
    const baseRequirements = normalizeRenewalRequirements(input.requirements);
    const requirements =
      paymentMethod === 'cheque'
        ? mergeRenewalRequirements(baseRequirements, chequePhotoRequirements(chequeInputs))
        : baseRequirements;
    const [viewer] = await tx
      .select({ displayName: users.displayName, email: users.email })
      .from(users)
      .where(eq(users.id, claims.sub))
      .limit(1);

    const payload = {
      contract: {
        reference: contractReference,
        kind: 'renewal' as const,
        parentReference,
        type: 'lease' as const,
      },
      owner: { id: owner.id, displayName: owner.displayName },
      tenant: { id: tenant.id, displayName: tenant.displayName },
      property: { id: property.id, nameAr: property.nameAr, nameEn: property.nameEn },
      unit: { id: unit.id, code: unit.code, nameAr: unit.nameAr, nameEn: unit.nameEn },
      startsOn,
      endsOn: input.endsOn,
      billingDay: lease.billingDay,
      rent: { amountMinor: rentMinor, currency: lease.currency },
      amount: { amountMinor: rentMinor, currency: lease.currency },
      previous: { endsOn: lease.endsOn, rentMinor: lease.rentMinor.toString() },
      graceDays,
      graceAsDiscount,
      graceAmount: { amountMinor: graceAmountMinor, currency: lease.currency },
      adjustments,
      paymentMethod,
      paymentFrequency: input.paymentFrequency ?? null,
      months: input.months ?? null,
      additionalTerms: input.additionalTerms ? sanitizeRichText(input.additionalTerms) : null,
      chequeAccountName,
      chequeBankName,
      rentBankAccountId,
      cheques: chequeInputs,
      requirements,
      renewalDocuments: [] as RenewalDocumentUpload[],
      ...(paymentMethod === 'cheque' && chequeInputs.length
        ? {
            chequeInstructions: chequeInputs.map((row, index) => ({
              key: `rent-${index}`,
              kind: 'rent' as const,
              labelAr: `شيك إيجار #${index + 1}`,
              labelEn: `Rent cheque #${index + 1}`,
              dueOn: row.dueOn,
              amountMinor: Number(row.amount.amountMinor) || 0,
              currency: row.amount.currency,
              suggestedChequeNumber: row.chequeNumber,
            })),
            chequePayableTo: chequeAccountName,
            chequeBankNameHint: chequeBankName,
          }
        : {}),
      electronicNotice: {
        version: ELECTRONIC_RENEWAL_NOTICE.version,
        titleAr: ELECTRONIC_RENEWAL_NOTICE.titleAr,
        titleEn: ELECTRONIC_RENEWAL_NOTICE.titleEn,
        bodyAr: ELECTRONIC_RENEWAL_NOTICE.bodyAr,
        bodyEn: ELECTRONIC_RENEWAL_NOTICE.bodyEn,
      },
      approval: {
        mode: ownerSignsNow ? 'awaiting_counterparty' : 'awaiting_manager',
        byUserId: claims.sub,
        byName: viewer?.displayName ?? null,
        at: now.toISOString(),
      },
      ...(asTenant ? { initiatedBy: 'tenant' as const } : {}),
      ...(earlyException
        ? {
            earlyException: {
              byUserId: claims.sub,
              byName: viewer?.displayName ?? null,
              at: now.toISOString(),
              daysRemaining: daysRemainingAtCreate,
              acknowledged: true,
            },
          }
        : {}),
      ...(input.leaseTerms && typeof input.leaseTerms === 'object'
        ? {
            leaseTerms: {
              ...(input.leaseTerms as Record<string, unknown>),
              paymentMethod,
              ...(paymentMethod === 'cheque'
                ? {
                    chequeAccountName:
                      chequeAccountName ??
                      (input.leaseTerms as { chequeAccountName?: string }).chequeAccountName,
                    chequeBankName:
                      chequeBankName ??
                      (input.leaseTerms as { chequeBankName?: string }).chequeBankName,
                    rentBankAccountId:
                      rentBankAccountId ??
                      (input.leaseTerms as { rentBankAccountId?: string }).rentBankAccountId,
                  }
                : {}),
            },
          }
        : {}),
    };

    try {
      const documentHash = provisionalDocumentHash([
        'renewal',
        orgId,
        contractReference,
        startsOn,
        input.endsOn,
        rentMinor,
        JSON.stringify(requirements.map((row) => row.code)),
      ]);
      const contractRows = await tx
        .insert(contracts)
        .values({
          organizationId: orgId,
          reference: contractReference,
          kind: 'renewal',
          parentContractId: parentContract.id,
          templateVersionId: input.templateVersionId,
          unitId: lease.unitId,
          ownerPartyId: lease.ownerPartyId,
          tenantPartyId: lease.tenantPartyId,
          status: ownerSignsNow ? 'partially_signed' : 'draft',
          sentAt: ownerSignsNow ? now : null,
          renderedPdfHash: ownerSignsNow ? documentHash : null,
          payloadSnapshot: payload,
        })
        .returning({ id: contracts.id, reference: contracts.reference });
      const contract = contractRows[0]!;

      await tx.insert(approvalRequests).values({
        organizationId: orgId,
        reference: `APR-${contractReference}`,
        type: 'contract_approval',
        subject: `Renewal ${contractReference}`,
        resourceType: 'contract',
        resourceId: contract.id,
        requestedByUserId: claims.sub,
        status: ownerSignsNow ? 'approved' : 'pending',
        decidedAt: ownerSignsNow ? now : null,
        decisionNote: ownerSignsNow
          ? `Delivered to tenant by ${viewer?.displayName ?? claims.sub}`
          : null,
      });

      if (ownerSignsNow) {
        await tx
          .insert(contractSignatures)
          .values({
            organizationId: orgId,
            contractId: contract.id,
            signerPartyId: lease.ownerPartyId,
            signerRole: 'owner',
            method: 'system_on_approval',
            evidence: {
              signedByUserId: claims.sub,
              signedByName: viewer?.displayName ?? null,
              signedByEmail: viewer?.email ?? null,
              signedByRoles: claims.roles,
              onBehalfOf: 'owner',
              source: 'lease_renewal_create',
            },
            signatureHash: signatureHash([
              contract.id,
              lease.ownerPartyId,
              claims.sub,
              now.toISOString(),
            ]),
            signedAt: now,
          })
          .onConflictDoNothing();

        await tx.insert(outboxEvents).values({
          organizationId: orgId,
          topic: 'contract.signature-requested',
          aggregateType: 'contract',
          aggregateId: contract.id,
          payload: { tenantPartyId: lease.tenantPartyId, contractId: contract.id },
        });

        const details = [
          { label: 'رقم الملحق', value: contractReference },
          { label: 'العقار', value: `${property.nameAr} — ${unit.nameAr || unit.code}` },
          { label: 'بداية التجديد', value: arDate(startsOn) },
          { label: 'نهاية التجديد', value: arDate(input.endsOn) },
          {
            label: 'الإيجار الشهري',
            value: formatMoney(rentMinor, lease.currency, 'ar'),
          },
        ];
        const contractLink = appLink(`/ar/tenant/contracts/${contract.id}`);
        await notifyInTx(tx, {
          orgId,
          aggregateType: 'contract',
          aggregateId: contract.id,
          audience: { parties: [lease.tenantPartyId] },
          content: () => ({templateId: 'lease-renewal-neon-1',
            tone: 'contract',
            subject: `✍️ ملحق التجديد ${contractReference} بانتظار توقيعك`,
            title: 'ملحق تجديد الإيجار جاهز لتوقيعك',
            intro: `وقّع المالك ملحق التجديد، وبقي توقيعك ومرفق المستندات المطلوبة ليصبح سارياً.`,
            details,
            lines: [
              requirements.length
                ? `المستندات المطلوبة: ${requirements.map((row) => row.labelAr).join('، ')}.`
                : 'راجع الملحق ثم وقّع إلكترونياً من حسابك.',
              'افتح الملحق من حساب المستأجر، ارفع المستندات، ثم وقّع.',
            ],
            cta: { label: 'مراجعة الملحق وتوقيعه', url: contractLink },
          }),
        });
      }

      await tx.insert(workflowEvents).values({
        organizationId: orgId,
        actorUserId: claims.sub,
        resourceType: 'lease',
        resourceId: lease.id,
        eventType: ownerSignsNow
          ? 'lease.renewal_sent_to_tenant'
          : asTenant
            ? 'lease.renewal_requested_by_tenant'
            : 'lease.renewal_requested',
        fromStatus: lease.status,
        toStatus: lease.status,
        metadata: {
          contractId: contract.id,
          previousEndsOn: lease.endsOn,
          proposedEndsOn: input.endsOn,
          previousRentMinor: lease.rentMinor.toString(),
          proposedRentMinor: rentMinor,
          currency: lease.currency,
          chequeCount: chequeInputs.length,
          deliveredToTenant: ownerSignsNow,
          requirementCount: requirements.length,
          initiatedByTenant: asTenant,
        },
      });

      if (asTenant) {
        const ownerLink = appLink(`/ar/owner/leasing/${lease.id}/renew`);
        await notifyInTx(tx, {
          orgId,
          aggregateType: 'contract',
          aggregateId: contract.id,
          audience: {
            parties: [lease.ownerPartyId],
            managersOf: { orgId, propertyId: property.id },
          },
          content: () => ({templateId: 'lease-renewal-neon-2',
            tone: 'contract',
            subject: `📝 طلب تجديد من المستأجر — ${contractReference}`,
            title: 'المستأجر عبّأ ملحق تجديد',
            intro: `أرسل المستأجر مسودة تجديد للعقد. راجع الحقول من صفحة التأجير ثم اعتمد أو عدّل وأرسل للتوقيع.`,
            details: [
              { label: 'رقم الملحق', value: contractReference },
              { label: 'العقار', value: `${property.nameAr} — ${unit.nameAr || unit.code}` },
              { label: 'نهاية التجديد المقترحة', value: arDate(input.endsOn) },
              {
                label: 'الإيجار الشهري',
                value: formatMoney(rentMinor, lease.currency, 'ar'),
              },
            ],
            cta: { label: 'مراجعة طلب التجديد', url: ownerLink },
          }),
        });
      }

      return {
        contractId: contract.id,
        reference: contract.reference,
        leaseId: lease.id,
        proposedStartsOn: startsOn,
        chequeCount: chequeInputs.length,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/unique|duplicate/i.test(message)) fail('renewal_duplicate');
      throw error;
    }
  });
}

function normalizeRenewalRequirements(
  input: RenewalRequirement[] | undefined,
): RenewalRequirement[] {
  const source = input?.length ? input : DEFAULT_RENEWAL_REQUIREMENTS;
  const seen = new Set<string>();
  const out: RenewalRequirement[] = [];
  for (const row of source) {
    const code = (row.code ?? '').trim().toLowerCase();
    // Allow rent_cheque_12 style codes (longer when many PDCs).
    if (!/^[a-z0-9_]{2,48}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    const labelAr = (row.labelAr ?? '').trim().slice(0, 120) || code;
    const labelEn = (row.labelEn ?? '').trim().slice(0, 120) || code;
    out.push({ code, labelAr, labelEn });
    if (out.length >= 48) break;
  }
  return out.length ? out : DEFAULT_RENEWAL_REQUIREMENTS;
}

/**
 * Deliver an unfinished draft renewal to the tenant for e-sign + documents.
 * Used to repair renewals created before auto-delivery shipped.
 */
export async function deliverDraftRenewalOnNeon(
  claims: SessionClaims,
  contractId: string,
): Promise<{ contractId: string; status: string }> {
  if (!hasPermission(claims, 'contract.sign')) fail('forbidden');
  const orgId = claims.organizationId ?? fail('organization_required');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 31))`);
    const contract = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.id, contractId),
        eq(contracts.organizationId, orgId),
        eq(contracts.kind, 'renewal'),
      ),
    });
    if (!contract) fail('contract_not_found');
    if (contract.status === 'partially_signed' || contract.status === 'sent') {
      return { contractId: contract.id, status: contract.status };
    }
    if (contract.status !== 'draft') fail('renewal_not_deliverable');

    const now = new Date();
    const [viewer] = await tx
      .select({ displayName: users.displayName, email: users.email })
      .from(users)
      .where(eq(users.id, claims.sub))
      .limit(1);
    const snapshot = (contract.payloadSnapshot ?? {}) as Record<string, unknown>;
    const requirements = normalizeRenewalRequirements(
      Array.isArray(snapshot.requirements)
        ? (snapshot.requirements as RenewalRequirement[])
        : undefined,
    );
    const reference =
      contract.reference?.trim() ||
      `CTR-${contract.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const documentHash =
      contract.renderedPdfHash ||
      provisionalDocumentHash(['renewal-deliver', contract.id, reference, now.toISOString()]);

    const nextPayload = {
      ...snapshot,
      requirements,
      renewalDocuments: Array.isArray(snapshot.renewalDocuments) ? snapshot.renewalDocuments : [],
      amount:
        snapshot.amount && typeof snapshot.amount === 'object'
          ? snapshot.amount
          : snapshot.rent && typeof snapshot.rent === 'object'
            ? snapshot.rent
            : snapshot.amount,
      approval: {
        mode: 'awaiting_counterparty',
        byUserId: claims.sub,
        byName: viewer?.displayName ?? null,
        at: now.toISOString(),
      },
    };

    await tx
      .update(contracts)
      .set({
        status: 'partially_signed',
        sentAt: now,
        renderedPdfHash: documentHash,
        payloadSnapshot: nextPayload,
        updatedAt: now,
      })
      .where(and(eq(contracts.id, contract.id), eq(contracts.organizationId, orgId)));

    await tx
      .update(approvalRequests)
      .set({
        status: 'approved',
        decidedAt: now,
        decisionNote: `Delivered to tenant by ${viewer?.displayName ?? claims.sub}`,
        updatedAt: now,
      })
      .where(
        and(
          eq(approvalRequests.organizationId, orgId),
          eq(approvalRequests.resourceType, 'contract'),
          eq(approvalRequests.resourceId, contract.id),
          inArray(approvalRequests.status, ['pending', 'on_hold']),
        ),
      );

    await tx
      .insert(contractSignatures)
      .values({
        organizationId: orgId,
        contractId: contract.id,
        signerPartyId: contract.ownerPartyId,
        signerRole: 'owner',
        method: 'system_on_approval',
        evidence: {
          signedByUserId: claims.sub,
          signedByName: viewer?.displayName ?? null,
          signedByEmail: viewer?.email ?? null,
          signedByRoles: claims.roles,
          onBehalfOf: 'owner',
          source: 'lease_renewal_deliver',
        },
        signatureHash: signatureHash([
          contract.id,
          contract.ownerPartyId,
          claims.sub,
          now.toISOString(),
        ]),
        signedAt: now,
      })
      .onConflictDoNothing();

    await tx.insert(outboxEvents).values({
      organizationId: orgId,
      topic: 'contract.signature-requested',
      aggregateType: 'contract',
      aggregateId: contract.id,
      payload: { tenantPartyId: contract.tenantPartyId, contractId: contract.id },
    });

    const property = snapshot.property as { nameAr?: string } | undefined;
    const unit = snapshot.unit as { nameAr?: string; code?: string } | undefined;
    const rent = (snapshot.rent ?? snapshot.amount) as
      { amountMinor?: string; currency?: string } | undefined;
    const startsOn = typeof snapshot.startsOn === 'string' ? snapshot.startsOn : '';
    const endsOn = typeof snapshot.endsOn === 'string' ? snapshot.endsOn : '';
    await notifyInTx(tx, {
      orgId,
      aggregateType: 'contract',
      aggregateId: contract.id,
      audience: { parties: [contract.tenantPartyId] },
      content: () => ({templateId: 'lease-renewal-neon-3',
        tone: 'contract',
        subject: `✍️ ملحق التجديد ${reference} بانتظار توقيعك`,
        title: 'ملحق تجديد الإيجار جاهز لتوقيعك',
        intro: 'وقّع المالك ملحق التجديد، وبقي توقيعك ومرفق المستندات المطلوبة.',
        details: [
          { label: 'رقم الملحق', value: reference },
          {
            label: 'العقار',
            value: `${property?.nameAr ?? '—'} — ${unit?.nameAr || unit?.code || '—'}`,
          },
          ...(startsOn ? [{ label: 'بداية التجديد', value: arDate(startsOn) }] : []),
          ...(endsOn ? [{ label: 'نهاية التجديد', value: arDate(endsOn) }] : []),
          ...(rent?.amountMinor && rent.currency
            ? [
                {
                  label: 'الإيجار الشهري',
                  value: formatMoney(rent.amountMinor, rent.currency, 'ar'),
                },
              ]
            : []),
        ],
        lines: [
          requirements.length
            ? `المستندات المطلوبة: ${requirements.map((row) => row.labelAr).join('، ')}.`
            : 'راجع الملحق ثم وقّع إلكترونياً.',
        ],
        cta: {
          label: 'مراجعة الملحق وتوقيعه',
          url: appLink(`/ar/tenant/contracts/${contract.id}`),
        },
      }),
    });

    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: contract.id,
      eventType: 'lease.renewal_sent_to_tenant',
      fromStatus: 'draft',
      toStatus: 'partially_signed',
      metadata: { deliveredByRepair: true, requirementCount: requirements.length },
    });

    return { contractId: contract.id, status: 'partially_signed' };
  });
}

function sniffRenewalDocument(bytes: Buffer): { mime: string; ext: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    bytes.length >= 8 &&
    bytes.readUInt32BE(0) === 0x89504e47 &&
    bytes.readUInt32BE(4) === 0x0d0a1a0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (bytes.length >= 5 && bytes.toString('ascii', 0, 5) === '%PDF-') {
    return { mime: 'application/pdf', ext: 'pdf' };
  }
  return null;
}

/**
 * Tenant uploads a required renewal document onto the addendum payload.
 */
export async function uploadRenewalDocumentOnNeon(
  claims: SessionClaims,
  contractId: string,
  input: { code: string; fileName: string; bytes: Buffer },
): Promise<{ code: string; uploadedAt: string }> {
  const orgId = claims.organizationId ?? fail('organization_required');
  const partyId = claims.partyId ?? fail('forbidden');
  const code = input.code.trim().toLowerCase();
  if (!/^[a-z0-9_]{2,40}$/.test(code)) fail('validation_failed');
  const sniffed = sniffRenewalDocument(input.bytes);
  if (!sniffed) fail('renewal_document_invalid');
  if (input.bytes.byteLength < 32 || input.bytes.byteLength > 8 * 1024 * 1024) {
    fail('renewal_document_invalid');
  }

  const { putPrivateObject, s3BucketsReady } = await import('@/lib/upload-property-media-neon');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 47))`);
    const contract = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.id, contractId),
        eq(contracts.organizationId, orgId),
        eq(contracts.tenantPartyId, partyId),
        eq(contracts.kind, 'renewal'),
      ),
    });
    if (!contract) fail('contract_not_found');
    const snapshot = (contract.payloadSnapshot ?? {}) as Record<string, unknown>;
    const documentation =
      snapshot.electronicDocumentation && typeof snapshot.electronicDocumentation === 'object'
        ? (snapshot.electronicDocumentation as { docsPendingAdminReview?: boolean })
        : null;
    const previousUploads = Array.isArray(snapshot.renewalDocuments)
      ? (snapshot.renewalDocuments as RenewalDocumentUpload[])
      : [];
    const existingUpload = previousUploads.find((row) => row.code === code);
    const correctingSigned =
      contract.status === 'signed' &&
      documentation?.docsPendingAdminReview === true &&
      (!existingUpload || Boolean(existingUpload.adminRejectedAt)) &&
      !existingUpload?.adminApprovedAt;
    if (!['sent', 'partially_signed'].includes(contract.status) && !correctingSigned) {
      fail('renewal_not_deliverable');
    }

    const requirements = normalizeRenewalRequirements(
      Array.isArray(snapshot.requirements)
        ? (snapshot.requirements as RenewalRequirement[])
        : undefined,
    );
    if (!requirements.some((row) => row.code === code)) fail('renewal_document_code');

    let objectKey: string | null = null;
    if (s3BucketsReady()) {
      objectKey = `org/${orgId}/renewals/${contractId}/${code}-${Date.now()}.${sniffed.ext}`;
      try {
        await putPrivateObject(objectKey, input.bytes, sniffed.mime);
      } catch (error) {
        console.error(
          'renewal document upload failed',
          error instanceof Error ? error.message : '',
        );
        objectKey = null;
      }
    }

    const uploadedAt = new Date().toISOString();
    const fileName = input.fileName.trim().slice(0, 180) || `${code}.${sniffed.ext}`;
    const entry: RenewalDocumentUpload = {
      code,
      fileName,
      contentType: sniffed.mime,
      objectKey,
      uploadedAt,
      note: objectKey ? null : `inline:${input.bytes.toString('base64').slice(0, 12)}…`, // marker only; bytes stay in S3 when possible
    };

    // When S3 is unavailable, keep a compact inline data URL (images/PDF ≤ 1.5MB).
    const previous = previousUploads;
    let stored = entry;
    if (!objectKey && input.bytes.byteLength <= 1.5 * 1024 * 1024) {
      stored = {
        ...entry,
        note: `data:${sniffed.mime};base64,${input.bytes.toString('base64')}`,
      };
    } else if (!objectKey) {
      fail('renewal_document_storage');
    }

    const reviewHistory = previousReviewHistory(existingUpload);
    if (reviewHistory.length) stored = { ...stored, reviewHistory };
    const nextDocs = [...previous.filter((row) => row.code !== code), stored];
    await tx
      .update(contracts)
      .set({
        payloadSnapshot: { ...snapshot, requirements, renewalDocuments: nextDocs },
        updatedAt: new Date(),
      })
      .where(and(eq(contracts.id, contract.id), eq(contracts.organizationId, orgId)));

    if (correctingSigned) {
      const reference =
        contract.reference?.trim() ||
        `CTR-${contract.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
      await notifyInTx(tx, {
        orgId,
        aggregateType: 'contract',
        aggregateId: contract.id,
        audience: {
          parties: [contract.ownerPartyId],
          managersOf: { orgId, propertyId: null },
        },
        content: () => ({templateId: 'lease-renewal-neon-4',
          tone: 'contract',
          subject: `📎 أُعيد رفع مستند التجديد ${reference}`,
          title: 'مستند تجديد بانتظار المراجعة',
          intro: 'أعاد المستأجر رفع مستند مطلوب. راجعه ثم اعتمده أو ارفضه من شاشة المعاينة.',
          cta: {
            label: 'فتح الملحق',
            url: appLink(`/ar/owner/contracts/${contract.id}`),
          },
        }),
      });
    }

    return { code, uploadedAt };
  });
}

/**
 * Staff with document.replace edits or replaces an uploaded renewal document or cheque photo.
 * The replaced file returns to management review.
 */
export async function replaceRenewalDocumentOnNeon(
  claims: SessionClaims,
  contractId: string,
  input: { code: string; fileName: string; bytes: Buffer },
): Promise<{ code: string; uploadedAt: string }> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!hasPermission(claims, 'document.replace')) fail('forbidden');
  if (!canReviewRenewalPackage(claims) && !hasPermission(claims, 'accounting.post')) {
    fail('forbidden');
  }
  const code = input.code.trim().toLowerCase();
  if (!/^[a-z0-9_]{2,40}$/.test(code)) fail('validation_failed');
  const sniffed = sniffRenewalDocument(input.bytes);
  if (!sniffed) fail('renewal_document_invalid');
  if (input.bytes.byteLength < 32 || input.bytes.byteLength > 8 * 1024 * 1024) {
    fail('renewal_document_invalid');
  }

  const { putPrivateObject, s3BucketsReady } = await import('@/lib/upload-property-media-neon');

  return withinViewerTenant(claims, async (tx) => {
    await applySessionSettings(tx, {
      statement_timeout: '20000',
      ...viewerTenantSettings(claims),
    });
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 47))`);
    const contract = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.id, contractId),
        eq(contracts.organizationId, orgId),
        eq(contracts.kind, 'renewal'),
      ),
    });
    if (!contract) fail('contract_not_found');
    if (contract.status !== 'signed') fail('renewal_not_deliverable');
    const snapshot = (contract.payloadSnapshot ?? {}) as Record<string, unknown>;
    const previousUploads = Array.isArray(snapshot.renewalDocuments)
      ? (snapshot.renewalDocuments as RenewalDocumentUpload[])
      : [];
    const existingUpload = previousUploads.find((row) => row.code === code);
    if (!existingUpload) fail('not_found');

    const requirements = normalizeRenewalRequirements(
      Array.isArray(snapshot.requirements)
        ? (snapshot.requirements as RenewalRequirement[])
        : undefined,
    );
    if (!requirements.some((row) => row.code === code)) fail('renewal_document_code');

    let objectKey: string | null = null;
    if (s3BucketsReady()) {
      objectKey = `org/${orgId}/renewals/${contractId}/${code}-${Date.now()}.${sniffed.ext}`;
      try {
        await putPrivateObject(objectKey, input.bytes, sniffed.mime);
      } catch (error) {
        console.error(
          'renewal document replace failed',
          error instanceof Error ? error.message : '',
        );
        objectKey = null;
      }
    }

    const uploadedAt = new Date().toISOString();
    const fileName = input.fileName.trim().slice(0, 180) || `${code}.${sniffed.ext}`;
    const actorName = await renewalActorName(tx, claims.sub);
    let stored: RenewalDocumentUpload = {
      code,
      fileName,
      contentType: sniffed.mime,
      objectKey,
      uploadedAt,
      note: objectKey ? null : `inline:${input.bytes.toString('base64').slice(0, 12)}…`,
    };
    if (!objectKey && input.bytes.byteLength <= 1.5 * 1024 * 1024) {
      stored = {
        ...stored,
        note: `data:${sniffed.mime};base64,${input.bytes.toString('base64')}`,
      };
    } else if (!objectKey) {
      fail('renewal_document_storage');
    }

    const reviewHistory = previousReviewHistory(existingUpload);
    stored = {
      ...stored,
      ...(reviewHistory.length ? { reviewHistory } : {}),
      adminApprovedAt: null,
      adminApprovedByUserId: null,
      adminApprovedByName: null,
      adminRejectedAt: null,
      adminRejectedByUserId: null,
      adminRejectedByName: null,
      adminRejectNote: null,
    };

    const documentation =
      snapshot.electronicDocumentation && typeof snapshot.electronicDocumentation === 'object'
        ? { ...(snapshot.electronicDocumentation as Record<string, unknown>) }
        : {};
    documentation.docsPendingAdminReview = true;
    const approval =
      snapshot.approval && typeof snapshot.approval === 'object'
        ? { ...(snapshot.approval as Record<string, unknown>), docsPendingAdminReview: true }
        : { docsPendingAdminReview: true };

    const nextDocs = [...previousUploads.filter((row) => row.code !== code), stored];
    await tx
      .update(contracts)
      .set({
        payloadSnapshot: {
          ...snapshot,
          requirements,
          renewalDocuments: nextDocs,
          electronicDocumentation: documentation,
          approval,
        },
        updatedAt: new Date(),
      })
      .where(and(eq(contracts.id, contract.id), eq(contracts.organizationId, orgId)));

    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: contract.id,
      eventType: 'contract.renewal_document_replaced',
      fromStatus: contract.status,
      toStatus: contract.status,
      metadata: {
        code,
        fileName,
        previousFileName: existingUpload.fileName ?? null,
        actorName,
      },
    });

    return { code, uploadedAt };
  });
}

/**
 * Tenant completes the renewal package: required docs + consent → system records
 * the e-signature, marks the addendum signed, queues clearance, and notifies both sides.
 */
export async function completeTenantRenewalPackageOnNeon(
  claims: SessionClaims,
  contractId: string,
  input: { endsOn?: string | undefined; consentAccepted: boolean },
): Promise<{ contractId: string; status: 'signed'; reference: string | null }> {
  if (!input.consentAccepted) fail('renewal_consent_required');
  const orgId = claims.organizationId ?? fail('organization_required');
  const partyId = claims.partyId ?? fail('forbidden');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 59))`);
    const contract = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.id, contractId),
        eq(contracts.organizationId, orgId),
        eq(contracts.tenantPartyId, partyId),
        eq(contracts.kind, 'renewal'),
      ),
    });
    if (!contract) fail('contract_not_found');
    if (!['sent', 'partially_signed'].includes(contract.status)) fail('renewal_not_deliverable');
    if (contract.status === 'signed') {
      return {
        contractId: contract.id,
        status: 'signed' as const,
        reference: contract.reference,
      };
    }

    const snapshot = { ...(contract.payloadSnapshot as Record<string, unknown>) };
    // Backfill cheque photo slots if an older renewal was saved as bank_transfer without them.
    let requirements = requirementsWithChequePhotos(
      normalizeRenewalRequirements(
        Array.isArray(snapshot.requirements)
          ? (snapshot.requirements as RenewalRequirement[])
          : undefined,
      ),
      snapshot,
    );
    if (
      effectiveRenewalPaymentMethod(
        typeof snapshot.paymentMethod === 'string' ? snapshot.paymentMethod : null,
      ) === 'cheque' &&
      !requirements.some((row) => row.code.startsWith('rent_cheque_'))
    ) {
      const startsOn = typeof snapshot.startsOn === 'string' ? snapshot.startsOn : muscatToday();
      const endsOn = typeof snapshot.endsOn === 'string' ? snapshot.endsOn : muscatToday();
      const rentMinor =
        typeof (snapshot.rent as { amountMinor?: unknown } | undefined)?.amountMinor === 'string'
          ? (snapshot.rent as { amountMinor: string }).amountMinor
          : '0';
      const currency =
        typeof (snapshot.rent as { currency?: unknown } | undefined)?.currency === 'string'
          ? (snapshot.rent as { currency: string }).currency
          : 'OMR';
      const derived = deriveRenewalChequeInputs({
        cheques: Array.isArray(snapshot.cheques)
          ? (snapshot.cheques as RenewalChequeInput[])
          : undefined,
        leaseTerms: snapshot.leaseTerms,
        chequeBankName:
          typeof snapshot.chequeBankName === 'string' ? snapshot.chequeBankName : null,
        startsOn,
        endsOn,
        rentMinor,
        currency,
        billingDay: Number(snapshot.billingDay) || 5,
        paymentFrequency:
          typeof snapshot.paymentFrequency === 'string' ? snapshot.paymentFrequency : null,
      });
      if (derived.length) {
        requirements = mergeRenewalRequirements(requirements, chequePhotoRequirements(derived));
        snapshot.paymentMethod = 'cheque';
        snapshot.cheques = derived;
        snapshot.chequeInstructions = derived.map((row, index) => ({
          key: `rent-${index}`,
          kind: 'rent' as const,
          labelAr: `شيك إيجار #${index + 1}`,
          labelEn: `Rent cheque #${index + 1}`,
          dueOn: row.dueOn,
          amountMinor: Number(row.amount.amountMinor) || 0,
          currency: row.amount.currency,
          suggestedChequeNumber: row.chequeNumber,
        }));
        snapshot.requirements = requirements;
        await tx
          .update(contracts)
          .set({ payloadSnapshot: snapshot, updatedAt: new Date() })
          .where(and(eq(contracts.id, contract.id), eq(contracts.organizationId, orgId)));
      }
    }
    const uploads = Array.isArray(snapshot.renewalDocuments)
      ? (snapshot.renewalDocuments as RenewalDocumentUpload[])
      : [];
    const uploadedCodes = new Set(uploads.map((row) => row.code));
    const missing = requirements.filter((row) => !uploadedCodes.has(row.code));
    if (missing.length) fail('renewal_documents_incomplete');

    const termProposal = snapshot.tenantTermProposal;
    if (
      termProposal &&
      typeof termProposal === 'object' &&
      (termProposal as { status?: string }).status === 'pending'
    ) {
      fail('renewal_term_pending');
    }
    // End date is system-owned; changes go only through renewal-term (object / auto-approve).

    const now = new Date();
    const nowIso = now.toISOString();
    const documentation: ElectronicRenewalDocumentation = {
      noticeVersion: ELECTRONIC_RENEWAL_NOTICE_VERSION,
      signedBySystem: true,
      humanIntervention: false,
      docsPendingAdminReview: true,
      completedAt: nowIso,
      tenantConsentAt: nowIso,
    };
    snapshot.electronicNotice = {
      version: ELECTRONIC_RENEWAL_NOTICE.version,
      titleAr: ELECTRONIC_RENEWAL_NOTICE.titleAr,
      titleEn: ELECTRONIC_RENEWAL_NOTICE.titleEn,
      bodyAr: ELECTRONIC_RENEWAL_NOTICE.bodyAr,
      bodyEn: ELECTRONIC_RENEWAL_NOTICE.bodyEn,
    };
    snapshot.electronicDocumentation = documentation;
    snapshot.approval = {
      ...(typeof snapshot.approval === 'object' && snapshot.approval ? snapshot.approval : {}),
      mode: 'electronic_system',
      tenantCompletedAt: nowIso,
      docsPendingAdminReview: true,
    };

    const documentHash =
      contract.renderedPdfHash ||
      provisionalDocumentHash([
        'renewal-complete',
        contract.id,
        String(snapshot.endsOn ?? ''),
        nowIso,
      ]);

    // Owner signature (system) if missing — automated path already may have one.
    const existing = await tx
      .select({ role: contractSignatures.signerRole, partyId: contractSignatures.signerPartyId })
      .from(contractSignatures)
      .where(eq(contractSignatures.contractId, contract.id));
    const hasOwner = existing.some((row) => row.partyId === contract.ownerPartyId);
    const hasTenant = existing.some((row) => row.partyId === contract.tenantPartyId);

    if (!hasOwner) {
      await tx.insert(contractSignatures).values({
        organizationId: orgId,
        contractId: contract.id,
        signerPartyId: contract.ownerPartyId,
        signerRole: 'owner',
        method: 'system_on_approval',
        evidence: {
          onBehalfOf: 'owner',
          source: 'electronic_renewal_package',
          noticeVersion: ELECTRONIC_RENEWAL_NOTICE_VERSION,
          humanIntervention: false,
        },
        signatureHash: signatureHash([contract.id, contract.ownerPartyId, 'system', nowIso]),
        signedAt: now,
      });
    }

    if (!hasTenant) {
      await tx.insert(contractSignatures).values({
        organizationId: orgId,
        contractId: contract.id,
        signerPartyId: partyId,
        signerRole: 'tenant',
        method: 'tenant_consent_electronic',
        evidence: {
          signedByUserId: claims.sub,
          consentTextVersion: ELECTRONIC_RENEWAL_NOTICE_VERSION,
          consentAr: ELECTRONIC_RENEWAL_NOTICE.consentAr,
          consentEn: ELECTRONIC_RENEWAL_NOTICE.consentEn,
          documentSha256: documentHash,
          source: 'tenant_renewal_workspace',
          humanIntervention: false,
          signedBySystem: true,
        },
        signatureHash: signatureHash([
          contract.id,
          partyId,
          claims.sub,
          ELECTRONIC_RENEWAL_NOTICE_VERSION,
          nowIso,
        ]),
        signedAt: now,
      });
    }

    await tx
      .update(contracts)
      .set({
        status: 'signed',
        completedAt: now,
        sentAt: contract.sentAt ?? now,
        renderedPdfHash: documentHash,
        payloadSnapshot: snapshot,
        updatedAt: now,
      })
      .where(and(eq(contracts.id, contract.id), eq(contracts.organizationId, orgId)));

    if (contract.parentContractId) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${contract.parentContractId}, 23))`,
      );
      const currentLease = await tx.query.leases.findFirst({
        where: and(
          eq(leases.contractId, contract.parentContractId),
          eq(leases.organizationId, orgId),
          eq(leases.status, 'active'),
        ),
      });
      if (currentLease) {
        const endsOn = typeof snapshot.endsOn === 'string' ? snapshot.endsOn : currentLease.endsOn;
        const rent = snapshot.rent as { amountMinor?: string; currency?: string } | undefined;
        const rentMinor = rent?.amountMinor ?? currentLease.rentMinor.toString();
        await tx
          .update(leases)
          .set({
            renewalPendingContractId: contract.id,
            renewalPendingEndsOn: endsOn,
            renewalPendingRentMinor: BigInt(rentMinor),
            updatedAt: now,
          })
          .where(eq(leases.id, currentLease.id));
        await syncLeaseChequesFromRenewalSnapshotInTx(tx, {
          organizationId: orgId,
          leaseId: currentLease.id,
          tenantPartyId: currentLease.tenantPartyId,
          currency: currentLease.currency,
          snapshot,
        });
        await tx.insert(workflowEvents).values({
          organizationId: orgId,
          actorUserId: claims.sub,
          resourceType: 'lease',
          resourceId: currentLease.id,
          eventType: 'lease.renewal_pending_clearance',
          fromStatus: currentLease.status,
          toStatus: currentLease.status,
          metadata: {
            renewalContractId: contract.id,
            electronic: true,
            docsPendingAdminReview: true,
            nextEndsOn: endsOn,
            nextRentMinor: rentMinor,
          },
        });
      }
    }

    await tx.insert(outboxEvents).values({
      organizationId: orgId,
      topic: 'contract.signed',
      aggregateType: 'contract',
      aggregateId: contract.id,
      payload: {
        completed: true,
        kind: 'renewal',
        electronic: true,
        docsPendingAdminReview: true,
      },
    });

    const reference =
      contract.reference?.trim() ||
      `CTR-${contract.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const link = appLink(`/ar/tenant/contracts/${contract.id}`);
    await notifyInTx(tx, {
      orgId,
      aggregateType: 'contract',
      aggregateId: contract.id,
      audience: { parties: [contract.tenantPartyId] },
      content: () => ({templateId: 'lease-renewal-neon-5',
        tone: 'contract',
        subject: `📜 ملحق التجديد ${reference} موثّق إلكترونياً`,
        title: 'تم توثيق ملحق التجديد',
        intro:
          'اعتمد النظام الملحق إلكترونياً بعد استلام مستنداتك وتوقيعك. يمكنك فتح النسخة الموثّقة من حسابك. ستراجع الإدارة المستندات.',
        lines: [ELECTRONIC_RENEWAL_NOTICE.bodyAr],
        cta: { label: 'عرض الملحق الموثّق', url: link },
      }),
    });
    await notifyInTx(tx, {
      orgId,
      aggregateType: 'contract',
      aggregateId: contract.id,
      audience: {
        parties: [contract.ownerPartyId],
        managersOf: { orgId, propertyId: null },
      },
      content: () => ({templateId: 'lease-renewal-neon-6',
        tone: 'contract',
        subject: `📎 ملحق تجديد موثّق — راجع المستندات · ${reference}`,
        title: 'تجديد موثّق إلكترونياً — مراجعة المستندات',
        intro:
          'أكمل المستأجر الحزمة ووثّق النظام الملحق آلياً. راجع المستندات واعتمد الطلب، أو ألغِ الملحق إن اختلفت المستندات. بعد الاعتماد ينتقل طلب مطابقة الشيك واستلامه إلى المحاسب.',
        cta: {
          label: 'مراجعة المستندات واعتماد الطلب',
          url: appLink(`/ar/owner/contracts/${contract.id}`),
        },
      }),
    });

    return { contractId: contract.id, status: 'signed' as const, reference: contract.reference };
  });
}

/**
 * Tenant voids their own draft renewal proposal (initiatedBy=tenant only).
 */
export async function voidTenantRenewalDraftOnNeon(
  claims: SessionClaims,
  contractId: string,
  note?: string | null,
): Promise<{ contractId: string; status: 'void' }> {
  const orgId = claims.organizationId ?? fail('organization_required');
  const partyId = claims.partyId ?? fail('forbidden');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 61))`);
    const contract = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.id, contractId),
        eq(contracts.organizationId, orgId),
        eq(contracts.kind, 'renewal'),
        eq(contracts.tenantPartyId, partyId),
      ),
    });
    if (!contract) fail('contract_not_found');
    if (contract.status === 'void') return { contractId: contract.id, status: 'void' as const };
    if (contract.status !== 'draft') fail('renewal_not_deliverable');
    const snapshot = (contract.payloadSnapshot ?? {}) as Record<string, unknown>;
    if (snapshot.initiatedBy !== 'tenant') fail('forbidden');

    const now = new Date();
    await tx
      .update(contracts)
      .set({
        status: 'void',
        payloadSnapshot: {
          ...snapshot,
          voidReason: 'abandoned_incomplete',
          voidedAt: now.toISOString(),
          voidNote: note?.trim().slice(0, 2000) || null,
          voidedByUserId: claims.sub,
        },
        updatedAt: now,
      })
      .where(eq(contracts.id, contract.id));

    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: contract.id,
      eventType: 'contract.voided_by_tenant',
      fromStatus: 'draft',
      toStatus: 'void',
      metadata: { note: note?.trim().slice(0, 200) || null },
    });

    return { contractId: contract.id, status: 'void' as const };
  });
}

/**
 * Owner voids an incomplete or signed renewal (abandon draft / docs mismatch).
 * Allows draft|sent|partially_signed|signed so renew page can cancel a stuck addendum.
 */
export async function voidRenewalForDocumentMismatchOnNeon(
  claims: SessionClaims,
  contractId: string,
  note?: string | null,
): Promise<{ contractId: string; status: 'void' }> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!hasPermission(claims, 'lease.update') && !hasPermission(claims, 'contract.sign')) {
    fail('forbidden');
  }

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 61))`);
    const contract = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.id, contractId),
        eq(contracts.organizationId, orgId),
        eq(contracts.kind, 'renewal'),
      ),
    });
    if (!contract) fail('contract_not_found');
    if (contract.status === 'void') return { contractId: contract.id, status: 'void' as const };
    if (!['draft', 'sent', 'partially_signed', 'signed'].includes(contract.status)) {
      fail('renewal_not_deliverable');
    }

    const now = new Date();
    const incomplete = ['draft', 'sent', 'partially_signed'].includes(contract.status);
    const snapshot = {
      ...(contract.payloadSnapshot as Record<string, unknown>),
      voidReason: incomplete ? 'abandoned_incomplete' : 'document_mismatch',
      voidedAt: now.toISOString(),
      voidNote: note?.trim().slice(0, 2000) || null,
      voidedByUserId: claims.sub,
    };
    await tx
      .update(contracts)
      .set({ status: 'void', payloadSnapshot: snapshot, updatedAt: now })
      .where(eq(contracts.id, contract.id));

    await tx
      .update(leases)
      .set({
        renewalPendingContractId: null,
        renewalPendingEndsOn: null,
        renewalPendingRentMinor: null,
        updatedAt: now,
      })
      .where(
        and(eq(leases.organizationId, orgId), eq(leases.renewalPendingContractId, contract.id)),
      );

    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: contract.id,
      eventType: 'contract.voided_document_mismatch',
      fromStatus: contract.status,
      toStatus: 'void',
      metadata: { note: note?.trim().slice(0, 200) || null },
    });

    const reference = contract.reference ?? contract.id.slice(0, 8).toUpperCase();
    await notifyInTx(tx, {
      orgId,
      aggregateType: 'contract',
      aggregateId: contract.id,
      audience: { parties: [contract.tenantPartyId] },
      content: () => ({templateId: 'lease-renewal-neon-7',
        tone: 'contract',
        subject: `⛔ أُلغي ملحق التجديد ${reference} لاختلاف المستندات`,
        title: 'أُلغي ملحق التجديد',
        intro: note?.trim()
          ? `ألغت الإدارة الملحق بسبب اختلاف المستندات: ${note.trim()}. تتحمل المسؤولية الإدارية والقانونية وفق إقرار التوثيق الإلكتروني.`
          : 'ألغت الإدارة الملحق بسبب اختلاف المستندات المرفقة. تتحمل المسؤولية الإدارية والقانونية وفق إقرار التوثيق الإلكتروني.',
        cta: {
          label: 'حساب المستأجر',
          url: appLink('/ar/tenant'),
        },
      }),
    });

    return { contractId: contract.id, status: 'void' as const };
  });
}

function canReviewRenewalPackage(claims: SessionClaims): boolean {
  return (
    hasPermission(claims, 'lease.update') ||
    hasPermission(claims, 'contract.sign') ||
    hasPermission(claims, 'cheque.review')
  );
}

type StoredRenewalUpload = {
  code?: string;
  fileName?: string;
  contentType?: string;
  objectKey?: string | null;
  note?: string | null;
  adminApprovedAt?: string | null;
  adminApprovedByUserId?: string | null;
  adminApprovedByName?: string | null;
  adminRejectedAt?: string | null;
  adminRejectedByUserId?: string | null;
  adminRejectedByName?: string | null;
  adminRejectNote?: string | null;
  reviewHistory?: RenewalReviewHistoryEntry[];
};

async function renewalActorName(
  tx: Parameters<Parameters<typeof withinViewerTenant>[1]>[0],
  userId: string,
): Promise<string | null> {
  const [row] = await tx
    .select({ displayName: users.displayName })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const name = row?.displayName?.trim();
  return name || null;
}

function renewalUploads(snapshot: Record<string, unknown>): StoredRenewalUpload[] {
  return Array.isArray(snapshot.renewalDocuments)
    ? (snapshot.renewalDocuments as StoredRenewalUpload[])
    : [];
}

function renewalRequiredCodes(snapshot: Record<string, unknown>): string[] {
  const requirements = Array.isArray(snapshot.requirements)
    ? (snapshot.requirements as Array<{ code?: string }>)
    : [];
  const codes = requirements
    .map((row) => (typeof row.code === 'string' ? row.code.trim().toLowerCase() : ''))
    .filter(Boolean);
  if (codes.length) return [...new Set(codes)];
  return renewalUploads(snapshot)
    .map((row) => (typeof row.code === 'string' ? row.code : ''))
    .filter(Boolean);
}

function renewalUploadsAllApproved(snapshot: Record<string, unknown>): boolean {
  const codes = renewalRequiredCodes(snapshot);
  if (!codes.length) return false;
  const byCode = new Map(
    renewalUploads(snapshot)
      .filter((row) => typeof row.code === 'string')
      .map((row) => [row.code as string, row] as const),
  );
  return codes.every((code) => {
    const upload = byCode.get(code);
    return Boolean(upload?.adminApprovedAt) && !upload?.adminRejectedAt;
  });
}

type RenewalReviewHead = {
  id: string;
  status: string;
  reference: string | null;
  unitId: string | null;
  ownerPartyId: string | null;
  tenantPartyId: string | null;
  documentation: Record<string, unknown> | null;
  requirements: Array<{ code?: string; labelAr?: string }>;
    docs: Array<{
      code?: string;
      fileName?: string | null;
      adminApprovedAt?: string | null;
      adminRejectedAt?: string | null;
      adminRejectNote?: string | null;
      adminRejectedByName?: string | null;
      reviewHistory?: RenewalReviewHistoryEntry[];
    }>;
};

function executeRows<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? [])) as T[];
}

function reviewDocsAllApproved(head: RenewalReviewHead): boolean {
  const codes = [
    ...new Set(
      head.requirements
        .map((row) => (typeof row.code === 'string' ? row.code.trim().toLowerCase() : ''))
        .filter(Boolean),
    ),
  ];
  const required = codes.length
    ? codes
    : head.docs.map((row) => (typeof row.code === 'string' ? row.code : '')).filter(Boolean);
  if (!required.length) return false;
  const byCode = new Map(
    head.docs
      .filter((row) => typeof row.code === 'string')
      .map((row) => [row.code as string, row] as const),
  );
  return required.every((code) => {
    const upload = byCode.get(code);
    return Boolean(upload?.adminApprovedAt) && !upload?.adminRejectedAt;
  });
}

/** Reads review flags only. Inline document bytes stay in Postgres and are never rewritten here. */
async function loadRenewalReviewHead(
  tx: Parameters<Parameters<typeof withinViewerTenant>[1]>[0],
  orgId: string,
  contractId: string,
): Promise<RenewalReviewHead | null> {
  const [row] = executeRows<{
    id: string;
    status: string;
    reference: string | null;
    unitId: string | null;
    ownerPartyId: string | null;
    tenantPartyId: string | null;
    documentation: Record<string, unknown> | null;
    requirements: Array<{ code?: string; labelAr?: string }> | null;
    docs: RenewalReviewHead['docs'] | null;
  }>(
    await tx.execute(sql`
      select
        id,
        status,
        reference,
        unit_id as "unitId",
        owner_party_id as "ownerPartyId",
        tenant_party_id as "tenantPartyId",
        payload_snapshot->'electronicDocumentation' as documentation,
        payload_snapshot->'requirements' as requirements,
        (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'code', doc.value->>'code',
                'fileName', doc.value->>'fileName',
                'adminApprovedAt', doc.value->>'adminApprovedAt',
                'adminRejectedAt', doc.value->>'adminRejectedAt',
                'adminRejectNote', doc.value->>'adminRejectNote',
                'adminRejectedByName', doc.value->>'adminRejectedByName',
                'reviewHistory', coalesce(doc.value->'reviewHistory', '[]'::jsonb)
              )
              order by doc.ordinality
            ),
            '[]'::jsonb
          )
          from jsonb_array_elements(coalesce(payload_snapshot->'renewalDocuments', '[]'::jsonb))
            with ordinality as doc(value, ordinality)
        ) as docs
      from contracts
      where id = ${contractId}::uuid
        and organization_id = ${orgId}::uuid
        and kind = 'renewal'
      limit 1
    `),
  );
  if (!row) return null;
  return {
    ...row,
    documentation:
      row.documentation && typeof row.documentation === 'object' ? row.documentation : null,
    requirements: Array.isArray(row.requirements) ? row.requirements : [],
    docs: Array.isArray(row.docs) ? row.docs : [],
  };
}

async function patchRenewalDocumentReview(
  tx: Parameters<Parameters<typeof withinViewerTenant>[1]>[0],
  orgId: string,
  contractId: string,
  code: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await tx.execute(sql`
    update contracts
    set
      payload_snapshot = jsonb_set(
        payload_snapshot,
        '{renewalDocuments}',
        coalesce(
          (
            select jsonb_agg(
              case
                when doc.value->>'code' = ${code}
                  then doc.value || ${JSON.stringify(patch)}::jsonb
                else doc.value
              end
              order by doc.ordinality
            )
            from jsonb_array_elements(coalesce(payload_snapshot->'renewalDocuments', '[]'::jsonb))
              with ordinality as doc(value, ordinality)
          ),
          '[]'::jsonb
        ),
        true
      ),
      updated_at = now()
    where id = ${contractId}::uuid
      and organization_id = ${orgId}::uuid
  `);
}

async function markRenewalDocumentsReviewComplete(
  tx: Parameters<Parameters<typeof withinViewerTenant>[1]>[0],
  orgId: string,
  contractId: string,
  reviewedByUserId: string,
  reviewedAt: string,
): Promise<void> {
  await tx.execute(sql`
    update contracts
    set
      payload_snapshot = jsonb_set(
        jsonb_set(
          jsonb_set(
            jsonb_set(
              jsonb_set(
                payload_snapshot,
                '{electronicDocumentation,docsPendingAdminReview}',
                'false'::jsonb,
                true
              ),
              '{electronicDocumentation,docsReviewedAt}',
              to_jsonb(${reviewedAt}::text),
              true
            ),
            '{electronicDocumentation,docsReviewedByUserId}',
            to_jsonb(${reviewedByUserId}::text),
            true
          ),
          '{approval,docsPendingAdminReview}',
          'false'::jsonb,
          true
        ),
        '{approval,docsReviewedAt}',
        to_jsonb(${reviewedAt}::text),
        true
      ),
      updated_at = now()
    where id = ${contractId}::uuid
      and organization_id = ${orgId}::uuid
  `);
}

/** Staff opens one uploaded renewal document or cheque photo. */
export async function readRenewalDocumentOnNeon(
  claims: SessionClaims,
  contractId: string,
  code: string,
): Promise<{ bytes: Buffer; contentType: string; fileName: string }> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!canReviewRenewalPackage(claims)) fail('forbidden');
  const normalized = code.trim().toLowerCase();
  if (!/^[a-z0-9_]{2,40}$/.test(normalized)) fail('validation_failed');

  return withinViewerTenant(claims, async (tx) => {
    const contract = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.id, contractId),
        eq(contracts.organizationId, orgId),
        eq(contracts.kind, 'renewal'),
      ),
    });
    if (!contract) fail('contract_not_found');
    const snapshot = (contract.payloadSnapshot ?? {}) as Record<string, unknown>;
    const uploads = Array.isArray(snapshot.renewalDocuments)
      ? (snapshot.renewalDocuments as StoredRenewalUpload[])
      : [];
    const found = uploads.find((row) => row.code === normalized);
    if (!found) fail('not_found');

    const fileName = found.fileName?.trim() || `${normalized}.bin`;
    if (found.objectKey) {
      const { readPrivateObject } = await import('@/lib/upload-property-media-neon');
      const bytes = await readPrivateObject(found.objectKey);
      if (!bytes) fail('renewal_document_storage');
      return {
        bytes,
        contentType: found.contentType || 'application/octet-stream',
        fileName,
      };
    }
    const note = typeof found.note === 'string' ? found.note : '';
    const match = note.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) fail('not_found');
    return {
      bytes: Buffer.from(match[2]!, 'base64'),
      contentType: match[1] || found.contentType || 'application/octet-stream',
      fileName,
    };
  });
}

type RenewalDocReviewResult = {
  contractId: string;
  code?: string;
  approved: boolean;
  approvedCount: number;
  requiredCount: number;
  docsPendingAdminReview: boolean;
};

async function finalizeRenewalDocumentsReview(
  tx: Parameters<Parameters<typeof withinViewerTenant>[1]>[0],
  claims: SessionClaims,
  orgId: string,
  contract: {
    id: string;
    status: string;
    unitId: string | null;
    ownerPartyId: string | null;
    reference: string | null;
  },
  snapshot: Record<string, unknown>,
  documentation: Record<string, unknown>,
): Promise<void> {
  const now = new Date();
  const nowIso = now.toISOString();
  documentation.docsPendingAdminReview = false;
  documentation.docsReviewedAt = nowIso;
  documentation.docsReviewedByUserId = claims.sub;
  snapshot.electronicDocumentation = documentation;
  snapshot.approval = {
    ...(typeof snapshot.approval === 'object' && snapshot.approval ? snapshot.approval : {}),
    docsPendingAdminReview: false,
    docsReviewedAt: nowIso,
  };

  await tx
    .update(contracts)
    .set({ payloadSnapshot: snapshot, updatedAt: now })
    .where(and(eq(contracts.id, contract.id), eq(contracts.organizationId, orgId)));

  await tx.insert(workflowEvents).values({
    organizationId: orgId,
    actorUserId: claims.sub,
    resourceType: 'contract',
    resourceId: contract.id,
    eventType: 'contract.renewal_documents_approved',
    fromStatus: contract.status,
    toStatus: contract.status,
    metadata: { docsReviewedAt: nowIso },
  });

  const unit = contract.unitId
    ? await tx.query.units.findFirst({
        where: and(eq(units.id, contract.unitId), eq(units.organizationId, orgId)),
      })
    : null;
  const reference = contract.reference ?? contract.id.slice(0, 8).toUpperCase();
  await notifyInTx(tx, {
    orgId,
    aggregateType: 'contract',
    aggregateId: contract.id,
    audience: {
      parties: [contract.ownerPartyId],
      managersOf: { orgId, propertyId: unit?.propertyId ?? null },
      rolesOf: { orgId, roles: ['finance_manager'] },
    },
    content: () => ({templateId: 'lease-renewal-neon-8',
      tone: 'contract',
      subject: `✅ اعتُمدت مستندات التجديد ${reference} — طابق الشيكات`,
      title: 'مستندات التجديد معتمدة',
      intro:
        'راجعت الإدارة مستندات المستأجر واعتمدت كل مرفق على حدة. على المحاسب مطابقة شيكات الإيجار وتأكيد استلامها.',
      cta: {
        label: 'فتح المحاسبة',
        url: appLink('/ar/owner/accounting'),
      },
    }),
  });
}

/**
 * Management accepts one uploaded renewal document or cheque photo.
 * Accountant cheque matching starts only after every attachment is approved.
 */
async function finalizeRenewalReviewLean(
  tx: Parameters<Parameters<typeof withinViewerTenant>[1]>[0],
  claims: SessionClaims,
  orgId: string,
  head: RenewalReviewHead,
): Promise<void> {
  const nowIso = new Date().toISOString();
  await markRenewalDocumentsReviewComplete(tx, orgId, head.id, claims.sub, nowIso);
  await tx.insert(workflowEvents).values({
    organizationId: orgId,
    actorUserId: claims.sub,
    resourceType: 'contract',
    resourceId: head.id,
    eventType: 'contract.renewal_documents_approved',
    fromStatus: head.status,
    toStatus: head.status,
    metadata: { docsReviewedAt: nowIso },
  });
  const unit = head.unitId
    ? await tx.query.units.findFirst({
        where: and(eq(units.id, head.unitId), eq(units.organizationId, orgId)),
      })
    : null;
  const reference = head.reference ?? head.id.slice(0, 8).toUpperCase();
  await notifyInTx(tx, {
    orgId,
    aggregateType: 'contract',
    aggregateId: head.id,
    audience: {
      parties: [head.ownerPartyId],
      managersOf: { orgId, propertyId: unit?.propertyId ?? null },
      rolesOf: { orgId, roles: ['finance_manager'] },
    },
    content: () => ({templateId: 'lease-renewal-neon-9',
      tone: 'contract',
      subject: `✅ اعتُمدت مستندات التجديد ${reference} — طابق الشيكات`,
      title: 'مستندات التجديد معتمدة',
      intro:
        'راجعت الإدارة مستندات المستأجر واعتمدت كل مرفق على حدة. على المحاسب مطابقة شيكات الإيجار وتأكيد استلامها.',
      cta: {
        label: 'فتح المحاسبة',
        url: appLink('/ar/owner/accounting'),
      },
    }),
  });
}

export async function approveRenewalDocumentOnNeon(
  claims: SessionClaims,
  contractId: string,
  code: string,
): Promise<RenewalDocReviewResult> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!hasPermission(claims, 'lease.update') && !hasPermission(claims, 'contract.sign')) {
    fail('forbidden');
  }
  const normalized = code.trim().toLowerCase();
  if (!/^[a-z0-9_]{2,40}$/.test(normalized)) fail('validation_failed');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 62))`);
    const head = await loadRenewalReviewHead(tx, orgId, contractId);
    if (!head) fail('contract_not_found');
    if (head.status !== 'signed') fail('renewal_not_deliverable');
    const approvedCount = () =>
      head.docs.filter((row) => Boolean(row.adminApprovedAt) && !row.adminRejectedAt).length;
    if (!head.documentation || head.documentation.docsPendingAdminReview !== true) {
      return {
        contractId: head.id,
        code: normalized,
        approved: true,
        approvedCount: approvedCount(),
        requiredCount: head.docs.length,
        docsPendingAdminReview: false,
      };
    }

    const current = head.docs.find((row) => row.code === normalized);
    if (!current) fail('not_found');
    const nowIso = new Date().toISOString();
    if (current.adminRejectedAt) fail('renewal_document_rejected');
    if (!current.adminApprovedAt) {
      const actorName = await renewalActorName(tx, claims.sub);
      await patchRenewalDocumentReview(tx, orgId, head.id, normalized, {
        adminApprovedAt: nowIso,
        adminApprovedByUserId: claims.sub,
        adminApprovedByName: actorName,
        adminRejectedAt: null,
        adminRejectedByUserId: null,
        adminRejectedByName: null,
        adminRejectNote: null,
      });
      current.adminApprovedAt = nowIso;
      current.adminRejectedAt = null;
      await tx.insert(workflowEvents).values({
        organizationId: orgId,
        actorUserId: claims.sub,
        resourceType: 'contract',
        resourceId: head.id,
        eventType: 'contract.renewal_document_approved',
        fromStatus: head.status,
        toStatus: head.status,
        metadata: { code: normalized, approvedAt: nowIso, approvedByName: actorName },
      });
    }

    const complete = reviewDocsAllApproved(head);
    if (complete) {
      await finalizeRenewalReviewLean(tx, claims, orgId, head);
    }

    return {
      contractId: head.id,
      code: normalized,
      approved: true,
      approvedCount: approvedCount(),
      requiredCount: head.requirements.length || head.docs.length,
      docsPendingAdminReview: !complete,
    };
  });
}

/**
 * Completes the package only after every attachment was approved on its own.
 * Accountant cheque matching starts only after this approval.
 */
export async function approveRenewalDocumentsOnNeon(
  claims: SessionClaims,
  contractId: string,
): Promise<{ contractId: string; docsPendingAdminReview: false }> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!hasPermission(claims, 'lease.update') && !hasPermission(claims, 'contract.sign')) {
    fail('forbidden');
  }

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 62))`);
    const head = await loadRenewalReviewHead(tx, orgId, contractId);
    if (!head) fail('contract_not_found');
    if (head.status !== 'signed') fail('renewal_not_deliverable');
    if (!head.documentation || head.documentation.docsPendingAdminReview !== true) {
      return { contractId: head.id, docsPendingAdminReview: false as const };
    }
    if (!reviewDocsAllApproved(head)) fail('renewal_docs_pending_review');

    await finalizeRenewalReviewLean(tx, claims, orgId, head);
    return { contractId: head.id, docsPendingAdminReview: false as const };
  });
}

/**
 * Management rejects one attachment. The tenant is asked to upload it again.
 */
export async function rejectRenewalDocumentOnNeon(
  claims: SessionClaims,
  contractId: string,
  code: string,
  note: string,
): Promise<RenewalDocReviewResult> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!hasPermission(claims, 'lease.update') && !hasPermission(claims, 'contract.sign')) {
    fail('forbidden');
  }
  const normalized = code.trim().toLowerCase();
  if (!/^[a-z0-9_]{2,40}$/.test(normalized)) fail('validation_failed');
  const reason = note.trim().slice(0, 2000);
  if (reason.length < 3) fail('reason_required');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 62))`);
    const head = await loadRenewalReviewHead(tx, orgId, contractId);
    if (!head) fail('contract_not_found');
    if (head.status !== 'signed') fail('renewal_not_deliverable');
    if (!head.documentation || head.documentation.docsPendingAdminReview !== true) {
      fail('renewal_not_deliverable');
    }
    const current = head.docs.find((row) => row.code === normalized);
    if (!current) fail('not_found');
    const nowIso = new Date().toISOString();
    const actorName = await renewalActorName(tx, claims.sub);
    const reviewHistory = previousReviewHistory({
      fileName: current.fileName ?? null,
      adminRejectedAt: current.adminRejectedAt ?? null,
      adminRejectedByName: current.adminRejectedByName ?? null,
      adminRejectNote: current.adminRejectNote ?? null,
      ...(current.reviewHistory ? { reviewHistory: current.reviewHistory } : {}),
    });
    if (!reviewHistory.some((row) => row.rejectedAt === nowIso && row.rejectNote === reason)) {
      reviewHistory.push({
        rejectedAt: nowIso,
        rejectedByName: actorName,
        rejectNote: reason,
        fileName: current.fileName ?? null,
      });
    }
    await patchRenewalDocumentReview(tx, orgId, head.id, normalized, {
      adminApprovedAt: null,
      adminApprovedByUserId: null,
      adminApprovedByName: null,
      adminRejectedAt: nowIso,
      adminRejectedByUserId: claims.sub,
      adminRejectedByName: actorName,
      adminRejectNote: reason,
      reviewHistory,
    });
    current.adminApprovedAt = null;
    current.adminRejectedAt = nowIso;
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: head.id,
      eventType: 'contract.renewal_document_rejected',
      fromStatus: head.status,
      toStatus: head.status,
      metadata: { code: normalized, note: reason, rejectedAt: nowIso, rejectedByName: actorName },
    });

    const label = head.requirements.find((row) => row.code === normalized)?.labelAr || normalized;
    const reference = head.reference ?? head.id.slice(0, 8).toUpperCase();
    await notifyInTx(tx, {
      orgId,
      aggregateType: 'contract',
      aggregateId: head.id,
      audience: { parties: [head.tenantPartyId] },
      content: () => ({templateId: 'lease-renewal-neon-10',
        tone: 'contract',
        subject: `📎 مطلوب إعادة رفع مستند التجديد · ${reference}`,
        title: 'مستند مرفوض — أعد رفعه',
        intro: `رُفض مستند «${label}». السبب: ${reason}\nيرجى رفع نسخة صحيحة من حسابكم.`,
        cta: {
          label: 'إعادة رفع المستند',
          url: appLink(`/ar/tenant/contracts/${head.id}`),
        },
      }),
    });

    return {
      contractId: head.id,
      code: normalized,
      approved: false,
      approvedCount: head.docs.filter((row) => Boolean(row.adminApprovedAt) && !row.adminRejectedAt)
        .length,
      requiredCount: head.requirements.length || head.docs.length,
      docsPendingAdminReview: true,
    };
  });
}

/**
 * Management asks the tenant for one extra renewal document.
 */
export async function requestRenewalDocumentOnNeon(
  claims: SessionClaims,
  contractId: string,
  input: { labelAr: string; labelEn?: string | undefined },
): Promise<{ contractId: string; code: string; labelAr: string; labelEn: string }> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!hasPermission(claims, 'lease.update') && !hasPermission(claims, 'contract.sign')) {
    fail('forbidden');
  }
  const labelAr = input.labelAr.trim().slice(0, 120);
  const labelEn = (input.labelEn ?? input.labelAr).trim().slice(0, 120) || labelAr;
  if (labelAr.length < 2) fail('validation_failed');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 62))`);
    const contract = await tx.query.contracts.findFirst({
      where: and(
        eq(contracts.id, contractId),
        eq(contracts.organizationId, orgId),
        eq(contracts.kind, 'renewal'),
      ),
    });
    if (!contract) fail('contract_not_found');
    if (contract.status !== 'signed') fail('renewal_not_deliverable');
    const snapshot = { ...((contract.payloadSnapshot ?? {}) as Record<string, unknown>) };
    const documentation =
      snapshot.electronicDocumentation && typeof snapshot.electronicDocumentation === 'object'
        ? (snapshot.electronicDocumentation as { docsPendingAdminReview?: boolean })
        : null;
    if (!documentation || documentation.docsPendingAdminReview !== true) {
      fail('renewal_not_deliverable');
    }
    const requirements = Array.isArray(snapshot.requirements)
      ? ([...(snapshot.requirements as RenewalRequirement[])] as RenewalRequirement[])
      : [];
    if (requirements.length >= 48) fail('validation_failed');
    let n = 1;
    let code = `extra_${n}`;
    const used = new Set(requirements.map((row) => row.code));
    while (used.has(code)) {
      n += 1;
      code = `extra_${n}`;
    }
    requirements.push({ code, labelAr, labelEn });
    snapshot.requirements = requirements;
    await tx
      .update(contracts)
      .set({ payloadSnapshot: snapshot, updatedAt: new Date() })
      .where(and(eq(contracts.id, contract.id), eq(contracts.organizationId, orgId)));
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: contract.id,
      eventType: 'contract.renewal_document_requested',
      fromStatus: contract.status,
      toStatus: contract.status,
      metadata: { code, labelAr },
    });

    const reference = contract.reference ?? contract.id.slice(0, 8).toUpperCase();
    await notifyInTx(tx, {
      orgId,
      aggregateType: 'contract',
      aggregateId: contract.id,
      audience: { parties: [contract.tenantPartyId] },
      content: () => ({templateId: 'lease-renewal-neon-11',
        tone: 'contract',
        subject: `📎 مستند إضافي مطلوب لتجديد العقد · ${reference}`,
        title: 'مستند إضافي مطلوب',
        intro: `طلبت الإدارة رفع مستند إضافي: «${labelAr}». ارفعه من حسابك لمتابعة مراجعة التجديد.`,
        cta: {
          label: 'رفع المستند',
          url: appLink(`/ar/tenant/contracts/${contract.id}`),
        },
      }),
    });

    return { contractId: contract.id, code, labelAr, labelEn };
  });
}
