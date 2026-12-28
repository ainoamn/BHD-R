import 'server-only';
import { sql } from 'drizzle-orm';
import { after } from 'next/server';
import { z } from 'zod';
import { elevatedTx, rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import { EMAIL_TONES, type EmailTone } from '@/lib/email-template';
import type { MessageTemplateStore } from '@/lib/message-templates-shared';
import {
  loadWhatsAppConfig,
  sendWhatsAppCloud,
  type WhatsAppConfig,
} from '@/lib/whatsapp-settings-neon';

/** Same topic and claim rules as the worker's dispatcher, so both can run without double sends. */
const TOPIC = 'notification.delivery.requested';
export const EMAIL_MAX_ATTEMPTS = 6;
/** A notice that could not go out within this window is stale; it is never sent late. */
export const EMAIL_MAX_AGE_HOURS = 12;
const BATCH = 10;

const financialRefSchema = z.object({
  orgId: z.string().uuid(),
  source: z.enum(['invoice', 'lease', 'stay']),
  id: z.string().uuid(),
  kind: z.enum(['invoice', 'receipt']),
  key: z.string().optional(),
  paymentId: z.string().uuid().optional(),
});

const documentLinkSchema = z.object({
  kind: z.enum(['invoice', 'receipt', 'document']),
  url: z.string(),
  reference: z.string().optional(),
});

const storedContentSchema = z.object({
  tone: z.enum(EMAIL_TONES as [EmailTone, ...EmailTone[]]),
  recipientName: z.string().nullable().optional(),
  subject: z.string(),
  title: z.string(),
  intro: z.string().optional(),
  lines: z.array(z.string()).optional(),
  details: z.array(z.object({ label: z.string(), value: z.string() })).optional(),
  cta: z.object({ label: z.string(), url: z.string() }).optional(),
  footnote: z.string().optional(),
  heroImageUrl: z.string().optional(),
  warmClosing: z.boolean().optional(),
  documents: z.array(documentLinkSchema).optional(),
  locale: z.enum(['ar', 'en']).optional(),
  templateId: z.string().optional(),
});

const emailMessageSchema = z.object({
  channel: z.literal('email'),
  recipient: z.email().max(320),
  subject: z.string().min(1).max(300),
  text: z.string().min(1).max(50_000),
  html: z.string().max(200_000).optional(),
  paymentInvoiceId: z.string().uuid().optional(),
  templateId: z.string().optional(),
  content: storedContentSchema.optional(),
  financialDocuments: z.array(financialRefSchema).optional(),
});

const whatsappMessageSchema = z.object({
  channel: z.literal('whatsapp'),
  recipient: z.string().regex(/^\d{10,15}$/),
  text: z.string().min(1).max(4000),
  payment: z
    .object({
      name: z.string(),
      invoiceNumber: z.string(),
      details: z.string(),
      url: z.string(),
    })
    .optional(),
  paymentInvoiceId: z.string().uuid().optional(),
  templateId: z.string().optional(),
  financialDocuments: z.array(financialRefSchema).optional(),
  whatsappContent: z
    .object({
      templateId: z.string().optional(),
      text: z.string(),
      title: z.string().optional(),
      name: z.string().nullable().optional(),
      message: z.string().optional(),
      details: z.string().optional(),
      link: z.string().optional(),
      documents: z.string().optional(),
    })
    .optional(),
});

const messageSchema = z.discriminatedUnion('channel', [emailMessageSchema, whatsappMessageSchema]);

type Outcome = 'sent' | 'retry' | 'reject' | 'skip';

export type EmailDeliveryState = 'sent' | 'sending' | 'failed';

export type DispatchSummary = {
  configured: boolean;
  sent: number;
  retried: number;
  dropped: number;
};

function settings(): { key: string; from: string } | null {
  const key = process.env.RESEND_API_KEY?.trim();
  const sender = process.env.RESEND_FROM_EMAIL?.trim();
  // The shared sender address may carry another product's name; BHD R mail always says BHD R.
  const address = sender?.match(/<([^>]+)>/)?.[1]?.trim() ?? sender;
  if (!key || !address?.includes('@')) return null;
  return { key, from: `BHD R <${address}>` };
}

export function emailDeliveryState(row: {
  publishedAt: Date | string | null;
  occurredAt: Date | string;
  attempts: number;
}): EmailDeliveryState {
  if (row.publishedAt) return 'sent';
  const age = Date.now() - new Date(row.occurredAt).getTime();
  if (row.attempts >= EMAIL_MAX_ATTEMPTS || age > EMAIL_MAX_AGE_HOURS * 3_600_000) return 'failed';
  return 'sending';
}

async function sendEmail(
  config: { key: string; from: string },
  id: string,
  message: z.infer<typeof emailMessageSchema>,
): Promise<Outcome> {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8_000),
      headers: {
        authorization: `Bearer ${config.key}`,
        'content-type': 'application/json',
        'idempotency-key': `bhd-r-outbox-${id}`,
      },
      body: JSON.stringify({
        from: config.from,
        to: [message.recipient],
        subject: message.subject,
        text: message.text,
        html: message.html,
        headers: { 'X-BHD-R-Notification-Id': id },
      }),
    });
    if (response.ok) return 'sent';
    // 400/422: the message itself is unacceptable; 401/403/429/5xx can clear up later.
    return response.status === 400 || response.status === 422 ? 'reject' : 'retry';
  } catch {
    return 'retry';
  }
}

