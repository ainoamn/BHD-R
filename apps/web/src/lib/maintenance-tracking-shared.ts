import {
  maintenanceFlow,
  maintenanceStage,
  mwObject,
  type MaintenanceStage,
} from '@/lib/maintenance-workflow-shared';

export const MAINTENANCE_TRIP_MAX_MS = 8 * 60 * 60_000;
export const MAINTENANCE_TRACKING_EVENT = 'bhd-r-maintenance-tracking';

export type MaintenancePoint = { latitude: number; longitude: number };
export type MaintenancePosition = MaintenancePoint & {
  accuracy: number;
  heading: number | null;
  updatedAt: string;
};

export type MaintenanceTrip = {
  id: string;
  technicianId: string;
  startedAt: string;
  position: MaintenancePosition;
  trail: MaintenancePoint[];
};

export type MaintenanceDestination = {
  latitude: number | null;
  longitude: number | null;
  mapsUrl: string | null;
  address: string | null;
};

export type MaintenanceTracking = {
  id: string;
  stage: MaintenanceStage;
  destination: MaintenanceDestination;
  trip: MaintenanceTrip | null;
  serverTime: string;
};

export type ActiveMaintenanceTrip = {
  id: string;
  reference: string;
  subject: string;
  technicianName: string | null;
  tripId: string;
  startedAt: string;
};

export function parseMaintenancePosition(value: unknown, now = new Date()): MaintenancePosition {
  const p = mwObject(value);
  const { latitude, longitude, accuracy } = p;
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    typeof accuracy !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(accuracy) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    accuracy < 0
  )
    throw new Error('mw_location_permission');
  const heading =
    typeof p.heading === 'number' && Number.isFinite(p.heading) && p.heading >= 0 && p.heading <= 360
      ? p.heading
      : null;
  return { latitude, longitude, accuracy: Math.min(accuracy, 100_000), heading, updatedAt: now.toISOString() };
}

export function activeMaintenanceTrip(
  row: { status: string; metadata: unknown },
  now = Date.now(),
): MaintenanceTrip | null {
  if (maintenanceStage(row) !== 'en_route') return null;
  const trip = mwObject(mwObject(row.metadata).maintenanceTrip);
  const flow = maintenanceFlow(row.metadata);
  if (
    typeof trip.id !== 'string' ||
    typeof trip.startedAt !== 'string' ||
    trip.technicianId !== flow.assigneeId ||
    !(now - new Date(trip.startedAt).getTime() < MAINTENANCE_TRIP_MAX_MS)
  )
    return null;
  const position = mwObject(trip.position);
  if (typeof position.latitude !== 'number' || typeof position.longitude !== 'number') return null;
  return trip as unknown as MaintenanceTrip;
}

export function maintenanceDistance(a: MaintenancePoint, b: MaintenancePoint): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
