'use client';

import { useEffect, useMemo, useState } from 'react';
import { LiveMap } from '@/components/maintenance-tracking';
import { tabBoundAuthHeaders } from '@/lib/identity/window-session';
import {
  MAINTENANCE_MOVEMENT_LABELS,
  MAINTENANCE_TRACKING_EVENT,
  movementDate,
  type MaintenanceMovement,
  type MaintenanceMovementLog,
  type MaintenanceTracking,
} from '@/lib/maintenance-tracking-shared';

export function MaintenanceMovementLogPanel({
  id,
  ar,
  stage,
}: {
  id: string;
  ar: boolean;
  stage: string;
}) {
  const [data, setData] = useState<MaintenanceMovementLog | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [selected, setSelected] = useState<MaintenanceMovement | null>(null);
  const t = (a: string, e: string) => (ar ? a : e);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading || controller.signal.aborted) return;
      loading = true;
      try {
        const response = await fetch(
          `/api/owner/maintenance-workflow/${encodeURIComponent(id)}/movements?page=${page}`,
          {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: tabBoundAuthHeaders({ accept: 'application/json' }),
            signal: controller.signal,
          },
        );
        if (!response.ok) throw new Error('load_failed');
        const result = (await response.json()) as MaintenanceMovementLog;
        if (!controller.signal.aborted) {
          setData((current) =>
            current && JSON.stringify(current) === JSON.stringify(result) ? current : result,
          );
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        loading = false;
      }
    };
    void load();
    const timer =
      stage === 'en_route'
        ? window.setInterval(() => {
            if (document.visibilityState === 'visible') void load();
          }, 8_000)
        : null;
    const refresh = () => void load();
    window.addEventListener(MAINTENANCE_TRACKING_EVENT, refresh);
    return () => {
      controller.abort();
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener(MAINTENANCE_TRACKING_EVENT, refresh);
    };
  }, [id, page, stage]);

  const mapData = useMemo<MaintenanceTracking | null>(() => {
    if (!data) return null;
    const points = data.route.filter(
      (entry) => entry.latitude !== null && entry.longitude !== null,
    );
    const last = points[points.length - 1];
    return {
      id,
      stage: 'en_route',
      destination: data.destination,
      serverTime: new Date().toISOString(),
      trip: last
        ? {
            id: 'history',
            technicianId: last.technicianId,
            startedAt: points[0]!.at,
            position: {
              latitude: last.latitude!,
              longitude: last.longitude!,
              accuracy: last.accuracy ?? 0,
              heading: null,
              updatedAt: last.at,
            },
            trail: points.map((entry) => ({
              latitude: entry.latitude!,
              longitude: entry.longitude!,
            })),
          }
        : null,
    };
  }, [data, id]);

  const selectedPoint = useMemo(
    () =>
      selected && selected.latitude !== null && selected.longitude !== null
        ? { latitude: selected.latitude, longitude: selected.longitude }
        : null,
    [selected],
  );

  if (!data)
    return (
      <p className={error ? 'mw-warning' : 'mw-muted'} role="status">
        {error
          ? t('تعذّر تحميل سجل تحركات الفني.', 'The technician movement log could not be loaded.')
          : t('جارٍ تحميل سجل تحركات الفني…', 'Loading technician movement log…')}
      </p>
    );

  const trips = [...new Set(data.route.map((entry) => entry.tripId))];
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const stale =
    data.active &&
    data.lastContactAt &&
    Date.now() - new Date(data.lastContactAt).getTime() > 60_000;
  const interrupted =
    data.active &&
    (stale ||
      data.connection === 'closed' ||
      data.connection === 'offline' ||
      data.connection === 'unavailable');

  return (
    <section className="mw-movements" aria-label={t('سجل تحركات الفني', 'Technician movement log')}>
      <div className="mw-inline mw-between">
        <h3>
          {t('سجل تحركات الفني', 'Technician movement log')} ({data.total})
        </h3>
        <small className="mw-muted">
          {t('للإدارة فقط · التوقيت حسب سلطنة عُمان', 'Management only · Oman time')}
        </small>
      </div>
      {interrupted ? (
        <p className="mw-warning" role="status">
          {t(
            'انقطع التتبع مؤقتاً. آخر اتصال: ',
            'Tracking is temporarily interrupted. Last contact: ',
          )}
          {data.lastContactAt ? movementDate(data.lastContactAt, ar) : '—'}
          {t(
            '. يُستأنف التسجيل تلقائياً عند عودة الفني إلى الموقع.',
            '. Recording resumes automatically when the technician returns to the site.',
          )}
        </p>
      ) : null}
      {error ? (
        <p className="mw-warning">
          {t('تعذّر تحديث السجل. ستتم إعادة المحاولة.', 'The log could not be updated. It will retry.')}
        </p>
      ) : null}
      {!data.entries.length ? (
        <p className="mw-muted">
          {t('لا توجد تحركات مسجّلة لهذا البلاغ.', 'No movements have been recorded for this report.')}
        </p>
      ) : (
        <div className="mw-movements__grid">
          <div className="mw-movements__table">
            <table>
              <thead>
                <tr>
                  <th>{t('التاريخ والوقت', 'Date and time')}</th>
                  <th>{t('الحالة', 'Status')}</th>
                  <th>{t('الموقع', 'Location')}</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => {
                  const tripNumber = trips.indexOf(entry.tripId) + 1;
                  const interruptedEntry = ['closed', 'offline', 'unavailable', 'hidden'].includes(
                    entry.kind,
                  );
                  return (
                    <tr
                      key={entry.id}
                      className={selected?.id === entry.id ? 'is-selected' : undefined}
                    >
                      <td>
                        <span>{movementDate(entry.at, ar, 'date')}</span>
                        <strong>{movementDate(entry.at, ar, 'time')}</strong>
                      </td>
                      <td>
                        <span className={interruptedEntry ? 'mw-movement-interrupted' : undefined}>
                          {MAINTENANCE_MOVEMENT_LABELS[entry.kind][ar ? 'ar' : 'en']}
                        </span>
                        <small>
                          {entry.technicianName ?? ''}
                          {trips.length > 1 && tripNumber > 0
                            ? ` · ${t('الرحلة', 'Trip')} ${tripNumber}`
                            : ''}
                        </small>
                        {entry.gapSeconds && entry.gapSeconds >= 60 ? (
                          <small>
                            {t(
                              `مدة الانقطاع: ${Math.round(entry.gapSeconds / 60)} د`,
                              `Interruption: ${Math.round(entry.gapSeconds / 60)} min`,
                            )}
                          </small>
                        ) : null}
                        {entry.delayed ? (
                          <small>
                            {t('وصل لاحقاً: ', 'Received later: ')}
                            {movementDate(entry.receivedAt, ar)}
                          </small>
                        ) : null}
                      </td>
                      <td>
                        {entry.latitude !== null && entry.longitude !== null ? (
                          <>
                            <button
                              type="button"
                              className="mw-link"
                              onClick={() => setSelected(entry)}
                            >
                              <bdi dir="ltr">
                                {entry.latitude.toFixed(5)}, {entry.longitude.toFixed(5)}
                              </bdi>
                            </button>
                            <small>
                              {entry.lastKnown ? t('آخر موقع معروف · ', 'Last known location · ') : ''}
                              {entry.accuracy !== null
                                ? `${t('الدقة', 'Accuracy')} ${Math.round(entry.accuracy)} ${t('م', 'm')} · `
                                : ''}
                              <a
                                href={`https://www.google.com/maps?q=${entry.latitude},${entry.longitude}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {t('فتح الموقع', 'Open location')}
                              </a>
                            </small>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mw-movements__map">
            {mapData ? (
              <LiveMap data={mapData} ar={ar} selected={selectedPoint} history={data.route} />
            ) : null}
          </div>
        </div>
      )}
      {pages > 1 ? (
        <div className="mw-inline mw-between">
          <button
            type="button"
            className="mw-btn"
            disabled={page <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            {t('الأحدث', 'Newer')}
          </button>
          <small>
            {data.page} / {pages}
          </small>
          <button
            type="button"
            className="mw-btn"
            disabled={page >= pages}
            onClick={() => setPage((current) => current + 1)}
          >
            {t('الأقدم', 'Older')}
          </button>
        </div>
      ) : null}
    </section>
  );
}
