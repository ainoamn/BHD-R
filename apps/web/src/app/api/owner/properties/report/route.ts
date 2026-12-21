import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { users } from '@bhd-r/db';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { elevatedTx } from '@/lib/elevated-db';
import { renderPropertyPortfolioPdf } from '@/lib/property-portfolio-report-pdf';
import { renderPropertyPortfolioXlsx } from '@/lib/property-portfolio-report-xlsx';
import type { LeasingReportSheet } from '@/lib/leasing-report-files';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const cellSchema = z.union([z.string().max(240), z.number(), z.null()]);

const kpisSchema = z
  .object({
    buildings: z.number().int().min(0).max(5000),
    units: z.number().int().min(0).max(20000),
    rented: z.number().int().min(0).max(20000),
    vacant: z.number().int().min(0).max(20000),
    reserved: z.number().int().min(0).max(20000),
  })
  .strict();

const postSchema = z
  .object({
    locale: z.enum(['ar', 'en']),
    format: z.enum(['xlsx', 'pdf']),
    orientation: z.enum(['portrait', 'landscape']).optional(),
    title: z.string().trim().max(160),
    subtitle: z.string().trim().max(200).optional(),
    columns: z.array(z.string().max(80)).min(1).max(16),
    rows: z.array(z.array(cellSchema).max(16)).min(1).max(2000),
    rowKinds: z.array(z.enum(['building', 'unit'])).max(2000).optional(),
    kpis: kpisSchema.optional(),
  })
  .strict();

async function printerName(userId: string): Promise<string> {
  try {
    return await elevatedTx(async (tx) => {
      const [user] = await tx
        .select({ name: users.displayName })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      return user?.name?.trim() || '';
    });
  } catch {
    return '';
  }
}

function defaultKpis(rowCount: number) {
  return { buildings: rowCount, units: rowCount, rented: 0, vacant: 0, reserved: 0 };
}

/** GET /api/owner/properties/report — letterhead identity for print preview. */
export async function GET(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  let claims;
  try {
    claims = await requireLiveSession(request);
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  const printedBy = await printerName(claims.sub);
  return NextResponse.json(
    { printedBy: printedBy || null, issuedAt: new Date().toISOString() },
    { headers: { 'cache-control': 'no-store' } },
  );
}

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
  const issuedAt = new Date().toISOString();
  const printedBy = (await printerName(claims.sub)) || (parsed.data.locale === 'ar' ? 'مستخدم المنصة' : 'Platform user');
  const sheet: LeasingReportSheet = {
    title: parsed.data.title,
    columns: parsed.data.columns,
    rows: parsed.data.rows,
  };
  const stamp = issuedAt.slice(0, 10);
  try {
    if (parsed.data.format === 'xlsx') {
      const bytes = renderPropertyPortfolioXlsx({
        sheet,
        locale: parsed.data.locale,
        issuedAt,
        printedBy,
        ...(parsed.data.subtitle ? { subtitle: parsed.data.subtitle } : {}),
      });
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
    const kinds =
      parsed.data.rowKinds && parsed.data.rowKinds.length === parsed.data.rows.length
        ? parsed.data.rowKinds
        : parsed.data.rows.map((row) =>
            String(row[0] ?? '') === 'وحدة' || String(row[0] ?? '') === 'Unit' ? 'unit' : 'building',
          );
    const file = await renderPropertyPortfolioPdf(
      {
        title: parsed.data.title,
        subtitle: parsed.data.subtitle ?? '',
        columns: parsed.data.columns,
        rows: parsed.data.rows.map((row) => row.map((cell) => (cell == null ? '' : String(cell)))),
        rowKinds: kinds,
        issuedAt,
        printedBy,
        kpis: parsed.data.kpis ?? defaultKpis(parsed.data.rows.length),
      },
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
