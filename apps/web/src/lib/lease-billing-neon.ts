import 'server-only';
import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import { currencyMinorUnits, type CurrencyCode } from '@bhd-r/contracts';
import {
  billingSchedules,
  invoiceLines,
  invoices,
  leases,
  outboxEvents,
  units,
  type Database,
} from '@bhd-r/db';
import { calculateInvoice } from '@bhd-r/domain';
import {
  ensureAccountCodeMap,
  postSourceDocumentInTx,
} from '@/lib/accounting-gl-neon';
import { postingTenantInvoice } from '@/lib/accounting-posting';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function omanToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat' }).format(new Date());
}

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return isoDate(value);
}

function nextBillingDate(current: string, billingDay: number): string {
  const value = new Date(`${current}T00:00:00.000Z`);
  return isoDate(new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, billingDay)));
}

export async function insertLeaseBillingSchedule(
  tx: Tx,
  input: {
    organizationId: string;
    leaseId: string;
    billingDay: number;
    startsOn: string;
    unitCode: string;
    active: boolean;
    dueDays?: number;
  },
): Promise<void> {
  const billingDay = Math.min(Math.max(input.billingDay, 1), 28);
  await tx
    .insert(billingSchedules)
    .values({
      organizationId: input.organizationId,
      leaseId: input.leaseId,
      status: input.active ? 'active' : 'pending_activation',
      billingDay,
      dueDays: input.dueDays ?? 7,
      descriptionAr: `إيجار الوحدة ${input.unitCode}`,
      descriptionEn: `Rent for unit ${input.unitCode}`,
      nextIssueOn: input.startsOn,
    })
    .onConflictDoNothing({ target: [billingSchedules.leaseId] });
}

export async function activateLeaseBillingSchedule(tx: Tx, leaseId: string): Promise<void> {
  await tx
    .update(billingSchedules)
    .set({ status: 'active', updatedAt: new Date() })
    .where(eq(billingSchedules.leaseId, leaseId));
}

/** Backfill schedules for active leases that never got one (Neon lease create path). */
export async function ensureBillingSchedulesInTx(tx: Tx, organizationId: string): Promise<number> {
  const missing = await tx
    .select({
      leaseId: leases.id,
      billingDay: leases.billingDay,
      startsOn: leases.startsOn,
      status: leases.status,
      unitCode: units.code,
    })
    .from(leases)
    .innerJoin(units, eq(units.id, leases.unitId))
    .leftJoin(billingSchedules, eq(billingSchedules.leaseId, leases.id))
    .where(
      and(
        eq(leases.organizationId, organizationId),
        eq(leases.status, 'active'),
        isNull(billingSchedules.id),
      ),
    )
    .limit(200);

  for (const row of missing) {
    await insertLeaseBillingSchedule(tx, {
      organizationId,
      leaseId: row.leaseId,
      billingDay: row.billingDay,
      startsOn: row.startsOn,
      unitCode: row.unitCode,
      active: true,
    });
  }
  return missing.length;
}

