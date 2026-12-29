import 'server-only';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { and, eq } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import { platformSettings, properties, utilityAccounts } from '@bhd-r/db';
import { buildFieldKeyring, decryptField, encryptField } from '@bhd-r/security';
import { elevatedTx, type ElevatedTx } from '@/lib/elevated-db';
import { ownerPartyScope } from '@/lib/portal-ops-data';
import { siteAdminAccess } from '@/lib/site-admin-neon';
import {
  DEFAULT_UTILITY_PROVIDERS,
  parseLiveBillPayload,
  utilityProviderForService,
  type UtilityInquiryResult,
  type UtilityProviderAdmin,
  type UtilityProviderCode,
  type UtilityProviderPublic,
  type UtilityProvidersAdmin,
  type UtilityProvidersPublic,
} from '@/lib/property-utilities-providers';

const KEY = 'property_utility_providers';

type StoredProvider = {
  inquiryUrl?: string;
  liveEnabled?: boolean;
  apiBaseUrl?: string;
  apiKeyEncrypted?: string;
};

type Stored = {
  inquiryEnabled?: boolean;
  providers?: Partial<Record<UtilityProviderCode, StoredProvider>>;
};

function fail(code: string): never {
  throw new Error(code);
}

function canRead(claims: SessionClaims): boolean {
  return (
    hasPermission(claims, 'property.read') ||
    hasPermission(claims, 'lease.read') ||
    hasPermission(claims, 'maintenance.read') ||
    hasPermission(claims, 'request.read')
  );
}

function orgOf(claims: SessionClaims): string {
  if (!claims.organizationId) fail('forbidden');
  return claims.organizationId;
}

function encrypt(value: string, field: string): string {
  return encryptField(value, buildFieldKeyring('utility-provider'), `platform-utility-provider:${field}`);
}

function decrypt(value: string | undefined, field: string): string {
  if (!value) return '';
  try {
    return decryptField(value, buildFieldKeyring('utility-provider'), `platform-utility-provider:${field}`);
  } catch {
    return '';
  }
}

function httpsUrl(value: unknown, invalid = 'utility_invalid', max = 300): string {
  const text = typeof value === 'string' ? value.trim().slice(0, max) : '';
  if (!text) return '';
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    fail(invalid);
  }
  if (url.protocol !== 'https:') fail(invalid);
  return url.toString();
}

function defaultStored(): Stored {
  return {
    inquiryEnabled: true,
    providers: {
      electricity: {
        inquiryUrl: DEFAULT_UTILITY_PROVIDERS.providers[0]?.inquiryUrl || 'https://www.namaservices.om/ar/my-bill',
        liveEnabled: false,
      },
      water: {
        inquiryUrl: DEFAULT_UTILITY_PROVIDERS.providers[1]?.inquiryUrl || 'https://eservices.nws.nama.om',
        liveEnabled: false,
      },
    },
  };
}

async function readStored(tx: ElevatedTx): Promise<Stored> {
  const [row] = await tx
    .select({ value: platformSettings.value })
    .from(platformSettings)
    .where(eq(platformSettings.key, KEY))
    .limit(1);
  if (!row?.value || typeof row.value !== 'object') return defaultStored();
  return row.value as Stored;
}

function publicProvider(code: UtilityProviderCode, stored: Stored): UtilityProviderPublic {
  const fallback = DEFAULT_UTILITY_PROVIDERS.providers.find((row) => row.code === code)!;
  const row = stored.providers?.[code] ?? {};
  const apiBaseUrl = typeof row.apiBaseUrl === 'string' ? row.apiBaseUrl.trim() : '';
  const hasApiKey = Boolean(decrypt(row.apiKeyEncrypted, code));
  const liveEnabled = row.liveEnabled === true;
  return {
    code,
    nameAr: fallback.nameAr,
    nameEn: fallback.nameEn,
    inquiryUrl: typeof row.inquiryUrl === 'string' && row.inquiryUrl.trim() ? row.inquiryUrl.trim() : fallback.inquiryUrl,
    liveEnabled,
    liveReady: liveEnabled && Boolean(apiBaseUrl) && hasApiKey,
    needsMobile: fallback.needsMobile,
  };
}

function adminProvider(code: UtilityProviderCode, stored: Stored): UtilityProviderAdmin {
  const row = stored.providers?.[code] ?? {};
  return {
    ...publicProvider(code, stored),
    apiBaseUrl: typeof row.apiBaseUrl === 'string' ? row.apiBaseUrl : '',
    hasApiKey: Boolean(decrypt(row.apiKeyEncrypted, code)),
  };
}

export async function readPublicUtilityProviders(tx?: ElevatedTx): Promise<UtilityProvidersPublic> {
  const load = async (inner: ElevatedTx) => {
    const stored = await readStored(inner);
    return {
      inquiryEnabled: stored.inquiryEnabled !== false,
      providers: [publicProvider('electricity', stored), publicProvider('water', stored)],
    };
  };
  return tx ? load(tx) : elevatedTx(load);
}

export async function loadUtilityProvidersAdmin(claims: SessionClaims): Promise<UtilityProvidersAdmin> {
  if (!(await siteAdminAccess(claims))) fail('forbidden');
  return elevatedTx(async (tx) => {
    const stored = await readStored(tx);
    return {
      inquiryEnabled: stored.inquiryEnabled !== false,
      providers: [adminProvider('electricity', stored), adminProvider('water', stored)],
    };
  });
}

