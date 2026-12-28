'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  TaskBadge,
  TaskDialog,
  TaskFilePicker,
  TaskPriority,
  TaskProgress,
  TaskTextField,
  taskApi,
  taskError,
  taskGet,
  taskPost,
  taskTitle,
  useTaskTranslation,
} from '@/components/work-task-workflow-common';
import {
  WorkTaskWorkflowDetail,
  defaultTaskTimes,
} from '@/components/work-task-workflow-detail';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import type { PortalRole } from '@/lib/types';
import { TASK_PRIORITY_LABEL } from '@/lib/work-task-ui';
import {
  TASK_ACTIONS,
  TASK_CATEGORIES,
  parseTaskLocal,
  taskCategoryLabel,
  taskClosed,
  taskDate,
  taskDayKey,
  taskLocalInput,
  taskOverdue,
  type TaskAiPlan,
  type TaskList,
  type TaskListItem,
  type TaskStage,
  type TaskUpload,
} from '@/lib/work-task-workflow-shared';

type Filter = 'open' | 'new' | 'scheduled' | 'progress' | 'review' | 'overdue' | 'closed' | 'all';
type View = 'list' | 'board' | 'schedule' | 'team';

const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

function matches(item: TaskListItem, filter: Filter, now: number): boolean {
  switch (filter) {
    case 'open':
      return !taskClosed(item.stage);
    case 'new':
      return item.stage === 'new' || item.stage === 'draft' || item.stage === 'approved';
    case 'scheduled':
      return item.stage === 'scheduled' || item.stage === 'received';
    case 'progress':
      return item.stage === 'in_progress' || item.stage === 'on_hold';
    case 'review':
      return item.stage === 'review';
    case 'overdue':
      return taskOverdue(item, now);
    case 'closed':
      return taskClosed(item.stage);
    case 'all':
      return true;
  }
}

function nextAction(item: TaskListItem) {
  return item.actions.find(
    (action) => action !== 'comment' && TASK_ACTIONS[action].primary,
  );
}

function needsViewer(item: TaskListItem, userId: string): boolean {
  const action = nextAction(item);
  if (!action || taskClosed(item.stage)) return false;
  if (['approve', 'accept', 'publish'].includes(action)) return true;
  if (action === 'schedule') return item.stage === 'approved';
  return item.assigneeId === userId || item.followerIds.includes(userId);
}

