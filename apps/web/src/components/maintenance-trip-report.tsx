'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { tabBoundAuthHeaders } from '@/lib/identity/window-session';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { movementDate, type MaintenancePoint } from '@/lib/maintenance-tracking-shared';
import {
  reportDistance,
  reportDuration,
  type MaintenanceTripReport,
  type MaintenanceTripReportTrip,
  type TechnicianTripReports,
} from '@/lib/maintenance-trip-report-shared';
import type { MaintenanceList } from '@/lib/maintenance-workflow-shared';
import { requestSubjectForLocale } from '@/components/request-description-translation';
import '@/app/maintenance-workflow.css';

const MaintenanceWorkflowDetail = dynamic(
  () => import('@/components/maintenance-workflow-detail').then((m) => m.MaintenanceWorkflowDetail),
  { ssr: false },
);

const API = '/api/owner/maintenance-workflow';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: tabBoundAuthHeaders({ accept: 'application/json' }),
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as T;
}

function useReportData<T>(url: string) {
  const [state, setState] = useState<{ url: string; data: T | null; error: string | null }>({
    url,
    data: null,
    error: null,
  });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    let again = false;
    const load = async () => {
      if (controller.signal.aborted) return;
      if (loading) {
        again = true;
        return;
      }
      loading = true;
      try {
        const data = await getJson<T>(url, controller.signal);
        if (!controller.signal.aborted) setState({ url, data, error: null });
      } catch (error) {
        if (!controller.signal.aborted)
          setState((current) => ({
            url,
            data: current.url === url ? current.data : null,
            error: error instanceof Error ? error.message : 'load_failed',
          }));
      } finally {
        loading = false;
        if (again && !controller.signal.aborted) {
          again = false;
          void load();
        }
      }
    };
    void load();
    const refresh = () => void load();
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    return () => {
      controller.abort();
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
    };
  }, [url, retry]);
  return {
    data: state.url === url ? state.data : null,
    error: state.url === url ? state.error : null,
    retry: () => setRetry((value) => value + 1),
  };
}

function comparisonLabel(trip: MaintenanceTripReportTrip, ar: boolean) {
  switch (trip.comparison) {
    case 'early':
      return ar
        ? `أسرع من الخريطة بـ ${reportDuration(trip.differenceSeconds, true)}`
        : `${reportDuration(trip.differenceSeconds, false)} faster than map`;
    case 'late':
      return ar
        ? `أبطأ من الخريطة بـ ${reportDuration(trip.differenceSeconds, true)}`
        : `${reportDuration(trip.differenceSeconds, false)} slower than map`;
    case 'on_time':
      return ar ? 'مطابق لتقدير الخريطة' : 'Matches map estimate';
    default:
      return ar ? 'المقارنة غير متاحة' : 'Comparison unavailable';
  }
}

