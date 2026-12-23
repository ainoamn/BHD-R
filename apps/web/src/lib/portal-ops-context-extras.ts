import 'server-only';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  contracts,
  contractTemplates,
  expenses,
  invoices,
  leases,
  ledgerAccounts,
  legalCases,
  maintenanceTickets,
  memberships,
  parties,
  properties,
  reservations,
  units,
  users,
  vendors,
  workTasks,
  type Database,
} from '@bhd-r/db';
import { unpaidPublicDepositCheckoutSql } from '@/lib/public-booking-neon';

type OpsTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

const CONTEXT_ROW_LIMIT = 500;

/**
 * Form options that Nest `/v1/operations/context` adds on top of properties/units/parties.
 * Runs inside the caller's tenant transaction so every query shares one connection.
 */
export async function loadOpsContextExtras(
  transaction: OpsTransaction,
  orgId: string,
): Promise<Record<string, unknown>> {
  const [
    userRows,
    vendorRows,
    ticketRows,
    leaseRows,
    invoiceRows,
    templateRows,
    reservationRows,
    accountRows,
    vacancyCounts,
    incompleteRenewalRows,
  ] = await Promise.all([
    transaction
      .selectDistinct({ id: users.id, name: users.displayName })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(eq(memberships.organizationId, orgId))
      .orderBy(asc(users.displayName)),
    transaction
      .select({ id: vendors.id, code: vendors.code, name: vendors.name })
      .from(vendors)
      .where(eq(vendors.organizationId, orgId))
      .orderBy(asc(vendors.name))
      .limit(CONTEXT_ROW_LIMIT),
    transaction
      .select({ id: maintenanceTickets.id, title: maintenanceTickets.title })
      .from(maintenanceTickets)
      .where(eq(maintenanceTickets.organizationId, orgId))
      .orderBy(desc(maintenanceTickets.createdAt))
      .limit(CONTEXT_ROW_LIMIT),
    transaction
      .select({
        id: leases.id,
        unitId: leases.unitId,
        tenantPartyId: leases.tenantPartyId,
        status: leases.status,
        currency: leases.currency,
        rentMinor: leases.rentMinor,
        depositMinor: leases.depositMinor,
        startsOn: leases.startsOn,
        endsOn: leases.endsOn,
        exitKind: leases.exitKind,
        cancellationProposedOn: leases.cancellationProposedOn,
        cancellationEffectiveOn: leases.cancellationEffectiveOn,
        renewalPendingContractId: leases.renewalPendingContractId,
        renewalPendingEndsOn: leases.renewalPendingEndsOn,
        reference: contracts.reference,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        tenantName: parties.displayName,
      })
      .from(leases)
      .leftJoin(contracts, eq(contracts.id, leases.contractId))
      .innerJoin(units, eq(units.id, leases.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, leases.tenantPartyId))
      .where(eq(leases.organizationId, orgId))
      .orderBy(desc(leases.createdAt))
      .limit(CONTEXT_ROW_LIMIT),
    transaction
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        currency: invoices.currency,
        outstandingMinor: sql<string>`(${invoices.totalMinor} - ${invoices.paidMinor})::text`,
        status: invoices.status,
      })
      .from(invoices)
      .where(eq(invoices.organizationId, orgId))
      .orderBy(desc(invoices.createdAt))
      .limit(CONTEXT_ROW_LIMIT),
    transaction
      .select({
        id: contractTemplates.id,
        key: contractTemplates.key,
        version: contractTemplates.version,
        language: contractTemplates.language,
      })
      .from(contractTemplates)
      .where(and(eq(contractTemplates.organizationId, orgId), eq(contractTemplates.active, true)))
      .orderBy(desc(contractTemplates.version)),
    transaction
      .select({
        id: reservations.id,
        unitId: reservations.unitId,
        tenantPartyId: reservations.tenantPartyId,
        status: reservations.status,
        depositPaidAt: sql<string | null>`${reservations.termsSnapshot}->>'depositPaidAt'`,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        tenantName: parties.displayName,
      })
      .from(reservations)
      .leftJoin(units, eq(units.id, reservations.unitId))
      .leftJoin(properties, eq(properties.id, units.propertyId))
      .leftJoin(parties, eq(parties.id, reservations.tenantPartyId))
      .where(
        and(
          eq(reservations.organizationId, orgId),
          inArray(reservations.status, ['pending', 'confirmed']),
          sql`not ${unpaidPublicDepositCheckoutSql()}`,
        ),
      )
      .orderBy(desc(reservations.createdAt)),
    transaction
      .select({
        id: ledgerAccounts.id,
        code: ledgerAccounts.code,
        nameAr: ledgerAccounts.nameAr,
        nameEn: ledgerAccounts.nameEn,
        type: ledgerAccounts.type,
      })
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.organizationId, orgId))
      .orderBy(asc(ledgerAccounts.code)),
    Promise.all([
      transaction
        .select({ value: count() })
        .from(workTasks)
        .where(
          and(
            eq(workTasks.organizationId, orgId),
            eq(workTasks.relatedType, 'lease_vacancy'),
            inArray(workTasks.status, ['pending', 'approved', 'in_progress', 'on_hold']),
          ),
        ),
      transaction
        .select({ value: count() })
        .from(maintenanceTickets)
        .where(
          and(
            eq(maintenanceTickets.organizationId, orgId),
            eq(maintenanceTickets.category, 'vacancy_handover'),
            inArray(maintenanceTickets.status, ['open', 'assigned', 'in_progress']),
          ),
        ),
      transaction
        .select({ value: count() })
        .from(legalCases)
        .where(
          and(
            eq(legalCases.organizationId, orgId),
            eq(legalCases.caseType, 'vacancy_deposit_review'),
            inArray(legalCases.status, [
              'assessment',
              'notice',
              'filed',
              'hearing',
              'judgment',
              'enforcement',
            ]),
          ),
        ),
      transaction
        .select({ value: count() })
        .from(expenses)
        .where(
          and(
            eq(expenses.organizationId, orgId),
            eq(expenses.category, 'vacancy_settlement'),
            inArray(expenses.status, ['draft', 'pending', 'approved', 'in_progress', 'on_hold']),
          ),
        ),
    ]),
    transaction
      .select({
        id: contracts.id,
        reference: contracts.reference,
        status: contracts.status,
        updatedAt: contracts.updatedAt,
        leaseId: leases.id,
        unitId: leases.unitId,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        tenantName: parties.displayName,
      })
      .from(contracts)
      .innerJoin(leases, eq(leases.contractId, contracts.parentContractId))
      .innerJoin(units, eq(units.id, leases.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, leases.tenantPartyId))
      .where(
        and(
          eq(contracts.organizationId, orgId),
          eq(contracts.kind, 'renewal'),
          inArray(contracts.status, ['draft', 'sent', 'partially_signed']),
          eq(leases.organizationId, orgId),
        ),
      )
      .orderBy(desc(contracts.updatedAt))
      .limit(40),
  ]);

  const pendingRenewalIds = [
    ...new Set(
      leaseRows
        .map((row) => row.renewalPendingContractId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const pendingRenewalDocs = pendingRenewalIds.length
    ? await transaction
        .select({
          id: contracts.id,
          docsPending: sql<boolean>`coalesce((${contracts.payloadSnapshot}->'electronicDocumentation'->>'docsPendingAdminReview')::boolean, false)`,
          chequeMatchStatus: sql<string | null>`${contracts.payloadSnapshot}->'chequeMatch'->>'status'`,
          chequeMatchNote: sql<string | null>`${contracts.payloadSnapshot}->'chequeMatch'->>'accountantNote'`,
          chequeMatchName: sql<string | null>`${contracts.payloadSnapshot}->'chequeMatch'->>'accountantName'`,
          chequeMatchAt: sql<string | null>`${contracts.payloadSnapshot}->'chequeMatch'->>'accountantAt'`,
        })
        .from(contracts)
        .where(and(eq(contracts.organizationId, orgId), inArray(contracts.id, pendingRenewalIds)))
    : [];
  const docsPendingByContract = new Map(
    pendingRenewalDocs.map((row) => [row.id, Boolean(row.docsPending)]),
  );
  const chequeMatchByContract = new Map(
    pendingRenewalDocs.map((row) => [row.id, row.chequeMatchStatus ?? null]),
  );
  const chequeMatchNoteByContract = new Map(
    pendingRenewalDocs.map((row) => [row.id, row.chequeMatchNote ?? null]),
  );
  const chequeMatchNameByContract = new Map(
    pendingRenewalDocs.map((row) => [row.id, row.chequeMatchName ?? null]),
  );
  const chequeMatchAtByContract = new Map(
    pendingRenewalDocs.map((row) => [row.id, row.chequeMatchAt ?? null]),
  );
  const leaseItems = leaseRows.map((row) => ({
    ...row,
    rentMinor: row.rentMinor.toString(),
    depositMinor: row.depositMinor?.toString() ?? null,
    renewalDocsPendingAdminReview: row.renewalPendingContractId
      ? Boolean(docsPendingByContract.get(row.renewalPendingContractId))
      : false,
    renewalChequeMatchStatus: row.renewalPendingContractId
      ? (chequeMatchByContract.get(row.renewalPendingContractId) ?? null)
      : null,
    renewalChequeMatchNote: row.renewalPendingContractId
      ? (chequeMatchNoteByContract.get(row.renewalPendingContractId) ?? null)
      : null,
    renewalChequeMatchName: row.renewalPendingContractId
      ? (chequeMatchNameByContract.get(row.renewalPendingContractId) ?? null)
      : null,
    renewalChequeMatchAt: row.renewalPendingContractId
      ? (chequeMatchAtByContract.get(row.renewalPendingContractId) ?? null)
      : null,
  }));
  const leaseAlertName = (row: (typeof leaseItems)[number]) =>
    [row.reference, row.propertyNameAr || row.propertyNameEn, row.unitCode, row.tenantName]
      .filter(Boolean)
      .join(' · ');
  const reservationAlertName = (row: (typeof reservationRows)[number]) =>
    [row.propertyNameAr || row.propertyNameEn, row.unitCode, row.tenantName].filter(Boolean).join(' · ') ||
    row.id.slice(0, 8);
  const labelled = (rows: typeof leaseItems) =>
    rows.map((row) => ({ ...row, name: leaseAlertName(row) || row.id.slice(0, 8) }));
  const [vacancyTasks, vacancyMaintenance, vacancyLegal, vacancyExpenses] = vacancyCounts;

  return {
    users: userRows,
    vendors: vendorRows,
    maintenanceTickets: ticketRows,
    leases: leaseItems,
    cancelRequestedLeases: labelled(leaseItems.filter((row) => row.status === 'cancel_requested')),
    clearancePendingLeases: labelled(leaseItems.filter((row) => row.status === 'clearance_pending')),
    renewalDocsReviewLeases: labelled(
      leaseItems.filter(
        (row) => Boolean(row.renewalPendingContractId) && row.renewalDocsPendingAdminReview,
      ),
    ),
    renewalPendingLeases: labelled(
      leaseItems.filter(
        (row) =>
          Boolean(row.renewalPendingContractId) &&
          !row.renewalDocsPendingAdminReview &&
          row.renewalChequeMatchStatus !== 'returned_to_admin',
      ),
    ),
    chequeMatchReturnLeases: labelled(
      leaseItems.filter((row) => row.renewalChequeMatchStatus === 'returned_to_admin'),
    ),
    /** Incomplete transactions the owner can resume (renewals + unpaid booking holds). */
    transactionDrafts: [
      ...incompleteRenewalRows.map((row) => ({
        id: row.id,
        kind: 'renewal' as const,
        status: row.status,
        reference: row.reference,
        leaseId: row.leaseId,
        unitId: row.unitId,
        updatedAt: row.updatedAt.toISOString(),
        name: `${row.reference || row.id.slice(0, 8)} · ${row.propertyNameAr || row.propertyNameEn || ''} · ${row.tenantName || ''}`.trim(),
        href: `/owner/contracts/${row.id}`,
        resumeHref: `/owner/leasing/${row.leaseId}/renew`,
      })),
      ...reservationRows
        .filter((row) => row.status === 'pending' && !row.depositPaidAt)
        .slice(0, 20)
        .map((row) => ({
          id: row.id,
          kind: 'booking' as const,
          status: row.status,
          reference: null as string | null,
          leaseId: null as string | null,
          unitId: row.unitId,
          updatedAt: null as string | null,
          name: reservationAlertName(row),
          href: `/owner/bookings?focus=${row.id}`,
          resumeHref: `/owner/bookings?focus=${row.id}`,
        })),
    ],
    invoices: invoiceRows,
    contractTemplates: templateRows,
    reservations: reservationRows.map((row) => ({
      ...row,
      name: reservationAlertName(row),
    })),
    // Accountant queue: deposit already paid by the guest, still pending owner/accountant confirm.
    // Unpaid owner invites stay out of this queue (they wait on the tenant payment link).
    pendingDepositReservations: reservationRows
      .filter((row) => row.status === 'pending' && Boolean(row.depositPaidAt))
      .map((row) => ({ ...row, name: reservationAlertName(row) })),
    confirmedReservations: reservationRows
      .filter((row) => row.status === 'confirmed')
      .map((row) => ({ ...row, name: reservationAlertName(row) })),
    ledgerAccounts: accountRows,
    vacancyFollowUps: {
      tasks: Number(vacancyTasks[0]?.value ?? 0),
      maintenance: Number(vacancyMaintenance[0]?.value ?? 0),
      legal: Number(vacancyLegal[0]?.value ?? 0),
      expenses: Number(vacancyExpenses[0]?.value ?? 0),
    },
  };
}
