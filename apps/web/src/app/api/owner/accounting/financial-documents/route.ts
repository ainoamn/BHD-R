import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { SessionClaims } from '@bhd-r/authz';
import { outboxEvents, workflowEvents } from '@bhd-r/db';
import {
  canManageAccounting,
  canPostAccounting,
  canReadAccounting,
} from '@/lib/accounting-gl-neon';
import type {
  AccountingDocumentKind,
  AccountingFinancialDocuments,
} from '@/lib/accounting-financial-documents-shared';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { elevatedTx, rowsOf } from '@/lib/elevated-db';
import { emailableAddress, queueBrandedEmail } from '@/lib/email-notify';
import { sendQueuedEmailsSoon } from '@/lib/email-outbox';
import { financialDocumentUrl, type FinancialDocumentRef } from '@/lib/financial-document-links';
import {
  documentMoney,
  loadFinancialDocument,
  loadInvoiceRecord,
  type InvoiceRecord,
} from '@/lib/financial-documents-neon';
import { messageTemplate } from '@/lib/message-template-registry';
import { loadMessageTemplates } from '@/lib/message-templates-neon';
import { renderConfiguredWhatsApp, type WhatsAppContent } from '@/lib/message-templates-shared';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { withinViewerTenant } from '@/lib/portal-ops-data';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';
import { deliveryRow, loadWhatsAppConfig } from '@/lib/whatsapp-settings-neon';
import { whatsappDigits } from '@/lib/whatsapp-settings-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const headers = { 'cache-control': 'private, no-store' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

class DocumentError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}

const postSchema = z
  .object({
    invoiceId: z.string().uuid(),
    kind: z.enum(['invoice', 'receipt']),
    channel: z.enum(['both', 'email', 'whatsapp']),
    locale: z.enum(['ar', 'en']).default('ar'),
    email: z.string().trim().max(320).optional(),
    phone: z.string().trim().max(40).optional(),
  })
  .strict();

async function authorizedInvoice(claims: SessionClaims, invoiceId: string): Promise<InvoiceRecord> {
  const orgId = claims.organizationId;
  if (
    !orgId ||
    !(canReadAccounting(claims) || canManageAccounting(claims) || canPostAccounting(claims))
  ) {
    throw new DocumentError('forbidden', 403);
  }
  if (!z.string().uuid().safeParse(invoiceId).success) {
    throw new DocumentError('invalid_input');
  }
  const visible = await withinViewerTenant(claims, async (tx) =>
    rowsOf<{ id: string }>(
      await tx.execute(sql`
        select id from invoices
        where id = ${invoiceId}::uuid and organization_id = ${orgId}::uuid
      `),
    ),
  );
  if (!visible.length) throw new DocumentError('not_found', 404);
  const invoice = await elevatedTx((tx) => loadInvoiceRecord(tx, orgId, invoiceId));
  if (!invoice || invoice.status === 'draft') throw new DocumentError('not_found', 404);
  return invoice;
}

function contentFor(invoice: InvoiceRecord, kind: AccountingDocumentKind, number: string, locale: 'ar' | 'en') {
  const ar = locale === 'ar';
  const ref: FinancialDocumentRef = {
    orgId: invoice.organization_id,
    source: 'invoice',
    id: invoice.id,
    kind,
  };
  const url = financialDocumentUrl(ref);
  const title =
    kind === 'receipt'
      ? ar
        ? `إيصال قبض ${number}`
        : `Payment receipt ${number}`
      : ar
        ? `فاتورة ${number}`
        : `Invoice ${number}`;
  const intro =
    kind === 'receipt'
      ? ar
        ? `نرسل إليكم إيصال القبض الخاص بالفاتورة ${invoice.invoice_number}.`
        : `Please find below the payment receipt for invoice ${invoice.invoice_number}.`
      : ar
        ? 'نرسل إليكم تفاصيل الفاتورة، ويمكنكم تنزيل نسخة منها بصيغة PDF.'
        : 'Please find below your invoice details. You can download a PDF copy.';
  const money = (value: string | bigint) =>
    documentMoney(value, invoice.currency, Number(invoice.minor_unit));
  const remaining = BigInt(invoice.total_minor) - BigInt(invoice.paid_minor);
  const details = [
    { label: ar ? 'رقم الفاتورة' : 'Invoice number', value: invoice.invoice_number },
    ...(invoice.contract_reference
      ? [{ label: ar ? 'رقم العقد' : 'Contract', value: invoice.contract_reference }]
      : []),
    ...(kind === 'receipt'
      ? [{ label: ar ? 'المبلغ المستلم' : 'Amount received', value: money(invoice.paid_minor) }]
      : [
          { label: ar ? 'إجمالي الفاتورة' : 'Invoice total', value: money(invoice.total_minor) },
          { label: ar ? 'تاريخ الاستحقاق' : 'Due date', value: invoice.due_on },
          {
            label: ar ? 'المبلغ المستحق' : 'Amount due',
            value: money(remaining > 0n ? remaining : 0n),
          },
        ]),
  ];
  const name = invoice.tenant_name ?? '';
  const documentText = `${ar ? 'لتنزيل المستند:' : 'Download the document:'}\n${url}`;
  const whatsapp: WhatsAppContent = {
    templateId: 'accounting-document-share',
    title,
    name,
    message: intro,
    details: details.map((item) => `• ${item.label}: ${item.value}`).join('\n'),
    documents: documentText,
    text: [
      `*${title}*`,
      '',
      ar ? `مرحباً${name ? ` ${name}` : ''}،` : `Hello${name ? ` ${name}` : ''},`,
      intro,
      '',
      ...details.map((item) => `• ${item.label}: ${item.value}`),
      '',
      documentText,
      '',
      ar ? 'فريق BHD R' : 'BHD R team',
    ].join('\n'),
  };
  return { ref, url, title, intro, details, whatsapp };
}

