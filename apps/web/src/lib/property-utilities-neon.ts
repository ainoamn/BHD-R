import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  contracts,
  leases,
  mediaAssets,
  parties,
  platformSettings,
  properties,
  propertyProfiles,
  units,
  users,
  utilityAccounts,
  utilityBillRevisions,
  utilityBills,
  utilityMeters,
  utilityPayments,
  utilityServiceTypes,
} from '@bhd-r/db';
import { elevatedTx, type ElevatedTx } from '@/lib/elevated-db';
import { ownerPartyScope } from '@/lib/portal-ops-data';
import { siteAdminAccess } from '@/lib/site-admin-neon';
import {
  monthEnd,
  monthStart,
  type UtilityAccountRow,
  type UtilityAlert,
  type UtilityBillRevision,
  type UtilityBillRow,
  type UtilityBillingMode,
  type UtilityBoard,
  type UtilityCatalog,
  type UtilityMonthUsage,
  type UtilityPaymentRow,
  type UtilityQuery,
  type UtilityRegistry,
  type UtilityService,
  type UtilityStatement,
} from '@/lib/property-utilities-shared';
import { readPublicUtilityProviders } from '@/lib/property-utilities-providers-neon';
import { DEFAULT_UTILITY_PROVIDERS } from '@/lib/property-utilities-providers';

const DEFAULT_SERVICES: Array<{
  code: string;
  nameAr: string;
  nameEn: string;
  covers: string[];
  active: boolean;
  sortOrder: number;
}> = [
  { code: 'electricity', nameAr: 'الكهرباء', nameEn: 'Electricity', covers: ['electricity'], active: true, sortOrder: 10 },
  {
    code: 'water_sewage',
    nameAr: 'الماء والصرف الصحي',
    nameEn: 'Water and sewage',
    covers: ['water', 'sewage'],
    active: true,
    sortOrder: 20,
  },
  { code: 'water', nameAr: 'الماء', nameEn: 'Water', covers: ['water'], active: false, sortOrder: 21 },
  { code: 'sewage', nameAr: 'الصرف الصحي', nameEn: 'Sewage', covers: ['sewage'], active: false, sortOrder: 22 },
  { code: 'internet', nameAr: 'الإنترنت', nameEn: 'Internet', covers: ['internet'], active: false, sortOrder: 30 },
  { code: 'phone', nameAr: 'الهاتف', nameEn: 'Phone', covers: ['phone'], active: false, sortOrder: 35 },
  { code: 'gas', nameAr: 'الغاز', nameEn: 'Gas', covers: ['gas'], active: false, sortOrder: 40 },
  { code: 'cooling', nameAr: 'التبريد', nameEn: 'Cooling', covers: ['cooling'], active: false, sortOrder: 50 },
];

const CATALOG_KEY = 'property_utility_services';
const OPTIONAL_SERVICES = ['internet', 'phone', 'gas', 'cooling'] as const;

function defaultCatalog(): UtilityCatalog {
  return { waterSewageCombined: true, enabled: ['internet', 'phone', 'gas'] };
}

async function readCatalog(tx: ElevatedTx): Promise<UtilityCatalog> {
  const [row] = await tx
    .select({ value: platformSettings.value })
    .from(platformSettings)
    .where(eq(platformSettings.key, CATALOG_KEY))
    .limit(1);
  if (!row) return defaultCatalog();
  const value = row.value && typeof row.value === 'object' ? (row.value as Record<string, unknown>) : null;
  const enabled = Array.isArray(value?.enabled)
    ? value.enabled.filter((item): item is string => typeof item === 'string' && OPTIONAL_SERVICES.includes(item as (typeof OPTIONAL_SERVICES)[number]))
    : [];
  return {
    waterSewageCombined: value?.waterSewageCombined !== false,
    enabled,
  };
}

function fail(code: string): never {
  throw new Error(code);
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function optional(value: unknown, max: number): string | null {
  const next = text(value, max);
  return next || null;
}

function todayMuscat(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
}

function canRead(claims: SessionClaims): boolean {
  return (
    hasPermission(claims, 'property.read') ||
    hasPermission(claims, 'lease.read') ||
    hasPermission(claims, 'maintenance.read') ||
    hasPermission(claims, 'request.read')
  );
}

function canWrite(claims: SessionClaims): boolean {
  return hasPermission(claims, 'property.update');
}

function orgOf(claims: SessionClaims): string {
  if (!claims.organizationId) fail('forbidden');
  return claims.organizationId;
}

function buildingNumber(row: { displayNumber: string | null; serialNumber: string | null }): string {
  return row.displayNumber || row.serialNumber || '—';
}

function minor(value: bigint | string | number | null | undefined): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return BigInt(Math.trunc(value));
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return BigInt(value);
  return 0n;
}

function billArrears(
  mode: string,
  amount: bigint,
  paid: bigint,
  dueOn: string | null,
  year: number,
  month: number,
  today: string,
): bigint {
  if (mode === 'prepaid') return 0n;
  const unpaid = amount - paid;
  if (unpaid <= 0n) return 0n;
  const due = dueOn || monthEnd(year, month);
  return due < today ? unpaid : 0n;
}

function serviceActive(code: string, catalog: UtilityCatalog): boolean {
  if (code === 'electricity') return true;
  if (code === 'water_sewage') return catalog.waterSewageCombined;
  if (code === 'water' || code === 'sewage') return !catalog.waterSewageCombined;
  return catalog.enabled.includes(code);
}

async function ensureServices(tx: ElevatedTx, orgId: string) {
  const catalog = await readCatalog(tx);
  const existing = await tx
    .select({ id: utilityServiceTypes.id, code: utilityServiceTypes.code, active: utilityServiceTypes.active })
    .from(utilityServiceTypes)
    .where(eq(utilityServiceTypes.organizationId, orgId));
  const have = new Set(existing.map((row) => row.code));
  const missing = DEFAULT_SERVICES.filter((row) => !have.has(row.code));
  if (missing.length) {
    await tx.insert(utilityServiceTypes).values(
      missing.map((row) => ({
        organizationId: orgId,
        code: row.code,
        nameAr: row.nameAr,
        nameEn: row.nameEn,
        covers: row.covers,
        active: serviceActive(row.code, catalog),
        sortOrder: row.sortOrder,
      })),
    );
  }
  const knownCodes = new Set(DEFAULT_SERVICES.map((row) => row.code));
  for (const row of existing) {
    if (!knownCodes.has(row.code)) continue;
    const active = serviceActive(row.code, catalog);
    if (row.active !== active) {
      await tx
        .update(utilityServiceTypes)
        .set({ active, updatedAt: new Date() })
        .where(eq(utilityServiceTypes.id, row.id));
    }
  }
}

async function serviceMap(tx: ElevatedTx, orgId: string): Promise<Map<string, UtilityService>> {
  const rows = await tx
    .select()
    .from(utilityServiceTypes)
    .where(eq(utilityServiceTypes.organizationId, orgId))
    .orderBy(asc(utilityServiceTypes.sortOrder), asc(utilityServiceTypes.nameAr));
  return new Map(
    rows.map((row) => [
      row.code,
      {
        code: row.code,
        nameAr: row.nameAr,
        nameEn: row.nameEn,
        covers: Array.isArray(row.covers) ? row.covers : [],
        active: row.active,
        sortOrder: row.sortOrder,
      },
    ]),
  );
}

function mappedService(type: string, services: Map<string, UtilityService>): string {
  if (type === 'water' && services.get('water_sewage')?.active) return 'water_sewage';
  if (services.has(type)) return type;
  return 'electricity';
}

