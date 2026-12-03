import 'server-only';
import { cookies } from 'next/headers';
import { and, asc, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { verifySessionToken, type SessionClaims } from '@bhd-r/authz';
import {
  addresses,
  approvalRequests,
  contracts,
  createDatabase,
  expenses,
  holds,
  invoices,
  leases,
  maintenanceTickets,
  parties,
  partyRoles,
  properties,
  reservations,
  salesDeals,
  stayBookings,
  stayPaymentIntents,
  stayProfiles,
  units,
  type Database,
} from '@bhd-r/db';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { applySessionSettings, viewerTenantSettings } from '@/lib/db-session-settings';
import { scopedOwnerParty } from '@/lib/portal-access';
import { loadOpsContextExtras } from '@/lib/portal-ops-context-extras';
import {
  aggregateOfferingChannels,
  unitOfferingChannels,
} from '@/lib/property-offering-channels';
import {
  aggregatePropertyOccupancy,
  type PropertyOpsOccupancy,
} from '@/lib/property-ops-status';
import { unpaidPublicDepositCheckoutSql } from '@/lib/public-booking-neon';
import { requireSessionSecret } from '@/lib/runtime-env';
import type { PortalRole } from '@/lib/types';

type DbHandle = { db: Database };
const globalForDb = globalThis as unknown as { __bhdRWebDb?: DbHandle };
const globalForOpsContext = globalThis as unknown as {
  __bhdROpsContextCache?: {
    key: string;
    at: number;
    value: Record<string, unknown>;
  };
};
const OPS_CONTEXT_TTL_MS = 20_000;

function sessionSecret(): Uint8Array {
  return requireSessionSecret();
}

function getSharedDatabase(): DbHandle {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  if (!globalForDb.__bhdRWebDb) {
    const { db } = createDatabase(url, { max: 8 });
    globalForDb.__bhdRWebDb = { db };
  }
  return globalForDb.__bhdRWebDb;
}

export function ownerPartyScope(claims: SessionClaims): string | null {
  return scopedOwnerParty(claims);
}

export async function readClaims(): Promise<SessionClaims | null> {
  const token = (await cookies()).get('bhd_r_session')?.value;
  if (!token) return null;
  try {
    return await verifySessionToken(token, sessionSecret());
  } catch {
    return null;
  }
}

export async function withinViewerTenant<T>(
  claims: SessionClaims,
  work: (tx: Parameters<Parameters<Database['transaction']>[0]>[0]) => Promise<T>,
): Promise<T> {
  const { db } = getSharedDatabase();
  return db.transaction(async (transaction) => {
    // Cap every ops txn — owner properties used to hang minutes under pool contention.
    await applySessionSettings(transaction, {
      statement_timeout: '6000',
      ...viewerTenantSettings(claims),
    });
    return work(transaction);
  });
}

async function listProperties(claims: SessionClaims): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const ownerPartyId = ownerPartyScope(claims);
    const orgId = claims.organizationId!;
    const rows = await transaction
      .select({
        id: properties.id,
        nameAr: properties.nameAr,
        nameEn: properties.nameEn,
        kind: properties.kind,
        category: properties.category,
        status: properties.status,
        defaultCurrency: properties.defaultCurrency,
        serialNumber: properties.serialNumber,
        createdAt: properties.createdAt,
        ownerName: parties.displayName,
        governorate: addresses.governorate,
        wilayat: addresses.wilayat,
        city: addresses.city,
        street: addresses.street,
      })
      .from(properties)
      .leftJoin(parties, eq(parties.id, properties.ownerPartyId))
      .leftJoin(addresses, eq(addresses.id, properties.addressId))
      .where(
        and(
          eq(properties.organizationId, orgId),
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
          ne(properties.status, 'archived'),
        ),
      );

    if (rows.length === 0) return [];

    const propertyIds = rows.map((row) => row.id);

    // Keep these sequential inside one transaction (single connection).
    const unitCounts = await transaction
      .select({
        propertyId: units.propertyId,
        value: count(),
      })
      .from(units)
      .where(and(eq(units.organizationId, orgId), inArray(units.propertyId, propertyIds)))
      .groupBy(units.propertyId);

    // Prefer building-scoped cover; otherwise lowest-position media on any unit.
    const coverRaw = await transaction.execute(sql`
      select distinct on (u.property_id)
        u.property_id as "propertyId",
        um.media_asset_id as "mediaAssetId"
      from unit_media um
      inner join units u on u.id = um.unit_id
      inner join media_assets ma on ma.id = um.media_asset_id
      where um.organization_id = ${orgId}
        and u.property_id in (${sql.join(
          propertyIds.map((id) => sql`${id}`),
          sql`, `,
        )})
      order by
        u.property_id,
        case when ma.metadata->>'galleryScope' = 'building' then 0 else 1 end,
        um.position asc
    `);

    const byProperty = new Map(unitCounts.map((row) => [row.propertyId, Number(row.value)]));
    const coverByProperty = new Map<string, string>();
    const coverList = (
      Array.isArray(coverRaw) ? coverRaw : ((coverRaw as { rows?: unknown[] }).rows ?? [])
    ) as Array<{ propertyId?: string; mediaAssetId?: string }>;
    for (const row of coverList) {
      if (row?.propertyId && row?.mediaAssetId) {
        coverByProperty.set(row.propertyId, `/api/owner/media/${row.mediaAssetId}`);
      }
    }

    const purposeRows = await transaction
      .select({
        unitId: units.id,
        propertyId: units.propertyId,
        listingPurpose: units.listingPurpose,
      })
      .from(units)
      .where(and(eq(units.organizationId, orgId), inArray(units.propertyId, propertyIds)));

    const stayChannelRows = await transaction
      .select({
        unitId: units.id,
        propertyId: units.propertyId,
        publishStatus: stayProfiles.publishStatus,
        enabled: stayProfiles.enabled,
      })
      .from(stayProfiles)
      .innerJoin(units, eq(units.id, stayProfiles.unitId))
      .where(and(eq(stayProfiles.organizationId, orgId), inArray(units.propertyId, propertyIds)));

    const stayUnitIds = new Set<string>();
    for (const row of stayChannelRows) {
      // Count only units with daily-stay actually on (enabled or published).
      if (!row.enabled && row.publishStatus !== 'published') continue;
      stayUnitIds.add(row.unitId);
    }

    const unitFactsByProperty = new Map<
      string,
      Array<{ unitId: string; purpose: string | null; hasDailyStay: boolean }>
    >();
    for (const row of purposeRows) {
      const list = unitFactsByProperty.get(row.propertyId) ?? [];
      list.push({
        unitId: row.unitId,
        purpose: row.listingPurpose,
        hasDailyStay: stayUnitIds.has(row.unitId),
      });
      unitFactsByProperty.set(row.propertyId, list);
    }

    const channelsByProperty = new Map<string, Array<'rent' | 'sale' | 'stay'>>();
    const channelCountsByProperty = new Map<
      string,
      Partial<Record<'rent' | 'sale' | 'stay', number>>
    >();
    const channelsByUnit = new Map<string, Array<'rent' | 'sale' | 'stay'>>();
    for (const id of propertyIds) {
      const facts = unitFactsByProperty.get(id) ?? [];
      const aggregated = aggregateOfferingChannels(
        facts.map((fact) => ({ purpose: fact.purpose, hasDailyStay: fact.hasDailyStay })),
      );
      channelsByProperty.set(id, aggregated.channels);
      channelCountsByProperty.set(id, aggregated.counts);
      for (const fact of facts) {
        channelsByUnit.set(fact.unitId, unitOfferingChannels(fact.purpose, fact.hasDailyStay));
      }
    }

    const multiUnitPropertyIds = rows
      .filter((row) => row.kind === 'multi_unit')
      .map((row) => row.id);
    const childUnitRows =
      multiUnitPropertyIds.length === 0
        ? []
        : await transaction
            .select({
              id: units.id,
              propertyId: units.propertyId,
              code: units.code,
              nameAr: units.nameAr,
              nameEn: units.nameEn,
              status: units.status,
              bedrooms: units.bedrooms,
              bathrooms: units.bathrooms,
            })
            .from(units)
            .where(
              and(eq(units.organizationId, orgId), inArray(units.propertyId, multiUnitPropertyIds)),
            )
            .orderBy(asc(units.code));

    // Occupancy facts for «نشط - مؤجر / محجوز / منتهي العقد».
    const unitIdsForOcc = purposeRows.map((row) => row.unitId);
    const soldUnitIds = new Set<string>();
    const rentedUnitIds = new Set<string>();
    const reservedUnitIds = new Set<string>();
    const endedUnitIds = new Set<string>();
    if (unitIdsForOcc.length) {
      const soldRows = await transaction
        .select({ unitId: salesDeals.unitId })
        .from(salesDeals)
        .where(
          and(
            eq(salesDeals.organizationId, orgId),
            eq(salesDeals.status, 'closed_won'),
            inArray(salesDeals.unitId, unitIdsForOcc),
          ),
        );
      for (const row of soldRows) {
        if (row.unitId) soldUnitIds.add(row.unitId);
      }

      const omanToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
      const leaseRows = await transaction
        .select({
          unitId: leases.unitId,
          status: leases.status,
          endsOn: leases.endsOn,
        })
        .from(leases)
        .where(
          and(
            eq(leases.organizationId, orgId),
            inArray(leases.unitId, unitIdsForOcc),
            inArray(leases.status, [
              'draft',
              'active',
              'cancel_requested',
              'clearance_pending',
              'ended',
            ]),
          ),
        );
      for (const row of leaseRows) {
        if (!row.unitId) continue;
        const endedByDate = typeof row.endsOn === 'string' && row.endsOn < omanToday;
        if (
          row.status === 'ended' ||
          (endedByDate &&
            (row.status === 'active' ||
              row.status === 'cancel_requested' ||
              row.status === 'clearance_pending'))
        ) {
          endedUnitIds.add(row.unitId);
          continue;
        }
        if (
          row.status === 'draft' ||
          row.status === 'active' ||
          row.status === 'cancel_requested' ||
          row.status === 'clearance_pending'
        ) {
          rentedUnitIds.add(row.unitId);
        }
      }

      const signedContractRows = await transaction
        .select({ unitId: contracts.unitId })
        .from(contracts)
        .where(
          and(
            eq(contracts.organizationId, orgId),
            eq(contracts.status, 'signed'),
            inArray(contracts.kind, ['initial', 'renewal']),
            inArray(contracts.unitId, unitIdsForOcc),
          ),
        );
      for (const row of signedContractRows) {
        if (row.unitId) rentedUnitIds.add(row.unitId);
      }

      const holdRows = await transaction
        .select({ unitId: holds.unitId })
        .from(holds)
        .where(
          and(
            eq(holds.organizationId, orgId),
            eq(holds.status, 'active'),
            sql`${holds.expiresAt} > now()`,
            inArray(holds.unitId, unitIdsForOcc),
          ),
        );
      for (const row of holdRows) {
        if (row.unitId) reservedUnitIds.add(row.unitId);
      }

      const reservationRows = await transaction
        .select({ unitId: reservations.unitId })
        .from(reservations)
        .where(
          and(
            eq(reservations.organizationId, orgId),
            inArray(reservations.status, ['pending', 'confirmed']),
            sql`${reservations.expiresAt} > now()`,
            sql`not ${unpaidPublicDepositCheckoutSql()}`,
            inArray(reservations.unitId, unitIdsForOcc),
          ),
        );
      for (const row of reservationRows) {
        if (row.unitId) reservedUnitIds.add(row.unitId);
      }
    }

    const occupancyOfUnit = (unitId: string): PropertyOpsOccupancy => {
      if (soldUnitIds.has(unitId)) return 'sold';
      if (rentedUnitIds.has(unitId)) return 'rented';
      if (reservedUnitIds.has(unitId)) return 'reserved';
      if (endedUnitIds.has(unitId)) return 'contract_ended';
      return 'vacant';
    };

    const occupancyByProperty = new Map<string, PropertyOpsOccupancy>();
    for (const id of propertyIds) {
      const facts = unitFactsByProperty.get(id) ?? [];
      occupancyByProperty.set(
        id,
        aggregatePropertyOccupancy(facts.map((fact) => occupancyOfUnit(fact.unitId))),
      );
    }

    // Skip per-unit cover fan-out on the critical path — property cover is enough for the grid.
    const childUnitsByProperty = new Map<string, Array<Record<string, unknown>>>();
    for (const unit of childUnitRows) {
      const parent = rows.find((item) => item.id === unit.propertyId);
      const location = parent
        ? [parent.street, parent.city, parent.wilayat, parent.governorate]
            .filter(Boolean)
            .join(' · ')
        : '';
      const list = childUnitsByProperty.get(unit.propertyId) ?? [];
      list.push({
        id: unit.id,
        propertyId: unit.propertyId,
        code: unit.code,
        nameAr: unit.nameAr,
        nameEn: unit.nameEn,
        status: unit.status,
        occupancy: occupancyOfUnit(unit.id),
        bedrooms: unit.bedrooms,
        bathrooms: unit.bathrooms,
        rowKind: 'unit',
        parentPropertyId: unit.propertyId,
        serialNumber: unit.code,
        location,
        kind: 'unit',
        units: 0,
        coverImageUrl: coverByProperty.get(unit.propertyId) ?? null,
        channels: channelsByUnit.get(unit.id) ?? [],
      });
      childUnitsByProperty.set(unit.propertyId, list);
    }

    return rows.map((row) => ({
      ...row,
      location: [row.street, row.city, row.wilayat, row.governorate].filter(Boolean).join(' · '),
      createdAt:
        row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
      units: byProperty.get(row.id) ?? 0,
      coverImageUrl: coverByProperty.get(row.id) ?? null,
      channels: channelsByProperty.get(row.id) ?? [],
      channelCounts: channelCountsByProperty.get(row.id) ?? {},
      occupancy: occupancyByProperty.get(row.id) ?? 'vacant',
      childUnits: row.kind === 'multi_unit' ? (childUnitsByProperty.get(row.id) ?? []) : [],
    }));
  });
}

