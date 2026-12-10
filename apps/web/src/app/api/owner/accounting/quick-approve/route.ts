import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { cheques, invoices, payments } from '@bhd/db/schema';
import { getWebDb } from '@/lib/neon-web-db';
import { verifyOwnerPortalSession } from '@/lib/owner-portal-neon';

export async function POST(request: Request) {
  try {
    const claims = await verifyOwnerPortalSession();
    if (!claims) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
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

    const db = getWebDb();
    const now = new Date();

    if (kind === 'cheque') {
      const [existing] = await db
        .select({
          id: cheques.id,
          reviewStatus: cheques.reviewStatus,
          notes: cheques.notes,
        })
        .from(cheques)
        .where(and(eq(cheques.id, id), eq(cheques.organizationId, claims.orgId)))
        .limit(1);

      if (!existing) {
        return NextResponse.json({ message: 'Cheque not found' }, { status: 404 });
      }

      const mergedNotes = [existing.notes, note].filter(Boolean).join(' · ') || null;
      await db
        .update(cheques)
        .set({
          reviewStatus: 'in_hand',
          receivedAt: now,
          notes: mergedNotes,
          updatedAt: now,
        })
        .where(and(eq(cheques.id, id), eq(cheques.organizationId, claims.orgId)));

      return NextResponse.json({ ok: true, kind: 'cheque', id, reviewStatus: 'in_hand' });
    }

    // kind === 'invoice' — fast direct settlement in Neon
    const [inv] = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        leaseId: invoices.leaseId,
        partyId: invoices.partyId,
        currency: invoices.currency,
        totalMinor: invoices.totalMinor,
        paidMinor: invoices.paidMinor,
        status: invoices.status,
      })
      .from(invoices)
      .where(and(eq(invoices.id, id), eq(invoices.organizationId, claims.orgId)))
      .limit(1);

    if (!inv) {
      return NextResponse.json({ message: 'Invoice not found' }, { status: 404 });
    }

    const remaining = BigInt(inv.totalMinor || '0') - BigInt(inv.paidMinor || '0');
    if (remaining > 0n) {
      await db.transaction(async (tx) => {
        await tx.insert(payments).values({
          organizationId: claims.orgId,
          invoiceId: inv.id,
          partyId: inv.partyId,
          amountMinor: remaining.toString(),
          currency: inv.currency,
          method: 'bank_transfer',
          status: 'succeeded',
          reference: `ACC-${inv.invoiceNumber}`,
          paidAt: now,
          recordedByUserId: claims.sub,
          notes: note,
        });
        await tx
          .update(invoices)
          .set({
            paidMinor: inv.totalMinor,
            status: 'paid',
            paidAt: now,
            updatedAt: now,
          })
          .where(and(eq(invoices.id, inv.id), eq(invoices.organizationId, claims.orgId)));
      });
    }

    return NextResponse.json({ ok: true, kind: 'invoice', id, status: 'paid' });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Approval failed' },
      { status: 500 },
    );
  }
}
