import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { contracts, parties, properties, units } from '@bhd-r/db';
import { canReadAccounting } from '@/lib/accounting-gl-neon';
import { requireLiveSession } from '@/lib/next-route-guard';
import { withinViewerTenant } from '@/lib/portal-ops-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

export async function GET(request: Request) {
  try {
    const claims = await requireLiveSession(request);
    if (!claims || !claims.organizationId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (!canReadAccounting(claims)) {
      return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
    }
    const orgId = claims.organizationId;

    const url = new URL(request.url);
    const id = url.searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ message: 'Missing contract id' }, { status: 400 });
    }

    const result = await withinViewerTenant(claims, async (tx) => {
      const [row] = await tx
        .select({
          id: contracts.id,
          reference: contracts.reference,
          kind: contracts.kind,
          status: contracts.status,
          payloadSnapshot: contracts.payloadSnapshot,
          sentAt: contracts.sentAt,
          completedAt: contracts.completedAt,
          createdAt: contracts.createdAt,
          unitCode: units.code,
          propertyNameAr: properties.nameAr,
          propertyNameEn: properties.nameEn,
          ownerPartyId: contracts.ownerPartyId,
          tenantPartyId: contracts.tenantPartyId,
        })
        .from(contracts)
        .leftJoin(units, eq(units.id, contracts.unitId))
        .leftJoin(properties, eq(properties.id, units.propertyId))
        .where(and(eq(contracts.id, id), eq(contracts.organizationId, orgId)))
        .limit(1);

      if (!row) return null;

      const [ownerParty] = await tx
        .select({ displayName: parties.displayName, phone: parties.phone, email: parties.email })
        .from(parties)
        .where(eq(parties.id, row.ownerPartyId))
        .limit(1);

      const [tenantParty] = await tx
        .select({ displayName: parties.displayName, phone: parties.phone, email: parties.email })
        .from(parties)
        .where(eq(parties.id, row.tenantPartyId))
        .limit(1);

      return {
        id: row.id,
        reference: row.reference,
        kind: row.kind,
        status: row.status,
        unitCode: row.unitCode,
        propertyNameAr: row.propertyNameAr,
        propertyNameEn: row.propertyNameEn,
        owner: ownerParty
          ? { fullName: ownerParty.displayName, phone: ownerParty.phone, email: ownerParty.email }
          : null,
        tenant: tenantParty
          ? { fullName: tenantParty.displayName, phone: tenantParty.phone, email: tenantParty.email }
          : null,
        payload: (row.payloadSnapshot ?? {}) as Record<string, unknown>,
        sentAt: row.sentAt?.toISOString() ?? null,
        completedAt: row.completedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      };
    });

    if (!result) {
      return NextResponse.json({ message: 'Contract not found' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load contract preview' },
      { status: 500 },
    );
  }
}
