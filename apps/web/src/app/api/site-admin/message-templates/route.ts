import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { elevatedTx, rowsOf } from '@/lib/elevated-db';
import { isMessageTemplate, MESSAGE_TEMPLATES } from '@/lib/message-template-registry';
import {
  emailTemplateSettingsSchema,
  MESSAGE_TEMPLATE_STORE_KEY,
  readMessageTemplates,
  whatsappTemplateSettingsSchema,
} from '@/lib/message-templates-neon';
import type { SavedMessageTemplates } from '@/lib/message-templates-shared';
import { requireLiveSession } from '@/lib/next-route-guard';
import { siteAdminAccess } from '@/lib/site-admin-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'cache-control': 'no-store' };

async function access(request: Request, write = false) {
  const claims = await requireLiveSession(request, write ? { requireCsrf: true } : undefined);
  const admin = await siteAdminAccess(claims);
  if (!admin) throw new Error('forbidden');
  const canEdit = admin.root;
  if (write && !canEdit) throw new Error('forbidden');
  return { claims, canEdit };
}

function failure(error: unknown) {
  if (error instanceof z.ZodError) {
    return NextResponse.json({ error: { code: 'invalid_template' } }, { status: 400, headers });
  }
  const code = clientSafeErrorCode(error, 'request_failed');
  return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code), headers });
}

export async function GET(request: Request) {
  try {
    const { canEdit } = await access(request);
    const data = await elevatedTx(async (tx) => {
      const store = await readMessageTemplates(tx);
      const recent = rowsOf<{
        id: string;
        channel: string;
        subject: string | null;
        template_id: string | null;
        aggregate_type: string;
        occurred_at: Date | string;
        published_at: Date | string | null;
        attempts: number;
        error: string | null;
      }>(
        await tx.execute(sql`
          select id::text, coalesce(payload->>'channel', 'email') as channel,
                 payload->>'subject' as subject,
                 coalesce(payload->>'templateId', payload->'content'->>'templateId') as template_id,
                 aggregate_type, occurred_at, published_at, attempts,
                 payload->>'deliveryError' as error
          from outbox_events
          where topic = 'notification.delivery.requested'
          order by occurred_at desc
          limit 30
        `),
      );
      return { store, recent };
    });
    return NextResponse.json({ templates: MESSAGE_TEMPLATES, ...data, canEdit }, { headers });
  } catch (error) {
    return failure(error);
  }
}

const saveSchema = z.object({
  id: z.string().min(1).max(120),
  channel: z.enum(['email', 'whatsapp']),
  reset: z.boolean().optional(),
  email: emailTemplateSettingsSchema.optional(),
  whatsapp: whatsappTemplateSettingsSchema.optional(),
});

export async function PUT(request: Request) {
  try {
    const { claims } = await access(request, true);
    const body = await saveSchema.parseAsync(await request.json());
    if (!isMessageTemplate(body.id)) {
      return NextResponse.json({ error: { code: 'not_found' } }, { status: 404, headers });
    }
    if (!body.reset && !(body.channel === 'email' ? body.email : body.whatsapp)) {
      return NextResponse.json({ error: { code: 'invalid_template' } }, { status: 400, headers });
    }
    const essential = ['email-otp-neon-1', 'security-recovery-1', 'site-admin-users-neon-1'];
    const editedBody = body.channel === 'email' ? body.email?.body : body.whatsapp?.body;
    if (
      !body.reset &&
      essential.includes(body.id) &&
      editedBody !== undefined &&
      !editedBody.includes('{message}') &&
      !editedBody.includes('{content}')
    ) {
      return NextResponse.json(
        { error: { code: 'security_content_required' } },
        { status: 400, headers },
      );
    }
    const store = await elevatedTx(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${MESSAGE_TEMPLATE_STORE_KEY}))`,
      );
      const current = await readMessageTemplates(tx);
      const entry: SavedMessageTemplates = { ...(current[body.id] ?? {}) };
      if (body.channel === 'email') {
        if (body.reset || !body.email || !Object.keys(body.email).length) delete entry.email;
        else {
          entry.email = Object.fromEntries(
            Object.entries(body.email).filter(([, value]) => value !== undefined),
          ) as NonNullable<SavedMessageTemplates['email']>;
        }
      } else {
        if (body.reset || !body.whatsapp || !Object.keys(body.whatsapp).length) {
          delete entry.whatsapp;
        } else {
          entry.whatsapp = Object.fromEntries(
            Object.entries(body.whatsapp).filter(([, value]) => value !== undefined),
          ) as NonNullable<SavedMessageTemplates['whatsapp']>;
        }
      }
      const next = { ...current };
      if (entry.email || entry.whatsapp) next[body.id] = entry;
      else delete next[body.id];
      await tx.execute(sql`
        insert into platform_settings (key, value, updated_by_user_id)
        values (${MESSAGE_TEMPLATE_STORE_KEY}, ${JSON.stringify(next)}::jsonb, ${claims.sub}::uuid)
        on conflict (key) do update
        set value = excluded.value, updated_at = now(),
            updated_by_user_id = excluded.updated_by_user_id
      `);
      return next;
    });
    return NextResponse.json({ store }, { headers });
  } catch (error) {
    return failure(error);
  }
}
