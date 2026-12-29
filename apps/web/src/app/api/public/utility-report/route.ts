import { NextResponse } from 'next/server';
import { loadUtilityReport, renderUtilityReportFile } from '@/lib/property-utilities-report-neon';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token')?.trim() ?? '';
  const format = url.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'pdf';
  const limited = assertRouteRateLimit({
    key: hashRateKey(['public-utility-report', clientIp(request), token]),
    limit: 20,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json({ error: { code: 'rate_limited' } }, { status: 429 });
  }
  const snapshot = await loadUtilityReport(token).catch(() => null);
  if (!snapshot) return NextResponse.json({ error: { code: 'not_found' } }, { status: 404 });
  const file = await renderUtilityReportFile(snapshot, format, 'masked');
  return new NextResponse(Buffer.from(file.bytes), {
    headers: {
      'content-type': file.mime,
      'content-disposition': `attachment; filename="${file.filename}"`,
      'cache-control': 'private, no-store',
    },
  });
}
