import 'server-only';
import { cookies } from 'next/headers';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { hasPermission, verifySessionToken, type SessionClaims } from '@bhd-r/authz';
import {
  approvalRequests,
  bookingReviews,
  contracts,
  parties,
  properties,
  reservations,
  stayBookingStatusHistory,
  stayBookings,
  units,
} from '@bhd-r/db';
import { canReviewGuests } from '@/lib/booking-reviews-neon';
import {
  EMPTY_PENDING_APPROVALS,
  type PendingApprovalItem,
  type PendingApprovals,
} from '@/lib/pending-approvals-shared';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import {
  chequesAwaitingAccountant,
  documentsAwaitingManagement,
  documentsToVerify,
  leaseJourneyPhase,
  phaseWaitsOn,
  postHandoverGap,
  type ReservationLifecycle,
} from '@/lib/lease-reservation-lifecycle';
import { ownerPartyScope, withinViewerTenant } from '@/lib/portal-ops-data';
import { requireSessionSecret } from '@/lib/runtime-env';
import {
  canDecideDepositRefunds,
  canPayDepositRefunds,
  loadDepositRefundQueue,
} from '@/lib/stay-deposit-refund-neon';
import {
  loadOpenClaimQueue,
  loadOpenComplaintQueue,
  type DepositClaimQueueRow,
} from '@/lib/stay-deposit-claims-neon';
import { canDecideUnitSale, listSaleDecisionUnits } from '@/lib/unit-sale-decision-neon';
import { unreadLegalCases } from '@/lib/legal-case-neon';
import { tenantRequestApprovalItems } from '@/lib/tenant-requests-neon';
import { viewingRequestApprovalItems } from '@/lib/viewing-requests-neon';
import { withTimeoutFallback } from '@/lib/with-timeout';

const ITEM_LIMIT = 50;
/** How long after check-out the host is reminded to rate the guest. */
const GUEST_REVIEW_REMINDER_DAYS = 60;

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value.toISOString();
}

/** Cases with unread messages or updates from the lawyer (for the team) or the team (for the lawyer). */
async function legalItems(claims: SessionClaims): Promise<PendingApprovalItem[]> {
  const cases = await unreadLegalCases(claims).catch(() => []);
  return cases.map((item) => ({
    kind: 'legal_message' as const,
    id: item.id,
    reference: item.reference,
    propertyId: '',
    propertyNameAr: item.title,
    propertyNameEn: item.title,
    unitCode: null,
    party: item.counterpartyName,
    contractType: null,
    fromOn: null,
    requestedAt: item.lastActivityAt,
    unread: item.unread,
  }));
}

function withLegal(base: PendingApprovals, legal: PendingApprovalItem[]): PendingApprovals {
  if (!legal.length) return base;
  return { ...base, items: [...legal, ...base.items], total: base.total + legal.length };
}

function queueItem(
  kind: 'deposit_claim' | 'deposit_complaint',
  row: DepositClaimQueueRow,
  id: string,
): PendingApprovalItem {
  return {
    kind,
    id,
    reference: row.claimReference || row.reference,
    propertyId: row.propertyId,
    propertyNameAr: row.propertyNameAr,
    propertyNameEn: row.propertyNameEn,
    unitCode: null,
    party: row.party,
    contractType: null,
    fromOn: null,
    requestedAt: row.since,
    claimPhase: row.claimStatus === 'with_accountant' ? 'with_accountant' : 'with_owner',
  };
}

/**
 * Contracts awaiting signature (for users with `contract.sign`), stay booking requests awaiting
 * approval (for users with `stay.booking.manage`), paid rent or purchase bookings awaiting their
 * final contract (for users with `reservation.manage`), deposit refunds awaiting the host's
 * decision or the accountant's transfer, and departed guests the host has not rated yet, oldest
 * first, after legal cases with unread messages. Owner-scoped users only see their own properties.
 */
