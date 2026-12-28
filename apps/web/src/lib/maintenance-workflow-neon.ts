import 'server-only';
import { randomBytes, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import {
  addresses,
  leases,
  maintenanceTickets,
  operationalRequests,
  parties,
  properties,
  units,
  users,
  workflowEvents,
  workTasks,
} from '@bhd-r/db';
import { brandUploadedPhoto } from '@/lib/brand-uploaded-photo';
import { appLink, emailableAddress, queueBrandedEmail } from '@/lib/email-notify';
import { sendQueuedEmailsSoon } from '@/lib/email-outbox';
import { elevatedTx, rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import { cancelMaintenanceInTx } from '@/lib/maintenance-payment-core';
import { verifiedMaintenanceMessage } from '@/lib/maintenance-translation';
import {
  activeMaintenanceTrip,
  maintenanceDistance,
  parseMaintenancePosition,
  MAINTENANCE_MOVEMENT_LABELS,
  MAINTENANCE_TRIP_MAX_MS,
  type ActiveMaintenanceTrip,
  type MaintenanceMovement,
  type MaintenanceMovementKind,
  type MaintenanceMovementLog,
  type MaintenancePosition,
  type MaintenanceTracking,
  type MaintenanceTrip,
} from '@/lib/maintenance-tracking-shared';
import { googleMapsLinkFromCoords, parseGoogleMapsUrl } from '@/lib/parse-google-maps-url';
import { maintenanceAccess, MAINTENANCE_ADMIN_ROLES } from '@/lib/maintenance-workflow-access';
import {
  ADMIN_MAINTENANCE_SOURCE,
  MAINTENANCE_PRIORITIES,
  currentClosurePhotos,
  isMaintenanceClosed,
  maintenanceDate,
  maintenanceFlow,
  maintenanceLocation,
  maintenanceStage,
  mwObject,
  parseMaintenanceAppointment,
  type MaintenanceDetail,
  type MaintenanceFlow,
  type MaintenanceItem,
  type MaintenanceList,
  type MaintenanceMedia,
  type MaintenancePerson,
  type MaintenancePriority,
} from '@/lib/maintenance-workflow-shared';
import { notifyRequestDepartment } from '@/lib/request-routing-neon';
import { HANDOVER_PHOTO_MAX } from '@/lib/stay-handover';
import { loadTenancyLinks } from '@/lib/tenancy-neon';
import {
  emergencyScopeLabel,
  tenantRequestFromRow,
  type TenantRequestReply,
} from '@/lib/tenant-requests-shared';
import { readPrivateObject } from '@/lib/upload-property-media-neon';
import { queueWhatsApp } from '@/lib/whatsapp-notify';
import { loadWhatsAppConfig } from '@/lib/whatsapp-settings-neon';

type Tx = ElevatedTx;
type Row = typeof operationalRequests.$inferSelect;
type Side = 'staff' | 'tenant';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(code: string): never {
  throw new Error(code);
}

function str(value: unknown, max = 2000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function isPriority(value: unknown): value is MaintenancePriority {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MAINTENANCE_PRIORITIES, value);
}

type Member = MaintenancePerson & {
  email: string;
  phone: string | null;
  admin: boolean;
};

async function members(tx: Tx, orgId: string): Promise<Member[]> {
  const rows = rowsOf<{
    id: string;
    name: string;
    email: string;
    phone: string | null;
    role_key: string;
    permissions: unknown;
  }>(
    await tx.execute(sql`
      select u.id::text, u.display_name as name, u.email, p.phone, m.role_key,
             coalesce(r.permissions, m.permissions) as permissions
      from memberships m
      join users u on u.id = m.user_id and u.disabled_at is null
      left join parties p on p.id = m.party_id and p.organization_id = m.organization_id
      left join organization_roles r
        on r.organization_id = m.organization_id
       and m.role_key = 'custom:' || r.id::text
       and r.status = 'active'
      where m.organization_id = ${orgId}::uuid and m.status = 'active'
      order by u.display_name
    `),
  );
  const result = new Map<string, Member>();
  for (const row of rows) {
    const permissions = Array.isArray(row.permissions) ? row.permissions : [];
    const custom = row.role_key === 'custom_member' || row.role_key.startsWith('custom:');
    const maintenance =
      row.role_key === 'maintenance_agent' ||
      (custom && permissions.includes('maintenance.update'));
    const admin =
      MAINTENANCE_ADMIN_ROLES.includes(row.role_key) ||
      row.role_key === 'admin_staff' ||
      (custom && permissions.includes('request.update') && permissions.includes('maintenance.assign'));
    if (!maintenance && !admin) continue;
    const previous = result.get(row.id);
    result.set(row.id, {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      role: maintenance ? row.role_key : (previous?.role ?? row.role_key),
      maintenance: maintenance || Boolean(previous?.maintenance),
      admin: admin || Boolean(previous?.admin),
    });
  }
  return [...result.values()].sort(
    (a, b) => Number(b.maintenance) - Number(a.maintenance) || a.name.localeCompare(b.name),
  );
}

function customerParty(row: Row): string | null {
  if (row.source === 'tenant_portal' || row.source === ADMIN_MAINTENANCE_SOURCE)
    return row.requesterPartyId;
  return null;
}

function unpaid(row: Row): boolean {
  const charge = mwObject(mwObject(row.metadata).charge);
  return (
    typeof charge.invoiceId === 'string' &&
    !charge.paidAt &&
    (charge.payment === 'before_work' || Boolean(charge.expiresAt))
  );
}

async function readItems(
  tx: Tx,
  orgId: string,
  id?: string,
  side: Side = 'staff',
): Promise<MaintenanceItem[]> {
  const rows = await tx
    .select({
      request: operationalRequests,
      propertyId: properties.id,
      propertyAr: properties.nameAr,
      propertyEn: properties.nameEn,
      unitAr: units.nameAr,
      unitEn: units.nameEn,
      unitCode: units.code,
      governorate: addresses.governorate,
      wilayat: addresses.wilayat,
      city: addresses.city,
      area: addresses.area,
      street: addresses.street,
      buildingNumber: addresses.buildingNumber,
      customerName: parties.displayName,
      customerPhone: parties.phone,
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
    .leftJoin(
      parties,
      and(eq(parties.id, operationalRequests.requesterPartyId), eq(parties.organizationId, orgId)),
    )
    .where(
      and(
        eq(operationalRequests.organizationId, orgId),
        eq(operationalRequests.type, 'maintenance'),
        ...(id ? [eq(operationalRequests.id, id)] : []),
      ),
    )
    .orderBy(
      sql`case when ${operationalRequests.status}::text in ('pending','approved','in_progress','on_hold') then 0 else 1 end`,
      desc(operationalRequests.createdAt),
    )
    .limit(id ? 1 : 500);
  if (!rows.length) return [];
  const tasks =
    side === 'staff'
      ? await tx
          .select({
            id: workTasks.id,
            reference: workTasks.reference,
            title: workTasks.title,
            status: workTasks.status,
            relatedId: workTasks.relatedId,
          })
          .from(workTasks)
          .where(
            and(
              eq(workTasks.organizationId, orgId),
              eq(workTasks.relatedType, 'maintenance_request'),
              inArray(
                workTasks.relatedId,
                rows.map((r) => r.request.id),
              ),
            ),
          )
          .orderBy(asc(workTasks.createdAt))
      : [];
  return rows.map((r) => {
    const row = r.request;
    const data = mwObject(row.metadata);
    const base = tenantRequestFromRow(
      { ...row, unitCode: r.unitCode, unitAr: r.unitAr, unitEn: r.unitEn },
      orgId,
    );
    const storedMedia = Array.isArray(data.media) ? data.media.map(mwObject) : [];
    const media: MaintenanceMedia[] = base.media.map((m) => {
      const stored = storedMedia.find((entry) => entry.id === m.id);
      return typeof stored?.cycle === 'number' ? { ...m, cycle: stored.cycle } : m;
    });
    const customer = customerParty(row);
    return {
      id: row.id,
      reference: row.reference,
      subject: row.subject,
      description: row.description,
      category: base.category ?? null,
      priority: base.priority,
      stage: maintenanceStage(row),
      source: row.source === 'tenant_portal' ? 'tenant' : 'admin',
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      propertyId: r.propertyId,
      unitId: row.unitId,
      propertyAr: r.propertyAr,
      propertyEn: r.propertyEn,
      unitAr: r.unitAr || r.unitCode,
      unitEn: r.unitEn || r.unitCode,
      address:
        [...new Set([r.governorate, r.wilayat, r.city, r.area, r.street, r.buildingNumber].filter(Boolean))].join(
          '، ',
        ) || null,
      customerName: customer ? r.customerName : null,
      customerPhone: side === 'staff' && customer ? r.customerPhone : null,
      hasCustomer: Boolean(customer),
      proposedDate: base.proposedDate,
      specifics: base.specifics ?? {},
      emergency: base.emergency ? emergencyScopeLabel(base.emergency.scope, true) : null,
      awaitingPayment: unpaid(row) && !['cancelled', 'rejected', 'completed'].includes(row.status),
      charge: base.charge,
      flow: maintenanceFlow(data),
      photoCount: base.photoCount,
      media,
      tasks: tasks
        .filter((t) => t.relatedId === row.id)
        .map(({ id: taskId, reference, title, status }) => ({ id: taskId, reference, title, status })),
    };
  });
}

async function tenantRow(tx: Tx, claims: SessionClaims, id: string, lock = false): Promise<Row> {
  if (!UUID.test(id)) fail('mw_not_found');
  const links = await loadTenancyLinks(claims.sub);
  const query = tx
    .select()
    .from(operationalRequests)
    .where(and(eq(operationalRequests.id, id), eq(operationalRequests.type, 'maintenance')))
    .limit(1);
  const [row] = await (lock ? query.for('update') : query);
  if (!row) fail('mw_not_found');
  const party = customerParty(row);
  if (
    !party ||
    !links.some((link) => link.organizationId === row.organizationId && link.partyId === party)
  )
    fail('mw_not_found');
  return row;
}

async function staffRow(tx: Tx, claims: SessionClaims, id: string, lock = false): Promise<Row> {
  const access = maintenanceAccess(claims);
  if (!access.view) fail('forbidden');
  if (!UUID.test(id)) fail('mw_not_found');
  const query = tx
    .select()
    .from(operationalRequests)
    .where(
      and(
        eq(operationalRequests.id, id),
        eq(operationalRequests.organizationId, claims.organizationId!),
        eq(operationalRequests.type, 'maintenance'),
      ),
    )
    .limit(1);
  const [row] = await (lock ? query.for('update') : query);
  if (!row) fail('mw_not_found');
  if (!access.admin && maintenanceStage(row) === 'pending_admin') fail('mw_not_found');
  return row;
}

export async function listMaintenance(claims: SessionClaims): Promise<MaintenanceList> {
  const access = maintenanceAccess(claims);
  if (!access.view) fail('forbidden');
  const orgId = claims.organizationId!;
  return elevatedTx(async (tx) => {
    const items = (await readItems(tx, orgId)).filter(
      (item) => access.admin || item.stage !== 'pending_admin',
    );
    const people = (await members(tx, orgId)).map(({ id, name, role, maintenance }) => ({
      id,
      name,
      role,
      maintenance,
    }));
    const propertyRows = await tx
      .select({ id: properties.id, nameAr: properties.nameAr, nameEn: properties.nameEn })
      .from(properties)
      .where(and(eq(properties.organizationId, orgId), ne(properties.status, 'archived')))
      .orderBy(asc(properties.nameAr));
    const unitRows = await tx
      .select({
        id: units.id,
        propertyId: units.propertyId,
        code: units.code,
        nameAr: units.nameAr,
        nameEn: units.nameEn,
      })
      .from(units)
      .where(and(eq(units.organizationId, orgId), ne(units.status, 'archived')))
      .orderBy(asc(units.code));
    const occupants = access.create
      ? await tx
          .select({ unitId: leases.unitId, name: parties.displayName })
          .from(leases)
          .innerJoin(
            parties,
            and(eq(parties.id, leases.tenantPartyId), eq(parties.organizationId, orgId)),
          )
          .where(
            and(
              eq(leases.organizationId, orgId),
              inArray(leases.status, ['active', 'cancel_requested']),
            ),
          )
          .orderBy(desc(leases.startsOn))
      : [];
    const legacy = await tx
      .select({
        id: maintenanceTickets.id,
        title: maintenanceTickets.title,
        status: maintenanceTickets.status,
        createdAt: maintenanceTickets.createdAt,
        propertyAr: properties.nameAr,
        unitAr: units.nameAr,
      })
      .from(maintenanceTickets)
      .innerJoin(units, and(eq(units.id, maintenanceTickets.unitId), eq(units.organizationId, orgId)))
      .innerJoin(
        properties,
        and(eq(properties.id, units.propertyId), eq(properties.organizationId, orgId)),
      )
      .where(
        and(
          eq(maintenanceTickets.organizationId, orgId),
          sql`not exists (select 1 from operational_requests o where o.organization_id = ${orgId}::uuid and o.metadata->>'legacyTicketId' = ${maintenanceTickets.id}::text)`,
        ),
      )
      .orderBy(desc(maintenanceTickets.createdAt))
      .limit(100);
    return {
      items,
      people: access.work ? people : [],
      properties: propertyRows,
      units: unitRows.map((u) => ({
        ...u,
        tenantName: occupants.find((o) => o.unitId === u.id)?.name ?? null,
      })),
      legacy: legacy.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })),
      access,
      userId: claims.sub,
    };
  }, 15_000);
}

async function detail(tx: Tx, row: Row, side: Side, internal: boolean): Promise<MaintenanceDetail> {
  const [item] = await readItems(tx, row.organizationId, row.id, side);
  if (!item) fail('mw_not_found');
  const events = await tx
    .select({
      id: workflowEvents.id,
      at: workflowEvents.occurredAt,
      type: workflowEvents.eventType,
      note: workflowEvents.note,
      metadata: workflowEvents.metadata,
      actor: users.displayName,
    })
    .from(workflowEvents)
    .leftJoin(users, eq(users.id, workflowEvents.actorUserId))
    .where(
      and(
        eq(workflowEvents.organizationId, row.organizationId),
        eq(workflowEvents.resourceType, 'operational_request'),
        eq(workflowEvents.resourceId, row.id),
        sql`${workflowEvents.eventType} not in ('tenant_request.photos', 'tenant_request.media')`,
      ),
    )
    .orderBy(asc(workflowEvents.occurredAt))
    .limit(300);
  const data = mwObject(row.metadata);
  const legacyReplies = Array.isArray(data.replies)
    ? (data.replies as TenantRequestReply[]).filter((r) => r && typeof r.note === 'string')
    : [];
  const used = new Set<number>();
  const timeline = events.flatMap((event) => {
    const meta = mwObject(event.metadata);
    if (meta.internal === true && !internal) return [];
    let note = event.note;
    if (!event.type.startsWith('maintenance.') && !note) {
      // Older request events kept their text in the request's reply list.
      const at = event.at.getTime();
      const index = legacyReplies.findIndex(
        (reply, i) => !used.has(i) && Math.abs(new Date(reply.at).getTime() - at) < 5000,
      );
      if (index >= 0) {
        used.add(index);
        note = legacyReplies[index]!.note;
      }
    }
    return [
      {
        id: event.id,
        at: event.at.toISOString(),
        type: event.type,
        actor: event.actor,
        note: note && note !== '—' ? note : null,
        internal: meta.internal === true,
      },
    ];
  });
  legacyReplies.forEach((reply, index) => {
    if (used.has(index)) return;
    if ((reply as TenantRequestReply & { maintenance?: boolean }).maintenance) return;
    if (!reply.note || reply.note === '—') return;
    timeline.push({
      id: `reply-${index}`,
      at: reply.at,
      type: reply.by === 'tenant' ? 'tenant_request.replied' : 'tenant_request.reply',
      actor: reply.name,
      note: reply.note,
      internal: false,
    });
  });
  timeline.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  if (side === 'tenant') {
    // Internal scheduling instructions are stored separately from customer-visible data.
    return { ...item, flow: { ...item.flow, instructions: '' } , events: timeline };
  }
  return { ...item, events: timeline };
}

export async function assertMaintenanceTranslationAccess(
  claims: SessionClaims,
  id: string,
  side: Side,
): Promise<void> {
  if (side === 'staff' && !maintenanceAccess(claims).work) fail('forbidden');
  await elevatedTx(async (tx) => {
    if (side === 'tenant') await tenantRow(tx, claims, id);
    else await staffRow(tx, claims, id);
  }, 15_000);
}

export async function readMaintenance(
  claims: SessionClaims,
  id: string,
  side: Side,
): Promise<MaintenanceDetail> {
  return elevatedTx(async (tx) => {
    const row = side === 'tenant' ? await tenantRow(tx, claims, id) : await staffRow(tx, claims, id);
    const access = maintenanceAccess(claims);
    const result = await detail(tx, row, side, side === 'staff' && (access.admin || access.work));
    if (side === 'staff' && access.admin) {
      const metadata = mwObject(row.metadata);
      return {
        ...result,
        hasTracking:
          Boolean(metadata.maintenanceTrip) || storedTrackingTrips(row.metadata).length > 0,
      };
    }
    return result;
  }, 15_000);
}

async function actorName(tx: Tx, userId: string): Promise<string> {
  const [user] = await tx
    .select({ name: users.displayName })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user?.name ?? '';
}

type Notice = {
  template:
    | 'maintenance-appointment'
    | 'maintenance-assignment'
    | 'maintenance-closed'
    | 'maintenance-reopened'
    | 'maintenance-update';
  title: string;
  lines: string[];
  customer?: boolean;
  assignee?: string | null;
  team?: boolean;
  admin?: boolean;
  whatsapp?: boolean;
};

async function notify(tx: Tx, row: Row, notice: Notice, whatsappEnabled: boolean): Promise<void> {
  try {
    await tx.transaction(async (sp) => {
      const [item] = await readItems(sp, row.organizationId, row.id);
      if (!item) return;
      const staff = await members(sp, row.organizationId);
      const recipients: Array<{
        email: string | null;
        phone: string | null;
        name: string | null;
        customer: boolean;
      }> = [];
      const partyId = customerParty(row);
      if (notice.customer && partyId) {
        const requester = mwObject(row.metadata).requesterUserId;
        const [party] = await sp
          .select({ email: parties.email, name: parties.displayName, phone: parties.phone })
          .from(parties)
          .where(and(eq(parties.id, partyId), eq(parties.organizationId, row.organizationId)))
          .limit(1);
        let userEmail: string | null = null;
        if (typeof requester === 'string' && UUID.test(requester)) {
          const [user] = await sp
            .select({ email: users.email })
            .from(users)
            .where(and(eq(users.id, requester), sql`${users.disabledAt} is null`))
            .limit(1);
          userEmail = user?.email ?? null;
        }
        if (party) {
          recipients.push({
            email: emailableAddress(party.email) ?? emailableAddress(userEmail),
            phone: party.phone,
            name: party.name,
            customer: true,
          });
        }
      }
      const team = staff.filter((m) => m.maintenance);
      const selected = new Set<string>();
      if (notice.assignee) selected.add(notice.assignee);
      if (notice.team) for (const m of team.length ? team : staff.filter((m) => m.admin)) selected.add(m.id);
      if (notice.admin) for (const m of staff.filter((m) => m.admin)) selected.add(m.id);
      for (const m of staff) {
        if (selected.has(m.id))
          recipients.push({ email: m.email, phone: m.phone, name: m.name, customer: false });
      }
      const details = [
        { label: 'رقم البلاغ', value: item.reference },
        { label: 'الموضوع', value: item.subject },
        { label: 'الموقع', value: maintenanceLocation(item, true) || '—' },
        ...(item.flow.scheduledAt
          ? [{ label: 'موعد الصيانة (بتوقيت عُمان)', value: maintenanceDate(item.flow.scheduledAt, true) }]
          : []),
        ...(item.flow.assigneeName ? [{ label: 'الفني المسؤول', value: item.flow.assigneeName }] : []),
      ];
      const eventId = randomUUID();
      const emails = new Set<string>();
      const phones = new Set<string>();
      for (const person of recipients) {
        const link = appLink(
          person.customer
            ? `/ar/tenant/requests?maintenance=${row.id}`
            : `/ar/owner/maintenance?focus=${row.id}`,
        );
        const email = emailableAddress(person.email);
        if (email && !emails.has(email.toLowerCase())) {
          emails.add(email.toLowerCase());
          await queueBrandedEmail(sp, {
            templateId: notice.template,
            orgId: row.organizationId,
            recipient: email,
            recipientName: person.name,
            aggregateType: 'tenant_request',
            aggregateId: row.id,
            tone: 'maintenance',
            subject: `${notice.title} — ${row.reference}`,
            title: notice.title,
            lines: notice.lines,
            details,
            cta: { label: 'فتح بلاغ الصيانة', url: link },
          });
        }
        if (notice.whatsapp && whatsappEnabled && person.phone) {
          const phone = person.phone.replace(/\D/g, '').replace(/^00/, '');
          const normalized = phone.length === 8 ? `968${phone}` : phone;
          if (!phones.has(normalized)) {
            phones.add(normalized);
            await queueWhatsApp(sp, {
              orgId: row.organizationId,
              recipientPhone: person.phone,
              aggregateType: 'tenant_request',
              aggregateId: row.id,
              dedupeKey: `maintenance:${eventId}:${normalized}`,
              templateId: notice.template,
              draft: {
                templateId: notice.template,
                tone: 'maintenance',
                recipientName: person.name,
                titleAr: notice.title,
                titleEn: notice.title,
                linesAr: notice.lines,
                details: details.map((d) => ({ labelAr: d.label, labelEn: d.label, value: d.value })),
                link,
                linkLabelAr: 'فتح بلاغ الصيانة',
                linkLabelEn: 'Open maintenance report',
              },
            });
          }
        }
      }
    });
  } catch (error) {
    console.error(
      'maintenance notification failed',
      row.id,
      error instanceof Error ? error.message : 'unknown',
    );
  }
}

async function whatsappReady(): Promise<boolean> {
  try {
    return Boolean(await loadWhatsAppConfig());
  } catch {
    return false;
  }
}

function imageType(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (bytes.length >= 8 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.readUInt32BE(4) === 0x0d0a1a0a)
    return 'image/png';
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

type PreparedPhoto = { mime: string; data: string };

async function preparePhoto(bytes: Buffer): Promise<PreparedPhoto> {
  const mime = imageType(bytes);
  if (!mime || bytes.length > 4_000_000) fail('mw_photo');
  const branded = await brandUploadedPhoto(
    `data:${mime};base64,${bytes.toString('base64')}`,
    HANDOVER_PHOTO_MAX,
  );
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(branded);
  if (!match || branded.length > HANDOVER_PHOTO_MAX * 2) fail('mw_photo');
  return { mime: match[1]!, data: match[2]! };
}

async function storePhoto(
  tx: Tx,
  row: Pick<Row, 'id' | 'organizationId' | 'reference'>,
  actor: string,
  name: string,
  photo: PreparedPhoto,
  stage: 'report' | 'work' | 'after',
  side: 'tenant' | 'team',
  cycle: number,
) {
  const mediaId = randomUUID();
  const [event] = await tx
    .insert(workflowEvents)
    .values({
      organizationId: row.organizationId,
      actorUserId: actor,
      resourceType: 'operational_request',
      resourceId: row.id,
      eventType: 'tenant_request.media',
      metadata: {
        reference: row.reference,
        mediaId,
        kind: 'photo',
        stage,
        storage: 'inline',
        mime: photo.mime,
        data: photo.data,
      },
    })
    .returning({ id: workflowEvents.id });
  const entry = {
    id: mediaId,
    eventId: event!.id,
    kind: 'photo',
    stage,
    by: side,
    name,
    at: new Date().toISOString(),
    cycle,
  };
  await tx
    .update(operationalRequests)
    .set({
      metadata: sql`jsonb_set(${operationalRequests.metadata}, '{media}', coalesce(${operationalRequests.metadata}->'media', '[]'::jsonb) || ${JSON.stringify([entry])}::jsonb)`,
    })
    .where(eq(operationalRequests.id, row.id));
  return mediaId;
}

function decodePhotos(value: unknown, max: number): Buffer[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) fail('mw_photo');
  return value.map((entry) => {
    if (typeof entry !== 'string') return fail('mw_photo');
    const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(entry);
    if (!match) return fail('mw_photo');
    return Buffer.from(match[1]!, 'base64');
  });
}

export async function createMaintenance(claims: SessionClaims, input: Record<string, unknown>) {
  if (!maintenanceAccess(claims).create) fail('forbidden');
  const orgId = claims.organizationId!;
  const photos: PreparedPhoto[] = [];
  for (const bytes of decodePhotos(input.photos, 4)) photos.push(await preparePhoto(bytes));
  const result = await elevatedTx(async (tx) => {
    let propertyId = str(input.propertyId, 40);
    let unitId = str(input.unitId, 40) || null;
    let subject = str(input.subject, 200);
    let description = str(input.description, 2000);
    let category = str(input.category, 40) || 'other';
    let priority: unknown = input.priority ?? 'normal';
    const legacyId = str(input.legacyTicketId, 40);
    if (legacyId) {
      if (!UUID.test(legacyId)) fail('mw_invalid');
      const [ticket] = await tx
        .select()
        .from(maintenanceTickets)
        .where(and(eq(maintenanceTickets.id, legacyId), eq(maintenanceTickets.organizationId, orgId)))
        .for('update')
        .limit(1);
      if (!ticket) fail('mw_not_found');
      const [existing] = await tx
        .select({ id: operationalRequests.id })
        .from(operationalRequests)
        .where(
          and(
            eq(operationalRequests.organizationId, orgId),
            sql`${operationalRequests.metadata}->>'legacyTicketId' = ${legacyId}`,
          ),
        )
        .limit(1);
      if (existing) return { id: existing.id };
      const [unit] = await tx
        .select({ propertyId: units.propertyId })
        .from(units)
        .where(and(eq(units.id, ticket.unitId), eq(units.organizationId, orgId)))
        .limit(1);
      if (!unit) fail('mw_location');
      propertyId = unit.propertyId;
      unitId = ticket.unitId;
      subject = ticket.title;
      description = ticket.description;
      category = ticket.category || 'other';
      priority = ticket.priority;
    }
    if (!UUID.test(propertyId) || (unitId && !UUID.test(unitId))) fail('mw_location');
    if (subject.length < 2 || description.length < 2 || !isPriority(priority)) fail('mw_invalid');
    const [property] = await tx
      .select({ id: properties.id })
      .from(properties)
      .where(
        and(
          eq(properties.id, propertyId),
          eq(properties.organizationId, orgId),
          ne(properties.status, 'archived'),
        ),
      )
      .limit(1);
    if (!property) fail('mw_location');
    if (unitId) {
      const [unit] = await tx
        .select({ id: units.id })
        .from(units)
        .where(
          and(
            eq(units.id, unitId),
            eq(units.organizationId, orgId),
            eq(units.propertyId, propertyId),
            ne(units.status, 'archived'),
          ),
        )
        .limit(1);
      if (!unit) fail('mw_location');
    }
    const submissionId = str(input.submissionId, 80);
    if (submissionId) {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`maintenance-create:${orgId}:${submissionId}`}))`,
      );
      const [existing] = await tx
        .select({ id: operationalRequests.id })
        .from(operationalRequests)
        .where(
          and(
            eq(operationalRequests.organizationId, orgId),
            eq(operationalRequests.source, ADMIN_MAINTENANCE_SOURCE),
            sql`${operationalRequests.metadata}->>'submissionId' = ${submissionId}`,
          ),
        )
        .limit(1);
      if (existing) return { id: existing.id };
    }
    const [lease] =
      unitId && input.linkTenant === true
        ? await tx
            .select({
              id: leases.id,
              tenantPartyId: leases.tenantPartyId,
              contractId: leases.contractId,
            })
            .from(leases)
            .where(
              and(
                eq(leases.organizationId, orgId),
                eq(leases.unitId, unitId),
                inArray(leases.status, ['active', 'cancel_requested']),
              ),
            )
            .orderBy(desc(leases.startsOn))
            .limit(1)
        : [];
    const now = new Date();
    const reference = `MN-${now.toISOString().slice(2, 10).replaceAll('-', '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
    const [row] = await tx
      .insert(operationalRequests)
      .values({
        organizationId: orgId,
        reference,
        type: 'maintenance',
        requesterPartyId: lease?.tenantPartyId ?? null,
        propertyId,
        unitId,
        subject,
        description,
        priority,
        status: 'approved',
        source: ADMIN_MAINTENANCE_SOURCE,
        metadata: {
          category,
          replies: [],
          createdByUserId: claims.sub,
          maintenanceKind: input.kind === 'preventive' ? 'preventive' : 'corrective',
          routing: { department: 'maintenance', approvedAt: now.toISOString(), approvedBy: claims.sub },
          ...(submissionId ? { submissionId } : {}),
          ...(legacyId ? { legacyTicketId: legacyId } : {}),
          ...(lease ? { leaseId: lease.id, contractId: lease.contractId } : {}),
        },
      })
      .returning();
    if (!row) fail('mw_invalid');
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'operational_request',
      resourceId: row.id,
      eventType: 'maintenance.created',
      toStatus: 'approved',
      note: description,
      metadata: { reference },
    });
    const name = await actorName(tx, claims.sub);
    for (const photo of photos) await storePhoto(tx, row, claims.sub, name, photo, 'report', 'team', 1);
    await notifyRequestDepartment(tx, {
      orgId,
      requestId: row.id,
      reference,
      type: 'maintenance',
    });
    return { id: row.id };
  }, 20_000);
  sendQueuedEmailsSoon();
  return result;
}

