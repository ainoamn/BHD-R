import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  cheques,
  chequeOperations,
  contracts,
  invoices,
  leases,
  mediaAssets,
  operationalRequests,
  parties,
  payments,
  properties,
  units,
  users,
  workflowEvents,
  workTasks,
  journalEntries,
} from '@bhd-r/db';
import {
  NOTE_ATTACHMENT_MAX_BYTES,
  NOTE_ATTACHMENT_MAX_FILES,
  chequeOperationEventType,
  requestMediaView,
  requestPhotoViews,
  type CollectionLogRecord,
  type NoteAttachmentInput,
  type NoteAttachmentView,
} from '@/lib/collection-event';
import { detectAllowedMime } from '@/lib/upload-property-media-neon';
import type { ReservationActivityRow } from '@/lib/lease-reservation-timeline';
import {
  canManageAccounting,
  canPostAccounting,
  canReadAccounting,
  fail,
} from '@/lib/accounting-gl-neon';
import { journalDocumentNumber } from '@/lib/accounting-document-number';
import { withinViewerTenant } from '@/lib/portal-ops-data';

type Tx = Parameters<Parameters<typeof withinViewerTenant>[1]>[0];

const UUID = /^[0-9a-f-]{36}$/i;

function s3Ready(): boolean {
  return Boolean(
    process.env.S3_ENDPOINT?.trim() &&
    process.env.S3_ACCESS_KEY?.trim() &&
    process.env.S3_SECRET_KEY?.trim() &&
    process.env.S3_BUCKET_PRIVATE?.trim() &&
    !String(process.env.S3_ENDPOINT).includes('example.com'),
  );
}

function getS3(): S3Client {
  return new S3Client({
    region: process.env.S3_REGION?.trim() || 'auto',
    forcePathStyle: true,
    endpoint: process.env.S3_ENDPOINT!,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY!,
      secretAccessKey: process.env.S3_SECRET_KEY!,
    },
  });
}

function extensionFor(mimeType: string): string {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'application/pdf') return 'pdf';
  return 'bin';
}

export function parseNoteAttachments(value: unknown): NoteAttachmentInput[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, NOTE_ATTACHMENT_MAX_FILES).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    const dataBase64 =
      typeof row.dataBase64 === 'string' ? row.dataBase64.replace(/^data:[^;]+;base64,/, '') : '';
    const fileName = typeof row.fileName === 'string' ? row.fileName.trim().slice(0, 180) : 'مرفق';
    if (!dataBase64) return [];
    return [{ fileName: fileName || 'مرفق', dataBase64 }];
  });
}

export async function storeNoteAttachments(
  claims: SessionClaims,
  files: NoteAttachmentInput[],
): Promise<NoteAttachmentView[]> {
  if (!files.length) return [];
  if (
    (!canReadAccounting(claims) && !hasPermission(claims, 'task.create')) ||
    !claims.organizationId
  ) {
    fail('forbidden');
  }
  const stored: NoteAttachmentView[] = [];
  for (const file of files.slice(0, NOTE_ATTACHMENT_MAX_FILES)) {
    const bytes = Buffer.from(file.dataBase64, 'base64');
    if (bytes.byteLength < 1 || bytes.byteLength > NOTE_ATTACHMENT_MAX_BYTES) fail('invalid_file');
    const mimeType = detectAllowedMime(bytes, 'attachment');
    if (!mimeType) fail('invalid_file');
    const objectKey = `org/${claims.organizationId}/collection-notes/${randomUUID()}.${extensionFor(mimeType)}`;
    let storage: 's3' | 'inline' = 'inline';
    if (s3Ready()) {
      try {
        await getS3().send(
          new PutObjectCommand({
            Bucket: process.env.S3_BUCKET_PRIVATE!.trim(),
            Key: objectKey,
            Body: bytes,
            ContentType: mimeType,
            ContentLength: bytes.byteLength,
          }),
        );
        storage = 's3';
      } catch (error) {
        console.error('collection note attachment upload failed', error);
      }
    }
    const assetId = await withinViewerTenant(claims, async (tx) => {
      const rows = await tx
        .insert(mediaAssets)
        .values({
          organizationId: claims.organizationId!,
          uploadedByUserId: claims.sub,
          privateObjectKey: storage === 's3' ? objectKey : `inline/${objectKey}`,
          mimeType,
          byteSize: BigInt(bytes.byteLength),
          sha256: createHash('sha256').update(bytes).digest('hex'),
          processingStatus: 'ready',
          scanStatus: 'clean',
          metadata: {
            purpose: 'collection_note',
            fileName: file.fileName,
            storage,
            ...(storage === 'inline' ? { dataBase64: bytes.toString('base64') } : {}),
          },
        })
        .returning({ id: mediaAssets.id });
      return rows[0]?.id ?? null;
    });
    if (!assetId) fail('invalid_file');
    stored.push({
      id: assetId,
      fileName: file.fileName,
      mimeType,
      url: `/api/owner/media/${assetId}`,
    });
  }
  return stored;
}

