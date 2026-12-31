import 'server-only';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  invoices,
  utilityAccounts,
  utilityBills,
  type Database,
} from '@bhd-r/db';
import {
  invoiceDebtWarnings,
  mergeRequestDebtWarnings,
  statementDebtWarnings,
  utilityBillDebtWarnings,
  type DebtWarningItem,
} from '@/lib/tenant-debt-warning';
import type { LeaseStatement } from '@/lib/tenant-ledger';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

export type DebtLeaseRef = {
  id: string;
  tenantPartyId: string;
  unitId: string | null;
  propertyId: string | null;
  currency: string;
};

function isoDay(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
  }
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  return null;
}

function money(value: string | number | bigint | null | undefined): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  return value && /^-?\d+$/.test(String(value)) ? String(value) : '0';
}

/** Debt warnings for each tenant, from unpaid invoices, utility bills, and lease statements. */
export async function loadTenantDebtWarningsInTx(
  tx: Tx,
  orgId: string,
  leases: DebtLeaseRef[],
  statements: Map<string, { statement: LeaseStatement; currency: string }>,
  today: string,
): Promise<Map<string, DebtWarningItem[]>> {
  const byParty = new Map<string, DebtWarningItem[]>();
  if (!leases.length) return byParty;

  const leaseIds = [...new Set(leases.map((lease) => lease.id))];
  const unitIds = [...new Set(leases.flatMap((lease) => (lease.unitId ? [lease.unitId] : [])))];
  const propertyIds = [
    ...new Set(leases.flatMap((lease) => (lease.propertyId ? [lease.propertyId] : []))),
  ];

  const invoiceRows = await tx
    .select({
      leaseId: invoices.leaseId,
      tenantPartyId: invoices.tenantPartyId,
      number: invoices.invoiceNumber,
      status: invoices.status,
      dueOn: invoices.dueOn,
      totalMinor: invoices.totalMinor,
      paidMinor: invoices.paidMinor,
      currency: invoices.currency,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.organizationId, orgId),
        inArray(invoices.leaseId, leaseIds),
        inArray(invoices.status, ['issued', 'partially_paid', 'overdue']),
      ),
    );

  const billRows =
    unitIds.length || propertyIds.length
      ? await tx
          .select({
            accountId: utilityAccounts.id,
            serviceCode: utilityAccounts.serviceCode,
            dueOn: utilityBills.dueOn,
            amountMinor: utilityBills.amountMinor,
            paidMinor: utilityBills.paidMinor,
            currency: utilityAccounts.currency,
            unitId: utilityAccounts.unitId,
            propertyId: utilityAccounts.propertyId,
            billingMode: utilityAccounts.billingMode,
            periodYear: utilityBills.periodYear,
            periodMonth: utilityBills.periodMonth,
          })
          .from(utilityBills)
          .innerJoin(utilityAccounts, eq(utilityAccounts.id, utilityBills.accountId))
          .where(
            and(
              eq(utilityBills.organizationId, orgId),
              eq(utilityAccounts.active, true),
              eq(utilityAccounts.billingMode, 'postpaid'),
              sql`(
                ${
                  unitIds.length
                    ? sql`${utilityAccounts.unitId} in (${sql.join(
                        unitIds.map((id) => sql`${id}::uuid`),
                        sql`, `,
                      )})`
                    : sql`false`
                }
                or (
                  ${utilityAccounts.unitId} is null
                  and ${
                    propertyIds.length
                      ? sql`${utilityAccounts.propertyId} in (${sql.join(
                          propertyIds.map((id) => sql`${id}::uuid`),
                          sql`, `,
                        )})`
                      : sql`false`
                  }
                  and (
                    (select count(*) from units ux where ux.property_id = ${utilityAccounts.propertyId}) = 1
                    or (
                      select count(distinct l2.tenant_party_id)
                      from leases l2
                      join units u2 on u2.id = l2.unit_id
                      where u2.property_id = ${utilityAccounts.propertyId}
                        and l2.status = 'active'
                    ) <= 1
                  )
                )
              )`,
            ),
          )
      : [];

  const partyIds = [...new Set(leases.map((lease) => lease.tenantPartyId))];
  for (const partyId of partyIds) {
    const partyLeases = leases.filter((lease) => lease.tenantPartyId === partyId);
    const partyLeaseIds = new Set(partyLeases.map((lease) => lease.id));
    const statementItems = partyLeases.flatMap((lease) => {
      const entry = statements.get(lease.id);
      return entry ? statementDebtWarnings(entry.statement, entry.currency, lease.id) : [];
    });
    const invoiceItems = invoiceDebtWarnings(
      invoiceRows
        .filter(
          (invoice) =>
            partyLeaseIds.has(invoice.leaseId) || invoice.tenantPartyId === partyId,
        )
        .map((invoice) => ({
          number: invoice.number,
          status: invoice.status,
          dueOn: isoDay(invoice.dueOn),
          totalMinor: money(invoice.totalMinor),
          paidMinor: money(invoice.paidMinor),
          currency: invoice.currency,
          leaseId: invoice.leaseId,
        })),
      today,
    );
    const billItems = utilityBillDebtWarnings(
      billRows
        .filter((bill) =>
          partyLeases.some((lease) =>
            bill.unitId ? bill.unitId === lease.unitId : bill.propertyId === lease.propertyId,
          ),
        )
        .map((bill) => ({
          serviceCode: bill.serviceCode,
          dueOn: isoDay(bill.dueOn),
          amountMinor: money(bill.amountMinor),
          paidMinor: money(bill.paidMinor),
          currency: bill.currency,
          accountId: bill.accountId,
          propertyId: bill.propertyId,
          unitId: bill.unitId,
          periodYear: bill.periodYear,
          periodMonth: bill.periodMonth,
        })),
      today,
    );
    byParty.set(partyId, mergeRequestDebtWarnings(statementItems, invoiceItems, billItems));
  }
  return byParty;
}