async function syncAccounts(tx: ElevatedTx, orgId: string, ownerPartyId: string | null) {
  await ensureServices(tx, orgId);
  const services = await serviceMap(tx, orgId);
  const propertyRows = await tx
    .select({
      id: properties.id,
      kind: properties.kind,
      currency: properties.defaultCurrency,
      ownerPartyId: properties.ownerPartyId,
    })
    .from(properties)
    .where(
      and(
        eq(properties.organizationId, orgId),
        ne(properties.status, 'archived'),
        ownerPartyId ? eq(properties.ownerPartyId, ownerPartyId) : undefined,
      ),
    );
  if (!propertyRows.length) return;
  const propertyIds = propertyRows.map((row) => row.id);
  const currencyOf = new Map(propertyRows.map((row) => [row.id, row.currency || 'OMR']));
  const [meters, profiles, accounts] = await Promise.all([
    tx
      .select()
      .from(utilityMeters)
      .where(and(eq(utilityMeters.organizationId, orgId), inArray(utilityMeters.propertyId, propertyIds))),
    tx
      .select({
        propertyId: propertyProfiles.propertyId,
        electricityAccountNumber: propertyProfiles.electricityAccountNumber,
        waterAccountNumber: propertyProfiles.waterAccountNumber,
      })
      .from(propertyProfiles)
      .where(
        and(eq(propertyProfiles.organizationId, orgId), inArray(propertyProfiles.propertyId, propertyIds)),
      ),
    tx
      .select()
      .from(utilityAccounts)
      .where(and(eq(utilityAccounts.organizationId, orgId), inArray(utilityAccounts.propertyId, propertyIds))),
  ]);

  const keyOf = (propertyId: string, unitId: string | null, service: string) =>
    `${propertyId}:${unitId ?? ''}:${service}`;
  const current = new Map<string, (typeof accounts)[number]>();
  for (const row of accounts) {
    const key = keyOf(row.propertyId, row.unitId, row.serviceCode);
    const prev = current.get(key);
    if (!prev || (!prev.active && row.active)) current.set(key, row);
  }
  const profileOf = new Map(profiles.map((row) => [row.propertyId, row]));

  const upsert = async (input: {
    propertyId: string;
    unitId: string | null;
    serviceCode: string;
    accountNumber: string | null;
    meterNumber: string | null;
    provider: string | null;
    source: 'meter' | 'profile';
    meterId: string | null;
  }) => {
    const key = keyOf(input.propertyId, input.unitId, input.serviceCode);
    const found = current.get(key);
    if (found) {
      if (found.absent) return;
      const patch: Partial<typeof utilityAccounts.$inferInsert> = {};
      const manual = found.source === 'manual';
      if (!manual && (found.accountNumber || null) !== (input.accountNumber || null)) {
        patch.accountNumber = input.accountNumber;
      }
      if (manual && !found.accountNumber && input.accountNumber) patch.accountNumber = input.accountNumber;
      if (!manual && (found.meterNumber || null) !== (input.meterNumber || null)) {
        patch.meterNumber = input.meterNumber;
      }
      if (manual && !found.meterNumber && input.meterNumber) patch.meterNumber = input.meterNumber;
      if (input.provider && found.provider !== input.provider) patch.provider = input.provider;
      if (input.meterId && found.meterId !== input.meterId) patch.meterId = input.meterId;
      if (!found.active) patch.active = true;
      if (Object.keys(patch).length) {
        await tx
          .update(utilityAccounts)
          .set({ ...patch, source: manual ? 'manual' : input.source, updatedAt: new Date() })
          .where(eq(utilityAccounts.id, found.id));
        Object.assign(found, patch);
      }
      return;
    }
    const [created] = await tx
      .insert(utilityAccounts)
      .values({
        organizationId: orgId,
        propertyId: input.propertyId,
        unitId: input.unitId,
        serviceCode: input.serviceCode,
        accountNumber: input.accountNumber,
        meterNumber: input.meterNumber,
        provider: input.provider,
        billingMode: 'postpaid',
        source: input.source,
        meterId: input.meterId,
        currency: currencyOf.get(input.propertyId) || 'OMR',
        minorUnit: 3,
        active: true,
      })
      .returning();
    if (created) current.set(key, created);
  };

  const singleUnitProperties = new Set(
    propertyRows.filter((property) => property.kind === 'single_unit').map((property) => property.id),
  );
  const waterUnits = new Set(
    meters.filter((meter) => meter.utilityType === 'water').map((meter) => `${meter.propertyId}:${meter.unitId ?? ''}`),
  );
  const orderedMeters = [...meters].sort((a, b) => {
    if (a.utilityType === 'water' && b.utilityType !== 'water') return -1;
    if (b.utilityType === 'water' && a.utilityType !== 'water') return 1;
    return 0;
  });
  for (const meter of orderedMeters) {
    if (
      meter.utilityType === 'sewage' &&
      services.get('water_sewage')?.active &&
      waterUnits.has(`${meter.propertyId}:${meter.unitId ?? ''}`)
    ) {
      continue;
    }
    const serviceCode = mappedService(meter.utilityType === 'sewage' ? 'water' : meter.utilityType, services);
    const resolved = meter.utilityType === 'sewage' && services.get('sewage')?.active ? 'sewage' : serviceCode;
    if (!services.get(resolved)?.active) continue;
    const profile = profileOf.get(meter.propertyId);
    const accountUnitId =
      meter.unitId && singleUnitProperties.has(meter.propertyId) ? null : meter.unitId;
    const fallback =
      accountUnitId
        ? null
        : resolved === 'electricity'
          ? profile?.electricityAccountNumber || null
          : resolved === 'water' || resolved === 'water_sewage'
            ? profile?.waterAccountNumber || null
            : null;
    await upsert({
      propertyId: meter.propertyId,
      unitId: accountUnitId,
      serviceCode: resolved,
      accountNumber: meter.accountNumber || fallback,
      meterNumber: meter.meterNumber,
      provider: meter.provider,
      source: 'meter',
      meterId: meter.id,
    });
  }

  for (const profile of profiles) {
    const fills: Array<{ serviceCode: string; accountNumber: string | null }> = [
      { serviceCode: 'electricity', accountNumber: profile.electricityAccountNumber },
      { serviceCode: mappedService('water', services), accountNumber: profile.waterAccountNumber },
    ];
    for (const fill of fills) {
      if (!fill.accountNumber || !services.get(fill.serviceCode)?.active) continue;
      const building = current.get(keyOf(profile.propertyId, null, fill.serviceCode));
      if (!building) {
        await upsert({
          propertyId: profile.propertyId,
          unitId: null,
          serviceCode: fill.serviceCode,
          accountNumber: fill.accountNumber,
          meterNumber: null,
          provider: null,
          source: 'profile',
          meterId: null,
        });
      } else if (!building.absent && !building.accountNumber) {
        await tx
          .update(utilityAccounts)
          .set({ accountNumber: fill.accountNumber, updatedAt: new Date() })
          .where(eq(utilityAccounts.id, building.id));
        building.accountNumber = fill.accountNumber;
      }
    }
  }

  const activeServices = [...services.values()].filter((service) => service.active);
  for (const property of propertyRows) {
    for (const service of activeServices) {
      const hasAccount = [...current.values()].some(
        (row) => row.propertyId === property.id && row.serviceCode === service.code && row.active,
      );
      if (hasAccount) continue;
      const profile = profileOf.get(property.id);
      await upsert({
        propertyId: property.id,
        unitId: null,
        serviceCode: service.code,
        accountNumber:
          service.code === 'electricity'
            ? profile?.electricityAccountNumber || null
            : service.code === 'water' || service.code === 'water_sewage'
              ? profile?.waterAccountNumber || null
              : null,
        meterNumber: null,
        provider: null,
        source: 'profile',
        meterId: null,
      });
    }
  }

  const unitRows = await tx
    .select({ id: units.id, propertyId: units.propertyId, status: units.status })
    .from(units)
    .where(and(eq(units.organizationId, orgId), inArray(units.propertyId, propertyIds)));
  const unitsByProperty = new Map<string, typeof unitRows>();
  for (const unit of unitRows) {
    if (unit.status === 'archived') continue;
    unitsByProperty.set(unit.propertyId, [...(unitsByProperty.get(unit.propertyId) ?? []), unit]);
  }
  for (const property of propertyRows) {
    if (property.kind === 'single_unit') continue;
    for (const unit of unitsByProperty.get(property.id) ?? []) {
      for (const service of activeServices) {
        const key = keyOf(property.id, unit.id, service.code);
        const found = current.get(key);
        if (found?.active) continue;
        if (found) {
          await tx
            .update(utilityAccounts)
            .set({ active: true, updatedAt: new Date() })
            .where(eq(utilityAccounts.id, found.id));
          found.active = true;
          continue;
        }
        const building = current.get(keyOf(property.id, null, service.code));
        const [created] = await tx
          .insert(utilityAccounts)
          .values({
            organizationId: orgId,
            propertyId: property.id,
            unitId: unit.id,
            serviceCode: service.code,
            accountNumber: null,
            meterNumber: null,
            provider: null,
            billingMode: 'postpaid',
            source: 'manual',
            meterId: null,
            currency: currencyOf.get(property.id) || 'OMR',
            minorUnit: 3,
            active: true,
            absent: building?.absent === true,
          })
          .returning();
        if (created) current.set(key, created);
      }
    }
  }

  const activeCodes = new Set(activeServices.map((service) => service.code));
  const combined = Boolean(services.get('water_sewage')?.active);
  const known = new Map(accounts.map((row) => [row.id, row]));
  for (const row of current.values()) known.set(row.id, row);
  for (const row of known.values()) {
    if (activeCodes.has(row.serviceCode) || !row.active) continue;
    const targetCode =
      combined && (row.serviceCode === 'water' || row.serviceCode === 'sewage')
        ? 'water_sewage'
        : !combined && row.serviceCode === 'water_sewage'
          ? 'water'
          : null;
    const target = targetCode ? current.get(keyOf(row.propertyId, row.unitId, targetCode)) : null;
    if (target?.active) {
      const bills = await tx
        .select({ id: utilityBills.id, periodYear: utilityBills.periodYear, periodMonth: utilityBills.periodMonth })
        .from(utilityBills)
        .where(eq(utilityBills.accountId, row.id));
      for (const bill of bills) {
        const [clash] = await tx
          .select({ id: utilityBills.id })
          .from(utilityBills)
          .where(
            and(
              eq(utilityBills.accountId, target.id),
              eq(utilityBills.periodYear, bill.periodYear),
              eq(utilityBills.periodMonth, bill.periodMonth),
            ),
          )
          .limit(1);
        if (clash) continue;
        await tx.update(utilityBills).set({ accountId: target.id }).where(eq(utilityBills.id, bill.id));
        await tx.update(utilityPayments).set({ accountId: target.id }).where(eq(utilityPayments.billId, bill.id));
      }
    }
    await tx
      .update(utilityAccounts)
      .set({ active: false, updatedAt: new Date() })
      .where(eq(utilityAccounts.id, row.id));
    row.active = false;
  }

  for (const property of propertyRows) {
    if (property.kind !== 'single_unit') continue;
    for (const service of activeServices) {
      const building = current.get(keyOf(property.id, null, service.code));
      if (!building?.active) continue;
      const unitAccounts = [...current.values()].filter(
        (row) =>
          row.propertyId === property.id &&
          Boolean(row.unitId) &&
          row.serviceCode === service.code &&
          row.active,
      );
      for (const unitAccount of unitAccounts) {
        const patch: Partial<typeof utilityAccounts.$inferInsert> = {};
        if (!unitAccount.absent) {
          if (building.absent) patch.absent = false;
          if (!building.accountNumber && unitAccount.accountNumber) patch.accountNumber = unitAccount.accountNumber;
          if (!building.meterNumber && unitAccount.meterNumber) patch.meterNumber = unitAccount.meterNumber;
          if (!building.meterPhotoAssetId && unitAccount.meterPhotoAssetId) {
            patch.meterPhotoAssetId = unitAccount.meterPhotoAssetId;
          }
        }
        if (Object.keys(patch).length) {
          await tx
            .update(utilityAccounts)
            .set({ ...patch, source: 'manual', updatedAt: new Date() })
            .where(eq(utilityAccounts.id, building.id));
          Object.assign(building, patch);
        }
        const bills = await tx
          .select({ id: utilityBills.id, periodYear: utilityBills.periodYear, periodMonth: utilityBills.periodMonth })
          .from(utilityBills)
          .where(eq(utilityBills.accountId, unitAccount.id));
        for (const bill of bills) {
          const [clash] = await tx
            .select({ id: utilityBills.id })
            .from(utilityBills)
            .where(
              and(
                eq(utilityBills.accountId, building.id),
                eq(utilityBills.periodYear, bill.periodYear),
                eq(utilityBills.periodMonth, bill.periodMonth),
              ),
            )
            .limit(1);
          if (clash) continue;
          await tx.update(utilityBills).set({ accountId: building.id }).where(eq(utilityBills.id, bill.id));
          await tx.update(utilityPayments).set({ accountId: building.id }).where(eq(utilityPayments.billId, bill.id));
          await tx
            .update(utilityBillRevisions)
            .set({ accountId: building.id, updatedAt: new Date() })
            .where(eq(utilityBillRevisions.billId, bill.id));
        }
        const [heldBill] = await tx
          .select({ id: utilityBills.id })
          .from(utilityBills)
          .where(eq(utilityBills.accountId, unitAccount.id))
          .limit(1);
        if (heldBill) continue;
        await tx
          .update(utilityAccounts)
          .set({ active: false, updatedAt: new Date() })
          .where(eq(utilityAccounts.id, unitAccount.id));
        unitAccount.active = false;
      }
    }
  }
}