function appointment(input: Record<string, unknown>): string {
  const at = parseMaintenanceAppointment(input.date, input.time);
  if (!at || new Date(at).getTime() < Date.now() - 5 * 60_000) fail('mw_appointment');
  return at;
}

async function checkConflict(
  tx: Tx,
  row: Row,
  assigneeId: string,
  at: string,
  duration: number,
  allow: boolean,
) {
  // Serialize scheduling for one technician so concurrent bookings cannot overlap unnoticed.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`maintenance-assignee:${row.organizationId}:${assigneeId}`}))`,
  );
  if (allow) return;
  const others = await tx
    .select({ metadata: operationalRequests.metadata })
    .from(operationalRequests)
    .where(
      and(
        eq(operationalRequests.organizationId, row.organizationId),
        eq(operationalRequests.type, 'maintenance'),
        ne(operationalRequests.id, row.id),
        inArray(operationalRequests.status, ['approved', 'in_progress', 'on_hold']),
        sql`${operationalRequests.metadata}->'maintenanceFlow'->>'assigneeId' = ${assigneeId}`,
      ),
    );
  const start = new Date(at).getTime();
  const end = start + duration * 60_000;
  for (const other of others) {
    const f = maintenanceFlow(other.metadata);
    if (!f.scheduledAt || f.stage === 'closed' || f.stage === 'reopened') continue;
    const otherStart = new Date(f.scheduledAt).getTime();
    const otherEnd = otherStart + f.durationMinutes * 60_000;
    if (start < otherEnd && otherStart < end) fail('mw_conflict');
  }
}

