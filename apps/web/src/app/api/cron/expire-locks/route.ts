import { NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { createDatabase } from '@bhd-r/db';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { assertCronAuthorized } from '@/lib/route-rate-limit';
import { expireStayNoShowsOnNeon } from '@/lib/stay-checkin-neon';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Vercel Cron: expire timed-out holds and reservations globally.
 * Requires CRON_SECRET (fail-closed) — Vercel sends Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(request: Request) {
  const auth = assertCronAuthorized(request);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ ok: false, error: 'db_unconfigured' }, { status: 503 });
  }

  const started = Date.now();
  try {
    const { db } = createDatabase(process.env.DATABASE_URL!, { max: 1 });
    const result = await db.transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.platform_admin', 'true', true)`);
      await transaction.execute(sql`
        update holds
        set status = 'expired', updated_at = now()
        where status = 'active' and expires_at <= now()
      `);
      // Unpaid manual owner invites: cancel (keep the row) after 24h TTL — admin can one-click resend.
      await transaction.execute(sql`
        update reservations
        set
          status = 'cancelled',
          updated_at = now(),
          terms_snapshot = jsonb_set(
            coalesce(terms_snapshot, '{}'::jsonb),
            '{lifecycle,cancellation}',
            jsonb_build_object(
              'at', to_jsonb(now()),
              'byName', null,
              'reason', 'owner_invite_expired',
              'note', 'انتهت مهلة الدعوة اليدوية (24 ساعة) / Owner invite TTL elapsed'
            ),
            true
          )
        where status in ('pending', 'confirmed')
          and expires_at <= now()
          and coalesce(terms_snapshot->>'source', '') = 'owner_invite'
          and coalesce(terms_snapshot->>'depositPaidAt', '') = ''
      `);
      await transaction.execute(sql`
        update reservations
        set status = 'expired', updated_at = now()
        where status in ('pending', 'confirmed') and expires_at <= now()
      `);
      return { expired: true as const };
    });
    const noShows = await expireStayNoShowsOnNeon().catch(() => ({ marked: 0 }));
    let maintenance = { cancelled: 0, failed: 0 };
    try {
      const { expireMaintenancePayments } = await import('@/lib/maintenance-payment-neon');
      maintenance = await expireMaintenancePayments();
    } catch (error) {
      maintenance.failed++;
      console.error('[cron/expire-locks] maintenance', error);
    }
    return NextResponse.json({
      ok: true,
      ...result,
      stayNoShows: noShows.marked,
      maintenance,
      ms: Date.now() - started,
    });
  } catch (error) {
    console.error('[cron/expire-locks]', error);
    return NextResponse.json(
      { ok: false, error: 'expire_failed', ms: Date.now() - started },
      { status: 503 },
    );
  }
}