function Location({ point, ar }: { point: MaintenancePoint | null; ar: boolean }) {
  if (!point) return <>—</>;
  return (
    <a
      href={`https://www.google.com/maps?q=${point.latitude},${point.longitude}`}
      target="_blank"
      rel="noreferrer"
      title={ar ? 'فتح الموقع على الخريطة' : 'Open location on map'}
    >
      <bdi dir="ltr">
        {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
      </bdi>
    </a>
  );
}

function Facts({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="mw-trip-report__facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function MaintenanceTripReportView({
  report,
  ar,
}: {
  report: MaintenanceTripReport;
  ar: boolean;
}) {
  const t = (a: string, e: string) => (ar ? a : e);
  const d = (seconds: number | null | undefined) => reportDuration(seconds, ar);
  const date = (value: string | null) => (value ? movementDate(value, ar) : '—');
  const [tripIndex, setTripIndex] = useState(Math.max(0, report.trips.length - 1));
  const content = useRef<HTMLDivElement>(null);
  const trip = report.trips[Math.min(tripIndex, report.trips.length - 1)];
  const summary = ar ? report.summaryAr : report.summaryEn;

  function download() {
    const lines = [
      `${t('تقرير رحلة الفني', 'Technician trip report')} — ${report.reference}`,
      `${t('الفني', 'Technician')}: ${report.technicianName ?? '—'}`,
      `${t('إغلاق البلاغ', 'Report closed')}: ${date(report.closedAt)}`,
      ...summary,
    ];
    const details = report.trips
      .map((entry, index) => {
        const stops = entry.stops
          .map(
            (stop, i) =>
              `<li>${escapeHtml(
                `${t('التوقف', 'Stop')} ${i + 1}: ${date(stop.startedAt)} — ${date(stop.endedAt)} (${d(stop.durationSeconds)}) — ${stop.latitude.toFixed(5)}, ${stop.longitude.toFixed(5)}`,
              )}</li>`,
          )
          .join('');
        const gaps = entry.interruptions
          .map(
            (gap) =>
              `<li>${escapeHtml(
                `${t('انقطاع التتبع', 'Tracking interruption')}: ${date(gap.startedAt)} — ${date(gap.endedAt)} (${d(gap.durationSeconds)})`,
              )}</li>`,
          )
          .join('');
        return `<h2>${escapeHtml(`${t('الرحلة', 'Trip')} ${index + 1} — ${entry.technicianName ?? ''}`)}</h2><ul>${stops}${gaps}</ul>`;
      })
      .join('');
    const html = `<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${escapeHtml(lines[0]!)}</title><style>body{font-family:Arial,sans-serif;max-width:800px;margin:32px auto;padding:0 16px;line-height:1.7;color:#1f2933}h1{font-size:22px}h2{font-size:17px}</style></head><body><h1>${escapeHtml(lines[0]!)}</h1>${lines
      .slice(1)
      .map((line) => `<p>${escapeHtml(line)}</p>`)
      .join('')}${details}</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `trip-report-${report.reference}-${report.cycle}.html`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="mw-trip-report" ref={content}>
      <div className="mw-inline mw-between">
        <h3>
          {t('تقرير رحلة الفني', 'Technician trip report')} —{' '}
          <bdi dir="ltr">{report.reference}</bdi>
        </h3>
        <div className="mw-inline">
          <small className="mw-muted">
            {t('محفوظ عند إغلاق البلاغ', 'Saved when the report closed')} · {date(report.closedAt)}
          </small>
          <button type="button" className="mw-btn" onClick={download}>
            {t('تنزيل التقرير', 'Download report')}
          </button>
        </div>
      </div>
      {report.trips.length > 1 ? (
        <nav className="mw-tabs" aria-label={t('رحلات البلاغ', 'Report trips')}>
          {report.trips.map((entry, index) => (
            <button
              type="button"
              key={entry.id}
              className={entry.id === trip?.id ? 'is-active' : ''}
              aria-pressed={entry.id === trip?.id}
              onClick={() => setTripIndex(index)}
            >
              {t('الرحلة', 'Trip')} {index + 1} · {entry.technicianName ?? ''}
            </button>
          ))}
        </nav>
      ) : null}
      {trip ? (
        <>
          <div className="mw-trip-report__metrics">
            <div>
              <span>{t('المدة الفعلية', 'Actual duration')}</span>
              <strong>{d(trip.durationSeconds)}</strong>
            </div>
            <div>
              <span>{t('الوقت المتوقع على الخريطة', 'Estimated map time')}</span>
              <strong>{d(trip.estimate?.durationSeconds)}</strong>
            </div>
            <div className={`is-${trip.comparison}`}>
              <span>{t('المقارنة', 'Comparison')}</span>
              <strong>{comparisonLabel(trip, ar)}</strong>
            </div>
            <div>
              <span>{t('عدد التوقفات', 'Number of stops')}</span>
              <strong>
                {trip.stops.length}
                {trip.stops.length ? ` · ${d(trip.stoppedSeconds)}` : ''}
              </strong>
            </div>
          </div>
          <div className="mw-trip-report__grid">
            <section>
              <Facts
                rows={[
                  [t('الفني', 'Technician'), trip.technicianName ?? '—'],
                  [t('بداية الرحلة', 'Trip started'), date(trip.startedAt)],
                  [
                    trip.arrived
                      ? t('الوصول', 'Arrived')
                      : t('نهاية الرحلة دون وصول', 'Ended without arrival'),
                    date(trip.endedAt),
                  ],
                  [t('موقع البداية', 'Starting location'), <Location point={trip.start} ar={ar} />],
                  [
                    t('آخر موقع مسجّل', 'Last recorded location'),
                    <Location point={trip.end} ar={ar} />,
                  ],
                  [
                    t('العقار', 'Property'),
                    report.destinationAddress || <Location point={report.destination} ar={ar} />,
                  ],
                  [
                    t('المسافة المسجّلة / الخريطة', 'Recorded / map distance'),
                    `${reportDistance(trip.distanceMeters, ar)} / ${reportDistance(trip.estimate?.distanceMeters, ar)}`,
                  ],
                  [
                    t('متوسط السرعة أثناء الحركة', 'Average moving speed'),
                    trip.averageSpeedKmh === null
                      ? '—'
                      : `${trip.averageSpeedKmh} ${t('كم/س', 'km/h')}`,
                  ],
                  [t('وقت الحركة', 'Moving time'), d(trip.movingSeconds)],
                  [t('وقت التوقف', 'Stopped time'), d(trip.stoppedSeconds)],
                  [t('وقت دون بيانات موقع', 'Time without location data'), d(trip.unknownSeconds)],
                  [
                    t(
                      'إغلاق الموقع / الخلفية / انقطاع الإنترنت',
                      'Site closed / background / offline',
                    ),
                    `${trip.closedCount} / ${trip.hiddenCount} / ${trip.offlineCount}`,
                  ],
                  [
                    t('نقاط الموقع / وصلت لاحقاً', 'Location points / received later'),
                    `${trip.pointCount} / ${trip.delayedCount}`,
                  ],
                  [t('موعد الصيانة', 'Maintenance appointment'), date(report.scheduledAt)],
                  [t('مدة تنفيذ الصيانة', 'Maintenance work duration'), d(report.workSeconds)],
                  [
                    t('مصدر تقدير الخريطة', 'Map estimate source'),
                    trip.estimate
                      ? `${trip.estimate.provider === 'google' ? 'Google Maps' : 'OpenStreetMap'} · ${date(trip.estimate.calculatedAt)}`
                      : '—',
                  ],
                ]}
              />
            </section>
            <section className="mw-trip-report__summary">
              <h4>{t('ملخص التقرير', 'Report summary')}</h4>
              {summary.map((line, index) => (
                <p key={index}>{line}</p>
              ))}
            </section>
          </div>
          {trip.stops.length || trip.interruptions.length ? (
            <div className="mw-movements__table mw-trip-report__stops">
              <table>
                <thead>
                  <tr>
                    <th>{t('الحدث', 'Event')}</th>
                    <th>{t('من', 'From')}</th>
                    <th>{t('إلى', 'To')}</th>
                    <th>{t('المدة', 'Duration')}</th>
                    <th>{t('الموقع', 'Location')}</th>
                  </tr>
                </thead>
                <tbody>
                  {trip.stops.map((stop, index) => (
                    <tr key={`stop-${index}`}>
                      <td>
                        {t('توقف', 'Stop')} {index + 1}
                      </td>
                      <td>{date(stop.startedAt)}</td>
                      <td>{date(stop.endedAt)}</td>
                      <td>{d(stop.durationSeconds)}</td>
                      <td>
                        <Location point={stop} ar={ar} />
                      </td>
                    </tr>
                  ))}
                  {trip.interruptions.map((gap, index) => (
                    <tr key={`gap-${index}`}>
                      <td className="mw-movement-interrupted">
                        {t('انقطاع بيانات الموقع', 'Location data interruption')}
                      </td>
                      <td>{date(gap.startedAt)}</td>
                      <td>{date(gap.endedAt)}</td>
                      <td>{d(gap.durationSeconds)}</td>
                      <td>—</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : (
        <div className="mw-trip-report__summary">
          {summary.map((line, index) => (
            <p key={index}>{line}</p>
          ))}
        </div>
      )}
      <small className="mw-muted">
        {t(
          'للإدارة فقط · توقيت عُمان · يُحسب التوقف عند البقاء في المكان نفسه دقيقة أو أكثر. تُعتبر المدة مطابقة إذا كان الفرق دقيقتين أو 10% من وقت الخريطة، أيهما أكبر.',
          'Management only · Oman time · A stop is recorded after remaining in one place for at least one minute. Duration matches when the difference is within two minutes or 10% of map time, whichever is greater.',
        )}
      </small>
    </div>
  );
}

function LoadState({ error, retry, ar }: { error: string | null; retry: () => void; ar: boolean }) {
  return (
    <p className={error ? 'mw-warning' : 'mw-muted'} role="status">
      {error
        ? ar
          ? 'تعذّر تحميل تقارير الرحلات.'
          : 'Trip reports could not be loaded.'
        : ar
          ? 'جارٍ تحميل تقارير الرحلات…'
          : 'Loading trip reports…'}{' '}
      {error ? (
        <button type="button" className="mw-link" onClick={retry}>
          {ar ? 'إعادة المحاولة' : 'Retry'}
        </button>
      ) : null}
    </p>
  );
}

export function MaintenanceTripReportsPanel({
  id,
  ar,
  stage,
}: {
  id: string;
  ar: boolean;
  stage: string;
}) {
  const { data, error, retry } = useReportData<{ reports: MaintenanceTripReport[] }>(
    `${API}/${encodeURIComponent(id)}/trip-reports?stage=${encodeURIComponent(stage)}`,
  );
  const [selected, setSelected] = useState<string | null>(null);
  if (!data) return <LoadState error={error} retry={retry} ar={ar} />;
  if (!data.reports.length)
    return (
      <p className="mw-muted">
        {ar
          ? 'يكتب النظام تقرير الرحلة ويحفظه هنا عند إغلاق البلاغ.'
          : 'The system writes and saves the trip report here when the maintenance report is closed.'}
      </p>
    );
  const report = data.reports.find((entry) => entry.id === selected) ?? data.reports[0]!;
  return (
    <div className="mw-trip-report">
      {data.reports.length > 1 ? (
        <label className="mw-inline">
          {ar ? 'تقارير البلاغ المحفوظة' : 'Saved reports'}
          <select value={report.id} onChange={(event) => setSelected(event.target.value)}>
            {data.reports.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {ar ? `المرة ${entry.cycle}` : `Cycle ${entry.cycle}`} —{' '}
                {movementDate(entry.closedAt, ar)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <MaintenanceTripReportView key={report.id} report={report} ar={ar} />
    </div>
  );
}

function ReportDialog({
  title,
  ar,
  onClose,
  children,
}: {
  title: string;
  ar: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="mw-dialog"
      dir={ar ? 'rtl' : 'ltr'}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header className="mw-dialog__head">
        <div>
          <h2>{title}</h2>
        </div>
        <button type="button" className="mw-btn" onClick={onClose}>
          {ar ? 'إغلاق النافذة' : 'Close window'}
        </button>
      </header>
      <div className="mw-dialog__body">{children}</div>
    </dialog>
  );
}

export function TechnicianTripReportsDialog({
  locale,
  initialTechnician = '',
  onClose,
}: {
  locale: 'ar' | 'en';
  initialTechnician?: string;
  onClose: () => void;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const [technician, setTechnician] = useState(initialTechnician);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ id: string; list: MaintenanceList } | null>(null);
  const [openError, setOpenError] = useState(false);
  const query = new URLSearchParams({ page: String(page) });
  if (technician) query.set('technician', technician);
  const { data, error, retry } = useReportData<TechnicianTripReports>(
    `${API}/trip-reports?${query.toString()}`,
  );
  const [technicians, setTechnicians] = useState<TechnicianTripReports['technicians']>([]);
  useEffect(() => {
    if (data) setTechnicians(data.technicians);
  }, [data]);

  async function openMaintenance(id: string) {
    try {
      const list = await getJson<MaintenanceList>(API);
      setOpenError(false);
      setOpened({ id, list });
    } catch {
      setOpenError(true);
    }
  }

  const person = technicians.find((entry) => entry.id === technician);
  const report = data?.reports.find((entry) => entry.id === selected);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <ReportDialog
      title={
        person
          ? `${t('صفحة الفني', 'Technician page')} — ${person.name}`
          : t('تقارير رحلات الفنيين', 'Technician trip reports')
      }
      ar={ar}
      onClose={onClose}
    >
      <div className="mw-trip-report">
        <div className="mw-inline mw-between">
          <label className="mw-inline">
            {t('الفني', 'Technician')}
            <select
              value={technician}
              onChange={(event) => {
                setTechnician(event.target.value);
                setPage(1);
                setSelected(null);
              }}
            >
              <option value="">{t('كل الفنيين', 'All technicians')}</option>
              {technicians.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          {data ? (
            <small className="mw-muted">
              {t('التقارير المحفوظة', 'Saved reports')}: {data.total}
            </small>
          ) : null}
        </div>
        {openError ? (
          <p className="mw-warning">
            {t('تعذّر فتح البلاغ.', 'The maintenance report could not be opened.')}
          </p>
        ) : null}
        {!data ? <LoadState error={error} retry={retry} ar={ar} /> : null}
        {data?.active.map((trip) => (
          <div className="mw-customer-notice" key={trip.tripId}>
            <div>
              <strong>
                {t('في الطريق الآن', 'On the way now')} —{' '}
                {trip.technicianName ?? t('الفني', 'Technician')}
              </strong>
              <span>
                <bdi dir="ltr">{trip.reference}</bdi> · {movementDate(trip.startedAt, ar)}
              </span>
            </div>
            <button
              type="button"
              className="mw-btn mw-btn--primary"
              onClick={() => void openMaintenance(trip.id)}
            >
              {t('تتبع الفني مباشرة', 'Track technician live')}
            </button>
          </div>
        ))}
        {data && report ? (
          <>
            <div className="mw-inline">
              <button type="button" className="mw-btn" onClick={() => setSelected(null)}>
                {t('العودة إلى قائمة التقارير', 'Back to report list')}
              </button>
              <button
                type="button"
                className="mw-btn"
                onClick={() => void openMaintenance(report.requestId)}
              >
                {t('فتح البلاغ', 'Open maintenance report')}
              </button>
            </div>
            <MaintenanceTripReportView key={report.id} report={report} ar={ar} />
          </>
        ) : data ? (
          data.reports.length ? (
            <div className="mw-movements__table">
              <table>
                <thead>
                  <tr>
                    <th>{t('البلاغ', 'Maintenance report')}</th>
                    <th>{t('الفني', 'Technician')}</th>
                    <th>{t('تاريخ الإغلاق', 'Closed')}</th>
                    <th>{t('المدة الفعلية', 'Actual duration')}</th>
                    <th>{t('وقت الخريطة', 'Map time')}</th>
                    <th>{t('المقارنة', 'Comparison')}</th>
                    <th>{t('التوقفات', 'Stops')}</th>
                    <th>{t('الإجراءات', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.reports.map((entry) => {
                    const own = technician
                      ? entry.trips.filter((trip) => trip.technicianId === technician)
                      : entry.trips;
                    const last = own[own.length - 1];
                    return (
                      <tr key={entry.id}>
                        <td>
                          <bdi dir="ltr">{entry.reference}</bdi>
                          <small>{requestSubjectForLocale(entry.subject, ar)}</small>
                        </td>
                        <td>{last?.technicianName ?? entry.technicianName ?? '—'}</td>
                        <td>{movementDate(entry.closedAt, ar)}</td>
                        <td>
                          {own.length
                            ? reportDuration(
                                own.reduce((sum, trip) => sum + trip.durationSeconds, 0),
                                ar,
                              )
                            : '—'}
                        </td>
                        <td>
                          {own.length && own.every((trip) => trip.estimate)
                            ? reportDuration(
                                own.reduce(
                                  (sum, trip) => sum + (trip.estimate?.durationSeconds ?? 0),
                                  0,
                                ),
                                ar,
                              )
                            : '—'}
                        </td>
                        <td>
                          {last
                            ? comparisonLabel(last, ar)
                            : t('دون رحلة مسجّلة', 'No recorded trip')}
                        </td>
                        <td>
                          {own.length ? own.reduce((sum, trip) => sum + trip.stops.length, 0) : '—'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="mw-link"
                            onClick={() => setSelected(entry.id)}
                          >
                            {t('عرض التقرير', 'View report')}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mw-empty">
              {t(
                'لا توجد تقارير رحلات محفوظة بعد. يُحفظ التقرير تلقائياً عند إغلاق بلاغ الصيانة.',
                'No trip reports have been saved yet. A report is saved automatically when a maintenance report is closed.',
              )}
            </p>
          )
        ) : null}
        {data && !report && pages > 1 ? (
          <div className="mw-inline mw-between">
            <button
              type="button"
              className="mw-btn"
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              {t('السابق', 'Previous')}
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
              {t('التالي', 'Next')}
            </button>
          </div>
        ) : null}
      </div>
      {opened ? (
        <MaintenanceWorkflowDetail
          id={opened.id}
          locale={locale}
          side="staff"
          people={opened.list.people}
          access={opened.list.access}
          userId={opened.list.userId}
          onClose={() => setOpened(null)}
        />
      ) : null}
    </ReportDialog>
  );
}

export function TeamTechnicianReportsButton({ userId, ar }: { userId: string; ar: boolean }) {
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void teamReportIndex()
      .then((ids) => {
        if (!cancelled) setAvailable(ids.has(userId));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);
  if (!available) return null;
  return (
    <>
      <button type="button" className="ops-action" onClick={() => setOpen(true)}>
        {ar ? 'تقارير رحلات الفني' : 'Technician trip reports'}
      </button>
      {open ? (
        <TechnicianTripReportsDialog
          locale={ar ? 'ar' : 'en'}
          initialTechnician={userId}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

let teamIndex: { at: number; promise: Promise<Set<string>> } | null = null;
function teamReportIndex(): Promise<Set<string>> {
  if (teamIndex && Date.now() - teamIndex.at < 10_000) return teamIndex.promise;
  const promise = getJson<TechnicianTripReports>(`${API}/trip-reports`).then(
    (data) => new Set(data.technicians.map((person) => person.id)),
  );
  teamIndex = { at: Date.now(), promise };
  return promise;
}
