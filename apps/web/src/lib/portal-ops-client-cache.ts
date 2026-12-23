import type { PortalRole } from '@/lib/types';
import type { OperationsSection, OperationsWorkspacePayload } from '@/lib/portal-ops-types';

export const OPS_WARM_DONE_EVENT = 'bhd-r-ops-warm-done';

type CacheEntry = {
  payload: OperationsWorkspacePayload;
  savedAt: number;
};

// Retain opened sections in memory so back/forward paints instantly. Keep the
// freshness window short and never persist private portal payloads to storage.
const FRESH_TTL_MS = 5 * 60 * 1000;
const RETAIN_TTL_MS = 30 * 60 * 1000;
const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<OperationsWorkspacePayload>>();

function key(portal: PortalRole, section: OperationsSection): string {
  return `${portal}:${section}`;
}

export function emptyOpsPayload(locale: 'ar' | 'en' = 'ar'): OperationsWorkspacePayload {
  return {
    records: [],
    summary: {},
    secondary: [],
    context: {},
    // Optimistic: never flash a scary offline/re-login banner while hydrating.
    apiOnline: true,
    nestConfigured: true,
    // Not a confirmed empty portfolio — client treats this as still loading.
    recordsEmpty: false,
    apiUnauthorized: false,
    dataFromDb: false,
    loadError: false,
    locale,
  };
}

export function getOpsCache(
  portal: PortalRole,
  section: OperationsSection,
): OperationsWorkspacePayload | null {
  const hit = store.get(key(portal, section));
  if (!hit) return null;
  if (Date.now() - hit.savedAt > RETAIN_TTL_MS) {
    store.delete(key(portal, section));
    return null;
  }
  return hit.payload;
}

export function isOpsCacheFresh(portal: PortalRole, section: OperationsSection): boolean {
  const hit = store.get(key(portal, section));
  return Boolean(hit && Date.now() - hit.savedAt <= FRESH_TTL_MS);
}

export function setOpsCache(
  portal: PortalRole,
  section: OperationsSection,
  payload: OperationsWorkspacePayload,
): void {
  store.set(key(portal, section), { payload, savedAt: Date.now() });
}

/** Apply a warm-all batch into the in-memory nav cache. */
export function applyOpsCacheBatch(
  portal: PortalRole,
  sections: Partial<Record<string, OperationsWorkspacePayload>>,
): number {
  let applied = 0;
  for (const [section, payload] of Object.entries(sections)) {
    if (!payload || typeof payload !== 'object') continue;
    // Skip failed warm entries so the section pane refetches live.
    if (payload.loadError) continue;
    setOpsCache(portal, section as OperationsSection, payload);
    applied += 1;
  }
  return applied;
}

export async function warmAllOpsSections(portal: PortalRole): Promise<number> {
  try {
    const response = await fetch(`/api/portal/ops/${portal}/warm`, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) return 0;
    const body = (await response.json()) as {
      sections?: Partial<Record<string, OperationsWorkspacePayload>>;
    };
    if (!body.sections) return 0;
    return applyOpsCacheBatch(portal, body.sections);
  } catch {
    return 0;
  }
}

export function invalidateOpsCache(portal?: PortalRole, section?: OperationsSection): void {
  if (!portal) {
    store.clear();
    return;
  }
  if (!section) {
    for (const k of store.keys()) {
      if (k.startsWith(`${portal}:`)) store.delete(k);
    }
    return;
  }
  store.delete(key(portal, section));
}

/** Keep cached payloads for instant paint, but refetch them on next use. */
export function markOpsCacheStale(): void {
  const staleAt = Date.now() - FRESH_TTL_MS - 1;
  for (const entry of store.values()) {
    entry.savedAt = Math.min(entry.savedAt, staleAt);
  }
}

export async function fetchOpsPayload(
  portal: PortalRole,
  section: OperationsSection,
): Promise<OperationsWorkspacePayload> {
  const cacheKey = key(portal, section);
  const existing = inflight.get(cacheKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const response = await fetch(`/api/portal/ops/${portal}/${section}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        return {
          ...emptyOpsPayload('ar'),
          loadError: true,
          recordsEmpty: false,
        } satisfies OperationsWorkspacePayload;
      }
      const payload = (await response.json()) as OperationsWorkspacePayload;
      setOpsCache(portal, section, payload);
      return payload;
    } catch {
      return {
        ...emptyOpsPayload('ar'),
        loadError: true,
        recordsEmpty: false,
      } satisfies OperationsWorkspacePayload;
    } finally {
      inflight.delete(cacheKey);
    }
  })();

  inflight.set(cacheKey, task);
  return task;
}

/** Wait out an older in-flight read, then fetch again so a live change is not painted from stale data. */
export async function fetchOpsPayloadFresh(
  portal: PortalRole,
  section: OperationsSection,
): Promise<OperationsWorkspacePayload> {
  const pending = inflight.get(key(portal, section));
  if (pending) await pending.catch(() => undefined);
  return fetchOpsPayload(portal, section);
}

/** True while a section payload request is in flight (the visible page's first load included). */
export function hasOpsInflight(): boolean {
  return inflight.size > 0;
}

/** Warm a section without throwing; returning the task lets callers serialize it. */
export function warmOpsSection(
  portal: PortalRole,
  section: OperationsSection,
): Promise<OperationsWorkspacePayload> {
  const hit = getOpsCache(portal, section);
  if (hit && isOpsCacheFresh(portal, section)) return Promise.resolve(hit);
  return fetchOpsPayload(portal, section);
}
