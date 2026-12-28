import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import { cheques, contracts, leases, units, users, workflowEvents } from '@bhd-r/db';
import { canPostAccounting, canReadAccounting, type GlTx } from '@/lib/accounting-gl-neon';
import {
  readChequeMatchCase,
  type ChequeMatchCase,
  type ChequeMatchHistoryEntry,
} from '@/lib/cheque-match-return';
import { appLink, notifyInTx } from '@/lib/email-notify';
import { withinViewerTenant } from '@/lib/portal-ops-data';
import { NOTE_TRANSLATE_MAX } from '@/lib/note-translation';
import { findRenewalChequePhotoCode } from '@/lib/renewal-cheque-photo';
import { slimRenewalChequeSnapshot } from '@/lib/renewal-cheque-photo-neon';

function fail(code: string): never {
  throw new Error(code);
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && Array.isArray((result as { rows?: T[] }).rows)) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

function canAdminReview(claims: SessionClaims): boolean {
  return hasPermission(claims, 'lease.update') || hasPermission(claims, 'contract.sign');
}

async function actorName(tx: GlTx, userId: string): Promise<string | null> {
  const [row] = await tx
    .select({ displayName: users.displayName })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.displayName?.trim() || null;
}

async function saveChequeMatch(
  tx: GlTx,
  orgId: string,
  contractId: string,
  value: ChequeMatchCase,
): Promise<void> {
  await tx.execute(sql`
    update contracts
    set
      payload_snapshot = jsonb_set(payload_snapshot, '{chequeMatch}', ${JSON.stringify(value)}::jsonb, true),
      updated_at = now()
    where id = ${contractId}::uuid
      and organization_id = ${orgId}::uuid
  `);
}

async function loadContractCase(tx: GlTx, orgId: string, contractId: string) {
  const [contract] = await tx
    .select({
      id: contracts.id,
      status: contracts.status,
      reference: contracts.reference,
      unitId: contracts.unitId,
      ownerPartyId: contracts.ownerPartyId,
      tenantPartyId: contracts.tenantPartyId,
      kind: contracts.kind,
      payloadSnapshot: sql<unknown>`jsonb_build_object('chequeMatch', ${contracts.payloadSnapshot}->'chequeMatch', 'electronicDocumentation', ${contracts.payloadSnapshot}->'electronicDocumentation')`,
    })
    .from(contracts)
    .where(and(eq(contracts.id, contractId), eq(contracts.organizationId, orgId), eq(contracts.kind, 'renewal')))
    .limit(1);
  return contract ?? null;
}

