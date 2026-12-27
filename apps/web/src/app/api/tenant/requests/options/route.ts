import { NextResponse } from 'next/server';
import { and, asc, eq } from 'drizzle-orm';
import { cheques, leases, properties, units } from '@bhd-r/db';
import type { SessionClaims } from '@bhd-r/authz';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { loadTenancyLinks, withinTenancyLink } from '@/lib/tenancy-neon';
import type { TenantChequeOption, TenantPropertyOption } from '@/lib/tenant-request-guide';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The signed-in tenant's properties and every cheque registered to their leases. */
export async function GET(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  let claims: SessionClaims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: false });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  try {
    const includeCheques = new URL(request.url).searchParams.get('cheques') === '1';
    const links = await loadTenancyLinks(claims.sub);
    const propertyList: TenantPropertyOption[] = [];
    const chequeList: TenantChequeOption[] = [];
    for (const link of links) {
      await withinTenancyLink(claims.sub, link, async (tx) => {
        const own = and(
          eq(leases.organizationId, link.organizationId),
          eq(leases.tenantPartyId, link.partyId),
        );
        if (!includeCheques) {
          const rows = await tx
            .select({
              leaseId: leases.id,
              propertyAr: properties.nameAr,
              propertyEn: properties.nameEn,
              unitAr: units.nameAr,
              unitEn: units.nameEn,
              unitCode: units.code,
              startsOn: leases.startsOn,
              endsOn: leases.endsOn,
            })
            .from(leases)
            .leftJoin(
              units,
              and(eq(units.id, leases.unitId), eq(units.organizationId, link.organizationId)),
            )
            .leftJoin(
              properties,
              and(
                eq(properties.id, units.propertyId),
                eq(properties.organizationId, link.organizationId),
              ),
            )
            .where(own);
          for (const row of rows) {
            propertyList.push({
              ...row,
              startsOn: String(row.startsOn),
              endsOn: String(row.endsOn),
            });
          }
          return;
        }
        const rows = await tx
          .select({
            id: cheques.id,
            leaseId: leases.id,
            number: cheques.chequeNumber,
            dueOn: cheques.dueOn,
            amountMinor: cheques.amountMinor,
            currency: cheques.currency,
            bankName: cheques.bankName,
            status: cheques.reviewStatus,
            propertyAr: properties.nameAr,
            propertyEn: properties.nameEn,
            unitAr: units.nameAr,
            unitEn: units.nameEn,
          })
          .from(cheques)
          .innerJoin(
            leases,
            and(eq(leases.id, cheques.leaseId), eq(leases.organizationId, cheques.organizationId)),
          )
          .leftJoin(
            units,
            and(eq(units.id, leases.unitId), eq(units.organizationId, link.organizationId)),
          )
          .leftJoin(
            properties,
            and(
              eq(properties.id, units.propertyId),
              eq(properties.organizationId, link.organizationId),
            ),
          )
          .where(and(own, eq(cheques.organizationId, link.organizationId)))
          .orderBy(asc(cheques.dueOn), asc(cheques.chequeNumber));
        for (const row of rows) {
          chequeList.push({
            ...row,
            dueOn: String(row.dueOn),
            amountMinor: row.amountMinor.toString(),
          });
        }
      });
    }
    chequeList.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
    return NextResponse.json(
      { properties: propertyList, cheques: chequeList },
      { headers: { 'cache-control': 'private, no-store' } },
    );
  } catch (error) {
    console.error('GET /api/tenant/requests/options', error);
    return NextResponse.json({ error: { code: 'request_failed' } }, { status: 500 });
  }
}