export async function recordJournalAttachments(
  claims: SessionClaims,
  journalId: string,
  attachments: NoteAttachmentView[],
): Promise<void> {
  if (!attachments.length) return;
  if (!canManageAccounting(claims) || !claims.organizationId) fail('forbidden');
  if (!UUID.test(journalId)) fail('invalid_input');
  await withinViewerTenant(claims, async (tx) => {
    const [entry] = await tx
      .select({ id: journalEntries.id, status: journalEntries.status })
      .from(journalEntries)
      .where(and(eq(journalEntries.id, journalId), eq(journalEntries.organizationId, claims.organizationId!)))
      .limit(1);
    if (!entry) fail('not_found');
    await tx.insert(workflowEvents).values({
      organizationId: claims.organizationId!,
      actorUserId: claims.sub,
      resourceType: 'journal_entry',
      resourceId: journalId,
      eventType: 'journal.attachments',
      toStatus: entry.status,
      note: attachments.map((file) => file.fileName).join('، ').slice(0, 2000),
      metadata: { attachments },
    });
  });
}

export async function recordChequeAttachments(
  claims: SessionClaims,
  chequeId: string,
  attachments: NoteAttachmentView[],
): Promise<void> {
  if (!attachments.length) return;
  await withinViewerTenant(claims, async (tx) => {
    await recordCollectionEvent(tx, claims, {
      resourceType: 'cheque',
      resourceId: chequeId,
      eventType: 'cheque.attachments',
      note: attachments.map((file) => file.fileName).join('، ').slice(0, 2000),
      metadata: { attachments },
    });
  });
}

async function contractForLease(tx: Tx, orgId: string, leaseId: string | null) {
  if (!leaseId) return { contractId: null as string | null, unitId: null as string | null };
  const [lease] = await tx
    .select({ contractId: leases.contractId, unitId: leases.unitId })
    .from(leases)
    .where(and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)))
    .limit(1);
  return { contractId: lease?.contractId ?? null, unitId: lease?.unitId ?? null };
}

