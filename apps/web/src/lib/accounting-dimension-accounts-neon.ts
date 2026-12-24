import 'server-only';
import { and, eq } from 'drizzle-orm';
import { cheques, invoices, leases, ledgerAccounts, parties, properties, units } from '@bhd-r/db';
import {
  dimensionAccountName,
  ownerAccountCode,
  propertyAccountCode,
  unitAccountCode,
} from '@/lib/accounting-dimension-accounts';
import { ensureAccountCodeMap, fail, type GlTx } from '@/lib/accounting-gl-neon';

export type ReceiptDimensionAccounts = {
  propertyId: string;
  unitId: string;
  debitAccountId: string;
  creditAccountId: string;
  debitCode: string;
  creditCode: string;
  debitNameAr: string;
  creditNameAr: string;
  ownerPartyId: string;
  ownerAccountId: string;
  ownerName: string;
};

async function accountIdByCode(tx: GlTx, organizationId: string, code: string) {
  const [row] = await tx
    .select({ id: ledgerAccounts.id })
    .from(ledgerAccounts)
    .where(and(eq(ledgerAccounts.organizationId, organizationId), eq(ledgerAccounts.code, code)))
    .limit(1);
  return row?.id ?? null;
}

async function ensureOwnerAccount(
  tx: GlTx,
  organizationId: string,
  owner: { id: string; displayName: string },
) {
  const code = ownerAccountCode(owner.id);
  const existing = await accountIdByCode(tx, organizationId, code);
  if (existing) return existing;
  const names = dimensionAccountName(
    `حساب المالك — ${owner.displayName}`,
    `Owner account — ${owner.displayName}`,
    'مالك',
  );
  const [created] = await tx
    .insert(ledgerAccounts)
    .values({
      organizationId,
      code,
      nameAr: names.nameAr,
      nameEn: names.nameEn,
      type: 'liability',
      active: true,
      system: false,
    })
    .onConflictDoNothing({
      target: [ledgerAccounts.organizationId, ledgerAccounts.code],
    })
    .returning({ id: ledgerAccounts.id });
  return created?.id ?? (await accountIdByCode(tx, organizationId, code)) ?? fail('account_missing');
}

async function ensurePropertyAccount(
  tx: GlTx,
  organizationId: string,
  property: { id: string; nameAr: string; nameEn: string },
  ownerAccountId: string,
) {
  const code = propertyAccountCode(property.id);
  const [existing] = await tx
    .select({ id: ledgerAccounts.id, parentId: ledgerAccounts.parentId })
    .from(ledgerAccounts)
    .where(and(eq(ledgerAccounts.organizationId, organizationId), eq(ledgerAccounts.code, code)))
    .limit(1);
  if (existing) {
    if (existing.parentId !== ownerAccountId) {
      await tx
        .update(ledgerAccounts)
        .set({ parentId: ownerAccountId })
        .where(eq(ledgerAccounts.id, existing.id));
    }
    return existing.id;
  }
  const names = dimensionAccountName(property.nameAr, property.nameEn, 'عقار');
  const [created] = await tx
    .insert(ledgerAccounts)
    .values({
      organizationId,
      parentId: ownerAccountId,
      code,
      nameAr: names.nameAr,
      nameEn: names.nameEn,
      type: 'liability',
      active: true,
      system: false,
    })
    .onConflictDoNothing({
      target: [ledgerAccounts.organizationId, ledgerAccounts.code],
    })
    .returning({ id: ledgerAccounts.id });
  const id = created?.id ?? (await accountIdByCode(tx, organizationId, code));
  if (!id) fail('account_missing');
  await tx.update(ledgerAccounts).set({ parentId: ownerAccountId }).where(eq(ledgerAccounts.id, id));
  return id;
}