async function listContacts(claims: SessionClaims): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const orgId = claims.organizationId!;
    const rows = await transaction
      .select({
        id: parties.id,
        displayName: parties.displayName,
        type: parties.type,
        email: parties.email,
        phone: parties.phone,
        status: parties.status,
      })
      .from(parties)
      .where(eq(parties.organizationId, orgId));
    return rows.map((row) => ({ ...row, roles: 0 }));
  });
}

function asIso(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' || typeof value === 'number' ? String(value) : null;
}

async function listApprovals(claims: SessionClaims): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const orgId = claims.organizationId!;
    const rows = await transaction
      .select({
        id: approvalRequests.id,
        reference: approvalRequests.reference,
        type: approvalRequests.type,
        subject: approvalRequests.subject,
        status: approvalRequests.status,
        createdAt: approvalRequests.createdAt,
        decidedAt: approvalRequests.decidedAt,
      })
      .from(approvalRequests)
      .where(eq(approvalRequests.organizationId, orgId))
      .orderBy(desc(approvalRequests.createdAt));
    return rows.map((row) => ({
      ...row,
      createdAt: asIso(row.createdAt),
      decidedAt: asIso(row.decidedAt),
    }));
  });
}

async function listInvoices(claims: SessionClaims): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const orgId = claims.organizationId!;
    // Neon lease creates used to skip billing_schedules — backfill + issue due rent first.
    try {
      const { ensureDueLeaseInvoices } = await import('@/lib/lease-billing-neon');
      await ensureDueLeaseInvoices(transaction, claims);
    } catch {
      // Still list whatever invoices already exist.
    }
    const rows = await transaction
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        status: invoices.status,
        currency: invoices.currency,
        totalMinor: invoices.totalMinor,
        issuedOn: invoices.issuedOn,
        dueOn: invoices.dueOn,
        createdAt: invoices.createdAt,
        leaseId: invoices.leaseId,
        unitId: leases.unitId,
        propertyId: units.propertyId,
      })
      .from(invoices)
      .leftJoin(leases, eq(leases.id, invoices.leaseId))
      .leftJoin(units, eq(units.id, leases.unitId))
      .where(eq(invoices.organizationId, orgId))
      .orderBy(desc(invoices.createdAt))
      .limit(200);
    return rows.map((row) => ({
      ...row,
      totalMinor: row.totalMinor.toString(),
      reference: row.invoiceNumber,
      createdAt: asIso(row.createdAt),
    }));
  });
}

