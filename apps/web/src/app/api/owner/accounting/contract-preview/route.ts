import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { contracts, parties, properties, units } from '@bhd/db/schema';
import { getWebDb } from '@/lib/neon-web-db';
import { verifyOwnerPortalSession } from '@/lib/owner-portal-neon';

export async function GET(request: Request) {
  try {
    const claims = await verifyOwnerPortalSession();
    if (!claims) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    const url = new URL(request.url);
    const id = url.searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ message: 'Missing contract id' }, { status: 400 });
    }

    const db = getWebDb();
    const [row] = await db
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
      .where(and(eq(contracts.id, id), eq(contracts.organizationId, claims.orgId)))
      .limit(1);

    if (!row) {
      return NextResponse.json({ message: 'Contract not found' }, { status: 404 });
    }

    const [ownerParty] = await db
      .select({ fullName: parties.fullName, phone: parties.phone, email: parties.email })
      .from(parties)
      .where(eq(parties.id, row.ownerPartyId))
      .limit(1);

    const [tenantParty] = await db
      .select({ fullName: parties.fullName, phone: parties.phone, email: parties.email })
      .from(parties)
      .where(eq(parties.id, row.tenantPartyId))
      .limit(1);

    return NextResponse.json({
      id: row.id,
      reference: row.reference,
      kind: row.kind,
      status: row.status,
      unitCode: row.unitCode,
      propertyNameAr: row.propertyNameAr,
      propertyNameEn: row.propertyNameEn,
      owner: ownerParty ?? null,
      tenant: tenantParty ?? null,
      payload: (row.payloadSnapshot ?? {}) as Record<string, unknown>,
      sentAt: row.sentAt?.toISOString() ?? null,
      completedAt: row.completedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load contract preview' },
      { status: 500 },
    );
  }
}
