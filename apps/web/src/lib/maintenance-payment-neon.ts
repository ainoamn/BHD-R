import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  invoices,
  leases,
  operationalRequests,
  parties,
  payments,
  paymentSessions,
  properties,
  units,
  workflowEvents,
} from '@bhd-r/db';
import { canReadAccounting, readAccountingSettingsInTx } from '@/lib/accounting-gl-neon';
import { contractQrSvg } from '@/lib/contract-verify';
import {
  maintenanceReceiptPath,
  type MaintenanceReceiptDocument,
} from '@/lib/maintenance-receipt-shared';
import { bankAccountPayeeName, resolveRentBankAccount } from '@/lib/accounting-integrity';
import { appLink, emailableAddress, notifyInTx } from '@/lib/email-notify';
import { elevatedTx, rowsOf } from '@/lib/elevated-db';
import { sendQueuedEmailsSoon } from '@/lib/email-outbox';
import { formatMoney } from '@/lib/format';
import {
  buildMaintenanceReceiptInTx,
  cancelMaintenanceInTx,
  chargeDeadline,
  failPayment,
  gl,
  latestMaintenanceSessions,
  lockMaintenancePayment,
  mailParty,
  obj,
  recordMaintenancePaymentInTx,
  storedMaintenanceReceipt,
  type PaymentTx,
} from '@/lib/maintenance-payment-core';
import {
  MAINTENANCE_RECEIPT_MAX,
  maintenanceTime,
  type AccountingMaintenanceInvoice,
  type MaintenancePaymentSide,
  type MaintenancePaymentView,
} from '@/lib/maintenance-payment-shared';
import {
  paymentLinkUrl,
  queueMaintenancePaymentLink,
  resolvePaymentToken,
  type PaymentLinkChannel,
} from '@/lib/maintenance-payment-links';
import { dispatchQueuedEmails } from '@/lib/email-outbox';
import { deliveryRow, loadWhatsAppConfig } from '@/lib/whatsapp-settings-neon';
import type { PaymentLinkStatus, PendingAccountingMaintenance } from '@/lib/maintenance-payment-links-shared';
import { whatsappDigits } from '@/lib/whatsapp-settings-shared';
import { createLiveCheckoutSession } from '@/lib/payment-gateway-adapters';
import { ownerPartyScope } from '@/lib/portal-ops-data';
import { publicWebOrigin } from '@/lib/seo';
import { readPaymentGatewaysPublic, readProviderCredentials } from '@/lib/site-control-neon';
import { canRecordTenantPayments } from '@/lib/tenant-charges-neon';
import { findTenancyRequestLink } from '@/lib/tenancy-neon';
import { canApproveMaintenanceFromAccounting, canHandleTenantRequests } from '@/lib/tenant-requests-neon';
import {
  OPEN_TENANT_REQUEST,
  TENANT_REQUEST_SOURCE,
  type MaintenanceTransfer,
} from '@/lib/tenant-requests-shared';
import {
  putPrivateObject,
  readPrivateObject,
  s3BucketsReady,
} from '@/lib/upload-property-media-neon';

type Gateway = {
  id: 'thawani' | 'stripe';
  endpoint: string;
  credentials: Record<string, string>;
  active: boolean;
};

type Access = {
  orgId: string;
  requestId: string;
  side: MaintenancePaymentSide;
  partyId: string | null;
  canRecord: boolean;
  canCancel: boolean;
  publicToken?: string;
};

type Session = typeof paymentSessions.$inferSelect;

async function loadGateways(): Promise<{
  gateways: Gateway[];
  card: boolean;
  transfer: boolean;
  sandbox?: boolean;
}> {
  const view = await readPaymentGatewaysPublic();
  const gateways: Gateway[] = [];
  for (const provider of view.providers) {
    if (provider.id !== 'thawani' && provider.id !== 'stripe') continue;
    const credentials = await readProviderCredentials(provider.id);
    if (!credentials.secretKey) continue;
    gateways.push({
      id: provider.id,
      endpoint: provider.endpoint.replace(/\/$/, ''),
      credentials,
      active: provider.active && provider.ready,
    });
  }
  // The platform's pilot gateway is used only while no live provider is enabled.
  const liveEnabled = view.providers.some(
    (provider) => provider.id !== 'bhd_pay_sandbox' && provider.active && provider.ready,
  );
  const sandbox = view.providers.some(
    (provider) => provider.id === 'bhd_pay_sandbox' && provider.active && provider.ready,
  );
  return {
    gateways,
    card: view.methods.card !== false,
    transfer: view.methods.bank_transfer !== false,
    sandbox: sandbox && !liveEnabled && view.methods.card !== false,
  };
}

function isTestGateway(gateway: Gateway): boolean {
  if (gateway.id === 'thawani') return gateway.endpoint.includes('uatcheckout');
  return /^(sk|rk)_test_/.test(gateway.credentials.secretKey ?? '');
}

function activeCardGateway(
  config: Awaited<ReturnType<typeof loadGateways>>,
  currency: string,
): Gateway | null {
  if (!config.card) return null;
  return (
    config.gateways.find(
      (gateway) =>
        gateway.active &&
        !isTestGateway(gateway) &&
        (gateway.id !== 'thawani' || currency === 'OMR'),
    ) ?? null
  );
}

function canViewAccountingMaintenance(claims: SessionClaims): boolean {
  return (
    Boolean(claims.organizationId) &&
    (canReadAccounting(claims) ||
      hasPermission(claims, 'payment.record') ||
      canRecordTenantPayments(claims))
  );
}

async function authorize(
  claims: SessionClaims,
  requestId: string,
  side: MaintenancePaymentSide,
): Promise<Access> {
  if (side === 'tenant') {
    const link = await findTenancyRequestLink(claims.sub, requestId);
    if (!link) failPayment('tenant_request_not_found');
    return {
      orgId: link.organizationId,
      requestId,
      side,
      partyId: link.partyId,
      canRecord: false,
      canCancel: false,
    };
  }
  const orgId = claims.organizationId;
  if (!orgId) failPayment('forbidden');
  const handler = canHandleTenantRequests(claims);
  const finance = canViewAccountingMaintenance(claims);
  if (!handler && !finance) failPayment('forbidden');
  const scoped = ownerPartyScope(claims);
  await elevatedTx(async (tx) => {
    const [row] = await tx
      .select({
        id: operationalRequests.id,
        type: operationalRequests.type,
        source: operationalRequests.source,
        ownerPartyId: properties.ownerPartyId,
      })
      .from(operationalRequests)
      .leftJoin(
        units,
        and(eq(units.id, operationalRequests.unitId), eq(units.organizationId, orgId)),
      )
      .leftJoin(
        properties,
        and(
          eq(
            properties.id,
            sql`coalesce(${operationalRequests.propertyId}, ${units.propertyId})`,
          ),
          eq(properties.organizationId, orgId),
        ),
      )
      .where(
        and(eq(operationalRequests.id, requestId), eq(operationalRequests.organizationId, orgId)),
      )
      .limit(1);
    if (!row || row.type !== 'maintenance') failPayment('tenant_request_not_found');
    if (scoped && row.ownerPartyId !== scoped) failPayment('tenant_request_not_found');
    if (row.source !== TENANT_REQUEST_SOURCE) failPayment('tenant_request_not_found');
  });
  return {
    orgId,
    requestId,
    side,
    partyId: null,
    canRecord: canRecordTenantPayments(claims),
    canCancel: handler,
  };
}