export async function listStayAccountingRows(
  claims: SessionClaims,
): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const orgId = claims.organizationId!;
    const rows = await transaction
      .select({
        id: stayPaymentIntents.id,
        status: stayPaymentIntents.status,
        amountMinor: stayPaymentIntents.amountMinor,
        currency: stayPaymentIntents.currency,
        provider: stayPaymentIntents.provider,
        createdAt: stayPaymentIntents.createdAt,
        bookingId: stayPaymentIntents.bookingId,
        referenceCode: stayBookings.referenceCode,
        propertyId: stayBookings.propertyId,
        checkInOn: stayBookings.checkInOn,
        checkOutOn: stayBookings.checkOutOn,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
      })
      .from(stayPaymentIntents)
      .innerJoin(stayBookings, eq(stayBookings.id, stayPaymentIntents.bookingId))
      .innerJoin(properties, eq(properties.id, stayBookings.propertyId))
      .where(
        and(
          eq(stayPaymentIntents.organizationId, orgId),
          eq(stayPaymentIntents.status, 'succeeded'),
        ),
      )
      .orderBy(desc(stayPaymentIntents.createdAt))
      .limit(200);

    return rows.map((row) => {
      const propertyLabel = row.propertyNameAr || row.propertyNameEn || '—';
      const description = `إقامة ${row.referenceCode} · ${propertyLabel}`;
      const occurredOn =
        row.createdAt instanceof Date
          ? row.createdAt.toISOString().slice(0, 10)
          : String(row.createdAt ?? '').slice(0, 10);
      return {
        id: row.id,
        recordKind: 'stay_payment',
        status: 'posted',
        reference: row.referenceCode,
        description,
        memo: description,
        occurredOn,
        currency: row.currency,
        amountMinor: row.amountMinor.toString(),
        debitMinor: row.amountMinor.toString(),
        creditMinor: '0',
        propertyId: row.propertyId,
        bookingId: row.bookingId,
        checkInOn: row.checkInOn,
        checkOutOn: row.checkOutOn,
        provider: row.provider,
        createdAt: asIso(row.createdAt),
      };
    });
  });
}

