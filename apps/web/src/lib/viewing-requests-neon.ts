import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  addresses,
  memberships,
  parties,
  properties,
  units,
  users,
  viewingRequests,
  workflowEvents,
  type Database,
} from '@bhd-r/db';
import { appLink, notifyByEmail } from '@/lib/email-notify';
import {
  googleMapsEmbedSrc,
  googleMapsLinkFromCoords,
  parseGoogleMapsUrl,
} from '@/lib/parse-google-maps-url';
import { ownerPartyScope, withinViewerTenant } from '@/lib/portal-ops-data';
import type { PendingApprovalItem } from '@/lib/pending-approvals-shared';
import { loadPropertyLocation } from '@/lib/property-location-neon';
import { maskedPersonName } from '@/lib/rent-documents';
import {
  issueViewingPassToken,
  openViewingPassToken,
  randomViewingPin,
  randomViewingUsername,
} from '@/lib/viewing-pass';
import type {
  ViewingGuestDecision,
  ViewingGuestPass,
  ViewingRequestDetail,
  ViewingTimelineEntry,
} from '@/lib/viewing-requests-shared';

export type { ViewingRequestDetail, ViewingGuestPass, ViewingTimelineEntry };

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Legacy passes stored the long WEB-… reference as the username; those need a short code. */
function needsShortViewingUsername(username: string | null | undefined): boolean {
  if (!username) return true;
  return username.length > 12 || /^WEB-/i.test(username);
}

async function allocateViewingUsername(tx: Tx, organizationId: string): Promise<string> {
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate = randomViewingUsername();
    const [hit] = await tx
      .select({ id: viewingRequests.id })
      .from(viewingRequests)
      .where(
        and(
          eq(viewingRequests.organizationId, organizationId),
          eq(viewingRequests.accessUsername, candidate),
        ),
      )
      .limit(1);
    if (!hit) return candidate;
  }
  fail('viewing_username_exhausted');
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return typeof value === 'string' ? value : value.toISOString();
}

function fail(code: string): never {
  throw new Error(code);
}

function formatPropertyAddress(parts: {
  buildingNumber: string | null;
  street: string | null;
  area: string | null;
  city: string | null;
  wilayat: string | null;
  governorate: string | null;
}): string | null {
  const line = [
    parts.buildingNumber ? `مبنى ${parts.buildingNumber}` : null,
    parts.street,
    parts.area,
    parts.city,
    parts.wilayat,
    parts.governorate,
  ]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join('، ');
  return line || null;
}

/** Phone from the staff member's linked party card (team identity). */
async function staffContactPhone(
  tx: Pick<Tx, 'select'>,
  orgId: string,
  userId: string,
): Promise<string | null> {
  const rows = await tx
    .select({ phone: parties.phone })
    .from(memberships)
    .innerJoin(parties, and(eq(parties.id, memberships.partyId), eq(parties.organizationId, orgId)))
    .where(
      and(
        eq(memberships.organizationId, orgId),
        eq(memberships.userId, userId),
        eq(memberships.status, 'active'),
      ),
    )
    .limit(8);
  for (const row of rows) {
    const phone = row.phone?.trim();
    if (phone) return phone;
  }
  return null;
}

async function propertyDirections(
  tx: Pick<Tx, 'select'>,
  orgId: string,
  propertyId: string,
): Promise<{
  address: string | null;
  mapsUrl: string | null;
  mapEmbedSrc: string | null;
}> {
  const [row] = await tx
    .select({
      buildingNumber: addresses.buildingNumber,
      street: addresses.street,
      area: addresses.area,
      city: addresses.city,
      wilayat: addresses.wilayat,
      governorate: addresses.governorate,
      latitude: sql<
        number | string | null
      >`case when ${addresses.location} is not null then ST_Y(${addresses.location}::geometry) end`,
      longitude: sql<
        number | string | null
      >`case when ${addresses.location} is not null then ST_X(${addresses.location}::geometry) end`,
    })
    .from(properties)
    .innerJoin(addresses, eq(addresses.id, properties.addressId))
    .where(and(eq(properties.id, propertyId), eq(properties.organizationId, orgId)))
    .limit(1);
  const address = row ? formatPropertyAddress(row) : null;
  const location = await loadPropertyLocation(tx, orgId, propertyId);
  let mapsUrl = location?.mapsUrl ?? null;
  let latitude: number | null = null;
  let longitude: number | null = null;
  if (row) {
    const lat = row.latitude == null || row.latitude === '' ? null : Number(row.latitude);
    const lng = row.longitude == null || row.longitude === '' ? null : Number(row.longitude);
    if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
      latitude = lat;
      longitude = lng;
      if (!mapsUrl) mapsUrl = googleMapsLinkFromCoords(lat, lng);
    }
  }
  if ((latitude == null || longitude == null) && mapsUrl) {
    const parsed = parseGoogleMapsUrl(mapsUrl);
    if (parsed) {
      latitude = parsed.latitude;
      longitude = parsed.longitude;
    }
  }
  const mapEmbedSrc =
    latitude != null && longitude != null ? googleMapsEmbedSrc(latitude, longitude) : null;
  return { address, mapsUrl, mapEmbedSrc };
}

async function appendViewingEvent(
  tx: Tx,
  input: {
    organizationId: string;
    viewingId: string;
    actorUserId?: string | null;
    eventType: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    note?: string | null;
    metadata?: Record<string, unknown>;
  },
) {
  await tx.insert(workflowEvents).values({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId ?? null,
    resourceType: 'viewing_request',
    resourceId: input.viewingId,
    eventType: input.eventType,
    fromStatus: input.fromStatus ?? null,
    toStatus: input.toStatus ?? null,
    note: input.note?.trim().slice(0, 2000) || null,
    metadata: input.metadata ?? {},
  });
}

function timelineSource(
  eventType: string,
  metadata: Record<string, unknown> | null | undefined,
  hasActor: boolean,
): ViewingTimelineEntry['source'] {
  const metaSource = typeof metadata?.source === 'string' ? metadata.source : '';
  if (metaSource === 'guest_pass' || eventType.startsWith('viewing.guest_')) return 'guest';
  if (eventType === 'viewing.checked_in' || metaSource === 'gate') return 'guard';
  if (hasActor) return 'staff';
  return 'system';
}

