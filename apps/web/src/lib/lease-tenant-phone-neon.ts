import 'server-only';
import { and, asc, eq } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import { leases, parties, users, workflowEvents } from '@bhd-r/db';
import { patchIdentityAccountProfile } from '@/lib/identity/account-bridge';
import { ownerPartyScope, withinViewerTenant } from '@/lib/portal-ops-data';
import type { ReservationActivityRow } from '@/lib/lease-reservation-timeline';

export const TENANT_CONTACT_EVENT = 'contract.tenant_contact_updated';

export type TenantPhoneUpdate = {
  phone: string;
  altPhone: string;
};

function cleanPhone(value: string, required: boolean): string | null {
  const compact = value.replace(/[^\d+]/g, '');
  if (!compact) return required ? null : '';
  const digits = compact.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return compact.startsWith('+') ? `+${digits}` : digits;
}

function metaOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : {};
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export async function loadTenantContactChanges(
  claims: SessionClaims,
  contractId: string,
): Promise<ReservationActivityRow[]> {
  if (!claims.organizationId) return [];
  return withinViewerTenant(claims, async (tx) => {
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
          eq(workflowEvents.organizationId, claims.organizationId!),
          eq(workflowEvents.resourceType, 'contract'),
          eq(workflowEvents.resourceId, contractId),
          eq(workflowEvents.eventType, TENANT_CONTACT_EVENT),
        ),
      )
      .orderBy(asc(workflowEvents.occurredAt))
      .limit(80);
    return rows.map((row) => ({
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
    }));
  }).catch(() => []);
}

export async function updateLeaseTenantPhones(
  claims: SessionClaims,
  leaseId: string,
  input: TenantPhoneUpdate,
): Promise<{
  phone: string;
  altPhone: string;
  identityUpdated: boolean;
  changes: ReservationActivityRow[];
}> {
  if (!claims.organizationId || ownerPartyScope(claims) || !hasPermission(claims, 'lease.update')) {
    throw new Error('forbidden');
  }
  const phone = cleanPhone(input.phone, true);
  const altPhone = cleanPhone(input.altPhone, false);
  if (!phone || altPhone === null) throw new Error('invalid_phone');
  if (altPhone && altPhone === phone) throw new Error('invalid_phone');

  const orgId = claims.organizationId;
  const saved = await withinViewerTenant(claims, async (tx) => {
    const lease = await tx.query.leases.findFirst({
      where: and(eq(leases.id, leaseId), eq(leases.organizationId, orgId)),
      columns: { id: true, status: true, contractId: true, tenantPartyId: true },
    });
    if (!lease || lease.status !== 'active' || !lease.contractId) throw new Error('lease_not_renewable');

    const [party] = await tx
      .select({
        id: parties.id,
        phone: parties.phone,
        metadata: parties.metadata,
      })
      .from(parties)
      .where(and(eq(parties.id, lease.tenantPartyId), eq(parties.organizationId, orgId)))
      .limit(1);
    if (!party) throw new Error('party_not_found');

    const meta = metaOf(party.metadata);
    const identityAccount = metaOf(meta.identityAccount);
    const bookingParty = metaOf(meta.bookingParty);
    const person = metaOf(bookingParty.person);
    const company = metaOf(bookingParty.company);
    const previousPhone = textOf(party.phone) || textOf(identityAccount.phone) || textOf(person.phone);
    const previousAlt =
      textOf(meta.altPhone) ||
      textOf(meta.phone2) ||
      textOf(identityAccount.phone2) ||
      textOf(person.altPhone) ||
      textOf(company.altPhone);

    if (previousPhone === phone && previousAlt === altPhone) {
      return {
        contractId: lease.contractId,
        partyId: party.id,
        phone,
        altPhone,
        identitySubject:
          textOf(meta.identitySubject) || textOf(identityAccount.subject) || null,
        unchanged: true,
      };
    }

    meta.altPhone = altPhone || null;
    meta.phone2 = altPhone || null;
    if (Object.keys(identityAccount).length || textOf(meta.identitySubject)) {
      identityAccount.phone = phone;
      identityAccount.phone2 = altPhone || null;
      meta.identityAccount = identityAccount;
    }
    if (bookingParty.entityType === 'company' || Object.keys(company).length) {
      company.phone = phone;
      company.altPhone = altPhone || null;
      bookingParty.company = company;
      meta.bookingParty = bookingParty;
    } else if (Object.keys(person).length || bookingParty.person) {
      person.phone = phone;
      person.altPhone = altPhone || null;
      bookingParty.person = person;
      meta.bookingParty = bookingParty;
    }

    await tx
      .update(parties)
      .set({ phone, metadata: meta, updatedAt: new Date() })
      .where(and(eq(parties.id, party.id), eq(parties.organizationId, orgId)));

    const note = [
      previousPhone !== phone ? `الجوال الأساسي: ${previousPhone || '—'} ← ${phone}` : null,
      previousAlt !== altPhone ? `الهاتف الإضافي: ${previousAlt || '—'} ← ${altPhone || '—'}` : null,
      'تعديل رقم الهاتف يغيّر بيانات جهة الاتصال في دفتر العناوين وحساب العميل.',
    ]
      .filter(Boolean)
      .join(' · ');

    await tx.insert(workflowEvents).values({
      organizationId: orgId,
      actorUserId: claims.sub,
      resourceType: 'contract',
      resourceId: lease.contractId,
      eventType: TENANT_CONTACT_EVENT,
      note,
      metadata: {
        phoneFrom: previousPhone || null,
        phoneTo: phone,
        altPhoneFrom: previousAlt || null,
        altPhoneTo: altPhone || null,
        partyId: party.id,
      },
    });

    return {
      contractId: lease.contractId,
      partyId: party.id,
      phone,
      altPhone,
      identitySubject: textOf(meta.identitySubject) || textOf(identityAccount.subject) || null,
      unchanged: false,
    };
  });

  let identityUpdated = false;
  if (saved.identitySubject && !saved.unchanged) {
    identityUpdated = await patchIdentityAccountProfile(saved.identitySubject, {
      phone: saved.phone,
      phone2: saved.altPhone,
    });
  }

  const changes = await loadTenantContactChanges(claims, saved.contractId);
  return {
    phone: saved.phone,
    altPhone: saved.altPhone,
    identityUpdated,
    changes,
  };
}
