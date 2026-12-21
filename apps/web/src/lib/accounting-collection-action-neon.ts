import 'server-only';

import { and, eq } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import { cheques, invoices } from '@bhd-r/db';
import {
  appendCollectionNote,
  isCollectionAction,
  isIsoDate,
  type CollectionAction,
  type CollectionKind,
} from '@/lib/accounting-collection-action';
import { canManageAccounting, canPostAccounting, fail } from '@/lib/accounting-gl-neon';
import { applyChequeOperationInTx } from '@/lib/accounting-ops-neon';
import type { NoteAttachmentView } from '@/lib/collection-event';
import { recordCollectionEvent } from '@/lib/collection-event-neon';
import { muscatToday } from '@/lib/contract-list-facets';
import { withinViewerTenant } from '@/lib/portal-ops-data';

const OPEN_INVOICE = new Set(['issued', 'partially_paid', 'overdue']);
const UUID = /^[0-9a-f-]{36}$/i;

export async function applyCollectionAction(
  claims: SessionClaims,
  input: {
    kind: CollectionKind;
    id: string;
    action: string;
    dueOn?: string;
    note?: string;
    attachments?: NoteAttachmentView[];
  },
): Promise<{
  ok: true;
  kind: CollectionKind;
  id: string;
  dueOn?: string;
  status?: string;
  notes?: string;
}> {
  if ((!canManageAccounting(claims) && !canPostAccounting(claims)) || !claims.organizationId) {
    fail('forbidden');
  }
  if (!UUID.test(input.id) || (input.kind !== 'invoice' && input.kind !== 'cheque')) {
    fail('invalid_input');
  }
  if (!isCollectionAction(input.action)) fail('invalid_input');
  const action: CollectionAction = input.action;
  const note = input.note?.trim() || null;
  const dueOn = input.dueOn?.trim() || '';
  if (action === 'postpone' && !isIsoDate(dueOn)) fail('invalid_date');
  if (dueOn && !isIsoDate(dueOn)) fail('invalid_date');

  if (input.kind === 'cheque') {
    if (action === 'postpone') {
      return withinViewerTenant(claims, async (tx) => {
        const result = await applyChequeOperationInTx(tx, claims, input.id, 'postpone', {
          dueOn,
          ...(note ? { notes: note } : {}),
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
        });
        const [row] = await tx
          .select({ reviewNotes: cheques.reviewNotes })
          .from(cheques)
          .where(and(eq(cheques.id, input.id), eq(cheques.organizationId, claims.organizationId!)))
          .limit(1);
        return {
          ok: true as const,
          kind: 'cheque' as const,
          id: input.id,
          dueOn,
          status: result.status,
          ...(row?.reviewNotes ? { notes: row.reviewNotes } : {}),
        };
      });
    }
    return withinViewerTenant(claims, async (tx) => {
      const [row] = await tx
        .select({
          id: cheques.id,
          reviewStatus: cheques.reviewStatus,
          reviewNotes: cheques.reviewNotes,
          dueOn: cheques.dueOn,
        })
        .from(cheques)
        .where(and(eq(cheques.id, input.id), eq(cheques.organizationId, claims.organizationId!)))
        .limit(1);
      if (!row) fail('not_found');
      if (row.reviewStatus === 'cancelled' || row.reviewStatus === 'cleared') fail('invalid_input');
      const reviewNotes = appendCollectionNote(
        row.reviewNotes,
        action,
        'cheque',
        note,
        action === 'follow_up' ? dueOn || null : null,
      );
      await tx
        .update(cheques)
        .set({ reviewNotes, updatedAt: new Date() })
        .where(and(eq(cheques.id, row.id), eq(cheques.organizationId, claims.organizationId!)));
      await recordCollectionEvent(tx, claims, {
        resourceType: 'cheque',
        resourceId: row.id,
        eventType: action === 'follow_up' ? 'collection.follow_up' : 'collection.not_received',
        note: note,
        fromStatus: row.reviewStatus,
        toStatus: row.reviewStatus,
        metadata: {
          ...(dueOn ? { dueOn } : {}),
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
        },
      });
      return {
        ok: true as const,
        kind: 'cheque' as const,
        id: row.id,
        dueOn: String(row.dueOn),
        status: row.reviewStatus,
        notes: reviewNotes,
      };
    });
  }

  return withinViewerTenant(claims, async (tx) => {
    const [row] = await tx
      .select({
        id: invoices.id,
        status: invoices.status,
        dueOn: invoices.dueOn,
        notes: invoices.notes,
      })
      .from(invoices)
      .where(and(eq(invoices.id, input.id), eq(invoices.organizationId, claims.organizationId!)))
      .limit(1);
    if (!row) fail('not_found');
    if (!OPEN_INVOICE.has(row.status)) fail('invalid_input');
    const nextDue = action === 'postpone' ? dueOn : String(row.dueOn);
    const notes = appendCollectionNote(
      row.notes,
      action,
      'invoice',
      note,
      action === 'postpone' || action === 'follow_up' ? dueOn || null : null,
    );
    const today = muscatToday();
    const nextStatus =
      action === 'postpone' && row.status === 'overdue' && nextDue >= today ? 'issued' : row.status;
    await tx
      .update(invoices)
      .set({
        notes,
        dueOn: nextDue,
        status: nextStatus,
        updatedAt: new Date(),
      })
      .where(and(eq(invoices.id, row.id), eq(invoices.organizationId, claims.organizationId!)));
    await recordCollectionEvent(tx, claims, {
      resourceType: 'invoice',
      resourceId: row.id,
      eventType:
        action === 'postpone'
          ? 'collection.postpone'
          : action === 'follow_up'
            ? 'collection.follow_up'
            : 'collection.not_received',
      note,
      fromStatus: row.status,
      toStatus: nextStatus,
      metadata: {
        dueOn: nextDue,
        ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      },
    });
    return {
      ok: true as const,
      kind: 'invoice' as const,
      id: row.id,
      dueOn: nextDue,
      status: nextStatus,
      notes,
    };
  });
}
