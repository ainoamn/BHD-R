import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { users } from '@bhd-r/db';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { elevatedTx } from '@/lib/elevated-db';
import { listReportCleanCell, listReportKpis, listReportToneColumns } from '@/lib/list-report';
import { renderPropertyPortfolioPdf } from '@/lib/property-portfolio-report-pdf';
import { renderPropertyPortfolioXlsx } from '@/lib/property-portfolio-report-xlsx';
import type { LeasingReportSheet } from '@/lib/leasing-report-files';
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
    subtitle: z.string().trim().max(200).optional(),
    columns: z.array(z.string().max(80)).min(1).max(16),
    rows: z.array(z.array(cellSchema).max(16)).min(1).max(2000),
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

/** GET /api/owner/lists/report — letterhead identity for print preview. */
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

/** POST /api/owner/lists/report — Excel or PDF for the current filtered list. */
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
    key: hashRateKey(['owner-list-report', claims.sub, clientIp(request)]),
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
  const printedBy =
    (await printerName(claims.sub)) || (parsed.data.locale === 'ar' ? 'مستخدم المنصة' : 'Platform user');
  const sheet: LeasingReportSheet = {
    title: parsed.data.title,
    columns: parsed.data.columns,
    rows: parsed.data.rows.map((row) => row.map((cell) => (cell == null ? '' : listReportCleanCell(String(cell)) || String(cell)))),
  };
  const stamp = issuedAt.slice(0, 10);
  try {
    if (parsed.data.format === 'xlsx') {
      const bytes = renderPropertyPortfolioXlsx({
        sheet,
        locale: parsed.data.locale,
        issuedAt,
        printedBy,
        plainRows: true,
        ...(parsed.data.subtitle ? { subtitle: parsed.data.subtitle } : {}),
      });
      return new NextResponse(Buffer.from(bytes), {
        status: 200,
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="bhd-r-list-${stamp}.xlsx"`,
          'cache-control': 'no-store',
        },
      });
    }
    const columns = parsed.data.columns;
    const rows = parsed.data.rows.map((row) => row.map((cell) => (cell == null ? '' : String(cell))));
    const dataColumns = columns[0] === 'م' || columns[0] === '#' ? columns.slice(1) : columns;
    const dataRows = columns[0] === 'م' || columns[0] === '#' ? rows.map((row) => row.slice(1)) : rows;
    const kpis = listReportKpis(parsed.data.locale, dataColumns, dataRows);
    const file = await renderPropertyPortfolioPdf(
      {
        title: parsed.data.title,
        subtitle: parsed.data.subtitle ?? '',
        columns,
        rows,
        rowKinds: rows.map(() => 'building'),
        issuedAt,
        printedBy,
        kpis: { buildings: rows.length, units: rows.length, rented: 0, vacant: 0, reserved: 0 },
        toneColumns: listReportToneColumns(columns),
        kpiItems: kpis.map((item) => [
          item.label,
          item.value,
          item.tone === 'vacant' ? '#15803d' : item.tone === 'rented' ? '#1d4ed8' : item.tone === 'ended' ? '#dc2626' : '#07543e',
        ]),
        filenamePrefix: 'bhd-r-list',
      },
      parsed.data.locale,
      parsed.data.orientation ?? (columns.length > 6 ? 'landscape' : 'portrait'),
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