export async function returnChequeMatchToAdmin(
  claims: SessionClaims,
  chequeId: string,
  note: string,
): Promise<ChequeMatchCase> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!canReadAccounting(claims) || !canPostAccounting(claims)) fail('forbidden');
  const reason = note.trim().slice(0, NOTE_TRANSLATE_MAX);
  if (reason.length < 3) fail('reason_required');

  return withinViewerTenant(claims, async (tx) => {
    const [cheque] = await tx
      .select({
        id: cheques.id,
        leaseId: cheques.leaseId,
        chequeNumber: cheques.chequeNumber,
        dueOn: cheques.dueOn,
        amountMinor: cheques.amountMinor,
        purpose: cheques.purpose,
        reviewStatus: cheques.reviewStatus,
      })
      .from(cheques)
      .where(and(eq(cheques.id, chequeId), eq(cheques.organizationId, orgId)))
      .limit(1);
    if (!cheque?.leaseId) fail('not_found');
    if (cheque.reviewStatus !== 'pending') fail('renewal_not_deliverable');

    const [lease] = await tx
      .select({
        contractId: leases.renewalPendingContractId,
        tenantPartyId: leases.tenantPartyId,
      })
      .from(leases)
      .where(and(eq(leases.id, cheque.leaseId), eq(leases.organizationId, orgId)))
      .limit(1);
    if (!lease?.contractId) fail('not_found');

    const contract = await loadContractCase(tx, orgId, lease.contractId);
    if (!contract || contract.status !== 'signed') fail('renewal_not_deliverable');
    const documentation = (contract.payloadSnapshot as { electronicDocumentation?: { docsPendingAdminReview?: boolean } } | null)
      ?.electronicDocumentation;
    if (documentation?.docsPendingAdminReview === true) fail('renewal_not_deliverable');

    const snapshot = await slimRenewalChequeSnapshot(tx, orgId, contract.id);
    const photoCode = findRenewalChequePhotoCode(snapshot, {
      dueOn: String(cheque.dueOn).slice(0, 10),
      amountMinor: cheque.amountMinor.toString(),
      chequeNumber: cheque.chequeNumber,
      purpose: cheque.purpose,
    });
    const previous = readChequeMatchCase(contract.payloadSnapshot);
    if (previous?.status === 'returned_to_admin') fail('renewal_not_deliverable');
    const nowIso = new Date().toISOString();
    const name = await actorName(tx, claims.sub);
    const history: ChequeMatchHistoryEntry[] = [
      ...(previous?.history ?? []),
      { at: nowIso, by: 'accountant', action: 'return_to_admin', note: reason, actorName: name },
    ];
    const next: ChequeMatchCase = {
      status: 'returned_to_admin',
      chequeId: cheque.id,
      chequeNumber: cheque.chequeNumber,
      photoCode,
      accountantNote: reason,
      accountantName: name,
      accountantAt: nowIso,
      adminNote: previous?.adminNote ?? null,
      adminName: previous?.adminName ?? null,
      adminAt: previous?.adminAt ?? null,
      tenantNote: null,
      history,
    };
    await saveChequeMatch(tx, orgId, contract.id, next);
    await tx
      .update(cheques)
      .set({
        reviewNotes: reason,
        updatedAt: new Date(),
      })
      .where(and(eq(cheques.id, cheque.id), eq(cheques.organizationId, orgId)));
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: contract.id,
      eventType: 'contract.renewal_cheque_returned_to_admin',
      fromStatus: contract.status,
      toStatus: contract.status,
      note: reason,
      metadata: { chequeId: cheque.id, chequeNumber: cheque.chequeNumber, note: reason },
    });

    const unit = contract.unitId
      ? await tx.query.units.findFirst({
          where: and(eq(units.id, contract.unitId), eq(units.organizationId, orgId)),
        })
      : null;
    const reference = contract.reference ?? contract.id.slice(0, 8).toUpperCase();
    await notifyInTx(tx, {
      orgId,
      aggregateType: 'contract',
      aggregateId: contract.id,
      audience: {
        parties: [contract.ownerPartyId],
        managersOf: { orgId, propertyId: unit?.propertyId ?? null },
      },
      content: () => ({templateId: 'cheque-match-return-neon-1',
        tone: 'contract',
        subject: `↩️ المحاسب أعاد شيك التجديد ${reference}`,
        title: 'شيك معاد من المحاسب',
        intro: `أعاد المحاسب الشيك ${cheque.chequeNumber} إلى الإدارة. الملاحظة: ${reason}`,
        cta: { label: 'مراجعة ملاحظة المحاسب', url: appLink(`/ar/owner/contracts/${contract.id}`) },
      }),
    });
    return next;
  });
}

