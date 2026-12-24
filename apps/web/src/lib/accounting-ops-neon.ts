import 'server-only';
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { randomUUID } from 'node:crypto';
import type { SessionClaims } from '@bhd-r/authz';
import type { CurrencyCode } from '@bhd-r/contracts';
import {
  addresses,
  chequeBounceReasons,
  chequeDepositBatchItems,
  chequeDepositBatches,
  chequeOperations,
  chequeReturnCases,
  cheques,
  contracts,
  invoices,
  journalEntries,
  journalLines,
  leases,
  parties,
  properties,
  units,
} from '@bhd-r/db';

const propertyOwnerParties = alias(parties, 'property_owner_parties');
import {
  assertActiveLedgerAccounts,
  canManageAccounting,
  canReadAccounting,
  ensureAccountCodeMap,
  fail,
  postSourceDocumentInTx,
  type GlTx,
} from '@/lib/accounting-gl-neon';
import {
  channelFromMethod,
  postingChequeBounce,
  postingChequeCancelReceive,
  postingChequeCollect,
  postingChequeDeposit,
  postingChequePartialCollect,
  postingChequeReceive,
  postingSelectedAccounts,
  postingSplitAccounts,
  postingChequeRedeposit,
  postingIncomeReceived,
  postingPurchase,
  postingSale,
  type PostingDimensions,
  type SplitPostingItem,
} from '@/lib/accounting-posting';
import type { JournalLineInput } from '@/lib/accounting-gl';
import type { ChequeImportRow } from '@/lib/accounting-ops';
import { journalDocumentNumber } from '@/lib/accounting-document-number';
import { muscatToday } from '@/lib/contract-list-facets';
import { ownerPartyScope, withinViewerTenant } from '@/lib/portal-ops-data';
import {
  buildLeaseStatement,
  ledgerTermsOf,
  scheduleChequeNumber,
  withAlignedScheduleCheques,
} from '@/lib/tenant-ledger';
import {
  draftChequesFromLeaseTerms,
  draftChequesFromRenewalList,
  type ChequeSeedDraft,
  type ChequeSeedPurpose,
} from '@bhd-r/domain';

export type { ChequeImportRow };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

export type AccountingPropertyOption = {
  id: string;
  nameAr: string;
  nameEn: string;
  serial: string | null;
  place: string | null;
  ownerPartyId: string;
  ownerName: string;
};

export type AccountingUnitOption = {
  id: string;
  propertyId: string;
  code: string;
  nameAr: string;
  nameEn: string;
};

export type AccountingTenantOption = {
  partyId: string;
  name: string;
  propertyId: string;
  unitId: string | null;
};

/** Buildings, units, owners and current tenants for expense/income/journal pickers. */
export async function listAccountingDimensions(claims: SessionClaims): Promise<{
  properties: AccountingPropertyOption[];
  units: AccountingUnitOption[];
  tenants: AccountingTenantOption[];
}> {
  if (!canReadAccounting(claims)) fail('forbidden');
  const orgId = claims.organizationId!;
  const ownerPartyId = ownerPartyScope(claims);
  return withinViewerTenant(claims, async (tx) => {
    const propertyRows = await tx
      .select({
        id: properties.id,
        nameAr: properties.nameAr,
        nameEn: properties.nameEn,
        serialNumber: properties.serialNumber,
        ownerPartyId: properties.ownerPartyId,
        ownerName: parties.displayName,
        city: addresses.city,
        wilayat: addresses.wilayat,
      })
      .from(properties)
      .leftJoin(parties, eq(parties.id, properties.ownerPartyId))
      .leftJoin(addresses, eq(addresses.id, properties.addressId))
      .where(
        and(
          eq(properties.organizationId, orgId),
          ne(properties.status, 'archived'),
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
        ),
      )
      .orderBy(asc(properties.nameAr));
    const propertyIds = propertyRows.map((row) => row.id);
    const unitRows = propertyIds.length
      ? await tx
          .select({
            id: units.id,
            propertyId: units.propertyId,
            code: units.code,
            nameAr: units.nameAr,
            nameEn: units.nameEn,
          })
          .from(units)
          .where(
            and(
              eq(units.organizationId, orgId),
              inArray(units.propertyId, propertyIds),
              ne(units.status, 'archived'),
            ),
          )
          .orderBy(asc(units.code))
      : [];
    const tenantRows = propertyIds.length
      ? await tx
          .select({
            partyId: leases.tenantPartyId,
            name: parties.displayName,
            propertyId: units.propertyId,
            unitId: leases.unitId,
          })
          .from(leases)
          .innerJoin(units, eq(units.id, leases.unitId))
          .leftJoin(parties, eq(parties.id, leases.tenantPartyId))
          .where(
            and(
              eq(leases.organizationId, orgId),
              inArray(units.propertyId, propertyIds),
              inArray(leases.status, ['active', 'clearance_pending', 'cancel_requested']),
            ),
          )
          .orderBy(asc(parties.displayName))
      : [];
    return {
      properties: propertyRows.map((row) => ({
        id: row.id,
        nameAr: row.nameAr || row.nameEn || row.id,
        nameEn: row.nameEn || row.nameAr || row.id,
        serial: row.serialNumber,
        place: [row.city, row.wilayat].filter(Boolean).join(' · ') || null,
        ownerPartyId: row.ownerPartyId,
        ownerName: row.ownerName || '',
      })),
      units: unitRows.map((row) => ({
        id: row.id,
        propertyId: row.propertyId,
        code: row.code,
        nameAr: row.nameAr,
        nameEn: row.nameEn,
      })),
      tenants: tenantRows
        .filter((row) => row.partyId)
        .map((row) => ({
          partyId: row.partyId,
          name: row.name || row.partyId,
          propertyId: row.propertyId,
          unitId: row.unitId,
        })),
    };
  });
}

function dimsOf(input: {
  currency: string;
  propertyId?: string;
  unitId?: string;
  partyId?: string;
}): PostingDimensions {
  return {
    currency: input.currency,
    ...(input.propertyId ? { propertyId: input.propertyId } : {}),
    ...(input.unitId ? { unitId: input.unitId } : {}),
    ...(input.partyId ? { partyId: input.partyId } : {}),
  };
}

export type OpsEntryKind = 'income' | 'purchase' | 'sale';

/** Post income, purchase or sale as a balanced source journal with optional property/unit dims. */
export async function createOpsEntry(
  claims: SessionClaims,
  input: {
    kind: OpsEntryKind;
    description: string;
    amountMinor: string;
    currency?: string;
    occurredOn: string;
    method?: string;
    propertyId?: string;
    unitId?: string;
    partyId?: string;
    documentNumber?: string;
    debitAccountId?: string;
    creditAccountId?: string;
    lines?: SplitPostingItem[];
  },
) {
  if (!canManageAccounting(claims)) fail('forbidden');
  if (!ISO_DATE.test(input.occurredOn)) fail('invalid_date');
  const splitItems = (input.lines ?? []).filter(
    (line) => line.accountId?.trim() && /^[1-9]\d*$/.test(line.amountMinor),
  );
  if (splitItems.length > 20) fail('invalid_input');
  const amountMinor = splitItems.length
    ? splitItems.reduce((sum, line) => sum + BigInt(line.amountMinor), 0n).toString()
    : input.amountMinor;
  const description = (
    input.description.trim() ||
    splitItems.map((line) => line.memo?.trim()).filter(Boolean).join('، ')
  ).slice(0, 500);
  if (!/^[1-9]\d*$/.test(amountMinor)) fail('invalid_amount');
  if (description.trim().length < 2) fail('invalid_input');
  if (input.propertyId && !UUID.test(input.propertyId)) fail('invalid_input');
  if (input.unitId && !UUID.test(input.unitId)) fail('invalid_input');
  const currency = (input.currency || 'OMR') as CurrencyCode;
  const channel = channelFromMethod(input.method);
  const orgId = claims.organizationId!;
  const sourceId = randomUUID();
  const memo = description.trim().slice(0, 500);
  const dims = dimsOf({
    currency,
    ...(input.propertyId ? { propertyId: input.propertyId } : {}),
    ...(input.unitId ? { unitId: input.unitId } : {}),
    ...(input.partyId ? { partyId: input.partyId } : {}),
  });

  return withinViewerTenant(claims, async (tx) => {
    if (input.propertyId) {
      const ok = await tx.query.properties.findFirst({
        where: and(eq(properties.id, input.propertyId), eq(properties.organizationId, orgId)),
        columns: { id: true },
      });
      if (!ok) fail('invalid_input');
    }
    if (input.unitId) {
      const ok = await tx.query.units.findFirst({
        where: and(eq(units.id, input.unitId), eq(units.organizationId, orgId)),
        columns: { id: true, propertyId: true },
      });
      if (!ok) fail('invalid_input');
      if (input.propertyId && ok.propertyId !== input.propertyId) fail('invalid_input');
    }
    const map = await ensureAccountCodeMap(tx, orgId);
    const debitAccountId = input.debitAccountId?.trim();
    const creditAccountId = input.creditAccountId?.trim();
    let lines;
    if (splitItems.length) {
      const counterpart =
        input.kind === 'purchase' ? creditAccountId : debitAccountId;
      if (!counterpart) fail('invalid_accounts');
      await assertActiveLedgerAccounts(tx, orgId, [
        counterpart,
        ...splitItems.map((line) => line.accountId),
      ]);
      lines = postingSplitAccounts(
        splitItems,
        counterpart,
        input.kind === 'purchase' ? 'debit' : 'credit',
        dims,
        memo,
      );
    } else if (debitAccountId || creditAccountId) {
      if (!debitAccountId || !creditAccountId) fail('invalid_accounts');
      await assertActiveLedgerAccounts(tx, orgId, [debitAccountId, creditAccountId]);
      lines = postingSelectedAccounts(
        debitAccountId,
        creditAccountId,
        amountMinor,
        dims,
        memo,
      );
    } else {
      lines =
        input.kind === 'income'
          ? postingIncomeReceived(map, amountMinor, dims, channel, '4300', memo)
          : input.kind === 'purchase'
            ? postingPurchase(
                map,
                amountMinor,
                dims,
                input.method === 'payable' ? 'payable' : channel,
                memo,
              )
            : postingSale(
                map,
                amountMinor,
                dims,
                input.method === 'receivable' ? 'receivable' : channel,
                memo,
              );
    }
    const label =
      input.kind === 'income' ? 'دخل' : input.kind === 'purchase' ? 'مشتريات' : 'مبيعات';
    const journal = await postSourceDocumentInTx(tx, {
      organizationId: orgId,
      actorUserId: claims.sub,
      occurredOn: input.occurredOn,
      description: `${label}: ${memo}`.slice(0, 500),
      ...(input.documentNumber ? { documentNumber: input.documentNumber } : {}),
      sourceType: `ops_${input.kind}`,
      sourceId,
      lines,
    });
    return { journal, sourceId, kind: input.kind };
  });
}

export type ChequeRegisterStatus =
  | 'pending'
  | 'in_hand'
  | 'under_collection'
  | 'cleared'
  | 'bounced'
  | 'cancelled'
  | 'on_hold';

export type ChequeOperationName =
  | 'receive'
  | 'deposit'
  | 'collect'
  | 'bounce'
  | 'redeposit'
  | 'cancel'
  | 'postpone'
  | 'undo'
  | 'hold'
  | 'release_hold'
  | 'replace'
  | 'partial_collect'
  | 'follow_up';

export type ChequeOperationSummary = {
  id: string;
  operation: ChequeOperationName;
  fromStatus: string | null;
  toStatus: string | null;
  occurredOn: string;
  notes: string | null;
  bounceReason: string | null;
  journalEntryId: string | null;
  createdAt: string;
};

export type AccountingChequeRow = {
  id: string;
  chequeNumber: string;
  bankName: string;
  amountMinor: string;
  collectedMinor?: string | null;
  paidMinor: string;
  currency: string;
  dueOn: string;
  reviewStatus: ChequeRegisterStatus | string;
  bounceReason: string | null;
  receivedOn: string | null;
  depositedOn: string | null;
  clearedOn: string | null;
  holdUntil?: string | null;
  custodyLocation?: string | null;
  internalRef?: string | null;
  purpose?: string | null;
  replacesChequeId?: string | null;
  replacedByChequeId?: string | null;
  depositBatchId?: string | null;
  /** Ledger line status from the same builder as tenant invoices. */
  lineStatus: string;
  kind: string;
  /** Ledger / rent-document line key (`rent-3`, `cheque-…`) for receipt & invoice links. */
  lineKey: string | null;
  leaseId: string | null;
  tenantName: string | null;
  propertyName: string | null;
  unitCode: string | null;
  /** Property owner / landlord display name for register filters. */
  ownerName: string | null;
  operations: ChequeOperationSummary[];
  /** Booking reservation when the tenant uploaded this cheque for receipt match. */
  reservationId?: string | null;
  /** Instruction key (`rent-1`, `deposit-1`) while awaiting accountant receipt. */
  submissionKey?: string | null;
  /** True when the tenant uploaded an image and the row waits for receipt approval. */
  awaitingTenantUpload?: boolean;
  journalReference?: string | null;
  documentNumber?: string | null;
};