type AccountJoin = {
  account: typeof utilityAccounts.$inferSelect;
  displayNumber: string | null;
  serialNumber: string | null;
  propertyNameAr: string;
  propertyNameEn: string;
  unitCode: string | null;
  unitNameAr: string | null;
  unitNameEn: string | null;
  ownerPartyId: string;
};

async function loadAccounts(
  tx: ElevatedTx,
  orgId: string,
  ownerPartyId: string | null,
  query: UtilityQuery,
  includeAbsent = false,
): Promise<AccountJoin[]> {
  const rows = await tx
    .select({
      account: utilityAccounts,
      displayNumber: properties.displayNumber,
      serialNumber: properties.serialNumber,
      propertyNameAr: properties.nameAr,
      propertyNameEn: properties.nameEn,
      unitCode: units.code,
      unitNameAr: units.nameAr,
      unitNameEn: units.nameEn,
      ownerPartyId: properties.ownerPartyId,
    })
    .from(utilityAccounts)
    .innerJoin(properties, eq(properties.id, utilityAccounts.propertyId))
    .leftJoin(units, eq(units.id, utilityAccounts.unitId))
    .where(
      and(
        eq(utilityAccounts.organizationId, orgId),
        eq(utilityAccounts.active, true),
        ownerPartyId ? eq(properties.ownerPartyId, ownerPartyId) : undefined,
        query.propertyId ? eq(utilityAccounts.propertyId, query.propertyId) : undefined,
        query.unitId ? eq(utilityAccounts.unitId, query.unitId) : undefined,
        query.accountId ? eq(utilityAccounts.id, query.accountId) : undefined,
        query.service ? eq(utilityAccounts.serviceCode, query.service) : undefined,
        includeAbsent ? undefined : eq(utilityAccounts.absent, false),
      ),
    )
    .orderBy(asc(properties.nameAr), asc(units.code), asc(utilityAccounts.serviceCode));
  return rows;
}

function inPeriod(
  year: number,
  month: number,
  query: UtilityQuery,
  contract: { startsOn: string; endsOn: string } | null,
): boolean {
  if (query.year && Number(query.year) !== year) return false;
  if (query.month && Number(query.month) !== month) return false;
  const start = monthStart(year, month);
  const end = monthEnd(year, month);
  if (query.from && end < query.from) return false;
  if (query.to && start > query.to) return false;
  if (contract && (end < contract.startsOn || start > contract.endsOn)) return false;
  return true;
}

async function resolveContract(tx: ElevatedTx, orgId: string, reference: string) {
  const needle = reference.trim();
  if (!needle) return null;
  const [row] = await tx
    .select({
      reference: contracts.reference,
      unitId: contracts.unitId,
      tenantPartyId: contracts.tenantPartyId,
      startsOn: leases.startsOn,
      endsOn: leases.endsOn,
      unitCode: units.code,
      displayNumber: properties.displayNumber,
      serialNumber: properties.serialNumber,
      propertyId: units.propertyId,
      tenantName: parties.displayName,
    })
    .from(contracts)
    .innerJoin(units, eq(units.id, contracts.unitId))
    .innerJoin(properties, eq(properties.id, units.propertyId))
    .leftJoin(leases, eq(leases.contractId, contracts.id))
    .leftJoin(parties, eq(parties.id, contracts.tenantPartyId))
    .where(and(eq(contracts.organizationId, orgId), eq(contracts.reference, needle)))
    .limit(1);
  if (!row?.startsOn || !row.endsOn) return null;
  return {
    reference: row.reference || needle,
    unitId: row.unitId,
    propertyId: row.propertyId,
    tenantName: row.tenantName,
    startsOn: String(row.startsOn),
    endsOn: String(row.endsOn),
    unitCode: row.unitCode,
    buildingNumber: buildingNumber(row),
  };
}

export async function loadUtilityBoard(claims: SessionClaims, query: UtilityQuery): Promise<UtilityBoard> {
  if (!canRead(claims) || !hasPermission(claims, 'property.read')) fail('forbidden');
  return loadUtilityBoardForScope(orgOf(claims), ownerPartyScope(claims), canWrite(claims), query);
}

/** Full organization board for scheduled delivery. Account numbers stay inside the sealed copy. */
export async function loadUtilityBoardForOrganization(organizationId: string): Promise<UtilityBoard> {
  return loadUtilityBoardForScope(organizationId, null, false, {});
}

