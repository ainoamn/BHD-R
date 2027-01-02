import { requireLiveSession } from '@/lib/next-route-guard';
import { siteAdminAccess } from '@/lib/site-admin-neon';
import { siteAdminRoute } from '@/lib/site-admin-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/site-admin/access — this account's site-admin scopes, or null. */
export function GET(request: Request) {
  return siteAdminRoute('GET /api/site-admin/access', async () => {
    const claims = await requireLiveSession(request);
    return { access: await siteAdminAccess(claims) };
  });
}
