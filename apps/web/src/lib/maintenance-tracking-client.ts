'use client';

import { useSyncExternalStore } from 'react';
import { ApiError, browserNextMutation, cachedBrowserCsrfToken } from '@/lib/api';
import { boundProductCsrfToken, tabBoundAuthHeaders } from '@/lib/identity/window-session';
import {
  MAINTENANCE_TRACKING_EVENT,
  maintenanceDistance,
  type MaintenanceMovementKind,
} from '@/lib/maintenance-tracking-shared';

export type DevicePosition = {
  latitude: number;
  longitude: number;
  accuracy: number;
  heading: number | null;
};

type State = {
  id: string | null;
  tripId: string | null;
  error: 'permission' | 'network' | null;
  sentAt: number | null;
  pending: number;
};

type StoredTrip = { id: string; tripId: string; technicianId?: string };

type QueuedEntry = {
  id: string;
  kind: MaintenanceMovementKind;
  at: string;
  position?: DevicePosition;
  lastKnown?: boolean;
};

type Queued = StoredTrip & { entry: QueuedEntry };

const STORAGE = 'bhd-maintenance-driving-trip';
const QUEUE = 'bhd-maintenance-driving-queue';
const initial: State = { id: null, tripId: null, error: null, sentAt: null, pending: 0 };
let state: State = initial;
let watchId: number | null = null;
let heartbeat: number | null = null;
let latest: DevicePosition | null = null;
let latestAt = 0;
let recorded: DevicePosition | null = null;
let recordedAt = 0;
let sending = false;
let flushAgain = false;
let generation = 0;
let technician: string | undefined;
let wakeLock: WakeLockSentinel | null = null;
let memoryQueue: Queued[] = [];
let memoryOnly = false;
let unavailableLogged = false;
let locating = false;
const listeners = new Set<() => void>();
let releaseTabLock: (() => void) | null = null;
let tabLockAbort: AbortController | null = null;
let waitingForTab = false;

function releaseTrackingTab() {
  tabLockAbort?.abort();
  tabLockAbort = null;
  const release = releaseTabLock;
  releaseTabLock = null;
  release?.();
  waitingForTab = false;
}

function readQueue(): Queued[] {
  if (memoryOnly) return memoryQueue;
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(QUEUE) ?? '[]');
    return Array.isArray(value) ? (value as Queued[]) : [];
  } catch {
    return memoryQueue;
  }
}

function writeQueue(queue: Queued[]) {
  memoryQueue = queue;
  try {
    if (queue.length) window.localStorage.setItem(QUEUE, JSON.stringify(queue));
    else window.localStorage.removeItem(QUEUE);
  } catch {
    memoryOnly = true;
  }
}

function setState(next: State) {
  state = next;
  listeners.forEach((listener) => listener());
}

function updatePending(error?: State['error']) {
  if (!state.tripId) return;
  const pending = readQueue().filter((item) => item.tripId === state.tripId).length;
  const nextError = error === undefined ? state.error : error;
  if (pending !== state.pending || nextError !== state.error)
    setState({ ...state, pending, error: nextError });
}

export function devicePosition(position: GeolocationPosition): DevicePosition {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy: position.coords.accuracy,
    heading:
      typeof position.coords.heading === 'number' && Number.isFinite(position.coords.heading)
        ? position.coords.heading
        : null,
  };
}

export function currentDevicePosition(timeout = 15_000): Promise<DevicePosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('mw_location_permission'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(devicePosition(position)),
      () => reject(new Error('mw_location_permission')),
      { enableHighAccuracy: true, timeout, maximumAge: 5_000 },
    );
  });
}

export async function arrivalPosition(id: string): Promise<DevicePosition | undefined> {
  if (state.id !== id) return undefined;
  if (latest && Date.now() - latestAt <= 10_000) return latest;
  try {
    return await currentDevicePosition(4_000);
  } catch {
    return undefined;
  }
}

