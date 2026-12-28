import { z } from 'zod';
import {
  changeMaintenanceDeadline,
  readMaintenanceDeadlineAdmin,
} from '@/lib/maintenance-deadlines-neon';
import {
  DEFAULT_MAINTENANCE_DAYS,
  MAX_MAINTENANCE_DAYS,
} from '@/lib/maintenance-receipt-shared';
import { requireLiveSession } from '@/lib/next-route-guard';
import { readJson, siteAdminRead, siteAdminRoute } from '@/lib/site-admin-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const schema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('set_period'),
      days: z.number().int().min(DEFAULT_MAINTENANCE_DAYS).max(MAX_MAINTENANCE_DAYS),
      applyToCurrent: z.boolean(),
    })
    .strict(),
  z
    .object({
      action: z.literal('extend'),
      requestId: z.string().uuid(),
      organizationId: z.string().uuid(),
      days: z.number().int().min(1).max(MAX_MAINTENANCE_DAYS),
    })
    .strict(),
]);

export function GET(request: Request) {
  return siteAdminRead(request, 'GET /api/site-admin/maintenance-deadlines', (claims) =>
    readMaintenanceDeadlineAdmin(claims),
  );
}

export function PUT(request: Request) {
  return siteAdminRoute('PUT /api/site-admin/maintenance-deadlines', async () => {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const body = await readJson(request, (value) => schema.parse(value));
    return changeMaintenanceDeadline(claims, body);
  });
}
