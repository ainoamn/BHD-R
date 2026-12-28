import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  invoices,
  leases,
  operationalRequests,
  parties,
  payments,
  paymentSessions,
  units,
  workflowEvents,
} from '@bhd-r/db';
import { ensureAccountCodeMap, postSourceDocumentInTx, type GlTx } from '@/lib/accounting-gl-neon';
import { channelFromMethod, postingChargeReceipt } from '@/lib/accounting-posting';
import { appLink, queueBrandedEmail } from '@/lib/email-notify';
import type { ElevatedTx } from '@/lib/elevated-db';
import { formatMoney } from '@/lib/format';
import {
  OPEN_TENANT_REQUEST,
  maintenancePaymentDeadline,
} from '@/lib/tenant-requests-shared';

export type PaymentTx = ElevatedTx;
export const gl = (tx: unknown) => tx as GlTx;

export function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function failPayment(code: string): never {
  throw new Error(code);
}

export function chargeDeadline(
  charge: Record<string, unknown>,
  invoiceCreatedAt: Date | string,
): string | null {
  if (typeof charge.expiresAt === 'string' && charge.expiresAt) return charge.expiresAt;
  if (charge.payment !== 'before_work') return null;
  return maintenancePaymentDeadline(new Date(invoiceCreatedAt));
}

export async function lockMaintenancePayment(tx: PaymentTx, orgId: string, requestId: string) {
  const [request] = await tx
    .select()
    .from(operationalRequests)
    .where(and(eq(operationalRequests.id, requestId), eq(operationalRequests.organizationId, orgId)))
    .for('update')
    .limit(1);
  if (!request) failPayment('tenant_request_not_found');
  const data = obj(request.metadata);
  const charge = obj(data.charge);
  if (typeof charge.invoiceId !== 'string') return { request, data, charge, invoice: null };
  const [invoice] = await tx
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, charge.invoiceId), eq(invoices.organizationId, orgId)))
    .for('update')
    .limit(1);
  return { request, data, charge, invoice: invoice ?? null };
}

export async function cancelMaintenanceInTx(
  tx: PaymentTx,
  input: {
    orgId: string;
    requestId: string;
    actorUserId: string | null;
    automatic: boolean;
    note?: string;
    status?: 'cancelled' | 'rejected';
  },
) {
  const { request, data, charge, invoice } = await lockMaintenancePayment(
    tx,
    input.orgId,
    input.requestId,
  );
  if (request.type !== 'maintenance') failPayment('tenant_request_invalid');
  if (!OPEN_TENANT_REQUEST.has(request.status)) failPayment('tenant_request_closed');
  if (invoice && (invoice.paidMinor > 0n || invoice.status === 'paid')) {
    failPayment('maintenance_cancel_paid');
  }
  const now = new Date();
  const at = now.toISOString();
  const status = input.status ?? 'cancelled';
  const reason = input.automatic
    ? 'أُلغي طلب الصيانة تلقائياً وأُلغيت فاتورته لعدم السداد خلال 3 أيام عمل.'
    : invoice
      ? 'ألغت الإدارة طلب الصيانة وألغت فاتورته غير المسددة.'
      : 'ألغت الإدارة طلب الصيانة.';
  if (invoice && invoice.status !== 'void') {
    await tx
      .update(invoices)
      .set({ status: 'void', publicTokenExpiresAt: now, updatedAt: now })
      .where(eq(invoices.id, invoice.id));
    await tx.insert(workflowEvents).values({
      organizationId: input.orgId,
      actorUserId: input.actorUserId,
      resourceType: 'invoice',
      resourceId: invoice.id,
      eventType: 'invoice.voided',
      fromStatus: invoice.status,
      toStatus: 'void',
      note: reason,
    });
    await tx
      .update(paymentSessions)
      .set({ status: 'cancelled', updatedAt: now })
      .where(
        and(
          eq(paymentSessions.organizationId, input.orgId),
          eq(paymentSessions.invoiceId, invoice.id),
          sql`${paymentSessions.status} in ('created', 'redirected')`,
        ),
      );
  }
  const replies = Array.isArray(data.replies) ? data.replies : [];
  const next = {
    ...data,
    cancelledByManagement: true,
    ...(invoice ? { charge: { ...charge, cancelledAt: at } } : {}),
    replies: [
      ...replies,
      {
        at,
        by: 'owner',
        name: input.automatic ? 'النظام' : null,
        note: [reason, input.note?.trim()].filter(Boolean).join(' — '),
        status,
      },
    ].slice(-40),
  };
  await tx
    .update(operationalRequests)
    .set({ status, metadata: next, completedAt: now, updatedAt: now })
    .where(eq(operationalRequests.id, request.id));
  await tx.insert(workflowEvents).values({
    organizationId: input.orgId,
    actorUserId: input.actorUserId,
    resourceType: 'operational_request',
    resourceId: request.id,
    eventType: input.automatic ? 'tenant_request.payment_expired' : 'tenant_request.cancelled_by_management',
    fromStatus: request.status,
    toStatus: status,
    note: reason,
    metadata: { reference: request.reference, invoiceId: invoice?.id ?? null },
  });
  const partyId = invoice?.tenantPartyId ?? request.requesterPartyId;
  if (partyId) {
    await mailParty(tx, {
      orgId: input.orgId,
      partyId,
      requestId: request.id,
      subject: `أُلغي طلب الصيانة ${request.reference}`,
      lines: [reason, ...(input.note?.trim() ? [input.note.trim()] : [])],
    });
  }
  return { id: request.id, status };
}

