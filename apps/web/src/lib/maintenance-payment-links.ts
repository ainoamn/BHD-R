import 'server-only';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { operationalRequests, outboxEvents, workflowEvents } from '@bhd-r/db';
import { buildFieldKeyring, decryptField, encryptField } from '@bhd-r/security';
import { emailableAddress, queueBrandedEmail } from '@/lib/email-notify';
import { rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import { formatMoney } from '@/lib/format';
import {
  chargeDeadline,
  failPayment,
  lockMaintenancePayment,
  obj,
} from '@/lib/maintenance-payment-core';
import { maintenanceTime } from '@/lib/maintenance-payment-shared';
import { publicWebOrigin } from '@/lib/seo';
import { financialDocumentUrl } from '@/lib/financial-document-links';
import { TENANT_REQUEST_SOURCE } from '@/lib/tenant-requests-shared';
import { whatsappDigits } from '@/lib/whatsapp-settings-shared';

const LINK_DAYS = 30;

export type PaymentLinkChannel = 'both' | 'email' | 'whatsapp';

function linkKey() {
  return buildFieldKeyring('maintenance-payment-link');
}

function secretOf(requestId: string, link: Record<string, unknown>): string | null {
  if (typeof link.secretEncrypted !== 'string') return null;
  try {
    return decryptField(link.secretEncrypted, linkKey(), `maintenance-link:${requestId}`);
  } catch {
    return null;
  }
}

export function parsePaymentToken(token: string): { requestId: string; secret: string } | null {
  const match =
    /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_([A-Za-z0-9_-]{43})$/.exec(
      token,
    );
  return match ? { requestId: match[1]!, secret: match[2]! } : null;
}

export async function resolvePaymentToken(tx: ElevatedTx, token: string) {
  const parsed = parsePaymentToken(token);
  if (!parsed) failPayment('tenant_request_not_found');
  const [request] = await tx
    .select({
      id: operationalRequests.id,
      organizationId: operationalRequests.organizationId,
      type: operationalRequests.type,
      source: operationalRequests.source,
      metadata: operationalRequests.metadata,
    })
    .from(operationalRequests)
    .where(eq(operationalRequests.id, parsed.requestId))
    .limit(1);
  if (!request || request.type !== 'maintenance' || request.source !== TENANT_REQUEST_SOURCE) {
    failPayment('tenant_request_not_found');
  }
  const data = obj(request.metadata);
  const link = obj(data.paymentLink);
  const secret = secretOf(request.id, link);
  if (!secret) failPayment('tenant_request_not_found');
  const left = Buffer.from(secret);
  const right = Buffer.from(parsed.secret);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    failPayment('tenant_request_not_found');
  }
  if (
    typeof link.expiresAt !== 'string' ||
    !(Date.parse(link.expiresAt) > Date.now()) ||
    link.invoiceId !== obj(data.charge).invoiceId
  ) {
    failPayment('tenant_request_not_found');
  }
  return {
    orgId: request.organizationId,
    requestId: request.id,
    invoiceId: String(link.invoiceId),
  };
}

async function contactOf(tx: ElevatedTx, orgId: string, partyId: string) {
  const [previous] = rowsOf<{ value: string | null }>(
    await tx.execute(sql`select current_setting('app.platform_admin', true) as value`),
  );
  await tx.execute(sql`select set_config('app.platform_admin', 'true', true)`);
  try {
    const [contact] = rowsOf<{
      name: string;
      email: string | null;
      phone: string | null;
      user_email: string | null;
      locale: string | null;
    }>(
      await tx.execute(sql`
        select p.display_name as name, p.email, p.phone,
               u.email as user_email, u.locale
        from parties p
        left join lateral (
          select users.email, users.locale
          from users
          where users.disabled_at is null
            and (
              users.id::text = p.metadata->>'userId'
              or exists (
                select 1 from memberships m
                where m.user_id = users.id
                  and m.organization_id = p.organization_id
                  and m.party_id = p.id
                  and m.status = 'active'
                  and m.role_key = 'tenant'
              )
            )
          order by (users.id::text = p.metadata->>'userId') desc nulls last
          limit 1
        ) u on true
        where p.id = ${partyId}::uuid and p.organization_id = ${orgId}::uuid
        limit 1
      `),
    );
    return {
      name: contact?.name ?? '',
      email: emailableAddress(contact?.email) ?? emailableAddress(contact?.user_email),
      phone: whatsappDigits(contact?.phone),
      locale: contact?.locale === 'en' ? ('en' as const) : ('ar' as const),
    };
  } finally {
    await tx.execute(
      sql`select set_config('app.platform_admin', ${previous?.value || 'false'}, true)`,
    );
  }
}

