import 'server-only';
import { randomBytes, randomUUID, timingSafeEqual, createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import { auditLogs, platformSettings } from '@bhd-r/db';
import { buildFieldKeyring, decryptField, encryptField } from '@bhd-r/security';
import { z } from 'zod';
import { elevatedTx, rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import { publicWebOrigin } from '@/lib/seo';
import { siteAdminAccess } from '@/lib/site-admin-neon';
import {
  WHATSAPP_GENERAL_TEMPLATE,
  WHATSAPP_PAYMENT_TEMPLATE,
  WHATSAPP_TEMPLATE_TEXT,
  whatsappDigits,
  type WhatsAppActionResult,
  type WhatsAppDeliveryRow,
  type WhatsAppLanguage,
  type WhatsAppSettingsView,
  type WhatsAppTemplateStatus,
} from '@/lib/whatsapp-settings-shared';

const KEY = 'whatsapp_cloud';
export const WHATSAPP_GRAPH = 'https://graph.facebook.com/v23.0';

type Stored = {
  enabled?: boolean;
  phoneNumberId?: string;
  businessAccountId?: string;
  tokenEncrypted?: string;
  appSecretEncrypted?: string;
  verifyToken?: string;
  useTemplates?: boolean;
  language?: WhatsAppLanguage;
  paymentTemplate?: string;
  generalTemplate?: string;
};

export type WhatsAppConfig = {
  token: string;
  phoneNumberId: string;
  businessAccountId: string;
  useTemplates: boolean;
  language: WhatsAppLanguage;
  paymentTemplate: string;
  generalTemplate: string;
};

export type WhatsAppPaymentParams = {
  name: string;
  invoiceNumber: string;
  details: string;
  url: string;
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');

function encrypt(value: string, field: string): string {
  return encryptField(value, buildFieldKeyring('whatsapp-cloud'), `platform-whatsapp:${field}`);
}

function decrypt(value: string | undefined, field: string): string {
  if (!value) return '';
  try {
    return decryptField(value, buildFieldKeyring('whatsapp-cloud'), `platform-whatsapp:${field}`);
  } catch {
    return '';
  }
}

async function readStored(tx: ElevatedTx): Promise<Stored | null> {
  const [row] = rowsOf<{ value: Stored }>(
    await tx.execute(sql`select value from platform_settings where key = ${KEY} limit 1`),
  );
  return row?.value ?? null;
}

async function writeStored(tx: ElevatedTx, value: Stored, userId: string) {
  await tx
    .insert(platformSettings)
    .values({ key: KEY, value, updatedByUserId: userId })
    .onConflictDoUpdate({
      target: platformSettings.key,
      set: { value, updatedAt: new Date(), updatedByUserId: userId },
    });
}

function environmentConfig(): WhatsAppConfig | null {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_FROM?.trim();
  if (!token || !phoneNumberId) return null;
  return {
    token,
    phoneNumberId,
    businessAccountId: '',
    useTemplates: false,
    language: 'ar',
    paymentTemplate: WHATSAPP_PAYMENT_TEMPLATE,
    generalTemplate: '',
  };
}

function resolve(stored: Stored | null): WhatsAppConfig | null {
  if (!stored) return environmentConfig();
  const token = decrypt(stored.tokenEncrypted, 'token');
  if (!token || !stored.phoneNumberId) return null;
  return {
    token,
    phoneNumberId: stored.phoneNumberId,
    businessAccountId: str(stored.businessAccountId),
    useTemplates: stored.useTemplates !== false,
    language: stored.language === 'en' ? 'en' : 'ar',
    paymentTemplate: str(stored.paymentTemplate) || WHATSAPP_PAYMENT_TEMPLATE,
    generalTemplate: str(stored.generalTemplate),
  };
}

export async function loadWhatsAppConfig(): Promise<WhatsAppConfig | null> {
  let stored: Stored | null;
  try {
    stored = await elevatedTx(readStored);
  } catch (error) {
    console.error('whatsapp settings unavailable', error instanceof Error ? error.message : 'unknown');
    // Do not send through a different account when saved settings cannot be read.
    return null;
  }
  if (stored && !stored.enabled) return null;
  return resolve(stored);
}

async function requireRoot(claims: SessionClaims) {
  const access = await siteAdminAccess(claims);
  if (!access?.root) throw new Error('forbidden');
}

type DeliveryDbRow = {
  id: string;
  payload: Record<string, unknown>;
  occurred_at: Date | string;
  published_at: Date | string | null;
  attempts: number;
};

export function deliveryRow(row: DeliveryDbRow, mask = false): WhatsAppDeliveryRow {
  const payload = row.payload ?? {};
  const delivery = str(payload.deliveryStatus);
  const age = Date.now() - new Date(row.occurred_at).getTime();
  let status: WhatsAppDeliveryRow['status'];
  if (delivery === 'failed') status = 'failed';
  else if (row.published_at) {
    status = delivery === 'read' || delivery === 'delivered' ? delivery : 'sent';
  } else if (Number(row.attempts) >= 6 || age > 12 * 3_600_000) status = 'failed';
  else status = 'queued';
  const recipient = str(payload.recipient);
  return {
    id: row.id,
    channel: payload.channel === 'whatsapp' ? 'whatsapp' : 'email',
    recipient: mask ? `••••${recipient.slice(-4)}` : recipient,
    status,
    error: str(payload.deliveryError) || null,
    at: new Date(row.occurred_at).toISOString(),
  };
}

async function viewInTx(tx: ElevatedTx): Promise<WhatsAppSettingsView> {
  const stored = await readStored(tx);
  const env = environmentConfig();
  const recent = rowsOf<DeliveryDbRow>(
    await tx.execute(sql`
      select id::text, payload, occurred_at, published_at, attempts
      from outbox_events
      where topic = 'notification.delivery.requested' and payload->>'channel' = 'whatsapp'
      order by occurred_at desc
      limit 8
    `),
  );
  return {
    enabled: stored ? Boolean(stored.enabled) : Boolean(env),
    source: stored ? 'database' : env ? 'environment' : 'none',
    phoneNumberId: stored ? str(stored.phoneNumberId) : (env?.phoneNumberId ?? ''),
    businessAccountId: str(stored?.businessAccountId),
    hasToken: stored ? Boolean(decrypt(stored.tokenEncrypted, 'token')) : Boolean(env),
    hasAppSecret: Boolean(decrypt(stored?.appSecretEncrypted, 'appSecret')),
    useTemplates: stored ? stored.useTemplates !== false : env ? false : true,
    language: stored?.language === 'en' ? 'en' : 'ar',
    paymentTemplate: str(stored?.paymentTemplate) || WHATSAPP_PAYMENT_TEMPLATE,
    generalTemplate: stored ? str(stored.generalTemplate) : WHATSAPP_GENERAL_TEMPLATE,
    webhookUrl: `${publicWebOrigin()}/api/webhooks/whatsapp`,
    verifyToken: str(stored?.verifyToken),
    recent: recent.map((row) => deliveryRow(row, true)),
  };
}

export async function readWhatsAppSettings(claims: SessionClaims): Promise<WhatsAppSettingsView> {
  await requireRoot(claims);
  return elevatedTx(viewInTx);
}

const optionalId = z.string().trim().regex(/^(\d{5,30})?$/);
const templateName = z.string().trim().regex(/^[a-z0-9_]{1,120}$/);

export const whatsappSaveSchema = z
  .object({
    enabled: z.boolean(),
    phoneNumberId: optionalId,
    businessAccountId: optionalId,
    token: z.string().trim().max(4000).optional(),
    appSecret: z.string().trim().max(500).optional(),
    useTemplates: z.boolean(),
    language: z.enum(['ar', 'en']),
    paymentTemplate: templateName,
    generalTemplate: z.union([z.literal(''), templateName]),
  })
  .strict();

function result(
  ok: boolean,
  messageAr: string,
  messageEn: string,
  extra: Partial<WhatsAppActionResult> = {},
): WhatsAppActionResult {
  return { ok, messageAr, messageEn, ...extra };
}

async function audit(tx: ElevatedTx, claims: SessionClaims, action: string) {
  await tx.insert(auditLogs).values({
    organizationId: null,
    actorUserId: claims.sub,
    action: `site.whatsapp.${action}`,
    resourceType: 'platform_settings',
    resourceId: null,
    requestId: randomUUID(),
    metadata: {},
  });
}

export async function saveWhatsAppSettings(
  claims: SessionClaims,
  input: z.infer<typeof whatsappSaveSchema>,
): Promise<WhatsAppActionResult> {
  await requireRoot(claims);
  return elevatedTx(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${KEY}))`);
    const previous = await readStored(tx);
    const env = environmentConfig();
    let tokenEncrypted = previous?.tokenEncrypted ?? '';
    if (!previous && env) tokenEncrypted = encrypt(env.token, 'token');
    if (input.token) tokenEncrypted = encrypt(input.token, 'token');
    if (input.enabled && (!input.phoneNumberId || !decrypt(tokenEncrypted, 'token'))) {
      return result(
        false,
        'أدخل معرّف رقم الهاتف ورمز الوصول لتفعيل الإرسال.',
        'Enter the phone number ID and access token to enable sending.',
      );
    }
    const next: Stored = {
      enabled: input.enabled,
      phoneNumberId: input.phoneNumberId,
      businessAccountId: input.businessAccountId,
      tokenEncrypted,
      appSecretEncrypted: input.appSecret
        ? encrypt(input.appSecret, 'appSecret')
        : (previous?.appSecretEncrypted ?? ''),
      verifyToken: previous?.verifyToken || randomBytes(24).toString('hex'),
      useTemplates: input.useTemplates,
      language: input.language,
      paymentTemplate: input.paymentTemplate,
      generalTemplate: input.generalTemplate,
    };
    await writeStored(tx, next, claims.sub);
    await audit(tx, claims, 'save');
    return result(true, 'تم حفظ إعدادات واتساب.', 'WhatsApp settings saved.', {
      settings: await viewInTx(tx),
    });
  });
}

export async function disconnectWhatsApp(claims: SessionClaims): Promise<WhatsAppActionResult> {
  await requireRoot(claims);
  return elevatedTx(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${KEY}))`);
    await writeStored(
      tx,
      {
        enabled: false,
        verifyToken: randomBytes(24).toString('hex'),
        useTemplates: true,
        language: 'ar',
        paymentTemplate: WHATSAPP_PAYMENT_TEMPLATE,
        generalTemplate: WHATSAPP_GENERAL_TEMPLATE,
      },
      claims.sub,
    );
    await audit(tx, claims, 'disconnect');
    return result(true, 'تم فصل واتساب وحذف بيانات الربط.', 'WhatsApp disconnected and credentials removed.', {
      settings: await viewInTx(tx),
    });
  });
}