export async function mailParty(
  tx: PaymentTx,
  input: { orgId: string; partyId: string; requestId: string; subject: string; lines: string[] },
) {
  const [party] = await tx
    .select({ email: parties.email, name: parties.displayName })
    .from(parties)
    .where(and(eq(parties.id, input.partyId), eq(parties.organizationId, input.orgId)))
    .limit(1);
  if (!party?.email) return;
  await queueBrandedEmail(tx, {
    orgId: input.orgId,
    recipient: party.email,
    recipientName: party.name,
    subject: input.subject,
    title: input.subject,
    aggregateType: 'tenant_request',
    aggregateId: input.requestId,
    tone: 'maintenance',
    lines: input.lines,
    cta: { label: 'فتح طلباتي', url: appLink('/ar/tenant/requests') },
  });
}

/** Records a full payment, its journal entry, and resumes the maintenance request. */
export async function recordMaintenancePaymentInTx(
  tx: PaymentTx,
  input: {
    orgId: string;
    requestId: string;
    actorUserId: string | null;
    method: 'cash' | 'bank_transfer' | 'card' | 'cheque';
    provider?: string;
    providerReference?: string;
  },
) {
  const { request, data, charge, invoice } = await lockMaintenancePayment(
    tx,
    input.orgId,
    input.requestId,
  );
  if (!invoice) failPayment('tenant_request_not_found');
  if (invoice.status === 'paid') failPayment('tenant_charge_paid');
  if (
    invoice.status === 'void' ||
    request.status === 'cancelled' ||
    request.status === 'rejected'
  ) {
    failPayment('tenant_request_closed');
  }
  const amount = invoice.totalMinor - invoice.paidMinor;
  if (amount <= 0n) failPayment('tenant_charge_paid');
  const now = new Date();
  const at = now.toISOString();
  const [payment] = await tx
    .insert(payments)
    .values({
      organizationId: input.orgId,
      invoiceId: invoice.id,
      status: 'succeeded',
      amountMinor: amount,
      currency: invoice.currency,
      minorUnit: invoice.minorUnit,
      provider: input.provider ?? 'manual',
      providerReference: input.providerReference ?? `manual:${invoice.id}:${randomUUID()}`,
      method: input.method,
      receivedAt: now,
    })
    .returning({ id: payments.id });
  if (!payment) failPayment('create_failed');
  await tx
    .update(invoices)
    .set({ paidMinor: invoice.totalMinor, status: 'paid', updatedAt: now })
    .where(eq(invoices.id, invoice.id));

  const [lease] = await tx
    .select({ unitId: leases.unitId, propertyId: units.propertyId })
    .from(leases)
    .innerJoin(units, eq(units.id, leases.unitId))
    .where(and(eq(leases.id, invoice.leaseId), eq(leases.organizationId, input.orgId)))
    .limit(1);
  const map = await ensureAccountCodeMap(gl(tx), input.orgId);
  await postSourceDocumentInTx(gl(tx), {
    organizationId: input.orgId,
    actorUserId: input.actorUserId,
    occurredOn: now.toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' }),
    description: `تحصيل مطالبة ${invoice.invoiceNumber}`,
    sourceType: 'tenant_charge_payment',
    sourceId: payment.id,
    lines: postingChargeReceipt(
      map,
      amount.toString(),
      {
        currency: invoice.currency,
        partyId: invoice.tenantPartyId,
        ...(lease ? { propertyId: lease.propertyId, unitId: lease.unitId } : {}),
      },
      channelFromMethod(input.method),
      'maintenance',
      invoice.invoiceNumber,
    ),
  });

  const reopen = request.status === 'on_hold' && charge.payment === 'before_work';
  const status = reopen ? 'approved' : request.status;
  const methodLabel = {
    cash: 'نقداً',
    bank_transfer: 'تحويلاً بنكياً',
    card: 'بالبطاقة',
    cheque: 'بشيك',
  }[input.method];
  const note = `سُجّل سداد فاتورة الصيانة ${invoice.invoiceNumber} ${methodLabel} (${formatMoney(amount.toString(), invoice.currency, 'ar')}).${reopen ? ' يُستأنف تنفيذ الطلب.' : ''}`;
  const transfer = obj(charge.transfer);
  await tx
    .update(operationalRequests)
    .set({
      status,
      metadata: {
        ...data,
        charge: {
          ...charge,
          paidAt: at,
          paidMethod: input.method,
          ...(transfer.status === 'pending'
            ? {
                transfer: {
                  ...transfer,
                  status: input.method === 'bank_transfer' ? 'confirmed' : 'rejected',
                  ...(input.method === 'bank_transfer'
                    ? {}
                    : { rejection: 'سُددت الفاتورة بطريقة دفع أخرى.' }),
                },
              }
            : {}),
        },
        replies: [
          ...(Array.isArray(data.replies) ? data.replies : []),
          { at, by: 'owner', name: null, note, ...(reopen ? { status } : {}) },
        ].slice(-40),
      },
      updatedAt: now,
    })
    .where(eq(operationalRequests.id, request.id));
  await tx.insert(workflowEvents).values([
    {
      organizationId: input.orgId,
      actorUserId: input.actorUserId,
      resourceType: 'invoice',
      resourceId: invoice.id,
      eventType: 'tenant_charge.payment_recorded',
      fromStatus: invoice.status,
      toStatus: 'paid',
      metadata: {
        invoiceNumber: invoice.invoiceNumber,
        paymentId: payment.id,
        amountMinor: amount.toString(),
        method: input.method,
      },
    },
    {
      organizationId: input.orgId,
      actorUserId: input.actorUserId,
      resourceType: 'operational_request',
      resourceId: request.id,
      eventType: 'tenant_request.charge_paid',
      fromStatus: request.status,
      toStatus: status,
      metadata: { reference: request.reference, invoiceId: invoice.id, method: input.method },
    },
  ]);
  await mailParty(tx, {
    orgId: input.orgId,
    partyId: invoice.tenantPartyId,
    requestId: request.id,
    subject: `تم سداد فاتورة الصيانة ${invoice.invoiceNumber}`,
    lines: [note],
  });
  return { id: request.id, status };
}

export async function latestMaintenanceSessions(
  tx: PaymentTx,
  orgId: string,
  invoiceId: string,
) {
  return tx
    .select()
    .from(paymentSessions)
    .where(
      and(
        eq(paymentSessions.organizationId, orgId),
        eq(paymentSessions.invoiceId, invoiceId),
        sql`${paymentSessions.metadata}->>'maintenanceRequestId' is not null`,
      ),
    )
    .orderBy(desc(paymentSessions.createdAt))
    .limit(10);
}