export async function loadPendingApprovals(claims: SessionClaims): Promise<PendingApprovals> {
  const [queue, legal, requests, viewings, maintenance] = await Promise.all([
    loadApprovalQueue(claims),
    legalItems(claims),
    tenantRequestApprovalItems(claims).catch(() => [] as PendingApprovalItem[]),
    viewingRequestApprovalItems(claims).catch(() => [] as PendingApprovalItem[]),
    maintenanceInvoiceItems(claims).catch(() => [] as PendingApprovalItem[]),
  ]);
  const merged = withLegal(queue, [...legal, ...requests, ...viewings, ...maintenance]);
  if (!viewings.length) return merged;
  return {
    ...merged,
    viewings: viewings.length,
    total: merged.total,
  };
}

async function maintenanceInvoiceItems(claims: SessionClaims): Promise<PendingApprovalItem[]> {
  const orgId = claims.organizationId;
  if (!orgId || !hasPermission(claims, 'payment.record')) return [];
  const scoped = ownerPartyScope(claims);
  const { invoices, leases, operationalRequests } = await import('@bhd-r/db');
  return withinViewerTenant(claims, async (tx) => {
    const rows = await tx
      .select({
        id: operationalRequests.id,
        reference: invoices.invoiceNumber,
        propertyId: properties.id,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        party: parties.displayName,
        requestedAt: invoices.createdAt,
        totalMinor: invoices.totalMinor,
        paidMinor: invoices.paidMinor,
        currency: invoices.currency,
        transfer: sql<string | null>`${operationalRequests.metadata}->'charge'->'transfer'->>'status'`,
      })
      .from(operationalRequests)
      .innerJoin(
        invoices,
        and(
          eq(invoices.organizationId, operationalRequests.organizationId),
          sql`${invoices.id}::text = ${operationalRequests.metadata}->'charge'->>'invoiceId'`,
        ),
      )
      .innerJoin(leases, eq(leases.id, invoices.leaseId))
      .innerJoin(units, eq(units.id, leases.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .leftJoin(parties, eq(parties.id, invoices.tenantPartyId))
      .where(
        and(
          eq(operationalRequests.organizationId, orgId),
          eq(operationalRequests.type, 'maintenance'),
          inArray(invoices.status, ['issued', 'partially_paid', 'overdue']),
          ne(operationalRequests.status, 'cancelled'),
          ne(operationalRequests.status, 'rejected'),
          ...(scoped ? [eq(properties.ownerPartyId, scoped)] : []),
        ),
      )
      .orderBy(asc(invoices.createdAt))
      .limit(ITEM_LIMIT);
    return rows.map((row) => ({
      kind: 'maintenance_invoice' as const,
      id: row.id,
      reference: row.reference,
      propertyId: row.propertyId,
      propertyNameAr: row.propertyNameAr,
      propertyNameEn: row.propertyNameEn,
      unitCode: row.unitCode,
      party: row.party,
      contractType: null,
      fromOn: null,
      requestedAt: iso(row.requestedAt) ?? '',
      amountMinor: (row.totalMinor - row.paidMinor).toString(),
      currency: row.currency,
      transferPending: row.transfer === 'pending',
    }));
  });
}

async function loadApprovalQueue(claims: SessionClaims): Promise<PendingApprovals> {
  const orgId = claims.organizationId;
  const canSign = hasPermission(claims, 'contract.sign');
  const canDecideRenewalTerms =
    canSign || hasPermission(claims, 'lease.update') || hasPermission(claims, 'contract.create');
  const canManageBookings =
    hasPermission(claims, 'stay.booking.manage') && hasPermission(claims, 'contract.create');
  const canManageReservations = hasPermission(claims, 'reservation.manage');
  const canReviewCheques = hasPermission(claims, 'cheque.review');
  const canDecideRefunds = canDecideDepositRefunds(claims);
  const canPayRefunds = canPayDepositRefunds(claims);
  const canDecideSale = canDecideUnitSale(claims);
  const canRateGuests = canReviewGuests(claims);
  const complaints = (
    await loadOpenComplaintQueue(claims, ITEM_LIMIT).catch(() => [] as DepositClaimQueueRow[])
  ).map((row) => queueItem('deposit_complaint', row, row.claimId));
  if (
    !orgId ||
    (!canSign &&
      !canDecideRenewalTerms &&
      !canManageBookings &&
      !canManageReservations &&
      !canReviewCheques &&
      !canDecideRefunds &&
      !canPayRefunds &&
      !canDecideSale &&
      !canRateGuests)
  ) {
    return complaints.length
      ? {
          ...EMPTY_PENDING_APPROVALS,
          items: complaints,
          refunds: complaints.length,
          total: complaints.length,
        }
      : EMPTY_PENDING_APPROVALS;
  }
  const ownerPartyId = ownerPartyScope(claims);

  return withinViewerTenant(claims, async (tx) => {
    const contractQuery = canSign
      ? tx
          .select({
            id: contracts.id,
            reference: contracts.reference,
            propertyId: properties.id,
            propertyNameAr: properties.nameAr,
            propertyNameEn: properties.nameEn,
            unitCode: units.code,
            party: parties.displayName,
            contractType: sql<string | null>`${contracts.payloadSnapshot}->'contract'->>'type'`,
            contractKind: contracts.kind,
            fromOn: sql<string | null>`${contracts.payloadSnapshot}->>'startsOn'`,
            requestedAt: approvalRequests.createdAt,
          })
          .from(approvalRequests)
          .innerJoin(contracts, eq(contracts.id, approvalRequests.resourceId))
          .innerJoin(units, eq(units.id, contracts.unitId))
          .innerJoin(properties, eq(properties.id, units.propertyId))
          .leftJoin(parties, eq(parties.id, contracts.tenantPartyId))
          .where(
            and(
              eq(approvalRequests.organizationId, orgId),
              eq(approvalRequests.resourceType, 'contract'),
              inArray(approvalRequests.status, ['pending', 'on_hold']),
              ne(contracts.status, 'void'),
              ne(contracts.status, 'signed'),
              ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
            ),
          )
          .orderBy(asc(approvalRequests.createdAt))
          .limit(ITEM_LIMIT)
      : Promise.resolve([]);

    const bookingQuery = canManageBookings
      ? tx
          .select({
            id: stayBookings.id,
            reference: stayBookings.referenceCode,
            propertyId: properties.id,
            propertyNameAr: properties.nameAr,
            propertyNameEn: properties.nameEn,
            unitCode: units.code,
            party: sql<
              string | null
            >`${stayBookings.pricingSnapshotJson}->'guestContact'->>'displayName'`,
            fromOn: stayBookings.checkInOn,
            requestedAt: stayBookings.createdAt,
            updatedAt: stayBookings.updatedAt,
            status: stayBookings.status,
            rescheduleStatus: sql<
              string | null
            >`${stayBookings.pricingSnapshotJson}->'pendingReschedule'->>'status'`,
          })
          .from(stayBookings)
          .innerJoin(properties, eq(properties.id, stayBookings.propertyId))
          .leftJoin(units, eq(units.id, stayBookings.unitId))
          .where(
            and(
              eq(stayBookings.organizationId, orgId),
              ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
              sql`(
                ${stayBookings.status} = 'request_pending'
                or (
                  ${stayBookings.pricingSnapshotJson}->'pendingReschedule'->>'status' = 'awaiting_owner'
                )
                or (
                  ${stayBookings.status} in ('confirmed', 'paid', 'pre_arrival')
                  and ${stayBookings.createdAt} > now() - interval '7 days'
                  and coalesce(${stayBookings.pricingSnapshotJson}->'pendingReschedule'->>'status', '') <> 'awaiting_owner'
                )
              )`,
            ),
          )
          .orderBy(asc(stayBookings.createdAt))
          .limit(ITEM_LIMIT)
      : Promise.resolve([]);
    const reservationQuery =
      canManageReservations || canReviewCheques
        ? tx
            .select({
              id: reservations.id,
              reference: sql<string | null>`${reservations.termsSnapshot}->>'referenceCode'`,
              mode: sql<string | null>`${reservations.termsSnapshot}->>'mode'`,
              propertyId: properties.id,
              propertyNameAr: properties.nameAr,
              propertyNameEn: properties.nameEn,
              unitCode: units.code,
              party: sql<string | null>`${reservations.termsSnapshot}->'contact'->>'fullName'`,
              depositMinor: sql<string | null>`${reservations.termsSnapshot}->>'depositMinor'`,
              currency: reservations.currency,
              paidAt: sql<string>`${reservations.termsSnapshot}->>'depositPaidAt'`,
              status: reservations.status,
              esignAt: sql<string | null>`${reservations.termsSnapshot}->'esign'->>'signedAt'`,
              lifecycle: sql<ReservationLifecycle | null>`${reservations.termsSnapshot}->'lifecycle'`,
            })
            .from(reservations)
            .innerJoin(units, eq(units.id, reservations.unitId))
            .innerJoin(properties, eq(properties.id, units.propertyId))
            .where(
              and(
                eq(reservations.organizationId, orgId),
                inArray(reservations.status, ['confirmed', 'converted']),
                sql`${reservations.termsSnapshot}->>'depositPaidAt' is not null`,
                sql`(
                ${reservations.termsSnapshot}->'lifecycle'->'handover' is null
                or (
                  coalesce(${reservations.termsSnapshot}->>'mode', 'rent') <> 'sale'
                  and (
                    coalesce(${reservations.termsSnapshot}->'lifecycle'->'handover'->>'electricityReading', '') = ''
                    or coalesce(${reservations.termsSnapshot}->'lifecycle'->'handover'->>'waterReading', '') = ''
                    or ${reservations.termsSnapshot}->'lifecycle'->'municipalRegistration' is null
                    or coalesce(
                      ${reservations.termsSnapshot}->'lifecycle'->'contractDraft'->'lease'->'terms'->>'electricityReadingPhoto',
                      ''
                    ) = ''
                    or coalesce(
                      ${reservations.termsSnapshot}->'lifecycle'->'contractDraft'->'lease'->'terms'->>'waterReadingPhoto',
                      ''
                    ) = ''
                  )
                )
              )`,
                ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
              ),
            )
            .orderBy(asc(reservations.updatedAt))
            .limit(ITEM_LIMIT)
        : Promise.resolve([]);
    const refundQuery =
      canDecideRefunds || canPayRefunds
        ? loadDepositRefundQueue(tx, orgId, { ownerPartyId, limit: ITEM_LIMIT })
        : Promise.resolve([]);
    // Hosts: claims waiting on owner. Accountants: claims referred to accounting.
    const claimQuery = (() => {
      if (canDecideRefunds && canPayRefunds) {
        return loadOpenClaimQueue(tx, orgId, {
          ownerPartyId,
          limit: ITEM_LIMIT,
          statuses: ['open', 'with_accountant'],
        });
      }
      if (canDecideRefunds) {
        return loadOpenClaimQueue(tx, orgId, {
          ownerPartyId,
          limit: ITEM_LIMIT,
          statuses: ['open'],
        });
      }
      if (canPayRefunds) {
        return loadOpenClaimQueue(tx, orgId, {
          ownerPartyId,
          limit: ITEM_LIMIT,
          statuses: ['with_accountant'],
        });
      }
      return Promise.resolve([]);
    })();
    const saleQuery = canDecideSale
      ? listSaleDecisionUnits(tx, orgId, { ownerPartyId, limit: ITEM_LIMIT })
      : Promise.resolve([]);
    const departedAt = sql<Date | string | null>`(
      select max(${stayBookingStatusHistory.createdAt}) from ${stayBookingStatusHistory}
      where ${stayBookingStatusHistory.bookingId} = ${stayBookings.id}
        and ${stayBookingStatusHistory.toStatus} = 'checked_out'
    )`;
    const reviewQuery = canRateGuests
      ? tx
          .select({
            id: stayBookings.id,
            reference: stayBookings.referenceCode,
            propertyId: properties.id,
            propertyNameAr: properties.nameAr,
            propertyNameEn: properties.nameEn,
            unitCode: units.code,
            party: sql<
              string | null
            >`${stayBookings.pricingSnapshotJson}->'guestContact'->>'displayName'`,
            fromOn: stayBookings.checkOutOn,
            departedAt,
            updatedAt: stayBookings.updatedAt,
          })
          .from(stayBookings)
          .innerJoin(properties, eq(properties.id, stayBookings.propertyId))
          .leftJoin(units, eq(units.id, stayBookings.unitId))
          .where(
            and(
              eq(stayBookings.organizationId, orgId),
              inArray(stayBookings.status, ['checked_out', 'closed']),
              sql`coalesce(${departedAt}, ${stayBookings.updatedAt}) > now() - make_interval(days => ${GUEST_REVIEW_REMINDER_DAYS})`,
              sql`not exists (
                select 1 from ${bookingReviews}
                where ${bookingReviews.bookingId} = ${stayBookings.id}
                  and ${bookingReviews.direction} = 'host_to_guest'
              )`,
              ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
            ),
          )
          .orderBy(asc(stayBookings.checkOutOn))
          .limit(ITEM_LIMIT)
      : Promise.resolve([]);
    const renewalTermQuery = canDecideRenewalTerms
      ? tx
          .select({
            id: contracts.id,
            reference: contracts.reference,
            propertyId: properties.id,
            propertyNameAr: properties.nameAr,
            propertyNameEn: properties.nameEn,
            unitCode: units.code,
            party: parties.displayName,
            proposedAt: sql<
              string | null
            >`${contracts.payloadSnapshot}->'tenantTermProposal'->>'proposedAt'`,
            proposedEndsOn: sql<
              string | null
            >`${contracts.payloadSnapshot}->'tenantTermProposal'->>'endsOn'`,
          })
          .from(contracts)
          .innerJoin(units, eq(units.id, contracts.unitId))
          .innerJoin(properties, eq(properties.id, units.propertyId))
          .leftJoin(parties, eq(parties.id, contracts.tenantPartyId))
          .where(
            and(
              eq(contracts.organizationId, orgId),
              eq(contracts.kind, 'renewal'),
              inArray(contracts.status, ['sent', 'partially_signed']),
              sql`${contracts.payloadSnapshot}->'tenantTermProposal'->>'status' = 'pending'`,
              ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
            ),
          )
          .orderBy(
            asc(
              sql`coalesce((${contracts.payloadSnapshot}->'tenantTermProposal'->>'proposedAt')::timestamptz, ${contracts.updatedAt})`,
            ),
          )
          .limit(ITEM_LIMIT)
      : Promise.resolve([]);
    const renewalDocsQuery = canDecideRenewalTerms
      ? tx
          .select({
            id: contracts.id,
            reference: contracts.reference,
            propertyId: properties.id,
            propertyNameAr: properties.nameAr,
            propertyNameEn: properties.nameEn,
            unitCode: units.code,
            party: parties.displayName,
            completedAt: sql<
              string | null
            >`${contracts.payloadSnapshot}->'electronicDocumentation'->>'completedAt'`,
          })
          .from(contracts)
          .innerJoin(units, eq(units.id, contracts.unitId))
          .innerJoin(properties, eq(properties.id, units.propertyId))
          .leftJoin(parties, eq(parties.id, contracts.tenantPartyId))
          .where(
            and(
              eq(contracts.organizationId, orgId),
              eq(contracts.kind, 'renewal'),
              eq(contracts.status, 'signed'),
              sql`${contracts.payloadSnapshot}->'electronicDocumentation'->>'docsPendingAdminReview' = 'true'`,
              ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
            ),
          )
          .orderBy(asc(contracts.updatedAt))
          .limit(ITEM_LIMIT)
      : Promise.resolve([]);
    const chequeMatchReturnQuery = canDecideRenewalTerms
      ? tx
          .select({
            id: contracts.id,
            reference: contracts.reference,
            propertyId: properties.id,
            propertyNameAr: properties.nameAr,
            propertyNameEn: properties.nameEn,
            unitCode: units.code,
            party: parties.displayName,
            returnedAt: sql<string | null>`${contracts.payloadSnapshot}->'chequeMatch'->>'accountantAt'`,
          })
          .from(contracts)
          .innerJoin(units, eq(units.id, contracts.unitId))
          .innerJoin(properties, eq(properties.id, units.propertyId))
          .leftJoin(parties, eq(parties.id, contracts.tenantPartyId))
          .where(
            and(
              eq(contracts.organizationId, orgId),
              eq(contracts.kind, 'renewal'),
              eq(contracts.status, 'signed'),
              sql`${contracts.payloadSnapshot}->'chequeMatch'->>'status' = 'returned_to_admin'`,
              ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
            ),
          )
          .orderBy(asc(contracts.updatedAt))
          .limit(ITEM_LIMIT)
      : Promise.resolve([]);

    const [
      contractRows,
      renewalTermRows,
      renewalDocsRows,
      chequeMatchReturnRows,
      bookingRows,
      reservationRows,
      refundRows,
      claimRows,
      saleRows,
      reviewRows,
    ] = await Promise.all([
      contractQuery,
      renewalTermQuery,
      renewalDocsQuery,
      chequeMatchReturnQuery,
      bookingQuery,
      reservationQuery,
      refundQuery,
      claimQuery,
      saleQuery,
      reviewQuery,
    ]);
    const depositItems = [
      ...claimRows.map((row) => queueItem('deposit_claim', row, row.bookingId)),
      ...complaints,
    ];
    const refundItems = refundRows.filter((row) =>
      row.step === 'decision' ? canDecideRefunds : canPayRefunds,
    );

    const items: PendingApprovalItem[] = [
      ...contractRows.map((row) => ({
        kind: 'contract' as const,
        id: row.id,
        reference: row.reference ?? row.id.slice(0, 8).toUpperCase(),
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.party,
        contractType: row.contractType === 'sale' ? ('sale' as const) : ('lease' as const),
        contractKind: row.contractKind ?? 'initial',
        fromOn: row.fromOn ? row.fromOn.slice(0, 10) : null,
        requestedAt: iso(row.requestedAt) ?? '',
      })),
      ...renewalTermRows.map((row) => ({
        kind: 'renewal_term' as const,
        id: row.id,
        reference: row.reference ?? row.id.slice(0, 8).toUpperCase(),
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.party,
        contractType: 'lease' as const,
        contractKind: 'renewal' as const,
        fromOn: row.proposedEndsOn,
        requestedAt: row.proposedAt ?? '',
      })),
      ...renewalDocsRows.map((row) => ({
        kind: 'renewal_docs' as const,
        id: row.id,
        reference: row.reference ?? row.id.slice(0, 8).toUpperCase(),
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.party,
        contractType: 'lease' as const,
        contractKind: 'renewal' as const,
        fromOn: null,
        requestedAt: row.completedAt ?? '',
      })),
      ...chequeMatchReturnRows.map((row) => ({
        kind: 'cheque_match_return' as const,
        id: row.id,
        reference: row.reference ?? row.id.slice(0, 8).toUpperCase(),
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.party,
        contractType: 'lease' as const,
        contractKind: 'renewal' as const,
        fromOn: null,
        requestedAt: row.returnedAt ?? '',
      })),
      ...bookingRows.map((row) => ({
        kind: 'stay_booking' as const,
        id: row.id,
        reference: row.reference,
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.party,
        contractType: null,
        fromOn: iso(row.fromOn)?.slice(0, 10) ?? null,
        requestedAt:
          row.rescheduleStatus === 'awaiting_owner'
            ? (iso(row.updatedAt) ?? iso(row.requestedAt) ?? '')
            : (iso(row.requestedAt) ?? ''),
        stayPhase:
          row.rescheduleStatus === 'awaiting_owner'
            ? ('reschedule' as const)
            : row.status === 'request_pending'
              ? ('request' as const)
              : ('confirmed' as const),
      })),
      ...reservationRows
        .flatMap((row) => {
          const phase = leaseJourneyPhase({
            status: row.status,
            depositPaidAt: row.paidAt,
            esignSignedAt: row.esignAt,
            lifecycle: row.lifecycle,
          });
          const verify = documentsToVerify(row.lifecycle).length > 0;
          const docsPending = documentsAwaitingManagement(row.lifecycle);
          const chequesPending = chequesAwaitingAccountant(row.lifecycle);
          const postHandover =
            row.mode === 'sale' ? null : postHandoverGap(row.lifecycle ?? undefined);
          const waitsOwner = phaseWaitsOn(phase) === 'owner';
          // Management: docs / other owner steps. Accountant: cheque intake (even without reservation.manage).
          const forManagement =
            canManageReservations &&
            (waitsOwner || verify || postHandover || docsPending || chequesPending);
          const forAccountant =
            canReviewCheques && chequesPending && phase === 'awaiting_documents_review';
          if (!forManagement && !forAccountant) return [];
          // Accountant-only viewers only see cheque intake; managers always see the booking step.
          if (!canManageReservations && forAccountant) {
            return [
              {
                ...row,
                phase,
                verify,
                postHandover,
                docsPending: false,
                chequesPending: true,
              },
            ];
          }
          return [
            {
              ...row,
              phase,
              verify,
              postHandover,
              docsPending,
              chequesPending,
            },
          ];
        })
        .map((row) => ({
          kind: 'lease_reservation' as const,
          phase: row.phase,
          verifyDocuments: row.verify,
          docsAwaitingManagement: row.docsPending,
          chequesAwaitingAccountant: row.chequesPending,
          postHandoverDetails: row.postHandover,
          id: row.id,
          reference: row.reference ?? row.id.slice(0, 8).toUpperCase(),
          propertyId: row.propertyId,
          propertyNameAr: row.propertyNameAr,
          propertyNameEn: row.propertyNameEn,
          unitCode: row.unitCode,
          party: row.party,
          contractType: row.mode === 'sale' ? ('sale' as const) : ('lease' as const),
          fromOn: null,
          requestedAt: row.paidAt,
          amountMinor: row.depositMinor,
          currency: row.currency,
        })),
      ...refundItems.map((row) => ({
        kind: row.step === 'decision' ? ('deposit_refund' as const) : ('refund_transfer' as const),
        id: row.bookingId,
        reference: row.reference,
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.party,
        contractType: null,
        fromOn: null,
        requestedAt: row.since,
        amountMinor: row.dueMinor,
        currency: row.currency,
      })),
      ...depositItems,
      ...saleRows.map((row) => ({
        kind: 'sale_decision' as const,
        id: row.unitId,
        reference: row.unitCode ?? row.unitId.slice(0, 8).toUpperCase(),
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.tenant,
        contractType:
          row.reason === 'sold' || row.question === 'keep_selling'
            ? ('sale' as const)
            : ('lease' as const),
        fromOn: null,
        requestedAt: row.leasedSince,
        decision:
          row.question === 'keep_selling'
            ? ('keep_selling' as const)
            : row.reason === 'sold'
              ? ('hide_sold' as const)
              : ('hide_leased' as const),
      })),
      ...reviewRows.map((row) => ({
        kind: 'guest_review' as const,
        id: row.id,
        reference: row.reference,
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.party,
        contractType: null,
        fromOn: iso(row.fromOn)?.slice(0, 10) ?? null,
        requestedAt: iso(row.departedAt) ?? iso(row.updatedAt) ?? '',
      })),
    ].sort((a, b) => {
      const rank = (item: PendingApprovalItem) => (item.kind === 'cheque_match_return' ? 0 : 1);
      return rank(a) - rank(b) || a.requestedAt.localeCompare(b.requestedAt);
    });

    return {
      items,
      contracts: contractRows.length + renewalTermRows.length + renewalDocsRows.length + chequeMatchReturnRows.length,
      bookings: bookingRows.length,
      viewings: 0,
      reservations: items.filter((item) => item.kind === 'lease_reservation').length,
      refunds: refundItems.length + depositItems.length,
      reviews: reviewRows.length,
      total: items.length,
    };
  });
}

/** Same list for the signed-in viewer of a server component; empty on timeout or error. */
export async function loadViewerPendingApprovals(): Promise<PendingApprovals> {
  if (!hasDatabaseUrl()) return EMPTY_PENDING_APPROVALS;
  const token = (await cookies()).get('bhd_r_session')?.value;
  if (!token) return EMPTY_PENDING_APPROVALS;
  try {
    const claims = await verifySessionToken(token, requireSessionSecret());
    return await withTimeoutFallback(
      loadPendingApprovals(claims),
      6_000,
      EMPTY_PENDING_APPROVALS,
      'pending-approvals-neon',
    );
  } catch {
    return EMPTY_PENDING_APPROVALS;
  }
}