async function loadUtilityBoardForScope(
  orgId: string,
  ownerPartyId: string | null,
  write: boolean,
  query: UtilityQuery,
): Promise<UtilityBoard> {
  return elevatedTx(async (tx) => {
    await syncAccounts(tx, orgId, ownerPartyId);
    const catalog = await readCatalog(tx);
    const providerSettings = await readPublicUtilityProviders(tx);
    const services = await serviceMap(tx, orgId);
    const contract = query.contract ? await resolveContract(tx, orgId, query.contract) : null;
    const scopedQuery = contract
      ? { ...query, propertyId: query.propertyId || contract.propertyId, unitId: query.unitId || contract.unitId }
      : query;
    if (query.contract && !contract) {
      return emptyBoard(write, [...services.values()], catalog, providerSettings);
    }
    const accountRows = await loadAccounts(tx, orgId, ownerPartyId, scopedQuery);
    if (scopedQuery.unitId) {
      let propertyId = scopedQuery.propertyId || accountRows[0]?.account.propertyId;
      if (!propertyId) {
        const [unit] = await tx
          .select({ propertyId: units.propertyId })
          .from(units)
          .where(and(eq(units.id, scopedQuery.unitId), eq(units.organizationId, orgId)))
          .limit(1);
        propertyId = unit?.propertyId;
      }
      if (propertyId) {
        const buildingRows = await loadAccounts(tx, orgId, ownerPartyId, { propertyId });
        for (const row of buildingRows) {
          if (!row.account.unitId) accountRows.push(row);
        }
      }
    }
    const accountIds = accountRows.map((row) => row.account.id);
    const today = todayMuscat();
    const bills = accountIds.length
      ? await tx
          .select()
          .from(utilityBills)
          .where(and(eq(utilityBills.organizationId, orgId), inArray(utilityBills.accountId, accountIds)))
      : [];
    const payments = accountIds.length
      ? await tx
          .select()
          .from(utilityPayments)
          .where(and(eq(utilityPayments.organizationId, orgId), inArray(utilityPayments.accountId, accountIds)))
          .orderBy(desc(utilityPayments.paidOn))
      : [];
    const accountById = new Map(accountRows.map((row) => [row.account.id, row]));

    const billRows: UtilityBillRow[] = [];
    const usageMap = new Map<string, UtilityMonthUsage>();
    let billed = 0n;
    let paid = 0n;
    let arrears = 0n;
    const accountTotals = new Map<string, { billed: bigint; paid: bigint; arrears: bigint; lastPaidOn: string | null }>();
    const lastReading = new Map<string, { period: number; reading: string }>();
    for (const bill of bills) {
      if (!bill.currentReading) continue;
      const period = bill.periodYear * 12 + bill.periodMonth;
      const previous = lastReading.get(bill.accountId);
      if (!previous || period >= previous.period) {
        lastReading.set(bill.accountId, { period, reading: bill.currentReading });
      }
    }

    for (const bill of bills) {
      const joined = accountById.get(bill.accountId);
      if (!joined) continue;
      if (!inPeriod(bill.periodYear, bill.periodMonth, query, contract)) continue;
      const amount = minor(bill.amountMinor);
      const paidAmount = minor(bill.paidMinor);
      const late = billArrears(
        joined.account.billingMode,
        amount,
        paidAmount,
        bill.dueOn ? String(bill.dueOn) : null,
        bill.periodYear,
        bill.periodMonth,
        today,
      );
      if (query.view === 'arrears' && late <= 0n) continue;
      billed += amount;
      paid += paidAmount;
      arrears += late;
      const service = services.get(joined.account.serviceCode);
      billRows.push({
        id: bill.id,
        accountId: bill.accountId,
        propertyId: joined.account.propertyId,
        unitId: joined.account.unitId,
        buildingNumber: buildingNumber(joined),
        unitCode: joined.unitCode,
        serviceCode: joined.account.serviceCode,
        serviceAr: service?.nameAr || joined.account.serviceCode,
        serviceEn: service?.nameEn || joined.account.serviceCode,
        accountNumber: joined.account.accountNumber,
        billingMode: joined.account.billingMode === 'prepaid' ? 'prepaid' : 'postpaid',
        periodYear: bill.periodYear,
        periodMonth: bill.periodMonth,
        dueOn: bill.dueOn ? String(bill.dueOn) : null,
        amountMinor: amount.toString(),
        paidMinor: paidAmount.toString(),
        arrearsMinor: late.toString(),
        previousReading: bill.previousReading,
        currentReading: bill.currentReading,
        consumption: bill.consumption,
        notes: bill.notes,
        currency: joined.account.currency,
        contractReference: contract?.reference ?? null,
        tenantName: contract?.tenantName ?? null,
        attachmentAssetId: bill.attachmentAssetId ?? null,
        updatedAt: bill.updatedAt ? new Date(bill.updatedAt).toISOString() : null,
        enteredByName: null,
      });
      const usageKey = `${bill.periodYear}-${bill.periodMonth}`;
      const usage = usageMap.get(usageKey) ?? {
        periodYear: bill.periodYear,
        periodMonth: bill.periodMonth,
        billedMinor: '0',
        paidMinor: '0',
        consumption: null,
      };
      usage.billedMinor = (minor(usage.billedMinor) + amount).toString();
      usage.paidMinor = (minor(usage.paidMinor) + paidAmount).toString();
      if (bill.consumption) usage.consumption = bill.consumption;
      usageMap.set(usageKey, usage);
    }

    for (const bill of bills) {
      const joined = accountById.get(bill.accountId);
      if (!joined) continue;
      const current = accountTotals.get(bill.accountId) ?? { billed: 0n, paid: 0n, arrears: 0n, lastPaidOn: null };
      current.billed += minor(bill.amountMinor);
      current.paid += minor(bill.paidMinor);
      current.arrears += billArrears(
        joined.account.billingMode,
        minor(bill.amountMinor),
        minor(bill.paidMinor),
        bill.dueOn ? String(bill.dueOn) : null,
        bill.periodYear,
        bill.periodMonth,
        today,
      );
      accountTotals.set(bill.accountId, current);
    }
    for (const payment of payments) {
      const current = accountTotals.get(payment.accountId);
      const paidOn = String(payment.paidOn);
      if (current && (!current.lastPaidOn || paidOn > current.lastPaidOn)) current.lastPaidOn = paidOn;
    }

    const paymentRows: UtilityPaymentRow[] = [];
    for (const payment of payments) {
      const joined = accountById.get(payment.accountId);
      const bill = bills.find((row) => row.id === payment.billId);
      if (!joined || !bill) continue;
      const paidOn = String(payment.paidOn);
      if (query.from && paidOn < query.from) continue;
      if (query.to && paidOn > query.to) continue;
      if (query.year && !paidOn.startsWith(String(query.year))) continue;
      if (query.month && paidOn.slice(5, 7) !== String(query.month).padStart(2, '0')) continue;
      if (contract && (paidOn < contract.startsOn || paidOn > contract.endsOn)) continue;
      if (query.view === 'arrears') continue;
      const service = services.get(joined.account.serviceCode);
      paymentRows.push({
        id: payment.id,
        billId: payment.billId,
        accountId: payment.accountId,
        paidOn,
        amountMinor: minor(payment.amountMinor).toString(),
        method: payment.method,
        reference: payment.reference,
        buildingNumber: buildingNumber(joined),
        unitCode: joined.unitCode,
        serviceAr: service?.nameAr || joined.account.serviceCode,
        serviceEn: service?.nameEn || joined.account.serviceCode,
        accountNumber: joined.account.accountNumber,
        periodYear: bill.periodYear,
        periodMonth: bill.periodMonth,
        currency: joined.account.currency,
      });
    }
    if (query.view === 'payments') {
      billRows.length = 0;
    }

    const accounts: UtilityAccountRow[] = accountRows
      .filter((row) => services.get(row.account.serviceCode)?.active && !row.account.absent)
      .map((row) => {
      const totals = accountTotals.get(row.account.id) ?? { billed: 0n, paid: 0n, arrears: 0n, lastPaidOn: null };
      const service = services.get(row.account.serviceCode);
      const mode: UtilityBillingMode = row.account.billingMode === 'prepaid' ? 'prepaid' : 'postpaid';
      return {
        id: row.account.id,
        propertyId: row.account.propertyId,
        unitId: row.account.unitId,
        buildingNumber: buildingNumber(row),
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        unitNameAr: row.unitNameAr,
        unitNameEn: row.unitNameEn,
        serviceCode: row.account.serviceCode,
        serviceAr: service?.nameAr || row.account.serviceCode,
        serviceEn: service?.nameEn || row.account.serviceCode,
        accountNumber: row.account.accountNumber,
        meterNumber: row.account.meterNumber,
        provider: row.account.provider,
        billingMode: mode,
        source: row.account.source,
        currency: row.account.currency,
        billedMinor: totals.billed.toString(),
        paidMinor: totals.paid.toString(),
        arrearsMinor: mode === 'prepaid' ? '0' : totals.arrears.toString(),
        lastPaidOn: totals.lastPaidOn,
        lastReading: lastReading.get(row.account.id)?.reading ?? null,
        meterPhotoAssetId: row.account.meterPhotoAssetId,
        absent: row.account.absent,
      };
    });

    const visibleAccounts =
      query.view === 'arrears' ? accounts.filter((row) => minor(row.arrearsMinor) > 0n) : accounts;

    return {
      canWrite: write,
      catalog,
      inquiryEnabled: providerSettings.inquiryEnabled,
      providers: providerSettings.providers,
      services: [...services.values()],
      accounts: visibleAccounts,
      bills: billRows.sort((a, b) => b.periodYear - a.periodYear || b.periodMonth - a.periodMonth),
      payments: paymentRows,
      usage: [...usageMap.values()].sort((a, b) => a.periodYear - b.periodYear || a.periodMonth - b.periodMonth),
      summary: {
        accounts: visibleAccounts.length,
        prepaid: visibleAccounts.filter((row) => row.billingMode === 'prepaid').length,
        postpaid: visibleAccounts.filter((row) => row.billingMode === 'postpaid').length,
        billedMinor: billed.toString(),
        paidMinor: paid.toString(),
        arrearsMinor: arrears.toString(),
        currency: visibleAccounts[0]?.currency || 'OMR',
      },
      contract: contract
        ? {
            reference: contract.reference,
            tenantName: contract.tenantName,
            startsOn: contract.startsOn,
            endsOn: contract.endsOn,
            unitCode: contract.unitCode,
            buildingNumber: contract.buildingNumber,
          }
        : null,
    };
  }, 20_000);
}