export async function recordCollectionEvent(
  tx: Tx,
  claims: SessionClaims,
  input: {
    resourceType: 'invoice' | 'cheque';
    resourceId: string;
    eventType: string;
    note?: string | null;
    fromStatus?: string | null;
    toStatus?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  const orgId = claims.organizationId!;
  let leaseId: string | null = null;
  let reference = '';
  if (input.resourceType === 'invoice') {
    const [row] = await tx
      .select({ leaseId: invoices.leaseId, reference: invoices.invoiceNumber })
      .from(invoices)
      .where(and(eq(invoices.id, input.resourceId), eq(invoices.organizationId, orgId)))
      .limit(1);
    leaseId = row?.leaseId ?? null;
    reference = row?.reference ?? '';
  } else {
    const [row] = await tx
      .select({ leaseId: cheques.leaseId, reference: cheques.chequeNumber })
      .from(cheques)
      .where(and(eq(cheques.id, input.resourceId), eq(cheques.organizationId, orgId)))
      .limit(1);
    leaseId = row?.leaseId ?? null;
    reference = row?.reference ?? '';
  }
  const links = await contractForLease(tx, orgId, leaseId);
  await tx.insert(workflowEvents).values({
    organizationId: orgId,
    actorUserId: claims.sub,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    eventType: input.eventType,
    fromStatus: input.fromStatus ?? null,
    toStatus: input.toStatus ?? null,
    note: input.note?.slice(0, 2000) ?? null,
    metadata: {
      ...(input.metadata ?? {}),
      leaseId,
      contractId: links.contractId,
      reference,
      subject: input.resourceType === 'invoice' ? `فاتورة ${reference}` : `شيك ${reference}`,
    },
  });
}

function mapEvent(row: {
  id: string;
  occurredAt: Date;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  metadata: unknown;
  actorName: string | null;
}): ReservationActivityRow {
  return {
    id: row.id,
    at: row.occurredAt.toISOString(),
    eventType: row.eventType,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    note: row.note,
    actorName: row.actorName,
    metadata:
      row.metadata && typeof row.metadata === 'object'
        ? (row.metadata as Record<string, unknown>)
        : {},
  };
}

export async function loadCollectionHistory(
  tx: Tx,
  orgId: string,
  scope: { contractId?: string; invoiceId?: string; chequeId?: string },
): Promise<ReservationActivityRow[]> {
  const contractIds = scope.contractId
    ? await tx
        .select({ id: contracts.id, parentContractId: contracts.parentContractId })
        .from(contracts)
        .where(and(eq(contracts.id, scope.contractId), eq(contracts.organizationId, orgId)))
        .limit(1)
        .then((rows) =>
          [scope.contractId, rows[0]?.parentContractId].filter((id): id is string => Boolean(id)),
        )
    : [];
  const leaseRows = contractIds.length
    ? await tx
        .select({ id: leases.id, unitId: leases.unitId, contractId: leases.contractId })
        .from(leases)
        .where(and(eq(leases.organizationId, orgId), inArray(leases.contractId, contractIds)))
    : [];

  const invoiceIds = scope.invoiceId
    ? [scope.invoiceId]
    : leaseRows.length
      ? (
          await tx
            .select({ id: invoices.id })
            .from(invoices)
            .where(
              and(
                eq(invoices.organizationId, orgId),
                inArray(
                  invoices.leaseId,
                  leaseRows.map((row) => row.id),
                ),
              ),
            )
        ).map((row) => row.id)
      : [];
  const chequeIds = scope.chequeId
    ? [scope.chequeId]
    : leaseRows.length
      ? (
          await tx
            .select({ id: cheques.id })
            .from(cheques)
            .where(
              and(
                eq(cheques.organizationId, orgId),
                inArray(
                  cheques.leaseId,
                  leaseRows.map((row) => row.id),
                ),
              ),
            )
        ).map((row) => row.id)
      : [];

  if (scope.invoiceId && !invoiceIds.length) invoiceIds.push(scope.invoiceId);
  if (scope.chequeId && !chequeIds.length) chequeIds.push(scope.chequeId);

  const resourceFilters = [
    invoiceIds.length
      ? and(
          eq(workflowEvents.resourceType, 'invoice'),
          inArray(workflowEvents.resourceId, invoiceIds),
        )
      : null,
    chequeIds.length
      ? and(
          eq(workflowEvents.resourceType, 'cheque'),
          inArray(workflowEvents.resourceId, chequeIds),
        )
      : null,
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));

  const eventRows = resourceFilters.length
    ? await tx
        .select({
          id: workflowEvents.id,
          occurredAt: workflowEvents.occurredAt,
          eventType: workflowEvents.eventType,
          fromStatus: workflowEvents.fromStatus,
          toStatus: workflowEvents.toStatus,
          note: workflowEvents.note,
          metadata: workflowEvents.metadata,
          actorName: users.displayName,
          resourceId: workflowEvents.resourceId,
        })
        .from(workflowEvents)
        .leftJoin(users, eq(users.id, workflowEvents.actorUserId))
        .where(and(eq(workflowEvents.organizationId, orgId), or(...resourceFilters)))
        .orderBy(asc(workflowEvents.occurredAt))
        .limit(300)
    : [];

  const coveredOps = new Set(
    eventRows.flatMap((row) => {
      const meta =
        row.metadata && typeof row.metadata === 'object'
          ? (row.metadata as Record<string, unknown>)
          : {};
      return typeof meta.operationId === 'string' ? [meta.operationId] : [];
    }),
  );

  const opRows = chequeIds.length
    ? await tx
        .select({
          id: chequeOperations.id,
          operation: chequeOperations.operation,
          fromStatus: chequeOperations.fromStatus,
          toStatus: chequeOperations.toStatus,
          notes: chequeOperations.notes,
          bounceReason: chequeOperations.bounceReason,
          createdAt: chequeOperations.createdAt,
          actorName: users.displayName,
          chequeNumber: cheques.chequeNumber,
          chequeId: chequeOperations.chequeId,
        })
        .from(chequeOperations)
        .innerJoin(cheques, eq(cheques.id, chequeOperations.chequeId))
        .leftJoin(users, eq(users.id, chequeOperations.actorUserId))
        .where(
          and(
            eq(chequeOperations.organizationId, orgId),
            inArray(chequeOperations.chequeId, chequeIds),
          ),
        )
        .orderBy(asc(chequeOperations.createdAt))
        .limit(300)
    : [];

  const chequeTrailRows = chequeIds.length
    ? await tx
        .select({
          id: cheques.id,
          chequeNumber: cheques.chequeNumber,
          reviewStatus: cheques.reviewStatus,
          reviewNotes: cheques.reviewNotes,
          receivedOn: cheques.receivedOn,
          reviewedAt: cheques.reviewedAt,
          actorName: users.displayName,
        })
        .from(cheques)
        .leftJoin(users, eq(users.id, cheques.reviewedByUserId))
        .where(and(eq(cheques.organizationId, orgId), inArray(cheques.id, chequeIds)))
    : [];

  const paymentRows = invoiceIds.length
    ? await tx
        .select({
          id: payments.id,
          invoiceId: payments.invoiceId,
          amountMinor: payments.amountMinor,
          currency: payments.currency,
          method: payments.method,
          receivedAt: payments.receivedAt,
          invoiceNumber: invoices.invoiceNumber,
        })
        .from(payments)
        .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
        .where(and(eq(payments.organizationId, orgId), inArray(payments.invoiceId, invoiceIds)))
        .orderBy(asc(payments.receivedAt))
        .limit(200)
    : [];

  const relatedIds = [...invoiceIds, ...chequeIds];
  const taskRows = relatedIds.length
    ? await tx
        .select({
          id: workTasks.id,
          reference: workTasks.reference,
          title: workTasks.title,
          status: workTasks.status,
          createdAt: workTasks.createdAt,
          relatedType: workTasks.relatedType,
          relatedId: workTasks.relatedId,
          actorName: users.displayName,
        })
        .from(workTasks)
        .leftJoin(users, eq(users.id, workTasks.createdByUserId))
        .where(and(eq(workTasks.organizationId, orgId), inArray(workTasks.relatedId, relatedIds)))
        .orderBy(desc(workTasks.createdAt))
        .limit(120)
    : [];

  const unitIds = [...new Set(leaseRows.map((row) => row.unitId).filter(Boolean))];
  const requestFilter =
    scope.contractId && unitIds.length
      ? inArray(operationalRequests.unitId, unitIds)
      : scope.chequeId
        ? sql`${operationalRequests.metadata}->>'chequeId' = ${scope.chequeId}`
        : null;
  const requestRows = requestFilter
    ? await tx
        .select({
          id: operationalRequests.id,
          reference: operationalRequests.reference,
          subject: operationalRequests.subject,
          type: operationalRequests.type,
          status: operationalRequests.status,
          description: operationalRequests.description,
          createdAt: operationalRequests.createdAt,
          metadata: operationalRequests.metadata,
          requesterPartyId: operationalRequests.requesterPartyId,
        })
        .from(operationalRequests)
        .where(and(eq(operationalRequests.organizationId, orgId), requestFilter))
        .orderBy(asc(operationalRequests.createdAt))
        .limit(80)
    : [];
  const requestIds = requestRows.map((row) => row.id);
  const requestById = new Map(requestRows.map((row) => [row.id, row]));
  const requesterIds = [
    ...new Set(
      requestRows.map((row) => row.requesterPartyId).filter((id): id is string => Boolean(id)),
    ),
  ];
  const requesterNames = requesterIds.length
    ? new Map(
        (
          await tx
            .select({ id: parties.id, name: parties.displayName })
            .from(parties)
            .where(inArray(parties.id, requesterIds))
        ).map((row) => [row.id, row.name]),
      )
    : new Map<string, string>();
  const requestEventRows = requestIds.length
    ? await tx
        .select({
          id: workflowEvents.id,
          occurredAt: workflowEvents.occurredAt,
          eventType: workflowEvents.eventType,
          fromStatus: workflowEvents.fromStatus,
          toStatus: workflowEvents.toStatus,
          note: workflowEvents.note,
          metadata: workflowEvents.metadata,
          actorName: users.displayName,
          resourceId: workflowEvents.resourceId,
        })
        .from(workflowEvents)
        .leftJoin(users, eq(users.id, workflowEvents.actorUserId))
        .where(
          and(
            eq(workflowEvents.organizationId, orgId),
            eq(workflowEvents.resourceType, 'operational_request'),
            inArray(workflowEvents.resourceId, requestIds),
          ),
        )
        .orderBy(asc(workflowEvents.occurredAt))
        .limit(300)
    : [];
  const requestsWithCreated = new Set(
    requestEventRows
      .filter((row) => row.eventType === 'tenant_request.created')
      .map((row) => row.resourceId),
  );

  const coveredPayments = new Set(
    eventRows.flatMap((row) => {
      const meta =
        row.metadata && typeof row.metadata === 'object'
          ? (row.metadata as Record<string, unknown>)
          : {};
      return row.eventType === 'collection.received' || row.eventType === 'payment.received'
        ? [typeof meta.paymentId === 'string' ? meta.paymentId : row.id]
        : [];
    }),
  );

  const rows: ReservationActivityRow[] = [
    ...eventRows.map(mapEvent),
    ...opRows
      .filter((row) => !coveredOps.has(row.id))
      .map((row) => ({
        id: `cheque-op-${row.id}`,
        at: row.createdAt.toISOString(),
        eventType: chequeOperationEventType(row.operation),
        fromStatus: row.fromStatus,
        toStatus: row.toStatus,
        note: [row.notes, row.bounceReason].filter(Boolean).join(' · ') || null,
        actorName: row.actorName,
        metadata: { subject: `شيك ${row.chequeNumber}`, operationId: row.id },
      })),
    ...chequeTrailRows.flatMap((row) => {
      const received =
        eventRows.some(
          (event) =>
            event.resourceId === row.id &&
            (event.eventType === 'cheque.receive' || event.eventType === 'collection.received'),
        ) || opRows.some((op) => op.chequeId === row.id && op.operation === 'receive');
      const approved = eventRows.some(
        (event) => event.resourceId === row.id && event.eventType === 'collection.received',
      );
      const receivedAt = row.receivedOn
        ? new Date(`${String(row.receivedOn).slice(0, 10)}T12:00:00+04:00`).toISOString()
        : (row.reviewedAt?.toISOString() ?? null);
      const trail: ReservationActivityRow[] = [];
      if (!received && receivedAt && row.reviewStatus !== 'pending') {
        trail.push({
          id: `cheque-received-${row.id}`,
          at: receivedAt,
          eventType: 'cheque.receive',
          fromStatus: 'pending',
          toStatus: 'in_hand',
          note: row.reviewNotes,
          actorName: row.actorName,
          metadata: { subject: `شيك ${row.chequeNumber}` },
        });
      }
      if (!approved && row.reviewedAt) {
        trail.push({
          id: `cheque-approved-${row.id}`,
          at: row.reviewedAt.toISOString(),
          eventType: 'collection.received',
          fromStatus: null,
          toStatus: row.reviewStatus,
          note: row.reviewNotes,
          actorName: row.actorName,
          metadata: { subject: `شيك ${row.chequeNumber}` },
        });
      }
      return trail;
    }),
    ...paymentRows
      .filter((row) => !coveredPayments.has(row.id))
      .map((row) => ({
        id: `payment-${row.id}`,
        at: row.receivedAt.toISOString(),
        eventType: 'payment.received',
        fromStatus: null,
        toStatus: 'paid',
        note: `${row.invoiceNumber} · ${row.method}`,
        actorName: null,
        metadata: { subject: `فاتورة ${row.invoiceNumber}`, paymentId: row.id },
      })),
    ...taskRows
      .filter(
        (row) =>
          !eventRows.some((event) => {
            const meta =
              event.metadata && typeof event.metadata === 'object'
                ? (event.metadata as Record<string, unknown>)
                : {};
            return meta.taskId === row.id;
          }),
      )
      .map((row) => ({
        id: `task-${row.id}`,
        at: row.createdAt.toISOString(),
        eventType: 'collection.task',
        fromStatus: null,
        toStatus: row.status,
        note: `${row.reference} · ${row.title}`,
        actorName: row.actorName,
        metadata: { subject: row.title, taskId: row.id },
      })),
    ...requestEventRows
      .filter(
        (row) =>
          row.eventType !== 'tenant_request.replied' &&
          row.eventType !== 'tenant_request.cancelled',
      )
      .map((row) => {
        const request = requestById.get(row.resourceId);
        const meta =
          row.metadata && typeof row.metadata === 'object'
            ? (row.metadata as Record<string, unknown>)
            : {};
        const attachments = [
          ...requestPhotoViews(row.resourceId, meta.photos),
          ...requestMediaView(row.resourceId, meta.mediaId, meta.fileName ?? meta.kind),
        ];
        return {
          id: row.id,
          at: row.occurredAt.toISOString(),
          eventType: row.eventType,
          fromStatus: row.fromStatus,
          toStatus: row.toStatus,
          note:
            row.note ||
            (row.eventType === 'tenant_request.created' ? (request?.description ?? null) : null),
          actorName: row.actorName,
          metadata: {
            subject: request ? `${request.reference} · ${request.subject}` : null,
            requestType: request?.type,
            ...(attachments.length ? { attachments } : {}),
          },
        } satisfies ReservationActivityRow;
      }),
    ...requestRows.flatMap((row) => {
      const meta =
        row.metadata && typeof row.metadata === 'object'
          ? (row.metadata as Record<string, unknown>)
          : {};
      const replies = Array.isArray(meta.replies) ? meta.replies : [];
      const opened = requestsWithCreated.has(row.id)
        ? []
        : [
            {
              id: `request-${row.id}`,
              at: row.createdAt.toISOString(),
              eventType: 'tenant_request.created',
              fromStatus: null,
              toStatus: row.status,
              note: [row.reference, row.subject, row.description].filter(Boolean).join(' · '),
              actorName: row.requesterPartyId
                ? (requesterNames.get(row.requesterPartyId) ?? null)
                : null,
              metadata: { subject: row.subject, requestType: row.type },
            } satisfies ReservationActivityRow,
          ];
      const replyRows = replies.flatMap((item, index) => {
        if (!item || typeof item !== 'object') return [];
        const reply = item as Record<string, unknown>;
        const at = typeof reply.at === 'string' ? reply.at : row.createdAt.toISOString();
        const note = typeof reply.note === 'string' ? reply.note : null;
        const name = typeof reply.name === 'string' ? reply.name : null;
        return [
          {
            id: `request-reply-${row.id}-${index}`,
            at,
            eventType: 'tenant_request.replied',
            fromStatus: null,
            toStatus: typeof reply.status === 'string' ? reply.status : row.status,
            note,
            actorName: name,
            metadata: { subject: `${row.reference} · ${row.subject}`, requestType: row.type },
          } satisfies ReservationActivityRow,
        ];
      });
      return [...opened, ...replyRows];
    }),
  ];

  return rows;
}