export function storedDrivingTrip(): StoredTrip | null {
  if (state.id && state.tripId)
    return { id: state.id, tripId: state.tripId, ...(technician ? { technicianId: technician } : {}) };
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE) ?? 'null') as StoredTrip | null;
    return value?.id && value.tripId ? value : null;
  } catch {
    return null;
  }
}

async function keepAwake() {
  try {
    if (
      state.tripId &&
      document.visibilityState === 'visible' &&
      navigator.wakeLock &&
      (!wakeLock || wakeLock.released)
    ) {
      const lock = await navigator.wakeLock.request('screen');
      if (!state.tripId) await lock.release();
      else wakeLock = lock;
    }
  } catch {
    /* Location sharing continues if the screen wake lock is unavailable. */
  }
}

function enqueue(kind: MaintenanceMovementKind, position?: DevicePosition) {
  const trip = storedDrivingTrip();
  if (!state.id || !trip) return;
  const known = position ?? latest ?? undefined;
  const entry: QueuedEntry = {
    id: crypto.randomUUID(),
    kind,
    at: new Date().toISOString(),
    ...(known ? { position: known } : {}),
    ...(!position && known ? { lastKnown: true } : {}),
  };
  writeQueue([...readQueue(), { ...trip, entry }]);
  updatePending();
}

function payload(tripId: string, batch: Queued[]) {
  return JSON.stringify({
    tripId,
    clientNow: Date.now(),
    entries: batch.map((item) => item.entry),
  });
}

function removeSent(batch: Queued[]) {
  const ids = new Set(batch.map((item) => item.entry.id));
  writeQueue(readQueue().filter((item) => !ids.has(item.entry.id)));
}

/** Synchronize saved points, including points left by an earlier page or an ended trip. */
export async function flushDrivingLocations(userId?: string): Promise<void> {
  if (typeof window === 'undefined') return;
  if (sending) {
    flushAgain = true;
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    updatePending();
    return;
  }
  sending = true;
  const skipped = new Set<string>();
  try {
    for (let attempt = 0; attempt < 20; attempt++) {
      const queue = readQueue();
      const first = queue.find((item) => {
        if (skipped.has(item.tripId)) return false;
        if (userId && item.technicianId && item.technicianId !== userId) return false;
        return true;
      });
      if (!first) break;
      const batch = queue
        .filter((item) => item.id === first.id && item.tripId === first.tripId)
        .slice(0, 50);
      try {
        const result = await browserNextMutation<{ active: boolean; synced?: boolean }>(
          `/api/owner/maintenance-workflow/${encodeURIComponent(first.id)}/tracking`,
          {
            method: 'POST',
            body: payload(first.tripId, batch),
            signal: AbortSignal.timeout(15_000),
          },
        );
        removeSent(batch);
        if (state.tripId === first.tripId) {
          if (!result.active) {
            halt();
            clearStored(first.id);
            window.dispatchEvent(new Event(MAINTENANCE_TRACKING_EVENT));
          } else {
            setState({
              ...state,
              error: state.error === 'permission' ? 'permission' : null,
              sentAt: Date.now(),
              pending: readQueue().filter((item) => item.tripId === first.tripId).length,
            });
          }
        }
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 403 || error.status === 404 || error.status === 401)
        ) {
          // Keep the points for the technician who recorded them.
          skipped.add(first.tripId);
          continue;
        }
        if (error instanceof ApiError && error.status === 400) {
          // An invalid batch cannot succeed on retry; retain the remaining valid queue.
          removeSent(batch);
          continue;
        }
        if (state.tripId === first.tripId) updatePending('network');
        break;
      }
    }
  } finally {
    sending = false;
    updatePending();
    if (flushAgain) {
      flushAgain = false;
      if (state.error !== 'network' && readQueue().length) {
        window.setTimeout(() => {
          // Retry only points that were added while the previous upload was running.
          if (!sending && state.error !== 'network') void flushDrivingLocations(userId);
        }, 1_000);
      }
    }
  }
}

