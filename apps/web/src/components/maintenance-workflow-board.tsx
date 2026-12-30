'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';

const TechnicianTripReportsDialog = dynamic(
  () =>
    import('@/components/maintenance-trip-report').then((m) => m.TechnicianTripReportsDialog),
  { ssr: false },
);
import { Link } from '@/i18n/navigation';
import {
  MaintenanceBadge,
  MaintenanceDialog,
  MaintenanceWorkflowDetail,
  PhotoPicker,
  errorMessage,
  maintenanceApi,
  maintenanceFetch,
  maintenancePost,
} from '@/components/maintenance-workflow-detail';
import { requestSubjectForLocale } from '@/components/request-description-translation';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { GUIDE_CATEGORIES, guideCategoryLabel } from '@/lib/tenant-request-guide';
import {
  MAINTENANCE_PRIORITIES,
  isMaintenanceClosed,
  maintenanceDate,
  maintenanceLocalParts,
  maintenanceLocation,
  maintenanceNeedsAction,
  type MaintenanceItem,
  type MaintenanceList,
} from '@/lib/maintenance-workflow-shared';
import '@/app/maintenance-workflow.css';

type Filter =
  | 'active'
  | 'new'
  | 'scheduled'
  | 'progress'
  | 'closed'
  | 'pending'
  | 'all'
  | 'legacy';

const PRIORITY_ORDER = { urgent: 0, high: 1, normal: 2, low: 3 };

function matches(item: MaintenanceItem, filter: Filter): boolean {
  switch (filter) {
    case 'active':
      return !isMaintenanceClosed(item.stage) && item.stage !== 'pending_admin';
    case 'new':
      return maintenanceNeedsAction(item.stage);
    case 'scheduled':
      return item.stage === 'scheduled' || item.stage === 'received';
    case 'progress':
      return item.stage === 'en_route' || item.stage === 'in_progress' || item.stage === 'on_hold';
    case 'closed':
      return isMaintenanceClosed(item.stage);
    case 'pending':
      return item.stage === 'pending_admin';
    case 'all':
      return true;
    default:
      return false;
  }
}