async function leaseFacts(tx: Tx, orgId: string, leaseId: string | null) {
  if (!leaseId) {
    return {
      partyName: null as string | null,
      propertyName: null as string | null,
      unitCode: null as string | null,
      contractRef: null as string | null,
    };
  }
  const [row] = await tx
    .select({
      partyName: parties.displayName,
      propertyName: properties.nameAr,
      unitCode: units.code,
      contractRef: contracts.reference,
    })
    .from(leases)
    .innerJoin(parties, eq(parties.id, leases.tenantPartyId))
    .innerJoin(units, eq(units.id, leases.unitId))
    .innerJoin(properties, eq(properties.id, units.propertyId))
    .leftJoin(contracts, eq(contracts.id, leases.contractId))
    .where(and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)))
    .limit(1);
  return {
    partyName: row?.partyName ?? null,
    propertyName: row?.propertyName ?? null,
    unitCode: row?.unitCode ?? null,
    contractRef: row?.contractRef ?? null,
  };
}

async function journalForSource(
  tx: Tx,
  orgId: string,
  sourceTypes: string[],
  sourceIds: string[],
): Promise<{ journalReference: string | null; documentNumber: string | null }> {
  if (!sourceIds.length) return { journalReference: null, documentNumber: null };
  const [row] = await tx
    .select({
      reference: journalEntries.reference,
      documentNumber: journalEntries.documentNumber,
      description: journalEntries.description,
    })
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.organizationId, orgId),
        inArray(journalEntries.sourceType, sourceTypes),
        inArray(journalEntries.sourceId, sourceIds),
      ),
    )
    .orderBy(desc(journalEntries.createdAt))
    .limit(1);
  return {
    journalReference: row?.reference ?? null,
    documentNumber: row ? journalDocumentNumber(row.documentNumber, row.description) : null,
  };
}