function emptyBoard(
  write: boolean,
  services: UtilityService[],
  catalog: UtilityCatalog,
  providerSettings = DEFAULT_UTILITY_PROVIDERS,
): UtilityBoard {
  return {
    canWrite: write,
    catalog,
    inquiryEnabled: providerSettings.inquiryEnabled,
    providers: providerSettings.providers,
    services,
    accounts: [],
    bills: [],
    payments: [],
    usage: [],
    summary: {
      accounts: 0,
      prepaid: 0,
      postpaid: 0,
      billedMinor: '0',
      paidMinor: '0',
      arrearsMinor: '0',
      currency: 'OMR',
    },
    contract: null,
  };
}

export async function loadUtilityAlert(
  claims: SessionClaims,
  input: { propertyId?: string; unitId?: string; leaseId?: string },
): Promise<UtilityAlert> {
  if (!canRead(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const ownerPartyId = ownerPartyScope(claims);
  return elevatedTx(async (tx) => {
    await syncAccounts(tx, orgId, ownerPartyId);
    let propertyId = input.propertyId;
    let unitId = input.unitId;
    let startsOn: string | null = null;
    let endsOn: string | null = null;
    if (input.leaseId) {
      const [lease] = await tx
        .select({
          unitId: leases.unitId,
          startsOn: leases.startsOn,
          endsOn: leases.endsOn,
          propertyId: units.propertyId,
        })
        .from(leases)
        .innerJoin(units, eq(units.id, leases.unitId))
        .where(and(eq(leases.id, input.leaseId), eq(leases.organizationId, orgId)))
        .limit(1);
      if (!lease) fail('utility_not_found');
      unitId = lease.unitId;
      propertyId = lease.propertyId;
      startsOn = String(lease.startsOn);
      endsOn = String(lease.endsOn);
    }
    const services = await serviceMap(tx, orgId);
    const accountRows = await loadAccounts(tx, orgId, ownerPartyId, {
      ...(propertyId ? { propertyId } : {}),
      ...(unitId ? { unitId } : {}),
    });
    // Unit view also includes building-level accounts for the same property.
    const buildingRows =
      unitId && propertyId
        ? await loadAccounts(tx, orgId, ownerPartyId, { propertyId })
        : [];
    const merged = new Map<string, AccountJoin>();
    for (const row of [...accountRows, ...buildingRows]) {
      if (unitId && row.account.unitId && row.account.unitId !== unitId) continue;
      merged.set(row.account.id, row);
    }
    const ids = [...merged.keys()];
    const bills = ids.length
      ? await tx
          .select()
          .from(utilityBills)
          .where(and(eq(utilityBills.organizationId, orgId), inArray(utilityBills.accountId, ids)))
      : [];
    const today = todayMuscat();
    const items: UtilityAlert['items'] = [];
    let arrears = 0n;
    let currency = 'OMR';
    let prepaidOnly = merged.size > 0;
    for (const row of merged.values()) {
      currency = row.account.currency;
      if (row.account.billingMode !== 'prepaid') prepaidOnly = false;
      let late = 0n;
      for (const bill of bills) {
        if (bill.accountId !== row.account.id) continue;
        if (startsOn && endsOn) {
          const start = monthStart(bill.periodYear, bill.periodMonth);
          const end = monthEnd(bill.periodYear, bill.periodMonth);
          if (end < startsOn || start > endsOn) continue;
        }
        late += billArrears(
          row.account.billingMode,
          minor(bill.amountMinor),
          minor(bill.paidMinor),
          bill.dueOn ? String(bill.dueOn) : null,
          bill.periodYear,
          bill.periodMonth,
          today,
        );
      }
      if (late <= 0n) continue;
      arrears += late;
      const service = services.get(row.account.serviceCode);
      items.push({
        serviceAr: service?.nameAr || row.account.serviceCode,
        serviceEn: service?.nameEn || row.account.serviceCode,
        accountNumber: row.account.accountNumber,
        billingMode: row.account.billingMode === 'prepaid' ? 'prepaid' : 'postpaid',
        arrearsMinor: late.toString(),
        unitCode: row.unitCode,
      });
    }
    return { arrearsMinor: arrears.toString(), currency, prepaidOnly, items };
  }, 15_000);
}

async function accountForWrite(tx: ElevatedTx, claims: SessionClaims, accountId: string) {
  const orgId = orgOf(claims);
  const ownerPartyId = ownerPartyScope(claims);
  const [row] = await tx
    .select({ account: utilityAccounts, ownerPartyId: properties.ownerPartyId })
    .from(utilityAccounts)
    .innerJoin(properties, eq(properties.id, utilityAccounts.propertyId))
    .where(and(eq(utilityAccounts.id, accountId), eq(utilityAccounts.organizationId, orgId)))
    .limit(1);
  if (!row) fail('utility_not_found');
  if (ownerPartyId && row.ownerPartyId !== ownerPartyId) fail('forbidden');
  return row.account;
}

function uuid(value: unknown): string {
  const id = text(value, 40);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) fail('utility_invalid');
  return id;
}

function meterTypeOf(serviceCode: string): 'electricity' | 'water' | 'sewage' | 'gas' | 'internet' | 'phone' | 'cooling' | 'other' {
  if (serviceCode === 'water_sewage' || serviceCode === 'water') return 'water';
  if (
    serviceCode === 'electricity' ||
    serviceCode === 'sewage' ||
    serviceCode === 'gas' ||
    serviceCode === 'internet' ||
    serviceCode === 'phone' ||
    serviceCode === 'cooling'
  ) {
    return serviceCode;
  }
  return 'other';
}

async function propertyForWrite(tx: ElevatedTx, claims: SessionClaims, propertyId: string) {
  const orgId = orgOf(claims);
  const ownerPartyId = ownerPartyScope(claims);
  const [row] = await tx
    .select({
      id: properties.id,
      ownerPartyId: properties.ownerPartyId,
      currency: properties.defaultCurrency,
    })
    .from(properties)
    .where(and(eq(properties.id, propertyId), eq(properties.organizationId, orgId)))
    .limit(1);
  if (!row) fail('utility_not_found');
  if (ownerPartyId && row.ownerPartyId !== ownerPartyId) fail('forbidden');
  return row;
}

async function syncSavedMeter(
  tx: ElevatedTx,
  account: {
    id: string;
    organizationId: string;
    propertyId: string;
    unitId: string | null;
    serviceCode: string;
    meterId: string | null;
  },
  meterNumber: string | null,
  accountNumber: string | null,
  provider: string | null,
) {
  if (!meterNumber) return account.meterId;
  const utilityType = meterTypeOf(account.serviceCode);
  if (account.meterId) {
    await tx
      .update(utilityMeters)
      .set({ meterNumber, accountNumber, provider, updatedAt: new Date() })
      .where(and(eq(utilityMeters.id, account.meterId), eq(utilityMeters.organizationId, account.organizationId)));
    return account.meterId;
  }
  const [existing] = await tx
    .select({ id: utilityMeters.id })
    .from(utilityMeters)
    .where(
      and(
        eq(utilityMeters.propertyId, account.propertyId),
        eq(utilityMeters.utilityType, utilityType),
        eq(utilityMeters.meterNumber, meterNumber),
      ),
    )
    .limit(1);
  if (existing) {
    await tx
      .update(utilityMeters)
      .set({ accountNumber, provider, unitId: account.unitId, updatedAt: new Date() })
      .where(eq(utilityMeters.id, existing.id));
    return existing.id;
  }
  const [created] = await tx
    .insert(utilityMeters)
    .values({
      organizationId: account.organizationId,
      propertyId: account.propertyId,
      unitId: account.unitId,
      utilityType,
      meterNumber,
      accountNumber,
      provider,
    })
    .returning({ id: utilityMeters.id });
  return created?.id ?? null;
}

async function syncBuildingProfile(
  tx: ElevatedTx,
  orgId: string,
  propertyId: string,
  unitId: string | null,
  serviceCode: string,
  accountNumber: string | null,
) {
  if (unitId || !accountNumber) return;
  if (serviceCode !== 'electricity' && serviceCode !== 'water' && serviceCode !== 'water_sewage') return;
  const patch =
    serviceCode === 'electricity'
      ? { electricityAccountNumber: accountNumber, updatedAt: new Date() }
      : { waterAccountNumber: accountNumber, updatedAt: new Date() };
  await tx
    .update(propertyProfiles)
    .set(patch)
    .where(and(eq(propertyProfiles.propertyId, propertyId), eq(propertyProfiles.organizationId, orgId)));
}

export async function saveUtilityAccount(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const id = text(input.id, 40);
  const hasMode = typeof input.billingMode === 'string';
  const mode = text(input.billingMode, 16) === 'prepaid' ? 'prepaid' : 'postpaid';
  const accountNumber = input.accountNumber === undefined ? undefined : optional(input.accountNumber, 120);
  const meterNumber = input.meterNumber === undefined ? undefined : optional(input.meterNumber, 120);
  const provider = input.provider === undefined ? undefined : optional(input.provider, 160);
  const absent = input.absent === true || input.absent === 'true';
  const hasAbsent = input.absent !== undefined;
  return elevatedTx(async (tx) => {
    if (id) {
      const account = await accountForWrite(tx, claims, id);
      const nextAbsent = hasAbsent ? absent : account.absent;
      const nextAccount = nextAbsent ? null : accountNumber === undefined ? account.accountNumber : accountNumber;
      const nextMeter = nextAbsent ? null : meterNumber === undefined ? account.meterNumber : meterNumber;
      const nextProvider = provider === undefined ? account.provider : provider;
      const meterId =
        nextAbsent || (meterNumber === undefined && accountNumber === undefined && provider === undefined)
          ? account.meterId
          : await syncSavedMeter(tx, account, nextMeter, nextAccount, nextProvider);
      await tx
        .update(utilityAccounts)
        .set({
          ...(hasMode ? { billingMode: mode } : {}),
          accountNumber: nextAccount,
          meterNumber: nextMeter,
          ...(provider === undefined ? {} : { provider }),
          ...(meterId ? { meterId } : {}),
          absent: nextAbsent,
          source: 'manual',
          updatedAt: new Date(),
        })
        .where(eq(utilityAccounts.id, account.id));
      if (!nextAbsent) {
        await syncBuildingProfile(tx, orgId, account.propertyId, account.unitId, account.serviceCode, nextAccount);
      }
      return { id: account.id };
    }

    const propertyId = uuid(input.propertyId);
    const property = await propertyForWrite(tx, claims, propertyId);
    const unitId = text(input.unitId, 40) ? uuid(input.unitId) : null;
    if (unitId) {
      const [unit] = await tx
        .select({ id: units.id })
        .from(units)
        .where(and(eq(units.id, unitId), eq(units.propertyId, property.id), eq(units.organizationId, orgId)))
        .limit(1);
      if (!unit) fail('utility_invalid');
    }
    await ensureServices(tx, orgId);
    const services = await serviceMap(tx, orgId);
    const serviceCode = text(input.serviceCode, 40);
    if (!services.get(serviceCode)?.active) fail('utility_invalid');
    const [created] = await tx
      .insert(utilityAccounts)
      .values({
        organizationId: orgId,
        propertyId: property.id,
        unitId,
        serviceCode,
        accountNumber: accountNumber ?? null,
        meterNumber: meterNumber ?? null,
        provider: provider ?? null,
        billingMode: hasMode ? mode : 'postpaid',
        source: 'manual',
        currency: property.currency || 'OMR',
        minorUnit: 3,
        active: true,
      })
      .returning();
    if (!created) fail('utility_conflict');
    const meterId = await syncSavedMeter(tx, created, created.meterNumber, created.accountNumber, created.provider);
    if (meterId) {
      await tx.update(utilityAccounts).set({ meterId, updatedAt: new Date() }).where(eq(utilityAccounts.id, created.id));
    }
    await syncBuildingProfile(tx, orgId, property.id, unitId, serviceCode, created.accountNumber);
    return { id: created.id };
  }, 20_000);
}

export async function setUtilityAccountsAbsent(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const ownerPartyId = ownerPartyScope(claims);
  const absent = input.absent === true || input.absent === 'true';
  const ids = Array.isArray(input.ids)
    ? [...new Set(input.ids.map((value) => uuid(value)))]
    : [];
  if (!ids.length || ids.length > 4000) fail('utility_invalid');
  return elevatedTx(async (tx) => {
    const rows = await tx
      .select({ account: utilityAccounts, ownerPartyId: properties.ownerPartyId })
      .from(utilityAccounts)
      .innerJoin(properties, eq(properties.id, utilityAccounts.propertyId))
      .where(and(eq(utilityAccounts.organizationId, orgId), inArray(utilityAccounts.id, ids)));
    if (rows.length !== ids.length) fail('utility_not_found');
    if (ownerPartyId && rows.some((row) => row.ownerPartyId !== ownerPartyId)) fail('forbidden');
    await tx
      .update(utilityAccounts)
      .set({
        absent,
        ...(absent ? { accountNumber: null, meterNumber: null } : {}),
        source: 'manual',
        updatedAt: new Date(),
      })
      .where(and(eq(utilityAccounts.organizationId, orgId), inArray(utilityAccounts.id, ids)));
    if (!absent) {
      for (const row of rows) {
        await syncBuildingProfile(
          tx,
          orgId,
          row.account.propertyId,
          row.account.unitId,
          row.account.serviceCode,
          row.account.accountNumber,
        );
      }
    }
    return { updated: ids.length };
  });
}

function imageMime(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export async function saveUtilityMeterPhoto(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const accountId = text(input.accountId, 40);
  const raw = typeof input.dataBase64 === 'string' ? input.dataBase64.replace(/^data:[^;]+;base64,/, '') : '';
  if (!accountId || !raw) fail('utility_invalid');
  const bytes = Buffer.from(raw, 'base64');
  if (bytes.byteLength < 1 || bytes.byteLength > 4 * 1024 * 1024) fail('utility_invalid');
  const mimeType = imageMime(bytes);
  if (!mimeType) fail('utility_invalid');
  const fileName = text(input.fileName, 180) || 'meter';
  return elevatedTx(async (tx) => {
    const account = await accountForWrite(tx, claims, accountId);
    const objectKey = `org/${orgId}/utility-meters/${randomUUID()}`;
    let storage: 's3' | 'inline' = 'inline';
    const { putPrivateObject, s3BucketsReady } = await import('@/lib/upload-property-media-neon');
    if (s3BucketsReady()) {
      try {
        await putPrivateObject(objectKey, bytes, mimeType);
        storage = 's3';
      } catch (error) {
        console.error('utility meter photo upload failed', error);
      }
    }
    const [asset] = await tx
      .insert(mediaAssets)
      .values({
        organizationId: orgId,
        uploadedByUserId: claims.sub,
        privateObjectKey: storage === 's3' ? objectKey : `inline/${objectKey}`,
        mimeType,
        byteSize: BigInt(bytes.byteLength),
        sha256: createHash('sha256').update(bytes).digest('hex'),
        processingStatus: 'ready',
        scanStatus: 'clean',
        metadata: {
          purpose: 'utility_meter',
          accountId: account.id,
          fileName,
          storage,
          ...(storage === 'inline' ? { dataBase64: bytes.toString('base64') } : {}),
        },
      })
      .returning({ id: mediaAssets.id });
    if (!asset) fail('utility_conflict');
    await tx
      .update(utilityAccounts)
      .set({ meterPhotoAssetId: asset.id, source: 'manual', updatedAt: new Date() })
      .where(eq(utilityAccounts.id, account.id));
    return { id: account.id, meterPhotoAssetId: asset.id };
  });
}

export async function loadUtilityMeterPhoto(claims: SessionClaims, accountId: string) {
  if (!canRead(claims) || !hasPermission(claims, 'property.read')) fail('forbidden');
  return elevatedTx(async (tx) => {
    const account = await accountForWrite(tx, claims, accountId);
    if (!account.meterPhotoAssetId) fail('utility_not_found');
    const [asset] = await tx
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, account.meterPhotoAssetId), eq(mediaAssets.organizationId, orgOf(claims))))
      .limit(1);
    if (!asset) fail('utility_not_found');
    const meta = asset.metadata && typeof asset.metadata === 'object' ? (asset.metadata as Record<string, unknown>) : {};
    if (meta.storage === 'inline' && typeof meta.dataBase64 === 'string') {
      return { bytes: Buffer.from(meta.dataBase64, 'base64'), mimeType: asset.mimeType };
    }
    const { readPrivateObject } = await import('@/lib/upload-property-media-neon');
    const bytes = await readPrivateObject(asset.privateObjectKey);
    if (!bytes) fail('utility_not_found');
    return { bytes, mimeType: asset.mimeType };
  });
}