function baseStatus(flow: MaintenanceFlow, row: Row): Row['status'] {
  if (unpaid(row)) return 'on_hold';
  switch (flow.stage) {
    case 'in_progress':
      return 'in_progress';
    case 'on_hold':
      return 'on_hold';
    case 'closed':
      return 'completed';
    default:
      return 'approved';
  }
}

async function syncTasks(tx: Tx, row: Row, flow: MaintenanceFlow, status: Row['status']) {
  await tx
    .update(workTasks)
    .set({
      status,
      ...(flow.assigneeId ? { assignedToUserId: flow.assigneeId } : {}),
      ...(flow.scheduledAt ? { startsAt: new Date(flow.scheduledAt) } : {}),
      completedAt: status === 'completed' ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(workTasks.organizationId, row.organizationId),
        eq(workTasks.relatedType, 'maintenance_request'),
        eq(workTasks.relatedId, row.id),
        sql`${workTasks.status}::text not in ('cancelled', 'rejected')`,
      ),
    );
}

const TRACKING_RESOURCE = 'maintenance_tracking';

type StoredTrackingTrip = {
  id: string;
  technicianId: string;
  technicianName: string | null;
  startedAt: string;
  endedAt: string | null;
};

function storedTrackingTrips(metadata: unknown): StoredTrackingTrip[] {
  const value = mwObject(metadata).maintenanceTrackingTrips;
  return Array.isArray(value) ? (value as StoredTrackingTrip[]) : [];
}