export async function reviewReturnedChequeMatch(
  claims: SessionClaims,
  contractId: string,
  input: { action: 'return_to_accountant' | 'return_to_tenant'; note: string },
): Promise<ChequeMatchCase> {
  const orgId = claims.organizationId ?? fail('organization_required');
  if (!canAdminReview(claims)) fail('forbidden');
  const reason = input.note.trim().slice(0, NOTE_TRANSLATE_MAX);
  if (reason.length < 3) fail('reason_required');

  return withinViewerTenant(claims, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${contractId}, 64))`);
    const contract = await loadContractCase(tx, orgId, contractId);
    if (!contract || contract.status !== 'signed') fail('contract_not_found');
    const current = readChequeMatchCase(contract.payloadSnapshot);
    if (!current || current.status !== 'returned_to_admin') fail('renewal_not_deliverable');

    const nowIso = new Date().toISOString();
    const name = await actorName(tx, claims.sub);
    const history: ChequeMatchHistoryEntry[] = [
      ...current.history,
      {
        at: nowIso,
        by: 'admin',
        action: input.action,
        note: reason,
        actorName: name,
      },
    ];

    if (input.action === 'return_to_accountant') {
      const next: ChequeMatchCase = {
        ...current,
        status: 'returned_to_accountant',
        adminNote: reason,
        adminName: name,
        adminAt: nowIso,
        tenantNote: null,
        history,
      };
      await saveChequeMatch(tx, orgId, contract.id, next);
      await tx.insert(workflowEvents).values({
        organizationId: orgId,
        actorUserId: claims.sub,
        resourceType: 'contract',
        resourceId: contract.id,
        eventType: 'contract.renewal_cheque_returned_to_accountant',
        fromStatus: contract.status,
        toStatus: contract.status,
        note: reason,
        metadata: { chequeId: current.chequeId, note: reason },
      });
      await notifyInTx(tx, {
        orgId,
        aggregateType: 'contract',
        aggregateId: contract.id,
        audience: { rolesOf: { orgId, roles: ['finance_manager'] } },
        content: () => ({templateId: 'cheque-match-return-neon-2',
          tone: 'contract',
          subject: `↩️ الإدارة أعادت شيك التجديد للمحاسب`,
          title: 'الشيك عاد إلى المحاسب',
          intro: `راجعت الإدارة الشيك ${current.chequeNumber} وأعادته للمطابقة. الملاحظة: ${reason}`,
          cta: { label: 'فتح المحاسبة', url: appLink('/ar/owner/accounting') },
        }),
      });
      return next;
    }

    const photoCode = current.photoCode;
    if (!photoCode) fail('not_found');
    await tx.execute(sql`
      update contracts
      set
        payload_snapshot = jsonb_set(
          jsonb_set(
            jsonb_set(
              payload_snapshot,
              '{renewalDocuments}',
              coalesce(
                (
                  select jsonb_agg(
                    case
                      when lower(doc.value->>'code') = ${photoCode}
                        then doc.value || ${JSON.stringify({
                          adminApprovedAt: null,
                          adminApprovedByUserId: null,
                          adminApprovedByName: null,
                          adminRejectedAt: nowIso,
                          adminRejectedByUserId: claims.sub,
                          adminRejectedByName: name,
                          adminRejectNote: reason,
                        })}::jsonb
                      else doc.value
                    end
                    order by doc.ordinality
                  )
                  from jsonb_array_elements(coalesce(payload_snapshot->'renewalDocuments', '[]'::jsonb))
                    with ordinality as doc(value, ordinality)
                ),
                '[]'::jsonb
              ),
              true
            ),
            '{electronicDocumentation,docsPendingAdminReview}',
            'true'::jsonb,
            true
          ),
          '{approval,docsPendingAdminReview}',
          'true'::jsonb,
          true
        ),
        updated_at = now()
      where id = ${contract.id}::uuid
        and organization_id = ${orgId}::uuid
    `);

    const next: ChequeMatchCase = {
      ...current,
      status: 'returned_to_tenant',
      adminNote: reason,
      adminName: name,
      adminAt: nowIso,
      tenantNote: reason,
      history,
    };
    await saveChequeMatch(tx, orgId, contract.id, next);
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: contract.id,
      eventType: 'contract.renewal_cheque_returned_to_tenant',
      fromStatus: contract.status,
      toStatus: contract.status,
      note: reason,
      metadata: { chequeId: current.chequeId, code: photoCode, note: reason },
    });
    const reference = contract.reference ?? contract.id.slice(0, 8).toUpperCase();
    await notifyInTx(tx, {
      orgId,
      aggregateType: 'contract',
      aggregateId: contract.id,
      audience: { parties: [contract.tenantPartyId] },
      content: () => ({templateId: 'cheque-match-return-neon-3',
        tone: 'contract',
        subject: `📎 مطلوب تصحيح صورة الشيك · ${reference}`,
        title: 'أعد رفع صورة الشيك',
        intro: `طلبت الإدارة تصحيح صورة الشيك ${current.chequeNumber}. الملاحظة: ${reason}`,
        cta: { label: 'إعادة رفع صورة الشيك', url: appLink(`/ar/tenant/contracts/${contract.id}`) },
      }),
    });
    return next;
  });
}

/** After a successful match, close the return case when it refers to this cheque. */
export async function markChequeMatchMatched(
  tx: GlTx,
  orgId: string,
  cheque: { id: string; leaseId: string | null },
): Promise<void> {
  if (!cheque.leaseId) return;
  const [lease] = await tx
    .select({ contractId: leases.renewalPendingContractId })
    .from(leases)
    .where(and(eq(leases.id, cheque.leaseId), eq(leases.organizationId, orgId)))
    .limit(1);
  if (!lease?.contractId) return;
  const contract = await loadContractCase(tx, orgId, lease.contractId);
  const current = readChequeMatchCase(contract?.payloadSnapshot);
  if (!current || current.chequeId !== cheque.id || current.status === 'matched') return;
  await saveChequeMatch(tx, orgId, lease.contractId, { ...current, status: 'matched' });
}
