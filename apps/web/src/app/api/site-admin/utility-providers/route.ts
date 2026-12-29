import { z } from 'zod';
import { requireLiveSession } from '@/lib/next-route-guard';
import { loadUtilityProvidersAdmin, saveUtilityProvidersAdmin } from '@/lib/property-utilities-providers-neon';
import { readJson, siteAdminRead, siteAdminRoute } from '@/lib/site-admin-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z
  .object({
    inquiryEnabled: z.boolean(),
    providers: z
      .array(
        z
          .object({
            code: z.enum(['electricity', 'water']),
            inquiryUrl: z.string().trim().min(12).max(300),
            liveEnabled: z.boolean(),
            apiBaseUrl: z.string().trim().max(300),
            apiKey: z.string().max(400).optional(),
            clearApiKey: z.boolean().optional(),
          })
          .strict(),
      )
      .length(2),
  })
  .strict();

export function GET(request: Request) {
  return siteAdminRead(request, 'GET /api/site-admin/utility-providers', (claims) => loadUtilityProvidersAdmin(claims));
}

export function PUT(request: Request) {
  return siteAdminRoute('PUT /api/site-admin/utility-providers', async () => {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const body = await readJson(request, (value) => schema.parse(value));
    return saveUtilityProvidersAdmin(claims, body);
  });
}
