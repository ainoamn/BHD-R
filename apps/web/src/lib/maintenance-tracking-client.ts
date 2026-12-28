'use client';

import { useSyncExternalStore } from 'react';
import { browserNextMutation } from '@/lib/api';
import { MAINTENANCE_TRACKING_EVENT } from '@/lib/maintenance-tracking-shared';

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
};

const STORAGE = 'bhd-maintenance-driving-trip';
const initial: State = { id: null, tripId: null, error: null, sentAt: null };
let state: State = initial;
let watchId: number | null = null;
let heartbeat: number | null = null;
let latest: DevicePosition | null = null;
let latestAt = 0;
let sending = false;
let lastSent = 0;
let wakeLock: WakeLockSentinel | null = null;
const listeners = new Set<() => void>();

function setState(next: State) {
  state = next;
  listeners.forEach((listener) => listener());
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

export function currentDevicePosition(): Promise<DevicePosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('mw_location_permission'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(devicePosition(position)),
      () => reject(new Error('mw_location_permission')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 },
    );
  });
}

export function storedDrivingTrip(): { id: string; tripId: string } | null {
  if (state.id && state.tripId) return { id: state.id, tripId: state.tripId };
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE) ?? 'null') as {
      id?: string;
      tripId?: string;
    } | null;
    return value?.id && value.tripId ? { id: value.id, tripId: value.tripId } : null;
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

async function send(force = false) {
  const { id, tripId } = state;
  if (!id || !tripId || !latest || sending) return;
  const now = Date.now();
  if (!force && now - lastSent < 5_000) return;
  // Do not present an old GPS reading as a fresh location.
  if (now - latestAt > 30_000) return;
  sending = true;
  lastSent = now;
  try {
    const result = await browserNextMutation<{ active: boolean }>(
      `/api/owner/maintenance-workflow/${encodeURIComponent(id)}/tracking`,
      { method: 'POST', body: JSON.stringify({ tripId, position: latest }) },
    );
    if (state.tripId !== tripId) return;
    if (!result.active) {
      stopDrivingLocation();
      window.dispatchEvent(new Event(MAINTENANCE_TRACKING_EVENT));
      return;
    }
    setState({ ...state, error: null, sentAt: Date.now() });
  } catch {
    if (state.tripId === tripId) setState({ ...state, error: 'network' });
  } finally {
    sending = false;
  }
}

function onVisible() {
  if (document.visibilityState !== 'visible' || !state.id) return;
  void keepAwake();
  const tripId = state.tripId;
  void currentDevicePosition()
    .then((position) => {
      if (state.tripId !== tripId) return;
      latest = position;
      latestAt = Date.now();
      void send(true);
    })
    .catch(() => {
      if (state.tripId === tripId) setState({ ...state, error: 'permission' });
    });
}

export function startDrivingLocation(
  id: string,
  tripId: string,
  first?: DevicePosition,
  restart = false,
) {
  if (!restart && state.id === id && state.tripId === tripId && watchId !== null) return;
  stopDrivingLocation();
  setState({ id, tripId, error: null, sentAt: first ? Date.now() : null });
  try {
    window.localStorage.setItem(STORAGE, JSON.stringify({ id, tripId }));
  } catch {
    /* The current page can still share its location. */
  }
  latest = first ?? null;
  latestAt = first ? Date.now() : 0;
  lastSent = first ? Date.now() : 0;
  if (!navigator.geolocation) {
    setState({ ...state, error: 'permission' });
    return;
  }
  watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (state.tripId !== tripId) return;
      latest = devicePosition(position);
      latestAt = Date.now();
      void send();
    },
    () => {
      if (state.tripId === tripId) setState({ ...state, error: 'permission' });
    },
    { enableHighAccuracy: true, maximumAge: 5_000, timeout: 20_000 },
  );
  heartbeat = window.setInterval(() => {
    if (Date.now() - latestAt > 15_000) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (state.tripId !== tripId) return;
          latest = devicePosition(position);
          latestAt = Date.now();
          void send(true);
        },
        () => {
          if (state.tripId === tripId) setState({ ...state, error: 'permission' });
        },
        { enableHighAccuracy: true, maximumAge: 5_000, timeout: 15_000 },
      );
    } else if (Date.now() - lastSent >= 10_000) {
      void send(true);
    }
  }, 5_000);
  document.addEventListener('visibilitychange', onVisible);
  void keepAwake();
}

export function stopDrivingLocation(id?: string) {
  if (id && state.id !== id && storedDrivingTrip()?.id !== id) return;
  if (watchId !== null) navigator.geolocation?.clearWatch(watchId);
  if (heartbeat !== null) window.clearInterval(heartbeat);
  watchId = null;
  heartbeat = null;
  latest = null;
  document.removeEventListener('visibilitychange', onVisible);
  if (wakeLock) void wakeLock.release().catch(() => undefined);
  wakeLock = null;
  try {
    window.localStorage.removeItem(STORAGE);
  } catch {
    /* Nothing stored. */
  }
  if (state !== initial) setState(initial);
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