/**
 * Booking deposits paid on the website for rent or purchase, as inbound lines held in trust.
 * Deposits the API already posted as a journal entry are left to that entry.
 */
export async function listReservationDepositAccountingRows(
  claims: SessionClaims,
): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const orgId = claims.organizationId!;
    const ownerPartyId = ownerPartyScope(claims);
    const snapshot = reservations.termsSnapshot;
    const rows = await transaction
      .select({
        id: reservations.id,
        status: reservations.status,
        currency: reservations.currency,
        unitId: reservations.unitId,
        referenceCode: sql<string | null>`${snapshot}->>'referenceCode'`,
        mode: sql<string | null>`${snapshot}->>'mode'`,
        depositMinor: sql<string | null>`${snapshot}->>'depositMinor'`,
        paidAt: sql<string>`${snapshot}->>'depositPaidAt'`,
        provider: sql<string | null>`${snapshot}->'payment'->>'provider'`,
        contactName: sql<string | null>`${snapshot}->'contact'->>'fullName'`,
        propertyId: properties.id,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
      })
      .from(reservations)
      .innerJoin(units, eq(units.id, reservations.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .where(
        and(
          eq(reservations.organizationId, orgId),
          sql`${snapshot}->>'depositPaidAt' is not null`,
          sql`${snapshot}->>'depositJournalEntryId' is null`,
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
        ),
      )
      .orderBy(desc(sql`${snapshot}->>'depositPaidAt'`))
      .limit(200);

    return rows.flatMap((row) => {
      if (!row.depositMinor || !/^\d+$/.test(row.depositMinor)) return [];
      const reference = row.referenceCode ?? row.id.slice(0, 8).toUpperCase();
      const propertyLabel = row.propertyNameAr || row.propertyNameEn || '—';
      const kind = row.mode === 'sale' ? 'حجز شراء' : 'حجز إيجار';
      const description = `عربون ${kind} ${reference} · ${propertyLabel}${row.unitCode ? ` (${row.unitCode})` : ''}${row.contactName ? ` · ${row.contactName}` : ''}`;
      return [
        {
          id: `reservation-deposit-${row.id}`,
          recordKind: 'reservation_deposit',
          status: 'posted',
          reference,
          description,
          memo: description,
          occurredOn: row.paidAt.slice(0, 10),
          currency: row.currency ?? 'OMR',
          amountMinor: row.depositMinor,
          debitMinor: row.depositMinor,
          creditMinor: '0',
          propertyId: row.propertyId,
          reservationId: row.id,
          reservationStatus: row.status,
          mode: row.mode,
          party: row.contactName,
          provider: row.provider,
          createdAt: row.paidAt,
        },
      ];
    });
  });
}

