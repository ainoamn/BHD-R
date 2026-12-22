import 'server-only';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { contracts, leases, propertyProfiles, utilityMeters } from '@bhd-r/db';
import {
  cleanMeterText,
  emptyMeterFacts,
  meterSideIssue,
  type MeterSideEntry,
  type MeterUtility,
  type UnitMeterFacts,
} from '@/lib/meter-reading';

type MeterTx = {
  select: (...args: never[]) => unknown;
  insert: (...args: never[]) => unknown;
  update: (...args: never[]) => unknown;
};

type MeterRow = {
  id: string;
  unitId: string | null;
  utilityType: string;
  meterNumber: string;
  accountNumber: string | null;
};

function fail(code: string): never {
  throw new Error(code);
}

function pickMeter(rows: MeterRow[], unitId: string, type: MeterUtility): MeterRow | null {
  const linked = rows.find((row) => row.unitId === unitId && row.utilityType === type);
  if (linked) return linked;
  const shared = rows.filter((row) => !row.unitId && row.utilityType === type);
  return shared.length === 1 ? shared[0]! : null;
}

function readingFromPayload(payload: unknown, key: 'electricityReading' | 'waterReading'): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const terms =
    root.leaseTerms && typeof root.leaseTerms === 'object'
      ? (root.leaseTerms as Record<string, unknown>)
      : root;
  const meters =
    terms.meters && typeof terms.meters === 'object'
      ? (terms.meters as Record<string, unknown>)
      : terms;
  return cleanMeterText(meters[key], 40) ?? cleanMeterText(terms[key], 40);
}

async function previousReadingsByUnit(
  tx: MeterTx,
  orgId: string,
  unitIds: string[],
  excludeContractId?: string | null,
): Promise<Map<string, { electricity: string | null; water: string | null }>> {
  const found = new Map<string, { electricity: string | null; water: string | null }>();
  if (!unitIds.length) return found;
  const rows = (await (tx as any)
    .select({
      unitId: leases.unitId,
      contractId: contracts.id,
      payload: contracts.payloadSnapshot,
    })
    .from(leases)
    .innerJoin(contracts, eq(contracts.id, leases.contractId))
    .where(and(eq(leases.organizationId, orgId), inArray(leases.unitId, unitIds)))
    .orderBy(desc(leases.endsOn))) as Array<{
    unitId: string;
    contractId: string;
    payload: unknown;
  }>;
  for (const row of rows) {
    if (excludeContractId && row.contractId === excludeContractId) continue;
    const current = found.get(row.unitId) ?? { electricity: null, water: null };
    if (!current.electricity) current.electricity = readingFromPayload(row.payload, 'electricityReading');
    if (!current.water) current.water = readingFromPayload(row.payload, 'waterReading');
    found.set(row.unitId, current);
    if (current.electricity && current.water) continue;
  }
  return found;
}

export async function loadUnitMeterFacts(
  tx: MeterTx,
  orgId: string,
  propertyId: string,
  unitId: string,
  options?: { excludeContractId?: string | null },
): Promise<UnitMeterFacts> {
  const map = await loadPropertyMeterFacts(tx, orgId, propertyId, [unitId], options);
  return map.get(unitId) ?? emptyMeterFacts();
}

