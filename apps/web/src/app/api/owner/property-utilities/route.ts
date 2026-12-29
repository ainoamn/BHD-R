import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import {
  activateUtilityService,
  addUtilityService,
  loadUtilityAlert,
  loadUtilityBillAttachment,
  loadUtilityBoard,
  loadUtilityCatalog,
  loadUtilityMeterPhoto,
  loadUtilityStatement,
  loadUtilityRegistry,
  readUtilityQuery,
  recordUtilityPayment,
  saveUtilityAccount,
  setUtilityAccountsAbsent,
  saveUtilityMeterPhoto,
  saveUtilityBill,
  saveUtilityBillAttachment,
  setWaterSewageMode,
} from '@/lib/property-utilities-neon';
import { issueUtilityReportForClaims, renderUtilityReportFile } from '@/lib/property-utilities-report-neon';
import { inquireUtilityAccount } from '@/lib/property-utilities-providers-neon';
import { UTILITY_ERRORS } from '@/lib/property-utilities-shared';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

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
    const photoAccountId = url.searchParams.get('photo')?.trim();
    if (photoAccountId) {
      const photo = await loadUtilityMeterPhoto(claims, photoAccountId);
      return new NextResponse(new Uint8Array(photo.bytes), {
        headers: {
          'content-type': photo.mimeType,
          'cache-control': 'private, no-store',
        },
      });
    }
    const billAttachmentId = url.searchParams.get('billAttachment')?.trim();
    if (billAttachmentId) {
      const file = await loadUtilityBillAttachment(claims, billAttachmentId);
      return new NextResponse(new Uint8Array(file.bytes), {
        headers: {
          'content-type': file.mimeType,
          'content-disposition': `inline; filename="${file.fileName.replace(/"/g, '')}"`,
          'cache-control': 'private, no-store',
        },
      });
    }
    if (url.searchParams.get('statement') === '1') {
      const accountId = url.searchParams.get('accountId')?.trim() || '';
      return NextResponse.json(await loadUtilityStatement(claims, accountId), {
        headers: { 'cache-control': 'private, no-store' },
      });
    }
    if (url.searchParams.get('live') === '1') {
      const limited = assertRouteRateLimit({
        key: hashRateKey(['property-utilities-live', claims.sub, clientIp(request)]),
        limit: 30,
        windowMs: 60_000,
      });
      if (!limited.ok) return NextResponse.json({ error: { code: 'rate_limited' } }, { status: 429 });
      const accountId = url.searchParams.get('accountId')?.trim() || '';
      return NextResponse.json(await inquireUtilityAccount(claims, accountId), {
        headers: { 'cache-control': 'private, no-store' },
      });
    }
    if (url.searchParams.get('registry') === '1') {
      const propertyId = url.searchParams.get('propertyId')?.trim() || undefined;
      return NextResponse.json(await loadUtilityRegistry(claims, propertyId), {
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
      const snapshot = await issueUtilityReportForClaims(claims, locale, query, board);
      const file = await renderUtilityReportFile(snapshot, exportFormat === 'pdf' ? 'pdf' : 'xlsx', 'full');
      return new NextResponse(Buffer.from(file.bytes), {
        headers: {
          'content-type': file.mime,
          'content-disposition': `attachment; filename="${file.filename}"`,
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
    if (action === 'set_accounts_absent') return NextResponse.json(await setUtilityAccountsAbsent(claims, body));
    if (action === 'save_meter_photo') return NextResponse.json(await saveUtilityMeterPhoto(claims, body));
    if (action === 'save_bill') return NextResponse.json(await saveUtilityBill(claims, body));
    if (action === 'save_bill_attachment') return NextResponse.json(await saveUtilityBillAttachment(claims, body));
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