function movementEntry(
  trip: Pick<StoredTrackingTrip, 'id' | 'technicianId' | 'technicianName'>,
  kind: MaintenanceMovementKind,
  position: MaintenancePosition | null,
  at: string,
  extra: Partial<MaintenanceMovement> = {},
): MaintenanceMovement {
  return {
    id: randomUUID(),
    tripId: trip.id,
    technicianId: trip.technicianId,
    technicianName: trip.technicianName,
    kind,
    at,
    receivedAt: new Date().toISOString(),
    latitude: position?.latitude ?? null,
    longitude: position?.longitude ?? null,
    accuracy: position?.accuracy ?? null,
    ...extra,
  };
}

async function saveMovements(tx: Tx, row: Row, entries: MaintenanceMovement[]) {
  if (!entries.length) return;
  await tx
    .insert(workflowEvents)
    .values(
      entries.map((entry) => ({
        id: entry.id,
        organizationId: row.organizationId,
        actorUserId: entry.technicianId,
        resourceType: TRACKING_RESOURCE,
        resourceId: row.id,
        eventType: `maintenance_tracking.${entry.kind}`,
        occurredAt: new Date(entry.at),
        metadata: { ...entry, internal: true },
      })),
    )
    .onConflictDoNothing({ target: workflowEvents.id });
}

function trackingTripInfo(row: Row, trip: MaintenanceTrip): StoredTrackingTrip {
  const existing = storedTrackingTrips(row.metadata).find((item) => item.id === trip.id);
  return (
    existing ?? {
      id: trip.id,
      technicianId: trip.technicianId,
      technicianName: maintenanceFlow(row.metadata).assigneeName,
      startedAt: trip.startedAt,
      endedAt: null,
    }
  );
}

/** Preserve the known points of a trip that began before movement logging was added. */
function legacyMovements(row: Row, trip: MaintenanceTrip): MaintenanceMovement[] {
  if (trip.movementLogged) return [];
  const info = trackingTripInfo(row, trip);
  const first = trip.trail?.[0];
  const entries: MaintenanceMovement[] = [];
  if (first) {
    entries.push(
      movementEntry(
        info,
        'started',
        { ...trip.position, latitude: first.latitude, longitude: first.longitude },
        trip.startedAt,
        { accuracy: trip.startedAt === trip.position.updatedAt ? trip.position.accuracy : null },
      ),
    );
  }
  if (trip.position.updatedAt !== trip.startedAt)
    entries.push(movementEntry(info, 'moving', trip.position, trip.position.updatedAt));
  return entries;
}

async function endMovementTrip(
  tx: Tx,
  row: Row,
  data: Record<string, unknown>,
  action: string,
  at: string,
  actor: string,
  input: Record<string, unknown>,
) {
  const raw = mwObject(mwObject(row.metadata).maintenanceTrip);
  if (typeof raw.id !== 'string' || typeof raw.technicianId !== 'string') return;
  const trip = raw as unknown as MaintenanceTrip;
  const info = { ...trackingTripInfo(row, trip), endedAt: at };
  let position: MaintenancePosition | null = trip.position ?? null;
  let lastKnown = true;
  if (action === 'start' && actor === trip.technicianId && input.position) {
    try {
      position = parseMaintenancePosition(input.position, new Date(at));
      lastKnown = false;
    } catch {
      /* Arrival still records the last known location. */
    }
  }
  const kind: MaintenanceMovementKind =
    action === 'start' ? 'arrived' : action === 'stop_drive' ? 'stopped' : 'ended';
  await saveMovements(tx, row, [
    ...legacyMovements(row, trip),
    movementEntry(info, kind, position, at, { lastKnown }),
  ]);
  data.maintenanceTrackingTrips = [
    ...storedTrackingTrips(row.metadata).filter((item) => item.id !== trip.id),
    info,
  ];
}

