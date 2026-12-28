import { z } from 'zod';
import { requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, hashRateKey } from '@/lib/route-rate-limit';
import { readJson, siteAdminRead, siteAdminRoute } from '@/lib/site-admin-route';
import {
  checkWhatsAppConnection,
  createWhatsAppTemplates,
  disconnectWhatsApp,
  readWhatsAppSettings,
  saveWhatsAppSettings,
  subscribeWhatsAppWebhook,
  testWhatsApp,
  whatsappSaveSchema,
} from '@/lib/whatsapp-settings-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('check') }).strict(),
  z.object({ action: z.literal('create_templates') }).strict(),
  z.object({ action: z.literal('test'), phone: z.string().trim().min(1).max(40) }).strict(),
  z.object({ action: z.literal('subscribe') }).strict(),
  z.object({ action: z.literal('disconnect') }).strict(),
]);

export function GET(request: Request) {
  return siteAdminRead(request, 'GET /api/site-admin/whatsapp', (claims) =>
    readWhatsAppSettings(claims),
  );
}

export function PUT(request: Request) {
  return siteAdminRoute('PUT /api/site-admin/whatsapp', async () => {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const body = await readJson(request, (value) => whatsappSaveSchema.parse(value));
    return saveWhatsAppSettings(claims, body);
  });
}

export function POST(request: Request) {
  return siteAdminRoute('POST /api/site-admin/whatsapp', async () => {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const limited = assertRouteRateLimit({
      key: hashRateKey(['site-admin-whatsapp', claims.sub]),
      limit: 20,
      windowMs: 60_000,
    });
    if (!limited.ok) {
      return {
        ok: false,
        messageAr: 'محاولات كثيرة، انتظر دقيقة.',
        messageEn: 'Too many attempts; wait a minute.',
      };
    }
    const body = await readJson(request, (value) => schema.parse(value));
    switch (body.action) {
      case 'check':
        return checkWhatsAppConnection(claims);
      case 'create_templates':
        return createWhatsAppTemplates(claims);
      case 'test':
        return testWhatsApp(claims, body.phone);
      case 'subscribe':
        return subscribeWhatsAppWebhook(claims);
      case 'disconnect':
        return disconnectWhatsApp(claims);
    }
  });
}
