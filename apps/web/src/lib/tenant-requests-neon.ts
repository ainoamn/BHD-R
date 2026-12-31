import 'server-only';
import type { FinancialDocumentRef } from '@/lib/financial-document-links';
import {
  REQUEST_DEPARTMENTS,
  ownerRequestDepartment,
  requestDepartment,
  requestWasRouted,
  type RequestDepartment,
} from '@/lib/request-routing-shared';
import {
  canWorkDepartmentRequests,
  canWorkRoutedRequest,
} from '@/lib/request-routing-access';
import { notifyRequestDepartment } from '@/lib/request-routing-neon';
import { isMaintenanceOnly } from '@/lib/maintenance-workflow-access';
import { randomBytes, randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  addresses,
  cheques,
  leases,
  memberships,
  operationalRequests,
  parties,
  properties,
  units,
  users,
  workflowEvents,
} from '@bhd-r/db';
import { brandUploadedPhoto } from '@/lib/brand-uploaded-photo';
import { appLink, notifyInTx, queueBrandedEmail } from '@/lib/email-notify';
import type { ElevatedTx } from '@/lib/elevated-db';
import {
  cancelMaintenanceInTx,
  chargeDeadline,
  lockMaintenancePayment,
  recordMaintenancePaymentInTx,
  type PaymentTx,
} from '@/lib/maintenance-payment-core';
import { maintenanceDaysForApproval } from '@/lib/maintenance-deadlines-neon';
import { queueMaintenancePaymentLink } from '@/lib/maintenance-payment-links';
import { maintenanceTime } from '@/lib/maintenance-payment-shared';
import { sendQueuedEmailsSoon } from '@/lib/email-outbox';
import type { EmailDetail, EmailTone } from '@/lib/email-template';
import { formatMoney } from '@/lib/format';
import type { PendingApprovalItem } from '@/lib/pending-approvals-shared';
import { ownerPartyScope, withinViewerTenant } from '@/lib/portal-ops-data';
import { withElevatedRead } from '@/lib/public-booking-neon';
import { publicWebOrigin } from '@/lib/seo';
import { HANDOVER_PHOTO_MAX } from '@/lib/stay-handover';
import {
  putPrivateObject,
  readPrivateObject,
  s3BucketsReady,
} from '@/lib/upload-property-media-neon';
import {
  findTenancyLease,
  findTenancyRequestLink,
  leaseStatementsInTx,
  withinTenancyLink,
} from '@/lib/tenancy-neon';
import { applyChequeOperationInTx } from '@/lib/accounting-ops-neon';
import {
  canRecordTenantPayments,
  insertChargeInvoice,
  muscatToday,
  type ChargePaymentMethod,
} from '@/lib/tenant-charges-neon';
import type { ChargePayment } from '@/lib/tenant-charges-shared';
import { unpaidLinkedInvoices } from '@/lib/tenant-debt-warning';
import {
  GUIDE_CATEGORIES,
  REQUEST_PDF_MAX_BYTES,
  attachmentRequired,
  cleanSpecifics,
  guideCategoryLabel,
  guideFieldValue,
  guideFields,
  guidePriorityLabel,
  isPaymentProof,
  validGuideDate,
} from '@/lib/tenant-request-guide';
import { hasNoteTranslation } from '@/lib/note-translation';
import { loadTenantPolicy } from '@/lib/tenant-policy-neon';
import {
  leaseCancelBlockedByPolicy,
  maintenanceBlockedByPolicy,
} from '@/lib/tenant-policy-shared';
import { overdueCancelArrears } from '@/lib/lease-cancel-arrears';
import {
  LEASE_CANCEL_IDENTITY_PHOTOS,
  LEASE_CANCEL_UNDERTAKING_VERSION,
} from '@/lib/lease-cancel-undertaking';
import {
  loadLeaseCancelParty,
  unusedTenantRequestReference,
} from '@/lib/lease-cancel-preview-neon';
import { loadTenantDebtWarningsInTx } from '@/lib/tenant-debt-warning-neon';
import {
  OPEN_TENANT_REQUEST,
  maintenancePaymentDeadline,
  REQUEST_MEDIA_MAX,
  REQUEST_PHOTO_UPLOAD_MAX_BYTES,
  REQUEST_VIDEO_MAX_BYTES,
  TENANT_REQUEST_PHOTOS_MAX,
  TENANT_REQUEST_SOURCE,
  TENANT_REQUEST_TYPES,
  closureProofMissing,
  emergencyScopeLabel,
  tenantRequestStatusLabel,
  type RequestMediaStage,
  isTenantReport,
  chequeActionsFor,
  requestAllowedForStay,
  requestChangesCheque,
  requestNeedsCheque,
  requestNeedsDate,
  requestTakesPhotos,
  TENANT_PAYS_ASSESSMENT_NOTE,
  bilingualSystemNote,
  tenantRequestFromRow,
  tenantRequestTypeLabel,
  type EmergencyScope,
  type OwnerRequestContact,
  type OwnerTenantRequest,
  type TenantRequestReply,
  type TenantRequestStatus,
  type TenantRequestType,
} from '@/lib/tenant-requests-shared';

type Tx = Parameters<Parameters<typeof withinViewerTenant>[1]>[0];

const OWNER_ROLES = ['organization_owner', 'organization_admin', 'property_manager'];
const EMAIL_RECIPIENTS_MAX = 12;
const OWNER_LIST_LIMIT = 100;
const REPLIES_MAX = 40;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const REQUEST_IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
/** Roles that receive and see reports about the company's own staff. */
const STAFF_REPORT_ROLES = ['organization_owner', 'organization_admin'];

function fail(code: string): never {
  throw new Error(code);
}

function meta(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function reference(): string {
  const day = new Date().toISOString().slice(2, 10).replaceAll('-', '');
  return `TR-${day}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

async function nextLeaseCancelSerial(tx: Tx, orgId: string): Promise<string> {
  const year = muscatToday().slice(0, 4);
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`lease-cancel-sign:${orgId}:${year}`}))`);
  const [row] = await tx
    .select({
      count: sql<number>`count(*)::int`,
    })
    .from(operationalRequests)
    .where(
      and(
        eq(operationalRequests.organizationId, orgId),
        eq(operationalRequests.type, 'lease_cancel'),
        sql`${operationalRequests.metadata}->'cancelSign'->>'serial' like ${`ES-${year}-%`}`,
      ),
    );
  return `ES-${year}-${String((row?.count ?? 0) + 1).padStart(6, '0')}`;
}

function replies(value: unknown): TenantRequestReply[] {
  return Array.isArray(value) ? (value as TenantRequestReply[]) : [];
}

async function queueEmail(
  tx: Tx,
  input: {
    orgId: string;
    requestId: string;
    recipient: string;
    name: string | null;
    subject: string;
    title?: string | undefined;
    tone?: EmailTone | undefined;
    lines: string[];
    details?: EmailDetail[] | undefined;
    link: string;
    linkLabel: string;
    templateId?: string | undefined;
    financialDocuments?: FinancialDocumentRef[] | undefined;
  },
) {
  await queueBrandedEmail(tx, {
    templateId: input.templateId,
    financialDocuments: input.financialDocuments,
    orgId: input.orgId,
    recipient: input.recipient,
    subject: input.subject,
    aggregateType: 'tenant_request',
    aggregateId: input.requestId,
    tone: input.tone ?? 'request',
    recipientName: input.name,
    title: input.title ?? input.subject,
    lines: input.lines,
    details: input.details,
    cta: { label: input.linkLabel, url: input.link },
  });
}

function requestTone(type: string): EmailTone {
  return type === 'maintenance' ? 'maintenance' : type.startsWith('report_') ? 'alert' : 'request';
}

/** The landlord's people who handle tenant requests for this property. */
async function ownerRecipients(tx: Tx, orgId: string, propertyId: string | null) {
  const [property] = propertyId
    ? await tx
        .select({ ownerPartyId: properties.ownerPartyId })
        .from(properties)
        .where(and(eq(properties.id, propertyId), eq(properties.organizationId, orgId)))
        .limit(1)
    : [];
  const rows = await tx
    .selectDistinct({ email: users.email, name: users.displayName })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.organizationId, orgId),
        eq(memberships.status, 'active'),
        sql`${users.disabledAt} is null`,
        or(
          inArray(memberships.roleKey, OWNER_ROLES),
          sql`${memberships.permissions} @> '["request.update"]'::jsonb`,
          ...(property?.ownerPartyId
            ? [
                and(
                  eq(memberships.roleKey, 'property_owner'),
                  eq(memberships.partyId, property.ownerPartyId),
                ),
              ]
            : []),
        ),
      ),
    )
    .limit(EMAIL_RECIPIENTS_MAX);
  return rows.filter((row) => row.email.includes('@'));
}

/** The company's management, who alone receive reports about its staff. */
async function staffReportRecipients(tx: Tx, orgId: string) {
  const rows = await tx
    .selectDistinct({ email: users.email, name: users.displayName })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        eq(memberships.organizationId, orgId),
        eq(memberships.status, 'active'),
        sql`${users.disabledAt} is null`,
        or(
          inArray(memberships.roleKey, STAFF_REPORT_ROLES),
          sql`${memberships.permissions} @> '["organization.members.write"]'::jsonb`,
        ),
      ),
    )
    .limit(EMAIL_RECIPIENTS_MAX);
  return rows.filter((row) => row.email.includes('@'));
}

/** Reports about staff stay with the company's management, never with a building owner. */
export function canSeeStaffReports(claims: SessionClaims): boolean {
  return (
    !ownerPartyScope(claims) &&
    (claims.roles.some((role) => STAFF_REPORT_ROLES.includes(role)) ||
      hasPermission(claims, 'organization.members.write'))
  );
}

export type TenantRequestPhotoInput = {
  data: string;
  takenAt: string;
  source: 'camera' | 'device';
};

export type TenantRequestInput = {
  leaseId: string;
  type: TenantRequestType;
  subject?: string | undefined;
  description?: string | undefined;
  priority?: 'low' | 'normal' | 'high' | 'urgent' | undefined;
  chequeId?: string | undefined;
  proposedDate?: string | undefined;
  /** An urgent maintenance request about the building or people's safety. */
  emergency?: EmergencyScope | undefined;
  staffName?: string | undefined;
  photos?: TenantRequestPhotoInput[] | undefined;
  guided?: boolean | undefined;
  category?: string | undefined;
  specifics?: Record<string, string> | undefined;
  document?: { name: string; data: string } | undefined;
  video?: Buffer | undefined;
  maintenanceBatch?: { id: string; count: number } | undefined;
  submissionId?: string | undefined;
  arrearsAcknowledged?: boolean | undefined;
  cancelSigned?: boolean | undefined;
  cancelReference?: string | undefined;
};