function sendOnExit() {
  if (!state.id || !state.tripId) return;
  const { id, tripId } = state;
  const batch = readQueue()
    .filter((item) => item.id === id && item.tripId === tripId)
    .slice(-50);
  if (!batch.length) return;
  try {
    const csrf = boundProductCsrfToken() || cachedBrowserCsrfToken();
    if (!csrf) return;
    void fetch(`/api/owner/maintenance-workflow/${encodeURIComponent(id)}/tracking`, {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: tabBoundAuthHeaders({
        accept: 'application/json',
        'content-type': 'application/json',
        'x-csrf-token': csrf,
        'idempotency-key': crypto.randomUUID(),
      }),
      body: payload(tripId, batch),
    }).catch(() => undefined);
  } catch {
    /* The saved queue is sent when the technician returns. */
  }
}

function recordPosition(position: DevicePosition, force = false, kind?: MaintenanceMovementKind) {
  // A sudden, much less accurate reading should not move the live marker.
  if (
    !force &&
    latest &&
    Date.now() - latestAt < 30_000 &&
    position.accuracy > 100 &&
    position.accuracy > Math.max(latest.accuracy, 10) * 3
  )
    return;
  latest = position;
  latestAt = Date.now();
  unavailableLogged = false;
  if (state.error === 'permission') setState({ ...state, error: null });
  const now = Date.now();
  const elapsed = now - recordedAt;
  const moved = !recorded || maintenanceDistance(recorded, position) >= 10;
  if (!force && !kind) {
    if (elapsed < 5_000) return;
    if (!moved && elapsed < 30_000) return;
  }
  const type = kind ?? (moved ? 'moving' : 'stationary');
  recorded = position;
  recordedAt = now;
  enqueue(type, position);
  void flushDrivingLocations(technician);
}

function locationFailed() {
  if (!state.tripId) return;
  if (!unavailableLogged) {
    unavailableLogged = true;
    enqueue('unavailable');
    void flushDrivingLocations(technician);
  }
  setState({ ...state, error: 'permission' });
}

let pendingResume: MaintenanceMovementKind | null = null;

function requestFreshPosition() {
  if (!state.tripId || locating || !navigator.geolocation) return;
  const current = generation;
  locating = true;
  navigator.geolocation.getCurrentPosition(
    (position) => {
      if (current !== generation) return;
      locating = false;
      const kind = pendingResume ?? undefined;
      pendingResume = null;
      recordPosition(devicePosition(position), true, kind);
    },
    () => {
      if (current !== generation) return;
      locating = false;
      locationFailed();
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
  );
}

function onVisible() {
  if (!state.id || leaving || waitingForTab) return;
  if (document.visibilityState === 'hidden') {
    enqueue('hidden');
    sendOnExit();
    return;
  }
  void keepAwake();
  pendingResume = 'resumed';
  requestFreshPosition();
  void flushDrivingLocations(technician);
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!state.tripId) return;
  event.preventDefault();
  event.returnValue = '';
}

let leaving = false;
function onPageHide() {
  if (!state.id || leaving) return;
  leaving = true;
  if (waitingForTab) {
    releaseTrackingTab();
    return;
  }
  enqueue('closed');
  sendOnExit();
  releaseTrackingTab();
}

function onPageShow(event: PageTransitionEvent) {
  if (!state.id) return;
  if (event.persisted || leaving) {
    leaving = false;
    if (state.tripId && navigator.locks && !releaseTabLock) {
      const { id, tripId } = state;
      startDrivingLocation(id, tripId, undefined, true, technician);
      return;
    }
    pendingResume = 'resumed';
    requestFreshPosition();
    void keepAwake();
    void flushDrivingLocations(technician);
  }
}

function onOffline() {
  if (!state.id || waitingForTab) return;
  enqueue('offline');
  updatePending('network');
}

function onOnline() {
  if (!state.id || waitingForTab) return;
  pendingResume = 'online';
  requestFreshPosition();
  void flushDrivingLocations(technician);
}