export async function loadUtilityRegistry(
  claims: SessionClaims,
  propertyId?: string,
): Promise<UtilityRegistry> {
  if (!canRead(claims) || !hasPermission(claims, 'property.read')) fail('forbidden');
  const orgId = orgOf(claims);
  const ownerPartyId = ownerPartyScope(claims);
  return elevatedTx(async (tx) => {
    await syncAccounts(tx, orgId, ownerPartyId);
    const services = [...(await serviceMap(tx, orgId)).values()].filter((service) => service.active);
    const propertyRows = await tx
      .select({
        id: properties.id,
        kind: properties.kind,
        nameAr: properties.nameAr,
        nameEn: properties.nameEn,
        displayNumber: properties.displayNumber,
        serialNumber: properties.serialNumber,
      })
      .from(properties)
      .where(
        and(
          eq(properties.organizationId, orgId),
          ne(properties.status, 'archived'),
          ownerPartyId ? eq(properties.ownerPartyId, ownerPartyId) : undefined,
          propertyId ? eq(properties.id, propertyId) : undefined,
        ),
      )
      .orderBy(asc(properties.nameAr));
    if (!propertyRows.length) return { canWrite: canWrite(claims), services, properties: [] };
    const propertyIds = propertyRows.map((row) => row.id);
    const [unitRows, accountRows] = await Promise.all([
      tx
        .select({
          id: units.id,
          propertyId: units.propertyId,
          code: units.code,
          nameAr: units.nameAr,
          nameEn: units.nameEn,
          status: units.status,
        })
        .from(units)
        .where(and(eq(units.organizationId, orgId), inArray(units.propertyId, propertyIds)))
        .orderBy(asc(units.code)),
      tx
        .select()
        .from(utilityAccounts)
        .where(
          and(
            eq(utilityAccounts.organizationId, orgId),
            eq(utilityAccounts.active, true),
            inArray(utilityAccounts.propertyId, propertyIds),
          ),
        )
        .orderBy(asc(utilityAccounts.serviceCode)),
    ]);
    const serviceOf = new Map(services.map((service) => [service.code, service]));
    return {
      canWrite: canWrite(claims),
      services,
      properties: propertyRows.map((property) => ({
        id: property.id,
        kind: property.kind,
        buildingNumber: buildingNumber(property),
        nameAr: property.nameAr,
        nameEn: property.nameEn,
        units: unitRows
          .filter((unit) => unit.propertyId === property.id && unit.status !== 'archived')
          .map((unit) => ({ id: unit.id, code: unit.code, nameAr: unit.nameAr, nameEn: unit.nameEn })),
        accounts: accountRows
          .filter((account) => account.propertyId === property.id && serviceOf.has(account.serviceCode))
          .map((account) => {
            const service = serviceOf.get(account.serviceCode);
            return {
              id: account.id,
              unitId: account.unitId,
              serviceCode: account.serviceCode,
              serviceAr: service?.nameAr || account.serviceCode,
              serviceEn: service?.nameEn || account.serviceCode,
              accountNumber: account.accountNumber,
              meterNumber: account.meterNumber,
              provider: account.provider,
              billingMode: account.billingMode === 'prepaid' ? 'prepaid' : 'postpaid',
              meterPhotoAssetId: account.meterPhotoAssetId,
              absent: account.absent,
            };
          }),
      })),
    };
  }, 20_000);
}

