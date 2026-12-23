import 'server-only';
import { and, eq, sql } from 'drizzle-orm';
import { cheques, leases } from '@bhd-r/db';
import type { GlTx } from '@/lib/accounting-gl-neon';
import {
  findRenewalChequePhotoCode,
  renewalChequePhotoUpload,
} from '@/lib/renewal-cheque-photo';
import { readPrivateObject } from '@/lib/upload-property-media-neon';

export type ChequeMatchPhoto = {
  imageUrl: string;
  contentType: string;
  fileName: string;
  bytes?: Buffer;
};

type SlimSnapshot = {
  cheques?: unknown;
  chequeInstructions?: unknown;
  renewalDocuments?: unknown;
};

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && Array.isArray((result as { rows?: T[] }).rows)) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

function imageUrlFor(chequeId: string): string {
  return `/api/owner/accounting/quick-approve?chequeId=${encodeURIComponent(chequeId)}&view=image`;
}

async function renewalContractIdForCheque(
  tx: GlTx,
  orgId: string,
  leaseId: string | null,
): Promise<string | null> {
  if (!leaseId) return null;
  const [lease] = await tx
    .select({ contractId: leases.renewalPendingContractId })
    .from(leases)
    .where(and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)))
    .limit(1);
  return lease?.contractId ?? null;
}

/** Cheque list and photo flags only — the stored files stay out of this read. */
export async function slimRenewalChequeSnapshot(
  tx: GlTx,
  orgId: string,
  contractId: string,
): Promise<SlimSnapshot | null> {
  const result = await tx.execute(sql`
    select
      payload_snapshot->'cheques' as cheques,
      payload_snapshot->'chequeInstructions' as "chequeInstructions",
      (
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'code', doc.value->>'code',
              'fileName', doc.value->>'fileName',
              'contentType', doc.value->>'contentType',
              'objectKey', doc.value->>'objectKey',
              'adminRejectedAt', doc.value->>'adminRejectedAt',
              'hasFile',
                coalesce(doc.value->>'objectKey', '') <> ''
                or coalesce(doc.value->>'note', '') like 'data:%'
            )
            order by doc.ordinality
          ),
          '[]'::jsonb
        )
        from jsonb_array_elements(coalesce(payload_snapshot->'renewalDocuments', '[]'::jsonb))
          with ordinality as doc(value, ordinality)
      ) as "renewalDocuments"
    from contracts
    where id = ${contractId}::uuid
      and organization_id = ${orgId}::uuid
    limit 1
  `);
  return rowsOf<SlimSnapshot>(result)[0] ?? null;
}

async function renewalDocumentFile(
  tx: GlTx,
  orgId: string,
  contractId: string,
  code: string,
): Promise<{
  fileName: string | null;
  contentType: string | null;
  objectKey: string | null;
  note: string | null;
} | null> {
  const result = await tx.execute(sql`
    select
      doc.value->>'fileName' as "fileName",
      doc.value->>'contentType' as "contentType",
      doc.value->>'objectKey' as "objectKey",
      doc.value->>'note' as note
    from contracts c,
      jsonb_array_elements(coalesce(c.payload_snapshot->'renewalDocuments', '[]'::jsonb)) as doc(value)
    where c.id = ${contractId}::uuid
      and c.organization_id = ${orgId}::uuid
      and lower(doc.value->>'code') = ${code}
    limit 1
  `);
  return rowsOf<{
    fileName: string | null;
    contentType: string | null;
    objectKey: string | null;
    note: string | null;
  }>(result)[0] ?? null;
}