async function locked(tx: PaymentTx, access: Pick<Access, 'orgId' | 'requestId'> & Partial<Access>) {
  const state = await lockMaintenancePayment(tx, access.orgId, access.requestId);
  if (access.publicToken) {
    const resolved = await resolvePaymentToken(tx, access.publicToken);
    if (
      resolved.orgId !== access.orgId ||
      resolved.requestId !== access.requestId ||
      state.invoice?.id !== resolved.invoiceId
    ) {
      failPayment('tenant_request_not_found');
    }
  }
  if (access.publicToken) {
    // The secret token above authorizes access to this specific request and invoice.
    if (state.request.source !== TENANT_REQUEST_SOURCE) {
      failPayment('tenant_request_not_found');
    }
  } else if (access.side === 'tenant') {
    if (
      state.request.source !== TENANT_REQUEST_SOURCE ||
      state.request.requesterPartyId !== access.partyId ||
      (state.invoice && state.invoice.tenantPartyId !== access.partyId)
    ) {
      failPayment('tenant_request_not_found');
    }
  }
  return state;
}

async function gatewayPaid(gateway: Gateway, session: Session): Promise<boolean> {
  if (!session.providerSessionId) return false;
  const savedEndpoint = obj(session.metadata).endpoint;
  if (typeof savedEndpoint === 'string' && savedEndpoint !== gateway.endpoint) {
    failPayment('maintenance_gateway_error');
  }
  if (isTestGateway(gateway)) failPayment('maintenance_gateway_error');
  try {
    if (gateway.id === 'thawani') {
      const response = await fetch(
        `${gateway.endpoint}/checkout/session/${encodeURIComponent(session.providerSessionId)}`,
        {
          headers: { Accept: 'application/json', 'thawani-api-key': gateway.credentials.secretKey! },
          cache: 'no-store',
          signal: AbortSignal.timeout(6_000),
        },
      );
      if (!response.ok) failPayment('maintenance_gateway_error');
      const payload = obj(await response.json());
      const data = obj(payload.data);
      if (data.payment_status !== 'paid') return false;
      if (
        String(data.total_amount) !== session.amountMinor.toString() ||
        String(data.currency ?? 'OMR').toUpperCase() !== session.currency ||
        data.client_reference_id !== session.sessionReference ||
        (data.session_id && data.session_id !== session.providerSessionId)
      ) {
        failPayment('maintenance_gateway_error');
      }
      return true;
    }
    const response = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(session.providerSessionId)}`,
      {
        headers: { Authorization: `Bearer ${gateway.credentials.secretKey!}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(6_000),
      },
    );
    if (!response.ok) failPayment('maintenance_gateway_error');
    const data = obj(await response.json());
    if (data.payment_status !== 'paid') return false;
    if (
      data.livemode !== true ||
      String(data.amount_total) !== session.amountMinor.toString() ||
      String(data.currency ?? '').toUpperCase() !== session.currency ||
      data.client_reference_id !== session.sessionReference
    ) {
      failPayment('maintenance_gateway_error');
    }
    return true;
  } catch {
    return failPayment('maintenance_gateway_error');
  }
}

/** Checks hosted card sessions with the gateway and records a verified payment once. */
async function reconcileCards(
  tx: PaymentTx,
  orgId: string,
  requestId: string,
  gateways: Gateway[],
): Promise<boolean> {
  const state = await lockMaintenancePayment(tx, orgId, requestId);
  if (!state.invoice) return false;
  const sessions = await latestMaintenanceSessions(tx, orgId, state.invoice.id);
  let recorded = state.invoice.status === 'paid';
  for (const session of sessions) {
    if (session.status === 'completed' || !session.providerSessionId) continue;
    const gateway = gateways.find((item) => item.id === session.provider);
    if (!gateway) failPayment('maintenance_gateway_error');
    const paid = await gatewayPaid(gateway, session);
    if (!paid) continue;
    const current = await lockMaintenancePayment(tx, orgId, requestId);
    const invoice = current.invoice!;
    const remaining = invoice.totalMinor - invoice.paidMinor;
    if (
      invoice.status === 'void' ||
      invoice.status === 'paid' ||
      current.request.status === 'cancelled' ||
      current.request.status === 'rejected' ||
      remaining !== session.amountMinor
    ) {
      // Keep a trace for the accountant when the gateway collected money that cannot settle this invoice.
      await tx.insert(workflowEvents).values({
        organizationId: orgId,
        actorUserId: null,
        resourceType: 'invoice',
        resourceId: invoice.id,
        eventType: 'maintenance_payment.card_review',
        note: 'وصل دفع بالبطاقة يحتاج إلى مراجعة المحاسب.',
        metadata: {
          sessionId: session.id,
          amountMinor: session.amountMinor.toString(),
          currency: session.currency,
        },
      });
      await tx
        .update(paymentSessions)
        .set({
          status: 'completed',
          metadata: { ...obj(session.metadata), reviewRequired: true },
          updatedAt: new Date(),
        })
        .where(eq(paymentSessions.id, session.id));
      await notifyInTx(tx, {
        orgId,
        aggregateType: 'invoice',
        aggregateId: invoice.id,
        audience: { rolesOf: { orgId, roles: ['finance_manager', 'organization_owner', 'organization_admin'] } },
        content: () => ({templateId: 'maintenance-payment-neon-1',
          tone: 'alert',
          subject: `دفعة بالبطاقة تحتاج إلى مراجعة — ${invoice.invoiceNumber}`,
          title: 'دفعة بالبطاقة تحتاج إلى مراجعة',
          lines: [
            `وصل دفع بالبطاقة بقيمة ${formatMoney(session.amountMinor.toString(), session.currency, 'ar')} للفاتورة ${invoice.invoiceNumber}، ويحتاج إلى مراجعة أو استرداد.`,
          ],
        }),
      });
      continue;
    }
    await recordMaintenancePaymentInTx(tx, {
      orgId,
      requestId,
      actorUserId: null,
      method: 'card',
      provider: session.provider,
      providerReference: session.providerSessionId,
    });
    await tx
      .update(paymentSessions)
      .set({ status: 'completed', updatedAt: new Date() })
      .where(eq(paymentSessions.id, session.id));
    recorded = true;
  }
  return recorded;
}

