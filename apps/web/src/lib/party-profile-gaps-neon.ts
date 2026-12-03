import 'server-only';
import { createHmac, randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import { parties, partyIdentityDocuments } from '@bhd-r/db';
import { buildFieldKeyring, encryptField } from '@bhd-r/security';
import { ownerPartyScope, withinViewerTenant } from '@/lib/portal-ops-data';
import { patchIdentityAccountProfile } from '@/lib/identity/account-bridge';

export type PartyProfileGapsInput = {
  civilId?: string | undefined;
  passport?: string | undefined;
  nationality?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  nameEn?: string | undefined;
  crNumber?: string | undefined;
  crExpiry?: string | undefined;
  signatoryName?: string | undefined;
  signatoryCivilId?: string | undefined;
  signatoryNationality?: string | undefined;
};

function clean(value: string | undefined, max: number): string | null {
  const text = (value ?? '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
}

function normalizeIdentity(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

function piiPepper(): string {
  return (
    process.env.PII_LOOKUP_PEPPER?.trim() ||
    process.env.BHD_R_SESSION_SECRET?.trim() ||
    'bhd-r-dev-security-pepper'
  );
}

function lookupHash(organizationId: string, kind: string, value: string): string {
  return createHmac('sha256', piiPepper())
    .update(`${organizationId}\0${kind}\0${normalizeIdentity(value)}`)
    .digest('hex');
}

async function ensureIdentityDocument(
  tx: Parameters<Parameters<typeof withinViewerTenant>[1]>[0],
  organizationId: string,
  partyId: string,
  documentType: 'civil_id' | 'passport' | 'commercial_registration',
  number: string,
): Promise<boolean> {
  const normalized = normalizeIdentity(number);
  if (normalized.length < 4) return false;
  const hash = lookupHash(organizationId, documentType, normalized);
  const existing = await tx.query.partyIdentityDocuments.findFirst({
    where: and(
      eq(partyIdentityDocuments.organizationId, organizationId),
      eq(partyIdentityDocuments.partyId, partyId),
      eq(partyIdentityDocuments.documentType, documentType),
    ),
    columns: { id: true, numberLookupHash: true },
  });
  if (existing?.numberLookupHash === hash) return false;
  if (existing) {
    // Already have a different number on file — do not overwrite silently.
    return false;
  }
  const id = randomUUID();
  await tx.insert(partyIdentityDocuments).values({
    id,
    organizationId,
    partyId,
    documentType,
    numberEncrypted: encryptField(
      normalized,
      buildFieldKeyring('party-document'),
      `party-document:${organizationId}:${id}`,
    ),
    numberLookupHash: hash,
    numberLast4: normalized.slice(-4).padStart(4, '•'),
    issuingCountryCode: 'OM',
  });
  return true;
}

/**
 * Fill empty tenant profile gaps from a contract/renewal form into the party
 * (address book) and mirror Identity account when linked. Never overwrites
 * non-empty existing values.
 */
export async function fillPartyProfileGaps(
  claims: SessionClaims,
  partyId: string,
  input: PartyProfileGapsInput,
): Promise<{ changed: string[] }> {
  if (!claims.organizationId || !hasPermission(claims, 'party.write') || ownerPartyScope(claims)) {
    throw new Error('forbidden');
  }
  const orgId = claims.organizationId;
  const changed: string[] = [];

  const identitySubject = await withinViewerTenant(claims, async (tx) => {
    const [party] = await tx
      .select({
        id: parties.id,
        email: parties.email,
        phone: parties.phone,
        metadata: parties.metadata,
      })
      .from(parties)
      .where(and(eq(parties.id, partyId), eq(parties.organizationId, orgId)))
      .limit(1);
    if (!party) throw new Error('party_not_found');

    const meta =
      party.metadata && typeof party.metadata === 'object'
        ? ({ ...(party.metadata as Record<string, unknown>) } as Record<string, unknown>)
        : {};
    const identityAccount =
      meta.identityAccount && typeof meta.identityAccount === 'object'
        ? ({ ...(meta.identityAccount as Record<string, unknown>) } as Record<string, unknown>)
        : {};
    const bookingParty =
      meta.bookingParty && typeof meta.bookingParty === 'object'
        ? ({ ...(meta.bookingParty as Record<string, unknown>) } as Record<string, unknown>)
        : {};
    const bookingPerson =
      bookingParty.person && typeof bookingParty.person === 'object'
        ? ({ ...(bookingParty.person as Record<string, unknown>) } as Record<string, unknown>)
        : {};

    const civilId = clean(input.civilId, 40);
    const passport = clean(input.passport, 40);
    const nationality = clean(input.nationality, 80);
    const phone = clean(input.phone, 40);
    const email = clean(input.email, 320)?.toLowerCase() ?? null;
    const nameEn = clean(input.nameEn, 200);
    const crNumber = clean(input.crNumber, 40);
    const crExpiry = clean(input.crExpiry, 20);
    const signatoryName = clean(input.signatoryName, 200);
    const signatoryCivilId = clean(input.signatoryCivilId, 40);
    const signatoryNationality = clean(input.signatoryNationality, 80);

    const sets: ReturnType<typeof sql>[] = [];

    if (phone && !party.phone) {
      sets.push(sql`phone = ${phone}`);
      changed.push('phone');
    }
    if (email && !party.email) {
      sets.push(sql`email = ${email}`);
      changed.push('email');
    }
    if (nameEn && !clean(typeof meta.nameEn === 'string' ? meta.nameEn : '', 200)) {
      meta.nameEn = nameEn;
      changed.push('nameEn');
    }

    const existingCivil =
      (typeof identityAccount.civilId === 'string' && identityAccount.civilId.trim()) ||
      (typeof bookingPerson.civilId === 'string' && bookingPerson.civilId.trim()) ||
      '';
    if (civilId && !existingCivil) {
      identityAccount.civilId = civilId;
      bookingPerson.civilId = civilId;
      changed.push('civilId');
      if (await ensureIdentityDocument(tx, orgId, partyId, 'civil_id', civilId)) {
        changed.push('civil_id_document');
      }
    }

    const existingPassport =
      (typeof identityAccount.passportNumber === 'string' &&
        identityAccount.passportNumber.trim()) ||
      (typeof bookingPerson.passport === 'string' && bookingPerson.passport.trim()) ||
      '';
    if (passport && !existingPassport) {
      identityAccount.passportNumber = passport;
      bookingPerson.passport = passport;
      changed.push('passport');
      if (await ensureIdentityDocument(tx, orgId, partyId, 'passport', passport)) {
        changed.push('passport_document');
      }
    }

    const existingNationality =
      (typeof identityAccount.nationality === 'string' && identityAccount.nationality.trim()) ||
      (typeof bookingPerson.nationality === 'string' && bookingPerson.nationality.trim()) ||
      '';
    if (nationality && !existingNationality) {
      identityAccount.nationality = nationality;
      identityAccount.country = nationality;
      bookingPerson.nationality = nationality;
      changed.push('nationality');
    }

    if (crNumber) {
      const existingCr =
        (typeof identityAccount.crNumber === 'string' && identityAccount.crNumber.trim()) ||
        (typeof bookingPerson.crNumber === 'string' && bookingPerson.crNumber.trim()) ||
        '';
      if (!existingCr) {
        identityAccount.crNumber = crNumber;
        bookingPerson.crNumber = crNumber;
        changed.push('crNumber');
        if (await ensureIdentityDocument(tx, orgId, partyId, 'commercial_registration', crNumber)) {
          changed.push('cr_document');
        }
      }
    }
    if (crExpiry && !(typeof identityAccount.crExpires === 'string' && identityAccount.crExpires)) {
      identityAccount.crExpires = crExpiry;
      bookingPerson.crExpiry = crExpiry;
      changed.push('crExpiry');
    }
    if (signatoryName) {
      bookingPerson.signatoryName = bookingPerson.signatoryName || signatoryName;
      changed.push('signatoryName');
    }
    if (signatoryCivilId) {
      bookingPerson.signatoryCivilId = bookingPerson.signatoryCivilId || signatoryCivilId;
      changed.push('signatoryCivilId');
    }
    if (signatoryNationality) {
      bookingPerson.signatoryNationality =
        bookingPerson.signatoryNationality || signatoryNationality;
      changed.push('signatoryNationality');
    }

    if (Object.keys(identityAccount).length) {
      identityAccount.fetchedAt =
        typeof identityAccount.fetchedAt === 'string'
          ? identityAccount.fetchedAt
          : new Date().toISOString();
      meta.identityAccount = identityAccount;
      meta.identitySyncedAt = new Date().toISOString();
    }
    if (Object.keys(bookingPerson).length) {
      bookingParty.person = bookingPerson;
      meta.bookingParty = bookingParty;
    }

    if (sets.length || changed.some((c) => !['phone', 'email'].includes(c))) {
      sets.push(sql`metadata = ${JSON.stringify(meta)}::jsonb`);
    }
    if (sets.length) {
      await tx.execute(sql`
        update parties set ${sql.join(sets, sql`, `)}, updated_at = now()
        where organization_id = ${orgId}::uuid and id = ${partyId}::uuid
      `);
      await tx.execute(sql`
        insert into workflow_events (organization_id, actor_user_id, resource_type, resource_id,
          event_type, metadata)
        values (${orgId}::uuid, ${claims.sub}::uuid, 'party', ${partyId}::uuid, 'party.profile_gaps_filled',
          ${JSON.stringify({ fields: changed })}::jsonb)
      `);
    }

    return typeof meta.identitySubject === 'string'
      ? meta.identitySubject
      : typeof identityAccount.subject === 'string'
        ? identityAccount.subject
        : null;
  });

  if (identitySubject && (input.civilId || input.passport || input.nationality || input.phone)) {
    await patchIdentityAccountProfile(identitySubject, {
      ...(input.civilId?.trim() ? { civilId: input.civilId.trim() } : {}),
      ...(input.passport?.trim() ? { passportNumber: input.passport.trim() } : {}),
      ...(input.nationality?.trim() ? { nationality: input.nationality.trim() } : {}),
      ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}),
      ...(input.email?.trim() ? { email: input.email.trim() } : {}),
      ...(input.nameEn?.trim() ? { nameEn: input.nameEn.trim() } : {}),
    }).catch(() => null);
  }

  return { changed };
}
