import { z } from 'zod';
import { requireLiveSession } from '@/lib/next-route-guard';
import {
  loadUtilityReportDelivery,
  saveUtilityReportDelivery,
} from '@/lib/property-utilities-delivery-neon';
import { siteAdminRead, siteAdminRoute, readJson } from '@/lib/site-admin-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z
  .object({
    cadence: z.enum(['off', 'weekly', 'biweekly', 'monthly']),
    sendToOwner: z.boolean(),
    sendToAdministration: z.boolean(),
    recipientEmails: z.array(z.string().max(320)).max(40),
  })
  .strict();

export function GET(request: Request) {
  return siteAdminRead(request, 'GET /api/site-admin/utility-report-delivery', (claims) =>
    loadUtilityReportDelivery(claims),
  );
}

export function PUT(request: Request) {
  return siteAdminRoute('PUT /api/site-admin/utility-report-delivery', async () => {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const body = await readJson(request, (value) => schema.parse(value));
    return saveUtilityReportDelivery(claims, body);
  });
}
