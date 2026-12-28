'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import type { LayerGroup, Map as LeafletMap } from 'leaflet';
import dynamic from 'next/dynamic';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { MAP_TILE_ATTRIBUTION, MAP_TILE_URL } from '@/lib/map-tiles';
import {
  MAINTENANCE_TRACKING_EVENT,
  maintenanceDistance,
  type ActiveMaintenanceTrip,
  type MaintenancePoint,
  type MaintenanceTracking,
} from '@/lib/maintenance-tracking-shared';
import {
  startDrivingLocation,
  stopDrivingLocation,
  storedDrivingTrip,
  useDrivingLocation,
} from '@/lib/maintenance-tracking-client';
import type { MaintenanceList, MaintenanceStage } from '@/lib/maintenance-workflow-shared';
import '@/app/maintenance-workflow.css';

type Side = 'staff' | 'tenant';

const MaintenanceWorkflowDetail = dynamic(
  () => import('@/components/maintenance-workflow-detail').then((m) => m.MaintenanceWorkflowDetail),
  { ssr: false },
);

function base(side: Side) {
  return side === 'staff' ? '/api/owner/maintenance-workflow' : '/api/tenant/maintenance-workflow';
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { accept: 'application/json' },
    signal,
  });
  if (!response.ok) throw new Error('load_failed');
  return (await response.json()) as T;
}

