import 'server-only';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import { auditLogs, invoices, operationalRequests, platformSettings, workflowEvents } from '@bhd-r/db';
import { elevatedTx, rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import { sendQueuedEmailsSoon } from '@/lib/email-outbox';
import {
  chargeDeadline,
  lockMaintenancePayment,
  mailParty,
  obj,
} from '@/lib/maintenance-payment-core';
import { maintenanceTime } from '@/lib/maintenance-payment-shared';
import {
  DEFAULT_MAINTENANCE_DAYS,
  MAX_MAINTENANCE_DAYS,
  validMaintenanceDays,
  type MaintenanceDeadlineAdminView,
} from '@/lib/maintenance-receipt-shared';
import { siteAdminAccess } from '@/lib/site-admin-neon';
import {
  OPEN_TENANT_REQUEST,
  TENANT_REQUEST_SOURCE,
  maintenancePaymentDeadline,
} from '@/lib/tenant-requests-shared';

const KEY = 'maintenance_payment_period';
const LOCK = 'bhd-r:maintenance-payment-period';

async function requireRoot(claims: SessionClaims) {
  const access = await siteAdminAccess(claims);
  if (!access?.root) throw new Error('forbidden');
}

function daysOf(value: unknown): number {
  const days = obj(value).days;
  return validMaintenanceDays(days) ? days : DEFAULT_MAINTENANCE_DAYS;
}

/** Reads the platform period inside an approval, before that transaction locks its request. */
export async function maintenanceDaysForApproval(tx: ElevatedTx): Promise<number> {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext(${LOCK}))`);
  const [previous] = rowsOf<{ value: string | null }>(
    await tx.execute(sql`select current_setting('app.platform_admin', true) as value`),
  );
  await tx.execute(sql`select set_config('app.platform_admin', 'true', true)`);
  const [row] = rowsOf<{ value: unknown }>(
    await tx.execute(sql`select value from platform_settings where key = ${KEY} limit 1`),
  );
  await tx.execute(
    sql`select set_config('app.platform_admin', ${previous?.value ?? 'false'}, true)`,
  );
  return daysOf(row?.value);
}

export function readMaintenanceDays(): Promise<number> {
  return elevatedTx(async (tx) => {
    const [row] = rowsOf<{ value: unknown }>(
      await tx.execute(sql`select value from platform_settings where key = ${KEY} limit 1`),
    );
    return daysOf(row?.value);
  });
}

type Candidate = {
  id: string;
  organization_id: string;
  organization_ar: string;
  organization_en: string;
  reference: string;
  subject: string;
  tenant_name: string | null;
  invoice_number: string;
  charge: Record<string, unknown>;
  created_at: Date | string;
};

async function candidates(tx: ElevatedTx): Promise<MaintenanceDeadlineAdminView['requests']> {
  const rows = rowsOf<Candidate>(
    await tx.execute(sql`
      select r.id, r.organization_id, o.display_name_ar as organization_ar,
             o.display_name_en as organization_en, r.reference, r.subject,
             p.display_name as tenant_name, i.invoice_number,
             r.metadata->'charge' as charge, i.created_at
      from operational_requests r
      join invoices i
        on i.id::text = r.metadata->'charge'->>'invoiceId'
       and i.organization_id = r.organization_id
      join organizations o on o.id = r.organization_id
      left join parties p on p.id = i.tenant_party_id and p.organization_id = r.organization_id
      where r.type = 'maintenance'
        and r.source = ${TENANT_REQUEST_SOURCE}
        and r.status in ('pending','approved','in_progress','on_hold')
        and i.status in ('issued','overdue','partially_paid')
        and (r.metadata->'charge'->>'payment' = 'before_work'
             or r.metadata->'charge'->>'expiresAt' is not null)
      order by i.created_at
    `),
  );
  const now = Date.now();
  return rows.flatMap((row) => {
    const deadline = chargeDeadline(obj(row.charge), new Date(row.created_at));
    if (!deadline || Date.parse(deadline) <= now) return [];
    return [
      {
        id: row.id,
        organizationId: row.organization_id,
        organizationAr: row.organization_ar,
        organizationEn: row.organization_en,
        reference: row.reference,
        subject: row.subject,
        tenantName: row.tenant_name,
        invoiceNumber: row.invoice_number,
        expiresAt: deadline,
      },
    ];
  });
}

async function viewInTx(tx: ElevatedTx): Promise<MaintenanceDeadlineAdminView> {
  const [row] = rowsOf<{ value: unknown }>(
    await tx.execute(sql`select value from platform_settings where key = ${KEY} limit 1`),
  );
  return { days: daysOf(row?.value), requests: await candidates(tx) };
}

export async function readMaintenanceDeadlineAdmin(claims: SessionClaims) {
  await requireRoot(claims);
  return elevatedTx(viewInTx);
}

async function extendInTx(
  tx: ElevatedTx,
  claims: SessionClaims,
  target: { id: string; organizationId: string },
  change: { totalDays: number } | { additionalDays: number },
): Promise<boolean> {
  const { request, data, charge, invoice } = await lockMaintenancePayment(
    tx,
    target.organizationId,
    target.id,
  );
  if (
    !invoice ||
    request.type !== 'maintenance' ||
    request.source !== TENANT_REQUEST_SOURCE ||
    !OPEN_TENANT_REQUEST.has(request.status) ||
    !['issued', 'overdue', 'partially_paid'].includes(invoice.status)
  ) {
    return false;
  }
  const current = chargeDeadline(charge, invoice.createdAt);
  const now = new Date();
  if (!current || Date.parse(current) <= now.getTime()) return false;

  let next: string;
  let paymentDays: number | undefined;
  if ('totalDays' in change) {
    const start =
      typeof charge.paymentStartedAt === 'string' ? new Date(charge.paymentStartedAt) : invoice.createdAt;
    next = maintenancePaymentDeadline(start, change.totalDays);
    paymentDays = change.totalDays;
  } else {
    next = maintenancePaymentDeadline(new Date(current), change.additionalDays);
    paymentDays =
      (typeof charge.paymentDays === 'number' ? charge.paymentDays : DEFAULT_MAINTENANCE_DAYS) +
      change.additionalDays;
  }
  // Extensions never shorten a deadline, including one previously extended for a single request.
  if (Date.parse(next) <= Date.parse(current)) return false;

  const dueOn = new Date(next).toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
  const note = `مدّدت إدارة الموقع مهلة سداد فاتورة الصيانة ${invoice.invoiceNumber} حتى ${maintenanceTime(next, true)} (بتوقيت عُمان).`;
  await tx
    .update(operationalRequests)
    .set({
      metadata: {
        ...data,
        charge: {
          ...charge,
          expiresAt: next,
          dueOn,
          paymentDays,
          extendedAt: now.toISOString(),
        },
        replies: [
          ...(Array.isArray(data.replies) ? data.replies : []),
          { at: now.toISOString(), by: 'owner', name: 'إدارة الموقع', note },
        ].slice(-40),
      },
      updatedAt: now,
    })
    .where(eq(operationalRequests.id, request.id));
  await tx
    .update(invoices)
    .set({
      dueOn,
      ...(invoice.status === 'overdue' ? { status: 'issued' as const } : {}),
      updatedAt: now,
    })
    .where(eq(invoices.id, invoice.id));
  await tx.insert(workflowEvents).values({
    organizationId: target.organizationId,
    actorUserId: claims.sub,
    resourceType: 'operational_request',
    resourceId: request.id,
    eventType: 'tenant_request.payment_extended',
    fromStatus: request.status,
    toStatus: request.status,
    note,
    metadata: { invoiceId: invoice.id, previousExpiresAt: current, expiresAt: next },
  });
  await mailParty(tx, {templateId: 'maintenance-deadlines-neon-1',
    orgId: target.organizationId,
    partyId: invoice.tenantPartyId,
    requestId: request.id,
    subject: `تمديد مهلة سداد فاتورة الصيانة ${invoice.invoiceNumber}`,
    lines: [note],
  });
  return true;
}

export type MaintenanceDeadlineChange =
  | { action: 'set_period'; days: number; applyToCurrent: boolean }
  | { action: 'extend'; requestId: string; organizationId: string; days: number };

export async function changeMaintenanceDeadline(
  claims: SessionClaims,
  input: MaintenanceDeadlineChange,
): Promise<MaintenanceDeadlineAdminView & { extended: number }> {
  await requireRoot(claims);
  const result = await elevatedTx(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${LOCK}))`);
    let extended = 0;
    if (input.action === 'set_period') {
      if (!validMaintenanceDays(input.days)) throw new Error('invalid_body');
      const value = { days: input.days };
      await tx
        .insert(platformSettings)
        .values({ key: KEY, value, updatedByUserId: claims.sub })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: { value, updatedAt: new Date(), updatedByUserId: claims.sub },
        });
      if (input.applyToCurrent) {
        const list = await candidates(tx);
        for (const item of list) {
          if (await extendInTx(tx, claims, item, { totalDays: input.days })) extended++;
        }
      }
    } else {
      if (!Number.isInteger(input.days) || input.days < 1 || input.days > MAX_MAINTENANCE_DAYS) {
        throw new Error('invalid_body');
      }
      const changed = await extendInTx(
        tx,
        claims,
        { id: input.requestId, organizationId: input.organizationId },
        { additionalDays: input.days },
      );
      if (!changed) throw new Error('maintenance_extension_unavailable');
      extended = 1;
    }
    await tx.insert(auditLogs).values({
      organizationId: input.action === 'extend' ? input.organizationId : null,
      actorUserId: claims.sub,
      action: `site.maintenance_deadline.${input.action}`,
      resourceType: 'operational_request',
      resourceId: input.action === 'extend' ? input.requestId : null,
      requestId: randomUUID(),
      metadata: { ...input, extended },
    });
    return { ...(await viewInTx(tx)), extended };
  }, 30_000);
  sendQueuedEmailsSoon();
  return result;
}
