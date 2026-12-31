import 'server-only';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import {
  cheques,
  contracts,
  invoiceLines,
  invoices,
  leases,
  operationalRequests,
  parties,
  properties,
  units,
} from '@bhd-r/db';
import { ownerPartyScope, withinViewerTenant } from '@/lib/portal-ops-data';
import { leaseStatementsInTx } from '@/lib/tenancy-neon';
import type { TenantBackground } from '@/lib/tenant-background-shared';
import { unpaidLinkedInvoices } from '@/lib/tenant-debt-warning';
import { loadTenantDebtWarningsInTx } from '@/lib/tenant-debt-warning-neon';
import {
  canHandleTenantRequests,
  canReadRoutedRequestBackground,
  ownerScope,
} from '@/lib/tenant-requests-neon';
import { tenantRequestFromRow } from '@/lib/tenant-requests-shared';

/** Background of the tenant behind one request, limited to what this landlord viewer may see. */
export async function loadTenantBackground(
  claims: SessionClaims,
  requestId: string,
): Promise<TenantBackground | null> {
  if (
    !canHandleTenantRequests(claims) &&
    !(await canReadRoutedRequestBackground(claims, requestId))
  )
    throw new Error('forbidden');
  const orgId = claims.organizationId!;
  const scoped = ownerPartyScope(claims);

  return withinViewerTenant(claims, async (tx) => {
    const [current] = await tx
      .select({
        partyId: operationalRequests.requesterPartyId,
        metadata: operationalRequests.metadata,
      })
      .from(operationalRequests)
      .leftJoin(properties, eq(properties.id, operationalRequests.propertyId))
      .where(and(eq(operationalRequests.id, requestId), ownerScope(claims)))
      .limit(1);
    if (!current) return null;

    const partyId = current.partyId;
    if (!partyId) {
      return {
        tenant: { name: null, status: null, email: null, phone: null },
        leases: [],
        arrears: [],
        invoices: [],
        cheques: [],
        requests: [],
      };
    }

    const [party] = await tx
      .select({
        name: parties.displayName,
        status: parties.status,
        email: parties.email,
        phone: parties.phone,
      })
      .from(parties)
      .where(and(eq(parties.id, partyId), eq(parties.organizationId, orgId)))
      .limit(1);

    const leaseRows = await tx
      .select({
        id: leases.id,
        contract: contracts.reference,
        propertyAr: properties.nameAr,
        propertyEn: properties.nameEn,
        unitAr: units.nameAr,
        unitEn: units.nameEn,
        unitId: leases.unitId,
        propertyId: units.propertyId,
        status: leases.status,
        startsOn: leases.startsOn,
        endsOn: leases.endsOn,
        currency: leases.currency,
        rentMinor: leases.rentMinor,
      })
      .from(leases)
      .innerJoin(units, eq(units.id, leases.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .leftJoin(contracts, eq(contracts.id, leases.contractId))
      .where(
        and(
          eq(leases.organizationId, orgId),
          eq(leases.tenantPartyId, partyId),
          ne(leases.status, 'draft'),
          ...(scoped ? [eq(properties.ownerPartyId, scoped)] : []),
        ),
      )
      .orderBy(desc(leases.startsOn));

    const leaseIds = leaseRows.map((lease) => lease.id);
    const statements = await leaseStatementsInTx(tx, orgId, leaseIds, partyId);

    const invoiceRows = leaseIds.length
      ? await tx
          .select({
            id: invoices.id,
            leaseId: invoices.leaseId,
            number: invoices.invoiceNumber,
            description: sql<string | null>`(select line.description from ${invoiceLines} as line
              where line.invoice_id = ${sql.raw('"invoices"."id"')} limit 1)`,
            status: invoices.status,
            dueOn: invoices.dueOn,
            currency: invoices.currency,
            totalMinor: invoices.totalMinor,
            paidMinor: invoices.paidMinor,
          })
          .from(invoices)
          .where(
            and(
              eq(invoices.organizationId, orgId),
              eq(invoices.tenantPartyId, partyId),
              inArray(invoices.leaseId, leaseIds),
              inArray(invoices.status, ['issued', 'partially_paid', 'overdue']),
            ),
          )
          .orderBy(desc(invoices.dueOn))
      : [];

    const chequeRows = leaseIds.length
      ? await tx
          .select({
            id: cheques.id,
            leaseId: cheques.leaseId,
            number: cheques.chequeNumber,
            bankName: cheques.bankName,
            amountMinor: cheques.amountMinor,
            currency: cheques.currency,
            dueOn: cheques.dueOn,
            status: cheques.reviewStatus,
          })
          .from(cheques)
          .where(and(eq(cheques.organizationId, orgId), inArray(cheques.leaseId, leaseIds)))
          .orderBy(desc(cheques.dueOn))
      : [];

    const requestRows = await tx
      .select({
        id: operationalRequests.id,
        reference: operationalRequests.reference,
        type: operationalRequests.type,
        subject: operationalRequests.subject,
        description: operationalRequests.description,
        priority: operationalRequests.priority,
        status: operationalRequests.status,
        metadata: operationalRequests.metadata,
        createdAt: operationalRequests.createdAt,
        updatedAt: operationalRequests.updatedAt,
        unitCode: units.code,
        unitAr: units.nameAr,
        unitEn: units.nameEn,
        propertyAr: properties.nameAr,
        propertyEn: properties.nameEn,
      })
      .from(operationalRequests)
      .leftJoin(units, eq(units.id, operationalRequests.unitId))
      .leftJoin(properties, eq(properties.id, operationalRequests.propertyId))
      .where(
        and(
          ownerScope(claims),
          eq(operationalRequests.requesterPartyId, partyId),
          ...(canHandleTenantRequests(claims) ? [] : [eq(operationalRequests.id, requestId)]),
        ),
      )
      .orderBy(desc(operationalRequests.createdAt));

    const debtByParty = await loadTenantDebtWarningsInTx(
      tx,
      orgId,
      leaseRows.map((lease) => ({
        id: lease.id,
        tenantPartyId: partyId,
        unitId: lease.unitId,
        propertyId: lease.propertyId,
        currency: lease.currency,
      })),
      statements,
      new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' }),
    );

    return {
      debtWarnings: debtByParty.get(partyId) ?? [],
      tenant: party ?? { name: null, status: null, email: null, phone: null },
      leases: leaseRows.map((lease) => {
        const statement = statements.get(lease.id)?.statement;
        const { unitId: _unitId, propertyId: _propertyId, ...visible } = lease;
        return {
          ...visible,
          startsOn: String(lease.startsOn),
          endsOn: String(lease.endsOn),
          rentMinor: lease.rentMinor.toString(),
          paidMinor: statement?.paidMinor ?? null,
          remainingMinor: statement?.remainingMinor ?? null,
          arrearsMinor: statement
            ? unpaidLinkedInvoices(statement)
                .reduce((sum, item) => sum + BigInt(item.amountMinor), BigInt(statement.arrears.totalMinor))
                .toString()
            : null,
        };
      }),
      arrears: leaseRows.flatMap((lease) => {
        const statement = statements.get(lease.id)?.statement;
        return (statement ? [...statement.arrears.items, ...unpaidLinkedInvoices(statement)] : []).map((item) => ({
          key: `${lease.id}:${item.key}`,
          leaseId: lease.id,
          category: item.category,
          dueOn: item.dueOn,
          amountMinor: item.amountMinor,
          currency: lease.currency,
          invoiceNumber: item.invoiceNumber,
        }));
      }),
      invoices: invoiceRows
        .filter((invoice) => invoice.totalMinor > invoice.paidMinor)
        .map((invoice) => ({
          ...invoice,
          dueOn: String(invoice.dueOn),
          totalMinor: invoice.totalMinor.toString(),
          paidMinor: invoice.paidMinor.toString(),
          remainingMinor: (invoice.totalMinor - invoice.paidMinor).toString(),
        })),
      cheques: chequeRows.map((cheque) => ({
        ...cheque,
        amountMinor: cheque.amountMinor.toString(),
        dueOn: String(cheque.dueOn),
      })),
      requests: requestRows.map((row) => {
        const request = tenantRequestFromRow(row, orgId);
        return {
          id: request.id,
          reference: request.reference,
          type: request.type,
          category: request.category ?? null,
          subject: request.subject,
          description: request.description,
          status: request.status,
          priority: request.priority,
          createdAt: request.createdAt,
          propertyAr: row.propertyAr,
          propertyEn: row.propertyEn,
          unitAr: row.unitAr,
          unitEn: row.unitEn,
        };
      }),
    };
  });
}
