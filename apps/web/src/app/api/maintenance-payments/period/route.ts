import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { readMaintenanceDays } from '@/lib/maintenance-deadlines-neon';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Current payment period shown to management before issuing a maintenance invoice. */
export async function GET(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    await requireLiveSession(request);
    return NextResponse.json(
      { days: await readMaintenanceDays() },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
}