async function createInvoiceInTx(
  tx: Tx,
  organizationId: string,
  actorUserId: string | undefined,
  input: {
    leaseId: string;
    issuedOn: string;
    dueOn: string;
    billingPeriodStart: string;
    billingPeriodEnd: string;
    description: string;
    taxRateBasisPoints: number;
  },
): Promise<{ duplicate: boolean }> {
  const lease = await tx.query.leases.findFirst({
    where: and(eq(leases.id, input.leaseId), eq(leases.organizationId, organizationId)),
  });
  if (!lease || lease.status !== 'active') return { duplicate: true };
  if (!(lease.currency in currencyMinorUnits)) return { duplicate: true };
  const leaseCurrency = lease.currency as CurrencyCode;

  const existing = await tx.query.invoices.findFirst({
    where: and(
      eq(invoices.organizationId, organizationId),
      eq(invoices.leaseId, lease.id),
      eq(invoices.billingPeriodStart, input.billingPeriodStart),
    ),
  });
  if (existing) return { duplicate: true };

  const calculated = calculateInvoice([
    {
      description: input.description,
      quantity: '1',
      unitAmount: {
        amountMinor: lease.rentMinor,
        currency: leaseCurrency,
        minorUnit: currencyMinorUnits[leaseCurrency],
      },
      taxRateBasisPoints: input.taxRateBasisPoints,
    },
  ]);

  const year = Number(input.issuedOn.slice(0, 4));
  const sequence = await tx.execute(sql<{ allocated: bigint }>`
    insert into invoice_sequences (organization_id, year, next_value)
    values (${organizationId}::uuid, ${year}, 2)
    on conflict (organization_id, year)
    do update set next_value = invoice_sequences.next_value + 1
    returning next_value - 1 as allocated
  `);
  const seqRows = Array.isArray(sequence)
    ? sequence
    : ((sequence as { rows?: Array<{ allocated: bigint }> }).rows ?? []);
  const allocated = BigInt(String(seqRows[0]!.allocated));
  const invoiceNumber = `INV-${year}-${allocated.toString().padStart(6, '0')}`;

  const rows = await tx
    .insert(invoices)
    .values({
      organizationId,
      leaseId: lease.id,
      tenantPartyId: lease.tenantPartyId,
      invoiceNumber,
      status: 'issued',
      currency: calculated.total.currency,
      minorUnit: calculated.total.minorUnit,
      subtotalMinor: calculated.subtotal.amountMinor,
      taxMinor: calculated.tax.amountMinor,
      totalMinor: calculated.total.amountMinor,
      issuedOn: input.issuedOn,
      dueOn: input.dueOn,
      billingPeriodStart: input.billingPeriodStart,
      billingPeriodEnd: input.billingPeriodEnd,
    })
    .returning({ id: invoices.id });
  const invoice = rows[0]!;

  await tx.insert(invoiceLines).values(
    calculated.lines.map((line) => ({
      organizationId,
      invoiceId: invoice.id,
      description: line.description,
      quantity: line.quantity,
      unitAmountMinor: line.unitAmount.amountMinor,
      taxRateBasisPoints: line.taxRateBasisPoints ?? 0,
      subtotalMinor: line.subtotalMinor,
      taxMinor: line.taxMinor,
      totalMinor: line.totalMinor,
    })),
  );

  const map = await ensureAccountCodeMap(tx, organizationId);
  const unit = await tx.query.units.findFirst({
    where: eq(units.id, lease.unitId),
    columns: { id: true, propertyId: true },
  });
  const totalStr = calculated.total.amountMinor.toString();
  const taxStr = calculated.tax.amountMinor.toString();
  if (/^[1-9]\d*$/.test(totalStr)) {
    try {
      await postSourceDocumentInTx(tx, {
        organizationId,
        ...(actorUserId ? { actorUserId } : {}),
        occurredOn: input.issuedOn,
        description: `Invoice ${invoiceNumber}`.slice(0, 500),
        documentNumber: invoiceNumber,
        sourceType: 'invoice_issue',
        sourceId: invoice.id,
        lines: postingTenantInvoice(
          map,
          calculated.subtotal.amountMinor.toString(),
          {
            currency: leaseCurrency,
            partyId: lease.tenantPartyId,
            ...(unit ? { propertyId: unit.propertyId, unitId: unit.id } : {}),
          },
          '4000',
          invoiceNumber,
          taxStr !== '0' ? taxStr : undefined,
        ),
      });
    } catch {
      // Invoice row stays; GL sync can catch up later.
    }
  }

  await tx.insert(outboxEvents).values({
    organizationId,
    topic: 'invoice.issued',
    aggregateType: 'invoice',
    aggregateId: invoice.id,
    payload: { invoiceNumber, billingPeriodStart: input.billingPeriodStart },
  });

  return { duplicate: false };
}

export async function generateDueInvoicesInTx(
  tx: Tx,
  organizationId: string,
  actorUserId: string | undefined,
  throughOn = omanToday(),
): Promise<{ invoicesCreated: number }> {
  await ensureBillingSchedulesInTx(tx, organizationId);

  const schedules = await tx
    .select()
    .from(billingSchedules)
    .where(
      and(
        eq(billingSchedules.organizationId, organizationId),
        eq(billingSchedules.status, 'active'),
        lte(billingSchedules.nextIssueOn, throughOn),
      ),
    )
    .orderBy(asc(billingSchedules.nextIssueOn))
    .limit(100);

  let invoicesCreated = 0;
  for (const schedule of schedules) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${schedule.id}, 29))`);
    const lease = await tx.query.leases.findFirst({
      where: and(eq(leases.id, schedule.leaseId), eq(leases.organizationId, organizationId)),
    });
    if (!lease || lease.status !== 'active') {
      await tx
        .update(billingSchedules)
        .set({
          status: lease?.status === 'ended' ? 'completed' : 'paused',
          updatedAt: new Date(),
        })
        .where(eq(billingSchedules.id, schedule.id));
      continue;
    }

    let nextIssueOn = schedule.nextIssueOn;
    let generatedForSchedule = 0;
    while (nextIssueOn <= throughOn && generatedForSchedule < 24) {
      if (nextIssueOn > lease.endsOn) {
        await tx
          .update(billingSchedules)
          .set({ status: 'completed', updatedAt: new Date() })
          .where(eq(billingSchedules.id, schedule.id));
        break;
      }
      const nextPeriodStart = nextBillingDate(nextIssueOn, schedule.billingDay);
      const created = await createInvoiceInTx(tx, organizationId, actorUserId, {
        leaseId: lease.id,
        issuedOn: nextIssueOn,
        dueOn: addDays(nextIssueOn, schedule.dueDays),
        billingPeriodStart: nextIssueOn,
        billingPeriodEnd: addDays(nextPeriodStart, -1),
        description: schedule.descriptionAr,
        taxRateBasisPoints: schedule.taxRateBasisPoints,
      });
      if (!created.duplicate) invoicesCreated += 1;
      await tx
        .update(billingSchedules)
        .set({
          lastIssuedOn: nextIssueOn,
          nextIssueOn: nextPeriodStart,
          updatedAt: new Date(),
        })
        .where(eq(billingSchedules.id, schedule.id));
      nextIssueOn = nextPeriodStart;
      generatedForSchedule += 1;
    }
  }

  return { invoicesCreated };
}

/** Ensure schedules exist and issue any rent invoices due through today (Muscat). */
export async function ensureDueLeaseInvoices(
  tx: Tx,
  claims: SessionClaims,
): Promise<{ invoicesCreated: number }> {
  const orgId = claims.organizationId;
  if (!orgId) return { invoicesCreated: 0 };
  return generateDueInvoicesInTx(tx, orgId, claims.sub);
}
