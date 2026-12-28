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
  lastContactAt?: string;
  connection?: 'active' | 'hidden' | 'closed' | 'offline' | 'unavailable';
  movementLogged?: boolean;
  lastLoggedAt?: string;
  lastLoggedPosition?: MaintenancePoint;
};

export const MAINTENANCE_MOVEMENT_LABELS = {
  started: { ar: 'بدأ الرحلة', en: 'Trip started' },
  moving: { ar: 'تحرك', en: 'Moving' },
  stationary: { ar: 'متوقف في المكان نفسه', en: 'Stationary' },
  hidden: { ar: 'انتقل الموقع إلى الخلفية', en: 'Site moved to background' },
  closed: { ar: 'أغلق الموقع أو غادره', en: 'Closed or left the site' },
  resumed: { ar: 'استؤنف التتبع', en: 'Tracking resumed' },
  offline: { ar: 'انقطع الاتصال بالإنترنت', en: 'Internet connection lost' },
  online: { ar: 'عاد الاتصال بالإنترنت', en: 'Internet connection restored' },
  unavailable: { ar: 'تعذّر تحديد الموقع', en: 'Location unavailable' },
  arrived: { ar: 'وصل إلى الموقع', en: 'Arrived at the property' },
  stopped: { ar: 'أوقف الرحلة', en: 'Trip stopped' },
  ended: { ar: 'انتهت الرحلة', en: 'Trip ended' },
} as const;

export type MaintenanceMovementKind = keyof typeof MAINTENANCE_MOVEMENT_LABELS;

export type MaintenanceMovement = {
  id: string;
  tripId: string;
  technicianId: string;
  technicianName: string | null;
  kind: MaintenanceMovementKind;
  at: string;
  receivedAt: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  delayed?: boolean;
  lastKnown?: boolean;
  gapSeconds?: number;
};

export type MaintenanceMovementLog = {
  entries: MaintenanceMovement[];
  total: number;
  page: number;
  pageSize: number;
  destination: MaintenanceDestination;
  route: MaintenanceMovement[];
  active: boolean;
  connection: MaintenanceTrip['connection'] | null;
  lastContactAt: string | null;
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
  technicianId?: string;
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

export function movementDate(
  value: string,
  ar: boolean,
  part: 'date' | 'time' | 'both' = 'both',
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const locale = ar ? 'ar-OM-u-nu-latn' : 'en-GB';
  if (part === 'date')
    return date.toLocaleDateString(locale, {
      timeZone: 'Asia/Muscat',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  if (part === 'time')
    return date.toLocaleTimeString(locale, {
      timeZone: 'Asia/Muscat',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  return `${movementDate(value, ar, 'date')} ${movementDate(value, ar, 'time')}`;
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
