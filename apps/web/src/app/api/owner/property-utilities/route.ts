import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { users } from '@bhd-r/db';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { elevatedTx } from '@/lib/elevated-db';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { formatMoney } from '@/lib/format';
import { renderPropertyPortfolioPdf } from '@/lib/property-portfolio-report-pdf';
import { renderPropertyPortfolioWorkbook } from '@/lib/property-portfolio-report-xlsx';
import {
  activateUtilityService,
  addUtilityService,
  loadUtilityAlert,
  loadUtilityBoard,
  loadUtilityCatalog,
  readUtilityQuery,
  recordUtilityPayment,
  saveUtilityAccount,
  saveUtilityBill,
  setWaterSewageMode,
} from '@/lib/property-utilities-neon';
import {
  utilityPdfRows,
  utilityPdfSheet,
  utilityReportSubtitle,
  utilityWorkbookSheets,
} from '@/lib/property-utilities-report';
import { UTILITY_ERRORS } from '@/lib/property-utilities-shared';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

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

function fail(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  const known = Object.prototype.hasOwnProperty.call(UTILITY_ERRORS, code);
  if (!known) console.error('property utilities', error);
  const status = code === 'forbidden' ? 403 : code === 'utility_not_found' ? 404 : known ? 400 : 500;
  return NextResponse.json(
    { error: { code: known ? code : 'update_failed' } },
    { status, headers: { 'cache-control': 'private, no-store' } },
  );
}

export async function GET(request: Request) {
  if (!hasDatabaseUrl()) return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  try {
    const claims = await requireLiveSession(request);
    const url = new URL(request.url);
    const query = readUtilityQuery(url);
    if (url.searchParams.get('catalog') === '1') {
      return NextResponse.json(await loadUtilityCatalog(claims), {
        headers: { 'cache-control': 'private, no-store' },
      });
    }
    if (url.searchParams.get('alert') === '1') {
      const alertInput: { propertyId?: string; unitId?: string; leaseId?: string } = {};
      if (query.propertyId) alertInput.propertyId = query.propertyId;
      if (query.unitId) alertInput.unitId = query.unitId;
      if (query.leaseId) alertInput.leaseId = query.leaseId;
      const alert = await loadUtilityAlert(claims, alertInput);
      return NextResponse.json(alert, { headers: { 'cache-control': 'private, no-store' } });
    }
    const board = await loadUtilityBoard(claims, query);
    const exportFormat = url.searchParams.get('export');
    if (exportFormat === 'xlsx' || exportFormat === 'pdf' || exportFormat === 'csv') {
      const locale = url.searchParams.get('lang') === 'en' ? 'en' : 'ar';
      const ar = locale === 'ar';
      const issuedAt = new Date().toISOString();
      const stamp = issuedAt.slice(0, 10);
      const printedBy = (await printerName(claims.sub)) || (ar ? 'مستخدم المنصة' : 'Platform user');
      const subtitle = utilityReportSubtitle(board, locale, query);
      if (exportFormat === 'pdf') {
        const sheet = utilityPdfSheet(board, locale, query.view);
        const rows = utilityPdfRows(sheet, locale);
        const file = await renderPropertyPortfolioPdf(
          {
            title: sheet.title,
            subtitle,
            columns: sheet.columns,
            rows,
            rowKinds: rows.map(() => 'building'),
            issuedAt,
            printedBy,
            kpis: {
              buildings: board.summary.accounts,
              units: board.summary.accounts,
              rented: 0,
              vacant: 0,
              reserved: 0,
            },
            toneColumns: [],
            kpiItems: [
              [ar ? 'الحسابات' : 'Accounts', String(board.summary.accounts)],
              [ar ? 'المتأخرات' : 'Arrears', formatMoney(board.summary.arrearsMinor, board.summary.currency, locale), '#dc2626'],
              [ar ? 'المدفوع' : 'Paid', formatMoney(board.summary.paidMinor, board.summary.currency, locale), '#15803d'],
              [ar ? 'مسبق الدفع' : 'Prepaid', String(board.summary.prepaid)],
            ],
            filenamePrefix: 'property-utilities',
          },
          locale,
          'landscape',
        );
        return new NextResponse(Buffer.from(file.bytes), {
          headers: {
            'content-type': file.mime,
            'content-disposition': `attachment; filename="property-utilities-${stamp}.pdf"`,
            'cache-control': 'private, no-store',
          },
        });
      }
      const bytes = renderPropertyPortfolioWorkbook({
        sheets: utilityWorkbookSheets(board, locale),
        locale,
        issuedAt,
        printedBy,
        subtitle,
        plainRows: true,
      });
      return new NextResponse(Buffer.from(bytes), {
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-disposition': `attachment; filename="property-utilities-${stamp}.xlsx"`,
          'cache-control': 'private, no-store',
        },
      });
    }
    return NextResponse.json(board, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    if (mapped.status === 401 || mapped.status === 403) {
      return NextResponse.json(mapped.body, { status: mapped.status });
    }
    return fail(error);
  }
}

export async function POST(request: Request) {
  if (!hasDatabaseUrl()) return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  try {
    const claims = await requireLiveSession(request, { requireCsrf: true });
    const limited = assertRouteRateLimit({
      key: hashRateKey(['property-utilities', claims.sub, clientIp(request)]),
      limit: 60,
      windowMs: 60_000,
    });
    if (!limited.ok) return NextResponse.json({ error: { code: 'rate_limited' } }, { status: 429 });
    const body = (await request.json()) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';
    if (action === 'save_account') return NextResponse.json(await saveUtilityAccount(claims, body));
    if (action === 'save_bill') return NextResponse.json(await saveUtilityBill(claims, body));
    if (action === 'record_payment') return NextResponse.json(await recordUtilityPayment(claims, body));
    if (action === 'split_water') return NextResponse.json(await setWaterSewageMode(claims, true));
    if (action === 'merge_water') return NextResponse.json(await setWaterSewageMode(claims, false));
    if (action === 'add_service') return NextResponse.json(await addUtilityService(claims, body));
    if (action === 'activate_service' && typeof body.code === 'string') {
      return NextResponse.json(await activateUtilityService(claims, body.code));
    }
    return NextResponse.json({ error: { code: 'utility_invalid' } }, { status: 400 });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    if (mapped.status === 401 || mapped.status === 403) {
      return NextResponse.json(mapped.body, { status: mapped.status });
    }
    return fail(error);
  }
}
