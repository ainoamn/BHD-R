import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { cheques, invoices, payments } from '@bhd-r/db';
import { canReadAccounting, syncOperationalGl } from '@/lib/accounting-gl-neon';
import {
  parseNoteAttachments,
  recordCollectionEvent,
  storeNoteAttachments,
} from '@/lib/collection-event-neon';
import { requireLiveSession } from '@/lib/next-route-guard';
import { withinViewerTenant } from '@/lib/portal-ops-data';
import { markChequeMatchMatched } from '@/lib/cheque-match-return-neon';
import { chequeHasMatchImage, loadChequeMatchPhoto } from '@/lib/renewal-cheque-photo-neon';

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
    const params = new URL(request.url).searchParams;
    const chequeId = params.get('chequeId')?.trim();
    if (!chequeId) {
      return NextResponse.json({ message: 'Missing chequeId' }, { status: 400 });
    }

    if (params.get('view') === 'image') {
      const photo = await withinViewerTenant(claims, (tx) =>
        loadChequeMatchPhoto(tx, orgId, chequeId, { withBytes: true }),
      );
      if (!photo?.bytes) {
        return NextResponse.json({ message: 'Cheque image not found' }, { status: 404 });
      }
      return new NextResponse(new Uint8Array(photo.bytes), {
        headers: {
          'content-type': photo.contentType,
          'content-disposition': `inline; filename="${photo.fileName.replace(/"/g, '')}"`,
          'cache-control': 'private, max-age=120',
        },
      });
    }

    const row = await withinViewerTenant(claims, async (tx) => {
      const [chq] = await tx
        .select({
          id: cheques.id,
          leaseId: cheques.leaseId,
          chequeNumber: cheques.chequeNumber,
          bankName: cheques.bankName,
          amountMinor: cheques.amountMinor,
          currency: cheques.currency,
          dueOn: cheques.dueOn,
          reviewStatus: cheques.reviewStatus,
          reviewNotes: cheques.reviewNotes,
          internalRef: cheques.internalRef,
          purpose: cheques.purpose,
          attachmentMediaId: cheques.attachmentMediaId,
        })
        .from(cheques)
        .where(and(eq(cheques.id, chequeId), eq(cheques.organizationId, orgId)))
        .limit(1);

      if (!chq) return null;
      const photo = await loadChequeMatchPhoto(tx, orgId, chq.id);
      return {
        id: chq.id,
        chequeNumber: chq.chequeNumber,
        bankName: chq.bankName,
        amountMinor: chq.amountMinor.toString(),
        currency: chq.currency,
        dueOn: chq.dueOn,
        reviewStatus: chq.reviewStatus,
        reviewNotes: chq.reviewNotes,
        internalRef: chq.internalRef,
        purpose: chq.purpose,
        imageUrl: photo?.imageUrl ?? null,
        imageContentType: photo?.contentType ?? null,
      };
    });

    if (!row) {
      return NextResponse.json({ message: 'Cheque not found' }, { status: 404 });
    }
    return NextResponse.json(row);
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Failed to load cheque' },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const claims = await requireLiveSession(request);
    if (!claims || !claims.organizationId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }
    if (!canReadAccounting(claims)) {
      return NextResponse.json({ message: 'Forbidden' }, { status: 403 });
    }
    const orgId = claims.organizationId;

    const body = (await request.json().catch(() => ({}))) as {
      kind?: 'invoice' | 'cheque';
      id?: string;
      note?: string;
      attachments?: unknown;
    };

    const kind = body.kind;
    const id = body.id?.trim();
    const note = body.note?.trim() || null;
    const attachments = await storeNoteAttachments(claims, parseNoteAttachments(body.attachments));

    if (!id || (kind !== 'invoice' && kind !== 'cheque')) {
      return NextResponse.json({ message: 'Invalid approval payload' }, { status: 400 });
    }

    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    const result = await withinViewerTenant(claims, async (tx) => {
      if (kind === 'cheque') {
        const [existing] = await tx
          .select({
            id: cheques.id,
            leaseId: cheques.leaseId,
            chequeNumber: cheques.chequeNumber,
            dueOn: cheques.dueOn,
            amountMinor: cheques.amountMinor,
            purpose: cheques.purpose,
            reviewNotes: cheques.reviewNotes,
            attachmentMediaId: cheques.attachmentMediaId,
          })
          .from(cheques)
          .where(and(eq(cheques.id, id), eq(cheques.organizationId, orgId)))
          .limit(1);

        if (!existing) {
          return { status: 404 as const, payload: { message: 'Cheque not found' } };
        }
        if (!(await chequeHasMatchImage(tx, orgId, existing))) {
          return {
            status: 400 as const,
            payload: { message: 'Cheque image must be uploaded by tenant before approval' },
          };
        }

        const mergedNotes = [existing.reviewNotes, note].filter(Boolean).join(' · ') || null;
        await tx
          .update(cheques)
          .set({
            reviewStatus: 'in_hand',
            receivedOn: today,
            reviewedByUserId: claims.sub,
            reviewedAt: now,
            reviewNotes: mergedNotes,
            updatedAt: now,
          })
          .where(and(eq(cheques.id, id), eq(cheques.organizationId, orgId)));

        await recordCollectionEvent(tx, claims, {
          resourceType: 'cheque',
          resourceId: id,
          eventType: 'collection.received',
          note,
          toStatus: 'in_hand',
          metadata: attachments.length ? { attachments } : {},
        });
        await markChequeMatchMatched(tx, orgId, existing);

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
        .where(and(eq(invoices.id, id), eq(invoices.organizationId, orgId)))
        .limit(1);

      if (!inv) {
        return { status: 404 as const, payload: { message: 'Invoice not found' } };
      }

      const remaining = BigInt(inv.totalMinor || 0) - BigInt(inv.paidMinor || 0);
      let paymentId: string | null = null;
      if (remaining > 0n) {
        const [payment] = await tx
          .insert(payments)
          .values({
            organizationId: orgId,
            invoiceId: inv.id,
            amountMinor: remaining,
            currency: inv.currency,
            minorUnit: inv.minorUnit ?? 3,
            provider: 'manual',
            providerReference: `ACC-${inv.invoiceNumber}-${Date.now()}`,
            method: 'bank_transfer',
            status: 'succeeded',
            receivedAt: now,
          })
          .returning({ id: payments.id });
        paymentId = payment?.id ?? null;
        await tx
          .update(invoices)
          .set({
            paidMinor: inv.totalMinor,
            status: 'paid',
            updatedAt: now,
          })
          .where(and(eq(invoices.id, inv.id), eq(invoices.organizationId, orgId)));
      }

      await recordCollectionEvent(tx, claims, {
        resourceType: 'invoice',
        resourceId: inv.id,
        eventType: 'collection.received',
        note,
        toStatus: 'paid',
        metadata: {
          ...(attachments.length ? { attachments } : {}),
          ...(paymentId ? { paymentId } : {}),
        },
      });

      return { status: 200 as const, payload: { ok: true, kind: 'invoice', id, status: 'paid' } };
    });

    if (kind === 'invoice' && result.status === 200) {
      await syncOperationalGl(claims).catch(() => undefined);
    }

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Approval failed' },
      { status: 500 },
    );
  }
}
