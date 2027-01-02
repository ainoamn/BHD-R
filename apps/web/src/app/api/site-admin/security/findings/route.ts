import { z } from 'zod';
import { requireLiveSession } from '@/lib/next-route-guard';
import { readJson, siteAdminRead, siteAdminRoute } from '@/lib/site-admin-route';
import {
  loadSecurityFindings,
  scanSecurityFindings,
  updateSecurityFinding,
} from '@/lib/security-findings-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const updateSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(['open', 'in_progress', 'fixed', 'accepted', 'false_positive']),
    notes: z.string().max(1000).optional(),
  })
  .strict();

/** GET /api/site-admin/security/findings — tracked vulnerability register. */
export function GET(request: Request) {
  return siteAdminRead(request, 'GET /api/site-admin/security/findings', (claims) =>
    loadSecurityFindings(claims),
  );
}

/** POST — run the defensive scan and refresh the register. */
export function POST(request: Request) {
  return siteAdminRoute('POST /api/site-admin/security/findings', async () => {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    return scanSecurityFindings(claims, request);
  });
}

/** PATCH — update status and notes for one finding. */
export function PATCH(request: Request) {
  return siteAdminRoute('PATCH /api/site-admin/security/findings', async () => {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const body = await readJson(request, (value) => updateSchema.parse(value));
    return updateSecurityFinding(claims, body);
  });
}
