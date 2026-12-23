import 'server-only';
import { cache } from 'react';
import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { createDatabase, type Database } from '@bhd-r/db';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { applySessionSettings } from '@/lib/db-session-settings';
import {
  EMPTY_TENANT_CORRECTION_LOCK,
  bookingCorrectionAllowed,
  type TenantCorrectionItem,
  type TenantCorrectionLock,
} from '@/lib/tenant-correction-lock';
import { loadTenancyLinks } from '@/lib/tenancy-neon';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const globalForDb = globalThis as unknown as { __bhdRWebDb?: { db: Database } };

function sharedDb(): Database {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required');
  if (!globalForDb.__bhdRWebDb) {
    const { db } = createDatabase(url, { max: 3 });
    globalForDb.__bhdRWebDb = { db };
  }
  return globalForDb.__bhdRWebDb.db;
}

function rowsOf(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

async function elevated<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return sharedDb().transaction(async (tx) => {
    await applySessionSettings(tx, {
      statement_timeout: '6000',
      'app.platform_admin': 'true',
      'app.public': 'false',
    });
    return work(tx);
  });
}

/** Open when administration rejected or returned a document the tenant must replace. */
export const loadTenantCorrectionLock = cache(async (userId: string): Promise<TenantCorrectionLock> => {
  if (!hasDatabaseUrl() || !userId) return EMPTY_TENANT_CORRECTION_LOCK;
  const links = await loadTenancyLinks(userId);
  const partyIds = [...new Set(links.map((link) => link.partyId).filter(Boolean))];
  if (!partyIds.length) return EMPTY_TENANT_CORRECTION_LOCK;

  const parties = sql.join(
    partyIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );

  const [renewals, reservations] = await elevated(async (tx) => {
    const renewalRows = rowsOf(
      await tx.execute(sql`
        select c.id::text as id, coalesce(c.reference, '') as reference
        from contracts c
        where c.tenant_party_id in (${parties})
          and exists (
            select 1
            from jsonb_array_elements(coalesce(c.payload_snapshot->'renewalDocuments', '[]'::jsonb)) doc
            where coalesce(doc->>'adminRejectedAt', '') <> ''
          )
      `),
    );
    const reservationRows = rowsOf(
      await tx.execute(sql`
        select r.id::text as id,
               coalesce(r.terms_snapshot->>'referenceCode', '') as reference
        from reservations r
        where r.tenant_party_id in (${parties})
          and r.status not in ('cancelled', 'expired')
          and (
            exists (
              select 1
              from jsonb_array_elements(coalesce(r.terms_snapshot->'lifecycle'->'requirements', '[]'::jsonb)) req
              where req->>'status' = 'rejected'
            )
            or exists (
              select 1
              from jsonb_array_elements(coalesce(r.terms_snapshot->'lifecycle'->'chequeSubmissions', '[]'::jsonb)) cheque
              where cheque->>'status' = 'rejected'
            )
            or (
              r.terms_snapshot->'lifecycle'->'bookingDocsReturn' is not null
              and coalesce(r.terms_snapshot->'lifecycle'->'bookingDocsReturn'->>'resolvedAt', '') = ''
            )
            or exists (
              select 1
              from reservation_requirements rr
              where rr.reservation_id = r.id
                and rr.status = 'rejected'
            )
          )
      `),
    );
    return [renewalRows, reservationRows] as const;
  });

  const items: TenantCorrectionItem[] = [
    ...renewals.flatMap((row) => {
      const id = text(row.id);
      if (!id) return [];
      return [
        {
          kind: 'renewal' as const,
          id,
          reference: text(row.reference) || id.slice(0, 8).toUpperCase(),
          href: `/tenant/contracts/${id}`,
        },
      ];
    }),
    ...reservations.flatMap((row) => {
      const id = text(row.id);
      const reference = text(row.reference);
      if (!id || !reference) return [];
      return [
        {
          kind: 'reservation' as const,
          id,
          reference,
          href: `/book/confirmed?ref=${encodeURIComponent(reference)}`,
        },
      ];
    }),
  ];

  return { locked: items.length > 0, items };
});

export function tenantCorrectionLockedResponse() {
  return NextResponse.json(
    {
      error: {
        code: 'tenant_correction_locked',
        message: 'Correct the returned documents before using the rest of the account.',
        messageAr: 'صحّح المستندات التي أعادتها الإدارة قبل استخدام باقي الحساب.',
      },
    },
    { status: 403, headers: { 'cache-control': 'no-store' } },
  );
}

/** Blocks tenant account actions while a rejected or returned document is still open. */
export async function tenantCorrectionBlock(userId: string): Promise<NextResponse | null> {
  const lock = await loadTenantCorrectionLock(userId);
  return lock.locked ? tenantCorrectionLockedResponse() : null;
}

/**
 * Booking actions stay closed during a correction lock, except replacing documents
 * on the booking administration returned.
 */
export async function bookingCorrectionBlock(
  userId: string,
  reference: string,
  allowCorrection: boolean,
): Promise<NextResponse | null> {
  const lock = await loadTenantCorrectionLock(userId);
  if (!lock.locked) return null;
  if (allowCorrection && bookingCorrectionAllowed(lock, reference)) return null;
  return tenantCorrectionLockedResponse();
}