function billSnapshot(bill: {
  periodYear: number;
  periodMonth: number;
  dueOn: string | Date | null;
  amountMinor: bigint | string | number;
  paidMinor: bigint | string | number;
  previousReading: string | null;
  currentReading: string | null;
  consumption: string | null;
  notes: string | null;
  attachmentAssetId?: string | null;
}) {
  return {
    periodYear: bill.periodYear,
    periodMonth: bill.periodMonth,
    dueOn: bill.dueOn ? String(bill.dueOn) : null,
    amountMinor: minor(bill.amountMinor).toString(),
    paidMinor: minor(bill.paidMinor).toString(),
    previousReading: bill.previousReading,
    currentReading: bill.currentReading,
    consumption: bill.consumption,
    notes: bill.notes,
    attachmentAssetId: bill.attachmentAssetId ?? null,
  };
}

async function recordBillRevision(
  tx: ElevatedTx,
  input: {
    organizationId: string;
    billId: string;
    accountId: string;
    userId: string;
    action: 'created' | 'updated';
    previousAmountMinor: bigint | null;
    amountMinor: bigint;
    snapshot: Record<string, unknown>;
  },
) {
  await tx.insert(utilityBillRevisions).values({
    organizationId: input.organizationId,
    billId: input.billId,
    accountId: input.accountId,
    changedByUserId: input.userId,
    action: input.action,
    previousAmountMinor: input.previousAmountMinor,
    amountMinor: input.amountMinor,
    snapshot: input.snapshot,
  });
}

export async function saveUtilityBill(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const accountId = text(input.accountId, 40);
  const year = Number(input.periodYear);
  const month = Number(input.periodMonth);
  const amount = text(input.amountMinor, 20);
  if (
    !accountId ||
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12 ||
    year < 2000 ||
    year > 2040
  ) {
    fail('utility_invalid');
  }
  if (!/^\d+$/.test(amount)) fail('utility_invalid');
  return elevatedTx(async (tx) => {
    const account = await accountForWrite(tx, claims, accountId);
    const [existing] = await tx
      .select()
      .from(utilityBills)
      .where(
        and(
          eq(utilityBills.accountId, account.id),
          eq(utilityBills.periodYear, year),
          eq(utilityBills.periodMonth, month),
        ),
      )
      .limit(1);
    const paid = existing ? minor(existing.paidMinor) : 0n;
    if (BigInt(amount) < paid) fail('utility_invalid');
    const values = {
      dueOn: optional(input.dueOn, 10),
      amountMinor: BigInt(amount),
      previousReading: optional(input.previousReading, 40),
      currentReading: optional(input.currentReading, 40),
      consumption: optional(input.consumption, 40),
      notes: optional(input.notes, 500),
      enteredByUserId: claims.sub,
      updatedAt: new Date(),
    };
    if (existing) {
      await tx.update(utilityBills).set(values).where(eq(utilityBills.id, existing.id));
      await recordBillRevision(tx, {
        organizationId: orgId,
        billId: existing.id,
        accountId: account.id,
        userId: claims.sub,
        action: 'updated',
        previousAmountMinor: minor(existing.amountMinor),
        amountMinor: BigInt(amount),
        snapshot: {
          previous: billSnapshot(existing),
          next: billSnapshot({ ...existing, ...values }),
        },
      });
      return { id: existing.id, updated: true };
    }
    try {
      const [created] = await tx
        .insert(utilityBills)
        .values({
          organizationId: orgId,
          accountId: account.id,
          periodYear: year,
          periodMonth: month,
          paidMinor: 0n,
          ...values,
        })
        .returning();
      if (!created) fail('utility_conflict');
      await recordBillRevision(tx, {
        organizationId: orgId,
        billId: created.id,
        accountId: account.id,
        userId: claims.sub,
        action: 'created',
        previousAmountMinor: null,
        amountMinor: BigInt(amount),
        snapshot: billSnapshot(created),
      });
      return { id: created.id, updated: false };
    } catch (error) {
      if (error instanceof Error && error.message === 'utility_conflict') throw error;
      fail('utility_duplicate');
    }
  });
}

function attachmentMime(bytes: Buffer): string | null {
  const image = imageMime(bytes);
  if (image) return image;
  if (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === '%PDF') return 'application/pdf';
  return null;
}

export async function saveUtilityBillAttachment(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const billId = text(input.billId, 40);
  const raw = typeof input.dataBase64 === 'string' ? input.dataBase64.replace(/^data:[^;]+;base64,/, '') : '';
  if (!billId || !raw) fail('utility_invalid');
  const bytes = Buffer.from(raw, 'base64');
  if (bytes.byteLength < 1 || bytes.byteLength > 4 * 1024 * 1024) fail('utility_invalid');
  const mimeType = attachmentMime(bytes);
  if (!mimeType) fail('utility_invalid');
  const fileName = text(input.fileName, 180) || 'bill';
  return elevatedTx(async (tx) => {
    const [bill] = await tx
      .select()
      .from(utilityBills)
      .where(and(eq(utilityBills.id, billId), eq(utilityBills.organizationId, orgId)))
      .limit(1);
    if (!bill) fail('utility_not_found');
    await accountForWrite(tx, claims, bill.accountId);
    const objectKey = `org/${orgId}/utility-bills/${randomUUID()}`;
    let storage: 's3' | 'inline' = 'inline';
    const { putPrivateObject, s3BucketsReady } = await import('@/lib/upload-property-media-neon');
    if (s3BucketsReady()) {
      try {
        await putPrivateObject(objectKey, bytes, mimeType);
        storage = 's3';
      } catch (error) {
        console.error('utility bill attachment upload failed', error);
      }
    }
    const [asset] = await tx
      .insert(mediaAssets)
      .values({
        organizationId: orgId,
        uploadedByUserId: claims.sub,
        privateObjectKey: storage === 's3' ? objectKey : `inline/${objectKey}`,
        mimeType,
        byteSize: BigInt(bytes.byteLength),
        sha256: createHash('sha256').update(bytes).digest('hex'),
        processingStatus: 'ready',
        scanStatus: 'clean',
        metadata: {
          purpose: 'utility_bill',
          billId: bill.id,
          fileName,
          storage,
          ...(storage === 'inline' ? { dataBase64: bytes.toString('base64') } : {}),
        },
      })
      .returning({ id: mediaAssets.id });
    if (!asset) fail('utility_conflict');
    await tx
      .update(utilityBills)
      .set({ attachmentAssetId: asset.id, enteredByUserId: claims.sub, updatedAt: new Date() })
      .where(eq(utilityBills.id, bill.id));
    await recordBillRevision(tx, {
      organizationId: orgId,
      billId: bill.id,
      accountId: bill.accountId,
      userId: claims.sub,
      action: 'updated',
      previousAmountMinor: minor(bill.amountMinor),
      amountMinor: minor(bill.amountMinor),
      snapshot: {
        previous: billSnapshot(bill),
        next: billSnapshot({ ...bill, attachmentAssetId: asset.id }),
      },
    });
    return { id: bill.id, attachmentAssetId: asset.id };
  });
}

