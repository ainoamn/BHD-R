import 'server-only';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { elevatedTx, rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import type { MessageTemplateStore } from '@/lib/message-templates-shared';

export const MESSAGE_TEMPLATE_STORE_KEY = 'notification_message_templates';

const phrases = z.record(z.string().max(80), z.string().max(5000));

export const emailTemplateSettingsSchema = z
  .object({
    subject: z.string().trim().min(1).max(500),
    greeting: z.string().max(500),
    title: z.string().trim().min(1).max(500),
    body: z.string().trim().min(1).max(10000),
    button: z.string().max(300),
    closing: z.string().max(2000),
    footer: z.string().max(2000),
    downloadText: z.string().trim().min(1).max(300),
    theme: z.enum(['owner', 'tenant']),
    showDetails: z.boolean(),
    phrases,
  })
  .partial()
  .strict();

export const whatsappTemplateSettingsSchema = z
  .object({
    body: z.string().trim().min(1).max(3500),
    phrases,
  })
  .partial()
  .strict();

export async function readMessageTemplates(tx: ElevatedTx): Promise<MessageTemplateStore> {
  const [row] = rowsOf<{ value: unknown }>(
    await tx.execute(
      sql`select value from platform_settings where key = ${MESSAGE_TEMPLATE_STORE_KEY} limit 1`,
    ),
  );
  return row?.value && typeof row.value === 'object' && !Array.isArray(row.value)
    ? (row.value as MessageTemplateStore)
    : {};
}

export async function loadMessageTemplates(): Promise<MessageTemplateStore> {
  return elevatedTx(readMessageTemplates);
}
