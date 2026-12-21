import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { renderLeasingXlsx, type LeasingReportSheet } from '@/lib/leasing-report-files';
import { renderPropertyPortfolioPdf } from '@/lib/property-portfolio-report-pdf';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const cellSchema = z.union([z.string().max(240), z.number(), z.null()]);

const postSchema = z
  .object({
    locale: z.enum(['ar', 'en']),
    format: z.enum(['xlsx', 'pdf']),
    orientation: z.enum(['portrait', 'landscape']).optional(),
    title: z.string().trim().max(160),
    columns: z.array(z.string().max(80)).min(1).max(16),
    rows: z.array(z.array(cellSchema).max(16)).min(1).max(2000),
  })
  .strict();

/** POST /api/owner/properties/report — Excel or PDF for the current portfolio filter. */
export async function POST(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  let claims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: true });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  const limited = assertRouteRateLimit({
    key: hashRateKey(['owner-property-report', claims.sub, clientIp(request)]),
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
  const sheet: LeasingReportSheet = {
    title: parsed.data.title,
    columns: parsed.data.columns,
    rows: parsed.data.rows,
  };
  const stamp = new Date().toISOString().slice(0, 10);
  try {
    if (parsed.data.format === 'xlsx') {
      const bytes = renderLeasingXlsx(sheet);
      return new NextResponse(Buffer.from(bytes), {
        status: 200,
        headers: {
          'content-type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="bhd-r-properties-${stamp}.xlsx"`,
          'cache-control': 'no-store',
        },
      });
    }
    const file = await renderPropertyPortfolioPdf(
      sheet,
      parsed.data.locale,
      parsed.data.orientation ?? 'landscape',
    );
    return new NextResponse(Buffer.from(file.bytes), {
      status: 200,
      headers: {
        'content-type': file.mime,
        'content-disposition': `attachment; filename="${file.filename}"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : 'render_failed';
    return NextResponse.json({ error: { code } }, { status: 500 });
  }
}