function LiveMap({ data, ar }: { data: MaintenanceTracking; ar: boolean }) {
  const node = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layers = useRef<LayerGroup | null>(null);
  const leaflet = useRef<typeof Leaflet | null>(null);
  const fitted = useRef('');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const fit = useCallback(() => {
    const m = map.current;
    const L = leaflet.current;
    if (!m || !L) return;
    const points: [number, number][] = [];
    const d = data.destination;
    if (d.latitude !== null && d.longitude !== null) points.push([d.latitude, d.longitude]);
    if (data.trip) points.push([data.trip.position.latitude, data.trip.position.longitude]);
    if (points.length === 1) m.setView(points[0]!, 16);
    else if (points.length > 1) m.fitBounds(L.latLngBounds(points), { padding: [35, 35], maxZoom: 17 });
  }, [data]);

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | null = null;
    void (async () => {
      try {
        const imported = await import('leaflet');
        await import('leaflet/dist/leaflet.css');
        if (cancelled || !node.current) return;
        const L = imported.default ?? imported;
        leaflet.current = L;
        const m = L.map(node.current, {
          center: [23.588, 58.3829],
          zoom: 12,
          scrollWheelZoom: false,
        });
        L.tileLayer(MAP_TILE_URL, { attribution: MAP_TILE_ATTRIBUTION, maxZoom: 20 }).addTo(m);
        map.current = m;
        layers.current = L.layerGroup().addTo(m);
        fitted.current = '';
        observer = new ResizeObserver(() => m.invalidateSize());
        observer.observe(node.current);
        setReady(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
      layers.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const L = leaflet.current;
    const group = layers.current;
    if (!ready || !L || !group) return;
    group.clearLayers();
    const d = data.destination;
    const destination: MaintenancePoint | null =
      d.latitude !== null && d.longitude !== null
        ? { latitude: d.latitude, longitude: d.longitude }
        : null;
    const trip = data.trip;
    if (trip) {
      if (trip.trail.length > 1) {
        L.polyline(
          trip.trail.map((p) => [p.latitude, p.longitude] as [number, number]),
          { color: '#2563eb', weight: 4, opacity: 0.8 },
        ).addTo(group);
      }
      if (destination) {
        L.polyline(
          [
            [trip.position.latitude, trip.position.longitude],
            [destination.latitude, destination.longitude],
          ],
          { color: '#64748b', weight: 2, dashArray: '6 8' },
        ).addTo(group);
      }
      L.circle([trip.position.latitude, trip.position.longitude], {
        radius: Math.min(trip.position.accuracy, 5000),
        color: '#2563eb',
        weight: 1,
        fillOpacity: 0.1,
      }).addTo(group);
    }
    if (destination) {
      L.marker([destination.latitude, destination.longitude], {
        title: ar ? 'موقع العقار' : 'Property location',
        alt: ar ? 'موقع العقار' : 'Property location',
        icon: L.divIcon({
          className: 'mw-map-marker mw-map-marker--property',
          html: '<span></span>',
          iconSize: [30, 30],
          iconAnchor: [15, 30],
        }),
      })
        .bindTooltip(ar ? 'موقع العقار' : 'Property location')
        .addTo(group);
    }
    if (trip) {
      L.marker([trip.position.latitude, trip.position.longitude], {
        title: ar ? 'موقع الفني' : 'Technician location',
        alt: ar ? 'موقع الفني' : 'Technician location',
        zIndexOffset: 1000,
        icon: L.divIcon({
          className: 'mw-map-marker mw-map-marker--technician',
          html: '<span></span>',
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      })
        .bindTooltip(ar ? 'موقع الفني' : 'Technician location')
        .addTo(group);
    }
    const key = `${data.id}:${trip?.id ?? ''}:${destination?.latitude ?? ''}:${destination?.longitude ?? ''}`;
    if (fitted.current !== key) {
      fitted.current = key;
      map.current?.invalidateSize();
      fit();
    } else if (trip && map.current) {
      const point: [number, number] = [trip.position.latitude, trip.position.longitude];
      if (!map.current.getBounds().contains(point)) fit();
    }
  }, [data, ready, ar, fit]);

  return (
    <div className="mw-map-wrap">
      <div
        ref={node}
        className="mw-map"
        dir="ltr"
        role="region"
        aria-label={ar ? 'خريطة موقع الصيانة' : 'Maintenance location map'}
      />
      {failed ? (
        <p className="mw-warning">{ar ? 'تعذّر تحميل الخريطة.' : 'The map could not be loaded.'}</p>
      ) : null}
      <button type="button" className="mw-btn mw-map-fit" onClick={fit}>
        {data.trip ? (ar ? 'عرض الفني والعقار' : 'Show technician and property') : ar ? 'عرض موقع العقار' : 'Show property'}
      </button>
    </div>
  );
}

export function MaintenanceTrackingPanel({
  id,
  side,
  ar,
  stage,
  mine,
  onStageChange,
}: {
  id: string;
  side: Side;
  ar: boolean;
  stage: MaintenanceStage;
  mine: boolean;
  onStageChange: () => void;
}) {
  const [data, setData] = useState<MaintenanceTracking | null>(null);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const driving = useDrivingLocation();
  const changed = useRef(onStageChange);
  changed.current = onStageChange;
  const currentStage = useRef(stage);
  currentStage.current = stage;

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading || controller.signal.aborted) return;
      loading = true;
      try {
        const result = await getJson<MaintenanceTracking>(
          `${base(side)}/${encodeURIComponent(id)}/tracking`,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setData(result);
        setError(false);
        setNow(Date.now());
        if (result.stage !== currentStage.current) changed.current();
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        loading = false;
      }
    };
    void load();
    const active = stage === 'en_route';
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, active ? 4_000 : 15_000);
    const refresh = () => void load();
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    window.addEventListener(MAINTENANCE_TRACKING_EVENT, refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
      window.removeEventListener(MAINTENANCE_TRACKING_EVENT, refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [id, side, stage]);

  if (!data)
    return (
      <p className="mw-muted" role="status">
        {error
          ? ar
            ? 'تعذّر تحميل الخريطة. ستتم إعادة المحاولة تلقائياً.'
            : 'The map could not be loaded. It will retry automatically.'
          : ar
            ? 'جارٍ تحميل الخريطة…'
            : 'Loading map…'}
      </p>
    );

  // Hide the technician immediately if the report has moved on.
  const trip = stage === 'en_route' && data.stage === 'en_route' ? data.trip : null;
  const view = trip === data.trip ? data : { ...data, trip };
  const d = data.destination;
  const hasDestination = d.latitude !== null && d.longitude !== null;
  const distance =
    trip && d.latitude !== null && d.longitude !== null
      ? maintenanceDistance(trip.position, { latitude: d.latitude, longitude: d.longitude })
      : null;
  const offset = new Date(data.serverTime).getTime() - now;
  const age = trip
    ? Math.max(0, Math.round((now + offset - new Date(trip.position.updatedAt).getTime()) / 1000))
    : 0;
  const navigation =
    hasDestination
      ? `https://www.google.com/maps/dir/?api=1&destination=${d.latitude},${d.longitude}&travelmode=driving`
      : d.mapsUrl;

  return (
    <section className="mw-tracking" aria-label={ar ? 'تتبع الصيانة' : 'Maintenance tracking'}>
      <div className="mw-inline mw-between">
        <h3>
          {trip
            ? ar
              ? 'الفني في الطريق — تتبع مباشر'
              : 'Technician on the way — live tracking'
            : ar
              ? 'موقع العقار'
              : 'Property location'}
        </h3>
        {side === 'staff' && navigation ? (
          <a className="mw-btn" href={navigation} target="_blank" rel="noreferrer">
            {ar ? 'فتح اتجاهات القيادة' : 'Open driving directions'}
          </a>
        ) : null}
      </div>
      {d.address ? <small className="mw-muted">{d.address}</small> : null}
      {hasDestination || trip ? <LiveMap data={view} ar={ar} /> : null}
      {!hasDestination ? (
        <p className="mw-warning">
          {ar
            ? 'لم تُسجّل إحداثيات هذا العقار على الخريطة.'
            : 'This property does not have saved map coordinates.'}
        </p>
      ) : null}
      <div className="mw-inline mw-map-legend">
        {hasDestination ? (
          <span>
            <i className="mw-legend-property" />
            {ar ? 'العقار' : 'Property'}
          </span>
        ) : null}
        {trip ? (
          <span>
            <i className="mw-legend-technician" />
            {ar ? 'الفني' : 'Technician'}
          </span>
        ) : null}
        {distance !== null ? (
          <span>
            {ar ? 'المسافة المباشرة: ' : 'Straight-line distance: '}
            <bdi dir="ltr">
              {distance < 1000
                ? `${Math.round(distance)} ${ar ? 'م' : 'm'}`
                : `${(distance / 1000).toFixed(1)} ${ar ? 'كم' : 'km'}`}
            </bdi>
          </span>
        ) : null}
        {trip ? (
          <small className="mw-muted">
            {ar ? 'آخر تحديث: ' : 'Last update: '}
            {new Date(trip.position.updatedAt).toLocaleTimeString(ar ? 'ar-OM-u-nu-latn' : 'en-GB', {
              timeZone: 'Asia/Muscat',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </small>
        ) : null}
      </div>
      {trip && age > 60 ? (
        <p className="mw-warning">
          {ar
            ? 'لم يصل تحديث جديد لموقع الفني منذ أكثر من دقيقة. الخريطة تعرض آخر موقع معروف.'
            : 'No new technician location has arrived for over a minute. The map shows the last known location.'}
        </p>
      ) : null}
      {stage === 'en_route' && !trip ? (
        <p className="mw-warning">
          {ar ? 'مشاركة الموقع المباشر غير نشطة حالياً.' : 'Live location sharing is currently inactive.'}
        </p>
      ) : null}
      {error ? (
        <p className="mw-warning">
          {ar
            ? 'تعذّر تحديث الخريطة. ستتم إعادة المحاولة تلقائياً.'
            : 'The map could not be updated. It will retry automatically.'}
        </p>
      ) : null}
      {side === 'staff' && mine && trip ? (
        <div className="mw-inline">
          <small className="mw-muted">
            {driving.tripId === trip.id
              ? ar
                ? 'يُشارك موقعك حتى تصل إلى العقار. أبقِ هذه الصفحة مفتوحة أثناء القيادة.'
                : 'Your location is shared until you reach the property. Keep this page open while driving.'
              : ar
                ? 'مشاركة الموقع تبدأ من الجهاز الذي بدأ الرحلة.'
                : 'Location sharing starts from the device that began the trip.'}
          </small>
          {driving.tripId !== trip.id || driving.error === 'permission' ? (
            <button
              type="button"
              className="mw-btn"
              onClick={() => startDrivingLocation(id, trip.id, undefined, true)}
            >
              {ar ? 'مشاركة الموقع من هذا الجهاز' : 'Share location from this device'}
            </button>
          ) : null}
          {driving.tripId === trip.id && driving.error ? (
            <p className="mw-warning" role="alert">
              {driving.error === 'permission'
                ? ar
                  ? 'تعذّر تحديد موقعك. تأكد من تفعيل خدمة الموقع والسماح للمتصفح باستخدامها.'
                  : 'Your location is unavailable. Enable location services and allow the browser to use them.'
                : ar
                  ? 'تعذّر إرسال الموقع. ستتم إعادة المحاولة تلقائياً.'
                  : 'The location could not be sent. It will retry automatically.'}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function MaintenanceTrackingMonitor({
  portal,
  locale,
}: {
  portal: 'owner' | 'tenant';
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const side: Side = portal === 'tenant' ? 'tenant' : 'staff';
  const [trips, setTrips] = useState<ActiveMaintenanceTrip[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [opened, setOpened] = useState<string | null>(null);
  const [staffList, setStaffList] = useState<MaintenanceList | null>(null);
  const driving = useDrivingLocation();

  const openTrip = async (id: string) => {
    if (side === 'staff') {
      try {
        const response = await fetch(base('staff'), { credentials: 'same-origin', cache: 'no-store' });
        if (!response.ok) return;
        setStaffList((await response.json()) as MaintenanceList);
      } catch {
        return;
      }
    }
    setOpened(id);
  };
  const dialog = opened ? (
    <MaintenanceWorkflowDetail
      id={opened}
      locale={locale}
      side={side}
      {...(staffList
        ? { people: staffList.people, access: staffList.access, userId: staffList.userId }
        : {})}
      onClose={() => setOpened(null)}
    />
  ) : null;

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    let again = false;
    let revision = 0;
    const load = async () => {
      if (controller.signal.aborted) return;
      if (loading) {
        again = true;
        return;
      }
      loading = true;
      const started = revision;
      try {
        const result = await getJson<{ trips: ActiveMaintenanceTrip[] }>(
          `${base(side)}/active-trips`,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (started !== revision) {
          again = true;
          return;
        }
        setTrips(result.trips);
        if (side === 'staff') {
          const stored = storedDrivingTrip();
          if (stored) {
            const active = result.trips.find(
              (trip) => trip.id === stored.id && trip.tripId === stored.tripId,
            );
            if (active) startDrivingLocation(active.id, active.tripId);
            else stopDrivingLocation(stored.id);
          }
        }
      } catch {
        /* Retry on the next poll. */
      } finally {
        loading = false;
        if (again && !controller.signal.aborted) {
          again = false;
          window.setTimeout(() => void load(), 0);
        }
      }
    };
    const refresh = () => {
      revision++;
      void load();
    };
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' || (side === 'staff' && storedDrivingTrip()))
        void load();
    }, 8_000);
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    window.addEventListener(MAINTENANCE_TRACKING_EVENT, refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
      window.removeEventListener(MAINTENANCE_TRACKING_EVENT, refresh);
      document.removeEventListener('visibilitychange', refresh);
      if (side === 'staff') {
        // Preserve the device marker so a refreshed page can resume the same trip.
        const stored = storedDrivingTrip();
        stopDrivingLocation();
        if (stored) {
          try {
            window.localStorage.setItem('bhd-maintenance-driving-trip', JSON.stringify(stored));
          } catch {
            /* Ignore unavailable storage. */
          }
        }
      }
    };
  }, [side]);

  if (side === 'staff') {
    const trip = trips.find((entry) => entry.tripId === driving.tripId) ?? trips[0];
    if (!trip) return dialog;
    return (
      <>
      <aside className="mw-trip-alert" dir={ar ? 'rtl' : 'ltr'} role="status">
        <div>
          <strong>{ar ? 'أنت في الطريق إلى موقع الصيانة' : 'You are on the way to the property'}</strong>
          <small>
            <bdi dir="ltr">{trip.reference}</bdi>
            {' · '}
            {driving.tripId === trip.id
              ? driving.error
                ? ar
                  ? 'تعذّر تحديث موقعك'
                  : 'Location update failed'
                : ar
                  ? 'موقعك يُشارك مباشرة'
                  : 'Sharing your live location'
              : ar
                ? 'افتح البلاغ لمتابعة الرحلة'
                : 'Open the report to continue the trip'}
          </small>
        </div>
        <button type="button" className="mw-btn mw-btn--primary" onClick={() => void openTrip(trip.id)}>
          {ar ? 'عرض الخريطة' : 'View map'}
        </button>
      </aside>
      {dialog}
      </>
    );
  }

  const visible = trips.filter((trip) => !dismissed.includes(trip.tripId));
  return (
    <div className="mw-trip-alerts">
      {dialog}
      {visible.map((trip) => (
        <aside className="mw-trip-alert" key={trip.tripId} dir={ar ? 'rtl' : 'ltr'} role="alert">
          <div>
            <strong>{ar ? 'الفني في طريقه إليك' : 'The technician is on the way'}</strong>
            <small>
              {trip.technicianName ? `${trip.technicianName} · ` : ''}
              <bdi dir="ltr">{trip.reference}</bdi>
            </small>
          </div>
          <div className="mw-inline">
            <button
              type="button"
              className="mw-btn mw-btn--primary"
              onClick={() => void openTrip(trip.id)}
            >
              {ar ? 'تتبع الفني مباشرة' : 'Track technician live'}
            </button>
            <button
              type="button"
              className="mw-btn"
              onClick={() => setDismissed((current) => [...current, trip.tripId])}
            >
              {ar ? 'إخفاء' : 'Hide'}
            </button>
          </div>
        </aside>
      ))}
    </div>
  );
}