type GraphResult = {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
  error: string | null;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function graph(
  config: Pick<WhatsAppConfig, 'token'>,
  path: string,
  body?: Record<string, unknown>,
): Promise<GraphResult> {
  try {
    const response = await fetch(`${WHATSAPP_GRAPH}/${path}`, {
      method: body ? 'POST' : 'GET',
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
      headers: {
        authorization: `Bearer ${config.token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = record(await response.json().catch(() => null));
    const error = record(data.error);
    const message = response.ok
      ? null
      : [
          typeof error.code === 'number' ? `(${error.code})` : `(HTTP ${response.status})`,
          str(error.error_user_msg) || str(error.message) || 'WhatsApp request failed',
        ]
          .join(' ')
          .slice(0, 400);
    return { ok: response.ok, status: response.status, data, error: message };
  } catch {
    return { ok: false, status: 0, data: {}, error: 'تعذّر الاتصال بخوادم Meta / Could not reach Meta' };
  }
}

function parameter(value: string, max = 900): string {
  const clean = value
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= max) return clean || '—';
  // Keep complete payment and document links when a provider template limits the message length.
  const links = [...new Set(clean.match(/https?:\/\/\S+/g) ?? [])].filter(
    (link) => link.length < max,
  );
  let suffix = '';
  for (const link of links) {
    const next = suffix ? `${suffix} ${link}` : link;
    if (next.length > max - 20) break;
    suffix = next;
  }
  if (!suffix) return clean.slice(0, max);
  const body = clean.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  const available = Math.max(0, max - suffix.length - 4);
  return `${body.slice(0, available).trim()} … ${suffix}`;
}

export async function sendWhatsAppCloud(
  config: WhatsAppConfig,
  message: { recipient: string; text: string; payment?: WhatsAppPaymentParams | undefined },
): Promise<{ outcome: 'sent' | 'retry' | 'reject'; messageId?: string; error?: string }> {
  let body: Record<string, unknown>;
  const template =
    config.useTemplates && message.payment
      ? config.paymentTemplate
      : config.useTemplates
        ? config.generalTemplate
        : '';
  if (template) {
    const values = message.payment
      ? [
          parameter(message.payment.name, 120),
          parameter(message.payment.invoiceNumber, 80),
          parameter(message.payment.details, 450),
          parameter(message.payment.url, 300),
        ]
      : [parameter(message.text, 900)];
    body = {
      messaging_product: 'whatsapp',
      to: message.recipient,
      type: 'template',
      template: {
        name: template,
        language: { code: config.language },
        components: [
          { type: 'body', parameters: values.map((text) => ({ type: 'text', text })) },
        ],
      },
    };
  } else {
    body = {
      messaging_product: 'whatsapp',
      to: message.recipient,
      type: 'text',
      text: { body: message.text, preview_url: Boolean(message.payment) },
    };
  }
  const response = await graph(
    config,
    `${encodeURIComponent(config.phoneNumberId)}/messages`,
    body,
  );
  if (response.ok) {
    const messages = Array.isArray(response.data.messages) ? response.data.messages : [];
    const messageId = str(record(messages[0]).id);
    return { outcome: 'sent', ...(messageId ? { messageId } : {}) };
  }
  const rejected = [400, 404, 422].includes(response.status);
  return {
    outcome: rejected ? 'reject' : 'retry',
    error: response.error ?? 'WhatsApp request failed',
  };
}

async function savedConfig(): Promise<WhatsAppConfig | null> {
  return resolve(await elevatedTx(readStored));
}

const missing = () =>
  result(false, 'احفظ بيانات ربط واتساب أولاً.', 'Save the WhatsApp connection details first.');

async function listTemplates(config: WhatsAppConfig): Promise<
  { ok: true; templates: WhatsAppTemplateStatus[] } | { ok: false; error: string }
> {
  const response = await graph(
    config,
    `${encodeURIComponent(config.businessAccountId)}/message_templates?fields=name,status,language&limit=200`,
  );
  if (!response.ok) return { ok: false, error: response.error ?? 'WhatsApp request failed' };
  const data = Array.isArray(response.data.data) ? response.data.data : [];
  return {
    ok: true,
    templates: data.map((item) => {
      const row = record(item);
      return { name: str(row.name), status: str(row.status), language: str(row.language) };
    }),
  };
}

function relevant(config: WhatsAppConfig, templates: WhatsAppTemplateStatus[]) {
  return templates.filter(
    (item) =>
      item.language === config.language &&
      (item.name === config.paymentTemplate || item.name === config.generalTemplate),
  );
}

export async function checkWhatsAppConnection(claims: SessionClaims): Promise<WhatsAppActionResult> {
  await requireRoot(claims);
  const config = await savedConfig();
  if (!config) return missing();
  const phone = await graph(
    config,
    `${encodeURIComponent(config.phoneNumberId)}?fields=display_phone_number,verified_name`,
  );
  if (!phone.ok) {
    const error = phone.error ?? '';
    return result(false, `فشل التحقق من الاتصال: ${error}`, `Connection check failed: ${error}`);
  }
  const label = [str(phone.data.verified_name), str(phone.data.display_phone_number)]
    .filter(Boolean)
    .join(' · ');
  if (!config.businessAccountId) {
    return result(
      true,
      `تم الاتصال بالرقم ${label}. أضف معرّف حساب واتساب للأعمال للتحقق من القوالب.`,
      `Connected to ${label}. Add the WhatsApp Business Account ID to check templates.`,
    );
  }
  const numbers = await graph(
    config,
    `${encodeURIComponent(config.businessAccountId)}/phone_numbers?fields=id&limit=100`,
  );
  if (!numbers.ok) {
    const error = numbers.error ?? '';
    return result(false, `تعذّر التحقق من حساب واتساب للأعمال: ${error}`, `Could not check the business account: ${error}`);
  }
  const ids = (Array.isArray(numbers.data.data) ? numbers.data.data : []).map((item) =>
    str(record(item).id),
  );
  if (!ids.includes(config.phoneNumberId)) {
    return result(
      false,
      'رقم الهاتف لا يتبع حساب واتساب للأعمال المُدخل.',
      'The phone number does not belong to the entered WhatsApp Business Account.',
    );
  }
  const templates = await listTemplates(config);
  if (!templates.ok) {
    return result(false, `تعذّر قراءة القوالب: ${templates.error}`, `Could not read templates: ${templates.error}`);
  }
  return result(true, `الاتصال ناجح: ${label}`, `Connection successful: ${label}`, {
    templates: relevant(config, templates.templates),
  });
}

export async function createWhatsAppTemplates(claims: SessionClaims): Promise<WhatsAppActionResult> {
  await requireRoot(claims);
  const config = await savedConfig();
  if (!config) return missing();
  if (!config.businessAccountId) {
    return result(
      false,
      'أدخل معرّف حساب واتساب للأعمال واحفظ الإعدادات.',
      'Enter the WhatsApp Business Account ID and save the settings.',
    );
  }
  const existing = await listTemplates(config);
  if (!existing.ok) {
    return result(false, `تعذّر قراءة القوالب: ${existing.error}`, `Could not read templates: ${existing.error}`);
  }
  const texts = WHATSAPP_TEMPLATE_TEXT[config.language];
  const wanted = [
    {
      name: config.paymentTemplate,
      text: texts.payment,
      example: [
        config.language === 'ar' ? 'محمد' : 'Mohammed',
        'MNT-261228-789F16',
        config.language === 'ar' ? 'المبلغ المستحق 50 ر.ع.' : 'Amount due OMR 50',
        `${publicWebOrigin()}/ar/invoice/example`,
      ],
    },
    ...(config.generalTemplate
      ? [
          {
            name: config.generalTemplate,
            text: texts.general,
            example: [
              config.language === 'ar' ? 'تم تحديث طلبك' : 'Your request has been updated',
            ],
          },
        ]
      : []),
  ];
  const errors: string[] = [];
  for (const item of wanted) {
    if (
      existing.templates.some(
        (template) => template.name === item.name && template.language === config.language,
      )
    ) {
      continue;
    }
    const created = await graph(
      config,
      `${encodeURIComponent(config.businessAccountId)}/message_templates`,
      {
        name: item.name,
        language: config.language,
        category: 'UTILITY',
        components: [
          { type: 'BODY', text: item.text, example: { body_text: [item.example] } },
        ],
      },
    );
    if (!created.ok) errors.push(`${item.name}: ${created.error ?? ''}`);
  }
  const updated = await listTemplates(config);
  const templates = relevant(config, updated.ok ? updated.templates : existing.templates);
  if (errors.length) {
    return result(
      false,
      `تعذّر إنشاء بعض القوالب: ${errors.join(' | ')}`,
      `Some templates could not be created: ${errors.join(' | ')}`,
      { templates },
    );
  }
  return result(
    true,
    'القوالب مسجلة لدى Meta. أرسل رسالة تجريبية بعد اعتمادها.',
    'Templates are registered with Meta. Send a test message once they are approved.',
    { templates },
  );
}

export async function testWhatsApp(
  claims: SessionClaims,
  phone: string,
): Promise<WhatsAppActionResult> {
  await requireRoot(claims);
  const config = await savedConfig();
  if (!config) return missing();
  const recipient = whatsappDigits(phone);
  if (!recipient) {
    return result(false, 'أدخل رقم واتساب صحيحاً.', 'Enter a valid WhatsApp number.');
  }
  const ar = config.language === 'ar';
  const url = `${publicWebOrigin()}/${config.language}`;
  const [{ loadMessageTemplates }, { renderConfiguredWhatsApp }] = await Promise.all([
    import('@/lib/message-templates-neon'),
    import('@/lib/message-templates-shared'),
  ]);
  const templates = await loadMessageTemplates();
  const testText = renderConfiguredWhatsApp(
    {
      templateId: 'whatsapp-test',
      text: ar
        ? 'هذه رسالة تجريبية لتأكيد ربط واتساب بمنصة BHD R.'
        : 'This is a test message confirming the WhatsApp connection to BHD R.',
      title: ar ? 'اختبار اتصال واتساب' : 'WhatsApp connection test',
    },
    undefined,
    templates,
  );
  const customized = Boolean(templates['whatsapp-test']?.whatsapp || templates.global?.whatsapp);
  const sent = await sendWhatsAppCloud(config, {
    recipient,
    text: testText,
    ...(customized && config.generalTemplate
      ? {}
      : {
          payment: {
            name: ar ? 'مدير الموقع' : 'Site administrator',
            invoiceNumber: 'TEST',
            details: customized
              ? testText
              : ar
                ? 'رسالة تجريبية، لا يوجد مبلغ مستحق'
                : 'Test message, no amount due',
            url,
          },
        }),
  });
  await elevatedTx((tx) => audit(tx, claims, 'test'));
  if (sent.outcome === 'sent') {
    return result(
      true,
      `قبلت Meta الرسالة التجريبية إلى ${recipient}. تحقق من وصولها إلى الهاتف.`,
      `Meta accepted the test message to ${recipient}. Check that it arrived on the phone.`,
    );
  }
  return result(
    false,
    `لم تُرسل الرسالة التجريبية: ${sent.error ?? ''}`,
    `The test message was not sent: ${sent.error ?? ''}`,
  );
}

export async function subscribeWhatsAppWebhook(claims: SessionClaims): Promise<WhatsAppActionResult> {
  await requireRoot(claims);
  const config = await savedConfig();
  if (!config) return missing();
  if (!config.businessAccountId) {
    return result(false, 'أدخل معرّف حساب واتساب للأعمال.', 'Enter the WhatsApp Business Account ID.');
  }
  const response = await graph(
    config,
    `${encodeURIComponent(config.businessAccountId)}/subscribed_apps`,
    {},
  );
  if (!response.ok) {
    return result(
      false,
      `تعذّر تفعيل استقبال حالات الرسائل: ${response.error ?? ''}`,
      `Could not enable message status updates: ${response.error ?? ''}`,
    );
  }
  return result(
    true,
    'تم ربط حساب واتساب للأعمال بالتطبيق لاستقبال حالات الرسائل.',
    'The WhatsApp Business Account is subscribed to the app for message status updates.',
  );
}

function same(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function verifyWhatsAppWebhook(mode: string, token: string): Promise<boolean> {
  if (mode !== 'subscribe' || !token) return false;
  const stored = await elevatedTx(readStored);
  return Boolean(stored?.verifyToken && same(stored.verifyToken, token));
}

export async function receiveWhatsAppWebhook(
  raw: string,
  signature: string,
): Promise<'ok' | 'unauthorized'> {
  const stored = await elevatedTx(readStored);
  const secret = decrypt(stored?.appSecretEncrypted, 'appSecret');
  if (!stored || !secret) return 'unauthorized';
  const expected = `sha256=${createHmac('sha256', secret).update(raw, 'utf8').digest('hex')}`;
  if (!same(expected, signature)) return 'unauthorized';
  let payload: Record<string, unknown>;
  try {
    payload = record(JSON.parse(raw));
  } catch {
    return 'ok';
  }
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  const updates: { id: string; status: string; error: string }[] = [];
  for (const entry of entries) {
    const changes = record(entry).changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = record(record(change).value);
      if (str(record(value.metadata).phone_number_id) !== stored.phoneNumberId) continue;
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      for (const item of statuses) {
        const status = record(item);
        const id = str(status.id);
        const state = str(status.status);
        if (!id || !['sent', 'delivered', 'read', 'failed'].includes(state)) continue;
        const errors = Array.isArray(status.errors) ? status.errors : [];
        const error = record(errors[0]);
        updates.push({
          id,
          status: state,
          error:
            state === 'failed'
              ? `${typeof error.code === 'number' ? `(${error.code}) ` : ''}${str(error.title) || str(error.message) || 'Delivery failed'}`.slice(0, 400)
              : '',
        });
      }
    }
  }
  if (updates.length) {
    await elevatedTx(async (tx) => {
      for (const update of updates.slice(0, 100)) {
        const patch = JSON.stringify({
          deliveryStatus: update.status,
          deliveryError: update.error || null,
        });
        await tx.execute(sql`
          update outbox_events
          set payload = payload || ${patch}::jsonb
          where topic = 'notification.delivery.requested'
            and occurred_at > now() - interval '14 days'
            and payload->>'providerMessageId' = ${update.id}
            and (
              coalesce(payload->>'deliveryStatus', '') not in ('delivered', 'read')
              or ${update.status} = 'read'
            )
        `);
      }
    });
  }
  return 'ok';
}