function beginWatching(first?: DevicePosition) {
  const current = generation;
  if (!navigator.geolocation) {
    locationFailed();
    return;
  }
  if (!first) pendingResume = 'resumed';
  watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (current !== generation) return;
      const kind = pendingResume ?? undefined;
      pendingResume = null;
      recordPosition(devicePosition(position), Boolean(kind), kind);
    },
    () => {
      if (current === generation) locationFailed();
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
  );
  heartbeat = window.setInterval(() => {
    if (current !== generation) return;
    if (Date.now() - latestAt > 15_000) requestFreshPosition();
    else if (latest && Date.now() - recordedAt >= 30_000) recordPosition(latest, true);
    void flushDrivingLocations(technician);
  }, 5_000);
  if (!first) requestFreshPosition();
}

export function startDrivingLocation(
  id: string,
  tripId: string,
  first?: DevicePosition,
  restart = false,
  technicianId?: string,
) {
  if (!restart && state.id === id && state.tripId === tripId) {
    if (technicianId && !technician) {
      technician = technicianId;
      saveStored();
    }
    return;
  }
  halt();
  technician = technicianId;
  setState({ id, tripId, error: null, sentAt: first ? Date.now() : null, pending: 0 });
  saveStored();
  latest = first ?? null;
  latestAt = first ? Date.now() : 0;
  recorded = first ?? null;
  recordedAt = first ? Date.now() : 0;
  leaving = false;
  unavailableLogged = false;
  pendingResume = null;

  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  if (navigator.locks) {
    const current = generation;
    const abort = new AbortController();
    tabLockAbort = abort;
    waitingForTab = true;
    let acquired = false;
    const fallback = () => {
      if (current !== generation || acquired || leaving) return;
      acquired = true;
      waitingForTab = false;
      beginWatching(first);
      void keepAwake();
    };
    try {
      void navigator.locks
        .request(`bhd-maintenance-driving:${tripId}`, { signal: abort.signal }, async () => {
          if (current !== generation || leaving || abort.signal.aborted) return;
          acquired = true;
          waitingForTab = false;
          const held = new Promise<void>((resolve) => {
            releaseTabLock = resolve;
          });
          beginWatching(first);
          void keepAwake();
          await held;
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return;
          fallback();
        });
    } catch {
      fallback();
    }
  } else {
    beginWatching(first);
    void keepAwake();
  }
  void flushDrivingLocations(technician);
}

function saveStored() {
  if (!state.id || !state.tripId) return;
  try {
    window.localStorage.setItem(
      STORAGE,
      JSON.stringify({
        id: state.id,
        tripId: state.tripId,
        ...(technician ? { technicianId: technician } : {}),
      }),
    );
  } catch {
    /* The current page can still share its location. */
  }
}

function clearStored(id?: string) {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE) ?? 'null') as StoredTrip | null;
    if (!id || !value || value.id === id) window.localStorage.removeItem(STORAGE);
  } catch {
    /* Nothing stored. */
  }
}

function halt() {
  generation++;
  releaseTrackingTab();
  if (watchId !== null) navigator.geolocation?.clearWatch(watchId);
  if (heartbeat !== null) window.clearInterval(heartbeat);
  watchId = null;
  heartbeat = null;
  latest = null;
  recorded = null;
  locating = false;
  pendingResume = null;
  document.removeEventListener('visibilitychange', onVisible);
  window.removeEventListener('beforeunload', onBeforeUnload);
  window.removeEventListener('pagehide', onPageHide);
  window.removeEventListener('pageshow', onPageShow);
  window.removeEventListener('online', onOnline);
  window.removeEventListener('offline', onOffline);
  if (wakeLock) void wakeLock.release().catch(() => undefined);
  wakeLock = null;
  if (state !== initial) setState(initial);
}

/** Stop this component's watcher while preserving the trip for the next page. */
export function suspendDrivingLocation() {
  if (typeof window !== 'undefined') halt();
}

export function stopDrivingLocation(id?: string) {
  if (id && state.id !== id && storedDrivingTrip()?.id !== id) return;
  const user = technician;
  halt();
  clearStored(id);
  technician = undefined;
  void flushDrivingLocations(user);
}

export function useDrivingLocation(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => initial,
  );
}

export function announceMaintenanceTracking() {
  window.dispatchEvent(new Event(MAINTENANCE_TRACKING_EVENT));
}