async function ensureUnitAccount(
  tx: GlTx,
  organizationId: string,
  unit: { id: string; nameAr: string; nameEn: string; code: string },
  propertyAccountId: string,
) {
  const code = unitAccountCode(unit.id);
  const existing = await accountIdByCode(tx, organizationId, code);
  if (existing) return existing;
  const names = dimensionAccountName(unit.nameAr, unit.nameEn, unit.code || 'وحدة');
  const [created] = await tx
    .insert(ledgerAccounts)
    .values({
      organizationId,
      parentId: propertyAccountId,
      code,
      nameAr: names.nameAr,
      nameEn: names.nameEn,
      type: 'asset',
      active: true,
      system: false,
    })
    .onConflictDoNothing({
      target: [ledgerAccounts.organizationId, ledgerAccounts.code],
    })
    .returning({ id: ledgerAccounts.id });
  return created?.id ?? (await accountIdByCode(tx, organizationId, code)) ?? fail('account_missing');
}

/** Open a property account and a unit account named after the building and unit. */
export async function ensurePropertyUnitAccountsInTx(
  tx: GlTx,
  organizationId: string,
  propertyId: string,
  unitId: string,
): Promise<ReceiptDimensionAccounts> {
  await ensureAccountCodeMap(tx, organizationId);
  const [property] = await tx
    .select({
      id: properties.id,
      nameAr: properties.nameAr,
      nameEn: properties.nameEn,
      ownerPartyId: properties.ownerPartyId,
      ownerName: parties.displayName,
    })
    .from(properties)
    .innerJoin(parties, eq(parties.id, properties.ownerPartyId))
    .where(and(eq(properties.id, propertyId), eq(properties.organizationId, organizationId)))
    .limit(1);
  const [unit] = await tx
    .select({
      id: units.id,
      propertyId: units.propertyId,
      code: units.code,
      nameAr: units.nameAr,
      nameEn: units.nameEn,
    })
    .from(units)
    .where(and(eq(units.id, unitId), eq(units.organizationId, organizationId)))
    .limit(1);
  if (!property || !unit || unit.propertyId !== property.id) fail('not_found');
  const ownerAccountId = await ensureOwnerAccount(tx, organizationId, {
    id: property.ownerPartyId,
    displayName: property.ownerName,
  });
  const creditAccountId = await ensurePropertyAccount(tx, organizationId, property, ownerAccountId);
  const debitAccountId = await ensureUnitAccount(tx, organizationId, unit, creditAccountId);
  return {
    propertyId: property.id,
    unitId: unit.id,
    debitAccountId,
    creditAccountId,
    debitCode: unitAccountCode(unit.id),
    creditCode: propertyAccountCode(property.id),
    debitNameAr: unit.nameAr,
    creditNameAr: property.nameAr,
    ownerPartyId: property.ownerPartyId,
    ownerAccountId,
    ownerName: property.ownerName,
  };
}

export async function ensureAllPropertyUnitAccountsInTx(tx: GlTx, organizationId: string) {
  const rows = await tx
    .select({
      unitId: units.id,
      propertyId: units.propertyId,
    })
    .from(units)
    .where(eq(units.organizationId, organizationId));
  for (const row of rows) {
    await ensurePropertyUnitAccountsInTx(tx, organizationId, row.propertyId, row.unitId);
  }
}

export async function receiptAccountsForSourceInTx(
  tx: GlTx,
  organizationId: string,
  kind: 'invoice' | 'cheque',
  id: string,
): Promise<ReceiptDimensionAccounts> {
  if (kind === 'invoice') {
    const [row] = await tx
      .select({ propertyId: units.propertyId, unitId: units.id })
      .from(invoices)
      .innerJoin(leases, eq(leases.id, invoices.leaseId))
      .innerJoin(units, eq(units.id, leases.unitId))
      .where(and(eq(invoices.id, id), eq(invoices.organizationId, organizationId)))
      .limit(1);
    if (!row) fail('not_found');
    return ensurePropertyUnitAccountsInTx(tx, organizationId, row.propertyId, row.unitId);
  }
  const [row] = await tx
    .select({ propertyId: units.propertyId, unitId: units.id })
    .from(cheques)
    .innerJoin(leases, eq(leases.id, cheques.leaseId))
    .innerJoin(units, eq(units.id, leases.unitId))
    .where(and(eq(cheques.id, id), eq(cheques.organizationId, organizationId)))
    .limit(1);
  if (!row) fail('not_found');
  return ensurePropertyUnitAccountsInTx(tx, organizationId, row.propertyId, row.unitId);
}