/** Confirmed stays without a succeeded intent still need a ledger line (sandbox/status drift). */
export async function listConfirmedStayBookingAccountingFallback(
  claims: SessionClaims,
): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const orgId = claims.organizationId!;
    const rows = await transaction
      .select({
        id: stayBookings.id,
        referenceCode: stayBookings.referenceCode,
        status: stayBookings.status,
        currency: stayBookings.currency,
        totalMinor: stayBookings.totalMinor,
        propertyId: stayBookings.propertyId,
        checkInOn: stayBookings.checkInOn,
        checkOutOn: stayBookings.checkOutOn,
        createdAt: stayBookings.createdAt,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
      })
      .from(stayBookings)
      .innerJoin(properties, eq(properties.id, stayBookings.propertyId))
      .where(
        and(
          eq(stayBookings.organizationId, orgId),
          inArray(stayBookings.status, [
            'confirmed',
            'pre_arrival',
            'checked_in',
            'checked_out',
            'closed',
          ]),
        ),
      )
      .orderBy(desc(stayBookings.createdAt))
      .limit(200);

    return rows.map((row) => {
      const propertyLabel = row.propertyNameAr || row.propertyNameEn || '—';
      const description = `إقامة ${row.referenceCode} · ${propertyLabel}`;
      const occurredOn =
        row.createdAt instanceof Date
          ? row.createdAt.toISOString().slice(0, 10)
          : String(row.createdAt ?? '').slice(0, 10);
      return {
        id: `stay-booking-${row.id}`,
        recordKind: 'stay_payment',
        status: 'posted',
        reference: row.referenceCode,
        description,
        memo: description,
        occurredOn,
        currency: row.currency,
        amountMinor: row.totalMinor.toString(),
        debitMinor: row.totalMinor.toString(),
        creditMinor: '0',
        propertyId: row.propertyId,
        bookingId: row.id,
        checkInOn: row.checkInOn,
        checkOutOn: row.checkOutOn,
        provider: 'booking_total',
        createdAt: asIso(row.createdAt),
      };
    });
  });
}

