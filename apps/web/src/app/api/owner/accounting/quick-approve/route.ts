import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { cheques, invoices, payments } from '@bhd-r/db';
import { canReadAccounting } from '@/lib/accounting-gl-neon';
import { requireLiveSession } from '@/lib/next-route-guard';
import { withinViewerTenant } from '@/lib/portal-ops-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

export async function POST(request: Request) {
  try {
    const auth = await requireLiveSession();
    if (!auth.ok) return auth.response;
    const { claims } = auth;
    if (!canReadAccounting(claims)) {
      return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      kind?: 'invoice' | 'cheque';
      id?: string;
      note?: string;
    };

    const kind = body.kind;
    const id = body.id?.trim();
    const note = body.note?.trim() || null;

    if (!id || (kind !== 'invoice' && kind !== 'cheque')) {
      return NextResponse.json({ message: 'Invalid approval payload' }, { status: 400 });
    }

    const now = new Date();

    const result = await withinViewerTenant(claims, async (tx) => {
      if (kind === 'cheque') {
        const [existing] = await tx
          .select({
            id: cheques.id,
            reviewStatus: cheques.reviewStatus,
            notes: cheques.notes,
          })
          .from(cheques)
          .where(and(eq(cheques.id, id), eq(cheques.organizationId, claims.orgId)))
          .limit(1);

        if (!existing) {
          return { status: 404 as const, payload: { message: 'Cheque not found' } };
        }

        const mergedNotes = [existing.notes, note].filter(Boolean).join(' · ') || null;
        await tx
          .update(cheques)
          .set({
            reviewStatus: 'in_hand',
            receivedAt: now,
            notes: mergedNotes,
            updatedAt: now,
          })
          .where(and(eq(cheques.id, id), eq(cheques.organizationId, claims.orgId)));

        return {
          status: 200 as const,
          payload: { ok: true, kind: 'cheque', id, reviewStatus: 'in_hand' },
        };
      }

      const [inv] = await tx
        .select({
          id: invoices.id,
          invoiceNumber: invoices.invoiceNumber,
          currency: invoices.currency,
          minorUnit: invoices.minorUnit,
          totalMinor: invoices.totalMinor,
          paidMinor: invoices.paidMinor,
          status: invoices.status,
        })
        .from(invoices)
        .where(and(eq(invoices.id, id), eq(invoices.organizationId, claims.orgId)))
        .limit(1);

      if (!inv) {
        return { status: 404 as const, payload: { message: 'Invoice not found' } };
      }

      const remaining = BigInt(inv.totalMinor || 0) - BigInt(inv.paidMinor || 0);
      if (remaining > 0n) {
        await tx.insert(payments).values({
          organizationId: claims.orgId,
          invoiceId: inv.id,
          amountMinor: remaining,
          currency: inv.currency,
          minorUnit: inv.minorUnit ?? 3,
          provider: 'manual',
          providerReference: `ACC-${inv.invoiceNumber}-${Date.now()}`,
          method: 'bank_transfer',
          status: 'succeeded',
          receivedAt: now,
        });
        await tx
          .update(invoices)
          .set({
            paidMinor: inv.totalMinor,
            status: 'paid',
            updatedAt: now,
          })
          .where(and(eq(invoices.id, inv.id), eq(invoices.organizationId, claims.orgId)));
      }

      return { status: 200 as const, payload: { ok: true, kind: 'invoice', id, status: 'paid' } };
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Approval failed' },
      { status: 500 },
    );
  }
}