export type ChequeBounceReasonRow = {
  code: string;
  labelAr: string;
  labelEn: string;
};

export type ChequeCmsAlert = {
  id: string;
  severity: 'urgent' | 'warn' | 'info';
  code: string;
  labelAr: string;
  labelEn: string;
  count: number;
  amountMinor: string;
};

export type AccountingChequesSummary = {
  arrearsMinor: string;
  expectedMinor: string;
  overdueCount: number;
  upcomingCount: number;
  paidCount: number;
  paidMinor: string;
  remainingCount: number;
  remainingMinor: string;
  pastCount: number;
  depositCount: number;
  depositMinor: string;
  currency: string;
  windows: {
    today: { amountMinor: string; count: number };
    week: { amountMinor: string; count: number };
    month: { amountMinor: string; count: number };
    year: { amountMinor: string; count: number };
  };
};

export type AccountingChequeLeaseOption = {
  id: string;
  label: string;
  currency: string;
};

export type AccountingChequesPayload = {
  cheques: AccountingChequeRow[];
  /** Schedule rows awaiting accountant receipt confirmation — not yet on the live register. */
  awaitingReceipt?: AccountingChequeRow[];
  summary: AccountingChequesSummary;
  bounceReasons?: ChequeBounceReasonRow[];
  alerts?: ChequeCmsAlert[];
  /** Active leases for manual cheque entry. */
  leaseOptions?: AccountingChequeLeaseOption[];
};

const REGISTER_STATUSES = [
  'pending',
  'in_hand',
  'under_collection',
  'cleared',
  'bounced',
  'cancelled',
  'on_hold',
] as const;

const CHEQUE_OPERATIONS = [
  'receive',
  'deposit',
  'collect',
  'bounce',
  'redeposit',
  'cancel',
  'postpone',
  'undo',
  'hold',
  'release_hold',
  'replace',
  'partial_collect',
  'follow_up',
] as const;

function isRegisterStatus(value: string): value is ChequeRegisterStatus {
  return (REGISTER_STATUSES as readonly string[]).includes(value);
}

function isChequeOperation(value: string): value is ChequeOperationName {
  return (CHEQUE_OPERATIONS as readonly string[]).includes(value);
}

/** Map legacy free-lifecycle values onto the PDC register model. */
export function normalizeChequeRegisterStatus(raw: string | null | undefined): ChequeRegisterStatus {
  const value = (raw ?? '').trim();
  if (isRegisterStatus(value)) return value;
  // Awaiting accountant receipt confirmation — keep pending until accepted.
  if (value === 'pending') return 'pending';
  if (value === 'accepted' || value === 'postponed') return 'in_hand';
  if (value === 'deposited') return 'under_collection';
  if (value === 'insufficient_funds') return 'bounced';
  if (value === 'partially_cleared') return 'cleared';
  if (value === 'rejected') return 'cancelled';
  if (value === 'on_hold') return 'on_hold';
  if (value === 'cleared' || value === 'bounced' || value === 'cancelled') return value;
  return 'in_hand';
}

function reviewStatusFromLine(chequeStatus: string | null, lineStatus: string): ChequeRegisterStatus {
  if (chequeStatus) return normalizeChequeRegisterStatus(chequeStatus);
  if (lineStatus === 'paid' || lineStatus === 'partially_paid') return 'cleared';
  if (lineStatus === 'bounced') return 'bounced';
  if (lineStatus === 'stopped') return 'cancelled';
  if (lineStatus === 'collecting') return 'under_collection';
  return 'in_hand';
}

function receiveCreditCode(chequeNumber: string): '1200' | '4000' | '2100' {
  if (/-DEP-/i.test(chequeNumber)) return '2100';
  return '1200';
}