async function loadViewingTimeline(
  tx: Tx,
  organizationId: string,
  viewingId: string,
  fallback: {
    createdAt: Date;
    scheduledAt: Date | null;
    arrivedAt: Date | null;
    guestDecisionAt: Date | null;
    completedAt: Date | null;
    status: string;
    prospectName: string;
    viewingContactName: string | null;
    notes: string | null;
    guestDecision: string | null;
  },
): Promise<ViewingTimelineEntry[]> {
  const rows = await tx
    .select({
      id: workflowEvents.id,
      occurredAt: workflowEvents.occurredAt,
      eventType: workflowEvents.eventType,
      fromStatus: workflowEvents.fromStatus,
      toStatus: workflowEvents.toStatus,
      note: workflowEvents.note,
      metadata: workflowEvents.metadata,
      actorName: users.displayName,
    })
    .from(workflowEvents)
    .leftJoin(users, eq(users.id, workflowEvents.actorUserId))
    .where(
      and(
        eq(workflowEvents.organizationId, organizationId),
        eq(workflowEvents.resourceType, 'viewing_request'),
        eq(workflowEvents.resourceId, viewingId),
      ),
    )
    .orderBy(asc(workflowEvents.occurredAt))
    .limit(120);

  if (rows.length) {
    return rows.map((row) => {
      const metadata = (row.metadata ?? {}) as Record<string, unknown>;
      return {
        id: row.id,
        at: row.occurredAt.toISOString(),
        eventType: row.eventType,
        fromStatus: row.fromStatus,
        toStatus: row.toStatus,
        note: row.note,
        actorName: row.actorName,
        source: timelineSource(row.eventType, metadata, Boolean(row.actorName)),
      };
    });
  }

  /** Legacy rows before workflow logging — reconstruct a readable history. */
  const out: ViewingTimelineEntry[] = [
    {
      id: `${viewingId}:requested`,
      at: fallback.createdAt.toISOString(),
      eventType: 'viewing.requested',
      fromStatus: null,
      toStatus: 'requested',
      note: null,
      actorName: fallback.prospectName,
      source: 'guest',
    },
  ];
  if (fallback.scheduledAt) {
    out.push({
      id: `${viewingId}:scheduled`,
      at: fallback.scheduledAt.toISOString(),
      eventType: 'viewing.scheduled',
      fromStatus: 'requested',
      toStatus: 'scheduled',
      note: null,
      actorName: null,
      source: 'staff',
    });
  }
  if (fallback.arrivedAt) {
    out.push({
      id: `${viewingId}:arrived`,
      at: fallback.arrivedAt.toISOString(),
      eventType: 'viewing.checked_in',
      fromStatus: 'scheduled',
      toStatus: 'scheduled',
      note: null,
      actorName: fallback.viewingContactName,
      source: 'guard',
    });
  }
  if (fallback.guestDecisionAt) {
    out.push({
      id: `${viewingId}:decision`,
      at: fallback.guestDecisionAt.toISOString(),
      eventType: 'viewing.guest_decision',
      fromStatus: 'scheduled',
      toStatus: fallback.status === 'completed' ? 'completed' : fallback.status,
      note: fallback.guestDecision,
      actorName: fallback.prospectName,
      source: 'guest',
    });
  }
  if (fallback.completedAt && fallback.status !== 'scheduled' && !fallback.guestDecisionAt) {
    out.push({
      id: `${viewingId}:closed`,
      at: fallback.completedAt.toISOString(),
      eventType: 'viewing.status_changed',
      fromStatus: 'scheduled',
      toStatus: fallback.status,
      note: null,
      actorName: null,
      source: 'system',
    });
  }
  if (fallback.notes) {
    for (const [index, chunk] of fallback.notes.split(/\n\n—\n/).entries()) {
      const text = chunk.trim();
      if (!text) continue;
      out.push({
        id: `${viewingId}:note:${index}`,
        at: fallback.completedAt?.toISOString() ?? fallback.createdAt.toISOString(),
        eventType: 'viewing.note',
        fromStatus: null,
        toStatus: null,
        note: text.slice(0, 2000),
        actorName: null,
        source: 'system',
      });
    }
  }
  return out;
}

function mapDetail(
  row: {
    id: string;
    reference: string;
    status: string;
    channel: string;
    notes: string | null;
    preferredAt: Date | null;
    scheduledAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
    unitId: string;
    unitCode: string;
    propertyId: string;
    propertyNameAr: string;
    propertyNameEn: string | null;
    prospectPartyId: string;
    prospectName: string;
    prospectEmail: string | null;
    prospectPhone: string | null;
    accessUsername: string | null;
    accessPin: string | null;
    arrivedAt: Date | null;
    guestDecision: string | null;
    guestDecisionAt: Date | null;
    viewingContactUserId: string | null;
    viewingContactName: string | null;
    viewingContactPhone: string | null;
    propertyAddress: string | null;
    propertyMapsUrl: string | null;
  },
  canManage: boolean,
  timeline: ViewingTimelineEntry[] = [],
): ViewingRequestDetail {
  let token: string | null = null;
  if (row.accessUsername && row.accessPin && row.scheduledAt) {
    try {
      const until = Math.max(
        row.scheduledAt.getTime() + 36 * 60 * 60 * 1000,
        Date.now() + 7 * 24 * 60 * 60 * 1000,
      );
      token = issueViewingPassToken(row.id, new Date(until));
    } catch {
      token = null;
    }
  }
  const canSchedule = Boolean(row.viewingContactUserId && row.viewingContactPhone?.trim());
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    channel: row.channel,
    notes: row.notes,
    preferredAt: iso(row.preferredAt),
    scheduledAt: iso(row.scheduledAt),
    completedAt: iso(row.completedAt),
    createdAt: iso(row.createdAt) ?? '',
    unitId: row.unitId,
    unitCode: row.unitCode,
    propertyId: row.propertyId,
    propertyNameAr: row.propertyNameAr,
    propertyNameEn: row.propertyNameEn,
    prospectPartyId: row.prospectPartyId,
    prospectName: row.prospectName,
    prospectEmail: row.prospectEmail,
    prospectPhone: row.prospectPhone,
    canManage,
    accessUsername: row.accessUsername,
    accessPin: row.accessPin,
    arrivedAt: iso(row.arrivedAt),
    guestDecision: (row.guestDecision as ViewingGuestDecision | null) ?? null,
    guestDecisionAt: iso(row.guestDecisionAt),
    passPath: token ? `/viewing-pass?t=${encodeURIComponent(token)}` : null,
    gatePath: token ? `/viewing-gate?t=${encodeURIComponent(token)}` : null,
    viewingContactUserId: row.viewingContactUserId,
    viewingContactName: row.viewingContactName,
    viewingContactPhone: row.viewingContactPhone,
    propertyAddress: row.propertyAddress,
    propertyMapsUrl: row.propertyMapsUrl,
    canSchedule,
    timeline,
  };
}

/** Email the property's managers when a guest submits a viewing request. */
export async function notifyOwnersOfViewingRequest(input: {
  viewingId: string;
  organizationId: string;
  unitId: string;
  reference: string;
}): Promise<void> {
  const { elevatedTx, rowsOf } = await import('@/lib/elevated-db');
  const { sql } = await import('drizzle-orm');
  try {
    const facts = await elevatedTx(async (tx) => {
      const rows = rowsOf<{
        property_id: string;
        property_name_ar: string;
        property_name_en: string | null;
        unit_code: string;
        prospect_name: string | null;
        prospect_party_id: string | null;
      }>(
        await tx.execute(sql`
          select p.id as property_id, p.name_ar as property_name_ar, p.name_en as property_name_en,
                 u.code as unit_code, pt.display_name as prospect_name,
                 vr.prospect_party_id::text as prospect_party_id
          from viewing_requests vr
          join units u on u.id = vr.unit_id
          join properties p on p.id = u.property_id
          left join parties pt on pt.id = vr.prospect_party_id
          where vr.id = ${input.viewingId}::uuid
          limit 1`),
      );
      return rows[0] ?? null;
    });
    if (!facts) return;
    await notifyByEmail({
      orgId: input.organizationId,
      aggregateType: 'viewing_request',
      aggregateId: input.viewingId,
      audience: {
        managersOf: { orgId: input.organizationId, propertyId: facts.property_id },
      },
      dedupeKey: `viewing-requested:${input.viewingId}`,
      content: () => ({templateId: 'viewing-requests-neon-1',
        tone: 'booking',
        subject: `طلب معاينة جديد — ${input.reference}`,
        title: 'طلب معاينة جديد',
        intro: facts.prospect_name
          ? `${facts.prospect_name} طلب معاينة الوحدة ${facts.unit_code} في ${facts.property_name_ar}.`
          : `وصل طلب معاينة للوحدة ${facts.unit_code} في ${facts.property_name_ar}.`,
        details: [
          { label: 'المرجع', value: input.reference },
          { label: 'العقار', value: facts.property_name_ar },
          { label: 'الوحدة', value: facts.unit_code },
        ],
        cta: {
          label: 'فتح طلب المعاينة',
          url: appLink(`/ar/owner/bookings/viewings/${input.viewingId}`),
        },
      }),
    });
    if (facts.prospect_party_id) {
      await notifyByEmail({
        orgId: input.organizationId,
        aggregateType: 'viewing_request',
        aggregateId: input.viewingId,
        audience: { parties: [facts.prospect_party_id] },
        dedupeKey: `viewing-requested-guest:${input.viewingId}`,
        content: () => ({templateId: 'viewing-requests-neon-2',
          tone: 'booking',
          subject: `استلمنا طلب المعاينة — ${input.reference} · Viewing request received`,
          title: 'استلمنا طلب المعاينة · Viewing request received',
          intro: `وصل طلبك لمعاينة الوحدة ${facts.unit_code} في ${facts.property_name_ar}. سنخطرك عند اعتماد الموعد مع بيانات الدخول والموقع.`,
          lines: [
            '— English —',
            `We received your request to view unit ${facts.unit_code} at ${facts.property_name_ar}. We will notify you when the appointment is confirmed, with access details and directions.`,
          ],
          details: [
            { label: 'المرجع / Ref', value: input.reference },
            { label: 'العقار / Property', value: facts.property_name_ar },
            { label: 'الوحدة / Unit', value: facts.unit_code },
          ],
          cta: {
            label: 'حجوزاتي · My bookings',
            url: appLink('/ar/tenant/reservations'),
          },
          footnote: 'أُرسلت لأنك قدّمت طلب معاينة. · Sent because you submitted a viewing request.',
        }),
      });
    }
  } catch (error) {
    console.error('viewing owner notify failed', error);
  }
}