function expired(deadline: string | null): boolean {
  return Boolean(deadline && Date.now() >= new Date(deadline).getTime());
}

async function expireInTx(
  tx: PaymentTx,
  orgId: string,
  requestId: string,
  gateways: Gateway[],
): Promise<boolean> {
  let state = await lockMaintenancePayment(tx, orgId, requestId);
  if (!state.invoice || state.request.type !== 'maintenance') return false;
  if (!OPEN_TENANT_REQUEST.has(state.request.status)) return false;
  if (state.invoice.status === 'paid' || state.invoice.status === 'void') return false;
  const deadline = chargeDeadline(state.charge, state.invoice.createdAt);
  if (!expired(deadline)) return false;
  if (obj(state.charge.transfer).status === 'pending') return false;
  // A partial payment is left for management to resolve without voiding money already received.
  if (state.invoice.paidMinor > 0n) return false;
  await reconcileCards(tx, orgId, requestId, gateways);
  state = await lockMaintenancePayment(tx, orgId, requestId);
  if (!state.invoice || state.invoice.status === 'paid' || state.invoice.paidMinor > 0n) {
    return false;
  }
  await cancelMaintenanceInTx(tx, { orgId, requestId, actorUserId: null, automatic: true });
  return true;
}

const TX_TIMEOUT = 30_000;

export async function expireMaintenancePayments(budgetMs = 12_000) {
  const started = Date.now();
  const candidates = await elevatedTx(async (tx) =>
    rowsOf<{
      id: string;
      organization_id: string;
      charge: Record<string, unknown>;
      created_at: Date | string;
      invoice_status: string;
      paid_minor: string;
      has_card: boolean;
    }>(
      await tx.execute(sql`
        select r.id, r.organization_id, r.metadata->'charge' as charge, i.created_at,
               i.status as invoice_status, i.paid_minor::text as paid_minor,
               exists (
                 select 1 from payment_sessions s
                 where s.invoice_id = i.id and s.organization_id = i.organization_id
                   and s.metadata->>'maintenanceRequestId' is not null
                   and s.status <> 'completed' and s.provider_session_id is not null
                   and s.created_at > now() - interval '10 days'
               ) as has_card
        from operational_requests r
        join invoices i
          on i.id::text = r.metadata->'charge'->>'invoiceId'
         and i.organization_id = r.organization_id
        where r.type = 'maintenance'
          and (
            (r.status in ('pending','approved','in_progress','on_hold')
              and i.status in ('issued','overdue')
              and i.paid_minor = 0
              and (r.metadata->'charge'->>'payment' = 'before_work'
                   or r.metadata->'charge'->>'expiresAt' is not null)
              and coalesce(r.metadata->'charge'->'transfer'->>'status','') <> 'pending')
            or exists (
              select 1 from payment_sessions s
              where s.invoice_id = i.id and s.organization_id = i.organization_id
                and s.metadata->>'maintenanceRequestId' is not null
                and s.status <> 'completed' and s.provider_session_id is not null
                and s.created_at > now() - interval '10 days'
            )
          )
        order by i.created_at
      `),
    ),
  );
  const due = candidates.filter(
    (row) =>
      row.has_card ||
      expired(chargeDeadline(obj(row.charge), row.created_at)),
  );
  if (!due.length) return { cancelled: 0, failed: 0 };
  const config = due.some((row) => row.has_card)
    ? await loadGateways()
    : { gateways: [], card: false, transfer: false };
  let cancelled = 0;
  let failed = 0;
  for (const row of due) {
    if (Date.now() - started > budgetMs) break;
    try {
      const did = await elevatedTx(async (tx) => {
        if (row.has_card) {
          await reconcileCards(tx, row.organization_id, row.id, config.gateways);
        }
        return expireInTx(tx, row.organization_id, row.id, config.gateways);
      }, TX_TIMEOUT);
      if (did) cancelled++;
    } catch (error) {
      failed++;
      console.error(
        '[maintenance-payments] expiration failed',
        row.id,
        error instanceof Error ? error.message : 'unknown',
      );
    }
  }
  sendQueuedEmailsSoon();
  return { cancelled, failed };
}

/** Lazy expiration for one request; failures are retried by the scheduled job. */
async function refreshOne(access: Access, forceCards = false) {
  const needs = await elevatedTx(async (tx) => {
    const [row] = await tx
      .select({ metadata: operationalRequests.metadata, status: operationalRequests.status })
      .from(operationalRequests)
      .where(
        and(
          eq(operationalRequests.id, access.requestId),
          eq(operationalRequests.organizationId, access.orgId),
        ),
      )
      .limit(1);
    const charge = obj(obj(row?.metadata).charge);
    if (typeof charge.invoiceId !== 'string') return { cards: false, due: false };
    const [invoice] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, charge.invoiceId), eq(invoices.organizationId, access.orgId)))
      .limit(1);
    if (!invoice) return { cards: false, due: false };
    const sessions = await latestMaintenanceSessions(tx, access.orgId, invoice.id);
    return {
      cards:
        sessions.some((session) => session.status !== 'completed' && session.providerSessionId) &&
        (forceCards || invoice.status !== 'paid'),
      due:
        expired(chargeDeadline(charge, invoice.createdAt)) &&
        invoice.status !== 'paid' &&
        invoice.status !== 'void' &&
        Boolean(row && OPEN_TENANT_REQUEST.has(row.status)),
    };
  });
  if (!needs.cards && !needs.due) return;
  const config = needs.cards
    ? await loadGateways()
    : { gateways: [] as Gateway[], card: false, transfer: false };
  await elevatedTx(async (tx) => {
    await locked(tx, access);
    if (needs.cards) await reconcileCards(tx, access.orgId, access.requestId, config.gateways);
    await expireInTx(tx, access.orgId, access.requestId, config.gateways);
  }, TX_TIMEOUT);
}

function transferOf(charge: Record<string, unknown>): MaintenanceTransfer | null {
  const transfer = obj(charge.transfer);
  if (
    typeof transfer.id !== 'string' ||
    (transfer.status !== 'pending' &&
      transfer.status !== 'confirmed' &&
      transfer.status !== 'rejected')
  ) {
    return null;
  }
  return {
    id: transfer.id,
    status: transfer.status,
    submittedAt: typeof transfer.submittedAt === 'string' ? transfer.submittedAt : '',
    reference: typeof transfer.reference === 'string' ? transfer.reference : null,
    fileName: typeof transfer.fileName === 'string' ? transfer.fileName : '',
    rejection: typeof transfer.rejection === 'string' ? transfer.rejection : null,
  };
}