async function listExpenses(claims: SessionClaims): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const orgId = claims.organizationId!;
    const rows = await transaction
      .select({
        id: expenses.id,
        reference: expenses.reference,
        category: expenses.category,
        description: expenses.description,
        amountMinor: expenses.amountMinor,
        currency: expenses.currency,
        status: expenses.status,
        issuedOn: expenses.issuedOn,
        createdAt: expenses.createdAt,
        propertyId: expenses.propertyId,
        unitId: expenses.unitId,
      })
      .from(expenses)
      .where(eq(expenses.organizationId, orgId))
      .orderBy(desc(expenses.createdAt))
      .limit(200);
    return rows.map((row) => ({
      ...row,
      createdAt: asIso(row.createdAt),
    }));
  });
}

async function listMaintenance(claims: SessionClaims): Promise<Record<string, unknown>[]> {
  return withinViewerTenant(claims, async (transaction) => {
    const orgId = claims.organizationId!;
    const rows = await transaction
      .select({
        id: maintenanceTickets.id,
        title: maintenanceTickets.title,
        status: maintenanceTickets.status,
        priority: maintenanceTickets.priority,
        category: maintenanceTickets.category,
        createdAt: maintenanceTickets.createdAt,
        unitId: maintenanceTickets.unitId,
        propertyId: units.propertyId,
      })
      .from(maintenanceTickets)
      .leftJoin(units, eq(units.id, maintenanceTickets.unitId))
      .where(eq(maintenanceTickets.organizationId, orgId))
      .orderBy(desc(maintenanceTickets.createdAt))
      .limit(200);
    return rows.map((row) => ({
      ...row,
      reference: row.title,
      createdAt: asIso(row.createdAt),
    }));
  });
}

