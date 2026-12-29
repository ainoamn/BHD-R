import 'server-only';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  contracts,
  leases,
  parties,
  properties,
  propertyProfiles,
  units,
  utilityAccounts,
  utilityBills,
  utilityMeters,
  utilityPayments,
  utilityServiceTypes,
} from '@bhd-r/db';
import { elevatedTx, type ElevatedTx } from '@/lib/elevated-db';
import { ownerPartyScope } from '@/lib/portal-ops-data';
import {
  monthEnd,
  monthStart,
  type UtilityAccountRow,
  type UtilityAlert,
  type UtilityBillRow,
  type UtilityBillingMode,
  type UtilityBoard,
  type UtilityMonthUsage,
  type UtilityPaymentRow,
  type UtilityQuery,
  type UtilityService,
} from '@/lib/property-utilities-shared';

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
  { code: 'internet', nameAr: 'الإنترنت', nameEn: 'Internet', covers: ['internet'], active: true, sortOrder: 30 },
  { code: 'gas', nameAr: 'الغاز', nameEn: 'Gas', covers: ['gas'], active: false, sortOrder: 40 },
  { code: 'cooling', nameAr: 'التبريد', nameEn: 'Cooling', covers: ['cooling'], active: false, sortOrder: 50 },
];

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

async function ensureServices(tx: ElevatedTx, orgId: string) {
  const existing = await tx
    .select({ code: utilityServiceTypes.code })
    .from(utilityServiceTypes)
    .where(eq(utilityServiceTypes.organizationId, orgId));
  const have = new Set(existing.map((row) => row.code));
  const missing = DEFAULT_SERVICES.filter((row) => !have.has(row.code));
  if (!missing.length) return;
  await tx.insert(utilityServiceTypes).values(
    missing.map((row) => ({
      organizationId: orgId,
      code: row.code,
      nameAr: row.nameAr,
      nameEn: row.nameEn,
      covers: row.covers,
      active: row.active,
      sortOrder: row.sortOrder,
    })),
  );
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
      currency: properties.defaultCurrency,
      ownerPartyId: properties.ownerPartyId,
    })
    .from(properties)
    .where(
      and(
        eq(properties.organizationId, orgId),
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
      .where(
        and(
          eq(utilityAccounts.organizationId, orgId),
          inArray(utilityAccounts.propertyId, propertyIds),
          eq(utilityAccounts.active, true),
        ),
      ),
  ]);

  const keyOf = (propertyId: string, unitId: string | null, service: string) =>
    `${propertyId}:${unitId ?? ''}:${service}`;
  const current = new Map(accounts.map((row) => [keyOf(row.propertyId, row.unitId, row.serviceCode), row]));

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
      const patch: Partial<typeof utilityAccounts.$inferInsert> = {};
      if (!found.accountNumber && input.accountNumber) patch.accountNumber = input.accountNumber;
      if (!found.meterNumber && input.meterNumber) patch.meterNumber = input.meterNumber;
      if (!found.provider && input.provider) patch.provider = input.provider;
      if (!found.meterId && input.meterId) patch.meterId = input.meterId;
      if (Object.keys(patch).length) {
        await tx
          .update(utilityAccounts)
          .set({ ...patch, updatedAt: new Date() })
          .where(eq(utilityAccounts.id, found.id));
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

  for (const meter of meters) {
    const serviceCode = mappedService(meter.utilityType, services);
    if (!services.get(serviceCode)?.active) continue;
    await upsert({
      propertyId: meter.propertyId,
      unitId: meter.unitId,
      serviceCode,
      accountNumber: meter.accountNumber,
      meterNumber: meter.meterNumber,
      provider: meter.provider,
      source: 'meter',
      meterId: meter.id,
    });
  }

  for (const profile of profiles) {
    if (profile.electricityAccountNumber) {
      const exists = [...current.values()].some(
        (row) => row.propertyId === profile.propertyId && row.serviceCode === 'electricity',
      );
      if (!exists) {
        await upsert({
          propertyId: profile.propertyId,
          unitId: null,
          serviceCode: 'electricity',
          accountNumber: profile.electricityAccountNumber,
          meterNumber: null,
          provider: null,
          source: 'profile',
          meterId: null,
        });
      }
    }
    if (profile.waterAccountNumber) {
      const waterCode = mappedService('water', services);
      const exists = [...current.values()].some(
        (row) =>
          row.propertyId === profile.propertyId &&
          (row.serviceCode === 'water' || row.serviceCode === 'water_sewage'),
      );
      if (!exists && services.get(waterCode)?.active) {
        await upsert({
          propertyId: profile.propertyId,
          unitId: null,
          serviceCode: waterCode,
          accountNumber: profile.waterAccountNumber,
          meterNumber: null,
          provider: null,
          source: 'profile',
          meterId: null,
        });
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
        query.service ? eq(utilityAccounts.serviceCode, query.service) : undefined,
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
  const orgId = orgOf(claims);
  const ownerPartyId = ownerPartyScope(claims);
  return elevatedTx(async (tx) => {
    await syncAccounts(tx, orgId, ownerPartyId);
    const services = await serviceMap(tx, orgId);
    const contract = query.contract ? await resolveContract(tx, orgId, query.contract) : null;
    const scopedQuery = contract
      ? { ...query, propertyId: query.propertyId || contract.propertyId, unitId: query.unitId || contract.unitId }
      : query;
    if (query.contract && !contract) {
      return emptyBoard(canWrite(claims), [...services.values()]);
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

    const accounts: UtilityAccountRow[] = accountRows.map((row) => {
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
      };
    });

    const visibleAccounts =
      query.view === 'arrears' ? accounts.filter((row) => minor(row.arrearsMinor) > 0n) : accounts;

    return {
      canWrite: canWrite(claims),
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

function emptyBoard(write: boolean, services: UtilityService[]): UtilityBoard {
  return {
    canWrite: write,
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

export async function saveUtilityAccount(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const id = text(input.id, 40);
  const mode = text(input.billingMode, 16) === 'prepaid' ? 'prepaid' : 'postpaid';
  return elevatedTx(async (tx) => {
    if (id) {
      const account = await accountForWrite(tx, claims, id);
      await tx
        .update(utilityAccounts)
        .set({
          accountNumber: optional(input.accountNumber, 120),
          meterNumber: optional(input.meterNumber, 120),
          provider: optional(input.provider, 160),
          billingMode: mode,
          notes: optional(input.notes, 500),
          updatedAt: new Date(),
        })
        .where(eq(utilityAccounts.id, account.id));
      return { id: account.id };
    }
    const propertyId = text(input.propertyId, 40);
    const serviceCode = text(input.serviceCode, 40);
    if (!propertyId || !serviceCode) fail('utility_invalid');
    const [property] = await tx
      .select({ id: properties.id, currency: properties.defaultCurrency, ownerPartyId: properties.ownerPartyId })
      .from(properties)
      .where(and(eq(properties.id, propertyId), eq(properties.organizationId, orgId)))
      .limit(1);
    if (!property) fail('utility_not_found');
    const ownerPartyId = ownerPartyScope(claims);
    if (ownerPartyId && property.ownerPartyId !== ownerPartyId) fail('forbidden');
    const unitId = optional(input.unitId, 40);
    if (unitId) {
      const [unit] = await tx
        .select({ id: units.id })
        .from(units)
        .where(and(eq(units.id, unitId), eq(units.propertyId, propertyId), eq(units.organizationId, orgId)))
        .limit(1);
      if (!unit) fail('utility_invalid');
    }
    const [created] = await tx
      .insert(utilityAccounts)
      .values({
        organizationId: orgId,
        propertyId,
        unitId,
        serviceCode,
        accountNumber: optional(input.accountNumber, 120),
        meterNumber: optional(input.meterNumber, 120),
        provider: optional(input.provider, 160),
        billingMode: mode,
        source: 'manual',
        currency: property.currency || 'OMR',
        minorUnit: 3,
        notes: optional(input.notes, 500),
      })
      .returning({ id: utilityAccounts.id });
    return { id: created?.id };
  });
}

export async function saveUtilityBill(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const accountId = text(input.accountId, 40);
  const year = Number(input.periodYear);
  const month = Number(input.periodMonth);
  const amount = text(input.amountMinor, 20);
  if (!accountId || !Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    fail('utility_invalid');
  }
  if (!/^\d+$/.test(amount)) fail('utility_invalid');
  return elevatedTx(async (tx) => {
    const account = await accountForWrite(tx, claims, accountId);
    const [existing] = await tx
      .select({ id: utilityBills.id, paidMinor: utilityBills.paidMinor })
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
      return { id: existing.id };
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
        .returning({ id: utilityBills.id });
      return { id: created?.id };
    } catch {
      fail('utility_duplicate');
    }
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
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  return elevatedTx(async (tx) => {
    await ensureServices(tx, orgId);
    await tx
      .update(utilityServiceTypes)
      .set({ active: !split, updatedAt: new Date() })
      .where(and(eq(utilityServiceTypes.organizationId, orgId), eq(utilityServiceTypes.code, 'water_sewage')));
    await tx
      .update(utilityServiceTypes)
      .set({ active: split, updatedAt: new Date() })
      .where(
        and(
          eq(utilityServiceTypes.organizationId, orgId),
          inArray(utilityServiceTypes.code, ['water', 'sewage']),
        ),
      );
    const accounts = await tx
      .select()
      .from(utilityAccounts)
      .where(and(eq(utilityAccounts.organizationId, orgId), eq(utilityAccounts.active, true)));
    if (split) {
      for (const account of accounts.filter((row) => row.serviceCode === 'water_sewage')) {
        await tx
          .update(utilityAccounts)
          .set({ active: false, updatedAt: new Date() })
          .where(eq(utilityAccounts.id, account.id));
        const sameScope = (serviceCode: string) =>
          accounts.some(
            (row) =>
              row.active &&
              row.propertyId === account.propertyId &&
              row.unitId === account.unitId &&
              row.serviceCode === serviceCode,
          );
        if (!sameScope('water')) {
          await tx.insert(utilityAccounts).values({
            organizationId: orgId,
            propertyId: account.propertyId,
            unitId: account.unitId,
            serviceCode: 'water',
            accountNumber: account.accountNumber,
            meterNumber: account.meterNumber,
            provider: account.provider,
            billingMode: account.billingMode,
            source: account.source,
            meterId: account.meterId,
            currency: account.currency,
            minorUnit: account.minorUnit,
            active: true,
          });
        }
        if (!sameScope('sewage')) {
          await tx.insert(utilityAccounts).values({
            organizationId: orgId,
            propertyId: account.propertyId,
            unitId: account.unitId,
            serviceCode: 'sewage',
            billingMode: account.billingMode,
            source: 'manual',
            currency: account.currency,
            minorUnit: account.minorUnit,
            active: true,
          });
        }
      }
    } else {
      const groups = new Map<string, typeof accounts>();
      for (const account of accounts.filter((row) => row.serviceCode === 'water' || row.serviceCode === 'sewage')) {
        const key = `${account.propertyId}:${account.unitId ?? ''}`;
        groups.set(key, [...(groups.get(key) ?? []), account]);
      }
      for (const group of groups.values()) {
        const water = group.find((row) => row.serviceCode === 'water') ?? group[0]!;
        for (const account of group) {
          await tx
            .update(utilityAccounts)
            .set({ active: false, updatedAt: new Date() })
            .where(eq(utilityAccounts.id, account.id));
        }
        const combinedExists = accounts.some(
          (row) =>
            row.active &&
            row.propertyId === water.propertyId &&
            row.unitId === water.unitId &&
            row.serviceCode === 'water_sewage',
        );
        if (!combinedExists) {
          await tx.insert(utilityAccounts).values({
            organizationId: orgId,
            propertyId: water.propertyId,
            unitId: water.unitId,
            serviceCode: 'water_sewage',
            accountNumber: water.accountNumber,
            meterNumber: water.meterNumber,
            provider: water.provider,
            billingMode: water.billingMode,
            source: water.source,
            meterId: water.meterId,
            currency: water.currency,
            minorUnit: water.minorUnit,
            active: true,
          });
        }
      }
    }
    return { split };
  }, 20_000);
}

export async function addUtilityService(claims: SessionClaims, input: Record<string, unknown>) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  const code = text(input.code, 40)
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_|_$/g, '');
  const nameAr = text(input.nameAr, 120);
  const nameEn = text(input.nameEn, 120) || nameAr;
  if (!code || !nameAr) fail('utility_invalid');
  return elevatedTx(async (tx) => {
    await ensureServices(tx, orgId);
    const [existing] = await tx
      .select({ id: utilityServiceTypes.id })
      .from(utilityServiceTypes)
      .where(and(eq(utilityServiceTypes.organizationId, orgId), eq(utilityServiceTypes.code, code)))
      .limit(1);
    if (existing) {
      await tx
        .update(utilityServiceTypes)
        .set({ active: true, nameAr, nameEn, updatedAt: new Date() })
        .where(eq(utilityServiceTypes.id, existing.id));
      return { code };
    }
    await tx.insert(utilityServiceTypes).values({
      organizationId: orgId,
      code,
      nameAr,
      nameEn,
      covers: [code],
      active: true,
      sortOrder: 80,
    });
    return { code };
  });
}

export async function activateUtilityService(claims: SessionClaims, code: string) {
  if (!canWrite(claims)) fail('forbidden');
  const orgId = orgOf(claims);
  return elevatedTx(async (tx) => {
    await ensureServices(tx, orgId);
    await tx
      .update(utilityServiceTypes)
      .set({ active: true, updatedAt: new Date() })
      .where(and(eq(utilityServiceTypes.organizationId, orgId), eq(utilityServiceTypes.code, code)));
    return { code };
  });
}

export function utilityCsv(board: UtilityBoard, ar: boolean): string {
  const header = ar
    ? ['المبنى', 'الوحدة', 'الخدمة', 'رقم الحساب', 'نوع العداد', 'الشهر', 'المبلغ', 'المدفوع', 'المتأخر', 'الاستهلاك']
    : ['Building', 'Unit', 'Service', 'Account', 'Meter type', 'Month', 'Amount', 'Paid', 'Arrears', 'Consumption'];
  const lines = [header.join(',')];
  for (const bill of board.bills) {
    lines.push(
      [
        bill.buildingNumber,
        bill.unitCode || '',
        ar ? bill.serviceAr : bill.serviceEn,
        bill.accountNumber || '',
        bill.billingMode === 'prepaid' ? (ar ? 'مسبق الدفع' : 'Prepaid') : ar ? 'آجل الدفع' : 'Postpaid',
        `${bill.periodYear}-${String(bill.periodMonth).padStart(2, '0')}`,
        bill.amountMinor,
        bill.paidMinor,
        bill.arrearsMinor,
        bill.consumption || '',
      ]
        .map((value) => `"${String(value).replace(/"/g, '""')}"`)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\n')}`;
}

export function readUtilityQuery(url: URL): UtilityQuery {
  const pick = (key: string) => url.searchParams.get(key)?.trim() || undefined;
  const query: UtilityQuery = {};
  const propertyId = pick('propertyId');
  const unitId = pick('unitId');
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
