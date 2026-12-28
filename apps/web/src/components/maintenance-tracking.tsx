'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import type { LayerGroup, Map as LeafletMap } from 'leaflet';
import dynamic from 'next/dynamic';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { tabBoundAuthHeaders } from '@/lib/identity/window-session';
import { MaintenanceTopLayer } from '@/components/maintenance-top-layer';
import { MAP_TILE_ATTRIBUTION, MAP_TILE_URL } from '@/lib/map-tiles';
import {
  MAINTENANCE_MOVEMENT_LABELS,
  MAINTENANCE_TRACKING_EVENT,
  maintenanceDistance,
  movementDate,
  type ActiveMaintenanceTrip,
  type MaintenanceMovement,
  type MaintenancePoint,
  type MaintenanceTracking,
} from '@/lib/maintenance-tracking-shared';
import {
  flushDrivingLocations,
  startDrivingLocation,
  stopDrivingLocation,
  storedDrivingTrip,
  suspendDrivingLocation,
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
    headers: tabBoundAuthHeaders({ accept: 'application/json' }),
    signal,
  });
  if (!response.ok) throw new Error('load_failed');
  return (await response.json()) as T;
}

export function LiveMap({
  data,
  ar,
  selected = null,
  history,
}: {
  data: MaintenanceTracking;
  ar: boolean;
  selected?: MaintenancePoint | null;
  history?: MaintenanceMovement[];
}) {
  const node = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layers = useRef<LayerGroup | null>(null);
  const leaflet = useRef<typeof Leaflet | null>(null);
  const fitted = useRef('');
  const drawn = useRef(new Map<string, { layer: Leaflet.Layer; signature: string }>());
  const selectedKey = useRef('');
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
    if (history) {
      for (const entry of history) {
        if (entry.latitude !== null && entry.longitude !== null)
          points.push([entry.latitude, entry.longitude]);
      }
    }
    if (points.length === 1) m.setView(points[0]!, 16);
    else if (points.length > 1)
      m.fitBounds(L.latLngBounds(points), { padding: [35, 35], maxZoom: 17 });
  }, [data, history]);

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
        L.tileLayer(MAP_TILE_URL, {
          attribution: MAP_TILE_ATTRIBUTION,
          maxZoom: 20,
          updateWhenIdle: true,
          keepBuffer: 4,
        }).addTo(m);
        map.current = m;
        layers.current = L.layerGroup().addTo(m);
        fitted.current = '';
        let width = node.current.clientWidth;
        let height = node.current.clientHeight;
        observer = new ResizeObserver(() => {
          const element = node.current;
          if (!element || !element.clientWidth || !element.clientHeight) return;
          if (element.clientWidth === width && element.clientHeight === height) return;
          width = element.clientWidth;
          height = element.clientHeight;
          m.invalidateSize({ pan: false });
        });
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
      drawn.current.clear();
      setReady(false);
    };
  }, []);

  useEffect(() => {
    const L = leaflet.current;
    const group = layers.current;
    if (!ready || !L || !group) return;
    const used = new Set<string>();
    const put = (key: string, signature: unknown, create: () => Leaflet.Layer) => {
      used.add(key);
      const value = JSON.stringify(signature);
      const previous = drawn.current.get(key);
      if (previous?.signature === value) return;
      if (previous) group.removeLayer(previous.layer);
      const layer = create();
      group.addLayer(layer);
      drawn.current.set(key, { layer, signature: value });
    };
    const line = (key: string, points: [number, number][], options: Leaflet.PolylineOptions) => {
      used.add(key);
      const value = JSON.stringify(points);
      const previous = drawn.current.get(key);
      if (previous) {
        if (previous.signature !== value) {
          (previous.layer as Leaflet.Polyline).setLatLngs(points);
          previous.signature = value;
        }
        return;
      }
      const layer = L.polyline(points, options);
      group.addLayer(layer);
      drawn.current.set(key, { layer, signature: value });
    };
    const marker = (key: string, point: MaintenancePoint, label: string, property: boolean) => {
      used.add(key);
      const previous = drawn.current.get(key);
      if (previous?.signature === label) {
        const existing = previous.layer as Leaflet.Marker;
        const current = existing.getLatLng();
        if (current.lat !== point.latitude || current.lng !== point.longitude)
          existing.setLatLng([point.latitude, point.longitude]);
        return;
      }
      if (previous) group.removeLayer(previous.layer);
      const layer = L.marker([point.latitude, point.longitude], {
        title: label,
        alt: label,
        zIndexOffset: property ? 0 : 1000,
        icon: L.divIcon({
          className: property
            ? 'mw-map-marker mw-map-marker--property'
            : 'mw-map-marker mw-map-marker--technician',
          html: '<span></span>',
          iconSize: [30, 30],
          iconAnchor: property ? [15, 30] : [15, 15],
        }),
      }).bindTooltip(label);
      group.addLayer(layer);
      drawn.current.set(key, { layer, signature: label });
    };

    const d = data.destination;
    const destination: MaintenancePoint | null =
      d.latitude !== null && d.longitude !== null
        ? { latitude: d.latitude, longitude: d.longitude }
        : null;
    const trip = data.trip;
    if (history) {
      const segments = new Map<string, [number, number][]>();
      for (const entry of history) {
        if (entry.latitude === null || entry.longitude === null) continue;
        const segment = segments.get(entry.tripId) ?? [];
        segment.push([entry.latitude, entry.longitude]);
        segments.set(entry.tripId, segment);
      }
      for (const [tripId, segment] of segments) {
        if (segment.length > 1)
          line('history:' + tripId, segment, { color: '#2563eb', weight: 4, opacity: 0.8 });
      }
      for (const entry of history) {
        if (entry.latitude === null || entry.longitude === null) continue;
        const interruption = ['hidden', 'closed', 'offline', 'unavailable'].includes(entry.kind);
        const label = `${MAINTENANCE_MOVEMENT_LABELS[entry.kind][ar ? 'ar' : 'en']} — ${movementDate(entry.at, ar)}`;
        put('point:' + entry.id, [entry.latitude, entry.longitude, label, interruption], () =>
          L.circleMarker([entry.latitude!, entry.longitude!], {
            radius: 4,
            color: interruption ? '#d97706' : '#2563eb',
            weight: 1,
            fillOpacity: 0.9,
          }).bindTooltip(label),
        );
      }
    } else if (trip) {
      if (trip.trail.length > 1) {
        line(
          'trail',
          trip.trail.map((p) => [p.latitude, p.longitude] as [number, number]),
          { color: '#2563eb', weight: 4, opacity: 0.8 },
        );
      }
      if (destination) {
        line(
          'direct',
          [
            [trip.position.latitude, trip.position.longitude],
            [destination.latitude, destination.longitude],
          ],
          { color: '#64748b', weight: 2, dashArray: '6 8' },
        );
      }
      const key = 'accuracy';
      used.add(key);
      const radius = Math.min(trip.position.accuracy, 5000);
      const previous = drawn.current.get(key);
      if (previous) {
        const circle = previous.layer as Leaflet.Circle;
        const current = circle.getLatLng();
        if (current.lat !== trip.position.latitude || current.lng !== trip.position.longitude)
          circle.setLatLng([trip.position.latitude, trip.position.longitude]);
        if (circle.getRadius() !== radius) circle.setRadius(radius);
      } else {
        const circle = L.circle([trip.position.latitude, trip.position.longitude], {
          radius,
          color: '#2563eb',
          weight: 1,
          fillOpacity: 0.1,
        });
        group.addLayer(circle);
        drawn.current.set(key, { layer: circle, signature: '' });
      }
    }
    if (destination)
      marker('property', destination, ar ? 'موقع العقار' : 'Property location', true);
    if (trip) marker('technician', trip.position, ar ? 'موقع الفني' : 'Technician location', false);
    if (selected) {
      put('selected', [selected.latitude, selected.longitude, ar], () =>
        L.circleMarker([selected.latitude, selected.longitude], {
          radius: 10,
          color: '#fff',
          weight: 3,
          fillColor: '#d97706',
          fillOpacity: 1,
        }).bindTooltip(ar ? 'الموقع المحدد' : 'Selected location'),
      );
    }
    for (const [key, entry] of drawn.current) {
      if (!used.has(key)) {
        group.removeLayer(entry.layer);
        drawn.current.delete(key);
      }
    }
    const selection = selected ? `${selected.latitude}:${selected.longitude}` : '';
    const selectionChanged = selectedKey.current !== selection;
    selectedKey.current = selection;
    if (selected) {
      if (selectionChanged) map.current?.setView([selected.latitude, selected.longitude], 16);
      return;
    }
    const key = `${data.id}:${trip?.id ?? ''}:${destination?.latitude ?? ''}:${destination?.longitude ?? ''}`;
    if (fitted.current !== key) {
      fitted.current = key;
      if (node.current?.clientWidth && node.current.clientHeight)
        map.current?.invalidateSize({ pan: false });
      fit();
    } else if (trip && map.current && node.current?.clientWidth) {
      const point: [number, number] = [trip.position.latitude, trip.position.longitude];
      if (!map.current.getBounds().contains(point)) fit();
    }
  }, [data, ready, ar, fit, selected, history]);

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
        {data.trip
          ? ar
            ? 'عرض الفني والعقار'
            : 'Show technician and property'
          : ar
            ? 'عرض موقع العقار'
            : 'Show property'}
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
    let failures = 0;
    let loaded = false;
    let lastLoaded = 0;
    const load = async () => {
      if (loading || controller.signal.aborted) return;
      loading = true;
      lastLoaded = Date.now();
      try {
        const result = await getJson<MaintenanceTracking>(
          `${base(side)}/${encodeURIComponent(id)}/tracking`,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        failures = 0;
        loaded = true;
        setData((current) =>
          current &&
          current.id === result.id &&
          current.stage === result.stage &&
          JSON.stringify(current.trip) === JSON.stringify(result.trip) &&
          JSON.stringify(current.destination) === JSON.stringify(result.destination)
            ? current
            : result,
        );
        setError(false);
        setNow(Date.now());
        if (result.stage !== currentStage.current) changed.current();
      } catch {
        failures++;
        if (!controller.signal.aborted && (!loaded || failures >= 3)) setError(true);
      } finally {
        loading = false;
      }
    };
    void load();
    const active = stage === 'en_route';
    const timer = window.setInterval(
      () => {
        if (document.visibilityState === 'visible') void load();
      },
      active ? 4_000 : 15_000,
    );
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastLoaded < 1_500) return;
      void load();
    };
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
  const navigation = hasDestination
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
            {new Date(trip.position.updatedAt).toLocaleTimeString(
              ar ? 'ar-OM-u-nu-latn' : 'en-GB',
              {
                timeZone: 'Asia/Muscat',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              },
            )}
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
          {ar
            ? 'مشاركة الموقع المباشر غير نشطة حالياً.'
            : 'Live location sharing is currently inactive.'}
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
                ? 'تُحفظ تحركاتك حتى تصل إلى العقار. إذا انقطع الاتصال، تُرسل النقاط المحفوظة عند عودته.'
                : 'Your movements are saved until you reach the property. Saved points are sent when the connection returns.'
              : ar
                ? 'سيُستأنف التتبع تلقائياً أثناء رحلتك.'
                : 'Tracking resumes automatically during your trip.'}
            {driving.tripId === trip.id && driving.pending > 0 ? (
              <>
                {' '}
                {ar
                  ? `نقاط بانتظار الإرسال: ${driving.pending}`
                  : `Points waiting to send: ${driving.pending}`}
              </>
            ) : null}
          </small>
          {driving.tripId !== trip.id || driving.error === 'permission' ? (
            <button
              type="button"
              className="mw-btn"
              onClick={() => startDrivingLocation(id, trip.id, undefined, true, trip.technicianId)}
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
                  ? 'تعذّر إرسال الموقع. حُفظت النقاط على جهازك وستُرسل تلقائياً.'
                  : 'The location could not be sent. Points are saved on your device and will be sent automatically.'}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function alertTime(value: string, ar: boolean) {
  return new Date(value).toLocaleTimeString(ar ? 'ar-OM-u-nu-latn' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function readAcknowledged(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function saveAcknowledged(key: string) {
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    /* The alert can still be acknowledged for this view. */
  }
}

function playAlert() {
  try {
    navigator.vibrate?.([180, 80, 180]);
  } catch {
    /* Vibration is optional. */
  }
}

export function MaintenanceTrackingMonitor({
  portal,
  locale,
  viewerId,
}: {
  portal: 'owner' | 'tenant';
  locale: 'ar' | 'en';
  viewerId?: string;
}) {
  const ar = locale === 'ar';
  const side: Side = portal === 'tenant' ? 'tenant' : 'staff';
  const [trips, setTrips] = useState<ActiveMaintenanceTrip[]>([]);
  const [watching, setWatching] = useState<ActiveMaintenanceTrip[]>([]);
  const [acknowledged, setAcknowledged] = useState<string[]>([]);
  const [opened, setOpened] = useState<string | null>(null);
  const [staffList, setStaffList] = useState<MaintenanceList | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >('unsupported');
  const driving = useDrivingLocation();
  const announced = useRef(new Set<string>());
  const [openReports, setOpenReports] = useState<string[]>([]);

  useEffect(() => {
    let frame = 0;
    const sync = () => {
      frame = 0;
      const ids = Array.from(
        document.querySelectorAll<HTMLDialogElement>('dialog.mw-dialog[open][data-maintenance-id]'),
      ).map((dialog) => dialog.dataset.maintenanceId!);
      setOpenReports((current) =>
        current.length === ids.length && current.every((id, index) => id === ids[index])
          ? current
          : ids,
      );
    };
    const observer = new MutationObserver(() => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['open', 'data-maintenance-id'],
    });
    sync();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const acknowledge = (tripId: string) => {
    saveAcknowledged(`bhd-trip-alert:${side}:${tripId}`);
    setAcknowledged((current) => (current.includes(tripId) ? current : [...current, tripId]));
  };

  const openTrip = async (id: string, tripId?: string) => {
    if (tripId) acknowledge(tripId);
    if (side === 'staff') {
      try {
        const list = await getJson<MaintenanceList>(base('staff'), AbortSignal.timeout(15_000));
        setStaffList(list);
      } catch {
        return;
      }
    }
    // Reuse a report dialog that is already open instead of stacking another one.
    const existing = document.querySelector<HTMLDialogElement>(
      `dialog.mw-dialog[open][data-maintenance-id="${CSS.escape(id)}"]`,
    );
    if (existing) {
      window.dispatchEvent(new CustomEvent('bhd-r-maintenance-show-map', { detail: id }));
      return;
    }
    setOpened(id);
  };

  useEffect(() => {
    if ('Notification' in window) setNotificationPermission(Notification.permission);
  }, []);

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
        const result = await getJson<{
          trips: ActiveMaintenanceTrip[];
          watching?: ActiveMaintenanceTrip[];
        }>(`${base(side)}/active-trips`, controller.signal);
        if (controller.signal.aborted) return;
        if (started !== revision) {
          again = true;
          return;
        }
        const observed = result.watching ?? [];
        setTrips((current) =>
          JSON.stringify(current) === JSON.stringify(result.trips) ? current : result.trips,
        );
        setWatching((current) =>
          JSON.stringify(current) === JSON.stringify(observed) ? current : observed,
        );
        setAcknowledged((current) => {
          const saved = [...result.trips, ...observed]
            .filter((trip) => readAcknowledged(`bhd-trip-alert:${side}:${trip.tripId}`))
            .map((trip) => trip.tripId);
          const next = [...new Set([...current, ...saved])];
          return next.length === current.length ? current : next;
        });

        for (const trip of [...result.trips, ...observed]) {
          if (announced.current.has(trip.tripId)) continue;
          announced.current.add(trip.tripId);
          if (readAcknowledged(`bhd-trip-alert:${side}:${trip.tripId}`)) continue;
          playAlert();
          if (
            side === 'tenant' &&
            document.visibilityState === 'hidden' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            try {
              const notification = new Notification(
                ar ? 'تنبيه: الفني في طريقه إليك' : 'Alert: the technician is on the way',
                {
                  body: `${trip.technicianName ?? ''} ${trip.reference}`.trim(),
                  tag: `maintenance-${trip.tripId}`,
                },
              );
              notification.onclick = () => {
                window.focus();
                notification.close();
              };
            } catch {
              /* The in-site alert remains visible. */
            }
          }
        }

        if (side === 'staff') {
          const stored = storedDrivingTrip();
          const active =
            result.trips.find(
              (trip) => stored && trip.id === stored.id && trip.tripId === stored.tripId,
            ) ?? result.trips[0];
          if (active) {
            // The server remembers the trip even if this browser has no saved marker.
            startDrivingLocation(active.id, active.tripId, undefined, false, active.technicianId);
          } else if (stored) {
            stopDrivingLocation(stored.id);
          }
          void flushDrivingLocations(viewerId ?? active?.technicianId);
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
      if (
        document.visibilityState === 'visible' ||
        side === 'staff' ||
        ('Notification' in window && Notification.permission === 'granted')
      )
        void load();
    }, 4_000);
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    window.addEventListener(MAINTENANCE_TRACKING_EVENT, refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
      window.removeEventListener(MAINTENANCE_TRACKING_EVENT, refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      if (side === 'staff') suspendDrivingLocation();
    };
  }, [side, ar, viewerId]);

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

  const trip =
    side === 'staff'
      ? (trips.find((entry) => entry.tripId === driving.tripId) ?? trips[0])
      : undefined;
  const urgent = trip ? !acknowledged.includes(trip.tripId) : false;
  const showTechnician = Boolean(trip && (urgent || !openReports.includes(trip.id)));
  const customerTrips = side === 'tenant' ? trips : [];
  const observed = watching.filter((entry) => !openReports.includes(entry.id));
  const hasAlerts = showTechnician || customerTrips.length > 0 || observed.length > 0;

  // Keep the dialog at the same position in the tree when alerts change.
  return (
    <>
      {hasAlerts ? (
        <MaintenanceTopLayer>
          <div className="mw-trip-alerts">
            {showTechnician && trip ? (
              <aside
                className={`mw-trip-alert mw-trip-alert--technician${urgent ? ' is-urgent' : ''}`}
                dir={ar ? 'rtl' : 'ltr'}
                role="alert"
              >
                <div>
                  <strong>
                    {ar
                      ? 'تنبيه للفني: أبقِ الموقع مفتوحاً حتى تصل'
                      : 'Technician alert: keep the site open until you arrive'}
                  </strong>
                  <span>
                    {ar
                      ? 'لا تغلق الموقع أو التطبيق قبل الضغط على «وصلت إلى الموقع وبدأت الصيانة». تُحفظ تحركاتك بالوقت والتاريخ والموقع وتظهر للإدارة.'
                      : 'Do not close the site or app before pressing “Arrived and started maintenance”. Your movements are saved with the date, time, and location for management.'}
                  </span>
                  <small>
                    <bdi dir="ltr">{trip.reference}</bdi>
                    {' · '}
                    {driving.tripId === trip.id
                      ? driving.error
                        ? ar
                          ? 'التتبع متأثر؛ ستتم إعادة المحاولة تلقائياً'
                          : 'Tracking interrupted; retrying automatically'
                        : ar
                          ? 'موقعك يُشارك ويُحفظ مباشرة'
                          : 'Sharing and saving your live location'
                      : ar
                        ? 'جارٍ استئناف التتبع…'
                        : 'Resuming tracking…'}
                    {driving.pending > 0
                      ? ar
                        ? ` · بانتظار الإرسال: ${driving.pending}`
                        : ` · Waiting to send: ${driving.pending}`
                      : ''}
                  </small>
                </div>
                <div className="mw-inline">
                  <button
                    type="button"
                    className="mw-btn mw-btn--primary"
                    onClick={() => void openTrip(trip.id, trip.tripId)}
                  >
                    {ar ? 'عرض الخريطة' : 'View map'}
                  </button>
                  {urgent ? (
                    <button
                      type="button"
                      className="mw-btn"
                      onClick={() => acknowledge(trip.tripId)}
                    >
                      {ar ? 'فهمت، سأبقي الموقع مفتوحاً' : 'Understood, I’ll keep it open'}
                    </button>
                  ) : null}
                </div>
              </aside>
            ) : null}

            {customerTrips.map((trip) => {
              const urgent = !acknowledged.includes(trip.tripId);
              if (!urgent && openReports.includes(trip.id)) return null;
              return (
                <aside
                  className={`mw-trip-alert mw-trip-alert--customer${urgent ? ' is-urgent' : ''}`}
                  key={trip.tripId}
                  dir={ar ? 'rtl' : 'ltr'}
                  role={urgent ? 'alert' : 'status'}
                >
                  <div>
                    <strong>
                      {ar ? 'تنبيه: الفني في طريقه إليك' : 'Alert: the technician is on the way'}
                    </strong>
                    <span>
                      {trip.technicianName
                        ? ar
                          ? `بدأ الفني ${trip.technicianName} التوجه إليك الساعة ${alertTime(trip.startedAt, true)}.`
                          : `${trip.technicianName} started driving to you at ${alertTime(trip.startedAt, false)}.`
                        : ar
                          ? 'بدأ الفني التوجه إلى موقع الصيانة.'
                          : 'The technician has started driving to the maintenance location.'}
                      {urgent
                        ? ar
                          ? ' يمكنك متابعة موقعه مباشرة على الخريطة.'
                          : ' You can follow their live location on the map.'
                        : ''}
                    </span>
                    <small>
                      <bdi dir="ltr">{trip.reference}</bdi>
                    </small>
                  </div>
                  <div className="mw-inline">
                    <button
                      type="button"
                      className="mw-btn mw-btn--primary"
                      onClick={() => void openTrip(trip.id, trip.tripId)}
                    >
                      {ar ? 'تتبع الفني مباشرة' : 'Track technician live'}
                    </button>
                    {urgent ? (
                      <button
                        type="button"
                        className="mw-btn"
                        onClick={() => acknowledge(trip.tripId)}
                      >
                        {ar ? 'حسناً' : 'Got it'}
                      </button>
                    ) : null}
                    {urgent && notificationPermission === 'default' ? (
                      <button
                        type="button"
                        className="mw-btn"
                        onClick={() => {
                          void Notification.requestPermission()
                            .then(setNotificationPermission)
                            .catch(() => undefined);
                        }}
                      >
                        {ar ? 'تفعيل إشعارات المتصفح' : 'Enable browser notifications'}
                      </button>
                    ) : null}
                  </div>
                </aside>
              );
            })}

            {observed.slice(0, 3).map((entry) => {
              const unseen = !acknowledged.includes(entry.tripId);
              return (
                <aside
                  key={entry.tripId}
                  className={`mw-trip-alert mw-trip-alert--customer${unseen ? ' is-urgent' : ''}`}
                  dir={ar ? 'rtl' : 'ltr'}
                  role="status"
                >
                  <div>
                    <strong>
                      {ar
                        ? 'الفني في الطريق — تتبع مباشر'
                        : 'Technician on the way — live tracking'}
                    </strong>
                    <span>
                      {entry.technicianName || (ar ? 'الفني' : 'Technician')}
                      {' · '}
                      <bdi dir="ltr">{entry.reference}</bdi>
                      {' · '}
                      {alertTime(entry.startedAt, ar)}
                    </span>
                  </div>
                  <div className="mw-inline">
                    <button
                      type="button"
                      className="mw-btn mw-btn--primary"
                      onClick={() => void openTrip(entry.id, entry.tripId)}
                    >
                      {ar ? 'تتبع الفني مباشرة' : 'Track technician live'}
                    </button>
                    {unseen ? (
                      <button
                        type="button"
                        className="mw-btn"
                        onClick={() => acknowledge(entry.tripId)}
                      >
                        {ar ? 'حسناً' : 'Got it'}
                      </button>
                    ) : null}
                  </div>
                </aside>
              );
            })}
            {observed.length > 3 ? (
              <aside className="mw-trip-alert mw-trip-alert--customer" dir={ar ? 'rtl' : 'ltr'}>
                <span>
                  {ar
                    ? `رحلات أخرى جارية: ${observed.length - 3}. يمكنك متابعتها من صفحة الصيانة.`
                    : `Other ongoing trips: ${observed.length - 3}. Follow them on the maintenance page.`}
                </span>
              </aside>
            ) : null}
          </div>
        </MaintenanceTopLayer>
      ) : null}
      {dialog}
    </>
  );
}
