import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { buildFieldKeyring, decryptField } from '@bhd-r/security';
import type { SessionClaims } from '@bhd-r/authz';
import {
  contracts,
  operationalRequests,
  parties,
  units,
  users,
  utilityAccounts,
  utilityServiceTypes,
} from '@bhd-r/db';
import { readTermsLetterhead } from '@/lib/booking-terms-neon';
import type { TermsLetterhead } from '@/lib/booking-terms';
import { loadIdentitySnapshotForSubject } from '@/lib/party-identity-enrich';
import {
  TENANT_REQUEST_REFERENCE,
  type LeaseCancelParty,
  type LeaseCancelUtility,
} from '@/lib/lease-cancel-undertaking';
import { findTenancyLease, withinTenancyLink } from '@/lib/tenancy-neon';

export type LeaseCancelPreview = {
  reference: string;
  issuedAt: string;
  letterhead: TermsLetterhead | null;
  propertyLabel: string | null;
  party: LeaseCancelParty;
  utilities: LeaseCancelUtility[];
};

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function decryptPartyField(
  encrypted: string | null,
  orgId: string,
  partyId: string,
  field: 'national_id' | 'registration_number',
): string | null {
  if (!encrypted) return null;
  try {
    return text(
      decryptField(encrypted, buildFieldKeyring('party-identity'), `party:${orgId}:${partyId}:${field}`),
    );
  } catch {
    return null;
  }
}