type Delivery = {
  outcome: Outcome;
  error?: string | undefined;
  messageId?: string | undefined;
};

async function deliver(
  tx: ElevatedTx,
  emailConfig: { key: string; from: string } | null,
  whatsappConfig: WhatsAppConfig | null,
  id: string,
  message: z.infer<typeof messageSchema>,
  store: MessageTemplateStore,
): Promise<Delivery> {
  if (message.paymentInvoiceId) {
    const [invoice] = rowsOf<{ status: string }>(
      await tx.execute(sql`select status from invoices where id = ${message.paymentInvoiceId}::uuid`),
    );
    if (!invoice || !['issued', 'partially_paid', 'overdue'].includes(invoice.status)) {
      return {
        outcome: 'reject',
        error: 'لم تُرسل لأن الفاتورة لم تعد مستحقة / Invoice is no longer due',
      };
    }
  }
  if (message.channel === 'email' && !emailConfig) return { outcome: 'skip' };
  if (message.channel === 'whatsapp' && !whatsappConfig) return { outcome: 'reject' };
  try {
    const { loadDeliveryContext, prepareEmailDelivery, prepareWhatsAppDelivery } = await import(
      '@/lib/notification-delivery-render'
    );
    const context = await loadDeliveryContext(tx, id);
    if (!context) return { outcome: 'retry', error: 'Notification context unavailable' };
    if (message.channel === 'email') {
      const rendered = await prepareEmailDelivery(tx, id, context, message, store);
      const outcome = await sendEmail(emailConfig!, id, { ...message, ...rendered });
      return {
        outcome,
        ...(outcome === 'sent'
          ? {}
          : { error: 'تعذّر إرسال البريد الإلكتروني / Email could not be sent' }),
      };
    }
    const rendered = await prepareWhatsAppDelivery(tx, context, message, store);
    return sendWhatsAppCloud(whatsappConfig!, {
      recipient: message.recipient,
      text: rendered.text,
      ...(rendered.payment ? { payment: rendered.payment } : {}),
    });
  } catch (error) {
    console.error(
      'notification rendering failed',
      id,
      error instanceof Error ? error.message : 'unknown',
    );
    return {
      outcome: 'retry',
      error: 'تعذّر تجهيز الرسالة أو مستنداتها / Unable to prepare the message or its documents',
    };
  }
}