export function MaintenanceWorkflowBoard({
  locale,
  active,
  onLegacy,
}: {
  locale: 'ar' | 'en';
  active: boolean;
  onLegacy?: () => void;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const [data, setData] = useState<MaintenanceList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('active');
  const [view, setView] = useState<'list' | 'schedule'>('list');
  const [search, setSearch] = useState('');
  const [property, setProperty] = useState('');
  const [priority, setPriority] = useState('');
  const [assignee, setAssignee] = useState('');
  const [source, setSource] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState(0);
  const [importing, setImporting] = useState<string | null>(null);
  const [technicianReports, setTechnicianReports] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await maintenanceFetch<MaintenanceList>(maintenanceApi('staff')));
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught, ar));
    }
  }, [ar]);

  useEffect(() => {
    if (!active) return;
    const sync = () => {
      const focus = new URLSearchParams(window.location.search).get('focus');
      if (focus && /^[0-9a-f-]{36}$/i.test(focus)) setSelected(focus);
    };
    sync();
    void load();
    const refresh = () => void load();
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    window.addEventListener('bhd-r-ops-refresh', refresh);
    window.addEventListener('popstate', sync);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
      window.removeEventListener('bhd-r-ops-refresh', refresh);
      window.removeEventListener('popstate', sync);
      window.clearInterval(timer);
    };
  }, [active, load]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((item) => {
        if (view === 'schedule') {
          if (!item.flow.scheduledAt || isMaintenanceClosed(item.stage)) return false;
        } else if (!matches(item, filter)) return false;
        if (property && item.propertyId !== property) return false;
        if (priority && item.priority !== priority) return false;
        if (source && item.source !== source) return false;
        if (assignee === 'none' && item.flow.assigneeId) return false;
        if (assignee && assignee !== 'none' && item.flow.assigneeId !== assignee) return false;
        if (!q) return true;
        return [
          item.reference,
          item.subject,
          item.description,
          item.customerName,
          item.propertyAr,
          item.propertyEn,
          item.unitAr,
          item.unitEn,
          item.flow.assigneeName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (view === 'schedule')
          return (a.flow.scheduledAt ?? '').localeCompare(b.flow.scheduledAt ?? '');
        const rank = (item: MaintenanceItem) =>
          maintenanceNeedsAction(item.stage) ? 0 : isMaintenanceClosed(item.stage) ? 2 : 1;
        return (
          rank(a) - rank(b) ||
          PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
          b.createdAt.localeCompare(a.createdAt)
        );
      });
  }, [items, filter, view, search, property, priority, assignee, source]);

  useEffect(() => {
    setPage(0);
  }, [filter, view, search, property, priority, assignee, source]);

  const pageSize = 20;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice(Math.min(page, pages - 1) * pageSize, (Math.min(page, pages - 1) + 1) * pageSize);
  const count = (f: Filter) => items.filter((item) => matches(item, f)).length;
  const now = Date.now();
  const today = maintenanceLocalParts(new Date().toISOString()).date;
  const ratings = items.flatMap((item) => item.flow.ratings);
  const average = ratings.length
    ? (ratings.reduce((sum, r) => sum + r.score, 0) / ratings.length).toFixed(1)
    : null;

  function closeDetail() {
    setSelected(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('focus')) {
      url.searchParams.delete('focus');
      window.history.replaceState(window.history.state, '', url.toString());
    }
  }

  function choose(next: Filter) {
    setFilter(next);
    setView('list');
  }

  async function importLegacy(id: string) {
    setImporting(id);
    try {
      const result = await maintenancePost(maintenanceApi('staff'), { legacyTicketId: id });
      await load();
      setSelected(result.id);
    } catch (caught) {
      setError(errorMessage(caught, ar));
    } finally {
      setImporting(null);
    }
  }

  function nextAction(item: MaintenanceItem): string {
    if (!data?.access.work) return t('عرض', 'View');
    if (item.stage === 'pending_admin') return t('مراجعة', 'Review');
    if (item.awaitingCost) return t('تقييم التكلفة', 'Assess cost');
    if (item.awaitingPayment) return t('بانتظار السداد', 'Awaiting payment');
    if (maintenanceNeedsAction(item.stage)) return t('تحديد الموعد', 'Schedule');
    if (
      (item.stage === 'scheduled' ||
        item.stage === 'received' ||
        item.stage === 'en_route' ||
        item.stage === 'in_progress') &&
      item.flow.assigneeId === data?.userId
    )
      return item.stage === 'scheduled'
        ? t('استلام البلاغ', 'Receive')
        : t('متابعة التنفيذ', 'Continue work');
    return t('عرض', 'View');
  }

  function overdue(item: MaintenanceItem): boolean {
    return Boolean(
      item.flow.scheduledAt &&
        !isMaintenanceClosed(item.stage) &&
        item.stage !== 'in_progress' &&
        new Date(item.flow.scheduledAt).getTime() + item.flow.durationMinutes * 60_000 < now,
    );
  }

  const scheduleDays = useMemo(() => {
    const groups = new Map<string, MaintenanceItem[]>();
    for (const item of filtered) {
      const day = maintenanceLocalParts(item.flow.scheduledAt).date;
      groups.set(day, [...(groups.get(day) ?? []), item]);
    }
    return [...groups.entries()];
  }, [filtered]);

  return (
    <section className="mw" dir={ar ? 'rtl' : 'ltr'} aria-label={t('إدارة الصيانة', 'Maintenance management')}>
      <header className="mw-head">
        <div>
          <h1>{t('إدارة الصيانة', 'Maintenance management')}</h1>
          <p>
            {t(
              'متابعة بلاغات الصيانة من اعتماد الإدارة حتى إغلاق البلاغ وتقييم العميل.',
              'Track maintenance reports from management approval through closure and customer feedback.',
            )}
          </p>
        </div>
        <div className="mw-actions">
          <button type="button" className="mw-btn" onClick={() => void load()}>
            {t('تحديث', 'Refresh')}
          </button>
          {data?.access.admin ? (
            <button type="button" className="mw-btn" onClick={() => setTechnicianReports(true)}>
              {t('تقارير رحلات الفنيين', 'Technician trip reports')}
            </button>
          ) : null}
          {data?.access.create ? (
            <button type="button" className="mw-btn mw-btn--primary" onClick={() => setCreating(true)}>
              {t('＋ بلاغ صيانة جديد', '＋ New maintenance report')}
            </button>
          ) : null}
        </div>
      </header>

      {error ? (
        <p className="mw-error" role="alert">
          {error}{' '}
          <button type="button" className="mw-link" onClick={() => void load()}>
            {t('إعادة المحاولة', 'Retry')}
          </button>
        </p>
      ) : null}

      <div className="mw-stats">
        {(
          [
            ['new', t('جديدة — تحتاج إلى إجراء', 'New — action required')],
            ['scheduled', t('مجدولة', 'Scheduled')],
            ['progress', t('قيد التنفيذ أو معلّقة', 'In progress or on hold')],
            ['closed', t('مغلقة', 'Closed')],
          ] as const
        ).map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={`mw-stat mw-stat--${key}${filter === key && view === 'list' ? ' is-active' : ''}`}
            aria-pressed={filter === key && view === 'list'}
            onClick={() => choose(key)}
          >
            <span>{label}</span>
            <strong>{data ? count(key) : '—'}</strong>
          </button>
        ))}
        <div className="mw-stat">
          <span>{t('مواعيد اليوم', "Today's appointments")}</span>
          <strong>
            {data
              ? items.filter(
                  (item) =>
                    !isMaintenanceClosed(item.stage) &&
                    maintenanceLocalParts(item.flow.scheduledAt).date === today,
                ).length
              : '—'}
          </strong>
        </div>
        <div className="mw-stat">
          <span>{t('متوسط تقييم العملاء', 'Average customer rating')}</span>
          <strong>{average ? `${average} / 5` : '—'}</strong>
        </div>
      </div>

      {data && items.some((item) => item.stage === 'en_route') ? (
        <div className="mw-live-trips" aria-label={t('التتبع المباشر للفنيين', 'Live technician tracking')}>
          <strong>{t('التتبع المباشر للفنيين', 'Live technician tracking')}</strong>
          {items
            .filter((item) => item.stage === 'en_route')
            .map((item) => (
              <button
                type="button"
                key={item.id}
                className="mw-btn"
                onClick={() => setSelected(item.id)}
              >
                <i className="mw-legend-technician" />
                {item.flow.assigneeName || t('الفني', 'Technician')} ·{' '}
                <bdi dir="ltr">{item.reference}</bdi> · {t('عرض الخريطة', 'View map')}
              </button>
            ))}
        </div>
      ) : null}

      <div className="mw-toolbar">
        <nav className="mw-tabs" aria-label={t('تصفية البلاغات', 'Filter reports')}>
          {(
            [
              ['active', t('كل المفتوحة', 'All open')],
              ...(data?.access.admin
                ? [['pending', `${t('بانتظار اعتماد الإدارة', 'Awaiting management')} (${count('pending')})`]]
                : []),
              ['all', t('الكل', 'All')],
              ...(data?.legacy.length
                ? [['legacy', `${t('بلاغات سابقة', 'Previous reports')} (${data.legacy.length})`]]
                : []),
            ] as Array<[Filter, string]>
          ).map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={view === 'list' && filter === key ? 'is-active' : ''}
              aria-pressed={view === 'list' && filter === key}
              onClick={() => choose(key)}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="mw-actions">
          <button
            type="button"
            className={`mw-btn${view === 'list' ? ' is-active' : ''}`}
            aria-pressed={view === 'list'}
            onClick={() => setView('list')}
          >
            {t('قائمة البلاغات', 'Report list')}
          </button>
          <button
            type="button"
            className={`mw-btn${view === 'schedule' ? ' is-active' : ''}`}
            aria-pressed={view === 'schedule'}
            onClick={() => setView('schedule')}
          >
            {t('جدول المواعيد', 'Appointment schedule')}
          </button>
        </div>
      </div>

      {filter !== 'legacy' || view === 'schedule' ? (
        <div className="mw-filters">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('بحث بالمرجع أو المبنى أو العميل أو الفني…', 'Search reference, building, customer or technician…')}
            aria-label={t('بحث', 'Search')}
          />
          <select value={property} onChange={(e) => setProperty(e.target.value)} aria-label={t('المبنى', 'Building')}>
            <option value="">{t('كل المباني', 'All buildings')}</option>
            {data?.properties.map((p) => (
              <option key={p.id} value={p.id}>
                {ar ? p.nameAr || p.nameEn : p.nameEn || p.nameAr}
              </option>
            ))}
          </select>
          <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label={t('الأولوية', 'Priority')}>
            <option value="">{t('كل الأولويات', 'All priorities')}</option>
            {Object.entries(MAINTENANCE_PRIORITIES).map(([key, label]) => (
              <option key={key} value={key}>
                {ar ? label.ar : label.en}
              </option>
            ))}
          </select>
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label={t('الفني', 'Technician')}>
            <option value="">{t('كل الفنيين', 'All technicians')}</option>
            <option value="none">{t('غير مسندة', 'Unassigned')}</option>
            {data?.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === data.userId ? `${p.name} (${t('أنا', 'me')})` : p.name}
              </option>
            ))}
          </select>
          <select value={source} onChange={(e) => setSource(e.target.value)} aria-label={t('المصدر', 'Source')}>
            <option value="">{t('كل المصادر', 'All sources')}</option>
            <option value="tenant">{t('بلاغات العملاء', 'Customer reports')}</option>
            <option value="admin">{t('بلاغات الإدارة', 'Management reports')}</option>
          </select>
          {data?.access.work ? (
            <button
              type="button"
              className={`mw-btn${assignee === data.userId ? ' is-active' : ''}`}
              aria-pressed={assignee === data.userId}
              onClick={() => setAssignee(assignee === data.userId ? '' : data.userId)}
            >
              {t('المسندة إليّ', 'Assigned to me')}
            </button>
          ) : null}
        </div>
      ) : null}

      {!data && !error ? <p className="mw-empty">{t('جارٍ تحميل بلاغات الصيانة…', 'Loading maintenance reports…')}</p> : null}

      {data && filter === 'legacy' && view === 'list' ? (
        <div className="mw-table-wrap">
          <table className="mw-table">
            <thead>
              <tr>
                <th>{t('البلاغ', 'Report')}</th>
                <th>{t('الموقع', 'Location')}</th>
                <th>{t('التاريخ', 'Date')}</th>
                <th>{t('الحالة', 'Status')}</th>
                <th>{t('الإجراءات', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.legacy.map((legacy) => (
                <tr key={legacy.id}>
                  <td data-label={t('البلاغ', 'Report')}>{legacy.title}</td>
                  <td data-label={t('الموقع', 'Location')}>
                    {[legacy.propertyAr, legacy.unitAr].filter(Boolean).join(' · ')}
                  </td>
                  <td data-label={t('التاريخ', 'Date')}>{maintenanceDate(legacy.createdAt, ar)}</td>
                  <td data-label={t('الحالة', 'Status')}>
                    {(
                      {
                        open: t('مفتوح', 'Open'),
                        assigned: t('مسند', 'Assigned'),
                        in_progress: t('قيد التنفيذ', 'In progress'),
                        resolved: t('تم الحل', 'Resolved'),
                        closed: t('مغلق', 'Closed'),
                        cancelled: t('ملغى', 'Cancelled'),
                      } as Record<string, string>
                    )[legacy.status] ?? legacy.status}
                  </td>
                  <td data-label={t('الإجراءات', 'Actions')}>
                    {data.access.create && ['open', 'assigned', 'in_progress'].includes(legacy.status) ? (
                      <button
                        type="button"
                        className="mw-btn"
                        disabled={importing !== null}
                        onClick={() => void importLegacy(legacy.id)}
                      >
                        {t('نقل إلى نظام الصيانة', 'Move to maintenance workflow')}
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {data && view === 'list' && filter !== 'legacy' ? (
        <div className="mw-table-wrap">
          <table className="mw-table">
            <thead>
              <tr>
                <th>{t('البلاغ', 'Report')}</th>
                <th>{t('المبنى والوحدة', 'Building and unit')}</th>
                <th>{t('المصدر', 'Source')}</th>
                <th>{t('الأولوية', 'Priority')}</th>
                <th>{t('موعد الصيانة', 'Appointment')}</th>
                <th>{t('الفني المسؤول', 'Technician')}</th>
                <th>{t('الحالة', 'Status')}</th>
                <th>{t('الإجراءات', 'Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <tr key={item.id} className={maintenanceNeedsAction(item.stage) ? 'is-new' : ''}>
                  <td data-label={t('البلاغ', 'Report')}>
                    <button type="button" className="mw-subject" onClick={() => setSelected(item.id)}>
                      {requestSubjectForLocale(item.subject, ar)}
                    </button>
                    <small>
                      <bdi dir="ltr">{item.reference}</bdi>
                      {item.category
                        ? ` · ${guideCategoryLabel('maintenance', item.category, ar) ?? ''}`
                        : ''}
                    </small>
                  </td>
                  <td data-label={t('المبنى والوحدة', 'Building and unit')}>
                    <span>{(ar ? item.propertyAr || item.propertyEn : item.propertyEn || item.propertyAr) || '—'}</span>
                    <small>
                      {(ar ? item.unitAr || item.unitEn : item.unitEn || item.unitAr) ||
                        t('المبنى بالكامل', 'Entire building')}
                    </small>
                  </td>
                  <td data-label={t('المصدر', 'Source')}>
                    <span>{item.source === 'tenant' ? item.customerName || t('العميل', 'Customer') : t('الإدارة', 'Management')}</span>
                    <small>{maintenanceDate(item.createdAt, ar)}</small>
                  </td>
                  <td data-label={t('الأولوية', 'Priority')}>
                    <span className={`mw-priority mw-priority--${item.priority}`}>
                      {MAINTENANCE_PRIORITIES[item.priority][ar ? 'ar' : 'en']}
                    </span>
                  </td>
                  <td data-label={t('موعد الصيانة', 'Appointment')}>
                    {item.flow.scheduledAt ? maintenanceDate(item.flow.scheduledAt, ar) : '—'}
                    {overdue(item) ? <small className="mw-late">{t('تجاوز الموعد', 'Overdue')}</small> : null}
                  </td>
                  <td data-label={t('الفني المسؤول', 'Technician')}>
                    {item.flow.assigneeName || t('غير مسند', 'Unassigned')}
                  </td>
                  <td data-label={t('الحالة', 'Status')}>
                    <MaintenanceBadge stage={item.stage} ar={ar} />
                    {item.awaitingCost ? (
                      <small className="mw-late">{t('بانتظار تقييم التكلفة', 'Awaiting cost assessment')}</small>
                    ) : item.awaitingPayment ? (
                      <small className="mw-late">{t('بانتظار سداد العميل', 'Awaiting customer payment')}</small>
                    ) : null}
                  </td>
                  <td data-label={t('الإجراءات', 'Actions')}>
                    <button
                      type="button"
                      className={`mw-btn${maintenanceNeedsAction(item.stage) && data.access.work ? ' mw-btn--primary' : ''}`}
                      onClick={() => setSelected(item.id)}
                    >
                      {nextAction(item)}
                    </button>
                  </td>
                </tr>
              ))}
              {!visible.length ? (
                <tr className="mw-empty-row">
                  <td colSpan={8} className="mw-empty">
                    {t('لا توجد بلاغات صيانة مطابقة.', 'No matching maintenance reports.')}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {data && view === 'list' && filter !== 'legacy' && pages > 1 ? (
        <div className="mw-actions mw-pagination">
          <button type="button" className="mw-btn" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            {t('السابق', 'Previous')}
          </button>
          <span>
            {Math.min(page, pages - 1) + 1} / {pages}
          </span>
          <button
            type="button"
            className="mw-btn"
            disabled={page >= pages - 1}
            onClick={() => setPage((p) => p + 1)}
          >
            {t('التالي', 'Next')}
          </button>
        </div>
      ) : null}

      {data && view === 'schedule' ? (
        <div className="mw-schedule">
          {scheduleDays.length ? (
            scheduleDays.map(([day, dayItems]) => (
              <section key={day} className="mw-schedule__day">
                <h2>
                  <bdi dir="ltr">{day}</bdi>
                  {day === today ? ` · ${t('اليوم', 'Today')}` : ''}
                </h2>
                {dayItems.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className="mw-schedule__item"
                    onClick={() => setSelected(item.id)}
                  >
                    <strong dir="ltr">{maintenanceLocalParts(item.flow.scheduledAt).time}</strong>
                    <span>
                      <b>{requestSubjectForLocale(item.subject, ar)}</b>
                      <small>
                        {maintenanceLocation(item, ar)} · {item.flow.assigneeName}
                      </small>
                    </span>
                    <MaintenanceBadge stage={item.stage} ar={ar} />
                  </button>
                ))}
              </section>
            ))
          ) : (
            <p className="mw-empty">{t('لا توجد مواعيد صيانة مجدولة.', 'No scheduled maintenance appointments.')}</p>
          )}
        </div>
      ) : null}

      <footer className="mw-foot">
        <Link href="/owner/work-orders" prefetch={false}>
          {t('أوامر العمل', 'Work orders')}
        </Link>
        {onLegacy ? (
          <button type="button" className="mw-link" onClick={onLegacy}>
            {t('السجل السابق وإجراءات الوحدات الشاغرة', 'Previous records and vacant unit actions')}
          </button>
        ) : null}
      </footer>

      {selected && data ? (
        <MaintenanceWorkflowDetail
          key={selected}
          id={selected}
          locale={locale}
          side="staff"
          people={data.people}
          access={data.access}
          userId={data.userId}
          onClose={closeDetail}
          onChanged={() => void load()}
        />
      ) : null}
      {technicianReports && data?.access.admin ? (
        <TechnicianTripReportsDialog
          locale={locale}
          initialTechnician={assignee && assignee !== 'none' ? assignee : ''}
          onClose={() => setTechnicianReports(false)}
        />
      ) : null}
      {creating && data ? (
        <CreateMaintenance
          data={data}
          locale={locale}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            void load();
            setSelected(id);
          }}
        />
      ) : null}
    </section>
  );
}

function CreateMaintenance({
  data,
  locale,
  onClose,
  onCreated,
}: {
  data: MaintenanceList;
  locale: 'ar' | 'en';
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const [propertyId, setPropertyId] = useState('');
  const [scope, setScope] = useState<'building' | 'unit'>('building');
  const [unitId, setUnitId] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('other');
  const [priority, setPriority] = useState('normal');
  const [kind, setKind] = useState('corrective');
  const [linkTenant, setLinkTenant] = useState(true);
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submissionId] = useState(() => crypto.randomUUID());
  const units = data.units.filter((u) => u.propertyId === propertyId);
  const unit = units.find((u) => u.id === unitId);

  return (
    <MaintenanceDialog
      title={t('فتح بلاغ صيانة جديد', 'Open a new maintenance report')}
      subtitle={t('يُرسل البلاغ مباشرة إلى فريق الصيانة.', 'The report is sent directly to the maintenance team.')}
      ar={ar}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="mw-form mw-create"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setError(null);
          try {
            const result = await maintenancePost(maintenanceApi('staff'), {
              propertyId,
              unitId: scope === 'unit' ? unitId : null,
              subject,
              description,
              category,
              priority,
              kind,
              linkTenant: scope === 'unit' && Boolean(unit?.tenantName) && linkTenant,
              photos,
              submissionId,
            });
            onCreated(result.id);
          } catch (caught) {
            setError(errorMessage(caught, ar));
          } finally {
            setBusy(false);
          }
        }}
      >
        {error ? (
          <p className="mw-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mw-create__grid">
          <div className="mw-form">
            <label>
              <span>{t('المبنى', 'Building')}</span>
              <select
                required
                value={propertyId}
                onChange={(e) => {
                  setPropertyId(e.target.value);
                  setUnitId('');
                }}
              >
                <option value="">{t('اختر المبنى', 'Choose a building')}</option>
                {data.properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {ar ? p.nameAr || p.nameEn : p.nameEn || p.nameAr}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="mw-choice">
              <legend>{t('نطاق الصيانة', 'Maintenance scope')}</legend>
              <label className="mw-check">
                <input
                  type="radio"
                  name="mw-scope"
                  checked={scope === 'building'}
                  onChange={() => {
                    setScope('building');
                    setUnitId('');
                  }}
                />
                {t('المبنى أو المرافق المشتركة', 'Building or common areas')}
              </label>
              <label className="mw-check">
                <input type="radio" name="mw-scope" checked={scope === 'unit'} onChange={() => setScope('unit')} />
                {t('وحدة محددة', 'Specific unit')}
              </label>
            </fieldset>
            {scope === 'unit' ? (
              <label>
                <span>{t('الوحدة', 'Unit')}</span>
                <select required value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={!propertyId}>
                  <option value="">{t('اختر الوحدة', 'Choose a unit')}</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {ar ? u.nameAr || u.nameEn || u.code : u.nameEn || u.nameAr || u.code}
                      {u.tenantName ? ` — ${u.tenantName}` : ` — ${t('شاغرة', 'Vacant')}`}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {scope === 'unit' && unit?.tenantName ? (
              <label className="mw-check">
                <input type="checkbox" checked={linkTenant} onChange={(e) => setLinkTenant(e.target.checked)} />
                {t(
                  `ربط البلاغ بالمستأجر ${unit.tenantName} وإبلاغه بالموعد والإغلاق`,
                  `Link the report to tenant ${unit.tenantName} and notify them of the appointment and closure`,
                )}
              </label>
            ) : null}
            <div className="mw-two">
              <label>
                <span>{t('تصنيف الصيانة', 'Maintenance category')}</span>
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {GUIDE_CATEGORIES.maintenance?.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {ar ? option.ar : option.en}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('نوع العمل', 'Work type')}</span>
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="corrective">{t('صيانة إصلاحية', 'Corrective maintenance')}</option>
                  <option value="preventive">{t('صيانة وقائية', 'Preventive maintenance')}</option>
                </select>
              </label>
            </div>
            <label>
              <span>{t('الأولوية', 'Priority')}</span>
              <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                {Object.entries(MAINTENANCE_PRIORITIES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="mw-form">
            <label>
              <span>{t('عنوان البلاغ', 'Report title')}</span>
              <input
                required
                minLength={2}
                maxLength={200}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label>
              <span>{t('وصف المشكلة أو العمل المطلوب', 'Problem or required work')}</span>
              <textarea
                required
                minLength={2}
                rows={6}
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <PhotoPicker
              photos={photos}
              onChange={setPhotos}
              ar={ar}
              disabled={busy}
              label={t('صور البلاغ (اختياري)', 'Report photos (optional)')}
              onError={(caught) => setError(errorMessage(caught, ar))}
            />
          </div>
        </div>
        <div className="mw-actions mw-end">
          <button type="button" className="mw-btn" disabled={busy} onClick={onClose}>
            {t('إلغاء', 'Cancel')}
          </button>
          <button type="submit" className="mw-btn mw-btn--primary" disabled={busy}>
            {busy ? t('جارٍ الإرسال…', 'Sending…') : t('إرسال إلى فريق الصيانة', 'Send to maintenance team')}
          </button>
        </div>
      </form>
    </MaintenanceDialog>
  );
}