export function WorkTaskWorkflowBoard({
  portal,
  locale,
  active,
}: {
  portal: PortalRole;
  locale: 'ar' | 'en';
  active: boolean;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const [data, setData] = useState<TaskList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [view, setView] = useState<View>('list');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState('');
  const [category, setCategory] = useState('');
  const [assignee, setAssignee] = useState('');
  const [property, setProperty] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const [sort, setSort] = useState<'smart' | 'due' | 'new'>('smart');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [page, setPage] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const next = await taskGet<TaskList>(taskApi());
      if (current !== sequence.current) return;
      setData((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
      setNow(Date.now());
      setError(null);
    } catch (caught) {
      if (current === sequence.current) setError(taskError(caught, ar));
    }
  }, [ar]);

  useEffect(() => {
    if (!active) return;
    void load();
    const sync = () => {
      const url = new URL(window.location.href);
      const focus = url.searchParams.get('focus');
      if (focus && /^[0-9a-f-]{36}$/i.test(focus)) setSelected(focus);
      if (url.searchParams.get('create') === '1') {
        setCreating(true);
        url.searchParams.delete('create');
        window.history.replaceState(window.history.state, '', url.toString());
      }
    };
    sync();
    let timer: number | undefined;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(), 400);
    };
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    window.addEventListener('bhd-r-ops-refresh', refresh);
    window.addEventListener('popstate', sync);
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, 60_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
      window.removeEventListener('bhd-r-ops-refresh', refresh);
      window.removeEventListener('popstate', sync);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [active, load]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const userId = data?.viewer.userId ?? '';
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items
      .filter((item) => {
        if (!matches(item, filter, now)) return false;
        if (priority && item.priority !== priority) return false;
        if (category && item.category !== category) return false;
        if (property && item.propertyId !== property) return false;
        if (assignee === 'none' && item.assigneeId) return false;
        if (assignee && assignee !== 'none' && item.assigneeId !== assignee) return false;
        if (
          mineOnly &&
          item.assigneeId !== userId &&
          !item.followerIds.includes(userId)
        )
          return false;
        if (!q) return true;
        return [
          item.reference,
          item.title,
          item.titleTranslation,
          item.assigneeName,
          item.category,
          taskCategoryLabel(item.category, ar),
          item.propertyAr,
          item.propertyEn,
          item.unitAr,
          item.unitEn,
          ...item.tags,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (sort === 'new') return b.createdAt.localeCompare(a.createdAt);
        if (sort === 'due')
          return (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999');
        const score = (item: TaskListItem) =>
          taskClosed(item.stage)
            ? 100
            : (needsViewer(item, userId) ? 0 : 20) +
              (taskOverdue(item, now) ? 0 : 10) +
              (PRIORITY_ORDER[item.priority] ?? 2);
        return (
          score(a) - score(b) ||
          (a.dueAt ?? '9999').localeCompare(b.dueAt ?? '9999') ||
          b.createdAt.localeCompare(a.createdAt)
        );
      });
  }, [items, filter, priority, category, property, assignee, mineOnly, search, sort, now, userId, ar]);

  useEffect(() => {
    setPage(0);
  }, [filter, view, search, priority, category, assignee, property, mineOnly, sort]);

  const pageSize = 20;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const visible = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const categories = [
    ...new Set([...Object.keys(TASK_CATEGORIES), ...items.map((item) => item.category)]),
  ];
  const today = taskDayKey(new Date(now));
  const attention = items.filter((item) => needsViewer(item, userId)).length;

  function closeDetail() {
    setSelected(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('focus')) {
      url.searchParams.delete('focus');
      window.history.replaceState(window.history.state, '', url.toString());
    }
    void load();
  }

  function location(item: TaskListItem): string {
    return [
      ar ? item.propertyAr || item.propertyEn : item.propertyEn || item.propertyAr,
      ar ? item.unitAr || item.unitEn : item.unitEn || item.unitAr,
    ]
      .filter(Boolean)
      .join(' · ');
  }

  function card(item: TaskListItem) {
    return (
      <button
        type="button"
        key={item.id}
        className={`tw-kanban__card${item.stage === 'new' ? ' is-new' : ''}`}
        onClick={() => setSelected(item.id)}
      >
        <span className="tw-row mw-between">
          <bdi className="tw-ref" dir="ltr">{item.reference}</bdi>
          <TaskPriority priority={item.priority} ar={ar} />
        </span>
        <strong>{taskTitle(item, ar)}</strong>
        <span className="mw-muted">
          {item.assigneeName || t('غير مسندة', 'Unassigned')}
          {item.dueAt ? ` · ${taskDate(item.dueAt, ar)}` : ''}
        </span>
        {taskOverdue(item, now) ? <span className="tw-late">{t('متأخرة', 'Overdue')}</span> : null}
        {item.checklistTotal ? (
          <TaskProgress done={item.checklistDone} total={item.checklistTotal} ar={ar} />
        ) : null}
      </button>
    );
  }

  const columns: Array<{ key: string; label: string; stages: TaskStage[] }> = [
    { key: 'new', label: t('جديدة', 'New'), stages: ['draft', 'new'] },
    { key: 'approved', label: t('معتمدة', 'Approved'), stages: ['approved'] },
    { key: 'scheduled', label: t('مجدولة ومستلمة', 'Scheduled and received'), stages: ['scheduled', 'received'] },
    { key: 'progress', label: t('قيد التنفيذ', 'In progress'), stages: ['in_progress', 'on_hold'] },
    { key: 'review', label: t('بانتظار المراجعة', 'Awaiting review'), stages: ['review'] },
    ...(filter === 'closed' || filter === 'all'
      ? [{ key: 'closed', label: t('مغلقة', 'Closed'), stages: ['completed', 'cancelled', 'rejected'] as TaskStage[] }]
      : []),
  ];

  const schedule = useMemo(() => {
    const groups = new Map<string, TaskListItem[]>();
    const sorted = [...filtered].sort((a, b) =>
      (a.startsAt ?? a.dueAt ?? '9999').localeCompare(b.startsAt ?? b.dueAt ?? '9999'),
    );
    for (const item of sorted) {
      const day = taskDayKey(item.startsAt ?? item.dueAt) || 'none';
      groups.set(day, [...(groups.get(day) ?? []), item]);
    }
    return [...groups.entries()];
  }, [filtered]);

  return (
    <section className="mw tw-board" dir={ar ? 'rtl' : 'ltr'} aria-label={t('إدارة المهام', 'Task management')}>
      <header className="mw-head">
        <div>
          <h1>{t('إدارة المهام', 'Task management')}</h1>
          <p>
            {t(
              'من اعتماد الإدارة وإسناد المهمة إلى التنفيذ والمراجعة وحفظ تقرير الإنجاز.',
              'From management approval and assignment through execution, review, and a saved completion report.',
            )}
          </p>
        </div>
        <div className="mw-actions">
          <span className="tw-live"><i />{t('تحديث مباشر', 'Live updates')}</span>
          <button type="button" className="mw-btn" onClick={() => void load()}>
            {t('تحديث', 'Refresh')}
          </button>
          {data?.viewer.canCreate ? (
            <button type="button" className="mw-btn mw-btn--primary" onClick={() => setCreating(true)}>
              {t('＋ مهمة جديدة', '＋ New task')}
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
            ['new', t('جديدة وبانتظار الجدولة', 'New and awaiting schedule')],
            ['scheduled', t('مجدولة ومستلمة', 'Scheduled and received')],
            ['progress', t('قيد التنفيذ أو معلقة', 'In progress or on hold')],
            ['review', t('بانتظار المراجعة', 'Awaiting review')],
            ['overdue', t('متأخرة', 'Overdue')],
            ['closed', t('مغلقة', 'Closed')],
          ] as Array<[Filter, string]>
        ).map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={`mw-stat${key === 'new' ? ' mw-stat--new' : ''}${filter === key ? ' is-active' : ''}`}
            aria-pressed={filter === key}
            onClick={() => setFilter(filter === key ? 'open' : key)}
          >
            <span>{label}</span>
            <strong className={key === 'overdue' ? 'tw-late' : ''}>
              {data ? items.filter((item) => matches(item, key, now)).length : '—'}
            </strong>
          </button>
        ))}
      </div>

      <div className="mw-toolbar">
        <nav className="mw-tabs" aria-label={t('تصفية المهام', 'Filter tasks')}>
          {(
            [
              ['open', t('كل المهام المفتوحة', 'All open tasks')],
              ['all', t('كل المهام', 'All tasks')],
            ] as Array<[Filter, string]>
          ).map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={filter === key ? 'is-active' : ''}
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
          {data && attention > 0 ? (
            <span className="tw-attention">
              {t(`تحتاج إلى إجرائك: ${attention}`, `Need your action: ${attention}`)}
            </span>
          ) : null}
        </nav>
        <div className="mw-actions" role="group" aria-label={t('طريقة العرض', 'View mode')}>
          {(
            [
              ['list', t('قائمة', 'List')],
              ['board', t('لوحة المراحل', 'Stage board')],
              ['schedule', t('جدول المواعيد', 'Schedule')],
              ['team', t('توزيع الفريق', 'Team workload')],
            ] as Array<[View, string]>
          ).map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={`mw-btn${view === key ? ' is-active' : ''}`}
              aria-pressed={view === key}
              onClick={() => setView(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mw-filters">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t('بحث بالمرجع أو العنوان أو المسؤول أو المبنى أو الوسم…', 'Search reference, title, assignee, building or tag…')}
          aria-label={t('بحث في المهام', 'Search tasks')}
        />
        <select value={priority} onChange={(event) => setPriority(event.target.value)} aria-label={t('الأولوية', 'Priority')}>
          <option value="">{t('كل الأولويات', 'All priorities')}</option>
          {Object.entries(TASK_PRIORITY_LABEL).map(([key, label]) => (
            <option key={key} value={key}>{ar ? label.ar : label.en}</option>
          ))}
        </select>
        <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label={t('التصنيف', 'Category')}>
          <option value="">{t('كل التصنيفات', 'All categories')}</option>
          {categories.map((key) => (
            <option key={key} value={key}>{taskCategoryLabel(key, ar)}</option>
          ))}
        </select>
        <select value={assignee} onChange={(event) => setAssignee(event.target.value)} aria-label={t('المسؤول', 'Assignee')}>
          <option value="">{t('كل المسؤولين', 'All assignees')}</option>
          <option value="none">{t('غير مسندة', 'Unassigned')}</option>
          {data?.people.map((person) => (
            <option key={person.userId} value={person.userId}>{person.name}</option>
          ))}
        </select>
        <select value={property} onChange={(event) => setProperty(event.target.value)} aria-label={t('المبنى', 'Building')}>
          <option value="">{t('كل المباني', 'All buildings')}</option>
          {data?.properties.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
        <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} aria-label={t('الترتيب', 'Sort')}>
          <option value="smart">{t('ترتيب ذكي', 'Smart order')}</option>
          <option value="due">{t('حسب الاستحقاق', 'By due date')}</option>
          <option value="new">{t('الأحدث أولاً', 'Newest first')}</option>
        </select>
        <button
          type="button"
          className={`mw-btn${mineOnly ? ' is-active' : ''}`}
          aria-pressed={mineOnly}
          onClick={() => setMineOnly(!mineOnly)}
        >
          {t('مهامي', 'My tasks')}
        </button>
      </div>

      {!data && !error ? <p className="mw-empty">{t('جارٍ تحميل المهام…', 'Loading tasks…')}</p> : null}

      {data && view === 'list' ? (
        <div className="mw-table-wrap">
          <table className="mw-table tw-table">
            <thead>
              <tr>
                <th>{t('المهمة', 'Task')}</th>
                <th>{t('الموقع', 'Location')}</th>
                <th>{t('الأولوية', 'Priority')}</th>
                <th>{t('المسؤول', 'Assignee')}</th>
                <th>{t('الموعد', 'Schedule')}</th>
                <th>{t('الإنجاز', 'Progress')}</th>
                <th>{t('الحالة', 'Status')}</th>
                <th>{t('الإجراء', 'Action')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => {
                const action = nextAction(item);
                const needs = needsViewer(item, userId);
                return (
                  <tr key={item.id} className={item.stage === 'new' ? 'is-new' : ''}>
                    <td data-label={t('المهمة', 'Task')}>
                      <button type="button" className="mw-subject" onClick={() => setSelected(item.id)}>
                        {taskTitle(item, ar)}
                      </button>
                      <small>
                        <bdi dir="ltr">{item.reference}</bdi>
                        {' · '}
                        {taskCategoryLabel(item.category, ar)}
                        {item.tags.length ? ` · ${item.tags.map((tag) => `#${tag}`).join(' ')}` : ''}
                      </small>
                    </td>
                    <td data-label={t('الموقع', 'Location')}>{location(item) || '—'}</td>
                    <td data-label={t('الأولوية', 'Priority')}><TaskPriority priority={item.priority} ar={ar} /></td>
                    <td data-label={t('المسؤول', 'Assignee')}>{item.assigneeName || t('غير مسندة', 'Unassigned')}</td>
                    <td data-label={t('الموعد', 'Schedule')}>
                      {item.dueAt || item.startsAt ? (
                        <>
                          <span>{taskDate(item.dueAt ?? item.startsAt, ar)}</span>
                          {taskOverdue(item, now) ? (
                            <small className="mw-late">{t('متأخرة', 'Overdue')}</small>
                          ) : item.startsAt && item.dueAt ? (
                            <small>{t('البدء: ', 'Start: ')}{taskDate(item.startsAt, ar)}</small>
                          ) : null}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td data-label={t('الإنجاز', 'Progress')}>
                      <TaskProgress done={item.checklistDone} total={item.checklistTotal} ar={ar} />
                    </td>
                    <td data-label={t('الحالة', 'Status')}><TaskBadge stage={item.stage} ar={ar} /></td>
                    <td data-label={t('الإجراء', 'Action')}>
                      <button
                        type="button"
                        className={`mw-btn${needs ? ' mw-btn--primary' : ''}`}
                        onClick={() => setSelected(item.id)}
                      >
                        {needs && action
                          ? action === 'approve'
                            ? t('مراجعة', 'Review')
                            : action === 'schedule'
                              ? t('جدولة', 'Schedule')
                              : action === 'receive'
                                ? t('استلام', 'Receive')
                                : action === 'accept'
                                  ? t('مراجعة الإنجاز', 'Review work')
                                  : t('متابعة', 'Continue')
                          : t('عرض', 'View')}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {!visible.length ? (
                <tr className="mw-empty-row">
                  <td colSpan={8} className="mw-empty">{t('لا توجد مهام مطابقة.', 'No matching tasks.')}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {data && view === 'list' && pages > 1 ? (
        <div className="mw-actions mw-pagination">
          <button type="button" className="mw-btn" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
            {t('السابق', 'Previous')}
          </button>
          <span>{currentPage + 1} / {pages}</span>
          <button type="button" className="mw-btn" disabled={currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}>
            {t('التالي', 'Next')}
          </button>
        </div>
      ) : null}

      {data && view === 'board' ? (
        <div className="tw-kanban">
          {columns.map((column) => {
            const entries = filtered.filter((item) => column.stages.includes(item.stage));
            return (
              <section key={column.key} className="tw-kanban__column">
                <header>
                  <h2>{column.label}</h2>
                  <span>{entries.length}</span>
                </header>
                <div className="tw-kanban__items">
                  {entries.length ? entries.map(card) : <p className="mw-muted">{t('لا توجد مهام', 'No tasks')}</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : null}

      {data && view === 'schedule' ? (
        <div className="mw-schedule">
          {schedule.length ? (
            schedule.map(([day, entries]) => (
              <section key={day} className="mw-schedule__day">
                <h2>
                  {day === 'none' ? t('بدون موعد', 'No schedule') : <bdi dir="ltr">{day}</bdi>}
                  {day === today ? ` · ${t('اليوم', 'Today')}` : ''}
                </h2>
                {entries.map((item) => (
                  <button type="button" key={item.id} className="mw-schedule__item" onClick={() => setSelected(item.id)}>
                    <strong dir="ltr">
                      {item.startsAt || item.dueAt
                        ? taskLocalInput(item.startsAt ?? item.dueAt).slice(11, 16)
                        : '—'}
                    </strong>
                    <span>
                      <b>{taskTitle(item, ar)}</b>
                      <small>
                        {[
                          item.reference,
                          item.assigneeName || t('غير مسندة', 'Unassigned'),
                          location(item),
                          item.dueAt ? `${t('الاستحقاق', 'Due')}: ${taskDate(item.dueAt, ar)}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </span>
                    <TaskBadge stage={item.stage} ar={ar} />
                  </button>
                ))}
              </section>
            ))
          ) : (
            <p className="mw-empty">{t('لا توجد مهام مطابقة.', 'No matching tasks.')}</p>
          )}
        </div>
      ) : null}

      {data && view === 'team' ? (
        <div className="mw-table-wrap">
          <table className="mw-table tw-team-table">
            <thead>
              <tr>
                <th>{t('عضو الفريق', 'Team member')}</th>
                <th>{t('المهام المفتوحة', 'Open tasks')}</th>
                <th>{t('قيد التنفيذ', 'In progress')}</th>
                <th>{t('متأخرة', 'Overdue')}</th>
                <th>{t('مكتملة', 'Completed')}</th>
                <th>{t('متوسط التقييم', 'Average rating')}</th>
                <th>{t('الإجراء', 'Action')}</th>
              </tr>
            </thead>
            <tbody>
              {data.people
                .map((person) => {
                  const own = filtered.filter((item) => item.assigneeId === person.userId);
                  const ratings = own.flatMap((item) => (item.rating ? [item.rating] : []));
                  return {
                    person,
                    open: own.filter((item) => !taskClosed(item.stage)).length,
                    progress: own.filter((item) => item.stage === 'in_progress').length,
                    overdue: own.filter((item) => taskOverdue(item, now)).length,
                    completed: own.filter((item) => item.stage === 'completed').length,
                    rating: ratings.length
                      ? (ratings.reduce((sum, value) => sum + value, 0) / ratings.length).toFixed(1)
                      : null,
                  };
                })
                .sort((a, b) => b.open - a.open || a.person.name.localeCompare(b.person.name))
                .map((row) => (
                  <tr key={row.person.userId}>
                    <td data-label={t('عضو الفريق', 'Team member')}><strong>{row.person.name}</strong></td>
                    <td data-label={t('المهام المفتوحة', 'Open tasks')}>{row.open}</td>
                    <td data-label={t('قيد التنفيذ', 'In progress')}>{row.progress}</td>
                    <td data-label={t('متأخرة', 'Overdue')}><span className={row.overdue ? 'tw-late' : ''}>{row.overdue}</span></td>
                    <td data-label={t('مكتملة', 'Completed')}>{row.completed}</td>
                    <td data-label={t('متوسط التقييم', 'Average rating')}>{row.rating ? `${row.rating} / 5` : '—'}</td>
                    <td data-label={t('الإجراء', 'Action')}>
                      <button
                        type="button"
                        className="mw-btn"
                        onClick={() => {
                          setAssignee(row.person.userId);
                          setView('list');
                        }}
                      >
                        {t('عرض المهام', 'View tasks')}
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {selected ? (
        <TaskDialog title={t('تفاصيل المهمة', 'Task details')} ar={ar} onClose={closeDetail}>
          <WorkTaskWorkflowDetail key={selected} id={selected} locale={locale} portal={portal} embedded />
        </TaskDialog>
      ) : null}

      {creating && data ? (
        data.viewer.canCreate ? (
          <CreateTask
            data={data}
            locale={locale}
            onClose={() => setCreating(false)}
            onCreated={(id) => {
              setCreating(false);
              setSelected(id);
              void load();
            }}
          />
        ) : null
      ) : null}
    </section>
  );
}

function CreateTask({
  data,
  locale,
  onClose,
  onCreated,
}: {
  data: TaskList;
  locale: 'ar' | 'en';
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [priority, setPriority] = useState('normal');
  const [category, setCategory] = useState('general');
  const [assigneeId, setAssigneeId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [checklist, setChecklist] = useState('');
  const [tags, setTags] = useState('');
  const [linkKind, setLinkKind] = useState<'none' | 'property' | 'unit' | 'party'>('none');
  const [linkId, setLinkId] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [files, setFiles] = useState<TaskUpload[]>([]);
  const [mode, setMode] = useState<'submit' | 'approve' | 'schedule' | 'draft'>('submit');
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submissionId] = useState(() => crypto.randomUUID());
  const titleTranslation = useTaskTranslation('new', title);
  const descriptionTranslation = useTaskTranslation('new', description);

  async function generate() {
    const input = prompt.trim() || [title.trim(), description.trim()].filter(Boolean).join('\n');
    if (!input) {
      setError(t('اكتب وصفاً مختصراً للعمل المطلوب.', 'Write a short description of the required work.'));
      return;
    }
    setAiBusy(true);
    setError(null);
    try {
      const plan = await taskPost<TaskAiPlan>(taskApi('new', 'assist'), {
        mode: 'plan',
        locale,
        prompt: input,
      });
      setTitle(plan.title);
      setDescription(plan.description);
      setCategory(plan.category);
      setPriority(plan.priority);
      setChecklist(plan.checklist.join('\n'));
      if (plan.assigneeId) setAssigneeId(plan.assigneeId);
      if (!startsAt && !dueAt) {
        const times = defaultTaskTimes(plan.suggestedDays);
        setStartsAt(times.startsAt);
        setDueAt(times.dueAt);
      }
      setReason(plan.reason);
    } catch (caught) {
      setError(taskError(caught, ar));
    } finally {
      setAiBusy(false);
    }
  }

  const duplicates = title.trim().length >= 4
    ? data.items.filter(
        (item) =>
          !taskClosed(item.stage) &&
          [item.title, taskTitle(item, ar)].some(
            (value) => value.trim().toLowerCase() === title.trim().toLowerCase(),
          ),
      )
    : [];

  async function submit() {
    if (busy) return;
    setError(null);
    if (title.trim().length < 2) {
      setError(t('اكتب عنوان المهمة (حرفان على الأقل).', 'Enter a task title (at least 2 characters).'));
      return;
    }
    const start = parseTaskLocal(startsAt);
    const end = parseTaskLocal(dueAt);
    if (
      (start && end && end <= start) ||
      (mode === 'schedule' && (!assigneeId || !start || !end))
    ) {
      setError(taskError(new Error('tw_schedule'), ar));
      return;
    }
    if (linkKind !== 'none' && !linkId) {
      setError(t('اختر العنصر المرتبط بالمهمة.', 'Choose the item linked to the task.'));
      return;
    }
    setBusy(true);
    try {
      const result = await taskPost<{ id: string }>(taskApi(), {
        title: title.trim(),
        titleToken: titleTranslation.translation?.token,
        description: description.trim(),
        descriptionToken: descriptionTranslation.translation?.token,
        priority,
        category,
        assigneeId: assigneeId || null,
        startsAt: startsAt || null,
        dueAt: dueAt || null,
        checklist: checklist.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 40),
        tags: tags.split(/[,،]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 12),
        ...(linkKind !== 'none' ? { linkKind, linkId } : {}),
        ...(linkKind === 'unit' && propertyId ? { propertyId } : {}),
        files,
        mode,
        submissionId,
      });
      onCreated(result.id);
    } catch (caught) {
      setError(taskError(caught, ar));
    } finally {
      setBusy(false);
    }
  }

  const disabled = busy || aiBusy;
  return (
    <TaskDialog
      title={t('إنشاء مهمة جديدة', 'Create a new task')}
      subtitle={t('تصل المهمة إلى الإدارة لاعتمادها، ثم تُسند إلى المسؤول.', 'The task goes to management for approval and is then assigned.')}
      ar={ar}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        className="mw-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {error ? <p className="mw-error" role="alert">{error}</p> : null}
        <div className="tw-ai">
          <label className="mw-label" htmlFor="tw-ai-prompt">
            {t('✦ المساعد الذكي لإنشاء المهام', '✦ Smart task assistant')}
          </label>
          <div className="tw-inline-form">
            <input
              id="tw-ai-prompt"
              dir="auto"
              value={prompt}
              maxLength={2000}
              disabled={disabled}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void generate();
                }
              }}
              placeholder={t('اكتب المطلوب باختصار، وسيجهّز المساعد الخطة والمهام الفرعية ويقترح المسؤول…', 'Briefly describe the work; the assistant will prepare a plan, subtasks, and a suggested assignee…')}
            />
            <button type="button" className="mw-btn mw-btn--primary" disabled={disabled} onClick={() => void generate()}>
              {aiBusy ? t('جارٍ التجهيز…', 'Preparing…') : t('✦ تجهيز خطة المهمة', '✦ Prepare task plan')}
            </button>
          </div>
          {reason ? <small>{reason}</small> : null}
        </div>

        <div className="mw-create__grid">
          <div className="mw-form">
            <TaskTextField
              label={t('عنوان المهمة', 'Task title')}
              value={title}
              onChange={setTitle}
              state={titleTranslation}
              ar={ar}
              required
              singleLine
              maxLength={200}
              disabled={disabled}
            />
            {duplicates.length ? (
              <p className="mw-warning">
                {t('توجد مهمة مفتوحة بالعنوان نفسه: ', 'An open task has the same title: ')}
                <bdi dir="ltr">{duplicates[0]!.reference}</bdi>
              </p>
            ) : null}
            <TaskTextField
              label={t('وصف المهمة', 'Task description')}
              value={description}
              onChange={setDescription}
              state={descriptionTranslation}
              ar={ar}
              rows={3}
              disabled={disabled}
            />
            <div className="mw-two">
              <label>
                <span>{t('التصنيف', 'Category')}</span>
                <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={disabled}>
                  {Object.entries(TASK_CATEGORIES).map(([key, label]) => (
                    <option key={key} value={key}>{ar ? label.ar : label.en}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('الأولوية', 'Priority')}</span>
                <select value={priority} onChange={(event) => setPriority(event.target.value)} disabled={disabled}>
                  {Object.entries(TASK_PRIORITY_LABEL).map(([key, label]) => (
                    <option key={key} value={key}>{ar ? label.ar : label.en}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mw-two">
              <label>
                <span>{t('ربط المهمة', 'Link task')}</span>
                <select
                  value={linkKind}
                  disabled={disabled}
                  onChange={(event) => {
                    setLinkKind(event.target.value as typeof linkKind);
                    setLinkId('');
                    setPropertyId('');
                  }}
                >
                  <option value="none">{t('بدون ارتباط', 'No link')}</option>
                  <option value="property">{t('مبنى', 'Building')}</option>
                  <option value="unit">{t('وحدة', 'Unit')}</option>
                  <option value="party">{t('مستأجر أو طرف', 'Tenant or contact')}</option>
                </select>
              </label>
              {linkKind === 'unit' ? (
                <label>
                  <span>{t('المبنى', 'Building')}</span>
                  <select
                    required
                    value={propertyId}
                    disabled={disabled}
                    onChange={(event) => {
                      setPropertyId(event.target.value);
                      setLinkId('');
                    }}
                  >
                    <option value="">{t('اختر المبنى', 'Choose a building')}</option>
                    {data.properties.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </select>
                </label>
              ) : linkKind !== 'none' ? (
                <label>
                  <span>{linkKind === 'property' ? t('المبنى', 'Building') : t('الطرف', 'Contact')}</span>
                  <select required value={linkId} disabled={disabled} onChange={(event) => setLinkId(event.target.value)}>
                    <option value="">{t('اختر…', 'Choose…')}</option>
                    {(linkKind === 'property' ? data.properties : data.parties).map((item) => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                </label>
              ) : <div />}
              {linkKind === 'unit' ? (
                <label>
                  <span>{t('الوحدة', 'Unit')}</span>
                  <select required value={linkId} disabled={disabled || !propertyId} onChange={(event) => setLinkId(event.target.value)}>
                    <option value="">{t('اختر الوحدة', 'Choose a unit')}</option>
                    {data.units.filter((item) => item.propertyId === propertyId).map((item) => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          </div>

          <div className="mw-form">
            <label>
              <span>{t('المسؤول', 'Assignee')}</span>
              <select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} disabled={disabled} required={mode === 'schedule'}>
                <option value="">{t('يُحدد لاحقاً', 'Assign later')}</option>
                {data.people.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.name} — {t(`${person.openTasks ?? 0} مهام مفتوحة`, `${person.openTasks ?? 0} open tasks`)}
                  </option>
                ))}
              </select>
            </label>
            <div className="mw-two">
              <label>
                <span>{t('وقت البدء (توقيت عُمان)', 'Start time (Oman time)')}</span>
                <input type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} disabled={disabled} required={mode === 'schedule'} />
              </label>
              <label>
                <span>{t('وقت الاستحقاق', 'Due time')}</span>
                <input type="datetime-local" value={dueAt} min={startsAt || undefined} onChange={(event) => setDueAt(event.target.value)} disabled={disabled} required={mode === 'schedule'} />
              </label>
            </div>
            <label>
              <span>{t('المهام الفرعية (مهمة في كل سطر)', 'Subtasks (one per line)')}</span>
              <textarea dir="auto" rows={4} value={checklist} onChange={(event) => setChecklist(event.target.value)} disabled={disabled} />
            </label>
            <label>
              <span>{t('الوسوم (افصل بينها بفاصلة)', 'Tags (separate with commas)')}</span>
              <input value={tags} onChange={(event) => setTags(event.target.value)} disabled={disabled} />
            </label>
            <TaskFilePicker files={files} onChange={setFiles} ar={ar} disabled={disabled} onError={(caught) => setError(taskError(caught, ar))} />
          </div>
        </div>

        <div className="tw-row tw-create-footer">
          <label className="tw-mode">
            <span>{t('عند الحفظ', 'On saving')}</span>
            <select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)} disabled={disabled}>
              <option value="submit">{t('إرسال كمهمة جديدة للاعتماد', 'Send as a new task for approval')}</option>
              {data.viewer.manager ? (
                <>
                  <option value="approve">{t('إنشاء واعتماد', 'Create and approve')}</option>
                  <option value="schedule">{t('إنشاء واعتماد وإرسال للمسؤول', 'Create, approve, and send to assignee')}</option>
                </>
              ) : null}
              <option value="draft">{t('حفظ كمسودة', 'Save as draft')}</option>
            </select>
          </label>
          <div className="mw-actions">
            <button type="button" className="mw-btn" disabled={busy} onClick={onClose}>
              {t('إلغاء', 'Cancel')}
            </button>
            <button
              type="submit"
              className="mw-btn mw-btn--primary"
              disabled={disabled || title.trim().length < 2 || !titleTranslation.ready || !descriptionTranslation.ready}
            >
              {busy ? t('جارٍ الحفظ…', 'Saving…') : t('حفظ المهمة', 'Save task')}
            </button>
          </div>
        </div>
      </form>
    </TaskDialog>
  );
}