/** The tenant's arrears on a lease, read in their own session, when the landlord's rule applies. */
async function blockingArrears(
  tx: Tx,
  orgId: string,
  partyId: string,
  leaseId: string,
): Promise<string | null> {
  const found = (await leaseStatementsInTx(tx, orgId, [leaseId], partyId)).get(leaseId);
  const total = found?.statement.arrears.totalMinor ?? '0';
  return total === '0' ? null : total;
}

/**
 * The tenant sends a request about their lease; it lands with the landlord at once. Ordinary
 * maintenance waits for arrears to be settled when the landlord's rule says so; urgent requests
 * about the building or people's safety always go through, for management to verify.
 */
export async function createTenantRequest(claims: SessionClaims, input: TenantRequestInput) {
  const lease = await findTenancyLease(claims.sub, input.leaseId);
  if (!lease) fail('tenant_request_not_found');
  if (lease.fromStay && !requestAllowedForStay(input.type)) fail('tenant_request_invalid');
  if (
    (lease.status === 'ended' ||
      lease.status === 'terminated' ||
      Boolean(lease.endsOn && lease.endsOn < muscatToday())) &&
    input.type !== 'lease_cancel'
  ) {
    fail('tenant_request_invalid');
  }
  if (requestNeedsCheque(input.type) && !input.chequeId) fail('tenant_request_invalid');
  if (requestNeedsDate(input.type) && !(input.proposedDate && ISO_DATE.test(input.proposedDate))) {
    fail('tenant_request_invalid');
  }
  if (input.emergency && input.type !== 'maintenance') fail('tenant_request_invalid');
  if (input.type === 'lease_cancel' && !input.cancelSigned) fail('tenant_request_cancel_sign');
  if (input.type === 'lease_cancel' && (input.photos?.length ?? 0) !== LEASE_CANCEL_IDENTITY_PHOTOS) {
    fail('tenant_request_cancel_identity');
  }
  const photoInputs = input.photos ?? [];
  if (
    photoInputs.length > TENANT_REQUEST_PHOTOS_MAX ||
    (photoInputs.length && !requestTakesPhotos(input.type)) ||
    photoInputs.some(
      (photo) => !REQUEST_IMAGE.test(photo.data) || photo.data.length > HANDOVER_PHOTO_MAX,
    )
  ) {
    fail('tenant_request_photos');
  }
  let specifics: Record<string, string> = {};
  const category = input.category ?? null;
  if (input.guided) {
    if (!input.subject?.trim() || !input.description?.trim() || !input.priority) {
      fail('tenant_request_invalid');
    }
    const categories = GUIDE_CATEGORIES[input.type];
    if (categories && !categories.options.some((item) => item.id === category)) {
      fail('tenant_request_invalid');
    }
    if (!categories && category) fail('tenant_request_invalid');
    if (input.type === 'report_staff' && !input.staffName?.trim()) fail('tenant_request_invalid');
    const cleaned = cleanSpecifics(input.type, category, input.specifics, muscatToday());
    if (!cleaned) fail('tenant_request_invalid');
    specifics = cleaned;
    if (input.proposedDate && !validGuideDate(input.proposedDate)) fail('tenant_request_invalid');
  }
  let document: { name: string; data: string } | null = null;
  if (input.document) {
    const match = /^data:application\/pdf;base64,([A-Za-z0-9+/]+={0,2})$/.exec(input.document.data);
    if (!match) fail('tenant_request_media');
    const bytes = Buffer.from(match[1]!, 'base64');
    if (
      bytes.byteLength < 5 ||
      bytes.byteLength > REQUEST_PDF_MAX_BYTES ||
      bytes.toString('ascii', 0, 5) !== '%PDF-'
    ) {
      fail('tenant_request_media');
    }
    document = { name: input.document.name.trim().slice(0, 160) || 'document.pdf', data: match[1]! };
  }
  let initialVideo: SniffedMedia | null = null;
  if (input.video) {
    initialVideo = sniffRequestMedia(input.video);
    if (
      !initialVideo ||
      initialVideo.kind !== 'video' ||
      input.video.byteLength > REQUEST_VIDEO_MAX_BYTES
    ) {
      fail('tenant_request_media');
    }
  }
  if (input.guided && attachmentRequired(input.type, category)) {
    const hasProof = photoInputs.length > 0 || Boolean(document);
    const hasVideo = Boolean(initialVideo) && !isPaymentProof(input.type, category);
    if (!hasProof && !hasVideo) fail('tenant_request_attachment_required');
  }
  if (
    input.guided &&
    input.type === 'maintenance' &&
    (input.maintenanceBatch || input.submissionId) &&
    !photoInputs.length
  ) {
    fail('tenant_request_attachment_required');
  }
  if (input.maintenanceBatch && input.type !== 'maintenance') fail('tenant_request_invalid');
  const { link } = lease;
  const orgId = link.organizationId;
  const gated =
    input.type === 'maintenance' &&
    !input.emergency &&
    maintenanceBlockedByPolicy(await loadTenantPolicy(orgId), lease.propertyId);
  const photos: string[] = [];
  for (const photo of photoInputs) {
    photos.push(await brandUploadedPhoto(photo.data, HANDOVER_PHOTO_MAX));
  }
  const created = await withinTenancyLink(claims.sub, link, async (tx) => {
    if (input.submissionId) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`tenant-request:${claims.sub}:${input.submissionId}`}))`,
      );
      const [existing] = await tx
        .select({ id: operationalRequests.id, reference: operationalRequests.reference })
        .from(operationalRequests)
        .where(
          and(
            eq(operationalRequests.organizationId, orgId),
            eq(operationalRequests.requesterPartyId, link.partyId),
            eq(operationalRequests.source, TENANT_REQUEST_SOURCE),
            sql`${operationalRequests.metadata}->>'submissionId' = ${input.submissionId}`,
            sql`${operationalRequests.metadata}->>'requesterUserId' = ${claims.sub}`,
          ),
        )
        .limit(1);
      if (existing) return { id: existing.id, reference: existing.reference, notified: 0 };
    }
    if (gated && (await blockingArrears(tx, orgId, link.partyId, lease.leaseId))) {
      fail('tenant_request_arrears');
    }
    if (input.type === 'lease_cancel') {
      const statements = await leaseStatementsInTx(tx, orgId, [lease.leaseId], link.partyId);
      const warnings =
        (
          await loadTenantDebtWarningsInTx(
            tx,
            orgId,
            [
              {
                id: lease.leaseId,
                tenantPartyId: link.partyId,
                unitId: lease.unitId,
                propertyId: lease.propertyId,
                currency: lease.currency,
              },
            ],
            statements,
            muscatToday(),
          )
        ).get(link.partyId) ?? [];
      const ended =
        lease.status === 'ended' ||
        lease.status === 'terminated' ||
        Boolean(lease.endsOn && lease.endsOn < muscatToday());
      if (!ended && overdueCancelArrears(warnings).length) {
        const policy = await loadTenantPolicy(orgId);
        if (leaseCancelBlockedByPolicy(policy)) fail('tenant_request_cancel_arrears');
        if (!input.arrearsAcknowledged) fail('tenant_request_cancel_ack');
      }
    }
    let cheque: {
      id: string;
      chequeNumber: string;
      dueOn: string;
      amountMinor: bigint;
      currency: string;
      reviewStatus: string;
    } | null = null;
    if (requestNeedsCheque(input.type)) {
      const [row] = await tx
        .select({
          id: cheques.id,
          chequeNumber: cheques.chequeNumber,
          dueOn: cheques.dueOn,
          amountMinor: cheques.amountMinor,
          currency: cheques.currency,
          reviewStatus: cheques.reviewStatus,
        })
        .from(cheques)
        .where(
          and(
            eq(cheques.id, input.chequeId!),
            eq(cheques.organizationId, orgId),
            eq(cheques.leaseId, lease.leaseId),
          ),
        )
        .limit(1);
      if (
        !row ||
        (input.guided
          ? !(chequeActionsFor(row.reviewStatus) as readonly string[]).includes(input.type)
          : !['pending', 'accepted', 'in_hand', 'on_hold', 'postponed'].includes(row.reviewStatus))
      ) {
        fail('tenant_request_invalid');
      }
      cheque = { ...row, dueOn: String(row.dueOn) };
      if (input.type === 'cheque_postpone' && input.proposedDate! <= cheque.dueOn) {
        fail('tenant_request_invalid');
      }
      if (input.type === 'cheque_advance' && input.proposedDate! >= cheque.dueOn) {
        fail('tenant_request_invalid');
      }
    }
    const open = await tx
      .select({ id: operationalRequests.id, metadata: operationalRequests.metadata })
      .from(operationalRequests)
      .where(
        and(
          eq(operationalRequests.organizationId, orgId),
          eq(operationalRequests.requesterPartyId, link.partyId),
          eq(operationalRequests.source, TENANT_REQUEST_SOURCE),
          eq(operationalRequests.type, input.type),
          inArray(operationalRequests.status, [...OPEN_TENANT_REQUEST] as TenantRequestStatus[]),
        ),
      )
      .limit(50);
    const clash = open.some((row) => {
      const data = meta(row.metadata);
      if (cheque) return data.chequeId === cheque.id;
      if (input.type === 'lease_cancel') return data.leaseId === lease.leaseId;
      return (
        input.type !== 'maintenance' &&
        input.type !== 'other' &&
        !isTenantReport(input.type) &&
        data.leaseId === lease.leaseId &&
        (!input.guided || !data.category || data.category === category)
      );
    });
    if (clash) fail(input.type === 'lease_cancel' ? 'tenant_request_cancel_open' : 'tenant_request_duplicate');

    const [tenant] = await tx
      .select({ name: parties.displayName, email: parties.email })
      .from(parties)
      .where(and(eq(parties.id, link.partyId), eq(parties.organizationId, orgId)))
      .limit(1);
    const subject = input.subject?.trim().slice(0, 200) || tenantRequestTypeLabel(input.type, true);
    const description =
      input.description
        ?.trim()
        .slice(0, input.description && hasNoteTranslation(input.description) ? 4100 : 2000) || null;
    const priority = input.emergency
      ? 'urgent'
      : (input.priority ??
        (input.type === 'cheque_stop' || input.type === 'cheque_postpone' ? 'high' : 'normal'));
    const staffName =
      input.type === 'report_staff' ? input.staffName?.trim().slice(0, 120) || null : null;
    const cancelPreview =
      input.type === 'lease_cancel' ? await loadLeaseCancelParty(claims, lease.leaseId) : null;
    const ref =
      input.type === 'lease_cancel'
        ? await unusedTenantRequestReference(orgId, input.cancelReference)
        : reference();
    const [row] = await tx
      .insert(operationalRequests)
      .values({
        organizationId: orgId,
        reference: ref,
        type: input.type,
        requesterPartyId: link.partyId,
        propertyId: lease.propertyId,
        unitId: lease.unitId,
        subject,
        description,
        priority,
        status: 'pending',
        source: TENANT_REQUEST_SOURCE,
        metadata: {
          leaseId: lease.leaseId,
          contractId: lease.contractId,
          requesterUserId: claims.sub,
          ...(input.submissionId ? { submissionId: input.submissionId } : {}),
          ...(input.maintenanceBatch ? { maintenanceBatch: input.maintenanceBatch } : {}),
          ...(cheque
            ? {
                chequeId: cheque.id,
                chequeNumber: cheque.chequeNumber,
                chequeDueOn: cheque.dueOn,
                chequeAmountMinor: cheque.amountMinor.toString(),
                currency: cheque.currency,
              }
            : { currency: lease.currency }),
          ...(input.proposedDate ? { proposedDate: input.proposedDate } : {}),
          ...(input.type === 'lease_cancel' && input.arrearsAcknowledged
            ? { arrearsAcknowledged: true }
            : {}),
          ...(input.type === 'lease_cancel'
            ? {
                cancelSign: {
                  signedAt: new Date().toISOString(),
                  serial: await nextLeaseCancelSerial(tx, orgId),
                  moveOutOn: input.proposedDate ?? muscatToday(),
                  tenantName: cancelPreview?.party.tenantName ?? tenant?.name ?? null,
                  partyType: cancelPreview?.party.partyType ?? 'person',
                  civilId: cancelPreview?.party.civilId ?? null,
                  crNumber: cancelPreview?.party.crNumber ?? null,
                  signatoryName: cancelPreview?.party.signatoryName ?? null,
                  signatoryCivilId: cancelPreview?.party.signatoryCivilId ?? null,
                  utilities: cancelPreview?.utilities ?? [],
                  version: LEASE_CANCEL_UNDERTAKING_VERSION,
                },
              }
            : {}),
          ...(input.emergency ? { emergency: { scope: input.emergency, verified: null } } : {}),
          ...(staffName ? { staffName } : {}),
          ...(input.guided
            ? {
                guided: true,
                ...(category ? { category } : {}),
                specifics,
              }
            : {}),
          replies: [],
        },
      })
      .returning({ id: operationalRequests.id });
    if (!row) fail('create_failed');
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'operational_request',
      resourceId: row.id,
      eventType: 'tenant_request.created',
      toStatus: 'pending',
      metadata: { reference: ref, type: input.type, leaseId: lease.leaseId },
    });
    if (photos.length) {
      const [evidence] = await tx
        .insert(workflowEvents)
        .values({
          organizationId: orgId,
          actorUserId: claims.sub,
          resourceType: 'operational_request',
          resourceId: row.id,
          eventType: 'tenant_request.photos',
          metadata: { reference: ref, photos },
        })
        .returning({ id: workflowEvents.id });
      await tx
        .update(operationalRequests)
        .set({
          metadata: sql`${operationalRequests.metadata} || ${JSON.stringify({
            photosEventId: evidence!.id,
            photoCount: photos.length,
          })}::jsonb`,
        })
        .where(eq(operationalRequests.id, row.id));
    }

    const initialMedia: Array<{
      kind: 'document' | 'video';
      mime: string;
      data: string;
      fileName?: string;
    }> = [];
    if (document) {
      initialMedia.push({
        kind: 'document',
        mime: 'application/pdf',
        data: document.data,
        fileName: document.name,
      });
    }
    if (input.video && initialVideo) {
      initialMedia.push({
        kind: 'video',
        mime: initialVideo.mime,
        data: input.video.toString('base64'),
      });
    }
    if (initialMedia.length) {
      const entries = [];
      for (const item of initialMedia) {
        const mediaId = randomUUID();
        const [event] = await tx
          .insert(workflowEvents)
          .values({
            organizationId: orgId,
            actorUserId: claims.sub,
            resourceType: 'operational_request',
            resourceId: row.id,
            eventType: 'tenant_request.media',
            metadata: {
              reference: ref,
              mediaId,
              kind: item.kind,
              stage: 'report',
              storage: 'inline',
              mime: item.mime,
              data: item.data,
            },
          })
          .returning({ id: workflowEvents.id });
        entries.push({
          id: mediaId,
          eventId: event!.id,
          kind: item.kind,
          stage: 'report',
          by: 'tenant',
          name: item.fileName ?? tenant?.name ?? null,
          at: new Date().toISOString(),
        });
      }
      await tx
        .update(operationalRequests)
        .set({
          metadata: sql`${operationalRequests.metadata} || ${JSON.stringify({ media: entries })}::jsonb`,
        })
        .where(eq(operationalRequests.id, row.id));
    }

    const typeLabel = tenantRequestTypeLabel(input.type, true);
    const categoryLabel = input.guided ? guideCategoryLabel(input.type, category, true) : null;
    const people =
      input.type === 'report_staff'
        ? await staffReportRecipients(tx, orgId)
        : await ownerRecipients(tx, orgId, lease.propertyId);
    const ownerLink = `${publicWebOrigin()}/ar/owner/tenant-requests?focus=${row.id}`;
    const kind = isTenantReport(input.type) ? 'بلاغ' : 'طلب';
    for (const person of people) {
      await queueEmail(tx, {templateId: 'tenant-requests-neon-2',
        orgId,
        requestId: row.id,
        recipient: person.email,
        name: person.name,
        subject: `${input.emergency ? '🚨 عاجل — ' : ''}${kind} جديد من المستأجر: ${typeLabel} (${ref})`,
        title: `${kind} جديد وصلك من المستأجر`,
        tone: input.emergency ? 'alert' : requestTone(input.type),
        details: [
          { label: 'رقم الطلب', value: ref },
          { label: 'النوع', value: typeLabel },
          ...(categoryLabel ? [{ label: 'التصنيف', value: categoryLabel }] : []),
          { label: 'المستأجر', value: tenant?.name ?? '—' },
          {
            label: 'الأولوية',
            value:
              priority === 'low'
                ? guidePriorityLabel(priority, true)
                : priority === 'urgent'
                  ? 'عاجلة'
                  : priority === 'high'
                    ? 'مرتفعة'
                    : 'عادية',
          },
        ],
        lines: [
          tenant?.name
            ? `أرسل المستأجر ${tenant.name} ${kind}اً جديداً: ${typeLabel}.`
            : `أرسل المستأجر ${kind}اً جديداً: ${typeLabel}.`,
          ...(input.emergency
            ? [
                `وصفه المستأجر بأنه مستعجل: ${emergencyScopeLabel(input.emergency, true)}. تحقّق من صحة الحالة.`,
              ]
            : []),
          `الموضوع: ${subject}`,
          ...(staffName ? [`الموظف المعني: ${staffName}`] : []),
          ...(cheque ? [`الشيك رقم ${cheque.chequeNumber} المستحق في ${cheque.dueOn}.`] : []),
          ...(input.proposedDate ? [`التاريخ المقترح: ${input.proposedDate}`] : []),
          ...guideFields(input.type, category).flatMap((def) =>
            specifics[def.id]
              ? [`${def.label.ar}: ${guideFieldValue(def, specifics[def.id]!, true)}`]
              : [],
          ),
          ...(photos.length ? [`أرفق ${photos.length} صورة.`] : []),
          ...(initialMedia.length ? [`أرفق ${initialMedia.length} ملف إضافي.`] : []),
          'افتحه في BHD R للرد عليه.',
        ],
        link: ownerLink,
        linkLabel: 'فتح طلبات وبلاغات المستأجرين',
      });
    }
    if (tenant?.email) {
      await queueEmail(tx, {templateId: 'tenant-requests-neon-3',
        orgId,
        requestId: row.id,
        recipient: tenant.email,
        name: tenant.name,
        subject: `استلمنا ${kind}ك ${ref}: ${typeLabel}`,
        title: `تم استلام ${kind}ك`,
        tone: requestTone(input.type),
        details: [
          { label: 'رقم المرجع', value: ref },
          { label: 'النوع', value: typeLabel },
          { label: 'الموضوع', value: subject },
          { label: 'الحالة', value: 'بانتظار رد الإدارة' },
        ],
        lines: [
          `تم استلام ${kind}ك وإحالته إلى المسؤولين عن العقار. سنرسل إليكم إشعاراً عند كل تحديث.`,
          ...(photos.length ? [`عدد الصور المرفقة: ${photos.length}.`] : []),
        ],
        link: `${publicWebOrigin()}/ar/tenant/requests`,
        linkLabel: 'متابعة طلباتي',
      });
    }
    return { id: row.id, reference: ref, notified: people.length };
  });
  sendQueuedEmailsSoon();
  return created;
}

/** The tenant withdraws a request still open, or adds a note to it. */
export async function actOnTenantRequest(
  claims: SessionClaims,
  requestId: string,
  input: { action: 'cancel' | 'reply' | 'reject_charge'; note?: string | undefined },
) {
  const link = await findTenancyRequestLink(claims.sub, requestId);
  if (!link) fail('tenant_request_not_found');
  const note = input.note?.trim().slice(0, 1000) ?? '';
  if (input.action === 'reply' && !note) fail('tenant_request_invalid');
  const orgId = link.organizationId;
  const result = await withinTenancyLink(claims.sub, link, async (tx) => {
    const [row] = await tx
      .select()
      .from(operationalRequests)
      .where(
        and(
          eq(operationalRequests.id, requestId),
          eq(operationalRequests.organizationId, orgId),
          eq(operationalRequests.requesterPartyId, link.partyId),
          eq(operationalRequests.source, TENANT_REQUEST_SOURCE),
        ),
      )
      .for('update')
      .limit(1);
    if (!row) fail('tenant_request_not_found');
    if (!OPEN_TENANT_REQUEST.has(row.status)) fail('tenant_request_closed');
    if (input.action === 'cancel') {
      const canWithdraw =
        row.type === 'lease_cancel'
          ? row.status === 'pending' || row.status === 'on_hold' || row.status === 'in_progress'
          : row.status === 'pending';
      if (!canWithdraw) fail('tenant_request_closed');
    }
    if (input.action === 'reject_charge') {
      const request = tenantRequestFromRow(
        { ...row, unitCode: null, unitAr: null, unitEn: null },
        orgId,
      );
      if (
        request.type !== 'maintenance' ||
        !request.charge ||
        request.charge.paidAt ||
        request.charge.cancelledAt
      ) {
        fail('tenant_request_invalid');
      }
      const cancelled = await cancelMaintenanceInTx(tx as unknown as PaymentTx, {
        orgId,
        requestId: row.id,
        actorUserId: claims.sub,
        automatic: false,
        byTenant: true,
        status: 'rejected',
        note: note || 'رفض المستأجر تكلفة الصيانة.',
      });
      const [tenant] = await tx
        .select({ name: parties.displayName })
        .from(parties)
        .where(eq(parties.id, link.partyId))
        .limit(1);
      const people = await ownerRecipients(tx, orgId, row.propertyId);
      for (const person of people) {
        await queueEmail(tx, {
          templateId: 'tenant-requests-neon-charge-reject',
          orgId,
          requestId: row.id,
          recipient: person.email,
          name: person.name,
          subject: `رفض المستأجر تكلفة الصيانة ${row.reference}`,
          tone: requestTone(row.type),
          details: [
            { label: 'رقم الطلب', value: row.reference },
            { label: 'المستأجر', value: tenant?.name ?? '—' },
          ],
          lines: [
            `رفض المستأجر تكلفة الصيانة للطلب ${row.reference}، وأُلغي الطلب وفاتورته غير المسددة.`,
            ...(note ? [`«${note}»`] : []),
          ],
          link: `${publicWebOrigin()}/ar/owner/tenant-requests?focus=${row.id}`,
          linkLabel: 'فتح طلبات المستأجرين',
        });
      }
      return cancelled;
    }
    const data = meta(row.metadata);
    const [tenant] = await tx
      .select({ name: parties.displayName })
      .from(parties)
      .where(eq(parties.id, link.partyId))
      .limit(1);
    const reply: TenantRequestReply = {
      at: new Date().toISOString(),
      by: 'tenant',
      name: tenant?.name ?? null,
      note: note || 'سحب المستأجر الطلب.',
      ...(input.action === 'cancel' ? { status: 'cancelled' as const } : {}),
    };
    const status = input.action === 'cancel' ? 'cancelled' : row.status;
    await tx
      .update(operationalRequests)
      .set({
        status,
        metadata: { ...data, replies: [...replies(data.replies), reply].slice(-REPLIES_MAX) },
        updatedAt: new Date(),
        ...(input.action === 'cancel' ? { completedAt: new Date() } : {}),
      })
      .where(eq(operationalRequests.id, row.id));
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'operational_request',
      resourceId: row.id,
      eventType: input.action === 'cancel' ? 'tenant_request.cancelled' : 'tenant_request.replied',
      fromStatus: row.status,
      toStatus: status,
      metadata: { reference: row.reference },
    });
    const people =
      row.type === 'report_staff'
        ? await staffReportRecipients(tx, orgId)
        : await ownerRecipients(tx, orgId, row.propertyId);
    const typeLabel = tenantRequestTypeLabel(
      tenantRequestFromRow({ ...row, unitCode: null, unitAr: null, unitEn: null }, orgId).type,
      true,
    );
    for (const person of people) {
      await queueEmail(tx, {templateId: 'tenant-requests-neon-4',
        orgId,
        requestId: row.id,
        recipient: person.email,
        name: person.name,
        subject:
          input.action === 'cancel'
            ? `سحب المستأجر طلبه ${row.reference}`
            : `رد جديد من المستأجر على الطلب ${row.reference}`,
        tone: requestTone(row.type),
        details: [
          { label: 'رقم الطلب', value: row.reference },
          { label: 'المستأجر', value: tenant?.name ?? '—' },
        ],
        lines: [
          input.action === 'cancel'
            ? `سحب المستأجر ${tenant?.name ?? ''} طلبه (${typeLabel}).`
            : `أضاف المستأجر ${tenant?.name ?? ''} رداً على الطلب (${typeLabel}).`,
          ...(note ? [`«${note}»`] : []),
        ],
        link: `${publicWebOrigin()}/ar/owner/tenant-requests?focus=${row.id}`,
        linkLabel: 'فتح طلبات المستأجرين',
      });
    }
    return { id: row.id, status };
  });
  sendQueuedEmailsSoon();
  return result;
}

export function canHandleTenantRequests(claims: SessionClaims): boolean {
  return (
    Boolean(claims.organizationId) &&
    (hasPermission(claims, 'request.update') || claims.roles.includes('property_owner'))
  );
}

export function ownerScope(claims: SessionClaims) {
  const orgId = claims.organizationId;
  if (!orgId) fail('forbidden');
  const scoped = ownerPartyScope(claims);
  return and(
    eq(operationalRequests.organizationId, orgId),
    eq(operationalRequests.source, TENANT_REQUEST_SOURCE),
    ...(scoped ? [eq(properties.ownerPartyId, scoped)] : []),
    ...(canSeeStaffReports(claims) ? [] : [ne(operationalRequests.type, 'report_staff')]),
  );
}

/** Requests tenants sent the organization, newest first; owner-scoped users see their own. */
async function ownerRequestContacts(
  tx: Tx,
  orgId: string,
  requestIds: string[],
  scoped: string | null,
): Promise<Map<string, OwnerRequestContact>> {
  const result = new Map<string, OwnerRequestContact>();
  if (!requestIds.length) return result;
  const rows = await tx
    .select({
      id: operationalRequests.id,
      source: operationalRequests.source,
      metadata: operationalRequests.metadata,
      propertyNameAr: properties.nameAr,
      propertyNameEn: properties.nameEn,
      propertySerial: properties.serialNumber,
      propertyKind: properties.kind,
      governorate: addresses.governorate,
      wilayat: addresses.wilayat,
      city: addresses.city,
      area: addresses.area,
      street: addresses.street,
      buildingNumber: addresses.buildingNumber,
      unitId: units.id,
      unitAr: units.nameAr,
      unitEn: units.nameEn,
      unitCode: units.code,
      floor: units.floor,
    })
    .from(operationalRequests)
    .leftJoin(
      units,
      and(eq(units.id, operationalRequests.unitId), eq(units.organizationId, orgId)),
    )
    .leftJoin(
      properties,
      and(
        eq(properties.id, sql`coalesce(${operationalRequests.propertyId}, ${units.propertyId})`),
        eq(properties.organizationId, orgId),
      ),
    )
    .leftJoin(
      addresses,
      and(eq(addresses.id, properties.addressId), eq(addresses.organizationId, orgId)),
    )
    .where(
      and(eq(operationalRequests.organizationId, orgId), inArray(operationalRequests.id, requestIds)),
    );

  const requesters = await tx
    .select({ id: operationalRequests.id, partyId: operationalRequests.requesterPartyId })
    .from(operationalRequests)
    .where(
      and(eq(operationalRequests.organizationId, orgId), inArray(operationalRequests.id, requestIds)),
    );
  const unitIds = [...new Set(rows.flatMap((row) => (row.unitId ? [row.unitId] : [])))];
  const unitLeases = unitIds.length
    ? await tx
        .select({
          id: leases.id,
          unitId: leases.unitId,
          tenantPartyId: leases.tenantPartyId,
          status: leases.status,
          startsOn: leases.startsOn,
          endsOn: leases.endsOn,
        })
        .from(leases)
        .innerJoin(units, eq(units.id, leases.unitId))
        .innerJoin(properties, eq(properties.id, units.propertyId))
        .where(
          and(
            eq(leases.organizationId, orgId),
            inArray(leases.unitId, unitIds),
            ne(leases.status, 'draft'),
            ...(scoped ? [eq(properties.ownerPartyId, scoped)] : []),
          ),
        )
        .orderBy(desc(leases.startsOn))
    : [];

  const resolved = rows.map((row) => {
    const requester = requesters.find((item) => item.id === row.id)?.partyId ?? null;
    const leaseId = meta(row.metadata).leaseId;
    const candidates = unitLeases.filter((lease) => lease.unitId === row.unitId);
    const manual = row.source !== TENANT_REQUEST_SOURCE;
    const lease =
      candidates.find((item) => item.id === leaseId) ??
      candidates.find(
        (item) =>
          item.tenantPartyId === requester &&
          (item.status === 'active'),
      ) ??
      (manual
        ? candidates.find((item) => item.status === 'active')
        : undefined) ??
      candidates.find((item) => item.tenantPartyId === requester);
    const partyId = manual && lease ? lease.tenantPartyId : requester;
    return { row, lease, partyId };
  });
  const partyIds = [...new Set(resolved.flatMap((item) => (item.partyId ? [item.partyId] : [])))];
  const people = partyIds.length
    ? await tx
        .select({
          id: parties.id,
          name: parties.displayName,
          phone: parties.phone,
          email: parties.email,
          metadata: parties.metadata,
        })
        .from(parties)
        .where(and(eq(parties.organizationId, orgId), inArray(parties.id, partyIds)))
    : [];

  for (const { row, lease, partyId } of resolved) {
    const person = people.find((item) => item.id === partyId);
    const personMeta = meta(person?.metadata);
    const identity = meta(personMeta.identityAccount);
    const identityContact = meta(identity.contact);
    const booking = meta(personMeta.bookingParty);
    const bookingPerson = meta(booking.person);
    const bookingCompany = meta(booking.company);
    const phones: string[] = [];
    const seenPhones = new Set<string>();
    for (const value of [
      person?.phone,
      identity.phone,
      identityContact.phone,
      bookingPerson.phone,
      bookingCompany.phone,
      personMeta.phone2,
      personMeta.altPhone,
      identity.phone2,
      bookingPerson.altPhone,
      bookingCompany.altPhone,
    ]) {
      if (typeof value !== 'string' || !value.trim()) continue;
      const phone = value.trim();
      const digits = phone.replace(/\D/g, '');
      const key = digits.startsWith('00968')
        ? digits.slice(5)
        : digits.length === 11 && digits.startsWith('968')
          ? digits.slice(3)
          : digits || phone;
      if (seenPhones.has(key)) continue;
      seenPhones.add(key);
      phones.push(phone);
    }
    const address = [
      ...new Set(
        [row.governorate, row.wilayat, row.city, row.area, row.street]
          .map((part) => part?.trim() ?? '')
          .filter(Boolean),
      ),
    ].join('، ');
    result.set(row.id, {
      tenantName: person?.name ?? null,
      phone: phones[0] ?? null,
      altPhones: phones.slice(1),
      email: person?.email ?? null,
      propertyNameAr: row.propertyNameAr,
      propertyNameEn: row.propertyNameEn,
      propertySerial: row.propertySerial,
      propertyKind: row.propertyKind,
      address: address || null,
      buildingNumber: row.buildingNumber,
      unitAr: row.unitAr,
      unitEn: row.unitEn,
      unitCode: row.unitCode,
      floor: row.floor,
      leaseStartsOn: lease?.startsOn ?? null,
      leaseEndsOn: lease?.endsOn ?? null,
    });
  }
  return result;
}

export function canViewDepartmentRequests(
  claims: SessionClaims,
  department: RequestDepartment,
): boolean {
  if (!claims.organizationId) return false;
  if (department === 'team' && !canSeeStaffReports(claims)) return false;
  if (canWorkDepartmentRequests(claims, department)) return true;
  if (!canHandleTenantRequests(claims)) return false;
  // Managers follow every department; other request handlers see their own department.
  return (
    claims.roles.some((role) =>
      ['organization_owner', 'organization_admin', 'property_manager', 'platform_admin'].includes(
        role,
      ),
    ) ||
    (department === 'maintenance' && hasPermission(claims, 'maintenance.read')) ||
    (department === 'accounting' && hasPermission(claims, 'accounting.read')) ||
    (department === 'contracts' && hasPermission(claims, 'contract.read')) ||
    (department === 'properties' && hasPermission(claims, 'property.read')) ||
    (department === 'tasks' && hasPermission(claims, 'task.read'))
  );
}

function departmentTypes(department: RequestDepartment): string[] {
  return TENANT_REQUEST_TYPES.filter((type) => requestDepartment(type) === department);
}

export async function listOwnerTenantRequests(
  claims: SessionClaims,
  options: {
    type?: TenantRequestType;
    includeManual?: boolean;
    department?: RequestDepartment;
  } = {},
): Promise<OwnerTenantRequest[]> {
  const department = options.department;
  if (
    !canHandleTenantRequests(claims) &&
    !(department && canWorkDepartmentRequests(claims, department))
  )
    fail('forbidden');
  if (department && !canViewDepartmentRequests(claims, department)) fail('forbidden');
  const orgId = claims.organizationId!;
  return withinViewerTenant(claims, async (tx) => {
    const rows = await tx
      .select({
        id: operationalRequests.id,
        reference: operationalRequests.reference,
        type: operationalRequests.type,
        subject: operationalRequests.subject,
        description: operationalRequests.description,
        priority: operationalRequests.priority,
        status: operationalRequests.status,
        metadata: operationalRequests.metadata,
        createdAt: operationalRequests.createdAt,
        updatedAt: operationalRequests.updatedAt,
        unitCode: units.code,
        unitAr: units.nameAr,
        unitEn: units.nameEn,
        tenantName: parties.displayName,
        requesterPartyId: operationalRequests.requesterPartyId,
        propertyId: operationalRequests.propertyId,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        source: operationalRequests.source,
        dueAt: operationalRequests.dueAt,
      })
      .from(operationalRequests)
      .leftJoin(units, eq(units.id, operationalRequests.unitId))
      .leftJoin(
        properties,
        options.includeManual
          ? eq(properties.id, sql`coalesce(${operationalRequests.propertyId}, ${units.propertyId})`)
          : eq(properties.id, operationalRequests.propertyId),
      )
      .leftJoin(parties, eq(parties.id, operationalRequests.requesterPartyId))
      .where(
        and(
          options.includeManual
            ? and(
                eq(operationalRequests.organizationId, orgId),
                ...(ownerPartyScope(claims)
                  ? [eq(properties.ownerPartyId, ownerPartyScope(claims)!)]
                  : []),
                ...(canSeeStaffReports(claims) ? [] : [ne(operationalRequests.type, 'report_staff')]),
              )
            : ownerScope(claims),
          ...(options.type ? [eq(operationalRequests.type, options.type)] : []),
          ...(department
            ? [
                department === 'tasks'
                  ? or(
                      inArray(operationalRequests.type, departmentTypes(department)),
                      sql`${operationalRequests.type} <> all(${`{${TENANT_REQUEST_TYPES.join(',')}}`}::text[])`,
                    )
                  : inArray(operationalRequests.type, departmentTypes(department)),
                sql`${operationalRequests.status}::text not in ('pending', 'draft')`,
              ]
            : []),
        ),
      )
      .orderBy(desc(operationalRequests.updatedAt), desc(operationalRequests.createdAt))
      .limit(OWNER_LIST_LIMIT);
    const requests = rows.map((row) => tenantRequestFromRow(row, orgId));
    const contacts = await ownerRequestContacts(
      tx,
      orgId,
      rows.map((row) => row.id),
      ownerPartyScope(claims),
    );
    const partyIds = [...new Set(rows.flatMap((row) => (row.requesterPartyId ? [row.requesterPartyId] : [])))];
    const scoped = ownerPartyScope(claims);
    const tenantLeases = partyIds.length
      ? await tx
          .select({
            id: leases.id,
            tenantPartyId: leases.tenantPartyId,
            unitId: leases.unitId,
            propertyId: units.propertyId,
            currency: leases.currency,
          })
          .from(leases)
          .innerJoin(units, eq(units.id, leases.unitId))
          .innerJoin(properties, eq(properties.id, units.propertyId))
          .where(
            and(
              eq(leases.organizationId, orgId),
              inArray(leases.tenantPartyId, partyIds),
              ne(leases.status, 'draft'),
              ...(scoped ? [eq(properties.ownerPartyId, scoped)] : []),
            ),
          )
      : [];
    const statements = await leaseStatementsInTx(tx, orgId, [
      ...requests.flatMap((request) =>
        request.leaseId && OPEN_TENANT_REQUEST.has(request.status) ? [request.leaseId] : [],
      ),
      ...tenantLeases.map((lease) => lease.id),
    ]);
    const debtByParty = await loadTenantDebtWarningsInTx(
      tx,
      orgId,
      tenantLeases,
      statements,
      muscatToday(),
    );
    const result = rows.map((row, index) => {
      const request = requests[index]!;
      const statement =
        request.leaseId && OPEN_TENANT_REQUEST.has(request.status)
          ? statements.get(request.leaseId)?.statement
          : undefined;
      const arrearsTotal = statement
        ? unpaidLinkedInvoices(statement).reduce(
            (sum, item) => sum + BigInt(item.amountMinor),
            BigInt(statement.arrears.totalMinor || '0'),
          )
        : 0n;
      const arrears = arrearsTotal > 0n ? arrearsTotal.toString() : undefined;
      const debtWarnings = row.requesterPartyId
        ? (debtByParty.get(row.requesterPartyId) ?? [])
        : [];
      return {
        ...request,
        tenantName: contacts.get(row.id)?.tenantName ?? row.tenantName,
        propertyId: row.propertyId,
        propertyNameAr: contacts.get(row.id)?.propertyNameAr ?? row.propertyNameAr,
        propertyNameEn: contacts.get(row.id)?.propertyNameEn ?? row.propertyNameEn,
        arrearsMinor: arrears && arrears !== '0' ? arrears : null,
        debtWarnings,
        ...(contacts.has(row.id) ? { contact: contacts.get(row.id)! } : {}),
        ...(row.source !== TENANT_REQUEST_SOURCE
          ? {
              manual: {
                type: row.type,
                status: row.status,
                dueAt: row.dueAt ? row.dueAt.toISOString() : null,
              },
            }
          : {}),
      };
    });
    if (!department) return result;
    return result
      .filter(
        (request) => ownerRequestDepartment(request) === department && requestWasRouted(request),
      )
      .map((request) => {
        if (canHandleTenantRequests(claims) || department === 'accounting') return request;
        return { ...request, arrearsMinor: null, debtWarnings: [] };
      });
  });
}

export async function loadOwnerTenantRequest(
  claims: SessionClaims,
  requestId: string,
): Promise<OwnerTenantRequest | null> {
  const rows = await listOwnerTenantRequests(claims, { includeManual: true });
  return rows.find((row) => row.id === requestId) ?? null;
}

export type OwnerDecision =
  | 'approve'
  | 'reject'
  | 'in_progress'
  | 'on_hold'
  | 'complete'
  | 'reply'
  | 'emergency_confirm'
  | 'emergency_deny'
  | 'charge_paid';

const DECISION_STATUS: Record<
  Exclude<OwnerDecision, 'reply' | 'emergency_confirm' | 'emergency_deny' | 'charge_paid'>,
  TenantRequestStatus
> = {
  approve: 'approved',
  reject: 'rejected',
  in_progress: 'in_progress',
  on_hold: 'on_hold',
  complete: 'completed',
};

export type OwnerDecisionInput = {
  action: OwnerDecision;
  note?: string | undefined;
  date?: string | undefined;
  /** Approving maintenance at the tenant's cost: paid before the work, or later by `dueOn`. */
  charge?: { amountMinor: string; payment: ChargePayment; dueOn?: string | undefined } | undefined;
  /** Send tenant-paid maintenance to the team for assessment before billing the tenant. */
  tenantPays?: boolean | undefined;
  method?: ChargePaymentMethod | undefined;
};

/**
 * The landlord answers a tenant request. Approving a cheque postponement moves the cheque to the
 * new date; approving a stop marks the cheque cancelled. Approving maintenance may bill the
 * tenant for it, before the work or later. Management confirms or denies an urgent request.
 * Either way the tenant is emailed.
 */
export function canApproveMaintenanceFromAccounting(claims: SessionClaims): boolean {
  return (
    Boolean(claims.organizationId) &&
    (canHandleTenantRequests(claims) ||
      (hasPermission(claims, 'invoice.create') && hasPermission(claims, 'payment.record')))
  );
}

export async function decideTenantRequest(
  claims: SessionClaims,
  requestId: string,
  input: OwnerDecisionInput,
  options: { accounting?: boolean } = {},
) {
  const accountingApproval =
    options.accounting === true &&
    input.action === 'approve' &&
    Boolean(input.charge) &&
    canApproveMaintenanceFromAccounting(claims);
  const departmentAccess =
    !canHandleTenantRequests(claims) &&
    !accountingApproval &&
    !input.charge &&
    ['in_progress', 'on_hold', 'complete', 'reply', 'charge_paid'].includes(input.action) &&
    (Object.keys(REQUEST_DEPARTMENTS) as RequestDepartment[]).some((department) =>
      canWorkDepartmentRequests(claims, department),
    );
  if (!canHandleTenantRequests(claims) && !accountingApproval && !departmentAccess)
    fail('forbidden');
  const note = input.note?.trim().slice(0, 1000) ?? '';
  if (
    (input.action === 'reject' || input.action === 'reply' || input.action === 'emergency_deny') &&
    !note
  ) {
    fail('tenant_request_invalid');
  }
  if (input.action === 'charge_paid' && !canRecordTenantPayments(claims)) fail('forbidden');
  if (input.charge) {
    if (input.action !== 'approve' || !/^\d{1,12}$/.test(input.charge.amountMinor)) {
      fail('tenant_charge_invalid');
    }
    if (input.charge.dueOn && !ISO_DATE.test(input.charge.dueOn)) fail('tenant_charge_invalid');
    if (BigInt(input.charge.amountMinor) <= 0n) fail('tenant_charge_invalid');
  }
  if (input.tenantPays && (input.action !== 'approve' || input.charge)) fail('tenant_charge_invalid');
  const orgId = claims.organizationId!;
  const policy = input.action === 'emergency_deny' ? await loadTenantPolicy(orgId) : null;
  const result = await withinViewerTenant(claims, async (tx) => {
    const paymentDays =
      input.action === 'approve' && input.charge
        ? await maintenanceDaysForApproval(tx as unknown as ElevatedTx)
        : 3;
    const [found] = await tx
      .select({ id: operationalRequests.id })
      .from(operationalRequests)
      .leftJoin(properties, eq(properties.id, operationalRequests.propertyId))
      .where(and(eq(operationalRequests.id, requestId), ownerScope(claims)))
      .limit(1);
    if (!found) fail('tenant_request_not_found');
    const [row] = await tx
      .select()
      .from(operationalRequests)
      .where(eq(operationalRequests.id, found.id))
      .for('update')
      .limit(1);
    if (!row) fail('tenant_request_not_found');
    if (!OPEN_TENANT_REQUEST.has(row.status) && input.action !== 'charge_paid') {
      fail('tenant_request_closed');
    }
    const data = meta(row.metadata);
    const request = tenantRequestFromRow(
      { ...row, unitCode: null, unitAr: null, unitEn: null },
      orgId,
    );
    if (departmentAccess && !canWorkRoutedRequest(claims, row.type, request)) fail('forbidden');
    if (
      row.type === 'maintenance' &&
      ['approve', 'reject', 'in_progress', 'on_hold', 'complete'].includes(input.action)
    ) {
      if (isMaintenanceOnly(claims) && !requestWasRouted(request)) fail('forbidden');
      if (
        input.action === 'in_progress' ||
        input.action === 'complete' ||
        (requestWasRouted(request) && (input.action === 'approve' || input.action === 'on_hold'))
      ) {
        fail('mw_use_workflow');
      }
    }
    if (
      input.action === 'complete' &&
      request.type === 'maintenance' &&
      closureProofMissing(request.media).length
    ) {
      fail('tenant_request_proof');
    }
    const now = new Date();
    let status: TenantRequestStatus =
      input.action === 'reply' ||
      input.action === 'emergency_confirm' ||
      input.action === 'emergency_deny' ||
      input.action === 'charge_paid'
        ? request.status
        : DECISION_STATUS[input.action];
    let effect: string | null = null;
    let priority = row.priority;

    if (input.action === 'emergency_confirm' || input.action === 'emergency_deny') {
      if (!request.emergency) fail('tenant_request_invalid');
      const confirmed = input.action === 'emergency_confirm';
      data.emergency = { ...request.emergency, verified: confirmed };
      if (confirmed) {
        effect = 'تحققت الإدارة من أن الحالة مستعجلة، وستُعالج بالأولوية.';
      } else {
        priority = 'normal';
        const blocked =
          request.leaseId &&
          row.requesterPartyId &&
          policy &&
          maintenanceBlockedByPolicy(policy, row.propertyId)
            ? (await leaseStatementsInTx(tx, orgId, [request.leaseId], row.requesterPartyId)).get(
                request.leaseId,
              )?.statement.arrears.totalMinor
            : null;
        if (blocked && blocked !== '0') {
          status = 'on_hold';
          effect =
            'لم تعتبر الإدارة الحالة مستعجلة؛ يُعامل كطلب صيانة عادي ويُستأنف بعد تسوية المبالغ المتأخرة عليك.';
        } else {
          effect = 'لم تعتبر الإدارة الحالة مستعجلة؛ يُعامل كطلب صيانة عادي.';
        }
      }
    }

    if (input.action === 'approve' && input.tenantPays) {
      if (request.type !== 'maintenance' || request.charge || request.tenantCost || !request.leaseId) {
        fail('tenant_charge_invalid');
      }
      data.tenantCost = {
        status: 'awaiting_assessment',
        requestedAt: now.toISOString(),
      };
      status = 'approved';
      effect = bilingualSystemNote(TENANT_PAYS_ASSESSMENT_NOTE.ar, TENANT_PAYS_ASSESSMENT_NOTE.en);
    }

    if (input.action === 'approve' && input.charge) {
      if (options.accounting && (request.type !== 'maintenance' || row.status !== 'pending')) {
        fail('tenant_request_closed');
      }
      if (request.type !== 'maintenance' || request.charge || !request.leaseId) {
        fail('tenant_charge_invalid');
      }
      if (!row.requesterPartyId) fail('tenant_charge_invalid');
      const [lease] = await tx
        .select({ currency: leases.currency, tenantPartyId: leases.tenantPartyId })
        .from(leases)
        .where(and(eq(leases.id, request.leaseId), eq(leases.organizationId, orgId)))
        .limit(1);
      if (!lease) fail('tenant_request_not_found');
      const expiresAt = maintenancePaymentDeadline(now, paymentDays);
      const dueOn = new Date(expiresAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
      const amount = BigInt(input.charge.amountMinor);
      const invoice = await insertChargeInvoice(tx, {
        orgId,
        actorUserId: claims.sub,
        leaseId: request.leaseId,
        tenantPartyId: lease.tenantPartyId,
        currency: lease.currency,
        category: 'maintenance',
        amountMinor: amount,
        dueOn,
        description: `تكلفة صيانة — ${row.subject}`.slice(0, 300),
        notes: `طلب المستأجر ${row.reference}`,
      });
      data.charge = {
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        amountMinor: amount.toString(),
        currency: lease.currency,
        payment: 'before_work',
        dueOn: invoice.dueOn,
        paidAt: null,
        expiresAt,
        paymentDays,
        paymentStartedAt: now.toISOString(),
      };
      const money = formatMoney(amount.toString(), lease.currency, 'ar');
      status = 'on_hold';
      const deadlineText = maintenanceTime(expiresAt, true);
      effect = `تمت الموافقة على الصيانة بتكلفة ${money} على المستأجر (فاتورة ${invoice.number})، ويبدأ التنفيذ بعد سدادها. آخر موعد للسداد ${deadlineText} (بتوقيت عُمان)؛ بعدها يُلغى الطلب والفاتورة تلقائياً إن لم تُسدد.`;
      await notifyInTx(tx as unknown as ElevatedTx, {
        orgId,
        aggregateType: 'invoice',
        aggregateId: invoice.id,
        audience: { rolesOf: { orgId, roles: ['finance_manager', 'accountant'] } },
        dedupeKey: `maintenance-invoice:${invoice.id}`,
        content: () => ({templateId: 'tenant-requests-neon-5',
          tone: 'invoice',
          subject: `مطلوب الدفع من المستأجر — فاتورة الصيانة ${invoice.number}`,
          title: 'فاتورة صيانة مطلوبة من المستأجر',
          lines: [
            `صدرت فاتورة الصيانة ${invoice.number} للطلب ${row.reference} بقيمة ${money}، والمطلوب دفعها من قبل المستأجر.`,
            `آخر موعد للسداد ${deadlineText} (بتوقيت عُمان).`,
          ],
          cta: { label: 'فتح المحاسبة', url: appLink('/ar/owner/accounting') },
        }),
      });
    }

    if (
      input.action === 'reject' &&
      request.type === 'maintenance' &&
      request.charge
    ) {
      return cancelMaintenanceInTx(tx as unknown as PaymentTx, {
        orgId,
        requestId: row.id,
        actorUserId: claims.sub,
        automatic: false,
        note,
        status: 'rejected',
      });
    }

    if (
      (input.action === 'in_progress' ||
        input.action === 'approve' ||
        input.action === 'complete') &&
      request.type === 'maintenance' &&
      request.charge &&
      !request.charge.paidAt &&
      (request.charge.payment === 'before_work' || request.charge.expiresAt)
    ) {
      fail('maintenance_payment_required');
    }

    if (input.action === 'charge_paid') {
      if (!request.charge) fail('tenant_request_not_found');
      if (request.charge.paidAt) fail('tenant_charge_paid');
      const lockedPayment = await lockMaintenancePayment(tx as unknown as PaymentTx, orgId, row.id);
      if (lockedPayment.invoice) {
        const deadline = chargeDeadline(lockedPayment.charge, lockedPayment.invoice.createdAt);
        if (
          deadline &&
          Date.now() >= new Date(deadline).getTime() &&
          meta(lockedPayment.charge.transfer).status !== 'pending' &&
          lockedPayment.invoice.paidMinor === 0n
        ) {
          fail('maintenance_payment_expired');
        }
      }
      return recordMaintenancePaymentInTx(tx as unknown as PaymentTx, {
        orgId,
        requestId: row.id,
        actorUserId: claims.sub,
        method: input.method ?? 'cash',
      });
    }

    if (input.action === 'approve' && requestChangesCheque(request.type) && request.chequeId) {
      const leaseId = request.leaseId;
      if (!leaseId) fail('tenant_request_invalid');
      const [chequeRow] = await tx
        .select({ id: cheques.id, leaseId: cheques.leaseId, dueOn: cheques.dueOn })
        .from(cheques)
        .where(
          and(
            eq(cheques.id, request.chequeId),
            eq(cheques.organizationId, orgId),
            eq(cheques.leaseId, leaseId),
            inArray(cheques.reviewStatus, [
              'pending',
              'accepted',
              'in_hand',
              'on_hold',
              'postponed',
            ]),
          ),
        )
        .limit(1);
      if (!chequeRow) fail('tenant_request_closed');
      if (request.type === 'cheque_postpone') {
        const date = input.date ?? request.proposedDate;
        if (!date || !ISO_DATE.test(date)) fail('tenant_request_invalid');
        await applyChequeOperationInTx(tx, claims, request.chequeId, 'postpone', {
          dueOn: date,
          notes: `أُجّل بطلب المستأجر ${row.reference}`,
        });
        effect = `أُجّل الشيك رقم ${request.chequeNumber ?? ''} إلى ${date.split('-').reverse().join('/')}.`;
        data.approvedDate = date;
      } else if (request.type === 'cheque_advance') {
        const date = input.date ?? request.proposedDate;
        if (!validGuideDate(date) || date >= String(chequeRow.dueOn)) {
          fail('tenant_request_invalid');
        }
        await applyChequeOperationInTx(tx, claims, request.chequeId, 'postpone', {
          dueOn: date,
          notes: `قُدّم موعده بطلب المستأجر ${row.reference}`,
        });
        effect = `قُدّم موعد الشيك رقم ${request.chequeNumber ?? ''} إلى ${date.split('-').reverse().join('/')}.`;
        data.approvedDate = date;
      } else if (request.type === 'cheque_stop') {
        await applyChequeOperationInTx(tx, claims, request.chequeId, 'cancel', {
          notes: `أُوقف بطلب المستأجر ${row.reference}`,
        });
        effect = `أُوقف الشيك رقم ${request.chequeNumber ?? ''}، وتبقى قيمته مستحقة عليك بطريقة سداد أخرى.`;
      }
      status = 'completed';
    }

    const previouslyRouted = requestWasRouted(request);
    const routeNow =
      !previouslyRouted &&
      (input.action === 'approve' ||
        input.action === 'in_progress' ||
        input.action === 'complete');
    const destination = requestDepartment(row.type);
    if (routeNow) {
      data.routing = {
        department: destination,
        approvedAt: now.toISOString(),
        approvedBy: claims.sub,
      };
    }

    const [actor] = await tx
      .select({ name: users.displayName })
      .from(users)
      .where(eq(users.id, claims.sub))
      .limit(1);
    const reply: TenantRequestReply = {
      at: now.toISOString(),
      by: 'owner',
      name: actor?.name ?? null,
      note: [note, effect].filter(Boolean).join(' — ') || '—',
      ...(status !== row.status ? { status } : {}),
    };
    await tx
      .update(operationalRequests)
      .set({
        status,
        priority,
        assignedToUserId: row.assignedToUserId ?? claims.sub,
        metadata: { ...data, replies: [...replies(data.replies), reply].slice(-REPLIES_MAX) },
        updatedAt: now,
        ...(status === 'completed' || status === 'rejected' ? { completedAt: now } : {}),
      })
      .where(eq(operationalRequests.id, row.id));
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'operational_request',
      resourceId: row.id,
      eventType: `tenant_request.${input.action}`,
      fromStatus: row.status,
      toStatus: status,
      metadata: {
        reference: row.reference,
        ...(effect ? { effect } : {}),
        ...(routeNow ? { department: destination } : {}),
      },
    });

    if (routeNow && status !== 'completed') {
      await notifyRequestDepartment(tx as unknown as ElevatedTx, {
        orgId,
        requestId: row.id,
        reference: row.reference,
        type: row.type,
        awaitingPayment: Boolean(input.charge),
        awaitingAssessment: Boolean(input.tenantPays),
      });
    } else if (routeNow && destination === 'accounting') {
      // Cheque changes applied on approval still need to reach accounting for follow-up.
      await notifyRequestDepartment(tx as unknown as ElevatedTx, {
        orgId,
        requestId: row.id,
        reference: row.reference,
        type: row.type,
      });
    }

    if (input.action === 'approve' && input.charge) {
      await queueMaintenancePaymentLink(tx as unknown as ElevatedTx, {
        orgId,
        requestId: row.id,
        actorUserId: claims.sub,
        resend: false,
        note,
      });
      return { id: row.id, status };
    }

    if (row.requesterPartyId) {
      const [tenant] = await tx
        .select({ email: parties.email, name: parties.displayName })
        .from(parties)
        .where(and(eq(parties.id, row.requesterPartyId), eq(parties.organizationId, orgId)))
        .limit(1);
      if (tenant?.email) {
        const typeLabel = tenantRequestTypeLabel(request.type, true);
        const verdict =
          input.action === 'approve' && input.tenantPays
            ? 'اعتمدت إدارة العقار طلب الصيانة على حسابك. سيقيّم فريق الصيانة الضرر ويحدد التكلفة، ثم يصلك المبلغ للسداد أو رفض الطلب.'
            : input.action === 'approve' && input.charge
            ? 'اعتمدت إدارة العقار طلب الصيانة. يرجى سداد تكلفة الصيانة قبل بدء التنفيذ، باستخدام البطاقة أو التحويل البنكي مع إرفاق إيصال التحويل.'
              : input.action === 'emergency_confirm'
                ? 'تحققت الإدارة من طلبك المستعجل.'
                : input.action === 'emergency_deny'
                  ? 'راجعت الإدارة طلبك المستعجل.'
                  : status === row.status
                    ? 'أضاف المالك رداً على طلبك.'
                    : status === 'approved' || status === 'completed'
                      ? 'وافق المالك على طلبك.'
                      : status === 'rejected'
                        ? 'رفض المالك طلبك.'
                        : status === 'in_progress'
                          ? 'بدأ المالك تنفيذ طلبك.'
                          : 'علّق المالك طلبك مؤقتاً.';
        const fixed = status === 'completed' && request.type === 'maintenance';
        const resolver = fixed
          ? request.media.find((item) => item.stage === 'selfie' && item.by === 'team')?.name
          : null;
        await queueEmail(tx, {templateId: 'tenant-requests-neon-6',
          orgId,
          requestId: row.id,
          recipient: tenant.email,
          name: tenant.name,
          subject: fixed
            ? `✅ تم إصلاح المشكلة — طلبك ${row.reference}`
            : `تحديث على طلبك ${row.reference}: ${typeLabel}`,
          title: fixed ? 'تم إنجاز أعمال الصيانة' : 'تحديث على طلبك',
          tone: fixed ? 'maintenance' : requestTone(request.type),
          details: [
            { label: 'رقم المرجع', value: row.reference },
            { label: 'النوع', value: typeLabel },
            { label: 'الحالة', value: tenantRequestStatusLabel(status, true) },
            ...(resolver ? [{ label: 'أنجز العمل', value: resolver }] : []),
            ...(request.charge
              ? [
                  {
                    label: 'تكلفة الصيانة',
                    value: formatMoney(request.charge.amountMinor, request.charge.currency, 'ar'),
                  },
                ]
              : []),
          ],
          lines: [
            fixed
              ? 'أنهى فريق الصيانة العمل، وأرفق صورة بعد الإصلاح وصورة سيلفي لمن أنجزه؛ تجدها في صفحة طلباتك.'
              : verdict,
            ...(effect ? [effect] : []),
            ...(note ? [`ملاحظة الإدارة: «${note}»`] : []),
          ],
          link: `${publicWebOrigin()}/ar/tenant/requests`,
          linkLabel: 'فتح طلباتي',
        });
      }
    }
    return { id: row.id, status };
  });
  sendQueuedEmailsSoon();
  return result;
}

/** Tenant requests still waiting for the landlord's answer, for the approvals bell. */
export async function tenantRequestApprovalItems(
  claims: SessionClaims,
): Promise<PendingApprovalItem[]> {
  if (!canHandleTenantRequests(claims)) return [];
  return withinViewerTenant(claims, async (tx) => {
    const rows = await tx
      .select({
        id: operationalRequests.id,
        reference: operationalRequests.reference,
        type: operationalRequests.type,
        createdAt: operationalRequests.createdAt,
        updatedAt: operationalRequests.updatedAt,
        status: operationalRequests.status,
        metadata: operationalRequests.metadata,
        propertyId: operationalRequests.propertyId,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        party: parties.displayName,
      })
      .from(operationalRequests)
      .leftJoin(properties, eq(properties.id, operationalRequests.propertyId))
      .leftJoin(units, eq(units.id, operationalRequests.unitId))
      .leftJoin(parties, eq(parties.id, operationalRequests.requesterPartyId))
      .where(
        and(
          ownerScope(claims),
          inArray(operationalRequests.status, [...OPEN_TENANT_REQUEST] as TenantRequestStatus[]),
        ),
      )
      .orderBy(desc(operationalRequests.updatedAt))
      .limit(50);
    return rows
      .filter((row) => {
        if (row.status === 'pending') return true;
        const replies = Array.isArray((row.metadata as { replies?: unknown })?.replies)
          ? ((row.metadata as { replies: Array<{ by?: string }> }).replies ?? [])
          : [];
        return replies.at(-1)?.by === 'tenant';
      })
      .map((row) => ({
        kind: 'tenant_request' as const,
        id: row.id,
        reference: row.reference,
        propertyId: row.propertyId ?? '',
        propertyNameAr: row.propertyNameAr ?? '',
        propertyNameEn: row.propertyNameEn,
        unitCode: row.unitCode,
        party: row.party,
        contractType: null,
        fromOn: null,
        requestedAt: row.updatedAt.toISOString(),
        requestType: row.type,
        unread: row.status === 'pending' ? 0 : 1,
      }));
  });
}

const DATA_URL = /^data:([^;,]+);base64,(.+)$/;

async function requestPhotoInTx(
  tx: Tx,
  orgId: string,
  metadata: unknown,
  index: number,
): Promise<string | null> {
  const eventId = meta(metadata).photosEventId;
  if (typeof eventId !== 'string') return null;
  return withElevatedRead(tx, async () => {
    const [event] = await tx
      .select({
        value: sql<string | null>`${workflowEvents.metadata}->'photos'->>${sql.raw(String(index))}`,
      })
      .from(workflowEvents)
      .where(and(eq(workflowEvents.id, eventId), eq(workflowEvents.organizationId, orgId)))
      .limit(1);
    return event?.value ?? null;
  });
}

/** One photo the tenant attached, for the tenant themselves or the landlord's people in scope. */
export async function readTenantRequestPhoto(
  claims: SessionClaims,
  requestId: string,
  index: number,
): Promise<{ mimeType: string; bytes: Buffer } | null> {
  if (!Number.isInteger(index) || index < 0 || index >= TENANT_REQUEST_PHOTOS_MAX) return null;
  const link = await findTenancyRequestLink(claims.sub, requestId);
  let dataUrl: string | null = null;
  if (link) {
    dataUrl = await withinTenancyLink(claims.sub, link, async (tx) => {
      const [row] = await tx
        .select({ metadata: operationalRequests.metadata })
        .from(operationalRequests)
        .where(
          and(
            eq(operationalRequests.id, requestId),
            eq(operationalRequests.organizationId, link.organizationId),
            eq(operationalRequests.requesterPartyId, link.partyId),
          ),
        )
        .limit(1);
      return row ? requestPhotoInTx(tx, link.organizationId, row.metadata, index) : null;
    });
  } else if (canHandleTenantRequests(claims) || hasAnyDepartmentAccess(claims)) {
    const orgId = claims.organizationId!;
    dataUrl = await withinViewerTenant(claims, async (tx) => {
      const [row] = await tx
        .select({ request: operationalRequests })
        .from(operationalRequests)
        .leftJoin(properties, eq(properties.id, operationalRequests.propertyId))
        .where(and(eq(operationalRequests.id, requestId), ownerScope(claims)))
        .limit(1);
      if (!row) return null;
      if (
        !canHandleTenantRequests(claims) &&
        !canWorkRoutedRequest(
          claims,
          row.request.type,
          tenantRequestFromRow(
            { ...row.request, unitCode: null, unitAr: null, unitEn: null },
            orgId,
          ),
        )
      )
        return null;
      return requestPhotoInTx(tx, orgId, row.request.metadata, index);
    });
  }
  const parsed = dataUrl && REQUEST_IMAGE.test(dataUrl) ? DATA_URL.exec(dataUrl) : null;
  if (!parsed) return null;
  return { mimeType: parsed[1]!, bytes: Buffer.from(parsed[2]!, 'base64') };
}

type RequestRow = typeof operationalRequests.$inferSelect;
type MediaSide = 'tenant' | 'team';

/**
 * Runs `work` on one tenant request for whoever may see it: the tenant who sent it (in their own
 * session) or the landlord's people in scope. `side` limits who qualifies.
 */
async function onVisibleRequest<T>(
  claims: SessionClaims,
  requestId: string,
  side: MediaSide | 'either',
  work: (
    tx: Tx,
    row: RequestRow,
    viewer: { side: MediaSide; partyId: string | null },
  ) => Promise<T>,
  options: { lock?: boolean } = {},
): Promise<T | null> {
  const lock = options.lock ?? true;
  const link = side === 'team' ? null : await findTenancyRequestLink(claims.sub, requestId);
  if (link) {
    return withinTenancyLink(claims.sub, link, async (tx) => {
      const query = tx
        .select()
        .from(operationalRequests)
        .where(
          and(
            eq(operationalRequests.id, requestId),
            eq(operationalRequests.organizationId, link.organizationId),
            eq(operationalRequests.requesterPartyId, link.partyId),
            eq(operationalRequests.source, TENANT_REQUEST_SOURCE),
          ),
        );
      const [row] = await (lock ? query.for('update') : query).limit(1);
      return row ? work(tx, row, { side: 'tenant', partyId: link.partyId }) : null;
    });
  }
  if (side === 'tenant' || (!canHandleTenantRequests(claims) && !hasAnyDepartmentAccess(claims)))
    return null;
  return withinViewerTenant(claims, async (tx) => {
    const [found] = await tx
      .select({ id: operationalRequests.id })
      .from(operationalRequests)
      .leftJoin(properties, eq(properties.id, operationalRequests.propertyId))
      .where(and(eq(operationalRequests.id, requestId), ownerScope(claims)))
      .limit(1);
    if (!found) return null;
    const query = tx.select().from(operationalRequests).where(eq(operationalRequests.id, found.id));
    const [row] = await (lock ? query.for('update') : query).limit(1);
    if (
      row &&
      !canHandleTenantRequests(claims) &&
      !canWorkRoutedRequest(
        claims,
        row.type,
        tenantRequestFromRow({ ...row, unitCode: null, unitAr: null, unitEn: null }, claims.organizationId!),
      )
    )
      return null;
    return row ? work(tx, row, { side: 'team', partyId: null }) : null;
  });
}

export async function canReadRoutedRequestBackground(
  claims: SessionClaims,
  requestId: string,
): Promise<boolean> {
  if (!canWorkDepartmentRequests(claims, 'accounting')) return false;
  const orgId = claims.organizationId!;
  return withinViewerTenant(claims, async (tx) => {
    const [row] = await tx
      .select({ request: operationalRequests })
      .from(operationalRequests)
      .leftJoin(properties, eq(properties.id, operationalRequests.propertyId))
      .where(and(eq(operationalRequests.id, requestId), ownerScope(claims)))
      .limit(1);
    if (!row) return false;
    return canWorkRoutedRequest(
      claims,
      row.request.type,
      tenantRequestFromRow({ ...row.request, unitCode: null, unitAr: null, unitEn: null }, orgId),
    );
  });
}

function hasAnyDepartmentAccess(claims: SessionClaims): boolean {
  return (Object.keys(REQUEST_DEPARTMENTS) as RequestDepartment[]).some((department) =>
    canWorkDepartmentRequests(claims, department),
  );
}

type SniffedMedia = { kind: 'photo' | 'video'; mime: string; ext: string };

/** The real file type from its first bytes; the browser's Content-Type is never trusted. */
export function sniffRequestMedia(bytes: Buffer): SniffedMedia | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: 'photo', mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    bytes.length >= 8 &&
    bytes.readUInt32BE(0) === 0x89504e47 &&
    bytes.readUInt32BE(4) === 0x0d0a1a0a
  ) {
    return { kind: 'photo', mime: 'image/png', ext: 'png' };
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { kind: 'photo', mime: 'image/webp', ext: 'webp' };
  }
  if (bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp') {
    return bytes.toString('ascii', 8, 12) === 'qt  '
      ? { kind: 'video', mime: 'video/quicktime', ext: 'mov' }
      : { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  }
  if (bytes.length >= 4 && bytes.readUInt32BE(0) === 0x1a45dfa3) {
    return { kind: 'video', mime: 'video/webm', ext: 'webm' };
  }
  return null;
}

/**
 * Adds a photo or a short video to a request. The tenant adds to what they reported; the
 * maintenance team adds photos or videos while working, and the closing proof: a photo of the
 * fixed problem and a selfie of whoever fixed it. Videos go to private object storage when it is
 * set up, otherwise they are kept with the request's history.
 */
export async function addTenantRequestMedia(
  claims: SessionClaims,
  requestId: string,
  input: { bytes: Buffer; stage: RequestMediaStage; side: MediaSide },
): Promise<{ id: string; kind: 'photo' | 'video' }> {
  const sniffed = sniffRequestMedia(input.bytes);
  if (!sniffed) fail('tenant_request_media');
  const limit = sniffed.kind === 'video' ? REQUEST_VIDEO_MAX_BYTES : REQUEST_PHOTO_UPLOAD_MAX_BYTES;
  if (input.bytes.byteLength < 1 || input.bytes.byteLength > limit) fail('tenant_request_media');
  if ((input.side === 'tenant') !== (input.stage === 'report')) fail('tenant_request_media');
  if ((input.stage === 'after' || input.stage === 'selfie') && sniffed.kind !== 'photo') {
    fail('tenant_request_media');
  }
  if (input.side === 'team' && !canHandleTenantRequests(claims)) fail('forbidden');

  const mediaId = randomUUID();
  let stored: Record<string, unknown>;
  if (sniffed.kind === 'photo') {
    const branded = await brandUploadedPhoto(
      `data:${sniffed.mime};base64,${input.bytes.toString('base64')}`,
      HANDOVER_PHOTO_MAX,
    );
    const parsed = DATA_URL.exec(branded);
    if (!parsed || branded.length > HANDOVER_PHOTO_MAX * 2) fail('tenant_request_media');
    stored = { storage: 'inline', mime: parsed[1], data: parsed[2] };
  } else {
    stored = { storage: 'pending', mime: sniffed.mime };
  }

  const prepared = await onVisibleRequest(
    claims,
    requestId,
    input.side,
    async (_tx, row) => {
      if (!OPEN_TENANT_REQUEST.has(row.status)) fail('tenant_request_closed');
      const type = tenantRequestFromRow(
        { ...row, unitCode: null, unitAr: null, unitEn: null },
        row.organizationId,
      );
      if (input.side === 'tenant' ? !requestTakesPhotos(type.type) : type.type !== 'maintenance') {
        fail('tenant_request_invalid');
      }
      if (type.media.length >= REQUEST_MEDIA_MAX) fail('tenant_request_media');
      return { orgId: row.organizationId };
    },
    { lock: false },
  );
  if (!prepared) fail('tenant_request_not_found');

  if (sniffed.kind === 'video') {
    if (s3BucketsReady()) {
      const key = `org/${prepared.orgId}/requests/${requestId}/${mediaId}.${sniffed.ext}`;
      try {
        await putPrivateObject(key, input.bytes, sniffed.mime);
        stored = { storage: 's3', mime: sniffed.mime, key };
      } catch (error) {
        console.error('request video upload failed', error instanceof Error ? error.message : '');
        stored = { storage: 'inline', mime: sniffed.mime, data: input.bytes.toString('base64') };
      }
    } else {
      stored = { storage: 'inline', mime: sniffed.mime, data: input.bytes.toString('base64') };
    }
  }

  const result = await onVisibleRequest(claims, requestId, input.side, async (tx, row, viewer) => {
    if (!OPEN_TENANT_REQUEST.has(row.status)) fail('tenant_request_closed');
    const request = tenantRequestFromRow(
      { ...row, unitCode: null, unitAr: null, unitEn: null },
      row.organizationId,
    );
    if (request.media.length >= REQUEST_MEDIA_MAX) fail('tenant_request_media');
    const orgId = row.organizationId;
    let name: string | null;
    if (viewer.side === 'tenant' && viewer.partyId) {
      const [party] = await tx
        .select({ name: parties.displayName })
        .from(parties)
        .where(eq(parties.id, viewer.partyId))
        .limit(1);
      name = party?.name ?? null;
    } else {
      const [user] = await tx
        .select({ name: users.displayName })
        .from(users)
        .where(eq(users.id, claims.sub))
        .limit(1);
      name = user?.name ?? null;
    }
    const [event] = await tx
      .insert(workflowEvents)
      .values({
        organizationId: orgId,
        actorUserId: claims.sub,
        resourceType: 'operational_request',
        resourceId: row.id,
        eventType: 'tenant_request.media',
        metadata: {
          reference: row.reference,
          mediaId,
          kind: sniffed.kind,
          stage: input.stage,
          ...stored,
        },
      })
      .returning({ id: workflowEvents.id });
    const entry = {
      id: mediaId,
      eventId: event!.id,
      kind: sniffed.kind,
      stage: input.stage,
      by: viewer.side,
      name,
      at: new Date().toISOString(),
    };
    await tx
      .update(operationalRequests)
      .set({
        metadata: sql`jsonb_set(${operationalRequests.metadata}, '{media}', coalesce(${operationalRequests.metadata}->'media', '[]'::jsonb) || ${JSON.stringify([entry])}::jsonb)`,
        updatedAt: new Date(),
      })
      .where(eq(operationalRequests.id, row.id));

    if (viewer.side === 'tenant') {
      const people = await ownerRecipients(tx, orgId, row.propertyId);
      for (const person of people) {
        await queueEmail(tx, {templateId: 'tenant-requests-neon-7',
          orgId,
          requestId: row.id,
          recipient: person.email,
          name: person.name,
          subject: `${sniffed.kind === 'video' ? '🎬 مقطع فيديو جديد' : '📷 صورة جديدة'} على الطلب ${row.reference}`,
          title:
            sniffed.kind === 'video'
              ? 'أرسل المستأجر مقطع فيديو يوضّح المشكلة'
              : 'أرسل المستأجر صورة إضافية',
          tone: requestTone(row.type),
          details: [
            { label: 'رقم الطلب', value: row.reference },
            { label: 'المستأجر', value: name ?? '—' },
          ],
          lines: ['يرجى فتح الطلب للاطلاع على المرفقات الجديدة.'],
          link: `${publicWebOrigin()}/ar/owner/${row.type === 'maintenance' ? 'maintenance' : 'tenant-requests'}?focus=${row.id}`,
          linkLabel: 'فتح الطلب',
        });
      }
    }
    return { id: mediaId, kind: sniffed.kind };
  });
  if (!result) fail('tenant_request_not_found');
  sendQueuedEmailsSoon();
  return result;
}

/** One photo or video added to a request, for the tenant who sent it or the landlord's people. */
export async function readTenantRequestMedia(
  claims: SessionClaims,
  requestId: string,
  mediaId: string,
): Promise<{ mimeType: string; bytes: Buffer } | null> {
  const found = await onVisibleRequest(
    claims,
    requestId,
    'either',
    async (tx, row) => {
      const entries = meta(row.metadata).media;
      const entry = Array.isArray(entries)
        ? (entries as Array<Record<string, unknown>>).find((item) => item?.id === mediaId)
        : undefined;
      const eventId = typeof entry?.eventId === 'string' ? entry.eventId : null;
      if (!eventId) return null;
      return withElevatedRead(tx, async () => {
        const [event] = await tx
          .select({ metadata: workflowEvents.metadata })
          .from(workflowEvents)
          .where(
            and(
              eq(workflowEvents.id, eventId),
              eq(workflowEvents.organizationId, row.organizationId),
              eq(workflowEvents.resourceId, row.id),
            ),
          )
          .limit(1);
        return event ? meta(event.metadata) : null;
      });
    },
    { lock: false },
  );
  if (!found || typeof found.mime !== 'string') return null;
  if (found.storage === 'inline' && typeof found.data === 'string') {
    return { mimeType: found.mime, bytes: Buffer.from(found.data, 'base64') };
  }
  if (found.storage === 's3' && typeof found.key === 'string') {
    const bytes = await readPrivateObject(found.key);
    return bytes ? { mimeType: found.mime, bytes } : null;
  }
  return null;
}
