import { NextResponse } from 'next/server';
import { peekNextJournalReference } from '@/lib/accounting-gl-neon';
import { accountingErrorResponse } from '@/lib/accounting-gl-http';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

/** GET the next sequential journal number without allocating it. */
export async function GET(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request);
    const occurredOn =
      new URL(request.url).searchParams.get('occurredOn')?.trim() ||
      new Date().toISOString().slice(0, 10);
    return NextResponse.json(
      { reference: await peekNextJournalReference(claims, occurredOn) },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    return accountingErrorResponse(error, 'GET /api/owner/accounting/journal-sequence');
  }
}