export async function actOnMaintenance(
  claims: SessionClaims,
  id: string,
  input: Record<string, unknown>,
  side: Side,
) {
  const action = str(input.action, 30);
  if (side === 'tenant' && !['comment', 'rate'].includes(action)) fail('forbidden');
  const access = maintenanceAccess(claims);
  if (side === 'staff' && !access.work) fail('forbidden');
  const translationScope = { userId: claims.sub, requestId: id, side };
  const bilingualNote =
    action === 'comment' || action === 'schedule' || action === 'reopen'
      ? verifiedMaintenanceMessage(translationScope, input.note, input.noteTranslation)
      : '';
  const bilingualInstructions =
    action === 'schedule'
      ? verifiedMaintenanceMessage(
          translationScope,
          input.instructions,
          input.instructionsTranslation,
        )
      : '';

  const whatsappEnabled = ['schedule', 'drive', 'close', 'reopen', 'cancel'].includes(action)
    ? await whatsappReady()
    : false;

  // Prepare closure photos before opening the transaction.
  const closurePhotos: PreparedPhoto[] = [];
  if (side === 'staff' && action === 'close') {
    for (const bytes of decodePhotos(input.photos, 4)) closurePhotos.push(await preparePhoto(bytes));
  }

  const result = await elevatedTx(async (tx) => {
    const row = side === 'tenant' ? await tenantRow(tx, claims, id, true) : await staffRow(tx, claims, id, true);
    const orgId = row.organizationId;
    const data = { ...mwObject(row.metadata) };
    const flow = maintenanceFlow(data);
    const stage = maintenanceStage(row);
    const now = new Date();
    const at = now.toISOString();
    const note = str(input.note, 2000);
    let name = await actorName(tx, claims.sub);
    if (side === 'tenant' && row.requesterPartyId) {
      const [party] = await tx
        .select({ name: parties.displayName })
        .from(parties)
        .where(and(eq(parties.id, row.requesterPartyId), eq(parties.organizationId, orgId)))
        .limit(1);
      name = party?.name || name;
    }
    if (
      typeof input.version === 'number' &&
      input.version !== flow.version &&
      !['comment', 'rate'].includes(action)
    )
      fail('mw_state');

    let status: Row['status'] = row.status;
    let priority = row.priority;
    let eventType = `maintenance.${action}`;
    let eventNote = note;
    let internal = false;
    let notice: Notice | null = null;
    let publicReply = false;
    let changedFlow = false;
    let taskId: string | null = null;

    const requireOpen = () => {
      if (isMaintenanceClosed(stage) || stage === 'pending_admin') fail('mw_state');
    };
    const requireTechnician = () => {
      if (!access.admin && flow.assigneeId !== claims.sub) fail('forbidden');
    };
    const requireAdmin = () => {
      if (!access.admin) fail('forbidden');
    };

    switch (action) {
      case 'reject': {
        requireAdmin();
        if (stage !== 'pending_admin') fail('mw_state');
        if (!note) fail('mw_reason');
        status = 'rejected';
        publicReply = true;
        notice = {
          template: 'maintenance-update',
          title: 'نتيجة مراجعة بلاغ الصيانة',
          lines: [`لم تعتمد الإدارة بلاغ الصيانة ${row.reference}.`, `السبب: ${note}`],
          customer: true,
        };
        break;
      }
      case 'approve': {
        requireAdmin();
        if (stage !== 'pending_admin') fail('mw_state');
        status = 'approved';
        data.routing = { department: 'maintenance', approvedAt: at, approvedBy: claims.sub };
        eventNote = note || 'اعتمدت الإدارة البلاغ وأرسلته إلى فريق الصيانة.';
        publicReply = true;
        await notifyRequestDepartment(tx, {
          orgId,
          requestId: row.id,
          reference: row.reference,
          type: 'maintenance',
        });
        notice = {
          template: 'maintenance-update',
          title: 'تم اعتماد بلاغ الصيانة',
          lines: [
            `اعتمدت الإدارة بلاغ الصيانة ${row.reference} وأرسلته إلى فريق الصيانة، وسيصلك موعد الزيارة بعد تحديده.`,
            ...(note ? [note] : []),
          ],
          customer: true,
        };
        break;
      }
      case 'schedule': {
        requireOpen();
        if (stage === 'in_progress' || stage === 'on_hold') fail('mw_state');
        const scheduledAt = appointment(input);
        const assigneeId = str(input.assigneeId, 40);
        const person = (await members(tx, orgId)).find((m) => m.id === assigneeId);
        if (!person) fail('mw_assignee');
        const duration = input.durationMinutes === undefined ? 60 : Number(input.durationMinutes);
        if (![30, 60, 90, 120, 180, 240, 480].includes(duration)) fail('mw_invalid');
        await checkConflict(tx, row, person.id, scheduledAt, duration, input.allowConflict === true);
        const previousAssignee = flow.assigneeId;
        const rescheduling = Boolean(flow.scheduledAt);
        flow.stage = 'scheduled';
        flow.assigneeId = person.id;
        flow.assigneeName = person.name;
        flow.scheduledAt = scheduledAt;
        flow.durationMinutes = duration;
        flow.receivedAt = null;
        flow.startedAt = null;
        flow.holdReason = null;
        flow.resumeStage = null;
        if (isPriority(input.priority)) priority = input.priority;
        changedFlow = true;
        status = baseStatus(flow, row);
        eventType = rescheduling ? 'maintenance.reschedule' : 'maintenance.schedule';
        eventNote = [
          `موعد الصيانة: ${maintenanceDate(scheduledAt, true)} بتوقيت عُمان.`,
          `الفني المسؤول: ${person.name}.`,
          bilingualNote,
        ]
          .filter(Boolean)
          .join('\n');
        publicReply = true;
        const instructions = bilingualInstructions;
        if (instructions) {
          await tx.insert(workflowEvents).values({
            organizationId: orgId,
            actorUserId: claims.sub,
            resourceType: 'operational_request',
            resourceId: row.id,
            eventType: 'maintenance.internal',
            note: instructions,
            metadata: { internal: true, cycle: flow.cycle },
          });
        }
        notice = {
          template: 'maintenance-appointment',
          title: rescheduling ? 'تحديث موعد الصيانة' : 'تم تحديد موعد الصيانة',
          lines: [
            `حدّد فريق الصيانة موعد الزيارة للبلاغ ${row.reference} يوم ${maintenanceDate(scheduledAt, true)} بتوقيت عُمان.`,
            `الفني المسؤول: ${person.name}.`,
            ...(bilingualNote ? [bilingualNote] : []),
            ...(unpaid(row) ? ['يبدأ تنفيذ الصيانة بعد سداد فاتورة الصيانة.'] : []),
          ],
          customer: true,
          assignee: person.id,
          whatsapp: true,
        };
        if (previousAssignee && previousAssignee !== person.id) {
          await notify(
            tx,
            row,
            {
              template: 'maintenance-assignment',
              title: 'تم نقل بلاغ صيانة إلى فني آخر',
              lines: [`نُقل بلاغ الصيانة ${row.reference} إلى ${person.name}.`],
              assignee: previousAssignee,
            },
            false,
          );
        }
        break;
      }
      case 'receive': {
        if (stage !== 'scheduled') fail('mw_state');
        requireTechnician();
        flow.stage = 'received';
        flow.receivedAt = at;
        changedFlow = true;
        status = baseStatus(flow, row);
        eventNote = note || `استلم ${name} بلاغ الصيانة.`;
        break;
      }
      case 'drive': {
        if (stage !== 'received') fail('mw_state');
        if (flow.assigneeId !== claims.sub) fail('mw_driver');
        const position = parseMaintenancePosition(input.position, now);
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext(${`maintenance-drive:${orgId}:${claims.sub}`}))`,
        );
        const others = await tx
          .select({ status: operationalRequests.status, metadata: operationalRequests.metadata })
          .from(operationalRequests)
          .where(
            and(
              eq(operationalRequests.organizationId, orgId),
              eq(operationalRequests.type, 'maintenance'),
              ne(operationalRequests.id, row.id),
              sql`${operationalRequests.metadata}->'maintenanceTrip'->>'technicianId' = ${claims.sub}`,
            ),
          );
        if (others.some((other) => activeMaintenanceTrip(other))) fail('mw_trip_active');
        flow.stage = 'en_route';
        changedFlow = true;
        status = baseStatus(flow, row);
        const startedTrip: MaintenanceTrip = {
          id: randomUUID(),
          technicianId: claims.sub,
          startedAt: at,
          position,
          trail: [{ latitude: position.latitude, longitude: position.longitude }],
          lastContactAt: at,
          connection: 'active',
          movementLogged: true,
          lastLoggedAt: at,
          lastLoggedPosition: { latitude: position.latitude, longitude: position.longitude },
        };
        data.maintenanceTrip = startedTrip;
        const startedInfo: StoredTrackingTrip = {
          id: startedTrip.id,
          technicianId: claims.sub,
          technicianName: flow.assigneeName ?? name,
          startedAt: at,
          endedAt: null,
        };
        data.maintenanceTrackingTrips = [...storedTrackingTrips(row.metadata), startedInfo];
        await saveMovements(tx, row, [movementEntry(startedInfo, 'started', position, at)]);
        eventNote = `الفني ${flow.assigneeName ?? name} في الطريق إلى الموقع.`;
        notice = {
          template: 'maintenance-update',
          title: 'الفني في الطريق إليك',
          lines: [
            `الفني ${flow.assigneeName ?? name} في الطريق إلى موقع الصيانة للبلاغ ${row.reference}.`,
            'يمكنك متابعة موقع الفني مباشرة من صفحة البلاغ.',
          ],
          customer: true,
          whatsapp: true,
        };
        break;
      }
      case 'stop_drive': {
        if (stage !== 'en_route') fail('mw_state');
        requireTechnician();
        flow.stage = 'received';
        changedFlow = true;
        status = baseStatus(flow, row);
        delete data.maintenanceTrip;
        eventNote = 'أوقف الفني الرحلة ومشاركة الموقع المباشر.';
        notice = {
          template: 'maintenance-update',
          title: 'توقف الفني عن التوجه إلى الموقع مؤقتاً',
          lines: [`توقف الفني عن التوجه إلى موقع الصيانة للبلاغ ${row.reference}، وانتهت مشاركة موقعه.`],
          customer: true,
        };
        break;
      }
      case 'start': {
        if (stage !== 'scheduled' && stage !== 'received' && stage !== 'en_route') fail('mw_state');
        requireTechnician();
        if (unpaid(row)) fail('mw_payment');
        flow.stage = 'in_progress';
        flow.receivedAt ??= at;
        flow.startedAt = at;
        changedFlow = true;
        status = 'in_progress';
        eventNote = note || `بدأ ${name} تنفيذ أعمال الصيانة.`;
        notice = {
          template: 'maintenance-update',
          title: 'بدأ تنفيذ الصيانة',
          lines: [`بدأ الفني ${flow.assigneeName ?? name} تنفيذ أعمال الصيانة للبلاغ ${row.reference}.`],
          customer: true,
        };
        break;
      }
      case 'hold': {
        if (!['new', 'reopened', 'scheduled', 'received', 'en_route', 'in_progress'].includes(stage))
          fail('mw_state');
        if (flow.assigneeId && !access.admin && flow.assigneeId !== claims.sub) fail('forbidden');
        if (unpaid(row)) fail('mw_payment');
        if (!note) fail('mw_reason');
        flow.resumeStage = (stage === 'en_route' ? 'received' : stage) as MaintenanceFlow['resumeStage'];
        flow.stage = 'on_hold';
        flow.holdReason = note;
        changedFlow = true;
        status = 'on_hold';
        publicReply = true;
        notice = {
          template: 'maintenance-update',
          title: 'تعليق بلاغ الصيانة مؤقتاً',
          lines: [`عُلّق بلاغ الصيانة ${row.reference} مؤقتاً.`, `السبب: ${note}`],
          customer: true,
        };
        break;
      }
      case 'resume': {
        if (stage !== 'on_hold') fail('mw_state');
        if (flow.assigneeId && !access.admin && flow.assigneeId !== claims.sub) fail('forbidden');
        if (unpaid(row)) fail('mw_payment');
        const previous = flow.resumeStage;
        flow.holdReason = null;
        flow.resumeStage = null;
        if (previous === 'new') {
          delete data.maintenanceFlow;
          status = 'approved';
        } else {
          flow.stage = previous ?? (flow.scheduledAt ? 'scheduled' : 'reopened');
          changedFlow = true;
          status = baseStatus(flow, row);
        }
        eventNote = note || 'استؤنفت متابعة بلاغ الصيانة.';
        break;
      }
      case 'close': {
        if (stage !== 'in_progress') fail('mw_state');
        requireTechnician();
        if (unpaid(row)) fail('mw_payment');
        if (!note) fail('mw_reason');
        const media = Array.isArray(data.media) ? (data.media as MaintenanceMedia[]) : [];
        if (!closurePhotos.length && !currentClosurePhotos(media, flow.cycle).length)
          fail('mw_photo');
        if (media.length + closurePhotos.length > 60) fail('mw_media_limit');
        for (const photo of closurePhotos)
          await storePhoto(tx, row, claims.sub, name, photo, 'after', 'team', flow.cycle);
        const [fresh] = await tx
          .select({ metadata: operationalRequests.metadata })
          .from(operationalRequests)
          .where(eq(operationalRequests.id, row.id))
          .limit(1);
        data.media = mwObject(fresh?.metadata).media ?? [];
        const parts = str(input.parts, 1000);
        flow.stage = 'closed';
        flow.closures = [
          ...flow.closures,
          { cycle: flow.cycle, at, byId: claims.sub, byName: name, resolution: note, parts },
        ];
        changedFlow = true;
        status = 'completed';
        eventNote = [note, parts ? `قطع الغيار والمواد: ${parts}` : ''].filter(Boolean).join('\n');
        publicReply = true;
        notice = {
          template: 'maintenance-closed',
          title: 'تم إغلاق بلاغ الصيانة',
          lines: [
            `أُنجزت أعمال الصيانة وأُغلق البلاغ ${row.reference}.`,
            `العمل المنفذ: ${note}`,
            ...(parts ? [`قطع الغيار والمواد: ${parts}`] : []),
            ...(customerParty(row)
              ? ['يمكن للعميل فتح البلاغ لإضافة تعليق وتقييم خدمة الصيانة.']
              : []),
          ],
          customer: true,
          team: true,
          admin: true,
          assignee: flow.assigneeId,
          whatsapp: true,
        };
        break;
      }
      case 'reopen': {
        if (side !== 'staff') fail('forbidden');
        if (stage !== 'closed') fail('mw_state');
        if (!note) fail('mw_reason');
        eventNote = bilingualNote;
        flow.cycle += 1;
        flow.stage = 'reopened';
        flow.scheduledAt = null;
        flow.receivedAt = null;
        flow.startedAt = null;
        flow.holdReason = null;
        flow.resumeStage = null;
        changedFlow = true;
        status = unpaid(row) ? 'on_hold' : 'approved';
        publicReply = true;
        data.routing ??= { department: 'maintenance', approvedAt: at, approvedBy: claims.sub };
        notice = {
          template: 'maintenance-reopened',
          title: 'إعادة فتح بلاغ الصيانة',
          lines: [
            `أُعيد فتح بلاغ الصيانة ${row.reference} لمتابعة المشكلة نفسها.`,
            `السبب: ${bilingualNote}`,
            'سيحدّد فريق الصيانة موعداً جديداً للزيارة.',
          ],
          customer: true,
          team: true,
          admin: true,
          whatsapp: true,
        };
        break;
      }
      case 'cancel': {
        requireAdmin();
        if (isMaintenanceClosed(stage)) fail('mw_state');
        if (!note) fail('mw_reason');
        await cancelMaintenanceInTx(tx, {
          orgId,
          requestId: row.id,
          actorUserId: claims.sub,
          automatic: false,
          note,
          status: 'cancelled',
        });
        await endMovementTrip(tx, row, data, action, at, claims.sub, input);
        await tx
          .update(operationalRequests)
          .set({
            metadata: data.maintenanceTrackingTrips
              ? sql`jsonb_set(${operationalRequests.metadata} - 'maintenanceTrip', '{maintenanceTrackingTrips}', ${JSON.stringify(data.maintenanceTrackingTrips)}::jsonb)`
              : sql`${operationalRequests.metadata} - 'maintenanceTrip'`,
          })
          .where(and(eq(operationalRequests.id, row.id), eq(operationalRequests.organizationId, orgId)));
        await syncTasks(tx, row, flow, 'cancelled');
        await tx.insert(workflowEvents).values({
          organizationId: orgId,
          actorUserId: claims.sub,
          resourceType: 'operational_request',
          resourceId: row.id,
          eventType: 'maintenance.cancel',
          fromStatus: row.status,
          toStatus: 'cancelled',
          note,
          metadata: { cycle: flow.cycle },
        });
        await notify(
          tx,
          row,
          {
            template: 'maintenance-update',
            title: 'أُلغي بلاغ الصيانة',
            lines: [`أُلغي بلاغ الصيانة ${row.reference}.`, `السبب: ${note}`],
            assignee: flow.assigneeId,
          },
          false,
        );
        return { id: row.id };
      }
      case 'comment': {
        if (!note) fail('mw_reason');
        eventNote = bilingualNote;
        internal = side === 'staff' && input.internal === true;
        if (internal) eventType = 'maintenance.internal';
        publicReply = !internal;
        if (internal) break;
        notice = {
          template: 'maintenance-update',
          title: 'تعليق جديد على بلاغ الصيانة',
          lines: [
            `${name}: ${bilingualNote}`,
            ...(side === 'tenant' && stage === 'closed'
              ? ['أُضيف التعليق بعد إغلاق البلاغ. يمكن للإدارة أو فريق الصيانة إعادة فتحه عند الحاجة.']
              : []),
          ],
          customer: side === 'staff',
          assignee: side === 'tenant' ? flow.assigneeId : null,
          team: side === 'tenant' && !flow.assigneeId && stage !== 'pending_admin',
          admin: side === 'tenant' && (stage === 'closed' || stage === 'pending_admin' || !flow.assigneeId),
        };
        break;
      }
      case 'rate': {
        if (side !== 'tenant') fail('forbidden');
        if (stage !== 'closed') fail('mw_state');
        const score = input.score;
        if (typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5)
          fail('mw_invalid');
        if (flow.ratings.some((r) => r.cycle === flow.cycle)) fail('mw_rated');
        flow.ratings = [...flow.ratings, { cycle: flow.cycle, score, comment: note, at }];
        flow.stage = 'closed';
        changedFlow = true;
        eventNote = `التقييم: ${score} من 5${note ? `\n${note}` : ''}`;
        notice = {
          template: 'maintenance-update',
          title: score <= 2 ? 'تقييم منخفض لخدمة الصيانة' : 'تقييم جديد لخدمة الصيانة',
          lines: [
            `قيّم العميل الصيانة للبلاغ ${row.reference} بـ ${score} من 5.`,
            ...(note ? [note] : []),
            ...(score <= 2 ? ['يرجى مراجعة البلاغ وإعادة فتحه إذا كانت المشكلة لم تُحل.'] : []),
          ],
          admin: true,
          team: score <= 2,
          assignee: flow.assigneeId,
        };
        break;
      }
      case 'priority': {
        requireOpen();
        if (!isPriority(input.priority)) fail('mw_invalid');
        priority = input.priority;
        eventNote = `الأولوية: ${MAINTENANCE_PRIORITIES[priority].ar}`;
        break;
      }
      case 'task': {
        if (stage === 'pending_admin') fail('mw_state');
        const existing = await tx
          .select({ id: workTasks.id })
          .from(workTasks)
          .where(
            and(
              eq(workTasks.organizationId, orgId),
              eq(workTasks.relatedType, 'maintenance_request'),
              eq(workTasks.relatedId, row.id),
              sql`${workTasks.status}::text not in ('completed','cancelled','rejected')`,
            ),
          )
          .limit(1);
        if (existing.length) fail('mw_task_exists');
        const title = str(input.title, 200) || `${row.reference} — ${row.subject}`.slice(0, 200);
        if (title.length < 2) fail('mw_invalid');
        const assigneeId =
          input.assigneeId === undefined ? flow.assigneeId : str(input.assigneeId, 40) || null;
        if (assigneeId && !(await members(tx, orgId)).some((m) => m.id === assigneeId))
          fail('mw_assignee');
        const taskPriority = isPriority(input.priority) ? input.priority : row.priority;
        let dueAt: Date | null = flow.scheduledAt ? new Date(flow.scheduledAt) : null;
        if (input.dueDate) {
          const due = parseMaintenanceAppointment(input.dueDate, '20:00');
          if (!due) fail('mw_invalid');
          dueAt = new Date(due);
        }
        const [item] = await readItems(tx, orgId, row.id);
        const [count] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(workTasks)
          .where(eq(workTasks.organizationId, orgId));
        const reference = `TSK-${String((count?.n ?? 0) + 1).padStart(5, '0')}-${randomUUID().slice(0, 4).toUpperCase()}`;
        const taskStatus: Row['status'] =
          stage === 'closed'
            ? 'pending'
            : stage === 'in_progress'
              ? 'in_progress'
              : stage === 'on_hold'
                ? 'on_hold'
                : 'pending';
        const [task] = await tx
          .insert(workTasks)
          .values({
            organizationId: orgId,
            reference,
            title,
            description: [
              `بلاغ الصيانة: ${row.reference}`,
              item ? `الموقع: ${maintenanceLocation(item, true)}` : '',
              row.description ?? '',
              note,
              `فتح بلاغ الصيانة: ${appLink(`/ar/owner/maintenance?focus=${row.id}`)}`,
            ]
              .filter(Boolean)
              .join('\n\n')
              .slice(0, 4000),
            category: 'maintenance',
            status: taskStatus,
            priority: taskPriority,
            createdByUserId: claims.sub,
            assignedToUserId: assigneeId,
            propertyId: item?.propertyId ?? row.propertyId,
            unitId: row.unitId,
            relatedType: 'maintenance_request',
            relatedId: row.id,
            startsAt: flow.scheduledAt ? new Date(flow.scheduledAt) : null,
            dueAt,
            checklist: [
              { label: 'التوجه إلى الموقع ومعاينة المشكلة', done: false },
              { label: 'تنفيذ أعمال الصيانة', done: false },
              { label: 'تصوير الحل وإغلاق بلاغ الصيانة', done: false },
            ],
          })
          .returning({ id: workTasks.id });
        if (!task) fail('mw_invalid');
        taskId = task.id;
        await tx.insert(workflowEvents).values({
          organizationId: orgId,
          actorUserId: claims.sub,
          resourceType: 'work_task',
          resourceId: task.id,
          eventType: 'task.created',
          toStatus: taskStatus,
          note: title,
          metadata: {
            tags: ['صيانة', row.reference],
            followers: assigneeId ? [{ userId: assigneeId, duty: 'lead' }] : [],
            maintenanceRequestId: row.id,
          },
        });
        if (item?.propertyId) {
          const label = maintenanceLocation(item, true);
          await tx.insert(workflowEvents).values({
            organizationId: orgId,
            actorUserId: claims.sub,
            resourceType: 'work_task',
            resourceId: task.id,
            eventType: 'task.link',
            note: label,
            metadata: {
              kind: row.unitId ? 'unit' : 'property',
              id: row.unitId ?? item.propertyId,
              label,
              partyId: null,
              propertyId: item.propertyId,
              unitId: row.unitId,
              propertyLabel: item.propertyAr,
              unitLabel: item.unitAr,
              partyLabel: null,
            },
          });
        }
        internal = true;
        eventNote = `أُنشئت المهمة ${reference}: ${title}`;
        if (assigneeId) {
          await notify(
            tx,
            row,
            {
              template: 'maintenance-assignment',
              title: 'مهمة صيانة جديدة',
              lines: [`أُسندت إليك المهمة ${reference} المرتبطة ببلاغ الصيانة ${row.reference}.`],
              assignee: assigneeId,
            },
            false,
          );
        }
        break;
      }
      default:
        fail('mw_invalid');
    }

    if (changedFlow) {
      flow.version += 1;
      data.maintenanceFlow = flow;
      // Location sharing ends as soon as the technician leaves the driving stage.
      if (flow.stage !== 'en_route') {
        await endMovementTrip(tx, row, data, action, at, claims.sub, input);
        delete data.maintenanceTrip;
      }
    }
    if (publicReply) {
      const reply = {
        at,
        by: side === 'tenant' ? ('tenant' as const) : ('owner' as const),
        name,
        note: eventNote,
        maintenance: true,
        ...(status !== row.status && status !== 'draft' ? { status } : {}),
      };
      data.replies = [...(Array.isArray(data.replies) ? data.replies : []), reply].slice(-40);
    }
    const [updated] = await tx
      .update(operationalRequests)
      .set({
        status,
        priority,
        metadata: data,
        updatedAt: now,
        ...(changedFlow && flow.assigneeId ? { assignedToUserId: flow.assigneeId } : {}),
        ...(action === 'schedule' || action === 'reopen'
          ? { dueAt: flow.scheduledAt ? new Date(flow.scheduledAt) : null }
          : {}),
        ...(action === 'close' || action === 'reject' ? { completedAt: now } : {}),
        ...(action === 'reopen' ? { completedAt: null } : {}),
      })
      .where(and(eq(operationalRequests.id, row.id), eq(operationalRequests.organizationId, orgId)))
      .returning();
    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'operational_request',
      resourceId: row.id,
      eventType,
      fromStatus: row.status,
      toStatus: status,
      note: eventNote || null,
      metadata: {
        reference: row.reference,
        cycle: flow.cycle,
        ...(internal ? { internal: true } : {}),
        ...(taskId ? { taskId } : {}),
      },
    });
    if (changedFlow || action === 'resume' || action === 'reject') {
      // A follow-up task created after closure remains independent until the report is reopened.
      if (stage !== 'closed' || action === 'reopen') await syncTasks(tx, row, flow, status);
    }
    if (notice && updated) await notify(tx, updated, notice, whatsappEnabled);
    const trip = action === 'drive' ? (data.maintenanceTrip as MaintenanceTrip | undefined) : undefined;
    return { id: row.id, ...(taskId ? { taskId } : {}), ...(trip ? { tripId: trip.id } : {}) };
  }, 30_000);
  sendQueuedEmailsSoon();
  return result;
}

export async function addMaintenancePhoto(
  claims: SessionClaims,
  id: string,
  bytes: Buffer,
  stage: 'report' | 'work' | 'after',
  side: Side,
) {
  const photo = await preparePhoto(bytes);
  return elevatedTx(async (tx) => {
    const row = side === 'tenant' ? await tenantRow(tx, claims, id, true) : await staffRow(tx, claims, id, true);
    const current = maintenanceStage(row);
    const flow = maintenanceFlow(row.metadata);
    const access = maintenanceAccess(claims);
    if (side === 'staff') {
      if (!access.work) fail('forbidden');
      if (isMaintenanceClosed(current) || current === 'pending_admin') fail('mw_state');
      if (stage === 'report') fail('mw_invalid');
      if (!access.admin && flow.assigneeId && flow.assigneeId !== claims.sub) fail('forbidden');
    } else if (stage !== 'report') {
      fail('forbidden');
    }
    const media = mwObject(row.metadata).media;
    if (Array.isArray(media) && media.length >= 60) fail('mw_media_limit');
    const name = await actorName(tx, claims.sub);
    const mediaId = await storePhoto(
      tx,
      row,
      claims.sub,
      name,
      photo,
      stage,
      side === 'tenant' ? 'tenant' : 'team',
      flow.cycle,
    );
    return { id: mediaId };
  }, 15_000);
}

export async function readMaintenanceMedia(
  claims: SessionClaims,
  id: string,
  mediaId: string,
  side: Side,
): Promise<{ mimeType: string; bytes: Buffer }> {
  const found = await elevatedTx(async (tx) => {
    const row = side === 'tenant' ? await tenantRow(tx, claims, id) : await staffRow(tx, claims, id);
    const data = mwObject(row.metadata);
    const initial = /^initial-(\d)$/.exec(mediaId);
    if (initial) {
      const eventId = data.photosEventId;
      if (typeof eventId !== 'string' || !UUID.test(eventId)) return null;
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
      const photos = mwObject(event?.metadata).photos;
      const value = Array.isArray(photos) ? photos[Number(initial[1])] : null;
      if (typeof value !== 'string') return null;
      const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(value);
      return match ? { mimeType: match[1]!, bytes: Buffer.from(match[2]!, 'base64') } : null;
    }
    const entries = Array.isArray(data.media) ? data.media.map(mwObject) : [];
    const entry = entries.find((m) => m.id === mediaId);
    if (!entry || typeof entry.eventId !== 'string' || !UUID.test(entry.eventId)) return null;
    const [event] = await tx
      .select({ metadata: workflowEvents.metadata })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.id, entry.eventId),
          eq(workflowEvents.organizationId, row.organizationId),
          eq(workflowEvents.resourceId, row.id),
        ),
      )
      .limit(1);
    const stored = mwObject(event?.metadata);
    if (typeof stored.mime !== 'string') return null;
    if (stored.storage === 'inline' && typeof stored.data === 'string')
      return { mimeType: stored.mime, bytes: Buffer.from(stored.data, 'base64') };
    if (stored.storage === 's3' && typeof stored.key === 'string') {
      const bytes = await readPrivateObject(stored.key);
      return bytes ? { mimeType: stored.mime, bytes } : null;
    }
    return null;
  }, 15_000);
  if (!found) fail('mw_not_found');
  return found;
}

export async function readMaintenanceTracking(
  claims: SessionClaims,
  id: string,
  side: Side,
): Promise<MaintenanceTracking> {
  return elevatedTx(async (tx) => {
    const row = side === 'tenant' ? await tenantRow(tx, claims, id) : await staffRow(tx, claims, id);
    const [place] = rowsOf<{
      latitude: number | string | null;
      longitude: number | string | null;
      notes: string | null;
      governorate: string | null;
      wilayat: string | null;
      city: string | null;
      area: string | null;
      street: string | null;
      building_number: string | null;
    }>(
      await tx.execute(sql`
        select case when a.location is not null then ST_Y(a.location::geometry) end as latitude,
               case when a.location is not null then ST_X(a.location::geometry) end as longitude,
               pp.notes, a.governorate, a.wilayat, a.city, a.area, a.street, a.building_number
        from operational_requests o
        left join units u on u.id = o.unit_id and u.organization_id = o.organization_id
        left join properties p on p.id = coalesce(o.property_id, u.property_id)
          and p.organization_id = o.organization_id
        left join addresses a on a.id = p.address_id and a.organization_id = o.organization_id
        left join property_profiles pp on pp.property_id = p.id and pp.organization_id = o.organization_id
        where o.id = ${row.id}::uuid and o.organization_id = ${row.organizationId}::uuid
      `),
    );
    const address =
      [...new Set([place?.governorate, place?.wilayat, place?.city, place?.area, place?.street, place?.building_number].filter(Boolean))].join('، ') ||
      null;
    let latitude = place?.latitude == null ? null : Number(place.latitude);
    let longitude = place?.longitude == null ? null : Number(place.longitude);
    const rawLink = place?.notes?.match(/Google Maps:\s*(https?:\/\/\S+)/i)?.[1] ?? null;
    let mapsUrl: string | null = null;
    if (rawLink) {
      try {
        const url = new URL(rawLink);
        if (url.protocol === 'https:' || url.protocol === 'http:') mapsUrl = url.toString();
      } catch {
        /* Ignore an invalid saved map link. */
      }
    }
    if ((latitude === null || longitude === null) && mapsUrl) {
      const parsed = parseGoogleMapsUrl(mapsUrl);
      latitude = parsed?.latitude ?? null;
      longitude = parsed?.longitude ?? null;
    }
    if (
      latitude !== null &&
      longitude !== null &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180
    ) {
      mapsUrl = googleMapsLinkFromCoords(latitude, longitude);
    } else {
      latitude = null;
      longitude = null;
      if (!mapsUrl && address)
        mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
    }
    const trip = activeMaintenanceTrip(row);
    return {
      id: row.id,
      stage: maintenanceStage(row),
      destination: { latitude, longitude, mapsUrl, address },
      trip,
      serverTime: new Date().toISOString(),
    };
  }, 15_000);
}

const CLIENT_MOVEMENT_KINDS: MaintenanceMovementKind[] = [
  'moving',
  'stationary',
  'hidden',
  'closed',
  'resumed',
  'offline',
  'online',
  'unavailable',
];

export async function updateMaintenanceLocation(
  claims: SessionClaims,
  id: string,
  input: Record<string, unknown>,
): Promise<{ active: boolean; synced: boolean }> {
  if (!maintenanceAccess(claims).work) fail('forbidden');
  return elevatedTx(async (tx) => {
    const row = await staffRow(tx, claims, id, true);
    const now = new Date();
    const trip = activeMaintenanceTrip(row);
    const active = Boolean(trip && trip.id === input.tripId);
    const raw = mwObject(mwObject(row.metadata).maintenanceTrip);
    const currentRaw =
      typeof raw.id === 'string' && raw.id === input.tripId
        ? (raw as unknown as MaintenanceTrip)
        : null;
    const info =
      storedTrackingTrips(row.metadata).find((item) => item.id === input.tripId) ??
      (currentRaw ? trackingTripInfo(row, currentRaw) : null);
    if (!info) {
      if (active && trip!.technicianId !== claims.sub) fail('forbidden');
      return { active: false, synced: true };
    }
    if (info.technicianId !== claims.sub) fail('forbidden');

    const legacy = !Array.isArray(input.entries);
    const incoming: unknown[] = legacy
      ? [
          {
            id: randomUUID(),
            kind: 'moving',
            at: now.toISOString(),
            position: input.position,
          },
        ]
      : (input.entries as unknown[]);
    if (incoming.length > 100) fail('mw_invalid');

    const clientNow =
      typeof input.clientNow === 'number' && Number.isFinite(input.clientNow)
        ? input.clientNow
        : now.getTime();
    const offset = legacy ? 0 : now.getTime() - clientNow;
    const started = new Date(info.startedAt).getTime();
    const limit = Math.min(
      now.getTime(),
      started + MAINTENANCE_TRIP_MAX_MS,
      info.endedAt ? new Date(info.endedAt).getTime() : Infinity,
    );

    const ids = incoming.flatMap((value) => {
      const entry = mwObject(value);
      return typeof entry.id === 'string' && UUID.test(entry.id) ? [entry.id] : [];
    });
    const existing = ids.length
      ? await tx
          .select({ id: workflowEvents.id })
          .from(workflowEvents)
          .where(inArray(workflowEvents.id, ids))
      : [];
    const seen = new Set(existing.map((entry) => entry.id));

    const seed = currentRaw ? legacyMovements(row, currentRaw) : [];
    const next: MaintenanceTrip | null = currentRaw ? { ...currentRaw, movementLogged: true } : null;
    let trail = currentRaw && Array.isArray(currentRaw.trail) ? [...currentRaw.trail] : [];
    const saved: MaintenanceMovement[] = [];

    const parsed = incoming.flatMap((value) => {
      const entry = mwObject(value);
      if (typeof entry.id !== 'string' || !UUID.test(entry.id)) fail('mw_invalid');
      const kind = entry.kind as MaintenanceMovementKind;
      if (!CLIENT_MOVEMENT_KINDS.includes(kind)) fail('mw_invalid');
      if (seen.has(entry.id)) return [];
      seen.add(entry.id);
      const captured =
        typeof entry.at === 'string' ? new Date(entry.at).getTime() : Number.NaN;
      if (!Number.isFinite(captured)) fail('mw_invalid');
      let time = captured + offset;
      if (time < started - 10_000 || time > limit + 10_000) return [];
      time = Math.max(started, Math.min(limit, time));
      let position: MaintenancePosition | null = null;
      if (entry.position != null) {
        try {
          position = parseMaintenancePosition(entry.position, new Date(time));
        } catch (error) {
          if (legacy) throw error;
          fail('mw_invalid');
        }
      }
      if ((kind === 'moving' || kind === 'stationary') && !position) fail('mw_invalid');
      return [{ id: entry.id, kind, time, position, lastKnown: entry.lastKnown === true }];
    });
    parsed.sort((x, y) => x.time - y.time);

    for (const entry of parsed) {
      const at = new Date(entry.time).toISOString();
      let kind = entry.kind;
      const position = entry.position;
      let gapSeconds: number | undefined;
      if (next) {
        const previousContact = new Date(next.lastContactAt ?? next.position.updatedAt).getTime();
        if (entry.time >= previousContact) {
          const gap = Math.round((entry.time - previousContact) / 1000);
          if (kind === 'resumed' || (gap >= 90 && (kind === 'moving' || kind === 'stationary'))) {
            gapSeconds = Math.max(0, gap);
            if (kind === 'moving' || kind === 'stationary') kind = 'resumed';
          }
          next.lastContactAt = at;
          next.connection =
            entry.kind === 'hidden' ||
            entry.kind === 'closed' ||
            entry.kind === 'offline' ||
            entry.kind === 'unavailable'
              ? entry.kind
              : 'active';
        }
        const freshPosition = position && !entry.lastKnown;
        if (freshPosition && (entry.kind === 'moving' || entry.kind === 'stationary')) {
          const anchor = next.lastLoggedPosition ?? next.position;
          if (kind !== 'resumed')
            kind = maintenanceDistance(anchor, position) >= 10 ? 'moving' : 'stationary';
          if (entry.time >= new Date(next.lastLoggedAt ?? next.startedAt).getTime()) {
            next.lastLoggedAt = at;
            if (kind !== 'stationary')
              next.lastLoggedPosition = {
                latitude: position.latitude,
                longitude: position.longitude,
              };
          }
        }
        if (
          freshPosition &&
          (entry.kind === 'moving' || entry.kind === 'stationary' || entry.kind === 'resumed') &&
          entry.time >= new Date(next.position.updatedAt).getTime()
        ) {
          next.position = position;
          const last = trail[trail.length - 1];
          if (!last || maintenanceDistance(last, position) >= 10)
            trail = [...trail, { latitude: position.latitude, longitude: position.longitude }].slice(-100);
        }
      }
      saved.push(
        movementEntry(info, kind, position ?? currentRaw?.position ?? null, at, {
          id: entry.id,
          receivedAt: now.toISOString(),
          ...(now.getTime() - entry.time > 30_000 ? { delayed: true } : {}),
          ...(entry.lastKnown || !position ? { lastKnown: true } : {}),
          ...(gapSeconds !== undefined && gapSeconds > 0 ? { gapSeconds } : {}),
        }),
      );
    }

    await saveMovements(tx, row, [...seed, ...saved]);
    if (next && (saved.length || seed.length)) {
      next.trail = trail;
      await tx
        .update(operationalRequests)
        .set({
          metadata: sql`jsonb_set(${operationalRequests.metadata}, '{maintenanceTrip}', ${JSON.stringify(next)}::jsonb)`,
        })
        .where(
          and(
            eq(operationalRequests.id, row.id),
            eq(operationalRequests.organizationId, row.organizationId),
          ),
        );
    }
    return { active, synced: true };
  }, 15_000);
}

export async function readMaintenanceMovements(
  claims: SessionClaims,
  id: string,
  requestedPage: number,
): Promise<MaintenanceMovementLog> {
  if (!maintenanceAccess(claims).admin) fail('forbidden');
  const tracking = await readMaintenanceTracking(claims, id, 'staff');
  return elevatedTx(async (tx) => {
    const row = await staffRow(tx, claims, id);
    const scope = and(
      eq(workflowEvents.organizationId, row.organizationId),
      eq(workflowEvents.resourceType, TRACKING_RESOURCE),
      eq(workflowEvents.resourceId, row.id),
    );
    const pageSize = 50;
    const [count] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(workflowEvents)
      .where(scope);
    const total = Number(count?.total ?? 0);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pages, Math.max(1, Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1));
    const rows = await tx
      .select({ metadata: workflowEvents.metadata })
      .from(workflowEvents)
      .where(scope)
      .orderBy(desc(workflowEvents.occurredAt), desc(workflowEvents.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const routeRows = await tx
      .select({ metadata: workflowEvents.metadata })
      .from(workflowEvents)
      .where(scope)
      .orderBy(desc(workflowEvents.occurredAt), desc(workflowEvents.id))
      .limit(1000);
    const toMovement = (value: { metadata: unknown }): MaintenanceMovement[] => {
      const m = mwObject(value.metadata);
      if (
        typeof m.id !== 'string' ||
        typeof m.kind !== 'string' ||
        !Object.prototype.hasOwnProperty.call(MAINTENANCE_MOVEMENT_LABELS, m.kind)
      )
        return [];
      return [m as unknown as MaintenanceMovement];
    };
    const raw = mwObject(mwObject(row.metadata).maintenanceTrip);
    const current = typeof raw.id === 'string' ? (raw as unknown as MaintenanceTrip) : null;
    const legacy = current ? legacyMovements(row, current) : [];
    return {
      entries: [...[...legacy].reverse(), ...rows.flatMap(toMovement)],
      total: total + legacy.length,
      page,
      pageSize,
      destination: tracking.destination,
      route: [...routeRows.flatMap(toMovement), ...legacy].sort(
        (x, y) => new Date(x.at).getTime() - new Date(y.at).getTime(),
      ),
      active: Boolean(tracking.trip),
      connection: tracking.trip?.connection ?? null,
      lastContactAt: tracking.trip
        ? (tracking.trip.lastContactAt ?? tracking.trip.position.updatedAt)
        : null,
    };
  }, 15_000);
}

export async function listActiveMaintenanceTrips(
  claims: SessionClaims,
  side: Side,
): Promise<{ trips: ActiveMaintenanceTrip[] }> {
  const access = maintenanceAccess(claims);
  if (side === 'staff' && !access.work) return { trips: [] };
  const links = side === 'tenant' ? await loadTenancyLinks(claims.sub) : [];
  if (side === 'tenant' && !links.length) return { trips: [] };
  return elevatedTx(async (tx) => {
    const scope =
      side === 'tenant'
        ? or(
            ...links.map((link) =>
              and(
                eq(operationalRequests.organizationId, link.organizationId),
                eq(operationalRequests.requesterPartyId, link.partyId),
                inArray(operationalRequests.source, ['tenant_portal', ADMIN_MAINTENANCE_SOURCE]),
              ),
            ),
          )
        : and(
            eq(operationalRequests.organizationId, claims.organizationId!),
            sql`${operationalRequests.metadata}->'maintenanceTrip'->>'technicianId' = ${claims.sub}`,
          );
    const rows = await tx
      .select({
        id: operationalRequests.id,
        reference: operationalRequests.reference,
        subject: operationalRequests.subject,
        status: operationalRequests.status,
        metadata: operationalRequests.metadata,
      })
      .from(operationalRequests)
      .where(
        and(
          eq(operationalRequests.type, 'maintenance'),
          sql`${operationalRequests.metadata}->'maintenanceFlow'->>'stage' = 'en_route'`,
          scope,
        ),
      )
      .limit(20);
    return {
      trips: rows.flatMap((row) => {
        const trip = activeMaintenanceTrip(row);
        return trip
          ? [
              {
                id: row.id,
                reference: row.reference,
                subject: row.subject,
                technicianName: maintenanceFlow(row.metadata).assigneeName,
                tripId: trip.id,
                startedAt: trip.startedAt,
                ...(side === 'staff' ? { technicianId: trip.technicianId } : {}),
              },
            ]
          : [];
      }),
    };
  }, 15_000);
}
