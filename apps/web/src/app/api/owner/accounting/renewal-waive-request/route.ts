import { NextResponse } from 'next/server';
import { and, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { approvalRequests, contracts, leases, outboxEvents } from '@bhd-r/db';
import { canReadAccounting } from '@/lib/accounting-gl-neon';
import { accountingErrorResponse } from '@/lib/accounting-gl-http';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { requireLiveSession } from '@/lib/next-route-guard';
import { withinViewerTenant } from '@/lib/portal-ops-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * POST /api/owner/accounting/renewal-waive-request
 * Accountant escalates a signed lease renewal to the manager for exception approval.
 */
export async function POST(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  try {
    const claims = await requireLiveSession(request);
    if (!canReadAccounting(claims) || !claims.organizationId) {
      return NextResponse.json({ error: { code: 'forbidden' } }, { status: 403 });
    }
    const body = (await request.json().catch(() => ({}))) as {
      leaseId?: string;
      note?: string;
    };
    const leaseId = typeof body.leaseId === 'string' ? body.leaseId.trim() : '';
    if (!UUID.test(leaseId)) {
      return NextResponse.json({ error: { code: 'invalid_input' } }, { status: 400 });
    }
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : '';
    const orgId = claims.organizationId;

    const result = await withinViewerTenant(claims, async (tx) => {
      const leaseRows = await tx
        .select({
          id: leases.id,
          renewalPendingContractId: leases.renewalPendingContractId,
          contractRef: contracts.reference,
        })
        .from(leases)
        .leftJoin(contracts, eq(contracts.id, leases.renewalPendingContractId))
        .where(and(eq(leases.organizationId, orgId), eq(leases.id, leaseId)))
        .limit(1);

      const lease = leaseRows[0];
      if (!lease || !lease.renewalPendingContractId) {
        return { error: 'not_found' as const };
      }

      const existing = await tx
        .select({ id: approvalRequests.id, reference: approvalRequests.reference })
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.organizationId, orgId),
            eq(approvalRequests.type, 'lease_renewal_waive'),
            eq(approvalRequests.resourceId, leaseId),
            inArray(approvalRequests.status, ['pending', 'on_hold']),
          ),
        )
        .limit(1);

      if (existing[0]) {
        return { id: existing[0].id, reference: existing[0].reference, alreadyRequested: true };
      }

      const id = randomUUID();
      const reference = `RNW-W-${Date.now().toString(36).toUpperCase().slice(-6)}`;
      const contractRef = lease.contractRef ?? leaseId.slice(0, 8);
      const subject = `طلب استثناء مدير لاعتماد تجديد العقد ${contractRef}${note ? ` — ${note}` : ''}`.slice(
        0,
        240,
      );

      await tx.insert(approvalRequests).values({
        id,
        organizationId: orgId,
        reference,
        type: 'lease_renewal_waive',
        subject,
        resourceType: 'lease',
        resourceId: leaseId,
        requestedByUserId: claims.sub,
        status: 'pending',
        decisionNote: note || null,
      });

      await tx.insert(outboxEvents).values({
        organizationId: orgId,
        topic: 'approval.requested',
        aggregateType: 'approval_request',
        aggregateId: id,
        payload: {
          reference,
          type: 'lease_renewal_waive',
          resourceType: 'lease',
          resourceId: leaseId,
          subject,
        },
      });

      return { id, reference, alreadyRequested: false };
    });

    if ('error' in result) {
      return NextResponse.json({ error: { code: result.error } }, { status: 404 });
    }
    return NextResponse.json(result, {
      status: result.alreadyRequested ? 200 : 201,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    return accountingErrorResponse(error, 'POST /api/owner/accounting/renewal-waive-request');
  }
}
