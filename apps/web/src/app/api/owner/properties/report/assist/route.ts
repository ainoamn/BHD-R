import { NextResponse } from 'next/server';
import { z } from 'zod';
import { assistPropertyReportIntent } from '@/lib/property-portfolio-report-ai';
import type { PropertyReportSourceRow } from '@/lib/property-portfolio-report';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const unitSchema = z.object({ occupancy: z.string().max(40) }).strict();
const buildingSchema = z
  .object({
    id: z.string().max(80),
    nameAr: z.string().max(160).optional(),
    nameEn: z.string().max(160).optional(),
    name: z.string().max(160).optional(),
    ownerName: z.string().max(160).optional(),
    occupancy: z.string().max(40).optional(),
    childUnits: z.array(unitSchema).max(400).optional(),
  })
  .strict();

const postSchema = z
  .object({
    locale: z.enum(['ar', 'en']),
    prompt: z.string().trim().max(400),
    buildings: z.array(buildingSchema).max(120),
    current: z
      .object({
        scope: z.enum(['all', 'property', 'owner', 'status']).optional(),
        propertyId: z.string().max(80).optional(),
        ownerName: z.string().max(160).optional(),
        lifecycle: z.string().max(40).optional(),
        occupancy: z.string().max(40).optional(),
        unitOccupancy: z.string().max(40).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

/** POST /api/owner/properties/report/assist — interpret a report request and suggest filters. */
export async function POST(request: Request) {
  let claims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: true });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  const limited = assertRouteRateLimit({
    key: hashRateKey(['owner-property-report-assist', claims.sub, clientIp(request)]),
    limit: 20,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: { code: 'rate_limited' } },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSec) } },
    );
  }
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'invalid_body' } }, { status: 400 });
  }
  const buildings = parsed.data.buildings as PropertyReportSourceRow[];
  const catalog = buildings.map((row) => ({
    id: String(row.id ?? ''),
    name: String(row.nameAr || row.nameEn || row.name || ''),
    owner: String(row.ownerName || ''),
    occupancy: String(row.occupancy || ''),
    units: Array.isArray(row.childUnits)
      ? (row.childUnits as Array<{ occupancy?: string }>).map((unit) => ({
          occupancy: String(unit.occupancy || 'vacant'),
        }))
      : [],
  }));
  const intent = await assistPropertyReportIntent({
    locale: parsed.data.locale,
    prompt: parsed.data.prompt,
    buildings,
    catalog,
    current: {
      ...(parsed.data.current?.scope ? { scope: parsed.data.current.scope } : {}),
      ...(parsed.data.current?.propertyId ? { propertyId: parsed.data.current.propertyId } : {}),
      ...(parsed.data.current?.ownerName ? { ownerName: parsed.data.current.ownerName } : {}),
      ...(parsed.data.current?.lifecycle ? { lifecycle: parsed.data.current.lifecycle } : {}),
      ...(parsed.data.current?.occupancy ? { occupancy: parsed.data.current.occupancy } : {}),
      ...(parsed.data.current?.unitOccupancy
        ? { unitOccupancy: parsed.data.current.unitOccupancy }
        : {}),
    },
    oidcToken: request.headers.get('x-vercel-oidc-token'),
  });
  return NextResponse.json(intent, { headers: { 'cache-control': 'no-store' } });
}