async function readDocuments(
  invoice: InvoiceRecord,
  locale: 'ar' | 'en',
): Promise<AccountingFinancialDocuments> {
  const [store, config] = await Promise.all([loadMessageTemplates(), loadWhatsAppConfig()]);
  return elevatedTx(async (tx) => {
    const documents: AccountingFinancialDocuments['documents'] = [];
    for (const kind of ['invoice', 'receipt'] as const) {
      if (kind === 'receipt' && BigInt(invoice.paid_minor) <= 0n) continue;
      const ref: FinancialDocumentRef = {
        orgId: invoice.organization_id,
        source: 'invoice',
        id: invoice.id,
        kind,
      };
      const doc = await loadFinancialDocument(tx, ref);
      if (!doc) continue;
      const content = contentFor(invoice, kind, doc.number, locale);
      documents.push({
        kind,
        number: doc.number,
        url: content.url,
        shareText: renderConfiguredWhatsApp(
          content.whatsapp,
          messageTemplate('accounting-document-share'),
          store,
        ),
      });
    }
    const rows = rowsOf<{
      id: string;
      payload: Record<string, unknown>;
      occurred_at: Date | string;
      published_at: Date | string | null;
      attempts: number;
    }>(
      await tx.execute(sql`
        select id::text, payload, occurred_at, published_at, attempts
        from outbox_events
        where organization_id = ${invoice.organization_id}::uuid
          and topic = 'notification.delivery.requested'
          and aggregate_type = 'accounting_financial_document'
          and aggregate_id = ${invoice.id}::uuid
        order by occurred_at desc
        limit 6
      `),
    );
    return {
      invoiceNumber: invoice.invoice_number,
      tenantName: invoice.tenant_name ?? '',
      email: emailableAddress(invoice.email),
      phone: whatsappDigits(invoice.phone),
      whatsappConfigured: Boolean(config),
      documents,
      deliveries: rows.map((row) => ({
        ...deliveryRow(row),
        kind: String(row.payload.documentKind ?? ''),
      })),
    };
  });
}