/** One renewal file, without loading the rest of the contract snapshot. */
export async function loadRenewalDocumentBytes(
  tx: GlTx,
  orgId: string,
  contractId: string,
  code: string,
): Promise<ChequeMatchPhoto | null> {
  const normalized = code.trim().toLowerCase();
  if (!/^[a-z0-9_]{2,40}$/.test(normalized)) return null;
  const file = await renewalDocumentFile(tx, orgId, contractId, normalized);
  if (!file) return null;
  const contentType = file.contentType?.trim() || 'image/jpeg';
  const fileName = file.fileName?.trim() || `${normalized}.jpg`;
  if (file.objectKey) {
    const bytes = await readPrivateObject(file.objectKey);
    if (!bytes) return null;
    return { imageUrl: '', contentType, fileName, bytes };
  }
  const note = typeof file.note === 'string' ? file.note : '';
  const match = note.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return {
    imageUrl: '',
    contentType: match[1] || contentType,
    fileName,
    bytes: Buffer.from(match[2]!, 'base64'),
  };
}

export async function chequeHasMatchImage(
  tx: GlTx,
  orgId: string,
  cheque: {
    id: string;
    leaseId: string | null;
    dueOn: string;
    amountMinor: bigint | string;
    chequeNumber: string;
    purpose: string | null;
    attachmentMediaId: string | null;
  },
): Promise<boolean> {
  if (cheque.attachmentMediaId) return true;
  const contractId = await renewalContractIdForCheque(tx, orgId, cheque.leaseId);
  if (!contractId) return false;
  const snapshot = await slimRenewalChequeSnapshot(tx, orgId, contractId);
  return Boolean(
    findRenewalChequePhotoCode(snapshot, {
      dueOn: String(cheque.dueOn).slice(0, 10),
      amountMinor: cheque.amountMinor.toString(),
      chequeNumber: cheque.chequeNumber,
      purpose: cheque.purpose,
    }),
  );
}

export async function loadChequeMatchPhoto(
  tx: GlTx,
  orgId: string,
  chequeId: string,
  options?: { withBytes?: boolean },
): Promise<ChequeMatchPhoto | null> {
  const [cheque] = await tx
    .select({
      id: cheques.id,
      leaseId: cheques.leaseId,
      dueOn: cheques.dueOn,
      amountMinor: cheques.amountMinor,
      chequeNumber: cheques.chequeNumber,
      purpose: cheques.purpose,
      attachmentMediaId: cheques.attachmentMediaId,
    })
    .from(cheques)
    .where(and(eq(cheques.id, chequeId), eq(cheques.organizationId, orgId)))
    .limit(1);
  if (!cheque) return null;

  if (cheque.attachmentMediaId) {
    return {
      imageUrl: `/api/media/${encodeURIComponent(cheque.attachmentMediaId)}`,
      contentType: 'image/*',
      fileName: cheque.chequeNumber,
    };
  }

  const contractId = await renewalContractIdForCheque(tx, orgId, cheque.leaseId);
  if (!contractId) return null;
  const snapshot = await slimRenewalChequeSnapshot(tx, orgId, contractId);
  const code = findRenewalChequePhotoCode(snapshot, {
    dueOn: String(cheque.dueOn).slice(0, 10),
    amountMinor: cheque.amountMinor.toString(),
    chequeNumber: cheque.chequeNumber,
    purpose: cheque.purpose,
  });
  if (!code) return null;
  const upload = renewalChequePhotoUpload(snapshot, code);
  if (!upload) return null;

  const contentType = upload.contentType?.trim() || 'image/jpeg';
  const fileName = upload.fileName?.trim() || `${code}.jpg`;
  const photo: ChequeMatchPhoto = {
    imageUrl: imageUrlFor(cheque.id),
    contentType,
    fileName,
  };
  if (!options?.withBytes) return photo;

  const file = await renewalDocumentFile(tx, orgId, contractId, code);
  if (!file) return null;
  if (file.objectKey) {
    const bytes = await readPrivateObject(file.objectKey);
    if (!bytes) return null;
    return { ...photo, contentType: file.contentType?.trim() || contentType, bytes };
  }
  const note = typeof file.note === 'string' ? file.note : '';
  const match = note.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return {
    ...photo,
    contentType: match[1] || file.contentType?.trim() || contentType,
    fileName: file.fileName?.trim() || fileName,
    bytes: Buffer.from(match[2]!, 'base64'),
  };
}