function newReference(): string {
  const day = new Date().toISOString().slice(2, 10).replaceAll('-', '');
  return `TR-${day}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

export async function unusedTenantRequestReference(
  orgId: string,
  preferred?: string | null,
): Promise<string> {
  const { getDatabase, withElevatedRead } = await import('@/lib/public-booking-neon');
  const wanted = preferred && TENANT_REQUEST_REFERENCE.test(preferred) ? preferred : newReference();
  const { db } = getDatabase();
  return db.transaction(async (tx) =>
    withElevatedRead(tx, async () => {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const reference = attempt === 0 ? wanted : newReference();
        const [row] = await tx
          .select({ id: operationalRequests.id })
          .from(operationalRequests)
          .where(
            and(eq(operationalRequests.organizationId, orgId), eq(operationalRequests.reference, reference)),
          )
          .limit(1);
        if (!row) return reference;
      }
      return newReference();
    }),
  );
}

export async function loadLeaseCancelParty(
  claims: SessionClaims,
  leaseId: string,
): Promise<{ party: LeaseCancelParty; utilities: LeaseCancelUtility[]; propertyLabel: string | null; orgId: string }> {
  const lease = await findTenancyLease(claims.sub, leaseId);
  if (!lease) throw new Error('tenant_request_not_found');
  const identity = await loadIdentitySnapshotForSubject(
    (
      await withinTenancyLink(claims.sub, lease.link, async (tx) => {
        const [user] = await tx
          .select({ identitySubject: users.identitySubject })
          .from(users)
          .where(eq(users.id, claims.sub))
          .limit(1);
        return user?.identitySubject ?? null;
      })
    ) ?? claims.sub,
  ).catch(() => null);

  return withinTenancyLink(claims.sub, lease.link, async (tx) => {
    const [tenant] = await tx
      .select({
        id: parties.id,
        type: parties.type,
        name: parties.displayName,
        nationalIdEncrypted: parties.nationalIdEncrypted,
        registrationNumberEncrypted: parties.registrationNumberEncrypted,
        metadata: parties.metadata,
      })
      .from(parties)
      .where(eq(parties.id, lease.link.partyId))
      .limit(1);
    const [contract] = lease.contractId
      ? await tx
          .select({ payload: contracts.payloadSnapshot })
          .from(contracts)
          .where(eq(contracts.id, lease.contractId))
          .limit(1)
      : [];
    const details = record(record(contract?.payload).tenantDetails);
    const meta = record(tenant?.metadata);
    const profile = record(meta.profile);
    const company = tenant?.type === 'company' || details.entityType === 'company' || identity?.accountKind === 'company';
    const party: LeaseCancelParty = {
      partyType: company ? 'company' : 'person',
      tenantName:
        text(details.nameAr) ??
        identity?.companyNameAr ??
        identity?.nameAr ??
        tenant?.name ??
        null,
      civilId:
        text(details.civilId) ??
        identity?.civilId ??
        text(profile.civilId) ??
        decryptPartyField(tenant?.nationalIdEncrypted ?? null, lease.link.organizationId, lease.link.partyId, 'national_id'),
      crNumber:
        text(details.crNumber) ??
        identity?.crNumber ??
        text(profile.crNumber) ??
        decryptPartyField(
          tenant?.registrationNumberEncrypted ?? null,
          lease.link.organizationId,
          lease.link.partyId,
          'registration_number',
        ),
      signatoryName:
        text(details.signatoryName) ??
        identity?.nameAr ??
        tenant?.name ??
        null,
      signatoryCivilId: text(details.signatoryCivilId) ?? identity?.civilId ?? null,
    };
    const unit = lease.unitId
      ? (
          await tx
            .select({ code: units.code, ar: units.nameAr, en: units.nameEn })
            .from(units)
            .where(eq(units.id, lease.unitId))
            .limit(1)
        )[0]
      : null;
    const accounts = await tx
      .select({
        serviceCode: utilityAccounts.serviceCode,
        accountNumber: utilityAccounts.accountNumber,
        serviceAr: utilityServiceTypes.nameAr,
        serviceEn: utilityServiceTypes.nameEn,
        unitId: utilityAccounts.unitId,
        propertyId: utilityAccounts.propertyId,
      })
      .from(utilityAccounts)
      .leftJoin(
        utilityServiceTypes,
        and(
          eq(utilityServiceTypes.organizationId, utilityAccounts.organizationId),
          eq(utilityServiceTypes.code, utilityAccounts.serviceCode),
        ),
      )
      .where(
        and(
          eq(utilityAccounts.organizationId, lease.link.organizationId),
          eq(utilityAccounts.active, true),
          eq(utilityAccounts.absent, false),
          lease.unitId && lease.propertyId
            ? sql`(${utilityAccounts.unitId} = ${lease.unitId}::uuid or (${utilityAccounts.unitId} is null and ${utilityAccounts.propertyId} = ${lease.propertyId}::uuid))`
            : lease.propertyId
              ? eq(utilityAccounts.propertyId, lease.propertyId)
              : sql`false`,
        ),
      );
    const utilities = accounts.flatMap((row) => {
      const accountNumber = text(row.accountNumber);
      if (!accountNumber) return [];
      return [
        {
          serviceCode: row.serviceCode,
          serviceAr: row.serviceAr || row.serviceCode,
          serviceEn: row.serviceEn || row.serviceCode,
          accountNumber,
        },
      ];
    });
    return {
      orgId: lease.link.organizationId,
      party,
      utilities,
      propertyLabel: unit ? [unit.ar || unit.en, unit.code].filter(Boolean).join(' · ') : null,
    };
  });
}

export async function loadLeaseCancelPreview(
  claims: SessionClaims,
  leaseId: string,
): Promise<LeaseCancelPreview> {
  const loaded = await loadLeaseCancelParty(claims, leaseId);
  const lease = await findTenancyLease(claims.sub, leaseId);
  if (!lease) throw new Error('tenant_request_not_found');
  const letterhead = await withinTenancyLink(claims.sub, lease.link, (tx) =>
    readTermsLetterhead(tx, lease.link.organizationId),
  );
  return {
    reference: await unusedTenantRequestReference(loaded.orgId),
    issuedAt: new Date().toISOString(),
    letterhead,
    propertyLabel: loaded.propertyLabel,
    party: loaded.party,
    utilities: loaded.utilities,
  };
}