export async function saveUtilityProvidersAdmin(
  claims: SessionClaims,
  input: {
    inquiryEnabled: boolean;
    providers: Array<{
      code: UtilityProviderCode;
      inquiryUrl: string;
      liveEnabled: boolean;
      apiBaseUrl: string;
      apiKey?: string | undefined;
      clearApiKey?: boolean | undefined;
    }>;
  },
): Promise<UtilityProvidersAdmin> {
  if (!(await siteAdminAccess(claims))) fail('forbidden');
  await elevatedTx(async (tx) => {
    const current = await readStored(tx);
    const next: Stored = {
      inquiryEnabled: input.inquiryEnabled,
      providers: { ...(current.providers ?? {}) },
    };
    for (const row of input.providers) {
      const previous = current.providers?.[row.code] ?? {};
      const apiBaseUrl = row.apiBaseUrl.trim() ? httpsUrl(row.apiBaseUrl, 'invalid_body') : '';
      const inquiryUrl = httpsUrl(row.inquiryUrl, 'invalid_body');
      let apiKeyEncrypted = previous.apiKeyEncrypted;
      if (row.clearApiKey) apiKeyEncrypted = undefined;
      else if (row.apiKey?.trim()) apiKeyEncrypted = encrypt(row.apiKey.trim().slice(0, 400), row.code);
      const hasApiKey = Boolean(decrypt(apiKeyEncrypted, row.code));
      if (row.liveEnabled && (!apiBaseUrl || !hasApiKey)) fail('invalid_body');
      next.providers![row.code] = {
        inquiryUrl,
        liveEnabled: row.liveEnabled,
        apiBaseUrl,
        ...(apiKeyEncrypted ? { apiKeyEncrypted } : {}),
      };
    }
    await tx
      .insert(platformSettings)
      .values({
        key: KEY,
        value: next,
        updatedAt: new Date(),
        updatedByUserId: claims.sub,
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: next, updatedAt: new Date(), updatedByUserId: claims.sub },
      });
  });
  return loadUtilityProvidersAdmin(claims);
}

function ipv4Private(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b !== undefined && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function ipPrivate(ip: string): boolean {
  const value = ip.toLowerCase();
  if (value === '::1' || value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80')) return true;
  if (value.startsWith('::ffff:')) return ipv4Private(value.slice(7));
  return isIP(value) === 4 ? ipv4Private(value) : false;
}

async function assertPublicHttps(urlText: string): Promise<URL> {
  const url = new URL(httpsUrl(urlText));
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) fail('utility_invalid');
  if (isIP(host) && ipPrivate(host)) fail('utility_invalid');
  const resolved = await lookup(host, { all: true });
  if (!resolved.length || resolved.some((row) => ipPrivate(row.address))) fail('utility_invalid');
  return url;
}

async function fetchLiveBill(
  apiBaseUrl: string,
  apiKey: string,
  body: { accountNumber: string; meterNumber: string | null; service: string },
  currency: string,
) {
  const url = await assertPublicHttps(apiBaseUrl);
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: {
      accept: 'application/json',
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) fail('utility_live_failed');
  const parsed = parseLiveBillPayload(await response.json(), currency);
  if (!parsed) fail('utility_live_failed');
  return parsed;
}

export async function inquireUtilityAccount(claims: SessionClaims, accountId: string): Promise<UtilityInquiryResult> {
  if (!canRead(claims) || !hasPermission(claims, 'property.read')) fail('forbidden');
  const orgId = orgOf(claims);
  const ownerPartyId = ownerPartyScope(claims);
  return elevatedTx(async (tx) => {
    const [row] = await tx
      .select({
        account: utilityAccounts,
        ownerPartyId: properties.ownerPartyId,
      })
      .from(utilityAccounts)
      .innerJoin(properties, eq(properties.id, utilityAccounts.propertyId))
      .where(and(eq(utilityAccounts.id, accountId), eq(utilityAccounts.organizationId, orgId)))
      .limit(1);
    if (!row) fail('utility_not_found');
    if (ownerPartyId && row.ownerPartyId !== ownerPartyId) fail('forbidden');
    if (!row.account.accountNumber) fail('utility_invalid');
    const settings = await readPublicUtilityProviders(tx);
    const provider = utilityProviderForService(row.account.serviceCode, settings.providers);
    if (!provider) fail('utility_invalid');
    const stored = await readStored(tx);
    const secret = stored.providers?.[provider.code];
    const base: UtilityInquiryResult = {
      accountId: row.account.id,
      accountNumber: row.account.accountNumber,
      meterNumber: row.account.meterNumber,
      serviceCode: row.account.serviceCode,
      providerCode: provider.code,
      providerNameAr: provider.nameAr,
      providerNameEn: provider.nameEn,
      inquiryUrl: provider.inquiryUrl,
      needsMobile: provider.needsMobile,
      live: false,
      outstandingMinor: null,
      latestAmountMinor: null,
      currency: row.account.currency || 'OMR',
      periodYear: null,
      periodMonth: null,
      dueOn: null,
      fetchedAt: null,
    };
    if (!provider.liveReady) return base;
    const apiKey = decrypt(secret?.apiKeyEncrypted, provider.code);
    const apiBaseUrl = typeof secret?.apiBaseUrl === 'string' ? secret.apiBaseUrl : '';
    if (!apiKey || !apiBaseUrl) return base;
    try {
      const live = await fetchLiveBill(
        apiBaseUrl,
        apiKey,
        {
          accountNumber: row.account.accountNumber,
          meterNumber: row.account.meterNumber,
          service: provider.code,
        },
        base.currency,
      );
      return {
        ...base,
        live: true,
        outstandingMinor: live.outstandingMinor,
        latestAmountMinor: live.latestAmountMinor,
        currency: live.currency,
        periodYear: live.periodYear,
        periodMonth: live.periodMonth,
        dueOn: live.dueOn,
        fetchedAt: new Date().toISOString(),
      };
    } catch {
      return base;
    }
  });
}