async function receiptDocument(
  tx: PaymentTx,
  access: Access,
  charge: Record<string, unknown>,
  invoiceId: string,
): Promise<MaintenanceReceiptDocument | null> {
  let receipt = storedMaintenanceReceipt(charge);
  if (!receipt) {
    const [payment] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(
        and(
          eq(payments.organizationId, access.orgId),
          eq(payments.invoiceId, invoiceId),
          eq(payments.status, 'succeeded'),
        ),
      )
      .orderBy(desc(payments.receivedAt))
      .limit(1);
    if (!payment) return null;
    receipt = await buildMaintenanceReceiptInTx(tx, {
      orgId: access.orgId,
      requestId: access.requestId,
      paymentId: payment.id,
    });
  }
  const url = access.publicToken
    ? appLink(paymentLinkPath(access.publicToken))
    : appLink(maintenanceReceiptPath('ar', access.requestId, access.side));
  return { ...receipt, url, qrSvg: await contractQrSvg(url) };
}

export async function readMaintenancePayment(
  claims: SessionClaims,
  requestId: string,
  side: MaintenancePaymentSide,
  verify = false,
): Promise<MaintenancePaymentView> {
  const access = await authorize(claims, requestId, side);
  return readPaymentForAccess(access, verify);
}

async function publicAccess(token: string): Promise<Access> {
  const resolved = await elevatedTx((tx) => resolvePaymentToken(tx, token));
  return {
    orgId: resolved.orgId,
    requestId: resolved.requestId,
    side: 'tenant',
    partyId: null,
    canRecord: false,
    canCancel: false,
    publicToken: token,
  };
}

export async function readPublicMaintenancePayment(token: string, verify = false) {
  const access = await publicAccess(token);
  const view = await readPaymentForAccess(access, verify);
  const invoice = await elevatedTx(async (tx) => {
    const state = await locked(tx, access);
    const inv = state.invoice!;
    const [details] = rowsOf<{
      tenant_name: string;
      issuer_ar: string;
      issuer_en: string;
      description: string | null;
    }>(
      await tx.execute(sql`
        select p.display_name as tenant_name, o.display_name_ar as issuer_ar,
               o.display_name_en as issuer_en,
               (select string_agg(il.description, ', ') from invoice_lines il
                 where il.invoice_id = i.id and il.organization_id = i.organization_id) as description
        from invoices i
        join organizations o on o.id = i.organization_id
        join parties p on p.id = i.tenant_party_id and p.organization_id = i.organization_id
        where i.id = ${inv.id}::uuid and i.organization_id = ${access.orgId}::uuid
      `),
    );
    return {
      tenantName: details?.tenant_name ?? '—',
      issuerAr: details?.issuer_ar || 'BHD R',
      issuerEn: details?.issuer_en || 'BHD R',
      description: details?.description || state.request.subject,
      issuedOn: String(inv.issuedOn),
      dueOn: String(inv.dueOn),
      subtotalMinor: inv.subtotalMinor.toString(),
      taxMinor: inv.taxMinor.toString(),
    };
  });
  const url = appLink(paymentLinkPath(token));
  return { view, invoice: { ...invoice, url, qrSvg: await contractQrSvg(url) } };
}

function paymentLinkPath(token: string) {
  return `/ar/pay/${token}`;
}