function parsePrevDueNote(notes: string | null | undefined): string | null {
  const match = (notes ?? '').match(/prev_due=(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
}

function postponeNotes(prevDue: string, userNotes?: string): string {
  const base = `prev_due=${prevDue}`;
  const extra = userNotes?.trim();
  return extra ? `${base}\n${extra}`.slice(0, 2000) : base;
}

/**
 * Pull rent/VAT schedule rows from signed / active lease contracts into `cheques`
 * when they are not already registered (idempotent by org + cheque number).
 * Rows without a physical cheque number get a stable `SCH-…` placeholder so the
 * register matches tenant invoices.
 */
function internalRefForCheque(
  purpose: ChequeSeedPurpose,
  dueOn: string,
  chequeNumber: string,
): string {
  const year = dueOn.slice(0, 4) || '0000';
  const tag =
    purpose === 'vat'
      ? 'VAT'
      : purpose === 'deposit'
        ? 'DEP'
        : purpose === 'maintenance'
          ? 'MNT'
          : purpose === 'renewal'
            ? 'RNW'
            : purpose === 'manual'
              ? 'MAN'
              : 'CHQ';
  const num = chequeNumber.replace(/[^a-zA-Z0-9]/g, '').slice(-10).toUpperCase() || 'X';
  return `${tag}-${year}-${num}`.slice(0, 40);
}

async function insertChequeSeedDrafts(
  tx: GlTx,
  input: {
    organizationId: string;
    leaseId: string;
    tenantPartyId: string;
    currency: string;
    drafts: ChequeSeedDraft[];
  },
): Promise<number> {
  if (!input.drafts.length) return 0;
  const values = input.drafts.map((row) => ({
    organizationId: input.organizationId,
    leaseId: input.leaseId,
    ownerPartyId: input.tenantPartyId,
    bankName: row.bankName.slice(0, 160) || '—',
    chequeNumber: row.chequeNumber.slice(0, 80),
    amountMinor: BigInt(row.amountMinor),
    currency: input.currency || 'OMR',
    dueOn: row.dueOn,
    reviewStatus: 'pending' as const,
    receivedOn: null,
    purpose: row.purpose,
    // Unique per org: include cheque number so bulk seed never collides.
    internalRef: internalRefForCheque(row.purpose, row.dueOn, row.chequeNumber),
    custodyLocation: 'vault',
  }));
  await tx.insert(cheques).values(values).onConflictDoNothing();
  return values.length;
}

const RESERVATION_CHEQUE_KEY_PREFIX = 'rk:';

function reservationChequeKeyNote(key: string): string {
  return `${RESERVATION_CHEQUE_KEY_PREFIX}${key.trim().slice(0, 36)}`;
}

function parseReservationChequeKeyNote(notes: string | null | undefined): string | null {
  const value = (notes ?? '').trim();
  if (!value.startsWith(RESERVATION_CHEQUE_KEY_PREFIX)) return null;
  const key = value.slice(RESERVATION_CHEQUE_KEY_PREFIX.length).trim();
  return key || null;
}

function purposeFromInstructionKind(
  kind: 'rent' | 'vat' | 'deposit' | string,
): ChequeSeedPurpose {
  if (kind === 'vat') return 'vat';
  if (kind === 'deposit') return 'deposit';
  return 'rent';
}

/**
 * After the tenant uploads a cheque image on the booking journey, attach the
 * real number/bank to the pending register row (or insert one) so accountants
 * see it immediately under awaiting-receipt — still `pending` until receive.
 */
export async function upsertChequeRegisterFromReservationSubmissionInTx(
  tx: GlTx,
  input: {
    organizationId: string;
    reservationId: string;
    contractId?: string | null;
    instruction: {
      key: string;
      kind: 'rent' | 'vat' | 'deposit';
      dueOn: string | null;
      amountMinor: number;
      currency: string;
      suggestedChequeNumber?: string | null;
    };
    submission: {
      bankName: string;
      chequeNumber: string;
    };
  },
): Promise<{ chequeId: string } | null> {
  const purpose = purposeFromInstructionKind(input.instruction.kind);
  const dueOn = (input.instruction.dueOn ?? '').trim();
  const amountMinor = BigInt(Math.max(0, Math.trunc(input.instruction.amountMinor)));
  const chequeNumber = input.submission.chequeNumber.trim().slice(0, 80);
  const bankName = (input.submission.bankName.trim() || '—').slice(0, 160);
  if (!chequeNumber || !dueOn || amountMinor <= 0n) return null;

  let lease =
    input.contractId
      ? (
          await tx
            .select({
              id: leases.id,
              tenantPartyId: leases.tenantPartyId,
              currency: leases.currency,
            })
            .from(leases)
            .where(
              and(
                eq(leases.organizationId, input.organizationId),
                eq(leases.contractId, input.contractId),
              ),
            )
            .limit(1)
        )[0]
      : undefined;

  if (!lease) {
    const viaCheque = await tx
      .select({
        leaseId: cheques.leaseId,
        tenantPartyId: cheques.ownerPartyId,
        currency: cheques.currency,
      })
      .from(cheques)
      .where(
        and(
          eq(cheques.organizationId, input.organizationId),
          eq(cheques.reservationId, input.reservationId),
        ),
      )
      .limit(1);
    if (viaCheque[0]?.leaseId) {
      lease = {
        id: viaCheque[0].leaseId,
        tenantPartyId: viaCheque[0].tenantPartyId,
        currency: viaCheque[0].currency,
      };
    }
  }
  if (!lease) return null;

  const candidates = await tx
    .select({
      id: cheques.id,
      chequeNumber: cheques.chequeNumber,
      reviewStatus: cheques.reviewStatus,
      amountMinor: cheques.amountMinor,
      dueOn: cheques.dueOn,
      purpose: cheques.purpose,
      reviewNotes: cheques.reviewNotes,
    })
    .from(cheques)
    .where(
      and(eq(cheques.organizationId, input.organizationId), eq(cheques.leaseId, lease.id)),
    )
    .limit(400);

  const keyNote = reservationChequeKeyNote(input.instruction.key);
  const suggested = input.instruction.suggestedChequeNumber?.trim().toLowerCase() ?? '';
  const numberLower = chequeNumber.toLowerCase();

  let match =
    candidates.find((row) => parseReservationChequeKeyNote(row.reviewNotes) === input.instruction.key) ??
    candidates.find(
      (row) =>
        normalizeChequeRegisterStatus(row.reviewStatus) === 'pending' &&
        String(row.dueOn) === dueOn &&
        row.amountMinor === amountMinor &&
        (row.purpose ?? purpose) === purpose,
    ) ??
    candidates.find((row) => row.chequeNumber.toLowerCase() === numberLower) ??
    (suggested
      ? candidates.find((row) => row.chequeNumber.toLowerCase() === suggested)
      : undefined) ??
    candidates.find(
      (row) =>
        normalizeChequeRegisterStatus(row.reviewStatus) === 'pending' &&
        String(row.dueOn) === dueOn &&
        row.amountMinor === amountMinor,
    );

  if (match) {
    const status = normalizeChequeRegisterStatus(match.reviewStatus);
    if (status !== 'pending' && status !== 'in_hand') {
      return { chequeId: match.id };
    }
    const patch: {
      bankName: string;
      reservationId: string;
      reviewNotes: string;
      purpose: string;
      updatedAt: Date;
      chequeNumber?: string;
    } = {
      bankName,
      reservationId: input.reservationId,
      reviewNotes: keyNote,
      purpose,
      updatedAt: new Date(),
    };
    if (match.chequeNumber.toLowerCase() !== numberLower) {
      const clash = await tx
        .select({ id: cheques.id })
        .from(cheques)
        .where(
          and(
            eq(cheques.organizationId, input.organizationId),
            sql`lower(${cheques.chequeNumber}) = ${numberLower}`,
            ne(cheques.id, match.id),
          ),
        )
        .limit(1);
      if (!clash[0]) patch.chequeNumber = chequeNumber;
    }
    await tx.update(cheques).set(patch).where(eq(cheques.id, match.id));
    return { chequeId: match.id };
  }

  const taken = new Set(
    (
      await tx
        .select({ chequeNumber: cheques.chequeNumber })
        .from(cheques)
        .where(eq(cheques.organizationId, input.organizationId))
    ).map((row) => row.chequeNumber.toLowerCase()),
  );
  let insertNumber = chequeNumber;
  if (taken.has(insertNumber.toLowerCase())) {
    insertNumber = `${chequeNumber}-${input.instruction.key}`.slice(0, 80);
  }
  const id = randomUUID();
  await tx.insert(cheques).values({
    id,
    organizationId: input.organizationId,
    reservationId: input.reservationId,
    leaseId: lease.id,
    ownerPartyId: lease.tenantPartyId,
    bankName,
    chequeNumber: insertNumber,
    amountMinor,
    currency: (input.instruction.currency || lease.currency || 'OMR').slice(0, 3),
    dueOn,
    reviewStatus: 'pending',
    purpose,
    internalRef: internalRefForCheque(purpose, dueOn, insertNumber),
    custodyLocation: 'vault',
    reviewNotes: keyNote,
  });
  return { chequeId: id };
}

/** Promote a pending reservation cheque onto the live register (`in_hand`). */
export async function promoteReservationChequeReceiptInTx(
  tx: GlTx,
  claims: SessionClaims,
  input: {
    organizationId: string;
    reservationId: string;
    contractId?: string | null;
    instruction: {
      key: string;
      kind: 'rent' | 'vat' | 'deposit';
      dueOn: string | null;
      amountMinor: number;
      currency: string;
      suggestedChequeNumber?: string | null;
    };
    submission: {
      bankName: string;
      chequeNumber: string;
    };
    receivedOn: string;
  },
): Promise<{ chequeId: string } | null> {
  const upserted = await upsertChequeRegisterFromReservationSubmissionInTx(tx, {
    organizationId: input.organizationId,
    reservationId: input.reservationId,
    ...(input.contractId !== undefined ? { contractId: input.contractId } : {}),
    instruction: input.instruction,
    submission: input.submission,
  });
  if (!upserted) return null;
  const row = await tx
    .select({
      id: cheques.id,
      reviewStatus: cheques.reviewStatus,
      chequeNumber: cheques.chequeNumber,
    })
    .from(cheques)
    .where(eq(cheques.id, upserted.chequeId))
    .limit(1);
  if (!row[0]) return null;
  const status = normalizeChequeRegisterStatus(row[0].reviewStatus);
  if (status === 'in_hand' || status === 'under_collection' || status === 'cleared') {
    await tx
      .update(cheques)
      .set({
        reviewNotes: null,
        reservationId: input.reservationId,
        updatedAt: new Date(),
      })
      .where(eq(cheques.id, row[0].id));
    return { chequeId: row[0].id };
  }
  if (status !== 'pending') return { chequeId: row[0].id };

  try {
    await applyChequeOperationInTx(tx, claims, row[0].id, 'receive', {
      occurredOn: input.receivedOn,
      notes: `reservation:${input.instruction.key}`,
    });
  } catch {
    // Fall back to a status-only promote when GL posting is unavailable.
    await tx
      .update(cheques)
      .set({
        reviewStatus: 'in_hand',
        receivedOn: input.receivedOn,
        reviewedByUserId: claims.sub,
        reviewedAt: new Date(),
        reviewNotes: null,
        reservationId: input.reservationId,
        updatedAt: new Date(),
      })
      .where(eq(cheques.id, row[0].id));
  }
  await tx
    .update(cheques)
    .set({ reviewNotes: null, updatedAt: new Date() })
    .where(eq(cheques.id, row[0].id));
  return { chequeId: row[0].id };
}

/** Seed / backfill register rows from a lease's active contract terms. */
export async function syncLeaseChequesFromTermsInTx(
  tx: GlTx,
  input: {
    organizationId: string;
    leaseId: string;
    tenantPartyId: string;
    currency: string;
    leaseTerms: unknown;
    taken?: Set<string>;
    uniquifyTag?: string;
    defaultBank?: string | null;
  },
): Promise<number> {
  const taken =
    input.taken ??
    new Set(
      (
        await tx
          .select({ chequeNumber: cheques.chequeNumber })
          .from(cheques)
          .where(eq(cheques.organizationId, input.organizationId))
      ).map((row) => row.chequeNumber.toLowerCase()),
    );
  const drafts = draftChequesFromLeaseTerms({
    leaseId: input.leaseId,
    leaseTerms: input.leaseTerms,
    ...(input.defaultBank !== undefined ? { defaultBank: input.defaultBank } : {}),
    ...(input.uniquifyTag !== undefined ? { uniquifyTag: input.uniquifyTag } : {}),
    onCollision: 'skip',
    taken,
  });
  return insertChequeSeedDrafts(tx, {
    organizationId: input.organizationId,
    leaseId: input.leaseId,
    tenantPartyId: input.tenantPartyId,
    currency: input.currency,
    drafts,
  });
}

/** Seed register rows from a renewal addendum snapshot (`cheques[]` and/or leaseTerms). */
export async function syncLeaseChequesFromRenewalSnapshotInTx(
  tx: GlTx,
  input: {
    organizationId: string;
    leaseId: string;
    tenantPartyId: string;
    currency: string;
    snapshot: Record<string, unknown>;
    taken?: Set<string>;
  },
): Promise<number> {
  const taken =
    input.taken ??
    new Set(
      (
        await tx
          .select({ chequeNumber: cheques.chequeNumber })
          .from(cheques)
          .where(eq(cheques.organizationId, input.organizationId))
      ).map((row) => row.chequeNumber.toLowerCase()),
    );
  const leaseExisting = await tx
    .select({
      dueOn: cheques.dueOn,
      amountMinor: cheques.amountMinor,
      purpose: cheques.purpose,
    })
    .from(cheques)
    .where(
      and(eq(cheques.organizationId, input.organizationId), eq(cheques.leaseId, input.leaseId)),
    );
  const fingerprints = new Set(
    leaseExisting
      .filter((row) => row.purpose === 'renewal' || !row.purpose)
      .map((row) => `${String(row.dueOn)}|${row.amountMinor.toString()}`),
  );
  const defaultBank =
    (typeof input.snapshot.chequeBankName === 'string' && input.snapshot.chequeBankName) ||
    null;
  const list = Array.isArray(input.snapshot.cheques)
    ? (input.snapshot.cheques as Array<{
        chequeNumber?: string | null;
        bankName?: string | null;
        dueOn?: string | null;
        amount?: { amountMinor?: string | null } | null;
        amountMinor?: string | number | null;
      }>)
    : [];
  let drafts = draftChequesFromRenewalList({
    leaseId: input.leaseId,
    cheques: list,
    defaultBank,
    taken,
    existingFingerprints: fingerprints,
  });
  if (!drafts.length && input.snapshot.leaseTerms) {
    drafts = draftChequesFromLeaseTerms({
      leaseId: input.leaseId,
      leaseTerms: input.snapshot.leaseTerms,
      defaultBank,
      uniquifyTag: 'RNW',
      onCollision: 'uniquify',
      taken,
    })
      .filter((row) => {
        const key = `${row.dueOn}|${row.amountMinor}`;
        if (fingerprints.has(key)) return false;
        fingerprints.add(key);
        return true;
      })
      .map((row) => ({ ...row, purpose: 'renewal' as const }));
  }
  return insertChequeSeedDrafts(tx, {
    organizationId: input.organizationId,
    leaseId: input.leaseId,
    tenantPartyId: input.tenantPartyId,
    currency: input.currency,
    drafts,
  });
}

async function ensureChequesFromApprovedLeases(
  tx: GlTx,
  orgId: string,
  ownerPartyId: string | null,
): Promise<number> {
  const leaseRows = await tx
    .select({
      leaseId: leases.id,
      tenantPartyId: leases.tenantPartyId,
      currency: leases.currency,
      leaseTerms: sql<unknown>`${contracts.payloadSnapshot}->'leaseTerms'`,
      renewalPendingContractId: leases.renewalPendingContractId,
    })
    .from(leases)
    .innerJoin(contracts, eq(contracts.id, leases.contractId))
    .innerJoin(units, eq(units.id, leases.unitId))
    .innerJoin(properties, eq(properties.id, units.propertyId))
    .where(
      and(
        eq(leases.organizationId, orgId),
        or(
          eq(contracts.status, 'signed'),
          inArray(leases.status, ['active', 'clearance_pending', 'ended', 'cancel_requested']),
        ),
        ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
      ),
    )
    .limit(500);

  if (!leaseRows.length) return 0;

  const existing = await tx
    .select({ chequeNumber: cheques.chequeNumber })
    .from(cheques)
    .where(eq(cheques.organizationId, orgId));
  const seen = new Set(existing.map((row) => row.chequeNumber.toLowerCase()));
  let inserted = 0;

  const pendingIds = [
    ...new Set(
      leaseRows
        .map((row) => row.renewalPendingContractId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const renewalById = new Map<string, Record<string, unknown>>();
  if (pendingIds.length) {
    const renewalRows = await tx
      .select({
        id: contracts.id,
        payloadSnapshot: contracts.payloadSnapshot,
        status: contracts.status,
      })
      .from(contracts)
      .where(
        and(
          eq(contracts.organizationId, orgId),
          inArray(contracts.id, pendingIds),
          eq(contracts.kind, 'renewal'),
          eq(contracts.status, 'signed'),
        ),
      );
    for (const row of renewalRows) {
      renewalById.set(
        row.id,
        row.payloadSnapshot && typeof row.payloadSnapshot === 'object'
          ? (row.payloadSnapshot as Record<string, unknown>)
          : {},
      );
    }
  }

  for (const lease of leaseRows) {
    inserted += await syncLeaseChequesFromTermsInTx(tx, {
      organizationId: orgId,
      leaseId: lease.leaseId,
      tenantPartyId: lease.tenantPartyId,
      currency: lease.currency || 'OMR',
      leaseTerms: lease.leaseTerms,
      taken: seen,
      uniquifyTag: 'L',
    });
    const pendingId = lease.renewalPendingContractId;
    if (pendingId && renewalById.has(pendingId)) {
      inserted += await syncLeaseChequesFromRenewalSnapshotInTx(tx, {
        organizationId: orgId,
        leaseId: lease.leaseId,
        tenantPartyId: lease.tenantPartyId,
        currency: lease.currency || 'OMR',
        snapshot: renewalById.get(pendingId)!,
        taken: seen,
      });
    }
  }

  return inserted;
}

/**
 * Tenant collection register: same lease schedule / arrears logic as tenant invoices,
 * merged with cheque review status and property labels.
 */
export async function listAccountingCheques(
  claims: SessionClaims,
): Promise<AccountingChequesPayload> {
  if (!canReadAccounting(claims)) fail('forbidden');
  const orgId = claims.organizationId!;
  const ownerPartyId = ownerPartyScope(claims);
  return withinViewerTenant(claims, async (tx) => {
    // Isolate seed failures so a unique/constraint error cannot abort the whole register GET.
    await tx.execute(sql`SAVEPOINT cheque_cms_seed`);
    try {
      await ensureChequesFromApprovedLeases(tx, orgId, ownerPartyId);
      await tx.execute(sql`RELEASE SAVEPOINT cheque_cms_seed`);
    } catch {
      await tx.execute(sql`ROLLBACK TO SAVEPOINT cheque_cms_seed`);
    }

    const leaseRows = await tx
      .select({
        leaseId: leases.id,
        tenantPartyId: leases.tenantPartyId,
        currency: leases.currency,
        tenantName: parties.displayName,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        propertyOwnerPartyId: properties.ownerPartyId,
        ownerName: propertyOwnerParties.displayName,
        leaseTerms: sql<unknown>`${contracts.payloadSnapshot}->'leaseTerms'`,
        contractAmountMinor: sql<
          string | null
        >`${contracts.payloadSnapshot}->'amount'->>'amountMinor'`,
      })
      .from(leases)
      .innerJoin(contracts, eq(contracts.id, leases.contractId))
      .innerJoin(units, eq(units.id, leases.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .leftJoin(parties, eq(parties.id, leases.tenantPartyId))
      .leftJoin(propertyOwnerParties, eq(propertyOwnerParties.id, properties.ownerPartyId))
      .where(
        and(
          eq(leases.organizationId, orgId),
          or(
            eq(contracts.status, 'signed'),
            inArray(leases.status, ['active', 'clearance_pending', 'ended', 'cancel_requested']),
          ),
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
        ),
      )
      .limit(500);

    const leaseIds = leaseRows.map((row) => row.leaseId);
    const [chequeRows, invoiceRows, orphanCheques, operationRows] = await Promise.all([
      leaseIds.length
        ? tx
            .select({
              id: cheques.id,
              leaseId: cheques.leaseId,
              chequeNumber: cheques.chequeNumber,
              bankName: cheques.bankName,
              amountMinor: cheques.amountMinor,
              collectedMinor: cheques.collectedMinor,
              dueOn: cheques.dueOn,
              reviewStatus: cheques.reviewStatus,
              bounceReason: cheques.bounceReason,
              receivedOn: cheques.receivedOn,
              depositedOn: cheques.depositedOn,
              clearedOn: cheques.clearedOn,
              holdUntil: cheques.holdUntil,
              custodyLocation: cheques.custodyLocation,
              internalRef: cheques.internalRef,
              purpose: cheques.purpose,
              replacesChequeId: cheques.replacesChequeId,
              replacedByChequeId: cheques.replacedByChequeId,
              depositBatchId: cheques.depositBatchId,
              reservationId: cheques.reservationId,
              reviewNotes: cheques.reviewNotes,
            })
            .from(cheques)
            .where(and(eq(cheques.organizationId, orgId), inArray(cheques.leaseId, leaseIds)))
            .limit(4000)
        : Promise.resolve([]),
      leaseIds.length
        ? tx
            .select({
              id: invoices.id,
              leaseId: invoices.leaseId,
              number: invoices.invoiceNumber,
              status: invoices.status,
              issuedOn: invoices.issuedOn,
              dueOn: invoices.dueOn,
              totalMinor: invoices.totalMinor,
              paidMinor: invoices.paidMinor,
              billingPeriodStart: invoices.billingPeriodStart,
            })
            .from(invoices)
            .where(
              and(
                eq(invoices.organizationId, orgId),
                inArray(invoices.leaseId, leaseIds),
                ne(invoices.status, 'draft'),
              ),
            )
            .limit(4000)
        : Promise.resolve([]),
      tx
        .select({
          id: cheques.id,
          chequeNumber: cheques.chequeNumber,
          bankName: cheques.bankName,
          amountMinor: cheques.amountMinor,
          collectedMinor: cheques.collectedMinor,
          currency: cheques.currency,
          dueOn: cheques.dueOn,
          reviewStatus: cheques.reviewStatus,
          bounceReason: cheques.bounceReason,
          receivedOn: cheques.receivedOn,
          depositedOn: cheques.depositedOn,
          clearedOn: cheques.clearedOn,
          holdUntil: cheques.holdUntil,
          custodyLocation: cheques.custodyLocation,
          internalRef: cheques.internalRef,
          purpose: cheques.purpose,
          replacesChequeId: cheques.replacesChequeId,
          replacedByChequeId: cheques.replacedByChequeId,
          depositBatchId: cheques.depositBatchId,
          leaseId: cheques.leaseId,
          reservationId: cheques.reservationId,
          reviewNotes: cheques.reviewNotes,
          tenantName: parties.displayName,
          propertyNameAr: properties.nameAr,
          propertyNameEn: properties.nameEn,
          unitCode: units.code,
          propertyOwnerPartyId: properties.ownerPartyId,
          ownerName: propertyOwnerParties.displayName,
        })
        .from(cheques)
        .leftJoin(parties, eq(parties.id, cheques.ownerPartyId))
        .leftJoin(leases, eq(leases.id, cheques.leaseId))
        .leftJoin(units, eq(units.id, leases.unitId))
        .leftJoin(properties, eq(properties.id, units.propertyId))
        .leftJoin(propertyOwnerParties, eq(propertyOwnerParties.id, properties.ownerPartyId))
        .where(eq(cheques.organizationId, orgId))
        .orderBy(asc(cheques.dueOn), desc(cheques.createdAt))
        .limit(2000),
      tx
        .select({
          id: chequeOperations.id,
          chequeId: chequeOperations.chequeId,
          operation: chequeOperations.operation,
          fromStatus: chequeOperations.fromStatus,
          toStatus: chequeOperations.toStatus,
          occurredOn: chequeOperations.occurredOn,
          notes: chequeOperations.notes,
          bounceReason: chequeOperations.bounceReason,
          journalEntryId: chequeOperations.journalEntryId,
          createdAt: chequeOperations.createdAt,
          undoneAt: chequeOperations.undoneAt,
        })
        .from(chequeOperations)
        .where(and(eq(chequeOperations.organizationId, orgId), isNull(chequeOperations.undoneAt)))
        .orderBy(desc(chequeOperations.createdAt))
        .limit(8000),
    ]);

    const opsByCheque = new Map<string, ChequeOperationSummary[]>();
    for (const op of operationRows) {
      const list = opsByCheque.get(op.chequeId) ?? [];
      if (list.length >= 5) continue;
      list.push({
        id: op.id,
        operation: op.operation as ChequeOperationName,
        fromStatus: op.fromStatus,
        toStatus: op.toStatus,
        occurredOn: String(op.occurredOn),
        notes: op.notes,
        bounceReason: op.bounceReason,
        journalEntryId: op.journalEntryId,
        createdAt: op.createdAt.toISOString(),
      });
      opsByCheque.set(op.chequeId, list);
    }

    const journalIds = [
      ...new Set(
        operationRows
          .map((op) => op.journalEntryId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const journalRows = journalIds.length
      ? await tx
          .select({
            id: journalEntries.id,
            reference: journalEntries.reference,
            documentNumber: journalEntries.documentNumber,
            description: journalEntries.description,
          })
          .from(journalEntries)
          .where(inArray(journalEntries.id, journalIds))
      : [];
    const journalById = new Map(
      journalRows.map((row) => [
        row.id,
        {
          reference: row.reference,
          documentNumber: journalDocumentNumber(row.documentNumber, row.description),
        },
      ]),
    );
    const chequeJournalOf = (chequeId: string | null | undefined, fallback: string) => {
      if (!chequeId) {
        return { journalReference: null as string | null, documentNumber: fallback };
      }
      for (const op of opsByCheque.get(chequeId) ?? []) {
        if (!op.journalEntryId) continue;
        const journal = journalById.get(op.journalEntryId);
        if (journal) {
          return {
            journalReference: journal.reference,
            documentNumber: journal.documentNumber ?? fallback,
          };
        }
      }
      return { journalReference: null as string | null, documentNumber: fallback };
    };

    const chequeMeta = new Map(
      chequeRows.map((row) => [
        row.id,
        {
          bounceReason: row.bounceReason,
          collectedMinor: row.collectedMinor?.toString() ?? null,
          receivedOn: row.receivedOn ? String(row.receivedOn) : null,
          depositedOn: row.depositedOn ? String(row.depositedOn) : null,
          clearedOn: row.clearedOn ? String(row.clearedOn) : null,
          holdUntil: row.holdUntil ? String(row.holdUntil) : null,
          custodyLocation: row.custodyLocation ?? null,
          internalRef: row.internalRef ?? null,
          purpose: row.purpose ?? null,
          replacesChequeId: row.replacesChequeId ?? null,
          replacedByChequeId: row.replacedByChequeId ?? null,
          depositBatchId: row.depositBatchId ?? null,
          reviewStatus: normalizeChequeRegisterStatus(row.reviewStatus),
          reservationId: row.reservationId ?? null,
          submissionKey: parseReservationChequeKeyNote(row.reviewNotes),
          awaitingTenantUpload: Boolean(parseReservationChequeKeyNote(row.reviewNotes)),
        },
      ]),
    );

    const today = muscatToday();
    const usedChequeIds = new Set<string>();
    const out: AccountingChequeRow[] = [];
    let arrears = 0n;
    let expected = 0n;
    let overdueCount = 0;
    let upcomingCount = 0;
    let paidCount = 0;
    let paidMinor = 0n;
    let remainingCount = 0;
    let remainingMinor = 0n;
    let pastCount = 0;
    let depositCount = 0;
    let depositMinor = 0n;
    let currency = 'OMR';

    for (const lease of leaseRows) {
      currency = lease.currency || currency;
      const parsed = ledgerTermsOf({ leaseTerms: lease.leaseTerms });
      const terms = parsed ? withAlignedScheduleCheques(parsed, lease.leaseId) : null;
      const statement = buildLeaseStatement({
        terms,
        contractAmountMinor: lease.contractAmountMinor,
        cheques: chequeRows
          .filter((cheque) => cheque.leaseId === lease.leaseId)
          .map((cheque) => ({
            id: cheque.id,
            chequeNumber: cheque.chequeNumber,
            bankName: cheque.bankName,
            amountMinor: cheque.amountMinor.toString(),
            collectedMinor: cheque.collectedMinor?.toString() ?? null,
            dueOn: String(cheque.dueOn),
            reviewStatus: normalizeChequeRegisterStatus(
              cheque.reviewStatus,
            ) as import('@/lib/tenant-ledger').LedgerChequeStatus,
          })),
        invoices: invoiceRows
          .filter((invoice) => invoice.leaseId === lease.leaseId)
          .map((invoice) => ({
            id: invoice.id,
            number: invoice.number,
            status: invoice.status,
            issuedOn: String(invoice.issuedOn),
            dueOn: String(invoice.dueOn),
            totalMinor: invoice.totalMinor.toString(),
            paidMinor: invoice.paidMinor.toString(),
            billingPeriodStart: invoice.billingPeriodStart
              ? String(invoice.billingPeriodStart)
              : null,
          })),
        today,
      });

      arrears += BigInt(statement.arrears.totalMinor || '0');
      for (const line of statement.lines) {
        // Include rent, VAT, deposit insurance, and standalone cheques.
        if (
          line.kind !== 'rent' &&
          line.kind !== 'vat' &&
          line.kind !== 'cheque' &&
          line.kind !== 'deposit'
        ) {
          continue;
        }
        // Skip non-cheque deposit payments (cash/transfer) — register tracks cheques only.
        if (line.kind === 'deposit' && !line.chequeNumber && !line.chequeId) continue;
        if (line.chequeId) usedChequeIds.add(line.chequeId);
        const amount = BigInt(line.amountMinor || '0');
        const paid = BigInt(line.paidMinor || '0');
        const open = amount > paid ? amount - paid : 0n;
        if (line.status === 'overdue' || line.status === 'bounced') {
          overdueCount += 1;
        } else if (
          open > 0n &&
          (line.status === 'upcoming' || line.status === 'due_soon' || line.status === 'due')
        ) {
          expected += open;
          upcomingCount += 1;
        }
        if (line.status === 'paid' || paid >= amount) {
          paidCount += 1;
          paidMinor += amount;
        } else if (open > 0n) {
          remainingCount += 1;
          remainingMinor += open;
        }
        if (line.dueOn < today) pastCount += 1;
        if (line.kind === 'deposit') {
          depositCount += 1;
          depositMinor += amount;
        }
        const meta = line.chequeId ? chequeMeta.get(line.chequeId) : undefined;
        const registerStatus = reviewStatusFromLine(line.chequeStatus, line.status);
        out.push({
          id: line.chequeId ?? `line:${lease.leaseId}:${line.key}`,
          chequeNumber: line.chequeNumber || '—',
          bankName: line.bankName || '—',
          amountMinor: line.amountMinor,
          collectedMinor: meta?.collectedMinor ?? null,
          paidMinor: line.paidMinor,
          currency: lease.currency || 'OMR',
          dueOn: line.dueOn,
          reviewStatus: registerStatus,
          bounceReason: meta?.bounceReason ?? null,
          receivedOn: meta?.receivedOn ?? null,
          depositedOn: meta?.depositedOn ?? null,
          clearedOn: meta?.clearedOn ?? null,
          holdUntil: meta?.holdUntil ?? null,
          custodyLocation: meta?.custodyLocation ?? null,
          internalRef: meta?.internalRef ?? null,
          purpose: meta?.purpose ?? null,
          replacesChequeId: meta?.replacesChequeId ?? null,
          replacedByChequeId: meta?.replacedByChequeId ?? null,
          depositBatchId: meta?.depositBatchId ?? null,
          lineStatus: line.status,
          kind: line.kind,
          lineKey: line.key,
          leaseId: lease.leaseId,
          tenantName: lease.tenantName,
          propertyName: lease.propertyNameAr || lease.propertyNameEn || null,
          unitCode: lease.unitCode,
          ownerName: lease.ownerName ?? null,
          operations: line.chequeId ? (opsByCheque.get(line.chequeId) ?? []) : [],
          reservationId: meta?.reservationId ?? null,
          submissionKey: meta?.submissionKey ?? null,
          awaitingTenantUpload: meta?.awaitingTenantUpload ?? false,
          ...chequeJournalOf(line.chequeId, line.chequeNumber || '—'),
        });
      }
    }

    for (const row of orphanCheques) {
      if (usedChequeIds.has(row.id)) continue;
      if (ownerPartyId && row.propertyOwnerPartyId && row.propertyOwnerPartyId !== ownerPartyId) {
        continue;
      }
      const dueOn = String(row.dueOn);
      const registerStatus = normalizeChequeRegisterStatus(row.reviewStatus);
      const closed = registerStatus === 'cleared' || registerStatus === 'cancelled';
      const awaiting = registerStatus === 'pending';
      const paidAmount = !awaiting && registerStatus === 'cleared' ? row.amountMinor : 0n;
      let lineStatus = awaiting ? 'pending' : 'upcoming';
      if (registerStatus === 'cleared') lineStatus = 'paid';
      else if (registerStatus === 'bounced') lineStatus = 'bounced';
      else if (registerStatus === 'cancelled') lineStatus = 'stopped';
      else if (registerStatus === 'under_collection') lineStatus = 'collecting';
      else if (!awaiting && dueOn < today) lineStatus = 'overdue';
      else if (!awaiting && dueOn <= today) lineStatus = 'due_soon';
      if (!awaiting) {
        if (lineStatus === 'overdue' || lineStatus === 'bounced') overdueCount += 1;
        else if (!closed && dueOn >= today) {
          expected += row.amountMinor;
          upcomingCount += 1;
        }
        if (closed && registerStatus === 'cleared') {
          paidCount += 1;
          paidMinor += paidAmount > 0n ? paidAmount : row.amountMinor;
        } else if (!closed) {
          remainingCount += 1;
          remainingMinor += row.amountMinor - paidAmount;
        }
        if (dueOn < today) pastCount += 1;
      }
      const submissionKey = parseReservationChequeKeyNote(row.reviewNotes);
      out.push({
        id: row.id,
        chequeNumber: row.chequeNumber,
        bankName: row.bankName,
        amountMinor: row.amountMinor.toString(),
        collectedMinor: row.collectedMinor?.toString() ?? null,
        paidMinor: paidAmount.toString(),
        currency: row.currency,
        dueOn,
        reviewStatus: registerStatus,
        bounceReason: row.bounceReason,
        receivedOn: row.receivedOn ? String(row.receivedOn) : null,
        depositedOn: row.depositedOn ? String(row.depositedOn) : null,
        clearedOn: row.clearedOn ? String(row.clearedOn) : null,
        holdUntil: row.holdUntil ? String(row.holdUntil) : null,
        custodyLocation: row.custodyLocation ?? null,
        internalRef: row.internalRef ?? null,
        purpose: row.purpose ?? null,
        replacesChequeId: row.replacesChequeId ?? null,
        replacedByChequeId: row.replacedByChequeId ?? null,
        depositBatchId: row.depositBatchId ?? null,
        lineStatus,
        kind: 'cheque',
        lineKey: row.leaseId ? `cheque-${row.id}` : null,
        leaseId: row.leaseId,
        tenantName: row.tenantName,
        propertyName: row.propertyNameAr || row.propertyNameEn || null,
        unitCode: row.unitCode,
        ownerName: row.ownerName ?? null,
        operations: opsByCheque.get(row.id) ?? [],
        reservationId: row.reservationId ?? null,
        submissionKey,
        awaitingTenantUpload: Boolean(submissionKey),
        ...chequeJournalOf(row.id, row.chequeNumber),
      });
    }

    out.sort(
      (a, b) => a.dueOn.localeCompare(b.dueOn) || a.chequeNumber.localeCompare(b.chequeNumber),
    );

    const weekEnd = plusIsoDays(today, 7);
    const monthStart = `${today.slice(0, 7)}-01`;
    const monthEnd = plusIsoDays(
      `${today.slice(0, 7)}-${new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate().toString().padStart(2, '0')}`,
      0,
    );
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const yearEnd = `${today.slice(0, 4)}-12-31`;
    const bucket = (match: (dueOn: string) => boolean) => {
      let amount = 0n;
      let count = 0;
      for (const row of out) {
        if (!openCheque(row) || !match(row.dueOn)) continue;
        const left = BigInt(row.amountMinor) - BigInt(row.paidMinor || '0');
        if (left <= 0n) continue;
        amount += left;
        count += 1;
      }
      return { amountMinor: amount.toString(), count };
    };

    // Only tenant-uploaded pending rows wait in the accountant receipt queue.
    const awaitingReceipt = out
      .filter(
        (row) =>
          normalizeChequeRegisterStatus(row.reviewStatus) === 'pending' &&
          Boolean(row.awaitingTenantUpload),
      )
      .slice(0, 500);
    const live = out
      .filter((row) => normalizeChequeRegisterStatus(row.reviewStatus) !== 'pending')
      .slice(0, 4000);

    let reasonRows: Array<{ code: string; labelAr: string; labelEn: string }> = [];
    try {
      reasonRows = await tx
        .select({
          code: chequeBounceReasons.code,
          labelAr: chequeBounceReasons.labelAr,
          labelEn: chequeBounceReasons.labelEn,
        })
        .from(chequeBounceReasons)
        .where(
          and(
            eq(chequeBounceReasons.active, true),
            or(
              isNull(chequeBounceReasons.organizationId),
              eq(chequeBounceReasons.organizationId, orgId),
            ),
          ),
        )
        .orderBy(asc(chequeBounceReasons.sortOrder))
        .limit(100);
    } catch {
      reasonRows = [];
    }

    const alerts = buildChequeCmsAlerts(live, today);
    const leaseOptions: AccountingChequeLeaseOption[] = leaseRows.map((row) => ({
      id: row.leaseId,
      label: [row.tenantName, row.propertyNameAr || row.propertyNameEn, row.unitCode]
        .filter(Boolean)
        .join(' · '),
      currency: row.currency || 'OMR',
    }));

    return {
      cheques: live,
      awaitingReceipt,
      bounceReasons: reasonRows.map((row) => ({
        code: row.code,
        labelAr: row.labelAr,
        labelEn: row.labelEn,
      })),
      alerts,
      leaseOptions,
      summary: {
        arrearsMinor: arrears.toString(),
        expectedMinor: expected.toString(),
        overdueCount,
        upcomingCount,
        paidCount,
        paidMinor: paidMinor.toString(),
        remainingCount,
        remainingMinor: remainingMinor.toString(),
        pastCount,
        depositCount,
        depositMinor: depositMinor.toString(),
        currency,
        windows: {
          today: bucket((due) => due === today),
          week: bucket((due) => due >= today && due <= weekEnd),
          month: bucket((due) => due >= monthStart && due <= monthEnd),
          year: bucket((due) => due >= yearStart && due <= yearEnd),
        },
      },
    };
  });
}

function buildChequeCmsAlerts(rows: AccountingChequeRow[], today: string): ChequeCmsAlert[] {
  const sum = (list: AccountingChequeRow[]) =>
    list.reduce((acc, row) => acc + BigInt(row.amountMinor || '0'), 0n).toString();
  const overdueDeposit = rows.filter((row) => {
    const status = normalizeChequeRegisterStatus(row.reviewStatus);
    return status === 'in_hand' && row.dueOn < today;
  });
  const dueToday = rows.filter((row) => {
    const status = normalizeChequeRegisterStatus(row.reviewStatus);
    return status === 'in_hand' && row.dueOn === today;
  });
  const dueSoon = rows.filter((row) => {
    const status = normalizeChequeRegisterStatus(row.reviewStatus);
    return status === 'in_hand' && row.dueOn > today && row.dueOn <= plusIsoDays(today, 7);
  });
  const underCollection = rows.filter(
    (row) => normalizeChequeRegisterStatus(row.reviewStatus) === 'under_collection',
  );
  const bounced = rows.filter(
    (row) => normalizeChequeRegisterStatus(row.reviewStatus) === 'bounced',
  );
  const onHold = rows.filter(
    (row) => normalizeChequeRegisterStatus(row.reviewStatus) === 'on_hold',
  );
  const alerts: ChequeCmsAlert[] = [];
  if (overdueDeposit.length) {
    alerts.push({
      id: 'overdue_deposit',
      severity: 'urgent',
      code: 'overdue_deposit',
      labelAr: 'شيكات تجاوزت موعد الإيداع',
      labelEn: 'Cheques past deposit due date',
      count: overdueDeposit.length,
      amountMinor: sum(overdueDeposit),
    });
  }
  if (bounced.length) {
    alerts.push({
      id: 'bounced_open',
      severity: 'urgent',
      code: 'bounced_open',
      labelAr: 'شيكات مرتجعة بانتظار المتابعة',
      labelEn: 'Bounced cheques awaiting follow-up',
      count: bounced.length,
      amountMinor: sum(bounced),
    });
  }
  if (dueToday.length) {
    alerts.push({
      id: 'due_today',
      severity: 'warn',
      code: 'due_today',
      labelAr: 'شيكات تستحق الإيداع اليوم',
      labelEn: 'Cheques due for deposit today',
      count: dueToday.length,
      amountMinor: sum(dueToday),
    });
  }
  if (dueSoon.length) {
    alerts.push({
      id: 'due_soon',
      severity: 'info',
      code: 'due_soon',
      labelAr: 'شيكات تستحق خلال 7 أيام',
      labelEn: 'Cheques due within 7 days',
      count: dueSoon.length,
      amountMinor: sum(dueSoon),
    });
  }
  if (underCollection.length) {
    alerts.push({
      id: 'awaiting_bank',
      severity: 'info',
      code: 'awaiting_bank',
      labelAr: 'بانتظار نتيجة البنك',
      labelEn: 'Awaiting bank clearing',
      count: underCollection.length,
      amountMinor: sum(underCollection),
    });
  }
  if (onHold.length) {
    alerts.push({
      id: 'on_hold',
      severity: 'warn',
      code: 'on_hold',
      labelAr: 'شيكات موقوفة مؤقتاً',
      labelEn: 'Cheques temporarily on hold',
      count: onHold.length,
      amountMinor: sum(onHold),
    });
  }
  return alerts;
}

function plusIsoDays(iso: string, days: number): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function openCheque(row: AccountingChequeRow): boolean {
  const status = normalizeChequeRegisterStatus(row.reviewStatus);
  return (
    row.lineStatus !== 'paid' &&
    status !== 'cleared' &&
    status !== 'cancelled' &&
    status !== 'pending'
  );
}

async function reverseJournalEntry(
  tx: GlTx,
  orgId: string,
  actorUserId: string,
  entryId: string,
  description: string,
): Promise<void> {
  const entry = await tx.query.journalEntries.findFirst({
    where: and(
      eq(journalEntries.organizationId, orgId),
      eq(journalEntries.id, entryId),
      eq(journalEntries.status, 'posted'),
    ),
    columns: { id: true, reversalOfId: true },
  });
  if (!entry || entry.reversalOfId) return;
  const already = await tx.query.journalEntries.findFirst({
    where: and(eq(journalEntries.organizationId, orgId), eq(journalEntries.reversalOfId, entry.id)),
    columns: { id: true },
  });
  if (already) {
    await tx
      .update(journalEntries)
      .set({ sourceType: 'cheque_op_undone' })
      .where(eq(journalEntries.id, entry.id));
    return;
  }
  const sourceLines = await tx.select().from(journalLines).where(eq(journalLines.journalEntryId, entry.id));
  if (!sourceLines.length) return;
  const reversalRows = await tx
    .insert(journalEntries)
    .values({
      organizationId: orgId,
      reference: `REV-${randomUUID().replace(/-/g, '').slice(0, 20)}`,
      occurredOn: muscatToday(),
      description: description.slice(0, 500),
      status: 'posted',
      sourceType: 'journal_reversal',
      sourceId: entry.id,
      reversalOfId: entry.id,
      postedByUserId: actorUserId,
      postedAt: new Date(),
    })
    .returning({ id: journalEntries.id });
  if (!reversalRows[0]) return;
  await tx.insert(journalLines).values(
    sourceLines.map((line) => ({
      organizationId: orgId,
      journalEntryId: reversalRows[0]!.id,
      accountId: line.accountId,
      partyId: line.partyId,
      propertyId: line.propertyId,
      unitId: line.unitId,
      debitMinor: line.creditMinor,
      creditMinor: line.debitMinor,
      currency: line.currency,
      minorUnit: line.minorUnit,
      memo: line.memo,
    })),
  );
  await tx
    .update(journalEntries)
    .set({ sourceType: 'cheque_op_undone' })
    .where(eq(journalEntries.id, entry.id));
}

async function leaseDims(
  tx: GlTx,
  orgId: string,
  leaseId: string | null,
): Promise<Pick<PostingDimensions, 'partyId' | 'propertyId' | 'unitId'>> {
  if (!leaseId) return {};
  const lease = await tx
    .select({
      tenantPartyId: leases.tenantPartyId,
      unitId: leases.unitId,
      propertyId: units.propertyId,
    })
    .from(leases)
    .innerJoin(units, eq(units.id, leases.unitId))
    .where(and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)))
    .limit(1);
  if (!lease[0]) return {};
  return {
    ...(lease[0].tenantPartyId ? { partyId: lease[0].tenantPartyId } : {}),
    ...(lease[0].propertyId ? { propertyId: lease[0].propertyId } : {}),
    ...(lease[0].unitId ? { unitId: lease[0].unitId } : {}),
  };
}

type ChequeOpOpts = {
  occurredOn?: string;
  dueOn?: string;
  bounceReason?: string;
  notes?: string;
  bankChargeMinor?: string;
  collectAmountMinor?: string;
  holdUntil?: string;
  nextFollowUpOn?: string;
  replacementChequeNumber?: string;
  replacementBankName?: string;
  replacementAmountMinor?: string;
  replacementDueOn?: string;
  attachments?: Array<{ id: string; fileName: string; mimeType: string; url: string }>;
  debitAccountId?: string;
  creditAccountId?: string;
  documentNumber?: string;
};

/** Strict PDC register operation — one transition + optional journal + operations log. */
async function openChequeReturnCase(
  tx: GlTx,
  input: {
    organizationId: string;
    chequeId: string;
    bounceReason: string | null;
    bankFeeMinor: bigint;
    currency: string;
    notes?: string | null;
    nextFollowUpOn?: string | null;
  },
) {
  const existing = await tx
    .select({ id: chequeReturnCases.id })
    .from(chequeReturnCases)
    .where(
      and(
        eq(chequeReturnCases.organizationId, input.organizationId),
        eq(chequeReturnCases.chequeId, input.chequeId),
        eq(chequeReturnCases.status, 'open'),
      ),
    )
    .limit(1);
  if (existing[0]) {
    await tx
      .update(chequeReturnCases)
      .set({
        bounceReason: input.bounceReason,
        bankFeeMinor: input.bankFeeMinor,
        ...(input.nextFollowUpOn !== undefined
          ? { nextFollowUpOn: input.nextFollowUpOn }
          : {}),
        ...(input.notes ? { notes: input.notes.slice(0, 2000) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(chequeReturnCases.id, existing[0].id));
    return existing[0].id;
  }
  const id = randomUUID();
  await tx.insert(chequeReturnCases).values({
    id,
    organizationId: input.organizationId,
    chequeId: input.chequeId,
    status: 'open',
    bounceReason: input.bounceReason,
    bankFeeMinor: input.bankFeeMinor,
    currency: input.currency,
    nextFollowUpOn: input.nextFollowUpOn ?? null,
    notes: input.notes?.slice(0, 2000) ?? null,
  });
  return id;
}

async function closeOpenChequeReturnCase(
  tx: GlTx,
  organizationId: string,
  chequeId: string,
  status: 'closed' | 'cancelled' = 'closed',
) {
  await tx
    .update(chequeReturnCases)
    .set({
      status,
      closedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(chequeReturnCases.organizationId, organizationId),
        eq(chequeReturnCases.chequeId, chequeId),
        eq(chequeReturnCases.status, 'open'),
      ),
    );
}

/** Apply a cheque CMS step inside an open tenant transaction (drawer approve, etc.). */
export async function applyChequeOperationInTx(
  tx: GlTx,
  claims: SessionClaims,
  id: string,
  operation: string,
  opts?: ChequeOpOpts,
): Promise<{ id: string; status: string; operationId: string; journalId?: string }> {
  if (!claims.organizationId) fail('forbidden');
  if (!UUID.test(id) || !isChequeOperation(operation)) fail('invalid_input');
  const orgId = claims.organizationId;
  const occurredOn = (opts?.occurredOn ?? muscatToday()).trim();
  if (!ISO_DATE.test(occurredOn)) fail('invalid_input');
  const nextDue = opts?.dueOn?.trim();
  if (nextDue && !ISO_DATE.test(nextDue)) fail('invalid_input');
  const noteText = opts?.notes?.trim();
  const bounceReason = (opts?.bounceReason ?? '').trim().slice(0, 80);
  const bankCharge = opts?.bankChargeMinor?.trim();
  const collectAmountRaw = opts?.collectAmountMinor?.trim();
  const nextFollowUpOn = opts?.nextFollowUpOn?.trim();
  if (nextFollowUpOn && !ISO_DATE.test(nextFollowUpOn)) fail('invalid_input');

  const row = await tx
    .select({
      id: cheques.id,
      status: cheques.reviewStatus,
      amountMinor: cheques.amountMinor,
      collectedMinor: cheques.collectedMinor,
      currency: cheques.currency,
      chequeNumber: cheques.chequeNumber,
      bankName: cheques.bankName,
      dueOn: cheques.dueOn,
      leaseId: cheques.leaseId,
      receivedOn: cheques.receivedOn,
      depositedOn: cheques.depositedOn,
      clearedOn: cheques.clearedOn,
      bounceReason: cheques.bounceReason,
      ownerPartyId: cheques.ownerPartyId,
    })
    .from(cheques)
    .where(and(eq(cheques.id, id), eq(cheques.organizationId, orgId)))
    .limit(1);
  if (!row[0]) fail('not_found');
  const current = normalizeChequeRegisterStatus(row[0].status);
  const amount = row[0].amountMinor;
  if (amount <= 0n) fail('invalid_input');
  const alreadyCollected = row[0].collectedMinor ?? 0n;
  const dimsBase = await leaseDims(tx, orgId, row[0].leaseId);
  const dims: PostingDimensions = { currency: row[0].currency, ...dimsBase };
  const map = await ensureAccountCodeMap(tx, orgId);
  const memo = `شيك ${row[0].chequeNumber}`.slice(0, 500);

  if (operation === 'undo') {
    const last = await tx
      .select()
      .from(chequeOperations)
      .where(
        and(
          eq(chequeOperations.organizationId, orgId),
          eq(chequeOperations.chequeId, id),
          isNull(chequeOperations.undoneAt),
          ne(chequeOperations.operation, 'undo'),
        ),
      )
      .orderBy(desc(chequeOperations.createdAt))
      .limit(1);
    if (!last[0]) fail('invalid_input');
    const target = last[0];
    if (target.journalEntryId) {
      await reverseJournalEntry(
        tx,
        orgId,
        claims.sub,
        target.journalEntryId,
        `تراجع عملية شيك ${row[0].chequeNumber}`,
      );
    }
    const restoreStatus = normalizeChequeRegisterStatus(target.fromStatus ?? current);
    const undoPatch: Record<string, unknown> = {
      reviewStatus: restoreStatus,
      reviewedByUserId: claims.sub,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    };
    if (target.operation === 'deposit' || target.operation === 'redeposit') {
      undoPatch.depositedOn = null;
    }
    if (target.operation === 'collect') {
      undoPatch.clearedOn = null;
      undoPatch.collectedMinor = null;
    }
    if (target.operation === 'partial_collect') {
      const undone = target.amountMinor ?? 0n;
      const nextCollected = alreadyCollected > undone ? alreadyCollected - undone : 0n;
      undoPatch.collectedMinor = nextCollected > 0n ? nextCollected : null;
      undoPatch.clearedOn = null;
      const openCase = await tx
        .select({
          id: chequeReturnCases.id,
          collectedMinor: chequeReturnCases.collectedMinor,
        })
        .from(chequeReturnCases)
        .where(
          and(
            eq(chequeReturnCases.organizationId, orgId),
            eq(chequeReturnCases.chequeId, id),
            eq(chequeReturnCases.status, 'open'),
          ),
        )
        .limit(1);
      if (openCase[0]) {
        const caseCollected =
          openCase[0].collectedMinor > undone ? openCase[0].collectedMinor - undone : 0n;
        await tx
          .update(chequeReturnCases)
          .set({ collectedMinor: caseCollected, updatedAt: new Date() })
          .where(eq(chequeReturnCases.id, openCase[0].id));
      }
    }
    if (target.operation === 'bounce') {
      undoPatch.bounceReason = null;
      await closeOpenChequeReturnCase(tx, orgId, id, 'cancelled');
    }
    if (target.operation === 'postpone') {
      const prev = parsePrevDueNote(target.notes);
      if (prev) undoPatch.dueOn = prev;
    }
    if (target.operation === 'hold') {
      undoPatch.holdUntil = null;
    }
    if (target.operation === 'receive') {
      undoPatch.receivedOn = null;
    }
    if (target.operation === 'cancel' || target.operation === 'replace') {
      undoPatch.reviewNotes = null;
    }
    await tx.update(cheques).set(undoPatch).where(eq(cheques.id, id));
    await tx
      .update(chequeOperations)
      .set({ undoneAt: new Date(), updatedAt: new Date() })
      .where(eq(chequeOperations.id, target.id));
    const undoRows = await tx
      .insert(chequeOperations)
      .values({
        organizationId: orgId,
        chequeId: id,
        operation: 'undo',
        fromStatus: current,
        toStatus: restoreStatus,
        occurredOn,
        amountMinor: amount,
        notes: noteText?.slice(0, 2000) ?? `undo:${target.operation}`,
        actorUserId: claims.sub,
      })
      .returning({ id: chequeOperations.id });
    return {
      id,
      status: restoreStatus,
      operationId: undoRows[0]!.id,
    };
  }

  let toStatus: ChequeRegisterStatus = current;
  let lines: JournalLineInput[] | null = null;
  let description = '';
  let opNotes = noteText?.slice(0, 2000) ?? null;
  let opBounce: string | null = null;
  let opAmount = amount;
  let shouldOpenReturnCase = false;
  let closeReturnCase: 'closed' | 'cancelled' | null = null;
  let returnCaseCollect: bigint | null = null;
  let returnCaseFollowUp = false;
  const bankFeeMinor =
    bankCharge && /^[1-9]\d*$/.test(bankCharge) ? BigInt(bankCharge) : 0n;
  const patch: Record<string, unknown> = {
    reviewedByUserId: claims.sub,
    reviewedAt: new Date(),
    updatedAt: new Date(),
  };

  if (operation === 'receive') {
    if (current !== 'in_hand' && current !== 'pending') fail('invalid_transition');
    toStatus = 'in_hand';
    const debitAccountId = opts?.debitAccountId?.trim();
    const creditAccountId = opts?.creditAccountId?.trim();
    if (debitAccountId || creditAccountId) {
      if (!debitAccountId || !creditAccountId) fail('invalid_accounts');
      await assertActiveLedgerAccounts(tx, orgId, [debitAccountId, creditAccountId]);
      lines = postingSelectedAccounts(
        debitAccountId,
        creditAccountId,
        amount.toString(),
        dims,
        noteText ? `${memo} — ${noteText}`.slice(0, 500) : memo,
      );
    } else {
      lines = postingChequeReceive(
        map,
        amount.toString(),
        dims,
        memo,
        receiveCreditCode(row[0].chequeNumber),
      );
    }
    description = `سند قبض شيك ${row[0].chequeNumber}`;
    patch.receivedOn = occurredOn;
    patch.reviewStatus = 'in_hand';
    // Keep the accountant note on the receipt; status change leaves the awaiting queue.
    patch.reviewNotes = noteText?.slice(0, 2000) ?? null;
  } else if (operation === 'deposit') {
    if (current !== 'in_hand') fail('invalid_transition');
    const priorReceive = await tx
      .select({ id: chequeOperations.id, journalEntryId: chequeOperations.journalEntryId })
      .from(chequeOperations)
      .where(
        and(
          eq(chequeOperations.chequeId, id),
          eq(chequeOperations.operation, 'receive'),
          isNull(chequeOperations.undoneAt),
        ),
      )
      .limit(1);
    if (!priorReceive[0]?.journalEntryId) {
      const receiveOpId = randomUUID();
      const receivePosted = await postSourceDocumentInTx(tx, {
        organizationId: orgId,
        actorUserId: claims.sub,
        occurredOn,
        description: `استلام شيك ${row[0].chequeNumber}`.slice(0, 500),
        documentNumber: opts?.documentNumber || row[0].chequeNumber,
        sourceType: 'cheque_op',
        sourceId: receiveOpId,
        lines: postingChequeReceive(
          map,
          amount.toString(),
          dims,
          memo,
          receiveCreditCode(row[0].chequeNumber),
        ),
      });
      await tx.insert(chequeOperations).values({
        id: receiveOpId,
        organizationId: orgId,
        chequeId: id,
        operation: 'receive',
        fromStatus: current,
        toStatus: 'in_hand',
        occurredOn,
        amountMinor: amount,
        notes: 'auto_receive_before_deposit',
        journalEntryId: receivePosted.id,
        actorUserId: claims.sub,
      });
      if (!row[0].receivedOn) patch.receivedOn = occurredOn;
    }
    toStatus = 'under_collection';
    {
      const debitAccountId = opts?.debitAccountId?.trim();
      const creditAccountId = opts?.creditAccountId?.trim();
      if (debitAccountId || creditAccountId) {
        if (!debitAccountId || !creditAccountId) fail('invalid_accounts');
        await assertActiveLedgerAccounts(tx, orgId, [debitAccountId, creditAccountId]);
        lines = postingSelectedAccounts(
          debitAccountId,
          creditAccountId,
          amount.toString(),
          dims,
          memo,
        );
      } else {
        lines = postingChequeDeposit(map, amount.toString(), dims, memo);
      }
    }
    description = `إيداع شيك ${row[0].chequeNumber}`;
    patch.reviewStatus = 'under_collection';
    patch.depositedOn = occurredOn;
  } else if (operation === 'collect') {
    if (current !== 'under_collection') fail('invalid_transition');
    toStatus = 'cleared';
    {
      const debitAccountId = opts?.debitAccountId?.trim();
      const creditAccountId = opts?.creditAccountId?.trim();
      if (debitAccountId || creditAccountId) {
        if (!debitAccountId || !creditAccountId) fail('invalid_accounts');
        await assertActiveLedgerAccounts(tx, orgId, [debitAccountId, creditAccountId]);
        lines = postingSelectedAccounts(
          debitAccountId,
          creditAccountId,
          amount.toString(),
          dims,
          memo,
        );
      } else {
        lines = postingChequeCollect(map, amount.toString(), dims, memo);
      }
    }
    description = `تحصيل شيك ${row[0].chequeNumber}`;
    patch.reviewStatus = 'cleared';
    patch.clearedOn = occurredOn;
    patch.collectedMinor = amount;
  } else if (operation === 'bounce') {
    if (current !== 'under_collection') fail('invalid_transition');
    toStatus = 'bounced';
    const reason = bounceReason || 'insufficient_funds';
    opBounce = reason;
    lines = postingChequeBounce(map, amount.toString(), dims, memo, bankCharge);
    description = `ارتجاع شيك ${row[0].chequeNumber}`;
    patch.reviewStatus = 'bounced';
    patch.bounceReason = reason;
    patch.reviewNotes = noteText?.slice(0, 2000) ?? reason;
    shouldOpenReturnCase = true;
  } else if (operation === 'redeposit') {
    if (current !== 'bounced') fail('invalid_transition');
    toStatus = 'under_collection';
    lines = postingChequeRedeposit(map, amount.toString(), dims, memo);
    description = `إعادة إيداع شيك ${row[0].chequeNumber}`;
    patch.reviewStatus = 'under_collection';
    patch.depositedOn = occurredOn;
    patch.bounceReason = null;
    closeReturnCase = 'closed';
  } else if (operation === 'cancel') {
    if (current !== 'in_hand' && current !== 'on_hold' && current !== 'pending') {
      fail('invalid_transition');
    }
    toStatus = 'cancelled';
    patch.holdUntil = null;
    const priorReceive = await tx
      .select({ journalEntryId: chequeOperations.journalEntryId })
      .from(chequeOperations)
      .where(
        and(
          eq(chequeOperations.chequeId, id),
          eq(chequeOperations.operation, 'receive'),
          isNull(chequeOperations.undoneAt),
        ),
      )
      .limit(1);
    if (priorReceive[0]?.journalEntryId) {
      lines = postingChequeCancelReceive(
        map,
        amount.toString(),
        dims,
        memo,
        receiveCreditCode(row[0].chequeNumber),
      );
    }
    description = `إلغاء شيك ${row[0].chequeNumber}`;
    patch.reviewStatus = 'cancelled';
    patch.reviewNotes = noteText?.slice(0, 2000) ?? 'cancelled';
  } else if (operation === 'postpone') {
    if (current !== 'in_hand' && current !== 'on_hold' && current !== 'pending') {
      fail('invalid_transition');
    }
    if (!nextDue) fail('invalid_input');
    toStatus =
      current === 'on_hold' ? 'on_hold' : current === 'pending' ? 'pending' : 'in_hand';
    opNotes = postponeNotes(String(row[0].dueOn), noteText);
    patch.dueOn = nextDue;
    patch.reviewStatus = toStatus;
    patch.reviewNotes = noteText?.slice(0, 2000) ?? 'تأجيل بطلب من صاحب الشيك';
    description = `تأجيل شيك ${row[0].chequeNumber}`;
  } else if (operation === 'hold') {
    if (current !== 'in_hand') fail('invalid_transition');
    const holdUntil = (opts?.holdUntil ?? nextDue ?? '').trim();
    if (holdUntil && !ISO_DATE.test(holdUntil)) fail('invalid_input');
    toStatus = 'on_hold';
    patch.reviewStatus = 'on_hold';
    patch.holdUntil = holdUntil || null;
    patch.reviewNotes = noteText?.slice(0, 2000) ?? 'إيقاف مؤقت بطلب صاحب الشيك';
    description = `إيقاف مؤقت لشيك ${row[0].chequeNumber}`;
  } else if (operation === 'release_hold') {
    if (current !== 'on_hold') fail('invalid_transition');
    toStatus = 'in_hand';
    patch.reviewStatus = 'in_hand';
    patch.holdUntil = null;
    patch.reviewNotes = noteText?.slice(0, 2000) ?? 'رفع الإيقاف المؤقت';
    description = `رفع إيقاف شيك ${row[0].chequeNumber}`;
  } else if (operation === 'replace') {
    if (current !== 'in_hand' && current !== 'bounced' && current !== 'on_hold') {
      fail('invalid_transition');
    }
    const newNumber = (opts?.replacementChequeNumber ?? '').trim().slice(0, 80);
    const newBank = (opts?.replacementBankName ?? row[0].bankName).trim().slice(0, 160);
    const newDue = (opts?.replacementDueOn ?? nextDue ?? String(row[0].dueOn)).trim();
    if (!newNumber || !ISO_DATE.test(newDue)) fail('invalid_input');
    const newAmountRaw = (opts?.replacementAmountMinor ?? amount.toString()).trim();
    if (!/^\d+$/.test(newAmountRaw) || BigInt(newAmountRaw) <= 0n) fail('invalid_input');
    const newAmount = BigInt(newAmountRaw);
    const replacementId = randomUUID();
    const year = newDue.slice(0, 4);
    const internalRef = `CHQ-${year}-${replacementId.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
    await tx.insert(cheques).values({
      id: replacementId,
      organizationId: orgId,
      leaseId: row[0].leaseId,
      ownerPartyId: row[0].ownerPartyId,
      bankName: newBank || row[0].bankName,
      chequeNumber: newNumber,
      amountMinor: newAmount,
      currency: row[0].currency,
      dueOn: newDue,
      reviewStatus: 'in_hand',
      receivedOn: occurredOn,
      replacesChequeId: id,
      internalRef,
      purpose: noteText?.slice(0, 80) ?? 'replacement',
      custodyLocation: 'vault',
    });
    toStatus = 'cancelled';
    patch.reviewStatus = 'cancelled';
    patch.replacedByChequeId = replacementId;
    patch.holdUntil = null;
    patch.reviewNotes = `مستبدل بـ ${newNumber}${noteText ? ` — ${noteText}` : ''}`.slice(0, 2000);
    opNotes = `replacement_id=${replacementId}\nreplacement_number=${newNumber}${noteText ? `\n${noteText}` : ''}`.slice(
      0,
      2000,
    );
    description = `استبدال شيك ${row[0].chequeNumber} بـ ${newNumber}`;
    lines = null;
    if (current === 'bounced') closeReturnCase = 'closed';
  } else if (operation === 'partial_collect') {
    if (current !== 'bounced') fail('invalid_transition');
    if (!collectAmountRaw || !/^[1-9]\d*$/.test(collectAmountRaw)) fail('invalid_input');
    const collectAmount = BigInt(collectAmountRaw);
    const remaining = amount - alreadyCollected;
    if (collectAmount <= 0n || collectAmount > remaining) fail('invalid_input');
    const nextCollected = alreadyCollected + collectAmount;
    opAmount = collectAmount;
    lines = postingChequePartialCollect(map, collectAmount.toString(), dims, memo);
    description = `تحصيل جزئي لشيك ${row[0].chequeNumber}`;
    patch.collectedMinor = nextCollected;
    patch.reviewNotes = noteText?.slice(0, 2000) ?? `partial:${collectAmountRaw}`;
    returnCaseCollect = collectAmount;
    if (nextCollected >= amount) {
      toStatus = 'cleared';
      patch.reviewStatus = 'cleared';
      patch.clearedOn = occurredOn;
      closeReturnCase = 'closed';
    } else {
      toStatus = 'bounced';
      patch.reviewStatus = 'bounced';
    }
  } else if (operation === 'follow_up') {
    if (current !== 'bounced') fail('invalid_transition');
    toStatus = 'bounced';
    patch.reviewStatus = 'bounced';
    patch.reviewNotes = noteText?.slice(0, 2000) ?? 'متابعة مرتجع';
    description = `متابعة مرتجع شيك ${row[0].chequeNumber}`;
    returnCaseFollowUp = true;
    lines = null;
  } else {
    fail('invalid_input');
  }

  const operationId = randomUUID();
  let journalId: string | undefined;
  if (lines) {
    const posted = await postSourceDocumentInTx(tx, {
      organizationId: orgId,
      actorUserId: claims.sub,
      occurredOn,
      description: description.slice(0, 500),
      documentNumber: opts?.documentNumber || row[0].chequeNumber,
      sourceType: 'cheque_op',
      sourceId: operationId,
      lines,
    });
    journalId = posted.id;
  }

  await tx.update(cheques).set(patch).where(eq(cheques.id, id));
  await tx.insert(chequeOperations).values({
    id: operationId,
    organizationId: orgId,
    chequeId: id,
    operation,
    fromStatus: current,
    toStatus,
    occurredOn,
    amountMinor: opAmount,
    notes: opNotes,
    bounceReason: opBounce,
    journalEntryId: journalId ?? null,
    actorUserId: claims.sub,
  });

  const { recordCollectionEvent } = await import('@/lib/collection-event-neon');
  await recordCollectionEvent(tx, claims, {
    resourceType: 'cheque',
    resourceId: id,
    eventType: `cheque.${operation}`,
    note: opNotes,
    fromStatus: current,
    toStatus,
    metadata: {
      operationId,
      ...(opts?.attachments?.length ? { attachments: opts.attachments } : {}),
    },
  });

  if (shouldOpenReturnCase) {
    await openChequeReturnCase(tx, {
      organizationId: orgId,
      chequeId: id,
      bounceReason: opBounce,
      bankFeeMinor,
      currency: row[0].currency,
      notes: noteText ?? null,
      nextFollowUpOn: nextFollowUpOn ?? null,
    });
  }
  if (returnCaseCollect != null) {
    const openCase = await tx
      .select({
        id: chequeReturnCases.id,
        collectedMinor: chequeReturnCases.collectedMinor,
      })
      .from(chequeReturnCases)
      .where(
        and(
          eq(chequeReturnCases.organizationId, orgId),
          eq(chequeReturnCases.chequeId, id),
          eq(chequeReturnCases.status, 'open'),
        ),
      )
      .limit(1);
    if (openCase[0]) {
      await tx
        .update(chequeReturnCases)
        .set({
          collectedMinor: openCase[0].collectedMinor + returnCaseCollect,
          lastContactAt: new Date(),
          lastContactNote: noteText?.slice(0, 2000) ?? null,
          ...(nextFollowUpOn ? { nextFollowUpOn } : {}),
          updatedAt: new Date(),
        })
        .where(eq(chequeReturnCases.id, openCase[0].id));
    } else {
      await openChequeReturnCase(tx, {
        organizationId: orgId,
        chequeId: id,
        bounceReason: row[0].bounceReason,
        bankFeeMinor: 0n,
        currency: row[0].currency,
        notes: noteText ?? null,
        nextFollowUpOn: nextFollowUpOn ?? null,
      });
      await tx
        .update(chequeReturnCases)
        .set({
          collectedMinor: returnCaseCollect,
          lastContactAt: new Date(),
          lastContactNote: noteText?.slice(0, 2000) ?? null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(chequeReturnCases.organizationId, orgId),
            eq(chequeReturnCases.chequeId, id),
            eq(chequeReturnCases.status, 'open'),
          ),
        );
    }
  }
  if (returnCaseFollowUp) {
    const openCase = await tx
      .select({ id: chequeReturnCases.id })
      .from(chequeReturnCases)
      .where(
        and(
          eq(chequeReturnCases.organizationId, orgId),
          eq(chequeReturnCases.chequeId, id),
          eq(chequeReturnCases.status, 'open'),
        ),
      )
      .limit(1);
    if (openCase[0]) {
      await tx
        .update(chequeReturnCases)
        .set({
          lastContactAt: new Date(),
          lastContactNote: noteText?.slice(0, 2000) ?? null,
          ...(nextFollowUpOn ? { nextFollowUpOn } : {}),
          updatedAt: new Date(),
        })
        .where(eq(chequeReturnCases.id, openCase[0].id));
    } else {
      await openChequeReturnCase(tx, {
        organizationId: orgId,
        chequeId: id,
        bounceReason: row[0].bounceReason,
        bankFeeMinor: 0n,
        currency: row[0].currency,
        notes: noteText ?? null,
        nextFollowUpOn: nextFollowUpOn ?? null,
      });
      await tx
        .update(chequeReturnCases)
        .set({
          lastContactAt: new Date(),
          lastContactNote: noteText?.slice(0, 2000) ?? null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(chequeReturnCases.organizationId, orgId),
            eq(chequeReturnCases.chequeId, id),
            eq(chequeReturnCases.status, 'open'),
          ),
        );
    }
  }
  if (closeReturnCase) {
    await closeOpenChequeReturnCase(tx, orgId, id, closeReturnCase);
  }

  return {
    id,
    status: toStatus,
    operationId,
    ...(journalId ? { journalId } : {}),
  };
}

export async function applyChequeOperation(
  claims: SessionClaims,
  id: string,
  operation: string,
  opts?: ChequeOpOpts,
): Promise<{ id: string; status: string; operationId: string; journalId?: string }> {
  if (!canManageAccounting(claims)) fail('forbidden');
  return withinViewerTenant(claims, (tx) =>
    applyChequeOperationInTx(tx, claims, id, operation, opts),
  );
}

/** Accountant confirms clearance — deposit must already be under collection. */
export async function confirmChequeCollected(
  claims: SessionClaims,
  id: string,
): Promise<{ id: string; journalId?: string }> {
  const result = await applyChequeOperation(claims, id, 'collect');
  return { id: result.id, ...(result.journalId ? { journalId: result.journalId } : {}) };
}

/** Deposit many in-hand cheques as one bank slip / batch. */
export async function depositChequeBatch(
  claims: SessionClaims,
  input: {
    chequeIds: string[];
    occurredOn?: string;
    bankName?: string;
    bankAccountMemo?: string;
    notes?: string;
  },
): Promise<{ batchId: string; reference: string; count: number; results: Array<{ id: string; status: string }> }> {
  if (!canManageAccounting(claims)) fail('forbidden');
  const ids = [...new Set((input.chequeIds ?? []).filter((id) => UUID.test(id)))];
  if (!ids.length) fail('invalid_input');
  const occurredOn = (input.occurredOn ?? muscatToday()).trim();
  if (!ISO_DATE.test(occurredOn)) fail('invalid_input');
  const results: Array<{ id: string; status: string }> = [];
  for (const id of ids) {
    const result = await applyChequeOperation(claims, id, 'deposit', {
      occurredOn,
      ...(input.notes ? { notes: input.notes } : {}),
    });
    results.push({ id: result.id, status: result.status });
  }
  const orgId = claims.organizationId!;
  return withinViewerTenant(claims, async (tx) => {
    const rows = await tx
      .select({
        id: cheques.id,
        amountMinor: cheques.amountMinor,
        currency: cheques.currency,
        bankName: cheques.bankName,
      })
      .from(cheques)
      .where(and(eq(cheques.organizationId, orgId), inArray(cheques.id, ids)));
    const total = rows.reduce((acc, row) => acc + row.amountMinor, 0n);
    const currency = rows[0]?.currency || 'OMR';
    const batchId = randomUUID();
    const reference = `DEP-${occurredOn.replaceAll('-', '')}-${batchId.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
    await tx.insert(chequeDepositBatches).values({
      id: batchId,
      organizationId: orgId,
      reference,
      bankName: input.bankName?.trim().slice(0, 160) || rows[0]?.bankName || null,
      bankAccountMemo: input.bankAccountMemo?.trim().slice(0, 160) || null,
      depositedOn: occurredOn,
      chequeCount: rows.length,
      totalMinor: total,
      currency,
      status: 'submitted',
      notes: input.notes?.trim().slice(0, 2000) || null,
      actorUserId: claims.sub,
    });
    if (rows.length) {
      await tx.insert(chequeDepositBatchItems).values(
        rows.map((row) => ({
          organizationId: orgId,
          batchId,
          chequeId: row.id,
          amountMinor: row.amountMinor,
          currency: row.currency,
        })),
      );
      const memo = input.bankAccountMemo?.trim().slice(0, 160);
      await tx
        .update(cheques)
        .set({
          depositBatchId: batchId,
          ...(memo ? { bankAccountMemo: memo } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(cheques.organizationId, orgId), inArray(cheques.id, ids)));
    }
    return { batchId, reference, count: rows.length, results };
  });
}

/** Force re-import of schedule / renewal cheques into the register. */
export async function syncAccountingChequesFromContracts(
  claims: SessionClaims,
): Promise<{ inserted: number }> {
  if (!canManageAccounting(claims)) fail('forbidden');
  const orgId = claims.organizationId!;
  const ownerPartyId = ownerPartyScope(claims);
  return withinViewerTenant(claims, async (tx) => {
    const inserted = await ensureChequesFromApprovedLeases(tx, orgId, ownerPartyId);
    return { inserted };
  });
}

export type ManualChequeInput = {
  chequeNumber: string;
  bankName: string;
  amountMinor: string;
  dueOn: string;
  leaseId: string;
  currency?: string;
  purpose?: ChequeSeedPurpose;
  notes?: string;
  received?: boolean;
  documentNumber?: string;
  debitAccountId?: string;
  creditAccountId?: string;
};

/** Add a single register cheque by hand (linked to an active lease). */
export async function createManualAccountingCheque(
  claims: SessionClaims,
  input: ManualChequeInput,
): Promise<{ id: string; chequeNumber: string; status: string }> {
  if (!canManageAccounting(claims)) fail('forbidden');
  const orgId = claims.organizationId!;
  const number = input.chequeNumber.trim().slice(0, 80);
  const bank = (input.bankName.trim() || '—').slice(0, 160);
  const dueOn = input.dueOn.trim();
  const amount = input.amountMinor.trim();
  if (!number || !ISO_DATE.test(dueOn) || !/^[1-9]\d*$/.test(amount) || !UUID.test(input.leaseId)) {
    fail('invalid_input');
  }
  const purpose: ChequeSeedPurpose =
    input.purpose === 'vat' ||
    input.purpose === 'deposit' ||
    input.purpose === 'maintenance' ||
    input.purpose === 'rent' ||
    input.purpose === 'renewal'
      ? input.purpose
      : 'manual';
  const received = Boolean(input.received);

  return withinViewerTenant(claims, async (tx) => {
    const ownerPartyId = ownerPartyScope(claims);
    const [lease] = await tx
      .select({
        id: leases.id,
        tenantPartyId: leases.tenantPartyId,
        currency: leases.currency,
        propertyOwnerPartyId: properties.ownerPartyId,
      })
      .from(leases)
      .innerJoin(units, eq(units.id, leases.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .where(and(eq(leases.id, input.leaseId), eq(leases.organizationId, orgId)))
      .limit(1);
    if (!lease?.tenantPartyId) fail('not_found');
    if (ownerPartyId && lease.propertyOwnerPartyId !== ownerPartyId) fail('forbidden');

    const existing = await tx
      .select({ id: cheques.id })
      .from(cheques)
      .where(and(eq(cheques.organizationId, orgId), eq(cheques.chequeNumber, number)))
      .limit(1);
    if (existing[0]) fail('cheque_number_taken');

    const currency = ((input.currency || lease.currency || 'OMR').toUpperCase().slice(0, 3) ||
      'OMR') as CurrencyCode;
    const id = randomUUID();
    await tx.insert(cheques).values({
      id,
      organizationId: orgId,
      leaseId: lease.id,
      ownerPartyId: lease.tenantPartyId,
      bankName: bank,
      chequeNumber: number,
      amountMinor: BigInt(amount),
      currency,
      dueOn,
      reviewStatus: 'pending',
      receivedOn: null,
      purpose,
      internalRef: internalRefForCheque(purpose, dueOn, id),
      custodyLocation: 'vault',
      reviewNotes:
        [input.documentNumber?.trim(), input.notes?.trim()].filter(Boolean).join(' — ').slice(0, 2000) ||
        null,
    });
    if (received) {
      await applyChequeOperationInTx(tx, claims, id, 'receive', {
        occurredOn: dueOn,
        ...(input.documentNumber?.trim() ? { documentNumber: input.documentNumber.trim() } : {}),
        ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
        ...(input.debitAccountId?.trim() ? { debitAccountId: input.debitAccountId.trim() } : {}),
        ...(input.creditAccountId?.trim() ? { creditAccountId: input.creditAccountId.trim() } : {}),
      });
    }
    return {
      id,
      chequeNumber: number,
      status: received ? 'in_hand' : 'pending',
    };
  });
}

/**
 * Import tenant cheques (CSV-parsed rows). Skips duplicate cheque numbers in the org.
 * Requires leaseId or tenantPartyId so the cheque is linked to a tenant party.
 */
export async function importAccountingCheques(
  claims: SessionClaims,
  rows: ChequeImportRow[],
): Promise<{ imported: number; skipped: number; errors: string[] }> {
  if (!canManageAccounting(claims)) fail('forbidden');
  if (!rows.length) fail('invalid_input');
  if (rows.length > 500) fail('invalid_input');
  const orgId = claims.organizationId!;
  const errors: string[] = [];
  let imported = 0;
  let skipped = 0;

  await withinViewerTenant(claims, async (tx) => {
    const existing = await tx
      .select({ chequeNumber: cheques.chequeNumber })
      .from(cheques)
      .where(eq(cheques.organizationId, orgId));
    const seen = new Set(existing.map((row) => row.chequeNumber.toLowerCase()));

    for (const [index, row] of rows.entries()) {
      const number = row.chequeNumber.trim();
      const bank = row.bankName.trim() || '—';
      if (!number || !ISO_DATE.test(row.dueOn) || !/^[1-9]\d*$/.test(row.amountMinor)) {
        errors.push(`row_${index + 1}:invalid`);
        skipped += 1;
        continue;
      }
      if (seen.has(number.toLowerCase())) {
        skipped += 1;
        continue;
      }
      let tenantPartyId = row.tenantPartyId?.trim() || '';
      const leaseId = row.leaseId?.trim() || undefined;
      if (leaseId) {
        if (!UUID.test(leaseId)) {
          errors.push(`row_${index + 1}:bad_lease`);
          skipped += 1;
          continue;
        }
        const lease = await tx
          .select({
            id: leases.id,
            tenantPartyId: leases.tenantPartyId,
          })
          .from(leases)
          .where(and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)))
          .limit(1);
        if (!lease[0]?.tenantPartyId) {
          errors.push(`row_${index + 1}:lease_missing`);
          skipped += 1;
          continue;
        }
        tenantPartyId = lease[0].tenantPartyId;
      } else if (tenantPartyId) {
        if (!UUID.test(tenantPartyId)) {
          errors.push(`row_${index + 1}:bad_party`);
          skipped += 1;
          continue;
        }
        const party = await tx.query.parties.findFirst({
          where: and(eq(parties.id, tenantPartyId), eq(parties.organizationId, orgId)),
          columns: { id: true },
        });
        if (!party) {
          errors.push(`row_${index + 1}:party_missing`);
          skipped += 1;
          continue;
        }
      } else {
        errors.push(`row_${index + 1}:need_lease_or_party`);
        skipped += 1;
        continue;
      }
      const currency = ((row.currency || 'OMR').toUpperCase().slice(0, 3) || 'OMR') as CurrencyCode;
      await tx.insert(cheques).values({
        organizationId: orgId,
        leaseId: leaseId,
        ownerPartyId: tenantPartyId,
        bankName: bank.slice(0, 160),
        chequeNumber: number.slice(0, 80),
        amountMinor: BigInt(row.amountMinor),
        currency,
        dueOn: row.dueOn,
        reviewStatus: 'in_hand',
        receivedOn: row.dueOn,
        purpose: 'manual',
        custodyLocation: 'vault',
        internalRef: internalRefForCheque('manual', row.dueOn, number),
      });
      seen.add(number.toLowerCase());
      imported += 1;
    }
  });

  return { imported, skipped, errors: errors.slice(0, 20) };
}