export async function loadPropertyMeterFacts(
  tx: MeterTx,
  orgId: string,
  propertyId: string,
  unitIds: string[],
  options?: { excludeContractId?: string | null },
): Promise<Map<string, UnitMeterFacts>> {
  const result = new Map<string, UnitMeterFacts>();
  if (!unitIds.length) return result;
  const [meters, profiles, readings] = await Promise.all([
    (tx as any)
      .select({
        id: utilityMeters.id,
        unitId: utilityMeters.unitId,
        utilityType: utilityMeters.utilityType,
        meterNumber: utilityMeters.meterNumber,
        accountNumber: utilityMeters.accountNumber,
      })
      .from(utilityMeters)
      .where(
        and(eq(utilityMeters.organizationId, orgId), eq(utilityMeters.propertyId, propertyId)),
      ) as Promise<MeterRow[]>,
    (tx as any)
      .select({
        electricityAccountNumber: propertyProfiles.electricityAccountNumber,
        waterAccountNumber: propertyProfiles.waterAccountNumber,
      })
      .from(propertyProfiles)
      .where(
        and(eq(propertyProfiles.organizationId, orgId), eq(propertyProfiles.propertyId, propertyId)),
      )
      .limit(1) as Promise<
      Array<{ electricityAccountNumber: string | null; waterAccountNumber: string | null }>
    >,
    previousReadingsByUnit(tx, orgId, unitIds, options?.excludeContractId),
  ]);
  const profile = profiles[0];
  for (const unitId of unitIds) {
    const electricity = pickMeter(meters, unitId, 'electricity');
    const water = pickMeter(meters, unitId, 'water');
    const previous = readings.get(unitId);
    result.set(unitId, {
      electricity: {
        accountNumber:
          cleanMeterText(electricity?.accountNumber) ??
          cleanMeterText(profile?.electricityAccountNumber),
        meterNumber: cleanMeterText(electricity?.meterNumber),
        previousReading: previous?.electricity ?? null,
      },
      water: {
        accountNumber:
          cleanMeterText(water?.accountNumber) ?? cleanMeterText(profile?.waterAccountNumber),
        meterNumber: cleanMeterText(water?.meterNumber),
        previousReading: previous?.water ?? null,
      },
    });
  }
  return result;
}

export type RecordedMeterSide = {
  reading: string | null;
  accountNumber: string | null;
  meterNumber: string | null;
  replaced: boolean;
};

export function readMeterSideFromTerms(
  terms: unknown,
  utility: MeterUtility,
): RecordedMeterSide {
  const row = terms && typeof terms === 'object' ? (terms as Record<string, unknown>) : {};
  const meters =
    row.meters && typeof row.meters === 'object' ? (row.meters as Record<string, unknown>) : row;
  const prefix = utility === 'electricity' ? 'electricity' : 'water';
  return {
    reading:
      cleanMeterText(meters[`${prefix}Reading`], 40) ?? cleanMeterText(row[`${prefix}Reading`], 40),
    accountNumber:
      cleanMeterText(meters[`${prefix}AccountNumber`]) ??
      cleanMeterText(row[`${prefix}AccountNumber`]),
    meterNumber:
      cleanMeterText(meters[`${prefix}MeterNumber`]) ?? cleanMeterText(row[`${prefix}MeterNumber`]),
    replaced: meters[`${prefix}MeterReplaced`] === true || row[`${prefix}MeterReplaced`] === true,
  };
}

export function assertMeterRecording(input: {
  facts: UnitMeterFacts;
  electricity: RecordedMeterSide;
  water: RecordedMeterSide;
  previousElectricity?: string | null;
  previousWater?: string | null;
  requireDetails: boolean;
  keepPreviousWhenBlank: boolean;
}): { electricity: RecordedMeterSide; water: RecordedMeterSide } {
  const resolve = (
    utility: MeterUtility,
    recorded: RecordedMeterSide,
    previousOverride?: string | null,
  ): RecordedMeterSide => {
    const facts = input.facts[utility];
    const previousReading = cleanMeterText(previousOverride, 40) ?? facts.previousReading;
    const reading =
      recorded.reading ?? (input.keepPreviousWhenBlank ? previousReading : null);
    const meterNumber = recorded.replaced
      ? recorded.meterNumber
      : (recorded.meterNumber ?? facts.meterNumber);
    const accountNumber = recorded.accountNumber ?? facts.accountNumber;
    const entry: MeterSideEntry = {
      previousReading,
      nextReading: recorded.reading,
      replaced: recorded.replaced,
      accountNumber,
      meterNumber,
      previousMeterNumber: facts.meterNumber,
      requireDetails: input.requireDetails,
    };
    const issue = meterSideIssue(entry);
    if (issue) fail(issue);
    return { reading, accountNumber, meterNumber, replaced: recorded.replaced };
  };
  return {
    electricity: resolve('electricity', input.electricity, input.previousElectricity),
    water: resolve('water', input.water, input.previousWater),
  };
}

