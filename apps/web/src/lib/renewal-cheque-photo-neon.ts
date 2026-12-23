import 'server-only';
import { and, eq } from 'drizzle-orm';
import { cheques, contracts, leases } from '@bhd-r/db';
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

function imageUrlFor(chequeId: string): string {
  return `/api/owner/accounting/quick-approve?chequeId=${encodeURIComponent(chequeId)}&view=image`;
}

async function renewalSnapshotForCheque(
  tx: GlTx,
  orgId: string,
  leaseId: string | null,
): Promise<unknown> {
  if (!leaseId) return null;
  const [lease] = await tx
    .select({ contractId: leases.renewalPendingContractId })
    .from(leases)
    .where(and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)))
    .limit(1);
  if (!lease?.contractId) return null;
  const [contract] = await tx
    .select({ payloadSnapshot: contracts.payloadSnapshot })
    .from(contracts)
    .where(and(eq(contracts.id, lease.contractId), eq(contracts.organizationId, orgId)))
    .limit(1);
  return contract?.payloadSnapshot ?? null;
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
  const snapshot = await renewalSnapshotForCheque(tx, orgId, cheque.leaseId);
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

  const snapshot = await renewalSnapshotForCheque(tx, orgId, cheque.leaseId);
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

  if (upload.objectKey) {
    const bytes = await readPrivateObject(upload.objectKey);
    if (!bytes) return null;
    return { ...photo, bytes };
  }
  const note = typeof upload.note === 'string' ? upload.note : '';
  const match = note.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return {
    ...photo,
    contentType: match[1] || contentType,
    bytes: Buffer.from(match[2]!, 'base64'),
  };
}
