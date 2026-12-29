import { z } from 'zod';
import { requireLiveSession } from '@/lib/next-route-guard';
import { loadUtilityCatalog, saveUtilityCatalog } from '@/lib/property-utilities-neon';
import { siteAdminAccess } from '@/lib/site-admin-neon';
import { readJson, siteAdminRead, siteAdminRoute } from '@/lib/site-admin-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z
  .object({
    waterSewageCombined: z.boolean(),
    enabled: z.array(z.enum(['internet', 'phone', 'gas', 'cooling'])).max(4),
  })
  .strict();

export function GET(request: Request) {
  return siteAdminRead(request, 'GET /api/site-admin/utility-services', async (claims) => {
    if (!(await siteAdminAccess(claims))) throw new Error('forbidden');
    return loadUtilityCatalog(claims);
  });
}

export function PUT(request: Request) {
  return siteAdminRoute('PUT /api/site-admin/utility-services', async () => {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const body = await readJson(request, (value) => schema.parse(value));
    return saveUtilityCatalog(claims, body);
  });
}