/** Resolve a viewing by reference (+ unit) for owner notification after Nest create. */
export async function findViewingNotifyTarget(
  reference: string,
  unitId?: string | null,
): Promise<{
  viewingId: string;
  unitId: string;
  reference: string;
  organizationId: string;
} | null> {
  const { elevatedTx, rowsOf } = await import('@/lib/elevated-db');
  const { sql } = await import('drizzle-orm');
  return elevatedTx(async (tx) => {
    const rows = rowsOf<{
      id: string;
      unit_id: string;
      reference: string;
      organization_id: string;
    }>(
      await tx.execute(
        unitId
          ? sql`
        select id, unit_id, reference, organization_id from viewing_requests
        where reference = ${reference} and unit_id = ${unitId}::uuid
        order by created_at desc limit 1`
          : sql`
        select id, unit_id, reference, organization_id from viewing_requests
        where reference = ${reference}
        order by created_at desc limit 1`,
      ),
    );
    const row = rows[0];
    return row
      ? {
          viewingId: row.id,
          unitId: row.unit_id,
          reference: row.reference,
          organizationId: row.organization_id,
        }
      : null;
  });
}

export async function loadViewingRequestForStaff(
  claims: SessionClaims,
  viewingId: string,
): Promise<ViewingRequestDetail | null> {
  if (!hasPermission(claims, 'viewing.read')) fail('forbidden');
  if (!claims.organizationId) fail('forbidden');
  const ownerPartyId = ownerPartyScope(claims);

  return withinViewerTenant(claims, async (tx) => {
    const rows = await tx
      .select({
        id: viewingRequests.id,
        reference: viewingRequests.reference,
        status: viewingRequests.status,
        channel: viewingRequests.channel,
        notes: viewingRequests.notes,
        preferredAt: viewingRequests.preferredAt,
        scheduledAt: viewingRequests.scheduledAt,
        completedAt: viewingRequests.completedAt,
        createdAt: viewingRequests.createdAt,
        unitId: viewingRequests.unitId,
        unitCode: units.code,
        propertyId: properties.id,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        prospectPartyId: viewingRequests.prospectPartyId,
        prospectName: parties.displayName,
        prospectEmail: parties.email,
        prospectPhone: parties.phone,
        accessUsername: viewingRequests.accessUsername,
        accessPin: viewingRequests.accessPin,
        arrivedAt: viewingRequests.arrivedAt,
        guestDecision: viewingRequests.guestDecision,
        guestDecisionAt: viewingRequests.guestDecisionAt,
        viewingContactUserId: properties.viewingContactUserId,
        viewingContactName: users.displayName,
        assignedToUserId: viewingRequests.assignedToUserId,
      })
      .from(viewingRequests)
      .innerJoin(units, eq(units.id, viewingRequests.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, viewingRequests.prospectPartyId))
      .leftJoin(users, eq(users.id, properties.viewingContactUserId))
      .where(
        and(
          eq(viewingRequests.id, viewingId),
          eq(viewingRequests.organizationId, claims.organizationId!),
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const canManage = hasPermission(claims, 'viewing.manage');
    // Field staff only see a viewing after admin schedules it (and only if assigned).
    if (!canManage) {
      if (row.status === 'requested') return null;
      const mine =
        !!claims.sub &&
        (row.assignedToUserId === claims.sub || row.viewingContactUserId === claims.sub);
      if (!mine) return null;
    }
    const contactPhone = row.viewingContactUserId
      ? await staffContactPhone(tx, claims.organizationId!, row.viewingContactUserId)
      : null;
    const directions = await propertyDirections(tx, claims.organizationId!, row.propertyId);
    let timeline: ViewingTimelineEntry[] = [];
    try {
      timeline = await loadViewingTimeline(tx, claims.organizationId!, row.id, {
        createdAt: row.createdAt,
        scheduledAt: row.scheduledAt,
        arrivedAt: row.arrivedAt,
        guestDecisionAt: row.guestDecisionAt,
        completedAt: row.completedAt,
        status: row.status,
        prospectName: row.prospectName,
        viewingContactName: row.viewingContactName,
        notes: row.notes,
        guestDecision: row.guestDecision,
      });
    } catch {
      // Desk still opens if the history query fails (RLS / timeout); notes remain on the row.
      timeline = [];
    }
    return mapDetail(
      {
        ...row,
        viewingContactPhone: contactPhone,
        propertyAddress: directions.address,
        propertyMapsUrl: directions.mapsUrl,
      },
      canManage,
      timeline,
    );
  });
}

export type ViewingOwnerAction = {
  action: 'schedule' | 'complete' | 'cancel' | 'no_show' | 'reply';
  scheduledAt?: string | null;
  note?: string | null;
};

const OPEN_STATUSES = new Set(['requested', 'scheduled']);

export async function respondToViewingRequest(
  claims: SessionClaims,
  viewingId: string,
  input: ViewingOwnerAction,
): Promise<ViewingRequestDetail> {
  if (!hasPermission(claims, 'viewing.manage')) fail('forbidden');
  if (!claims.organizationId) fail('forbidden');

  const note = input.note?.trim().slice(0, 4000) || null;
  let scheduledAt: Date | null = null;
  if (input.action === 'schedule') {
    if (!input.scheduledAt) fail('viewing_schedule_required');
    const parsed = new Date(input.scheduledAt);
    if (Number.isNaN(parsed.getTime())) fail('viewing_schedule_invalid');
    scheduledAt = parsed;
  }

  const nextStatus =
    input.action === 'schedule'
      ? 'scheduled'
      : input.action === 'complete'
        ? 'completed'
        : input.action === 'cancel'
          ? 'cancelled'
          : input.action === 'no_show'
            ? 'no_show'
            : null;

  type IssuedPass = {
    username: string;
    pin: string;
    token: string;
    when: string;
    propertyId: string;
    propertyNameAr: string;
    unitCode: string;
    prospectName: string;
    prospectPartyId: string;
    organizationId: string;
    reference: string;
    contactUserId: string;
    contactName: string | null;
    contactPhone: string | null;
    propertyAddress: string | null;
    propertyMapsUrl: string | null;
  };
  // Holder avoids TS treating assignments inside the async callback as unreachable.
  const issued: { pass: IssuedPass | null } = { pass: null };

  await withinViewerTenant(claims, async (tx) => {
    const ownerPartyId = ownerPartyScope(claims);
    const current = await tx
      .select({
        id: viewingRequests.id,
        status: viewingRequests.status,
        notes: viewingRequests.notes,
        prospectPartyId: viewingRequests.prospectPartyId,
        reference: viewingRequests.reference,
        unitId: viewingRequests.unitId,
        propertyId: properties.id,
        propertyNameAr: properties.nameAr,
        unitCode: units.code,
        organizationId: viewingRequests.organizationId,
        prospectName: parties.displayName,
        accessUsername: viewingRequests.accessUsername,
        accessPin: viewingRequests.accessPin,
        viewingContactUserId: properties.viewingContactUserId,
        viewingContactName: users.displayName,
      })
      .from(viewingRequests)
      .innerJoin(units, eq(units.id, viewingRequests.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, viewingRequests.prospectPartyId))
      .leftJoin(users, eq(users.id, properties.viewingContactUserId))
      .where(
        and(
          eq(viewingRequests.id, viewingId),
          eq(viewingRequests.organizationId, claims.organizationId!),
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
        ),
      )
      .limit(1);
    const row = current[0];
    if (!row) fail('not_found');
    if (input.action === 'reply') {
      if (!note) fail('viewing_note_required');
      const merged = row.notes ? `${row.notes}\n\n—\n${note}` : note;
      await tx
        .update(viewingRequests)
        .set({ notes: merged, updatedAt: new Date() })
        .where(eq(viewingRequests.id, viewingId));
      await appendViewingEvent(tx, {
        organizationId: row.organizationId,
        viewingId,
        actorUserId: claims.sub,
        eventType: 'viewing.reply',
        fromStatus: row.status,
        toStatus: row.status,
        note,
        metadata: { source: 'staff_desk' },
      });
      return;
    }
    if (!OPEN_STATUSES.has(row.status) && input.action === 'schedule') fail('viewing_closed');
    if (!nextStatus) fail('viewing_action_invalid');

    if (input.action === 'schedule') {
      if (!scheduledAt) fail('viewing_schedule_required');
      if (!row.viewingContactUserId) fail('viewing_contact_required');
      const contactPhoneForSchedule = await staffContactPhone(
        tx,
        row.organizationId,
        row.viewingContactUserId,
      );
      if (!contactPhoneForSchedule) fail('viewing_contact_phone_required');
    }

    const mergedNotes = note ? (row.notes ? `${row.notes}\n\n—\n${note}` : note) : row.notes;

    const pin = row.accessPin ?? randomViewingPin();
    const username =
      input.action === 'schedule' && row.viewingContactUserId
        ? needsShortViewingUsername(row.accessUsername)
          ? await allocateViewingUsername(tx, row.organizationId)
          : row.accessUsername!
        : (row.accessUsername ?? row.reference);
    const passExpires = scheduledAt ? new Date(scheduledAt.getTime() + 36 * 60 * 60 * 1000) : null;
    const token =
      input.action === 'schedule' && scheduledAt && passExpires
        ? issueViewingPassToken(viewingId, passExpires)
        : null;

    await tx
      .update(viewingRequests)
      .set({
        status: nextStatus,
        ...(scheduledAt ? { scheduledAt } : {}),
        ...(mergedNotes !== row.notes ? { notes: mergedNotes } : {}),
        ...(input.action === 'schedule' && row.viewingContactUserId
          ? {
              accessUsername: username,
              accessPin: pin,
              assignedToUserId: row.viewingContactUserId,
            }
          : {}),
        ...(nextStatus === 'completed' || nextStatus === 'cancelled' || nextStatus === 'no_show'
          ? { completedAt: new Date() }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(viewingRequests.id, viewingId));

    await appendViewingEvent(tx, {
      organizationId: row.organizationId,
      viewingId,
      actorUserId: claims.sub,
      eventType: input.action === 'schedule' ? 'viewing.scheduled' : 'viewing.status_changed',
      fromStatus: row.status,
      toStatus: nextStatus,
      note,
      metadata: {
        source: 'staff_desk',
        action: input.action,
        ...(scheduledAt ? { scheduledAt: scheduledAt.toISOString() } : {}),
      },
    });

    if (input.action === 'schedule' && scheduledAt && token && row.viewingContactUserId) {
      const contactPhone = await staffContactPhone(
        tx,
        row.organizationId,
        row.viewingContactUserId,
      );
      const directions = await propertyDirections(tx, row.organizationId, row.propertyId);
      issued.pass = {
        username,
        pin,
        token,
        when: scheduledAt.toISOString(),
        propertyId: row.propertyId,
        propertyNameAr: row.propertyNameAr,
        unitCode: row.unitCode,
        prospectName: row.prospectName,
        prospectPartyId: row.prospectPartyId,
        organizationId: row.organizationId,
        reference: row.reference,
        contactUserId: row.viewingContactUserId,
        contactName: row.viewingContactName,
        contactPhone,
        propertyAddress: directions.address,
        propertyMapsUrl: directions.mapsUrl,
      };
    }
  });

  if (issued.pass) {
    const pass = issued.pass;
    const passUrl = appLink(`/ar/viewing-pass?t=${encodeURIComponent(pass.token)}`);
    const gateUrl = appLink(`/ar/viewing-gate?t=${encodeURIComponent(pass.token)}`);
    const whenLabel = pass.when.slice(0, 16).replace('T', ' ');

    void notifyByEmail({
      orgId: pass.organizationId,
      aggregateType: 'viewing_request',
      aggregateId: viewingId,
      audience: { parties: [pass.prospectPartyId] },
      dedupeKey: `viewing-scheduled:${viewingId}:${pass.when}`,
      content: () => ({templateId: 'viewing-requests-neon-3',
        tone: 'booking',
        subject: `موافقة المعاينة — ${pass.reference} · Viewing confirmed`,
        title: 'تمت الموافقة على موعد المعاينة · Viewing confirmed',
        intro: `وافق المالك على معاينة الوحدة ${pass.unitCode} في ${pass.propertyNameAr}. احفظ بطاقة الزيارة وبيانات الدخول أدناه، واتصل بالحارس عند الحاجة، واستخدم رابط الخريطة للوصول.`,
        lines: [
          '— English —',
          `Your viewing of unit ${pass.unitCode} at ${pass.propertyNameAr} is confirmed. Keep the visit pass ready, call the guard if needed, and use the map link to reach the property.`,
        ],
        details: [
          { label: 'المرجع / Ref', value: pass.reference },
          { label: 'الموعد / When', value: whenLabel },
          { label: 'اسم المستخدم / Username', value: pass.username },
          { label: 'الرقم السري / PIN', value: pass.pin },
          ...(pass.contactName
            ? [{ label: 'الحارس / Guard', value: maskedPersonName(pass.contactName) }]
            : []),
          ...(pass.contactPhone
            ? [{ label: 'هاتف الحارس / Guard phone', value: pass.contactPhone }]
            : []),
          ...(pass.propertyAddress
            ? [{ label: 'الموقع / Location', value: pass.propertyAddress }]
            : []),
          ...(pass.propertyMapsUrl
            ? [{ label: 'خريطة الوصول / Map', value: pass.propertyMapsUrl }]
            : []),
          ...(note ? [{ label: 'ملاحظة / Note', value: note }] : []),
        ],
        cta: { label: 'بطاقة المعاينة والباركود · Visit pass', url: passUrl },
        footnote:
          'أُرسلت لأن موعد معاينتك اعتُمد. · Sent because your viewing appointment was confirmed.',
      }),
    }).catch(() => undefined);

    void notifyByEmail({
      orgId: pass.organizationId,
      aggregateType: 'viewing_request',
      aggregateId: viewingId,
      audience: {
        users: [pass.contactUserId],
        managersOf: { orgId: pass.organizationId, propertyId: pass.propertyId },
      },
      dedupeKey: `viewing-guard:${viewingId}:${pass.when}`,
      content: () => ({templateId: 'viewing-requests-neon-4',
        tone: 'team',
        subject: `معاينة قادمة — ${pass.reference} · Upcoming viewing`,
        title: `زائر معاينة في الطريق 🤝 · A viewing guest is coming`,
        intro: `${pass.prospectName} سيزور الوحدة ${pass.unitCode} في ${pass.propertyNameAr}. عند الوصول: امسح الباركود من بوابة المسح، أو أدخل اسم المستخدم والرقم السري يدوياً.`,
        lines: [
          '— English —',
          `${pass.prospectName} will visit unit ${pass.unitCode} at ${pass.propertyNameAr}. On arrival: scan the visit-pass barcode at the gate, or enter the username and PIN manually.`,
        ],
        details: [
          { label: 'المرجع / Ref', value: pass.reference },
          { label: 'الزائر / Guest', value: pass.prospectName },
          { label: 'الموعد / When', value: whenLabel },
          { label: 'اسم المستخدم / Username', value: pass.username },
          { label: 'الرقم السري / PIN', value: pass.pin },
        ],
        cta: { label: 'فتح بوابة المسح · Open scan gate', url: gateUrl },
        footnote:
          'أُرسلت لأنك مسؤول المعاينة لهذا العقار. · Sent because you are the viewing contact for this property.',
      }),
    }).catch(() => undefined);
  }

  const detail = await loadViewingRequestForStaff(claims, viewingId);
  if (!detail) fail('not_found');
  return detail;
}

/** Pending viewing requests for the owner bell and home alerts. */
export async function viewingRequestApprovalItems(
  claims: SessionClaims,
): Promise<PendingApprovalItem[]> {
  if (!hasPermission(claims, 'viewing.read') || !claims.organizationId) return [];
  const ownerPartyId = ownerPartyScope(claims);
  return withinViewerTenant(claims, async (tx) => {
    const rows = await tx
      .select({
        id: viewingRequests.id,
        reference: viewingRequests.reference,
        propertyId: properties.id,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        party: parties.displayName,
        requestedAt: viewingRequests.createdAt,
      })
      .from(viewingRequests)
      .innerJoin(units, eq(units.id, viewingRequests.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .leftJoin(parties, eq(parties.id, viewingRequests.prospectPartyId))
      .where(
        and(
          eq(viewingRequests.organizationId, claims.organizationId!),
          inArray(viewingRequests.status, ['requested']),
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
        ),
      )
      .orderBy(asc(viewingRequests.createdAt))
      .limit(50);
    return rows.map((row) => ({
      kind: 'viewing_request' as const,
      id: row.id,
      reference: row.reference,
      propertyId: row.propertyId,
      propertyNameAr: row.propertyNameAr,
      propertyNameEn: row.propertyNameEn,
      unitCode: row.unitCode,
      party: row.party,
      contractType: null,
      fromOn: null,
      requestedAt: iso(row.requestedAt) ?? '',
    }));
  });
}

/** Public guest pass from a sealed QR token (no login). */
export async function loadViewingGuestPass(token: string): Promise<ViewingGuestPass | null> {
  const viewingId = openViewingPassToken(token);
  if (!viewingId) return null;
  const { elevatedTx } = await import('@/lib/elevated-db');
  return elevatedTx(async (tx) => {
    const rows = await tx
      .select({
        id: viewingRequests.id,
        reference: viewingRequests.reference,
        status: viewingRequests.status,
        scheduledAt: viewingRequests.scheduledAt,
        preferredAt: viewingRequests.preferredAt,
        arrivedAt: viewingRequests.arrivedAt,
        accessUsername: viewingRequests.accessUsername,
        accessPin: viewingRequests.accessPin,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        unitCode: units.code,
        unitId: units.id,
        propertyId: properties.id,
        organizationId: viewingRequests.organizationId,
        prospectName: parties.displayName,
        guestDecision: viewingRequests.guestDecision,
        listingPurpose: units.listingPurpose,
        viewingContactUserId: properties.viewingContactUserId,
        viewingContactName: users.displayName,
      })
      .from(viewingRequests)
      .innerJoin(units, eq(units.id, viewingRequests.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, viewingRequests.prospectPartyId))
      .leftJoin(users, eq(users.id, properties.viewingContactUserId))
      .where(eq(viewingRequests.id, viewingId))
      .limit(1);
    const row = rows[0];
    if (!row?.accessUsername || !row.accessPin) return null;
    const openPass =
      row.status === 'scheduled' ||
      row.status === 'completed' ||
      row.status === 'cancelled' ||
      row.status === 'no_show';
    if (!openPass) return null;
    // Upgrade legacy WEB-… usernames to a short gate code while the visit is still open.
    let accessUsername = row.accessUsername;
    if (row.status === 'scheduled' && !row.arrivedAt && needsShortViewingUsername(accessUsername)) {
      accessUsername = await allocateViewingUsername(tx, row.organizationId);
      await tx
        .update(viewingRequests)
        .set({ accessUsername, updatedAt: new Date() })
        .where(eq(viewingRequests.id, row.id));
    }
    const purpose =
      row.listingPurpose === 'sale' ||
      row.listingPurpose === 'both' ||
      row.listingPurpose === 'rent'
        ? row.listingPurpose
        : 'rent';
    const contactPhone = row.viewingContactUserId
      ? await staffContactPhone(tx, row.organizationId, row.viewingContactUserId)
      : null;
    const directions = await propertyDirections(tx, row.organizationId, row.propertyId);
    return {
      id: row.id,
      reference: row.reference,
      status: row.status,
      scheduledAt: iso(row.scheduledAt),
      preferredAt: iso(row.preferredAt),
      arrivedAt: iso(row.arrivedAt),
      accessUsername,
      accessPin: row.accessPin,
      propertyNameAr: row.propertyNameAr,
      propertyNameEn: row.propertyNameEn,
      unitCode: row.unitCode,
      unitId: row.unitId,
      propertyId: row.propertyId,
      // Public pass: person names shortened like rent-document / handover verify pages.
      prospectName: maskedPersonName(row.prospectName),
      guestDecision: (row.guestDecision as ViewingGuestDecision | null) ?? null,
      token,
      listingPurpose: purpose,
      contactName: row.viewingContactName ? maskedPersonName(row.viewingContactName) : null,
      contactPhone,
      propertyAddress: directions.address,
      propertyMapsUrl: directions.mapsUrl,
      mapEmbedSrc: directions.mapEmbedSrc,
    };
  });
}

export type ViewingGatePreview = {
  ok: true;
  preview: true;
  reference: string;
  prospectName: string;
  unitCode: string;
  propertyNameAr: string;
  scheduledAt: string | null;
  alreadyArrived: boolean;
  arrivedAt: string | null;
};

/** Staff preview of a pass without recording arrival — used before explicit confirm. */
export async function previewViewingVisit(
  claims: SessionClaims,
  input: { token?: string | null; username?: string | null; pin?: string | null },
): Promise<ViewingGatePreview> {
  if (!hasPermission(claims, 'viewing.checkin')) fail('forbidden');
  if (!claims.organizationId) fail('forbidden');

  let viewingId: string | null = null;
  if (input.token) {
    viewingId = openViewingPassToken(input.token);
    if (!viewingId) fail('viewing_pass_invalid');
  }

  const ownerPartyId = ownerPartyScope(claims);
  return withinViewerTenant(claims, async (tx) => {
    const rows = await tx
      .select({
        id: viewingRequests.id,
        reference: viewingRequests.reference,
        status: viewingRequests.status,
        scheduledAt: viewingRequests.scheduledAt,
        arrivedAt: viewingRequests.arrivedAt,
        accessUsername: viewingRequests.accessUsername,
        accessPin: viewingRequests.accessPin,
        prospectName: parties.displayName,
        unitCode: units.code,
        propertyNameAr: properties.nameAr,
      })
      .from(viewingRequests)
      .innerJoin(units, eq(units.id, viewingRequests.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, viewingRequests.prospectPartyId))
      .where(
        and(
          eq(viewingRequests.organizationId, claims.organizationId!),
          ...(viewingId
            ? [eq(viewingRequests.id, viewingId)]
            : [
                eq(viewingRequests.accessUsername, (input.username ?? '').trim()),
                eq(viewingRequests.accessPin, (input.pin ?? '').trim()),
              ]),
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) fail('not_found');
    if (row.status !== 'scheduled' && row.status !== 'completed') fail('viewing_closed');
    return {
      ok: true as const,
      preview: true as const,
      reference: row.reference,
      prospectName: row.prospectName,
      unitCode: row.unitCode,
      propertyNameAr: row.propertyNameAr,
      scheduledAt: iso(row.scheduledAt),
      alreadyArrived: Boolean(row.arrivedAt),
      arrivedAt: iso(row.arrivedAt),
    };
  });
}

/** Staff/guard check-in: scan token or type username+PIN → mark arrived. */
export async function checkInViewingVisit(
  claims: SessionClaims,
  input: {
    token?: string | null;
    username?: string | null;
    pin?: string | null;
    /** Optional guard comment saved on the viewing timeline. */
    note?: string | null;
  },
): Promise<{
  ok: true;
  alreadyArrived: boolean;
  arrivedAt: string;
  reference: string;
  prospectName: string;
  unitCode: string;
  propertyNameAr: string;
  scheduledAt: string | null;
}> {
  if (!hasPermission(claims, 'viewing.checkin')) fail('forbidden');
  if (!claims.organizationId) fail('forbidden');
  const noteText = input.note?.trim().slice(0, 500) || null;

  let viewingId: string | null = null;
  if (input.token) {
    viewingId = openViewingPassToken(input.token);
    if (!viewingId) fail('viewing_pass_invalid');
  }

  const ownerPartyId = ownerPartyScope(claims);
  return withinViewerTenant(claims, async (tx) => {
    const rows = await tx
      .select({
        id: viewingRequests.id,
        organizationId: viewingRequests.organizationId,
        reference: viewingRequests.reference,
        status: viewingRequests.status,
        scheduledAt: viewingRequests.scheduledAt,
        arrivedAt: viewingRequests.arrivedAt,
        notes: viewingRequests.notes,
        accessUsername: viewingRequests.accessUsername,
        accessPin: viewingRequests.accessPin,
        prospectName: parties.displayName,
        unitCode: units.code,
        propertyNameAr: properties.nameAr,
      })
      .from(viewingRequests)
      .innerJoin(units, eq(units.id, viewingRequests.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, viewingRequests.prospectPartyId))
      .where(
        and(
          eq(viewingRequests.organizationId, claims.organizationId!),
          ...(viewingId
            ? [eq(viewingRequests.id, viewingId)]
            : [
                eq(viewingRequests.accessUsername, (input.username ?? '').trim()),
                eq(viewingRequests.accessPin, (input.pin ?? '').trim()),
              ]),
          ...(ownerPartyId ? [eq(properties.ownerPartyId, ownerPartyId)] : []),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) fail('not_found');
    if (row.status !== 'scheduled' && row.status !== 'completed') fail('viewing_closed');
    if (row.arrivedAt) {
      return {
        ok: true as const,
        alreadyArrived: true,
        arrivedAt: iso(row.arrivedAt)!,
        reference: row.reference,
        prospectName: row.prospectName,
        unitCode: row.unitCode,
        propertyNameAr: row.propertyNameAr,
        scheduledAt: iso(row.scheduledAt),
      };
    }
    const now = new Date();
    const guardLine = noteText ? `تعليق الحارس عند الوصول: ${noteText}` : null;
    const merged = guardLine
      ? row.notes
        ? `${row.notes}\n\n—\n${guardLine}`
        : guardLine
      : row.notes;
    await tx
      .update(viewingRequests)
      .set({
        arrivedAt: now,
        updatedAt: now,
        ...(merged !== row.notes ? { notes: merged } : {}),
      })
      .where(eq(viewingRequests.id, row.id));
    await appendViewingEvent(tx, {
      organizationId: row.organizationId,
      viewingId: row.id,
      actorUserId: claims.sub,
      eventType: 'viewing.checked_in',
      fromStatus: row.status,
      toStatus: row.status,
      note: noteText,
      metadata: { source: 'gate' },
    });
    return {
      ok: true as const,
      alreadyArrived: false,
      arrivedAt: now.toISOString(),
      reference: row.reference,
      prospectName: row.prospectName,
      unitCode: row.unitCode,
      propertyNameAr: row.propertyNameAr,
      scheduledAt: iso(row.scheduledAt),
    };
  });
}

/** Guest records post-visit decision (book rent/sale or decline) — only after check-in. */
export async function recordViewingGuestDecision(
  token: string,
  decision: ViewingGuestDecision,
  note?: string | null,
): Promise<ViewingGuestPass> {
  const viewingId = openViewingPassToken(token);
  if (!viewingId) fail('viewing_pass_invalid');
  const noteText = note?.trim().slice(0, 500) || null;
  const decisionLabel =
    decision === 'book_rent'
      ? 'أرغب بالاستئجار / wants to rent'
      : decision === 'book_sale'
        ? 'أرغب بالشراء / wants to buy'
        : 'رفض التأجير/الشراء / declined';

  const { elevatedTx } = await import('@/lib/elevated-db');
  const facts = await elevatedTx(async (tx) => {
    const rows = await tx
      .select({
        id: viewingRequests.id,
        organizationId: viewingRequests.organizationId,
        reference: viewingRequests.reference,
        status: viewingRequests.status,
        notes: viewingRequests.notes,
        guestDecision: viewingRequests.guestDecision,
        arrivedAt: viewingRequests.arrivedAt,
        propertyId: properties.id,
        propertyNameAr: properties.nameAr,
        unitCode: units.code,
        prospectName: parties.displayName,
        viewingContactUserId: properties.viewingContactUserId,
      })
      .from(viewingRequests)
      .innerJoin(units, eq(units.id, viewingRequests.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, viewingRequests.prospectPartyId))
      .where(eq(viewingRequests.id, viewingId))
      .limit(1);
    const row = rows[0];
    if (!row) fail('not_found');
    if (row.status !== 'scheduled' && row.status !== 'completed') fail('viewing_closed');
    if (row.guestDecision) fail('viewing_decision_locked');
    if (!row.arrivedAt) fail('viewing_not_arrived');
    const now = new Date();
    const line = noteText
      ? `قرار العميل بعد المعاينة — ${decisionLabel}: ${noteText}`
      : `قرار العميل بعد المعاينة — ${decisionLabel}`;
    const merged = row.notes ? `${row.notes}\n\n—\n${line}` : line;
    const nextStatus = row.status === 'scheduled' ? 'completed' : row.status;
    await tx
      .update(viewingRequests)
      .set({
        guestDecision: decision,
        guestDecisionAt: now,
        notes: merged,
        ...(row.status === 'scheduled' ? { status: 'completed', completedAt: now } : {}),
        updatedAt: now,
      })
      .where(eq(viewingRequests.id, viewingId));
    await appendViewingEvent(tx, {
      organizationId: row.organizationId,
      viewingId,
      actorUserId: null,
      eventType: 'viewing.guest_decision',
      fromStatus: row.status,
      toStatus: nextStatus,
      note: noteText ? `${decisionLabel}: ${noteText}` : decisionLabel,
      metadata: { source: 'guest_pass', decision },
    });
    return row;
  });

  const deskUrl = appLink(`/ar/owner/bookings/viewings/${facts.id}`);
  void notifyByEmail({
    orgId: facts.organizationId,
    aggregateType: 'viewing_request',
    aggregateId: facts.id,
    audience: {
      managersOf: { orgId: facts.organizationId, propertyId: facts.propertyId },
      ...(facts.viewingContactUserId ? { users: [facts.viewingContactUserId] } : {}),
    },
    dedupeKey: `viewing-guest-decision:${facts.id}:${decision}`,
    content: () => ({templateId: 'viewing-requests-neon-5',
      tone: decision === 'declined' ? 'alert' : 'booking',
      subject: `قرار المعاينة — ${facts.reference}`,
      title: 'قرار العميل بعد المعاينة · Guest decision after viewing',
      intro: `${facts.prospectName} سجّل قراره لمعاينة الوحدة ${facts.unitCode} في ${facts.propertyNameAr}: ${decisionLabel}.`,
      lines: [
        '— English —',
        `${facts.prospectName} recorded a decision for unit ${facts.unitCode} at ${facts.propertyNameAr}: ${decisionLabel}.`,
      ],
      details: [
        { label: 'المرجع / Ref', value: facts.reference },
        { label: 'القرار / Decision', value: decisionLabel },
        ...(noteText ? [{ label: 'ملاحظة العميل / Guest note', value: noteText }] : []),
      ],
      cta: { label: 'فتح طلب المعاينة · Open viewing', url: deskUrl },
      footnote:
        'أُرسلت لأن العميل سجّل قراره من بطاقة المعاينة بعد الوصول. · Sent because the guest recorded a decision from the viewing pass after check-in.',
    }),
  }).catch(() => undefined);

  const pass = await loadViewingGuestPass(token);
  if (!pass) fail('not_found');
  return pass;
}

type GuestVisitRow = {
  id: string;
  organizationId: string;
  reference: string;
  status: string;
  notes: string | null;
  arrivedAt: Date | null;
  guestDecision: string | null;
  propertyId: string;
  propertyNameAr: string;
  unitCode: string;
  prospectName: string;
  viewingContactUserId: string | null;
};

async function loadGuestVisitForToken(tx: Tx, viewingId: string): Promise<GuestVisitRow | null> {
  const rows = await tx
    .select({
      id: viewingRequests.id,
      organizationId: viewingRequests.organizationId,
      reference: viewingRequests.reference,
      status: viewingRequests.status,
      notes: viewingRequests.notes,
      arrivedAt: viewingRequests.arrivedAt,
      guestDecision: viewingRequests.guestDecision,
      propertyId: properties.id,
      propertyNameAr: properties.nameAr,
      unitCode: units.code,
      prospectName: parties.displayName,
      viewingContactUserId: properties.viewingContactUserId,
    })
    .from(viewingRequests)
    .innerJoin(units, eq(units.id, viewingRequests.unitId))
    .innerJoin(properties, eq(properties.id, units.propertyId))
    .innerJoin(parties, eq(parties.id, viewingRequests.prospectPartyId))
    .where(eq(viewingRequests.id, viewingId))
    .limit(1);
  return rows[0] ?? null;
}

function assertGuestCanManage(row: GuestVisitRow) {
  if (row.status !== 'scheduled') fail('viewing_closed');
  if (row.guestDecision) fail('viewing_decision_locked');
  if (row.arrivedAt) fail('viewing_already_arrived');
}

/** Guest asks to move the appointment; owner confirms via the viewing desk. */
export async function requestViewingGuestReschedule(
  token: string,
  preferredAtIso: string,
  note?: string | null,
): Promise<ViewingGuestPass> {
  const viewingId = openViewingPassToken(token);
  if (!viewingId) fail('viewing_pass_invalid');
  const preferredAt = new Date(preferredAtIso);
  if (Number.isNaN(preferredAt.getTime())) fail('viewing_schedule_invalid');
  if (preferredAt.getTime() < Date.now() - 60_000) fail('viewing_schedule_invalid');
  const noteText = note?.trim().slice(0, 500) || null;

  const { elevatedTx } = await import('@/lib/elevated-db');
  const facts = await elevatedTx(async (tx) => {
    const row = await loadGuestVisitForToken(tx, viewingId);
    if (!row) fail('not_found');
    assertGuestCanManage(row);
    const stamp = preferredAt.toISOString().slice(0, 16).replace('T', ' ');
    const line = noteText
      ? `طلب العميل تغيير الموعد إلى ${stamp}: ${noteText}`
      : `طلب العميل تغيير الموعد إلى ${stamp}`;
    const merged = row.notes ? `${row.notes}\n\n—\n${line}` : line;
    const now = new Date();
    await tx
      .update(viewingRequests)
      .set({ preferredAt, notes: merged, updatedAt: now })
      .where(eq(viewingRequests.id, viewingId));
    await appendViewingEvent(tx, {
      organizationId: row.organizationId,
      viewingId,
      actorUserId: null,
      eventType: 'viewing.guest_reschedule',
      fromStatus: row.status,
      toStatus: row.status,
      note: noteText ? `${stamp}: ${noteText}` : stamp,
      metadata: {
        source: 'guest_pass',
        preferredAt: preferredAt.toISOString(),
      },
    });
    return row;
  });

  const deskUrl = appLink(`/ar/owner/bookings/viewings/${facts.id}`);
  const whenLabel = preferredAt.toISOString().slice(0, 16).replace('T', ' ');
  void notifyByEmail({
    orgId: facts.organizationId,
    aggregateType: 'viewing_request',
    aggregateId: facts.id,
    audience: {
      managersOf: { orgId: facts.organizationId, propertyId: facts.propertyId },
      ...(facts.viewingContactUserId ? { users: [facts.viewingContactUserId] } : {}),
    },
    dedupeKey: `viewing-guest-reschedule:${facts.id}:${preferredAt.toISOString()}`,
    content: () => ({templateId: 'viewing-requests-neon-6',
      tone: 'booking',
      subject: `طلب تغيير موعد معاينة — ${facts.reference}`,
      title: 'طلب تغيير موعد المعاينة · Reschedule requested',
      intro: `${facts.prospectName} يطلب نقل معاينة الوحدة ${facts.unitCode} في ${facts.propertyNameAr} إلى ${whenLabel}.`,
      lines: [
        '— English —',
        `${facts.prospectName} asked to move the viewing of unit ${facts.unitCode} at ${facts.propertyNameAr} to ${whenLabel}.`,
      ],
      details: [
        { label: 'المرجع / Ref', value: facts.reference },
        { label: 'الموعد المقترح / Proposed', value: whenLabel },
        ...(noteText ? [{ label: 'ملاحظة / Note', value: noteText }] : []),
      ],
      cta: { label: 'فتح طلب المعاينة · Open viewing', url: deskUrl },
      footnote:
        'أُرسلت لأن العميل طلب تغيير موعد المعاينة من بطاقة الزيارة. · Sent because the guest requested a new viewing time from the visit pass.',
    }),
  }).catch(() => undefined);

  const pass = await loadViewingGuestPass(token);
  if (!pass) fail('not_found');
  return pass;
}

/** Guest cancels or marks that they will not attend (before check-in). */
export async function cancelViewingGuestVisit(
  token: string,
  reason: 'cancel' | 'not_attending',
  note?: string | null,
): Promise<{ ok: true; status: 'cancelled' | 'no_show'; reference: string; id: string }> {
  const viewingId = openViewingPassToken(token);
  if (!viewingId) fail('viewing_pass_invalid');
  const nextStatus = reason === 'not_attending' ? 'no_show' : 'cancelled';
  const noteText = note?.trim().slice(0, 500) || null;

  const { elevatedTx } = await import('@/lib/elevated-db');
  const facts = await elevatedTx(async (tx) => {
    const row = await loadGuestVisitForToken(tx, viewingId);
    if (!row) fail('not_found');
    assertGuestCanManage(row);
    const line =
      reason === 'not_attending'
        ? noteText
          ? `العميل أبلغ بعدم الحضور: ${noteText}`
          : 'العميل أبلغ بعدم الحضور'
        : noteText
          ? `العميل ألغى الموعد: ${noteText}`
          : 'العميل ألغى الموعد';
    const merged = row.notes ? `${row.notes}\n\n—\n${line}` : line;
    const now = new Date();
    await tx
      .update(viewingRequests)
      .set({
        status: nextStatus,
        completedAt: now,
        notes: merged,
        updatedAt: now,
      })
      .where(eq(viewingRequests.id, viewingId));
    await appendViewingEvent(tx, {
      organizationId: row.organizationId,
      viewingId,
      actorUserId: null,
      eventType:
        reason === 'not_attending' ? 'viewing.guest_not_attending' : 'viewing.guest_cancel',
      fromStatus: row.status,
      toStatus: nextStatus,
      note: noteText,
      metadata: { source: 'guest_pass', reason },
    });
    return row;
  });

  const deskUrl = appLink(`/ar/owner/bookings/viewings/${facts.id}`);
  void notifyByEmail({
    orgId: facts.organizationId,
    aggregateType: 'viewing_request',
    aggregateId: facts.id,
    audience: {
      managersOf: { orgId: facts.organizationId, propertyId: facts.propertyId },
      ...(facts.viewingContactUserId ? { users: [facts.viewingContactUserId] } : {}),
    },
    dedupeKey: `viewing-guest-${nextStatus}:${facts.id}`,
    content: () => ({templateId: 'viewing-requests-neon-7',
      tone: 'booking',
      subject:
        nextStatus === 'no_show'
          ? `عدم حضور معاينة — ${facts.reference}`
          : `إلغاء معاينة — ${facts.reference}`,
      title:
        nextStatus === 'no_show'
          ? 'العميل لن يحضر · Guest will not attend'
          : 'أُلغي موعد المعاينة · Viewing cancelled',
      intro: `${facts.prospectName} ${
        nextStatus === 'no_show' ? 'أبلغ بعدم حضور' : 'ألغى'
      } معاينة الوحدة ${facts.unitCode} في ${facts.propertyNameAr}.`,
      lines: [
        '— English —',
        `${facts.prospectName} ${
          nextStatus === 'no_show' ? 'will not attend' : 'cancelled'
        } the viewing of unit ${facts.unitCode} at ${facts.propertyNameAr}.`,
      ],
      details: [
        { label: 'المرجع / Ref', value: facts.reference },
        { label: 'الزائر / Guest', value: facts.prospectName },
        ...(noteText ? [{ label: 'ملاحظة / Note', value: noteText }] : []),
      ],
      cta: { label: 'فتح الطلب · Open request', url: deskUrl },
      footnote:
        'أُرسلت لأن العميل حدّث الموعد من بطاقة الزيارة. · Sent because the guest updated the appointment from the visit pass.',
    }),
  }).catch(() => undefined);

  return { ok: true, status: nextStatus, reference: facts.reference, id: facts.id };
}

/** Valid pass token and an open visit — used by the public note assist route. */
export async function assertViewingPassNoteAssist(token: string): Promise<void> {
  const pass = await loadViewingGuestPass(token);
  if (!pass) fail('viewing_pass_invalid');
  if (pass.status === 'cancelled' || pass.status === 'no_show') fail('viewing_closed');
  if (pass.guestDecision) fail('viewing_decision_locked');
}

/**
 * When the property's rent/sale approval policy enables viewing automation and the guest
 * chose a preferred time, confirm that slot and notify guest / guard / managers.
 */
export async function tryAutoScheduleViewingRequest(viewingId: string): Promise<boolean> {
  const { elevatedTx, rowsOf } = await import('@/lib/elevated-db');
  const { resolveApprovalPolicy } = await import('@/lib/approval-policy-neon');
  const { getDatabase } = await import('@/lib/public-booking-neon');
  const { accessFromMemberships, customRoleIds } = await import('@bhd-r/authz');
  const { loadSavedRolePermissions } = await import('@/lib/organization-roles-read');
  const { randomUUID } = await import('node:crypto');

  type Facts = {
    status: string;
    preferred_at: Date | null;
    organization_id: string;
    property_id: string;
    viewing_contact_user_id: string | null;
    notes: string | null;
  };

  const facts = await elevatedTx(async (tx) => {
    const rows = rowsOf<Facts>(
      await tx.execute(sql`
        select vr.status, vr.preferred_at, vr.organization_id, p.id as property_id,
               p.viewing_contact_user_id, vr.notes
        from viewing_requests vr
        join units u on u.id = vr.unit_id
        join properties p on p.id = u.property_id
        where vr.id = ${viewingId}::uuid
        limit 1`),
    );
    return rows[0] ?? null;
  });
  if (!facts || facts.status !== 'requested' || !facts.preferred_at) return false;
  if (!facts.viewing_contact_user_id) return false;

  const notes = (facts.notes ?? '').toLowerCase();
  const kind =
    notes.includes('شراء') || notes.includes('purchase') || notes.includes('sale')
      ? ('sale' as const)
      : ('rent' as const);

  const { db } = getDatabase();
  const allowed = await db.transaction(async (tx) => {
    const resolved = await resolveApprovalPolicy(
      tx,
      facts.organization_id,
      facts.property_id,
      kind,
    );
    return resolved.policy.viewingAutoSchedule;
  });
  if (!allowed) return false;

  const actor = await elevatedTx(async (tx) => {
    const rows = await tx
      .select({
        userId: memberships.userId,
        roleKey: memberships.roleKey,
        partyId: memberships.partyId,
        permissions: memberships.permissions,
      })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, facts.organization_id),
          eq(memberships.status, 'active'),
        ),
      );
    const savedRoles = await loadSavedRolePermissions(
      tx,
      facts.organization_id,
      customRoleIds(rows),
    );
    for (const row of rows) {
      const access = accessFromMemberships([row], savedRoles);
      if (!access.permissions.includes('viewing.manage')) continue;
      const claims: SessionClaims = {
        sub: row.userId,
        sid: randomUUID(),
        organizationId: facts.organization_id,
        partyId: access.partyId,
        roles: access.roles,
        permissions: access.permissions,
        locale: 'ar',
        sessionVersion: 0,
      };
      return claims;
    }
    return null;
  });
  if (!actor) return false;

  try {
    await respondToViewingRequest(actor, viewingId, {
      action: 'schedule',
      scheduledAt: new Date(facts.preferred_at).toISOString(),
      note: 'موعد تلقائي حسب الوقت المفضّل للزائر وسياسة أتمتة المعاينة · Auto-scheduled from preferred time',
    });
    return true;
  } catch (error) {
    console.error('viewing auto-schedule failed', viewingId, error);
    return false;
  }
}