async function dispatchBatch(
  emailConfig: { key: string; from: string } | null,
  whatsappConfig: WhatsAppConfig | null,
  ids?: string[],
): Promise<DispatchSummary & { picked: number }> {
  try {
    const { hydrateEmailWishPools } = await import('@/lib/email-wish-pools-neon');
    await hydrateEmailWishPools();
  } catch {
    /* keep built-in wishes if settings are unavailable */
  }
  return elevatedTx(async (tx) => {
    const { readMessageTemplates } = await import('@/lib/message-templates-neon');
    const store = await readMessageTemplates(tx);
    const channelFilter =
      emailConfig && whatsappConfig
        ? sql`true`
        : emailConfig
          ? sql`coalesce(payload->>'channel', 'email') = 'email'`
          : sql`payload->>'channel' = 'whatsapp'`;
    const idFilter = ids
      ? sql`id = any(${`{${ids.join(',')}}`}::uuid[])`
      : sql`true`;
    const rows = rowsOf<{ id: string; payload: unknown }>(
      await tx.execute(sql`
        select id::text, payload from outbox_events
        where topic = ${TOPIC} and published_at is null and attempts < ${EMAIL_MAX_ATTEMPTS}
          and occurred_at > now() - make_interval(hours => ${EMAIL_MAX_AGE_HOURS})
          and occurred_at + make_interval(secs => case when attempts = 0 then 0
            else least(3600, 60 * power(2, attempts)::integer) end) <= now()
          and ${channelFilter}
          and ${idFilter}
        order by (payload->>'paymentInvoiceId' is not null) desc, occurred_at
        for update skip locked
        limit ${BATCH}
      `),
    );
    const summary = {
      configured: Boolean(emailConfig || whatsappConfig),
      sent: 0,
      retried: 0,
      dropped: 0,
      picked: rows.length,
    };
    for (const row of rows) {
      const parsed = messageSchema.safeParse(row.payload);
      const delivery: Delivery = parsed.success
        ? await deliver(tx, emailConfig, whatsappConfig, row.id, parsed.data, store)
        : { outcome: 'reject' };
      const outcome = delivery.outcome;
      const patch = JSON.stringify({
        ...(delivery.messageId ? { providerMessageId: delivery.messageId } : {}),
        deliveryError: delivery.error ?? null,
      });
      if (outcome === 'sent') {
        summary.sent += 1;
        await tx.execute(sql`update outbox_events
          set published_at = now(), attempts = attempts + 1,
              payload = case when payload->>'paymentInvoiceId' is not null or payload->>'channel' = 'whatsapp'
                then payload || ${patch}::jsonb else payload end
          where id = ${row.id}::uuid`);
      } else if (outcome === 'skip') {
        summary.retried += 1;
      } else if (outcome === 'retry') {
        summary.retried += 1;
        await tx.execute(
          sql`update outbox_events set attempts = attempts + 1,
            payload = payload || ${patch}::jsonb where id = ${row.id}::uuid`,
        );
      } else {
        summary.dropped += 1;
        await tx.execute(sql`update outbox_events
          set attempts = ${EMAIL_MAX_ATTEMPTS},
            payload = payload || ${patch}::jsonb where id = ${row.id}::uuid`);
        console.warn('notification dropped', row.id, parsed.success ? 'rejected' : 'invalid');
      }
    }
    return summary;
  }, 30_000);
}

/** Sends due queued email/WhatsApp notices until the queue is empty or the time budget ends. */
export async function dispatchQueuedEmails(
  options: { budgetMs?: number; ids?: string[] } = {},
): Promise<DispatchSummary> {
  const emailConfig = settings();
  const whatsappConfig = await loadWhatsAppConfig();
  const total: DispatchSummary = {
    configured: Boolean(emailConfig || whatsappConfig),
    sent: 0,
    retried: 0,
    dropped: 0,
  };
  if (!emailConfig && !whatsappConfig) return total;
  if (options.ids && !options.ids.length) return total;
  const deadline = Date.now() + (options.budgetMs ?? 15_000);
  do {
    const batch = await dispatchBatch(emailConfig, whatsappConfig, options.ids);
    total.sent += batch.sent;
    total.retried += batch.retried;
    total.dropped += batch.dropped;
    if (batch.picked < BATCH || batch.retried === batch.picked) break;
  } while (Date.now() < deadline);
  return total;
}

/**
 * Sends what is queued once the current response has gone out (the writing transaction has
 * committed by then). Safe to call from any request; a no-op where channels are not configured.
 */
export function sendQueuedEmailsSoon(ids?: string[]): void {
  try {
    after(async () => {
      try {
        await dispatchQueuedEmails({ budgetMs: 10_000, ...(ids ? { ids } : {}) });
      } catch (error) {
        console.error('email dispatch failed', error instanceof Error ? error.message : 'unknown');
      }
    });
  } catch {
    // Outside a request scope: the scheduled run sends it.
  }
}