async function readPaymentForAccess(
  access: Access,
  verify = false,
): Promise<MaintenancePaymentView> {
  let gatewayError = false;
  try {
    await refreshOne(access, verify);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'maintenance_gateway_error') throw error;
    gatewayError = true;
  }
  if (gatewayError && verify) failPayment('maintenance_gateway_error');
  const config = await loadGateways();
  return elevatedTx(async (tx) => {
    const { request, charge, invoice } = await locked(tx, access);
    if (!invoice) failPayment('tenant_request_not_found');
    const [lease] = await tx
      .select({
        propertyId: units.propertyId,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
      })
      .from(leases)
      .innerJoin(units, eq(units.id, leases.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .where(and(eq(leases.id, invoice.leaseId), eq(leases.organizationId, access.orgId)))
      .limit(1);
    const settings = await readAccountingSettingsInTx(gl(tx), access.orgId);
    const bank = resolveRentBankAccount(settings.bankAccounts, lease?.propertyId ?? request.propertyId);
    const paid = invoice.status === 'paid';
    const cancelled =
      !paid &&
      (invoice.status === 'void' ||
        request.status === 'cancelled' ||
        request.status === 'rejected');
    return {
      requestId: request.id,
      reference: request.reference,
      requestStatus: request.status,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      currency: invoice.currency,
      totalMinor: invoice.totalMinor.toString(),
      remainingMinor: (invoice.totalMinor - invoice.paidMinor).toString(),
      state: paid ? 'paid' : cancelled ? 'cancelled' : 'unpaid',
      expiresAt: chargeDeadline(charge, invoice.createdAt),
      paidMethod: typeof charge.paidMethod === 'string' ? charge.paidMethod : null,
      transfer: transferOf(charge),
      cardAvailable: Boolean(activeCardGateway(config, invoice.currency) || config.sandbox),
      cardMode: activeCardGateway(config, invoice.currency)
        ? 'live'
        : config.sandbox
          ? 'sandbox'
          : null,
      subject: request.subject,
      propertyNameAr: lease?.propertyNameAr ?? null,
      propertyNameEn: lease?.propertyNameEn ?? null,
      unitCode: lease?.unitCode ?? null,
      issuedAt: invoice.createdAt.toISOString(),
      paidMinor: invoice.paidMinor.toString(),
      paymentReceipt: paid ? await receiptDocument(tx, access, charge, invoice.id) : null,
      transferAvailable: config.transfer,
      canRecordPayments: access.canRecord,
      canCancel: access.canCancel,
      bank: bank
        ? {
            bankName: bank.bankName,
            holderAr: bankAccountPayeeName(bank, false),
            holderEn: bankAccountPayeeName(bank, true),
            iban: bank.iban,
            accountNumber: bank.accountNumber,
          }
        : null,
    };
  });
}

function assertPayable(state: Awaited<ReturnType<typeof locked>>) {
  const { invoice, request, charge } = state;
  if (!invoice) failPayment('tenant_request_not_found');
  if (invoice.status === 'paid') failPayment('tenant_charge_paid');
  if (
    invoice.status === 'void' ||
    invoice.status === 'draft' ||
    request.status === 'cancelled' ||
    request.status === 'rejected'
  ) {
    failPayment('tenant_request_closed');
  }
  if (
    expired(chargeDeadline(charge, invoice.createdAt)) &&
    obj(charge.transfer).status !== 'pending' &&
    invoice.paidMinor === 0n &&
    OPEN_TENANT_REQUEST.has(request.status)
  ) {
    failPayment('maintenance_payment_expired');
  }
  return invoice;
}

export type MaintenancePaymentAction =
  | { action: 'card'; locale: 'ar' | 'en' }
  | {
      action: 'card_sandbox';
      testCard: 'visa' | 'demo' | 'declined';
      cardholderName: string;
    }
  | { action: 'transfer'; bytes: Buffer; fileName: string; reference: string }
  | { action: 'cash' }
  | { action: 'confirm_transfer'; transferId: string }
  | { action: 'reject_transfer'; transferId: string; note: string }
  | { action: 'cancel'; note: string }
  | { action: 'verify' };

function receiptType(bytes: Buffer): { mime: string; ext: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (bytes.length >= 5 && bytes.toString('ascii', 0, 5) === '%PDF-') {
    return { mime: 'application/pdf', ext: 'pdf' };
  }
  return null;
}

export async function actOnMaintenancePayment(
  claims: SessionClaims,
  requestId: string,
  side: MaintenancePaymentSide,
  input: MaintenancePaymentAction,
): Promise<{ ok: true; redirectUrl?: string }> {
  const access = await authorize(claims, requestId, side);
  return actForAccess(claims, access, requestId, side, input);
}

export async function actOnPublicMaintenancePayment(
  token: string,
  input: MaintenancePaymentAction,
): Promise<{ ok: true; redirectUrl?: string }> {
  if (!['card', 'card_sandbox', 'transfer', 'verify'].includes(input.action)) {
    failPayment('forbidden');
  }
  const access = await publicAccess(token);
  return actForAccess(null, access, access.requestId, 'tenant', input);
}

async function actForAccess(
  claims: SessionClaims | null,
  access: Access,
  requestId: string,
  side: MaintenancePaymentSide,
  input: MaintenancePaymentAction,
): Promise<{ ok: true; redirectUrl?: string }> {
  if (side === 'tenant') {
    if (!['card', 'card_sandbox', 'transfer', 'verify'].includes(input.action)) {
      failPayment('forbidden');
    }
  } else {
    if (input.action === 'card' || input.action === 'card_sandbox' || input.action === 'transfer') {
      failPayment('forbidden');
    }
    if (input.action === 'cancel') {
      if (!access.canCancel) failPayment('forbidden');
    } else if (input.action !== 'verify' && !access.canRecord) {
      failPayment('forbidden');
    }
  }

  const actorId = claims?.sub ?? null;
  let receipt: { mime: string; ext: string } | null = null;
  if (input.action === 'transfer') {
    receipt = receiptType(input.bytes);
    if (
      !receipt ||
      input.bytes.length < 1 ||
      input.bytes.length > MAINTENANCE_RECEIPT_MAX
    ) {
      failPayment('maintenance_receipt_invalid');
    }
  }

  const config = await loadGateways();
  if (input.action === 'transfer' && !config.transfer) failPayment('forbidden');

  // Commit expiration separately so a rejected late payment cannot roll it back.
  await elevatedTx(async (tx) => {
    await locked(tx, access);
    await reconcileCards(tx, access.orgId, requestId, config.gateways);
    await expireInTx(tx, access.orgId, requestId, config.gateways);
  }, TX_TIMEOUT);

  if (input.action === 'verify') {
    sendQueuedEmailsSoon();
    return { ok: true };
  }

  const transferId = randomUUID();
  let stored: Record<string, unknown> | null = null;
  if (input.action === 'transfer' && receipt) {
    stored = {
      storage: 'inline',
      mime: receipt.mime,
      data: input.bytes.toString('base64'),
    };
    if (s3BucketsReady()) {
      const key = `org/${access.orgId}/requests/${requestId}/receipts/${transferId}.${receipt.ext}`;
      try {
        await putPrivateObject(key, input.bytes, receipt.mime);
        stored = { storage: 's3', mime: receipt.mime, key };
      } catch (error) {
        console.error('maintenance receipt upload failed', error instanceof Error ? error.message : '');
      }
    }
  }

  const result = await elevatedTx<{ ok: true; redirectUrl?: string }>(async (tx) => {
    const state = await locked(tx, access);
    const { request, data, charge } = state;
    const orgId = access.orgId;
    const now = new Date();

    if (input.action === 'cancel') {
      await cancelMaintenanceInTx(tx, {
        orgId,
        requestId,
        actorUserId: actorId,
        automatic: false,
        note: input.note,
      });
      return { ok: true };
    }

    const transfer = obj(charge.transfer);
    if (input.action === 'cash') {
      if (!state.invoice) failPayment('tenant_request_not_found');
      await recordMaintenancePaymentInTx(tx, {
        orgId,
        requestId,
        actorUserId: actorId,
        method: 'cash',
      });
      return { ok: true };
    }

    if (input.action === 'confirm_transfer' || input.action === 'reject_transfer') {
      if (transfer.status !== 'pending' || transfer.id !== input.transferId) {
        failPayment('maintenance_transfer_changed');
      }
      if (!state.invoice || state.invoice.status === 'void') failPayment('tenant_request_closed');
      if (input.action === 'confirm_transfer') {
        await recordMaintenancePaymentInTx(tx, {
          orgId,
          requestId,
          actorUserId: actorId,
          method: 'bank_transfer',
        });
        return { ok: true };
      }
      const note = input.note.trim().slice(0, 500);
      if (!note) failPayment('tenant_request_invalid');
      const deadline = chargeDeadline(charge, state.invoice.createdAt);
      // Give the tenant one day to correct a receipt rejected after the original deadline.
      const nextDeadline =
        deadline && expired(deadline)
          ? new Date(now.getTime() + 24 * 3_600_000).toISOString()
          : deadline;
      const message = `رُفض إيصال التحويل للفاتورة ${state.invoice.invoiceNumber}: ${note}`;
      await tx
        .update(operationalRequests)
        .set({
          metadata: {
            ...data,
            charge: {
              ...charge,
              ...(nextDeadline ? { expiresAt: nextDeadline } : {}),
              transfer: { ...transfer, status: 'rejected', rejection: note },
            },
            replies: [
              ...(Array.isArray(data.replies) ? data.replies : []),
              { at: now.toISOString(), by: 'owner', name: null, note: message },
            ].slice(-40),
          },
          updatedAt: now,
        })
        .where(eq(operationalRequests.id, request.id));
      await mailParty(tx, {templateId: 'maintenance-payment-neon-2',
        orgId,
        partyId: state.invoice.tenantPartyId,
        requestId,
        subject: `مراجعة إيصال التحويل — ${state.invoice.invoiceNumber}`,
        lines: [
          message,
          ...(nextDeadline
            ? [`آخر موعد للسداد: ${maintenanceTime(nextDeadline, true)} (بتوقيت عُمان).`]
            : []),
        ],
      });
      return { ok: true };
    }

    const invoice = assertPayable(state);
    if (transfer.status === 'pending') failPayment('maintenance_transfer_pending');
    const remaining = invoice.totalMinor - invoice.paidMinor;

    if (input.action === 'transfer' && stored) {
      const [event] = await tx
        .insert(workflowEvents)
        .values({
          organizationId: orgId,
          actorUserId: actorId,
          resourceType: 'maintenance_receipt',
          resourceId: request.id,
          eventType: 'maintenance_payment.transfer_submitted',
          metadata: { transferId, invoiceId: invoice.id, ...stored },
        })
        .returning({ id: workflowEvents.id });
      if (!event) failPayment('create_failed');
      const reference = input.reference.trim().slice(0, 100) || null;
      const fileName = Array.from(input.fileName)
        .filter((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
        .join('')
        .slice(0, 120);
      await tx
        .update(operationalRequests)
        .set({
          metadata: {
            ...data,
            charge: {
              ...charge,
              transfer: {
                id: transferId,
                eventId: event.id,
                status: 'pending',
                submittedAt: now.toISOString(),
                reference,
                fileName,
              },
            },
            replies: [
              ...(Array.isArray(data.replies) ? data.replies : []),
              {
                at: now.toISOString(),
                by: 'tenant',
                name: null,
                note: `أرفقت إيصال التحويل البنكي للفاتورة ${invoice.invoiceNumber}، وهو بانتظار تأكيد الإدارة.`,
              },
            ].slice(-40),
          },
          updatedAt: now,
        })
        .where(eq(operationalRequests.id, request.id));
      const content = {
        tone: 'invoice' as const,
        subject: `إيصال تحويل بانتظار التأكيد — ${invoice.invoiceNumber}`,
        title: 'أرسل المستأجر إيصال تحويل بنكي',
        lines: [
          `أرسل المستأجر إيصال تحويل لفاتورة الصيانة ${invoice.invoiceNumber} بقيمة ${formatMoney(remaining.toString(), invoice.currency, 'ar')}.`,
          'راجع الإيصال وأكد استلام المبلغ أو ارفض الإيصال.',
        ],
      };
      await notifyInTx(tx, {
        orgId,
        aggregateType: 'tenant_request',
        aggregateId: request.id,
        audience: { managersOf: { orgId, propertyId: request.propertyId } },
        content: () => ({templateId: 'maintenance-payment-neon-3',
          ...content,
          cta: { label: 'فتح الطلب', url: appLink(`/ar/owner/requests?focus=${request.id}`) },
        }),
      });
      await notifyInTx(tx, {
        orgId,
        aggregateType: 'tenant_request',
        aggregateId: request.id,
        audience: { rolesOf: { orgId, roles: ['finance_manager'] } },
        content: () => ({templateId: 'maintenance-payment-neon-4',
          ...content,
          cta: { label: 'فتح المحاسبة', url: appLink('/ar/owner/accounting') },
        }),
      });
      return { ok: true };
    }

    if (input.action === 'card_sandbox') {
      if (activeCardGateway(config, invoice.currency) || !config.sandbox) {
        failPayment('maintenance_card_unavailable');
      }
      if (input.cardholderName.trim().length < 2) failPayment('maintenance_card_invalid');
      if (input.testCard === 'declined') failPayment('maintenance_card_declined');
      const reference = `sandbox:${randomUUID()}`;
      await recordMaintenancePaymentInTx(tx, {
        orgId,
        requestId,
        actorUserId: actorId,
        method: 'card',
        provider: 'bhd_pay_sandbox',
        providerReference: reference,
        cardLast4: input.testCard === 'visa' ? '4242' : '1989',
        cardBrand: 'visa',
      });
      await tx.insert(paymentSessions).values({
        organizationId: orgId,
        invoiceId: invoice.id,
        provider: 'bhd_pay_sandbox',
        sessionReference: reference,
        idempotencyKey: reference,
        status: 'completed',
        amountMinor: remaining,
        currency: invoice.currency,
        providerSessionId: reference,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
        metadata: { maintenanceRequestId: request.id, pilot: true },
      });
      return { ok: true };
    }

    if (input.action === 'card') {
      const gateway = activeCardGateway(config, invoice.currency);
      if (!gateway) failPayment('maintenance_card_unavailable');
      const sessions = await latestMaintenanceSessions(tx, orgId, invoice.id);
      const reusable = sessions.find(
        (session) =>
          session.provider === gateway.id &&
          session.status === 'redirected' &&
          session.redirectUrl &&
          session.expiresAt.getTime() > now.getTime() + 60_000 &&
          session.amountMinor === remaining &&
          obj(session.metadata).endpoint === gateway.endpoint &&
          Boolean(obj(session.metadata).publicLink) === Boolean(access.publicToken),
      );
      if (reusable?.redirectUrl) return { ok: true, redirectUrl: reusable.redirectUrl };

      const reference = randomUUID();
      const back = access.publicToken
        ? `${publicWebOrigin()}/${input.locale}/pay/${access.publicToken}?maintenancePayment=${encodeURIComponent(request.id)}`
        : `${publicWebOrigin()}/${input.locale}/tenant/requests?maintenancePayment=${encodeURIComponent(request.id)}`;
      const successUrl = `${back}&result=success`;
      const cancelUrl = `${back}&result=cancel`;
      let checkout: { redirectUrl: string; providerSessionId: string } | null = null;
      try {
        if (gateway.id === 'thawani') {
          checkout = await createLiveCheckoutSession({
            providerId: 'thawani',
            endpoint: gateway.endpoint,
            credentials: gateway.credentials,
            amountMinor: remaining,
            currency: invoice.currency,
            clientReference: reference,
            successUrl,
            cancelUrl,
            productName: `Maintenance ${invoice.invoiceNumber}`,
          });
        } else {
          const body = new URLSearchParams({
            mode: 'payment',
            success_url: successUrl,
            cancel_url: cancelUrl,
            client_reference_id: reference,
            'payment_method_types[0]': 'card',
            'line_items[0][quantity]': '1',
            'line_items[0][price_data][currency]': invoice.currency.toLowerCase(),
            'line_items[0][price_data][unit_amount]': remaining.toString(),
            'line_items[0][price_data][product_data][name]': `Maintenance ${invoice.invoiceNumber}`,
          });
          const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${gateway.credentials.secretKey!}`,
              'Content-Type': 'application/x-www-form-urlencoded',
              'Idempotency-Key': reference,
            },
            body,
            signal: AbortSignal.timeout(12_000),
          });
          if (!response.ok) failPayment('maintenance_gateway_error');
          const payload = obj(await response.json());
          if (typeof payload.url === 'string' && typeof payload.id === 'string') {
            checkout = { redirectUrl: payload.url, providerSessionId: payload.id };
          }
        }
      } catch (error) {
        console.error('maintenance checkout failed', error instanceof Error ? error.message : '');
        failPayment('maintenance_gateway_error');
      }
      if (!checkout || !checkout.redirectUrl.startsWith('https://')) {
        failPayment('maintenance_gateway_error');
      }
      await tx.insert(paymentSessions).values({
        organizationId: orgId,
        invoiceId: invoice.id,
        provider: gateway.id,
        sessionReference: reference,
        idempotencyKey: reference,
        status: 'redirected',
        amountMinor: remaining,
        currency: invoice.currency,
        redirectUrl: checkout.redirectUrl,
        providerSessionId: checkout.providerSessionId,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
        metadata: {
          maintenanceRequestId: request.id,
          endpoint: gateway.endpoint,
          ...(access.publicToken ? { publicLink: true } : {}),
        },
      });
      return { ok: true, redirectUrl: checkout.redirectUrl };
    }
    return failPayment('tenant_request_invalid');
  }, TX_TIMEOUT);
  sendQueuedEmailsSoon();
  return result;
}

export async function readMaintenanceReceipt(
  claims: SessionClaims,
  requestId: string,
  side: MaintenancePaymentSide,
): Promise<{ mime: string; bytes: Buffer } | null> {
  const access = await authorize(claims, requestId, side);
  const stored = await elevatedTx(async (tx) => {
    const state = await locked(tx, access);
    const eventId = obj(state.charge.transfer).eventId;
    if (typeof eventId !== 'string') return null;
    const [event] = await tx
      .select({ metadata: workflowEvents.metadata })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.id, eventId),
          eq(workflowEvents.organizationId, access.orgId),
          eq(workflowEvents.resourceType, 'maintenance_receipt'),
          eq(workflowEvents.resourceId, requestId),
        ),
      )
      .limit(1);
    return event ? obj(event.metadata) : null;
  });
  if (!stored || typeof stored.mime !== 'string') return null;
  if (stored.storage === 'inline' && typeof stored.data === 'string') {
    return { mime: stored.mime, bytes: Buffer.from(stored.data, 'base64') };
  }
  if (stored.storage === 's3' && typeof stored.key === 'string') {
    const bytes = await readPrivateObject(stored.key);
    return bytes ? { mime: stored.mime, bytes } : null;
  }
  return null;
}

export async function listAccountingMaintenanceInvoices(
  claims: SessionClaims,
): Promise<{ invoices: AccountingMaintenanceInvoice[]; reviews: AccountingMaintenanceInvoice[] }> {
  if (!canViewAccountingMaintenance(claims)) failPayment('forbidden');
  const orgId = claims.organizationId!;
  const scoped = ownerPartyScope(claims);
  const rows = await elevatedTx((tx) =>
    tx
      .select({
        requestId: operationalRequests.id,
        reference: operationalRequests.reference,
        requestStatus: operationalRequests.status,
        metadata: operationalRequests.metadata,
        invoiceNumber: invoices.invoiceNumber,
        invoiceStatus: invoices.status,
        createdAt: invoices.createdAt,
        currency: invoices.currency,
        totalMinor: invoices.totalMinor,
        paidMinor: invoices.paidMinor,
        tenantName: parties.displayName,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        review: sql<boolean>`exists (
          select 1 from payment_sessions s
          where s.invoice_id = ${invoices.id}
            and s.organization_id = ${invoices.organizationId}
            and s.metadata->>'reviewRequired' = 'true'
        )`,
      })
      .from(operationalRequests)
      .innerJoin(
        invoices,
        and(
          eq(invoices.organizationId, operationalRequests.organizationId),
          sql`${invoices.id}::text = ${operationalRequests.metadata}->'charge'->>'invoiceId'`,
        ),
      )
      .innerJoin(leases, eq(leases.id, invoices.leaseId))
      .innerJoin(units, eq(units.id, leases.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .leftJoin(parties, eq(parties.id, invoices.tenantPartyId))
      .where(
        and(
          eq(operationalRequests.organizationId, orgId),
          eq(operationalRequests.type, 'maintenance'),
          ...(scoped ? [eq(properties.ownerPartyId, scoped)] : []),
          sql`(
            ${invoices.status} in ('issued','partially_paid','overdue')
            or exists (
              select 1 from payment_sessions s
              where s.invoice_id = ${invoices.id}
                and s.organization_id = ${invoices.organizationId}
                and s.metadata->>'reviewRequired' = 'true'
            )
          )`,
        ),
      )
      .orderBy(desc(invoices.createdAt))
      .limit(200),
  );

  // Apply overdue cancellations when the accountant opens the list as well.
  const overdue = rows.filter((row) => {
    const charge = obj(obj(row.metadata).charge);
    return (
      row.invoiceStatus !== 'paid' &&
      row.invoiceStatus !== 'void' &&
      row.paidMinor === 0n &&
      OPEN_TENANT_REQUEST.has(row.requestStatus) &&
      obj(charge.transfer).status !== 'pending' &&
      expired(chargeDeadline(charge, row.createdAt))
    );
  });
  const removed = new Set<string>();
  if (overdue.length) {
    const config = await loadGateways();
    const started = Date.now();
    for (const row of overdue.slice(0, 10)) {
      if (Date.now() - started > 8_000) break;
      try {
        const settled = await elevatedTx(async (tx) => {
          await expireInTx(tx, orgId, row.requestId, config.gateways);
          const current = await lockMaintenancePayment(tx, orgId, row.requestId);
          return current.invoice?.status === 'paid' || current.invoice?.status === 'void';
        }, TX_TIMEOUT);
        if (settled) removed.add(row.requestId);
      } catch (error) {
        console.error(
          '[maintenance-payments] refresh failed',
          error instanceof Error ? error.message : 'unknown',
        );
      }
    }
  }

  const map = (row: (typeof rows)[number]): AccountingMaintenanceInvoice => {
    const charge = obj(obj(row.metadata).charge);
    return {
      requestId: row.requestId,
      reference: row.reference,
      invoiceNumber: row.invoiceNumber,
      tenantName: row.tenantName,
      propertyNameAr: row.propertyNameAr,
      propertyNameEn: row.propertyNameEn,
      unitCode: row.unitCode,
      currency: row.currency,
      remainingMinor: (row.totalMinor - row.paidMinor).toString(),
      totalMinor: row.totalMinor.toString(),
      expiresAt: chargeDeadline(charge, row.createdAt),
      transferPending: obj(charge.transfer).status === 'pending',
    };
  };
  return {
    invoices: rows
      .filter(
        (row) =>
          !removed.has(row.requestId) &&
          ['issued', 'partially_paid', 'overdue'].includes(row.invoiceStatus) &&
          row.requestStatus !== 'cancelled' &&
          row.requestStatus !== 'rejected',
      )
      .map(map),
    reviews: rows.filter((row) => row.review).map(map),
  };
}

async function authorizeLinkSender(claims: SessionClaims, requestId: string): Promise<Access> {
  const access = await authorize(claims, requestId, 'staff');
  if (
    !canHandleTenantRequests(claims) &&
    !canRecordTenantPayments(claims) &&
    !hasPermission(claims, 'invoice.create')
  ) {
    failPayment('forbidden');
  }
  return access;
}

export async function readPaymentLinkStatus(
  claims: SessionClaims,
  requestId: string,
  locale: 'ar' | 'en' = 'ar',
): Promise<PaymentLinkStatus> {
  const access = await authorizeLinkSender(claims, requestId);
  const whatsappConfigured = Boolean(await loadWhatsAppConfig());
  return elevatedTx(async (tx) => {
    const { request, data, charge, invoice } = await locked(tx, access);
    if (!invoice) failPayment('tenant_request_not_found');
    const [party] = await tx
      .select({ email: parties.email, phone: parties.phone })
      .from(parties)
      .where(and(eq(parties.id, invoice.tenantPartyId), eq(parties.organizationId, access.orgId)))
      .limit(1);
    const link = obj(data.paymentLink);
    const ids = Array.isArray(link.ids)
      ? link.ids.filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))
      : [];
    const deliveries = ids.length
      ? rowsOf<{
          id: string;
          payload: Record<string, unknown>;
          occurred_at: Date | string;
          published_at: Date | string | null;
          attempts: number;
        }>(
          await tx.execute(sql`
            select id::text, payload, occurred_at, published_at, attempts
            from outbox_events
            where organization_id = ${access.orgId}::uuid
              and id = any(${`{${ids.join(',')}}`}::uuid[])
            order by payload->>'channel'
          `),
        ).map((row) => deliveryRow(row))
      : [];
    const deadline = chargeDeadline(charge, invoice.createdAt);
    const payable =
      ['issued', 'partially_paid', 'overdue'].includes(invoice.status) &&
      request.status !== 'cancelled' &&
      request.status !== 'rejected' &&
      obj(charge.transfer).status !== 'pending' &&
      !(deadline && expired(deadline) && invoice.paidMinor === 0n);
    return {
      requestId: request.id,
      invoiceNumber: invoice.invoiceNumber,
      payable,
      email: emailableAddress(party?.email),
      phone: whatsappDigits(party?.phone),
      url: payable ? paymentLinkUrl(request.id, data, locale) : null,
      lastSentAt: typeof link.sentAt === 'string' && ids.length ? link.sentAt : null,
      whatsappConfigured,
      deliveries,
    };
  });
}

export async function resendPaymentLink(
  claims: SessionClaims,
  requestId: string,
  channel: PaymentLinkChannel,
  locale: 'ar' | 'en',
): Promise<PaymentLinkStatus> {
  const access = await authorizeLinkSender(claims, requestId);
  const sent = await elevatedTx(
    (tx) =>
      queueMaintenancePaymentLink(tx, {
        orgId: access.orgId,
        requestId,
        actorUserId: claims.sub,
        resend: true,
        channel,
      }),
    TX_TIMEOUT,
  );
  try {
    await dispatchQueuedEmails({ budgetMs: 15_000, ids: sent.ids });
  } catch (error) {
    console.error(
      'payment link dispatch failed',
      error instanceof Error ? error.message : 'unknown',
    );
  }
  return readPaymentLinkStatus(claims, requestId, locale);
}

/** Finds the maintenance request behind an invoice shown in the accounting review dialog. */
export async function maintenanceRequestForInvoice(
  claims: SessionClaims,
  invoiceId: string,
): Promise<string> {
  const orgId = claims.organizationId;
  if (!orgId) failPayment('forbidden');
  const [row] = await elevatedTx((tx) =>
    tx
      .select({ id: operationalRequests.id })
      .from(operationalRequests)
      .where(
        and(
          eq(operationalRequests.organizationId, orgId),
          eq(operationalRequests.type, 'maintenance'),
          eq(operationalRequests.source, TENANT_REQUEST_SOURCE),
          sql`${operationalRequests.metadata}->'charge'->>'invoiceId' = ${invoiceId}`,
        ),
      )
      .limit(1),
  );
  if (!row) failPayment('tenant_request_not_found');
  await authorizeLinkSender(claims, row.id);
  return row.id;
}

export async function listPendingAccountingMaintenance(
  claims: SessionClaims,
): Promise<PendingAccountingMaintenance[]> {
  if (!canApproveMaintenanceFromAccounting(claims)) return [];
  const orgId = claims.organizationId!;
  const scoped = ownerPartyScope(claims);
  return elevatedTx(async (tx) =>
    rowsOf<PendingAccountingMaintenance>(
      await tx.execute(sql`
        select r.id::text as "requestId", r.reference, r.subject,
               p.display_name as "tenantName",
               pr.name_ar as "propertyNameAr", pr.name_en as "propertyNameEn",
               un.code as "unitCode", l.currency
        from operational_requests r
        join leases l
          on l.id::text = r.metadata->>'leaseId' and l.organization_id = r.organization_id
        left join units un
          on un.id = coalesce(r.unit_id, l.unit_id) and un.organization_id = r.organization_id
        left join properties pr
          on pr.id = coalesce(r.property_id, un.property_id) and pr.organization_id = r.organization_id
        left join parties p
          on p.id = r.requester_party_id and p.organization_id = r.organization_id
        where r.organization_id = ${orgId}::uuid
          and r.type = 'maintenance'
          and r.source = ${TENANT_REQUEST_SOURCE}
          and r.status = 'pending'
          and r.requester_party_id is not null
          and (r.metadata->'charge' is null or r.metadata->'charge' = 'null'::jsonb)
          ${scoped ? sql`and pr.owner_party_id = ${scoped}::uuid` : sql``}
        order by r.created_at desc
        limit 100
      `),
    ),
  );
}
