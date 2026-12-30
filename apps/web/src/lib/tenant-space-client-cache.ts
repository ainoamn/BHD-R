import type { BadgeChip } from '@/lib/badges-shared';
import { EMPTY_TENANCY, type MyTenancy } from '@/lib/tenancy-shared';

export const TENANT_SPACE_WARM_DONE_EVENT = 'bhd-r-tenant-space-warm-done';

export type TenantRating = { average: number | null; count: number };

export type TenantSpacePayload = {
  data: MyTenancy;
  badges: BadgeChip[];
  rating?: TenantRating;
  displayName: string;
  ownerPortal: 'owner' | 'developer' | null;
  failed: boolean;
  /** Set when the account is locked until rejected documents are replaced. */
  correctionLocked?: boolean;
};

type CacheEntry = { payload: TenantSpacePayload; savedAt: number };

const FRESH_TTL_MS = 5 * 60 * 1000;
const RETAIN_TTL_MS = 30 * 60 * 1000;
let entry: CacheEntry | null = null;
let inflight: Promise<TenantSpacePayload> | null = null;

export function getTenantSpaceCache(): TenantSpacePayload | null {
  if (!entry) return null;
  if (Date.now() - entry.savedAt > RETAIN_TTL_MS) {
    entry = null;
    return null;
  }
  return entry.payload;
}

export function isTenantSpaceCacheFresh(): boolean {
  return Boolean(entry && Date.now() - entry.savedAt <= FRESH_TTL_MS);
}

export function setTenantSpaceCache(payload: TenantSpacePayload): void {
  entry = { payload, savedAt: Date.now() };
}

export function invalidateTenantSpaceCache(): void {
  entry = null;
  inflight = null;
}

export async function warmTenantSpace(force = false): Promise<TenantSpacePayload | null> {
  if (force) {
    if (inflight) await inflight.catch(() => null);
    invalidateTenantSpaceCache();
  }
  const cached = getTenantSpaceCache();
  if (!force && cached && isTenantSpaceCacheFresh()) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const response = await fetch('/api/tenant/space', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.status === 403) {
        const denied = (await response.json().catch(() => null)) as {
          error?: { code?: string };
        } | null;
        if (denied?.error?.code === 'tenant_correction_locked') {
          const locked: TenantSpacePayload = {
            data: EMPTY_TENANCY,
            badges: [],
            rating: { average: null, count: 0 },
            displayName: '',
            ownerPortal: null,
            failed: false,
            correctionLocked: true,
          };
          setTenantSpaceCache(locked);
          window.dispatchEvent(new CustomEvent(TENANT_SPACE_WARM_DONE_EVENT));
          return locked;
        }
      }
      if (!response.ok) throw new Error('tenant_space_failed');
      const body = (await response.json()) as TenantSpacePayload;
      setTenantSpaceCache(body);
      window.dispatchEvent(new CustomEvent(TENANT_SPACE_WARM_DONE_EVENT));
      return body;
    } finally {
      inflight = null;
    }
  })();
  try {
    return await inflight;
  } catch {
    return getTenantSpaceCache();
  }
}