/**
 * WAZEN-style: read common ops lists from Neon on Vercel (avoid Nest cold-start).
 * Returns null when this section cannot be served from DB (caller may use Nest or empty).
 */
export async function loadStayAccountingRowsForViewer(): Promise<Record<string, unknown>[]> {
  if (!hasDatabaseUrl()) return [];
  const claims = await readClaims();
  if (!claims?.organizationId) return [];
  try {
    const payments = await listStayAccountingRows(claims);
    if (payments.length) return payments;
    // Same fallback as property ops pulse: confirmed stays when intent status differs.
    return await listConfirmedStayBookingAccountingFallback(claims);
  } catch {
    return [];
  }
}

export async function loadOpsRecordsFromDb(
  portal: PortalRole,
  section: string,
): Promise<Record<string, unknown>[] | null> {
  if (!hasDatabaseUrl()) return null;
  if (portal !== 'owner' && portal !== 'developer') return null;
  if (portal === 'developer' && section === 'properties') return null;

  const claims = await readClaims();
  if (!claims?.organizationId) return null;

  const DB_CAP_MS = section === 'properties' ? 7_000 : 8_000;

  try {
    const work = (async (): Promise<Record<string, unknown>[] | null> => {
      switch (section) {
        case 'properties':
          return await listProperties(claims);
        case 'contacts':
          return await listContacts(claims);
        case 'approvals':
          return await listApprovals(claims);
        case 'invoices':
          return await listInvoices(claims);
        case 'expenses':
          return await listExpenses(claims);
        case 'maintenance':
          return await listMaintenance(claims);
        default:
          return null;
      }
    })();

    return await Promise.race([
      work,
      new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), DB_CAP_MS);
      }),
    ]);
  } catch {
    return null;
  }
}

export function clearOpsContextDbCache(): void {
  delete globalForOpsContext.__bhdROpsContextCache;
}

/**
 * Form options for ops create dialogs (esp. bookings): vacant units, properties,
 * parties — loaded from Neon so Nest cold-start does not empty the unit dropdown.
 * Vacant = no active lease, and no active/pending reservation or hold.
 */