async function loadCollectionRecord(
  tx: Tx,
  orgId: string,
  scope: { contractId?: string; invoiceId?: string; chequeId?: string },
): Promise<CollectionLogRecord | null> {
  if (scope.chequeId) {
    const [row] = await tx
      .select({
        reference: cheques.chequeNumber,
        status: cheques.reviewStatus,
        amountMinor: cheques.amountMinor,
        currency: cheques.currency,
        dueOn: cheques.dueOn,
        bankName: cheques.bankName,
        receivedOn: cheques.receivedOn,
        leaseId: cheques.leaseId,
      })
      .from(cheques)
      .where(and(eq(cheques.id, scope.chequeId), eq(cheques.organizationId, orgId)))
      .limit(1);
    if (!row) return null;
    const facts = await leaseFacts(tx, orgId, row.leaseId);
    const ops = await tx
      .select({ id: chequeOperations.id })
      .from(chequeOperations)
      .where(eq(chequeOperations.chequeId, scope.chequeId));
    const journal = await journalForSource(
      tx,
      orgId,
      ['cheque_op', 'cheque_clear'],
      [scope.chequeId, ...ops.map((op) => op.id)],
    );
    return {
      kind: 'cheque',
      reference: row.reference,
      status: row.status,
      amountMinor: row.amountMinor.toString(),
      currency: row.currency,
      dueOn: String(row.dueOn),
      bankName: row.bankName,
      receivedOn: row.receivedOn ? String(row.receivedOn) : null,
      journalReference: journal.journalReference,
      documentNumber: journal.documentNumber ?? row.reference,
      ...facts,
    };
  }
  if (scope.invoiceId) {
    const [row] = await tx
      .select({
        reference: invoices.invoiceNumber,
        status: invoices.status,
        amountMinor: invoices.totalMinor,
        currency: invoices.currency,
        dueOn: invoices.dueOn,
        leaseId: invoices.leaseId,
      })
      .from(invoices)
      .where(and(eq(invoices.id, scope.invoiceId), eq(invoices.organizationId, orgId)))
      .limit(1);
    if (!row) return null;
    const facts = await leaseFacts(tx, orgId, row.leaseId);
    const pays = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(eq(payments.invoiceId, scope.invoiceId));
    const journal = await journalForSource(
      tx,
      orgId,
      ['invoice_issue', 'rent_payment', 'invoice'],
      [scope.invoiceId, ...pays.map((pay) => pay.id)],
    );
    return {
      kind: 'invoice',
      reference: row.reference,
      status: row.status,
      amountMinor: row.amountMinor.toString(),
      currency: row.currency,
      dueOn: String(row.dueOn),
      bankName: null,
      receivedOn: null,
      journalReference: journal.journalReference,
      documentNumber: journal.documentNumber ?? row.reference,
      ...facts,
    };
  }
  if (scope.contractId) {
    const [row] = await tx
      .select({ reference: contracts.reference, status: contracts.status })
      .from(contracts)
      .where(and(eq(contracts.id, scope.contractId), eq(contracts.organizationId, orgId)))
      .limit(1);
    if (!row) return null;
    const [lease] = await tx
      .select({ id: leases.id })
      .from(leases)
      .where(and(eq(leases.contractId, scope.contractId), eq(leases.organizationId, orgId)))
      .limit(1);
    const parentLease = lease
      ? lease
      : (
          await tx
            .select({ id: leases.id, parentContractId: contracts.parentContractId })
            .from(contracts)
            .innerJoin(leases, eq(leases.contractId, contracts.parentContractId))
            .where(and(eq(contracts.id, scope.contractId), eq(contracts.organizationId, orgId)))
            .limit(1)
        )[0];
    const facts = await leaseFacts(tx, orgId, parentLease?.id ?? null);
    return {
      kind: 'contract',
      reference: row.reference ?? scope.contractId,
      status: row.status,
      amountMinor: null,
      currency: null,
      dueOn: null,
      bankName: null,
      receivedOn: null,
      journalReference: null,
      documentNumber: row.reference ?? facts.contractRef,
      ...facts,
      contractRef: row.reference ?? facts.contractRef,
    };
  }
  return null;
}