async function sendDocument(claims: SessionClaims, input: z.infer<typeof postSchema>) {
  const invoice = await authorizedInvoice(claims, input.invoiceId);
  const orgId = invoice.organization_id;
  const config = await loadWhatsAppConfig();
  const wantEmail = input.channel !== 'whatsapp';
  const wantWhatsApp = input.channel !== 'email';
  const email = wantEmail ? emailableAddress(input.email ?? invoice.email) : null;
  const phone = wantWhatsApp ? whatsappDigits(input.phone ?? invoice.phone) : null;
  if (wantEmail && input.email && !email) throw new DocumentError('invalid_email');
  if (wantWhatsApp && input.phone && !phone) throw new DocumentError('invalid_phone');

  const automaticPhone = config ? phone : null;
  if (!email && !automaticPhone) {
    if (phone && !config) throw new DocumentError('whatsapp_unavailable', 409);
    throw new DocumentError('no_contact');
  }

  await elevatedTx(async (tx) => {
    await tx.execute(sql`select id from invoices where id = ${invoice.id}::uuid for update`);
    const ref: FinancialDocumentRef = {
      orgId,
      source: 'invoice',
      id: invoice.id,
      kind: input.kind,
    };
    if (input.kind === 'receipt' && BigInt(invoice.paid_minor) <= 0n) {
      throw new DocumentError('receipt_unavailable', 409);
    }
    const doc = await loadFinancialDocument(tx, ref);
    if (!doc) throw new DocumentError('not_found', 404);
    const recent = rowsOf<{ id: string }>(
      await tx.execute(sql`
        select id from outbox_events
        where organization_id = ${orgId}::uuid
          and topic = 'notification.delivery.requested'
          and aggregate_type = 'accounting_financial_document'
          and aggregate_id = ${invoice.id}::uuid
          and payload->>'documentKind' = ${input.kind}
          and occurred_at > now() - interval '15 seconds'
        limit 1
      `),
    );
    if (recent.length) throw new DocumentError('cooldown', 429);
    const content = contentFor(invoice, input.kind, doc.number, input.locale);
    const ids: string[] = [];
    if (email) {
      const id = randomUUID();
      const custom = email.toLowerCase() !== (emailableAddress(invoice.email) ?? '').toLowerCase();
      const queued = await queueBrandedEmail(tx, {
        templateId: 'accounting-document-share',
        orgId,
        recipient: email,
        recipientName: custom ? null : invoice.tenant_name,
        subject: content.title,
        title: content.title,
        intro: content.intro,
        details: content.details,
        tone: 'invoice',
        locale: input.locale,
        aggregateType: 'accounting_financial_document',
        aggregateId: invoice.id,
        notificationId: id,
        financialDocuments: [ref],
      });
      if (queued) {
        ids.push(id);
        await tx.execute(sql`
          update outbox_events
          set payload = payload || jsonb_build_object('documentKind', ${input.kind}::text)
          where id = ${id}::uuid
        `);
      }
    }
    if (automaticPhone) {
      const id = randomUUID();
      const custom = automaticPhone !== whatsappDigits(invoice.phone);
      const whatsapp: WhatsAppContent = custom
        ? {
            ...content.whatsapp,
            name: '',
            text: content.whatsapp.text.replace(
              input.locale === 'ar'
                ? `مرحباً${invoice.tenant_name ? ` ${invoice.tenant_name}` : ''}،`
                : `Hello${invoice.tenant_name ? ` ${invoice.tenant_name}` : ''},`,
              input.locale === 'ar' ? 'مرحباً،' : 'Hello,',
            ),
          }
        : content.whatsapp;
      await tx.insert(outboxEvents).values({
        id,
        organizationId: orgId,
        topic: 'notification.delivery.requested',
        aggregateType: 'accounting_financial_document',
        aggregateId: invoice.id,
        payload: {
          correlationId: randomUUID(),
          organizationId: orgId,
          notificationId: id,
          channel: 'whatsapp',
          recipient: automaticPhone,
          text: whatsapp.text,
          templateId: 'accounting-document-share',
          whatsappContent: whatsapp,
          financialDocuments: [ref],
          documentKind: input.kind,
        },
      });
      ids.push(id);
    }
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'invoice',
      resourceId: invoice.id,
      eventType: 'accounting.document_sent',
      note:
        input.kind === 'receipt'
          ? `أُرسل إيصال القبض ${doc.number}.`
          : `أُرسلت الفاتورة ${doc.number}.`,
      metadata: { kind: input.kind, ids },
    });
  });
  sendQueuedEmailsSoon();
  return {
    ...(await readDocuments(invoice, input.locale)),
    notice: {
      email: Boolean(email),
      whatsapp: Boolean(automaticPhone),
      skipped: [
        ...(wantEmail && !email ? ['email'] : []),
        ...(wantWhatsApp && !automaticPhone ? ['whatsapp'] : []),
      ],
    },
  };
}

async function handle(request: Request, mutation: boolean) {
  if (!hasDatabaseUrl()) return json({ error: { code: 'db_unconfigured' } }, 503);
  let claims: SessionClaims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: mutation });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return json(mapped.body, mapped.status);
  }
  try {
    const limited = assertRouteRateLimit({
      key: hashRateKey([
        mutation ? 'accounting-document-write' : 'accounting-document-read',
        claims.sub,
        clientIp(request),
      ]),
      limit: mutation ? 20 : 120,
      windowMs: 60_000,
    });
    if (!limited.ok) return json({ error: { code: 'rate_limited' } }, 429);
    if (mutation) {
      const parsed = postSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) throw new DocumentError('invalid_input');
      return json(await sendDocument(claims, parsed.data));
    }
    const url = new URL(request.url);
    const invoice = await authorizedInvoice(claims, url.searchParams.get('invoiceId') ?? '');
    return json(
      await readDocuments(invoice, url.searchParams.get('locale') === 'en' ? 'en' : 'ar'),
    );
  } catch (error) {
    if (error instanceof DocumentError) return json({ error: { code: error.code } }, error.status);
    console.error(
      '/api/owner/accounting/financial-documents',
      error instanceof Error ? error.message : 'unknown',
    );
    return json({ error: { code: 'failed' } }, 500);
  }
}

export function GET(request: Request) {
  return handle(request, false);
}

export function POST(request: Request) {
  return handle(request, true);
}