export async function loadOpsContextFromDb(
  portal: PortalRole,
  claimsOverride?: SessionClaims | null,
): Promise<Record<string, unknown> | null> {
  if (!hasDatabaseUrl()) return null;
  if (portal !== 'owner' && portal !== 'developer') return null;

  const claims = claimsOverride ?? (await readClaims());
  if (!claims?.organizationId) return null;

  // Owner-scoped viewers see only their own properties, so the key includes the viewer.
  const cacheKey = `${portal}:${claims.organizationId}:${claims.sub}:${claims.partyId ?? ''}`;
  const cached = globalForOpsContext.__bhdROpsContextCache;
  if (cached && cached.key === cacheKey && Date.now() - cached.at < OPS_CONTEXT_TTL_MS) {
    return cached.value;
  }

  try {
    const value = await withinViewerTenant(claims, async (transaction) => {
      const orgId = claims.organizationId!;
      const ownerPartyId = ownerPartyScope(claims);

      const [
        propertyRows,
        unitRows,
        partyRows,
        roleRows,
        activeHolds,
        activeReservations,
        activeLeases,
        extras,
      ] = await Promise.all([
        transaction
          .select({
            id: properties.id,
            nameAr: properties.nameAr,
            nameEn: properties.nameEn,
          })
          .from(properties)
          .where(
            and(
              eq(properties.organizationId, orgId),
              ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
              ne(properties.status, 'archived'),
            ),
          )
          .orderBy(asc(properties.nameAr)),
        transaction
          .select({
            id: units.id,
            propertyId: units.propertyId,
            code: units.code,
            nameAr: units.nameAr,
            nameEn: units.nameEn,
            currency: units.currency,
            listingPurpose: units.listingPurpose,
            rentMinor: units.rentMinor,
            depositMinor: units.depositMinor,
            propertyNameAr: properties.nameAr,
            propertyNameEn: properties.nameEn,
            propertySerial: properties.serialNumber,
            ownerName: parties.displayName,
          })
          .from(units)
          .innerJoin(properties, eq(properties.id, units.propertyId))
          .innerJoin(parties, eq(parties.id, properties.ownerPartyId))
          .where(
            and(
              eq(units.organizationId, orgId),
              ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
            ),
          )
          .orderBy(asc(units.code)),
        transaction
          .select({
            id: parties.id,
            name: parties.displayName,
            displayName: parties.displayName,
            type: parties.type,
            email: parties.email,
            phone: parties.phone,
          })
          .from(parties)
          .where(eq(parties.organizationId, orgId))
          .orderBy(asc(parties.displayName)),
        transaction
          .select({ partyId: partyRoles.partyId, roleKey: partyRoles.roleKey })
          .from(partyRoles)
          .where(
            and(
              eq(partyRoles.organizationId, orgId),
              eq(partyRoles.status, 'active'),
              inArray(partyRoles.roleKey, ['owner', 'tenant']),
            ),
          ),
        transaction
          .select({ unitId: holds.unitId })
          .from(holds)
          .where(
            and(
              eq(holds.organizationId, orgId),
              eq(holds.status, 'active'),
              sql`${holds.expiresAt} > now()`,
            ),
          ),
        transaction
          .select({ unitId: reservations.unitId })
          .from(reservations)
          .where(
            and(
              eq(reservations.organizationId, orgId),
              inArray(reservations.status, ['pending', 'confirmed']),
              sql`${reservations.expiresAt} > now()`,
              // Unpaid website deposit drafts must not mark the unit as reserved.
              sql`not ${unpaidPublicDepositCheckoutSql()}`,
            ),
          ),
        transaction
          .select({ unitId: leases.unitId })
          .from(leases)
          .where(
            and(
              eq(leases.organizationId, orgId),
              inArray(leases.status, ['draft', 'active', 'cancel_requested', 'clearance_pending']),
            ),
          ),
        loadOpsContextExtras(transaction, orgId),
      ]);

      const blockedUnitIds = new Set<string>([
        ...activeHolds.map((row) => row.unitId),
        ...activeReservations.map((row) => row.unitId),
        ...activeLeases.map((row) => row.unitId),
      ]);

      const unitsMapped = unitRows.map((row) => ({
        id: row.id,
        propertyId: row.propertyId,
        code: row.code,
        nameAr: row.nameAr,
        nameEn: row.nameEn,
        currency: row.currency,
        listingPurpose: row.listingPurpose as 'rent' | 'sale' | 'both',
        rentMinor: row.rentMinor?.toString() ?? null,
        depositMinor: row.depositMinor?.toString() ?? null,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        propertySerial: row.propertySerial ?? '',
        ownerName: row.ownerName ?? '',
        name: `${row.code} · ${row.nameAr}`,
      }));

      const vacantUnits = unitsMapped.filter((row) => !blockedUnitIds.has(row.id));
      const ownerIds = new Set(
        roleRows.filter((row) => row.roleKey === 'owner').map((row) => row.partyId),
      );
      const tenantIds = new Set(
        roleRows.filter((row) => row.roleKey === 'tenant').map((row) => row.partyId),
      );

      return {
        ...extras,
        properties: propertyRows.map((row) => ({
          id: row.id,
          nameAr: row.nameAr,
          nameEn: row.nameEn,
          name: row.nameAr || row.nameEn,
        })),
        units: unitsMapped,
        vacantUnits,
        parties: partyRows,
        owners: partyRows.filter((row) => ownerIds.has(row.id)),
        tenants: partyRows.filter((row) => tenantIds.has(row.id)),
      };
    });
    globalForOpsContext.__bhdROpsContextCache = {
      key: cacheKey,
      at: Date.now(),
      value,
    };
    return value;
  } catch {
    return null;
  }
}