export async function loadUtilityBillAttachment(claims: SessionClaims, billId: string) {
  if (!canRead(claims) || !hasPermission(claims, 'property.read')) fail('forbidden');
  return elevatedTx(async (tx) => {
    const [bill] = await tx
      .select()
      .from(utilityBills)
      .where(and(eq(utilityBills.id, billId), eq(utilityBills.organizationId, orgOf(claims))))
      .limit(1);
    if (!bill?.attachmentAssetId) fail('utility_not_found');
    await accountForWrite(tx, claims, bill.accountId);
    const [asset] = await tx
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, bill.attachmentAssetId), eq(mediaAssets.organizationId, orgOf(claims))))
      .limit(1);
    if (!asset) fail('utility_not_found');
    const meta = asset.metadata && typeof asset.metadata === 'object' ? (asset.metadata as Record<string, unknown>) : {};
    if (meta.storage === 'inline' && typeof meta.dataBase64 === 'string') {
      return { bytes: Buffer.from(meta.dataBase64, 'base64'), mimeType: asset.mimeType, fileName: text(meta.fileName, 180) || 'bill' };
    }
    const { readPrivateObject } = await import('@/lib/upload-property-media-neon');
    const bytes = await readPrivateObject(asset.privateObjectKey);
    if (!bytes) fail('utility_not_found');
    return { bytes, mimeType: asset.mimeType, fileName: text(meta.fileName, 180) || 'bill' };
  });
}

export async function loadUtilityStatement(claims: SessionClaims, accountId: string): Promise<UtilityStatement> {
  if (!canRead(claims) || !hasPermission(claims, 'property.read')) fail('forbidden');
  const id = text(accountId, 40);
  if (!id) fail('utility_invalid');
  const board = await loadUtilityBoard(claims, { accountId: id });
  const account = board.accounts.find((row) => row.id === id);
  if (!account) fail('utility_not_found');
  return elevatedTx(async (tx) => {
    const billRows = await tx
      .select({
        bill: utilityBills,
        enteredByName: users.displayName,
      })
      .from(utilityBills)
      .leftJoin(users, eq(users.id, utilityBills.enteredByUserId))
      .where(and(eq(utilityBills.organizationId, orgOf(claims)), eq(utilityBills.accountId, id)))
      .orderBy(asc(utilityBills.periodYear), asc(utilityBills.periodMonth));
    const nameOf = new Map(billRows.map((row) => [row.bill.id, row.enteredByName]));
    const bills = board.bills
      .filter((bill) => bill.accountId === id)
      .map((bill) => ({ ...bill, enteredByName: nameOf.get(bill.id) || null }))
      .sort((left, right) => left.periodYear - right.periodYear || left.periodMonth - right.periodMonth);
    const revisionRows = await tx
      .select({
        revision: utilityBillRevisions,
        changedByName: users.displayName,
        periodYear: utilityBills.periodYear,
        periodMonth: utilityBills.periodMonth,
      })
      .from(utilityBillRevisions)
      .innerJoin(utilityBills, eq(utilityBills.id, utilityBillRevisions.billId))
      .leftJoin(users, eq(users.id, utilityBillRevisions.changedByUserId))
      .where(and(eq(utilityBillRevisions.organizationId, orgOf(claims)), eq(utilityBillRevisions.accountId, id)))
      .orderBy(desc(utilityBillRevisions.createdAt));
    const revisions: UtilityBillRevision[] = revisionRows.map((row) => ({
      id: row.revision.id,
      billId: row.revision.billId,
      action: row.revision.action === 'created' ? 'created' : 'updated',
      changedAt: new Date(row.revision.createdAt).toISOString(),
      changedByName: row.changedByName,
      previousAmountMinor: row.revision.previousAmountMinor == null ? null : minor(row.revision.previousAmountMinor).toString(),
      amountMinor: minor(row.revision.amountMinor).toString(),
      periodYear: row.periodYear,
      periodMonth: row.periodMonth,
    }));
    const billed = bills.reduce((sum, bill) => sum + minor(bill.amountMinor), 0n);
    const paid = bills.reduce((sum, bill) => sum + minor(bill.paidMinor), 0n);
    return {
      account,
      bills,
      payments: board.payments.filter((payment) => payment.accountId === id),
      revisions,
      billedMinor: billed.toString(),
      paidMinor: paid.toString(),
      remainingMinor: (billed - paid).toString(),
    };
  });
}

export async function recordUtilityPayment(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const billId = text(input.billId, 40);
  const amount = text(input.amountMinor, 20);
  const paidOn = text(input.paidOn, 10) || todayMuscat();
  if (!billId || !/^\d+$/.test(amount) || BigInt(amount) <= 0n || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) {
    fail('utility_invalid');
  }
  return elevatedTx(async (tx) => {
    const [bill] = await tx
      .select()
      .from(utilityBills)
      .where(and(eq(utilityBills.id, billId), eq(utilityBills.organizationId, orgId)))
      .limit(1);
    if (!bill) fail('utility_not_found');
    await accountForWrite(tx, claims, bill.accountId);
    const nextPaid = minor(bill.paidMinor) + BigInt(amount);
    if (nextPaid > minor(bill.amountMinor)) fail('utility_overpay');
    await tx.insert(utilityPayments).values({
      organizationId: orgId,
      billId: bill.id,
      accountId: bill.accountId,
      paidOn,
      amountMinor: BigInt(amount),
      method: optional(input.method, 40),
      reference: optional(input.reference, 80),
      notes: optional(input.notes, 300),
      enteredByUserId: claims.sub,
    });
    await tx
      .update(utilityBills)
      .set({ paidMinor: nextPaid, updatedAt: new Date() })
      .where(eq(utilityBills.id, bill.id));
    return { id: bill.id };
  });
}

export async function setWaterSewageMode(claims: SessionClaims, split: boolean) {
  void split;
  if (!(await siteAdminAccess(claims))) fail('forbidden');
  fail('forbidden');
}

export async function addUtilityService(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const nameAr = text(input.nameAr, 120);
  const nameEn = text(input.nameEn, 120) || nameAr;
  if (!nameAr) fail('utility_invalid');
  return elevatedTx(async (tx) => {
    await ensureServices(tx, orgId);
    const existing = await tx
      .select({ code: utilityServiceTypes.code, nameAr: utilityServiceTypes.nameAr, nameEn: utilityServiceTypes.nameEn })
      .from(utilityServiceTypes)
      .where(eq(utilityServiceTypes.organizationId, orgId));
    const duplicate = existing.find(
      (row) => row.nameAr === nameAr || row.nameEn.toLowerCase() === nameEn.toLowerCase(),
    );
    if (duplicate) {
      await tx
        .update(utilityServiceTypes)
        .set({ active: true, updatedAt: new Date() })
        .where(and(eq(utilityServiceTypes.organizationId, orgId), eq(utilityServiceTypes.code, duplicate.code)));
      return { code: duplicate.code, nameAr: duplicate.nameAr, nameEn: duplicate.nameEn };
    }
    const base = nameEn
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 24);
    let code = base && !existing.some((row) => row.code === base) ? base : `custom_${Date.now().toString(36)}`;
    if (existing.some((row) => row.code === code)) code = `custom_${Date.now().toString(36)}`;
    await tx.insert(utilityServiceTypes).values({
      organizationId: orgId,
      code,
      nameAr,
      nameEn,
      covers: ['other'],
      active: true,
      sortOrder: 200,
    });
    return { code, nameAr, nameEn };
  });
}

export async function activateUtilityService(claims: SessionClaims, code: string) {
  void code;
  if (!(await siteAdminAccess(claims))) fail('forbidden');
  fail('forbidden');
}

export async function loadUtilityCatalog(claims: SessionClaims): Promise<UtilityCatalog> {
  if (!canRead(claims)) fail('forbidden');
  return elevatedTx((tx) => readCatalog(tx));
}

export async function saveUtilityCatalog(
  claims: SessionClaims,
  input: { waterSewageCombined: boolean; enabled: string[] },
): Promise<UtilityCatalog> {
  if (!(await siteAdminAccess(claims))) fail('forbidden');
  const enabled = input.enabled.filter((code) =>
    OPTIONAL_SERVICES.includes(code as (typeof OPTIONAL_SERVICES)[number]),
  );
  const catalog = { waterSewageCombined: input.waterSewageCombined, enabled };
  await elevatedTx(async (tx) => {
    await tx
      .insert(platformSettings)
      .values({
        key: CATALOG_KEY,
        value: catalog,
        updatedAt: new Date(),
        updatedByUserId: claims.sub,
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: catalog, updatedAt: new Date(), updatedByUserId: claims.sub },
      });
  });
  return catalog;
}

export function readUtilityQuery(url: URL): UtilityQuery {
  const pick = (key: string) => url.searchParams.get(key)?.trim() || undefined;
  const query: UtilityQuery = {};
  const propertyId = pick('propertyId');
  const unitId = pick('unitId');
  const accountId = pick('accountId');
  const service = pick('service');
  const year = pick('year');
  const month = pick('month');
  const from = pick('from');
  const to = pick('to');
  const contract = pick('contract');
  const view = pick('view');
  const leaseId = pick('leaseId');
  if (propertyId) query.propertyId = propertyId;
  if (unitId) query.unitId = unitId;
  if (accountId) query.accountId = accountId;
  if (service) query.service = service;
  if (year) query.year = year;
  if (month) query.month = month;
  if (from) query.from = from;
  if (to) query.to = to;
  if (contract) query.contract = contract;
  if (view) query.view = view;
  if (leaseId) query.leaseId = leaseId;
  return query;
}