export async function loadCollectionHistoryForViewer(
  claims: SessionClaims,
  scope: { contractId?: string; invoiceId?: string; chequeId?: string },
): Promise<ReservationActivityRow[]> {
  if (!canReadAccounting(claims) || !claims.organizationId) fail('forbidden');
  if (scope.invoiceId && !UUID.test(scope.invoiceId)) fail('invalid_input');
  if (scope.chequeId && !UUID.test(scope.chequeId)) fail('invalid_input');
  if (scope.contractId && !UUID.test(scope.contractId)) fail('invalid_input');
  return withinViewerTenant(claims, (tx) =>
    loadCollectionHistory(tx, claims.organizationId!, scope),
  );
}

export async function loadCollectionLogForViewer(
  claims: SessionClaims,
  scope: { contractId?: string; invoiceId?: string; chequeId?: string },
): Promise<{
  rows: ReservationActivityRow[];
  record: CollectionLogRecord | null;
  viewerName: string | null;
}> {
  if (!canReadAccounting(claims) || !claims.organizationId) fail('forbidden');
  if (scope.invoiceId && !UUID.test(scope.invoiceId)) fail('invalid_input');
  if (scope.chequeId && !UUID.test(scope.chequeId)) fail('invalid_input');
  if (scope.contractId && !UUID.test(scope.contractId)) fail('invalid_input');
  return withinViewerTenant(claims, async (tx) => {
    const [rows, record, viewer] = await Promise.all([
      loadCollectionHistory(tx, claims.organizationId!, scope),
      loadCollectionRecord(tx, claims.organizationId!, scope),
      tx
        .select({ name: users.displayName })
        .from(users)
        .where(eq(users.id, claims.sub))
        .limit(1)
        .then((found) => found[0]?.name ?? null),
    ]);
    return { rows, record, viewerName: viewer };
  });
}
