'use client';

import { markOpsCacheStale } from '@/lib/portal-ops-client-cache';
import { invalidateTenantSpaceCache } from '@/lib/tenant-space-client-cache';
import { LIVE_CHANGE_EVENT, LIVE_SYNC_CHANNEL } from '@/lib/live-sync-shared';
import { PENDING_APPROVALS_CHANGED_EVENT } from '@/lib/pending-approvals-shared';

/** Tell this tab, and the other tabs of the same browser, that portal data changed. */
export function publishLocalLiveChange(options?: { broadcast?: boolean }): void {
  if (typeof window === 'undefined') return;
  markOpsCacheStale();
  invalidateTenantSpaceCache();
  window.dispatchEvent(new Event(LIVE_CHANGE_EVENT));
  window.dispatchEvent(new Event(PENDING_APPROVALS_CHANGED_EVENT));
  window.dispatchEvent(new Event('bhd-r-ops-refresh'));
  if (options?.broadcast === false) return;
  try {
    const channel = new BroadcastChannel(LIVE_SYNC_CHANNEL);
    channel.postMessage({ type: 'live', at: Date.now() });
    channel.close();
  } catch {
    /* BroadcastChannel is unavailable in a few embedded browsers. */
  }
}