export function stampMeterDetails(
  terms: Record<string, unknown>,
  recorded: { electricity: RecordedMeterSide; water: RecordedMeterSide },
): Record<string, unknown> {
  const meters =
    terms.meters && typeof terms.meters === 'object'
      ? { ...(terms.meters as Record<string, unknown>) }
      : {};
  meters.electricityReading = recorded.electricity.reading;
  meters.waterReading = recorded.water.reading;
  meters.electricityAccountNumber = recorded.electricity.accountNumber;
  meters.waterAccountNumber = recorded.water.accountNumber;
  meters.electricityMeterNumber = recorded.electricity.meterNumber;
  meters.waterMeterNumber = recorded.water.meterNumber;
  meters.electricityMeterReplaced = recorded.electricity.replaced;
  meters.waterMeterReplaced = recorded.water.replaced;
  return {
    ...terms,
    meters,
    electricityReading: recorded.electricity.reading,
    waterReading: recorded.water.reading,
    electricityAccountNumber: recorded.electricity.accountNumber,
    waterAccountNumber: recorded.water.accountNumber,
    electricityMeterNumber: recorded.electricity.meterNumber,
    waterMeterNumber: recorded.water.meterNumber,
  };
}

async function upsertMeter(
  tx: MeterTx,
  args: {
    orgId: string;
    propertyId: string;
    unitId: string;
    utility: MeterUtility;
    meterNumber: string | null;
    accountNumber: string | null;
  },
) {
  if (!args.meterNumber && !args.accountNumber) return;
  const rows = (await (tx as any)
    .select({
      id: utilityMeters.id,
      unitId: utilityMeters.unitId,
      utilityType: utilityMeters.utilityType,
      meterNumber: utilityMeters.meterNumber,
      accountNumber: utilityMeters.accountNumber,
    })
    .from(utilityMeters)
    .where(
      and(eq(utilityMeters.organizationId, args.orgId), eq(utilityMeters.propertyId, args.propertyId)),
    )) as MeterRow[];
  const current = pickMeter(rows, args.unitId, args.utility);
  if (current) {
    await (tx as any)
      .update(utilityMeters)
      .set({
        meterNumber: args.meterNumber ?? current.meterNumber,
        accountNumber: args.accountNumber ?? current.accountNumber,
        unitId: current.unitId ?? args.unitId,
        updatedAt: new Date(),
      })
      .where(eq(utilityMeters.id, current.id));
    return;
  }
  if (!args.meterNumber) return;
  await (tx as any).insert(utilityMeters).values({
    organizationId: args.orgId,
    propertyId: args.propertyId,
    unitId: args.unitId,
    utilityType: args.utility,
    meterNumber: args.meterNumber,
    accountNumber: args.accountNumber,
  });
}

export async function persistMeterDetails(
  tx: MeterTx,
  args: {
    orgId: string;
    propertyId: string;
    unitId: string;
    electricity: RecordedMeterSide;
    water: RecordedMeterSide;
  },
) {
  await upsertMeter(tx, {
    orgId: args.orgId,
    propertyId: args.propertyId,
    unitId: args.unitId,
    utility: 'electricity',
    meterNumber: args.electricity.meterNumber,
    accountNumber: args.electricity.accountNumber,
  });
  await upsertMeter(tx, {
    orgId: args.orgId,
    propertyId: args.propertyId,
    unitId: args.unitId,
    utility: 'water',
    meterNumber: args.water.meterNumber,
    accountNumber: args.water.accountNumber,
  });
  const [profile] = (await (tx as any)
    .select({ id: propertyProfiles.id })
    .from(propertyProfiles)
    .where(
      and(
        eq(propertyProfiles.organizationId, args.orgId),
        eq(propertyProfiles.propertyId, args.propertyId),
      ),
    )
    .limit(1)) as Array<{ id: string }>;
  const patch: {
    electricityAccountNumber?: string;
    waterAccountNumber?: string;
    updatedAt: Date;
  } = { updatedAt: new Date() };
  if (args.electricity.accountNumber) patch.electricityAccountNumber = args.electricity.accountNumber;
  if (args.water.accountNumber) patch.waterAccountNumber = args.water.accountNumber;
  if (profile) {
    if (!patch.electricityAccountNumber && !patch.waterAccountNumber) return;
    await (tx as any).update(propertyProfiles).set(patch).where(eq(propertyProfiles.id, profile.id));
    return;
  }
  if (!args.electricity.accountNumber && !args.water.accountNumber) return;
  await (tx as any).insert(propertyProfiles).values({
    organizationId: args.orgId,
    propertyId: args.propertyId,
    electricityAccountNumber: args.electricity.accountNumber,
    waterAccountNumber: args.water.accountNumber,
  });
}