/** Queues the invoice and its direct payment link for the customer on both channels. */
export async function queueMaintenancePaymentLink(
  tx: ElevatedTx,
  input: {
    orgId: string;
    requestId: string;
    actorUserId: string | null;
    resend: boolean;
    channel?: PaymentLinkChannel;
    note?: string;
  },
): Promise<{ ids: string[]; email: boolean; whatsapp: boolean }> {
  const { request, data, charge, invoice } = await lockMaintenancePayment(
    tx,
    input.orgId,
    input.requestId,
  );
  if (
    !invoice ||
    request.type !== 'maintenance' ||
    request.source !== TENANT_REQUEST_SOURCE
  ) {
    failPayment('tenant_request_not_found');
  }
  if (invoice.status === 'paid') failPayment('tenant_charge_paid');
  if (
    !['issued', 'partially_paid', 'overdue'].includes(invoice.status) ||
    request.status === 'cancelled' ||
    request.status === 'rejected'
  ) {
    failPayment('tenant_request_closed');
  }
  const deadline = chargeDeadline(charge, invoice.createdAt);
  if (
    deadline &&
    Date.now() >= Date.parse(deadline) &&
    obj(charge.transfer).status !== 'pending' &&
    invoice.paidMinor === 0n
  ) {
    failPayment('maintenance_payment_expired');
  }
  if (obj(charge.transfer).status === 'pending') failPayment('maintenance_transfer_pending');

  const previous = obj(data.paymentLink);
  const now = new Date();
  if (
    input.resend &&
    typeof previous.sentAt === 'string' &&
    now.getTime() - Date.parse(previous.sentAt) < 30_000 &&
    Array.isArray(previous.ids) &&
    previous.ids.length > 0
  ) {
    failPayment('maintenance_link_cooldown');
  }

  const contact = await contactOf(tx, input.orgId, invoice.tenantPartyId);
  const channel = input.channel ?? 'both';
  const email = channel !== 'whatsapp' ? contact.email : null;
  const phone = channel !== 'email' ? contact.phone : null;
  if (input.resend && !email && !phone) failPayment('maintenance_link_no_contact');

  const reusable =
    previous.invoiceId === invoice.id ? secretOf(request.id, previous) : null;
  const secret = reusable ?? randomBytes(32).toString('base64url');
  const token = `${request.id}_${secret}`;
  const locale = contact.locale;
  const ar = locale === 'ar';
  const url = `${publicWebOrigin()}/${locale}/pay/${token}`;
  const invoiceUrl = financialDocumentUrl({
    orgId: input.orgId,
    source: 'invoice',
    id: invoice.id,
    kind: 'invoice',
  });

  const [details] = rowsOf<{
    issuer_ar: string;
    issuer_en: string;
    property_ar: string | null;
    property_en: string | null;
    unit_code: string | null;
    description: string | null;
  }>(
    await tx.execute(sql`
      select o.display_name_ar as issuer_ar, o.display_name_en as issuer_en,
             pr.name_ar as property_ar, pr.name_en as property_en, un.code as unit_code,
             (select string_agg(il.description, ', ') from invoice_lines il
               where il.invoice_id = i.id and il.organization_id = i.organization_id) as description
      from invoices i
      join organizations o on o.id = i.organization_id
      join leases l on l.id = i.lease_id and l.organization_id = i.organization_id
      left join units un on un.id = l.unit_id and un.organization_id = i.organization_id
      left join properties pr on pr.id = un.property_id and pr.organization_id = i.organization_id
      where i.id = ${invoice.id}::uuid and i.organization_id = ${input.orgId}::uuid
    `),
  );

  const money = (value: bigint) => formatMoney(value.toString(), invoice.currency, locale);
  const remaining = money(invoice.totalMinor - invoice.paidMinor);
  const issuer = ar
    ? details?.issuer_ar || details?.issuer_en || 'BHD R'
    : details?.issuer_en || details?.issuer_ar || 'BHD R';
  const property = [
    ar ? details?.property_ar || details?.property_en : details?.property_en || details?.property_ar,
    details?.unit_code,
  ]
    .filter(Boolean)
    .join(' - ');
  const description = details?.description || request.subject;
  const deadlineText = deadline ? maintenanceTime(deadline, ar) : String(invoice.dueOn);
  const title = input.resend
    ? ar
      ? `رابط دفع فاتورة الصيانة ${invoice.invoiceNumber}`
      : `Payment link for maintenance invoice ${invoice.invoiceNumber}`
    : ar
      ? `تم اعتماد طلب الصيانة — فاتورة ${invoice.invoiceNumber}`
      : `Maintenance request approved — invoice ${invoice.invoiceNumber}`;
  const intro = ar
    ? `${input.resend ? 'نرسل إليكم' : 'تم اعتماد طلب الصيانة الخاص بكم. نرسل إليكم'} فاتورة الصيانة الصادرة من ${issuer}. يرجى مراجعة تفاصيل الفاتورة وإتمام السداد قبل الموعد المحدد.`
    : `${input.resend ? 'Please find below' : 'Your maintenance request has been approved. Please find below'} the maintenance invoice issued by ${issuer}. Please review the invoice and complete payment before the deadline.`;

  const rows = [
    { label: ar ? 'رقم الفاتورة' : 'Invoice number', value: invoice.invoiceNumber },
    { label: ar ? 'رقم الطلب' : 'Request number', value: request.reference },
    { label: ar ? 'البيان' : 'Description', value: description },
    ...(property ? [{ label: ar ? 'العقار والوحدة' : 'Property and unit', value: property }] : []),
    { label: ar ? 'تاريخ الإصدار' : 'Issue date', value: String(invoice.issuedOn) },
    { label: ar ? 'إجمالي الفاتورة' : 'Invoice total', value: money(invoice.totalMinor) },
    ...(invoice.paidMinor > 0n
      ? [{ label: ar ? 'المدفوع' : 'Paid', value: money(invoice.paidMinor) }]
      : []),
    { label: ar ? 'المبلغ المستحق' : 'Amount due', value: remaining },
    {
      label: ar ? 'آخر موعد للسداد (بتوقيت عُمان)' : 'Payment deadline (Muscat time)',
      value: deadlineText,
    },
  ];

  const ids: string[] = [];
  let sentEmail = false;
  let sentWhatsApp = false;
  if (email) {
    const id = randomUUID();
    sentEmail = await queueBrandedEmail(tx, {templateId: 'maintenance-payment-links-1',
      orgId: input.orgId,
      recipient: email,
      recipientName: contact.name,
      subject: title.slice(0, 180),
      title,
      intro,
      tone: 'invoice',
      aggregateType: 'tenant_request',
      aggregateId: request.id,
      notificationId: id,
      paymentInvoiceId: invoice.id,
      locale,
      financialDocuments: [
        { orgId: input.orgId, source: 'invoice', id: invoice.id, kind: 'invoice' },
      ],
      details: rows,
      lines: input.note
        ? [ar ? `ملاحظة الإدارة: «${input.note}»` : `Management note: ${input.note}`]
        : [],
      cta: { label: ar ? 'ادفع الآن عبر الإنترنت' : 'Pay online now', url },
    });
    if (sentEmail) ids.push(id);
  }
  if (phone) {
    const id = randomUUID();
    const text = [
      `*${title}*`,
      '',
      ar ? `مرحباً ${contact.name}` : `Hello ${contact.name}`,
      intro,
      '',
      ...rows.map((row) => `• ${row.label}: ${row.value}`),
      '',
      ar ? 'ادفع الآن عبر الإنترنت:' : 'Pay online now:',
      url,
      '',
      ar ? 'لتنزيل الفاتورة:' : 'Download the invoice:',
      invoiceUrl,
    ].join('\n');
    await tx.insert(outboxEvents).values({
      id,
      organizationId: input.orgId,
      topic: 'notification.delivery.requested',
      aggregateType: 'tenant_request',
      aggregateId: request.id,
      payload: {
        correlationId: randomUUID(),
        organizationId: input.orgId,
        notificationId: id,
        channel: 'whatsapp',
        recipient: phone,
        text: text.slice(0, 4000),
        templateId: 'maintenance-payment-links-1',
        financialDocuments: [
          { orgId: input.orgId, source: 'invoice', id: invoice.id, kind: 'invoice' },
        ],
        whatsappContent: {
          templateId: 'maintenance-payment-links-1',
          text: text.slice(0, 4000),
          title,
          name: contact.name,
          message: intro,
          details: rows.map((row) => `• ${row.label}: ${row.value}`).join('\n'),
          link: url,
          documents: invoiceUrl,
        },
        paymentInvoiceId: invoice.id,
        payment: {
          name: contact.name || (ar ? 'عميلنا العزيز' : 'customer'),
          invoiceNumber: invoice.invoiceNumber,
          details: ar
            ? `${description.slice(0, 160)}، المبلغ المستحق ${remaining}، آخر موعد للسداد ${deadlineText} بتوقيت عُمان`
            : `${description.slice(0, 160)}, amount due ${remaining}, payment deadline ${deadlineText} Muscat time`,
          url,
        },
      },
    });
    ids.push(id);
    sentWhatsApp = true;
  }

  const at = now.toISOString();
  await tx
    .update(operationalRequests)
    .set({
      metadata: {
        ...data,
        paymentLink: {
          invoiceId: invoice.id,
          secretEncrypted:
            reusable && typeof previous.secretEncrypted === 'string'
              ? previous.secretEncrypted
              : encryptField(secret, linkKey(), `maintenance-link:${request.id}`),
          expiresAt: new Date(now.getTime() + LINK_DAYS * 86_400_000).toISOString(),
          sentAt: at,
          ids,
          count: (typeof previous.count === 'number' ? previous.count : 0) + (ids.length ? 1 : 0),
        },
      },
    })
    .where(eq(operationalRequests.id, request.id));

  await tx.insert(workflowEvents).values({
    organizationId: input.orgId,
    actorUserId: input.actorUserId,
    resourceType: 'operational_request',
    resourceId: request.id,
    eventType: input.resend
      ? 'maintenance_payment.link_resent'
      : 'maintenance_payment.link_created',
    note:
      ids.length > 0
        ? `أُرسل رابط دفع الفاتورة ${invoice.invoiceNumber} للعميل عبر ${[sentEmail ? 'البريد الإلكتروني' : '', sentWhatsApp ? 'واتساب' : ''].filter(Boolean).join(' و')}.`
        : `تعذّر إرسال رابط دفع الفاتورة ${invoice.invoiceNumber} لعدم وجود بريد إلكتروني أو رقم هاتف للعميل.`,
    metadata: { invoiceId: invoice.id, email: sentEmail, whatsapp: sentWhatsApp, ids },
  });

  return { ids, email: sentEmail, whatsapp: sentWhatsApp };
}

export function paymentLinkUrl(requestId: string, metadata: unknown, locale: 'ar' | 'en' = 'ar') {
  const link = obj(obj(metadata).paymentLink);
  const secret = secretOf(requestId, link);
  if (!secret || typeof link.expiresAt !== 'string' || Date.parse(link.expiresAt) <= Date.now()) {
    return null;
  }
  return `${publicWebOrigin()}/${locale}/pay/${requestId}_${secret}`;
}
