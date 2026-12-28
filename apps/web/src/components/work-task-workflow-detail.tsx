'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { TranslatableNote } from '@/components/note-translate';
import {
  TaskAttachment,
  TaskBadge,
  TaskDialog,
  TaskFilePicker,
  TaskPriority,
  TaskProgress,
  TaskRating,
  TaskText,
  TaskTextField,
  taskApi,
  taskError,
  taskErrorCode,
  taskGet,
  taskPost,
  taskTitle,
  useTaskTranslation,
} from '@/components/work-task-workflow-common';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { MAINTENANCE_STAGES, type MaintenanceStage } from '@/lib/maintenance-workflow-shared';
import type { PortalRole } from '@/lib/types';
import { TASK_PRIORITY_LABEL, taskStatusLabel } from '@/lib/work-task-ui';
import {
  TASK_ACTIONS,
  TASK_CATEGORIES,
  parseTaskLocal,
  taskCategoryLabel,
  taskClosed,
  taskDate,
  taskDuration,
  taskLocalInput,
  taskOverdue,
  type TaskAction,
  type TaskAiPlan,
  type TaskAiSummary,
  type TaskStage,
  type TaskUpload,
  type TaskWorkflowDetail,
} from '@/lib/work-task-workflow-shared';

const DUTIES: Record<string, [string, string]> = {
  lead: ['المسؤول', 'Responsible'],
  executor: ['منفّذ مشارك', 'Collaborator'],
  supervisor: ['مراقب', 'Supervisor'],
  viewer: ['للاطلاع', 'For information'],
};

const EVENTS: Record<string, [string, string]> = {
  'task.created': ['أُنشئت المهمة', 'Task created'],
  'task.flow.created': ['سُجّلت المهمة في سير العمل', 'Task entered the workflow'],
  'task.reply': ['تعليق', 'Comment'],
  'task.status': ['تغيير الحالة', 'Status changed'],
  'task.reassigned': ['تغيير المسؤول', 'Assignee changed'],
  'task.legal': ['فُتحت قضية قانونية', 'Legal case opened'],
  'task.roster': ['تحديث فريق المهمة', 'Task team updated'],
  'task.link': ['ربط المهمة', 'Task linked'],
  'task.tags': ['تحديث بيانات المهمة', 'Task details updated'],
  'task.dates': ['تحديث المواعيد', 'Dates updated'],
  'task.priority': ['تحديث الأولوية', 'Priority updated'],
  'task.reopen': ['إنشاء مهمة متابعة', 'Follow-up task created'],
  'task.check_done': ['إنجاز مهمة فرعية', 'Subtask completed'],
  'task.check_undone': ['إعادة مهمة فرعية للتنفيذ', 'Subtask marked incomplete'],
  'task.check_added': ['إضافة مهام فرعية', 'Subtasks added'],
  'task.check_removed': ['حذف مهمة فرعية', 'Subtask removed'],
  'task.reminder': ['إرسال تذكير للمسؤول', 'Reminder sent to assignee'],
};

const GUIDANCE: Record<TaskStage, [string, string]> = {
  draft: ['المسودة محفوظة. أرسلها إلى الإدارة عند جاهزيتها.', 'The draft is saved. Send it to management when it is ready.'],
  new: ['وصلت المهمة، وتنتظر اعتماد الإدارة.', 'The task has arrived and is waiting for management approval.'],
  approved: ['اعتمدت الإدارة المهمة. الخطوة التالية تحديد الموعد والمسؤول.', 'Management approved the task. Next, set the schedule and assignee.'],
  scheduled: ['أُسندت المهمة، وتنتظر تأكيد الاستلام من المسؤول.', 'The task is assigned and waiting for the assignee to confirm receipt.'],
  received: ['استلم المسؤول المهمة، ويمكنه بدء التنفيذ.', 'The assignee received the task and can start working.'],
  in_progress: ['أكمل المهام الفرعية، ثم أرسل وصف الإنجاز والمرفقات إلى الإدارة.', 'Complete the subtasks, then send the completion details and attachments to management.'],
  on_hold: ['توقّف احتساب وقت التنفيذ حتى استئناف المهمة.', 'Work time is paused until the task resumes.'],
  review: ['أُرسل الإنجاز إلى الإدارة لاعتماده وإغلاق المهمة أو إعادته للتنفيذ.', 'The work was sent to management for approval or rework.'],
  completed: ['أُغلقت المهمة وحُفظ تقرير الإنجاز.', 'The task is closed and its completion report is saved.'],
  cancelled: ['أُلغيت المهمة. يمكن للإدارة إعادة فتحها.', 'The task was cancelled. Management can reopen it.'],
  rejected: ['رُفضت المهمة. يمكن للإدارة إعادة فتحها.', 'The task was rejected. Management can reopen it.'],
};

type Tab = 'overview' | 'activity' | 'files' | 'team' | 'report';

function eventLabel(type: string, ar: boolean): string {
  const known = EVENTS[type];
  if (known) return known[ar ? 0 : 1];
  if (type.startsWith('task.flow.')) {
    const action = type.slice(10) as TaskAction;
    const item = TASK_ACTIONS[action];
    if (item) return ar ? item.ar : item.en;
  }
  return ar ? 'تحديث المهمة' : 'Task updated';
}

export function WorkTaskWorkflowDetail({
  id,
  locale,
  portal,
  embedded = false,
}: {
  id: string;
  locale: 'ar' | 'en';
  portal: PortalRole;
  embedded?: boolean;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const router = useRouter();
  const [data, setData] = useState<TaskWorkflowDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [action, setAction] = useState<TaskAction | 'followup' | 'legal' | null>(null);
  const [editing, setEditing] = useState(false);
  const [subtask, setSubtask] = useState('');
  const [comment, setComment] = useState('');
  const [commentFiles, setCommentFiles] = useState<TaskUpload[]>([]);
  const [uploads, setUploads] = useState<TaskUpload[]>([]);
  const [memberId, setMemberId] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberDuty, setMemberDuty] = useState('executor');
  const [linkKind, setLinkKind] = useState<'property' | 'unit' | 'party'>('property');
  const [linkId, setLinkId] = useState('');
  const [linkProperty, setLinkProperty] = useState('');
  const [summary, setSummary] = useState<TaskAiSummary | null>(null);
  const [plan, setPlan] = useState<TaskAiPlan | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const sequence = useRef(0);
  const busyRef = useRef(false);
  const commentTranslation = useTaskTranslation(id, comment);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const next = await taskGet<TaskWorkflowDetail>(taskApi(id));
      if (current !== sequence.current) return;
      setData((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
    } catch (caught) {
      if (current === sequence.current) setError(taskError(caught, ar));
    }
  }, [id, ar]);

  useEffect(() => {
    void load();
    let timer: number | undefined;
    const refresh = () => {
      if (document.visibilityState === 'hidden') return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!busyRef.current) void load();
      }, 400);
    };
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    window.addEventListener('bhd-r-ops-refresh', refresh);
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, 60_000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
      window.removeEventListener('bhd-r-ops-refresh', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  const running = Boolean(data?.info.flow.runningSince);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [running]);

  async function mutate(
    operation: string,
    body: Record<string, unknown>,
    success?: string,
  ): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    ++sequence.current;
    try {
      const next = await taskPost<TaskWorkflowDetail>(taskApi(id, operation), body);
      setData(next);
      if (success) setNotice(success);
      return true;
    } catch (caught) {
      setError(taskError(caught, ar));
      if (['tw_conflict', 'tw_state'].includes(taskErrorCode(caught))) await load();
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function assist(mode: 'summary' | 'plan') {
    setAiBusy(true);
    setError(null);
    try {
      if (mode === 'summary') {
        setSummary(await taskPost<TaskAiSummary>(taskApi(id, 'assist'), { mode, locale }));
      } else {
        setPlan(await taskPost<TaskAiPlan>(taskApi(id, 'assist'), { mode, locale }));
      }
    } catch (caught) {
      setError(taskError(caught, ar));
    } finally {
      setAiBusy(false);
    }
  }

  if (!data) {
    return (
      <div className="mw" dir={ar ? 'rtl' : 'ltr'}>
        {error ? (
          <p className="mw-error" role="alert">
            {error}{' '}
            <button
              type="button"
              className="mw-link"
              onClick={() => {
                setError(null);
                void load();
              }}
            >
              {t('إعادة المحاولة', 'Retry')}
            </button>
          </p>
        ) : (
          <p className="mw-empty">{t('جارٍ تحميل المهمة…', 'Loading task…')}</p>
        )}
      </div>
    );
  }

  const { task, info } = data;
  const flow = info.flow;
  const closed = taskClosed(flow.stage);
  const manager = info.viewer.manager;
  const title = taskTitle({ title: task.title, titleTranslation: flow.titleTranslation }, ar);
  const property = ar
    ? data.place.propertyAr || data.place.propertyEn
    : data.place.propertyEn || data.place.propertyAr;
  const unit = ar ? data.place.unitAr || data.place.unitEn : data.place.unitEn || data.place.unitAr;
  const workSeconds =
    flow.workSeconds +
    (flow.runningSince ? Math.max(0, (now - new Date(flow.runningSince).getTime()) / 1000) : 0);
  const steps: Array<{ label: string; stages: TaskStage[] }> = [
    { label: t('الاعتماد', 'Approval'), stages: ['draft', 'new'] },
    { label: t('الجدولة والإسناد', 'Schedule and assign'), stages: ['approved'] },
    { label: t('الاستلام', 'Receipt'), stages: ['scheduled', 'received'] },
    { label: t('التنفيذ', 'Execution'), stages: ['in_progress', 'on_hold'] },
    { label: t('المراجعة والإغلاق', 'Review and close'), stages: ['review', 'completed'] },
  ];
  const currentStep = steps.findIndex((step) => step.stages.includes(flow.stage));
  const comments = task.events.filter(
    (event) => event.type === 'task.reply' || event.type === 'task.flow.comment',
  );
  const visibleEvents = task.events.filter((event) => event.type !== 'task.flow.created');
  const primary = info.actions.filter((item) => TASK_ACTIONS[item].primary && item !== 'comment');
  const mainAction = primary[0];
  const secondary = info.actions.filter((item) => item !== mainAction && item !== 'comment');
  const canEditDetails =
    !closed &&
    (manager ||
      (info.viewer.canUpdate &&
        info.creatorId === info.viewer.userId &&
        (flow.stage === 'new' || flow.stage === 'draft')));

  function choose(next: TaskAction) {
    setError(null);
    setNotice(null);
    if (['publish', 'approve', 'receive', 'start', 'resume'].includes(next)) {
      void mutate(
        'action',
        { action: next, revision: data!.revision },
        t('تم تحديث المهمة.', 'Task updated.'),
      );
      return;
    }
    setAction(next);
  }

  const facts: Array<[string, ReactNode]> = [
    [t('المسؤول', 'Assignee'), task.assigneeName || t('غير مسندة', 'Unassigned')],
    [t('أنشأها', 'Created by'), info.creatorName || '—'],
    [t('تاريخ الإنشاء', 'Created'), taskDate(info.createdAt, ar)],
    [t('الأولوية', 'Priority'), <TaskPriority key="p" priority={task.priority} ar={ar} />],
    [t('البدء المخطط', 'Planned start'), taskDate(task.startsAt, ar)],
    [
      t('الاستحقاق', 'Due'),
      <span key="d" className={taskOverdue(task, now) ? 'tw-late' : ''}>
        {taskDate(task.dueAt, ar)}
        {taskOverdue(task, now) ? ` · ${t('متأخرة', 'Overdue')}` : ''}
      </span>,
    ],
    [t('التصنيف', 'Category'), taskCategoryLabel(task.category, ar)],
    [
      t('وقت التنفيذ الفعلي', 'Actual work time'),
      <span key="w">
        {taskDuration(workSeconds, ar)}
        {flow.runningSince ? ` · ${t('جارٍ الاحتساب', 'Running')}` : ''}
      </span>,
    ],
  ];

  return (
    <article className="mw tw-detail" dir={ar ? 'rtl' : 'ltr'}>
      <header className="mw-head tw-detail__head">
        <div className="tw-heading">
          <div className="mw-inline">
            {!embedded ? (
              <Link href={`/${portal}/tasks`} className="mw-link" prefetch={false}>
                {t('المهام', 'Tasks')}
              </Link>
            ) : null}
            <bdi className="tw-ref" dir="ltr">
              {task.reference}
            </bdi>
            <TaskBadge stage={flow.stage} ar={ar} />
            {flow.cycle > 1 ? (
              <span className="mw-badge mw-badge--warn">
                {t(`دورة التنفيذ ${flow.cycle}`, `Cycle ${flow.cycle}`)}
              </span>
            ) : null}
          </div>
          <h1>{title}</h1>
        </div>
        <div className="mw-actions">
          {embedded ? (
            <Link href={`/${portal}/tasks/${encodeURIComponent(id)}`} className="mw-btn" prefetch={false}>
              {t('فتح الصفحة الكاملة', 'Open full page')}
            </Link>
          ) : null}
          <a
            className="mw-btn"
            href={`/${locale}/${portal}/tasks/${encodeURIComponent(id)}/print`}
            target="_blank"
            rel="noreferrer"
          >
            {t('طباعة', 'Print')}
          </a>
          {canEditDetails ? (
            <button type="button" className="mw-btn" disabled={busy} onClick={() => setEditing(true)}>
              {t('تعديل البيانات', 'Edit details')}
            </button>
          ) : null}
        </div>
      </header>

      <ol className="mw-steps" aria-label={t('مراحل تنفيذ المهمة', 'Task workflow stages')}>
        {steps.map((step, index) => {
          const done = flow.stage === 'completed' || (currentStep >= 0 && index < currentStep);
          const current = flow.stage !== 'completed' && index === currentStep;
          return (
            <li
              key={step.label}
              className={done ? 'is-done' : current ? 'is-current' : ''}
              aria-current={current ? 'step' : undefined}
            >
              <span>{done ? '✓' : index + 1}</span>
              {step.label}
            </li>
          );
        })}
      </ol>

      {error && !action ? (
        <p className="mw-error" role="alert">
          {error}{' '}
          <button type="button" className="mw-link" onClick={() => setError(null)}>
            {t('إخفاء', 'Dismiss')}
          </button>
        </p>
      ) : null}
      {notice ? (
        <p className="mw-success" role="status">
          {notice}
        </p>
      ) : null}

      <div className="mw-detail tw-detail__grid">
        <div className="mw-detail__main">
          <nav className="mw-tabs" aria-label={t('أقسام المهمة', 'Task sections')}>
            {(
              [
                ['overview', t('نظرة عامة', 'Overview')],
                ['activity', `${t('المحادثة والسجل', 'Discussion and history')} (${comments.length})`],
                ['files', `${t('المرفقات', 'Attachments')} (${task.files.length})`],
                ['team', `${t('الفريق والروابط', 'Team and links')} (${task.followers.length})`],
                ['report', `${t('تقرير الإنجاز', 'Completion report')}${flow.reports.length ? ` (${flow.reports.length})` : ''}`],
              ] as Array<[Tab, string]>
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={tab === key ? 'is-active' : ''}
                aria-pressed={tab === key}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </nav>

          {tab === 'overview' ? (
            <>
              <dl className="mw-facts tw-card">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>

              <section className="tw-card">
                <div className="mw-between tw-row">
                  <h2>{t('تفاصيل المهمة', 'Task details')}</h2>
                  <button
                    type="button"
                    className="mw-btn tw-ai-btn"
                    disabled={aiBusy}
                    onClick={() => void assist('summary')}
                  >
                    {aiBusy ? t('جارٍ التحليل…', 'Analyzing…') : t('✦ تحليل المهمة بالذكاء الاصطناعي', '✦ Analyze task with AI')}
                  </button>
                </div>
                {task.description ? (
                  <>
                    <TaskText text={task.description} ar={ar} className="tw-description" />
                    {!task.description.includes('— العربية —') ? (
                      <TranslatableNote text={task.description} locale={locale} />
                    ) : null}
                  </>
                ) : (
                  <p className="mw-muted">{t('لا يوجد وصف إضافي.', 'No additional description.')}</p>
                )}
                {flow.instructions ? (
                  <div className="tw-subsection">
                    <h3>{t('تعليمات الإدارة', 'Management instructions')}</h3>
                    <TaskText text={flow.instructions} ar={ar} />
                  </div>
                ) : null}
                {task.tags.length ? (
                  <div className="tw-chips">
                    {task.tags.map((tag) => (
                      <span className="tw-chip" key={tag}>
                        #{tag}
                      </span>
                    ))}
                  </div>
                ) : null}
                {summary ? (
                  <div className="tw-ai">
                    <div className="mw-between tw-row">
                      <strong>{t('✦ ملخص الذكاء الاصطناعي', '✦ AI summary')}</strong>
                      <button type="button" className="mw-link" onClick={() => setSummary(null)}>
                        {t('إخفاء', 'Hide')}
                      </button>
                    </div>
                    <p>{summary.summary}</p>
                    {summary.risks.length ? (
                      <div>
                        <span className="mw-label">{t('نقاط تحتاج إلى انتباه', 'Points of attention')}</span>
                        <ul>
                          {summary.risks.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {summary.nextSteps.length ? (
                      <div>
                        <span className="mw-label">{t('الخطوات المقترحة', 'Suggested next steps')}</span>
                        <ul>
                          {summary.nextSteps.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </section>

              <section className="tw-card">
                <div className="mw-between tw-row">
                  <h2>{t('المهام الفرعية', 'Subtasks')}</h2>
                  <div className="mw-inline">
                    <TaskProgress done={task.checklistDone} total={task.checklistTotal} ar={ar} />
                    {data.canAddChecklist ? (
                      <button
                        type="button"
                        className="mw-btn tw-ai-btn"
                        disabled={aiBusy}
                        onClick={() => void assist('plan')}
                      >
                        {t('✦ اقتراح خطوات', '✦ Suggest steps')}
                      </button>
                    ) : null}
                  </div>
                </div>
                {task.checklist.length ? (
                  <ul className="tw-checks">
                    {task.checklist.map((item, index) => (
                      <li key={`${index}-${item.label}`} className={item.done ? 'is-done' : ''}>
                        <label>
                          <input
                            type="checkbox"
                            checked={item.done}
                            disabled={busy || !data.canEditChecklist}
                            onChange={(event) =>
                              void mutate('edit', {
                                kind: 'check',
                                index,
                                label: item.label,
                                done: event.target.checked,
                              })
                            }
                          />
                          <span dir="auto">{item.label}</span>
                        </label>
                        {manager && !closed && flow.stage !== 'review' ? (
                          <button
                            type="button"
                            className="mw-link tw-remove"
                            disabled={busy}
                            aria-label={t(`حذف ${item.label}`, `Remove ${item.label}`)}
                            onClick={() =>
                              void mutate('edit', {
                                kind: 'remove_check',
                                index,
                                label: item.label,
                              })
                            }
                          >
                            ×
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mw-muted">{t('لم تُضف مهام فرعية.', 'No subtasks have been added.')}</p>
                )}
                {data.canAddChecklist ? (
                  <form
                    className="tw-inline-form"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (!subtask.trim()) return;
                      if (
                        await mutate('edit', {
                          kind: 'add_checks',
                          items: subtask.split('\n').map((line) => line.trim()).filter(Boolean),
                        })
                      )
                        setSubtask('');
                    }}
                  >
                    <input
                      value={subtask}
                      maxLength={200}
                      onChange={(event) => setSubtask(event.target.value)}
                      placeholder={t('إضافة مهمة فرعية…', 'Add a subtask…')}
                      aria-label={t('مهمة فرعية جديدة', 'New subtask')}
                      disabled={busy}
                    />
                    <button type="submit" className="mw-btn" disabled={busy || !subtask.trim()}>
                      {t('إضافة', 'Add')}
                    </button>
                  </form>
                ) : null}
                {plan ? (
                  <div className="tw-ai">
                    <strong>{t('✦ الخطوات المقترحة', '✦ Suggested steps')}</strong>
                    <ul>
                      {plan.checklist
                        .filter((item) => !task.checklist.some((check) => check.label === item))
                        .map((item, index) => (
                          <li key={index}>{item}</li>
                        ))}
                    </ul>
                    <div className="mw-actions">
                      <button
                        type="button"
                        className="mw-btn mw-btn--primary"
                        disabled={busy}
                        onClick={async () => {
                          const items = plan.checklist.filter(
                            (item) => !task.checklist.some((check) => check.label === item),
                          );
                          if (
                            !items.length ||
                            (await mutate('edit', { kind: 'add_checks', items }))
                          )
                            setPlan(null);
                        }}
                      >
                        {t('إضافة الخطوات', 'Add steps')}
                      </button>
                      <button type="button" className="mw-btn" onClick={() => setPlan(null)}>
                        {t('تجاهل', 'Discard')}
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            </>
          ) : null}

          {tab === 'activity' ? (
            <section className="tw-card">
              {info.viewer.canUpdate ? (
                <form
                  className="mw-form"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (!commentTranslation.ready || comment.trim().length < 2) return;
                    if (
                      await mutate('action', {
                        action: 'comment',
                        revision: data.revision,
                        note: comment.trim(),
                        translationToken: commentTranslation.translation?.token,
                        files: commentFiles,
                      })
                    ) {
                      setComment('');
                      setCommentFiles([]);
                    }
                  }}
                >
                  <TaskTextField
                    label={t('تعليق لفريق المهمة', 'Comment for the task team')}
                    value={comment}
                    onChange={setComment}
                    state={commentTranslation}
                    ar={ar}
                    disabled={busy}
                    rows={2}
                  />
                  <details className="tw-details">
                    <summary>{t('إضافة مرفقات إلى التعليق', 'Add attachments to comment')}</summary>
                    <TaskFilePicker
                      files={commentFiles}
                      onChange={setCommentFiles}
                      ar={ar}
                      disabled={busy}
                      onError={(caught) => setError(taskError(caught, ar))}
                    />
                  </details>
                  <div className="mw-actions mw-end">
                    <button
                      type="submit"
                      className="mw-btn mw-btn--primary"
                      disabled={busy || comment.trim().length < 2 || !commentTranslation.ready}
                    >
                      {t('إرسال التعليق', 'Send comment')}
                    </button>
                  </div>
                </form>
              ) : null}
              <ol className="mw-timeline tw-scroll">
                {[...visibleEvents].reverse().map((event) => (
                  <li
                    key={event.id}
                    className={
                      event.type === 'task.reply' || event.type === 'task.flow.comment'
                        ? 'tw-comment'
                        : ''
                    }
                  >
                    <div className="mw-between tw-row">
                      <strong>{eventLabel(event.type, ar)}</strong>
                      <small>{taskDate(event.at, ar)}</small>
                    </div>
                    {event.actorName ? <small>{event.actorName}</small> : null}
                    <TaskText text={event.note} ar={ar} />
                    {event.files.length ? (
                      <div className="tw-files">
                        {event.files.map((file) => (
                          <TaskAttachment
                            key={file.id}
                            taskId={id}
                            file={file}
                            ar={ar}
                            onError={(caught) => setError(taskError(caught, ar))}
                          />
                        ))}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {tab === 'files' ? (
            <section className="tw-card">
              <h2>{t('صور ومستندات المهمة', 'Task photos and documents')}</h2>
              {task.files.length ? (
                <div className="tw-files">
                  {task.files.map((file) => (
                    <TaskAttachment
                      key={file.id}
                      taskId={id}
                      file={file}
                      ar={ar}
                      onError={(caught) => setError(taskError(caught, ar))}
                    />
                  ))}
                </div>
              ) : (
                <p className="mw-muted">{t('لا توجد مرفقات.', 'No attachments.')}</p>
              )}
              {info.viewer.canUpdate && task.files.length < 8 ? (
                <div className="mw-secondary">
                  <TaskFilePicker
                    files={uploads}
                    onChange={setUploads}
                    ar={ar}
                    disabled={busy}
                    onError={(caught) => setError(taskError(caught, ar))}
                  />
                  {uploads.length ? (
                    <div className="mw-actions mw-end">
                      <button
                        type="button"
                        className="mw-btn mw-btn--primary"
                        disabled={busy}
                        onClick={async () => {
                          if (await mutate('edit', { kind: 'file', files: uploads }))
                            setUploads([]);
                        }}
                      >
                        {t('حفظ المرفقات', 'Save attachments')}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {tab === 'team' ? (
            <>
              <section className="tw-card">
                <h2>{t('فريق المهمة', 'Task team')}</h2>
                <ul className="tw-list">
                  {task.assigneeId &&
                  !task.followers.some((person) => person.userId === task.assigneeId) ? (
                    <li>
                      <strong>{task.assigneeName}</strong>
                      <span className="mw-muted">{t('المسؤول', 'Responsible')}</span>
                    </li>
                  ) : null}
                  {task.followers.map((person) => {
                    const duty =
                      person.userId === task.assigneeId
                        ? 'lead'
                        : person.duty === 'lead'
                          ? 'supervisor'
                          : person.duty;
                    return (
                      <li key={person.userId}>
                        <strong>
                          {info.workload.find((p) => p.userId === person.userId)?.name ||
                            task.people.find((p) => p.userId === person.userId)?.name ||
                            person.name}
                        </strong>
                        <span className="mw-inline">
                          <span className="mw-muted">
                            {DUTIES[duty]?.[ar ? 0 : 1] ?? duty}
                          </span>
                          {manager && !closed && person.userId !== task.assigneeId ? (
                            <button
                              type="button"
                              className="mw-link"
                              disabled={busy}
                              onClick={() =>
                                void mutate('edit', {
                                  kind: 'remove_member',
                                  userId: person.userId,
                                })
                              }
                            >
                              {t('إزالة', 'Remove')}
                            </button>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {!task.assigneeId && !task.followers.length ? (
                  <p className="mw-muted">{t('لم يُحدد فريق للمهمة بعد.', 'No task team has been assigned yet.')}</p>
                ) : null}
                {manager && !closed ? (
                  <form
                    className="mw-form mw-secondary"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      if (!memberId && !memberEmail.trim()) return;
                      if (
                        await mutate(
                          'members',
                          memberEmail.trim()
                            ? { email: memberEmail.trim(), duty: memberDuty }
                            : { userId: memberId, duty: memberDuty },
                          t('أُضيف العضو إلى فريق المهمة.', 'Member added to the task team.'),
                        )
                      ) {
                        setMemberId('');
                        setMemberEmail('');
                      }
                    }}
                  >
                    <div className="tw-three">
                      <label>
                        <span>{t('عضو الفريق', 'Team member')}</span>
                        <select
                          value={memberId}
                          onChange={(event) => {
                            setMemberId(event.target.value);
                            setMemberEmail('');
                          }}
                        >
                          <option value="">{t('اختر عضواً', 'Choose a member')}</option>
                          {info.workload
                            .filter((person) => person.userId !== task.assigneeId)
                            .map((person) => (
                              <option key={person.userId} value={person.userId}>
                                {person.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        <span>{t('أو البريد الإلكتروني', 'Or email address')}</span>
                        <input
                          type="email"
                          dir="ltr"
                          value={memberEmail}
                          onChange={(event) => setMemberEmail(event.target.value)}
                        />
                      </label>
                      <label>
                        <span>{t('الدور', 'Role')}</span>
                        <select
                          value={memberDuty}
                          onChange={(event) => setMemberDuty(event.target.value)}
                        >
                          {['executor', 'supervisor', 'viewer'].map((duty) => (
                            <option key={duty} value={duty}>
                              {DUTIES[duty]![ar ? 0 : 1]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="mw-actions mw-end">
                      <button
                        type="submit"
                        className="mw-btn"
                        disabled={busy || (!memberId && !memberEmail.trim())}
                      >
                        {t('إضافة إلى الفريق', 'Add to team')}
                      </button>
                    </div>
                  </form>
                ) : null}
              </section>

              <section className="tw-card">
                <h2>{t('الارتباطات', 'Links')}</h2>
                <TaskLinks data={data} locale={locale} portal={portal} />
                {!task.subject && info.viewer.canUpdate && !closed ? (
                  <form
                    className="mw-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!linkId) return;
                      void mutate('link', {
                        kind: linkKind,
                        id: linkId,
                        ...(linkKind === 'unit' && linkProperty ? { propertyId: linkProperty } : {}),
                      });
                    }}
                  >
                    <div className="tw-three">
                      <label>
                        <span>{t('نوع الارتباط', 'Link type')}</span>
                        <select
                          value={linkKind}
                          onChange={(event) => {
                            setLinkKind(event.target.value as typeof linkKind);
                            setLinkId('');
                          }}
                        >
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
                            value={linkProperty}
                            onChange={(event) => {
                              setLinkProperty(event.target.value);
                              setLinkId('');
                            }}
                          >
                            <option value="">{t('اختر المبنى', 'Choose a building')}</option>
                            {task.properties.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                      <label>
                        <span>{t('الربط مع', 'Link to')}</span>
                        <select
                          required
                          value={linkId}
                          onChange={(event) => setLinkId(event.target.value)}
                        >
                          <option value="">{t('اختر…', 'Choose…')}</option>
                          {(linkKind === 'property'
                            ? task.properties
                            : linkKind === 'party'
                              ? task.parties
                              : task.units.filter((item) => item.propertyId === linkProperty)
                          ).map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="mw-actions mw-end">
                      <button type="submit" className="mw-btn" disabled={busy || !linkId}>
                        {t('حفظ الارتباط', 'Save link')}
                      </button>
                    </div>
                  </form>
                ) : null}
                <div className="mw-actions mw-secondary">
                  {task.canLegal && !task.legalCase ? (
                    <button type="button" className="mw-btn" onClick={() => setAction('legal')}>
                      {t('فتح قضية قانونية', 'Open legal case')}
                    </button>
                  ) : null}
                  {closed && task.canReopen ? (
                    <button type="button" className="mw-btn" onClick={() => setAction('followup')}>
                      {t('إنشاء مهمة متابعة منفصلة', 'Create separate follow-up task')}
                    </button>
                  ) : null}
                </div>
              </section>
            </>
          ) : null}

          {tab === 'report' ? (
            <section className="tw-card">
              <h2>{t('تقرير إنجاز المهمة', 'Task completion report')}</h2>
              {flow.reports.length ? (
                [...flow.reports].reverse().map((report) => (
                  <div className="mw-closure tw-report" key={`${report.cycle}-${report.closedAt}`}>
                    <div className="mw-between tw-row">
                      <strong>{t(`دورة التنفيذ ${report.cycle}`, `Cycle ${report.cycle}`)}</strong>
                      <small>{taskDate(report.closedAt, ar)}</small>
                    </div>
                    <TaskText text={report.resolution} ar={ar} />
                    <dl className="mw-facts">
                      <div><dt>{t('المسؤول', 'Assignee')}</dt><dd>{report.assigneeName || '—'}</dd></div>
                      <div><dt>{t('أغلقها', 'Closed by')}</dt><dd>{report.closedBy || '—'}</dd></div>
                      <div><dt>{t('وقت التنفيذ', 'Work time')}</dt><dd>{taskDuration(report.workSeconds, ar)}</dd></div>
                      <div>
                        <dt>{t('الالتزام بالموعد', 'Deadline')}</dt>
                        <dd className={report.lateSeconds ? 'tw-late' : ''}>
                          {!report.dueAt
                            ? '—'
                            : report.lateSeconds
                              ? t(
                                  `تأخر ${taskDuration(report.lateSeconds, true)}`,
                                  `Late by ${taskDuration(report.lateSeconds, false)}`,
                                )
                              : t('في الموعد', 'On time')}
                        </dd>
                      </div>
                      <div><dt>{t('المهام الفرعية', 'Subtasks')}</dt><dd>{report.checklistDone}/{report.checklistTotal}</dd></div>
                      <div><dt>{t('مرات التعليق', 'Times on hold')}</dt><dd>{report.holds}</dd></div>
                      <div><dt>{t('مرات الإعادة للتنفيذ', 'Returns for rework')}</dt><dd>{report.returns}</dd></div>
                      <div><dt>{t('المرفقات', 'Attachments')}</dt><dd>{report.files}</dd></div>
                      <div>
                        <dt>{t('التقييم', 'Rating')}</dt>
                        <dd>{report.rating ? `${'★'.repeat(report.rating)} ${report.rating}/5` : t('لم تُقيّم بعد', 'Not rated yet')}</dd>
                      </div>
                    </dl>
                    {report.ratingComment ? <TaskText text={report.ratingComment} ar={ar} /> : null}
                  </div>
                ))
              ) : (
                <p className="mw-muted">
                  {flow.stage === 'completed'
                    ? t('أُغلقت هذه المهمة قبل تفعيل تقارير الإنجاز.', 'This task was closed before completion reports were introduced.')
                    : t('يحفظ النظام تقرير الإنجاز تلقائياً عند اعتماد الإدارة لإغلاق المهمة.', 'The system automatically saves a completion report when management approves closure.')}
                </p>
              )}
            </section>
          ) : null}
        </div>

        <aside className="mw-detail__side tw-side">
          <div className="mw-between tw-row">
            <h2>{t('الخطوة التالية', 'Next step')}</h2>
            <span className="tw-live">
              <i />
              {t('تحديث مباشر', 'Live updates')}
            </span>
          </div>
          <p>{GUIDANCE[flow.stage][ar ? 0 : 1]}</p>
          {flow.stage === 'on_hold' && flow.holdReason ? (
            <div className="mw-warning">
              <TaskText text={flow.holdReason} ar={ar} />
            </div>
          ) : null}
          {flow.stage === 'review' && flow.resolution ? (
            <div className="tw-subsection">
              <h3>{t('وصف الإنجاز', 'Completion details')}</h3>
              <TaskText text={flow.resolution} ar={ar} />
            </div>
          ) : null}
          {mainAction === 'submit' && task.checklistDone < task.checklistTotal ? (
            <p className="mw-warning">
              {t(
                `تبقّى ${task.checklistTotal - task.checklistDone} من المهام الفرعية.`,
                `${task.checklistTotal - task.checklistDone} subtasks remaining.`,
              )}
            </p>
          ) : null}
          {mainAction ? (
            <button
              type="button"
              className="mw-btn mw-btn--primary tw-main-action"
              disabled={busy}
              onClick={() => choose(mainAction)}
            >
              {mainAction === 'schedule' && flow.stage !== 'approved'
                ? t('تعديل الموعد أو المسؤول', 'Change schedule or assignee')
                : ar
                  ? TASK_ACTIONS[mainAction].ar
                  : TASK_ACTIONS[mainAction].en}
            </button>
          ) : null}
          {secondary.length ? (
            <div className="tw-secondary-actions">
              {secondary.map((item) => (
                <button
                  type="button"
                  key={item}
                  className={`mw-btn${item === 'cancel' || item === 'reject' ? ' mw-btn--danger' : ''}`}
                  disabled={busy}
                  onClick={() => choose(item)}
                >
                  {item === 'schedule'
                    ? t('تعديل الموعد أو المسؤول', 'Change schedule or assignee')
                    : ar
                      ? TASK_ACTIONS[item].ar
                      : TASK_ACTIONS[item].en}
                </button>
              ))}
            </div>
          ) : null}
          <div className="mw-actions">
            {tab !== 'activity' && info.viewer.canUpdate ? (
              <button type="button" className="mw-btn" onClick={() => setTab('activity')}>
                {t('إضافة تعليق', 'Add comment')}
              </button>
            ) : null}
            {manager && !closed && task.assigneeId && task.assigneeId !== info.viewer.userId ? (
              <button
                type="button"
                className="mw-btn"
                disabled={busy}
                onClick={() =>
                  void mutate(
                    'remind',
                    {},
                    t('أُرسل التذكير إلى المسؤول.', 'Reminder sent to the assignee.'),
                  )
                }
              >
                {t('تذكير المسؤول', 'Remind assignee')}
              </button>
            ) : null}
          </div>

          <div className="mw-secondary">
            <h3>{t('الموقع والارتباطات', 'Location and links')}</h3>
            {property || unit || task.place.party || task.maintenanceRequestId || task.related.length || task.legalCase ? (
              <TaskLinks data={data} locale={locale} portal={portal} compact />
            ) : (
              <p className="mw-muted">{t('مهمة عامة غير مرتبطة بمبنى.', 'General task with no linked building.')}</p>
            )}
            {info.maintenance ? (
              <p className="mw-muted">
                {t('حالة بلاغ الصيانة: ', 'Maintenance report status: ')}
                {MAINTENANCE_STAGES[info.maintenance.stage as MaintenanceStage]?.[ar ? 'ar' : 'en'] ??
                  info.maintenance.status}
              </p>
            ) : null}
          </div>

          <div className="mw-secondary">
            <div className="mw-between tw-row">
              <h3>{t('آخر النشاطات', 'Recent activity')}</h3>
              <button type="button" className="mw-link" onClick={() => setTab('activity')}>
                {t('عرض الكل', 'View all')}
              </button>
            </div>
            <ul className="tw-recent">
              {[...visibleEvents]
                .reverse()
                .slice(0, 3)
                .map((event) => (
                  <li key={event.id}>
                    <strong>{eventLabel(event.type, ar)}</strong>
                    <small>
                      {event.actorName ? `${event.actorName} · ` : ''}
                      {taskDate(event.at, ar)}
                    </small>
                  </li>
                ))}
            </ul>
          </div>
        </aside>
      </div>

      {action ? (
        <TaskActionDialog
          key={action}
          data={data}
          action={action}
          locale={locale}
          onClose={() => {
            setAction(null);
            setError(null);
          }}
          onDone={(next) => {
            setAction(null);
            setError(null);
            if (next) {
              setData(next);
              if (next.info.flow.stage === 'completed' && action === 'accept') setTab('report');
            }
            setNotice(t('تم حفظ الإجراء.', 'Action saved.'));
          }}
          onFollowUp={(nextId) => {
            setAction(null);
            router.push(`/${portal}/tasks/${encodeURIComponent(nextId)}`);
          }}
          onRefresh={load}
        />
      ) : null}
      {editing ? (
        <TaskEditDialog
          data={data}
          ar={ar}
          busy={busy}
          error={error}
          onClose={() => setEditing(false)}
          onSave={async (body) => {
            if (await mutate('edit', { kind: 'details', ...body })) setEditing(false);
          }}
        />
      ) : null}
    </article>
  );
}

function TaskLinks({
  data,
  locale,
  portal,
  compact = false,
}: {
  data: TaskWorkflowDetail;
  locale: 'ar' | 'en';
  portal: PortalRole;
  compact?: boolean;
}) {
  const ar = locale === 'ar';
  const { task, info } = data;
  const property =
    (ar ? data.place.propertyAr || data.place.propertyEn : data.place.propertyEn || data.place.propertyAr) ||
    task.place.property?.label;
  const unit =
    (ar ? data.place.unitAr || data.place.unitEn : data.place.unitEn || data.place.unitAr) ||
    task.place.unit?.label;
  return (
    <div className={compact ? 'tw-links tw-links--stack' : 'tw-links'}>
      {task.place.property ? (
        <Link href={`/${portal}/properties/${encodeURIComponent(task.place.property.id)}`} prefetch={false}>
          {ar ? 'المبنى: ' : 'Building: '}
          {property}
        </Link>
      ) : null}
      {task.place.unit ? (
        <span>
          {ar ? 'الوحدة: ' : 'Unit: '}
          {unit}
        </span>
      ) : null}
      {task.place.party ? (
        <Link href={`/${portal}/contacts/${encodeURIComponent(task.place.party.id)}`} prefetch={false}>
          {ar ? 'الطرف: ' : 'Contact: '}
          {task.place.party.label}
        </Link>
      ) : null}
      {info.maintenance ? (
        <Link
          href={`/owner/maintenance?focus=${encodeURIComponent(info.maintenance.id)}`}
          prefetch={false}
        >
          {ar ? 'بلاغ الصيانة: ' : 'Maintenance report: '}
          <bdi dir="ltr">{info.maintenance.reference}</bdi>
        </Link>
      ) : null}
      {task.legalCase ? (
        <Link href={`/${portal}/legal/${encodeURIComponent(task.legalCase.id)}`} prefetch={false}>
          {ar ? 'قضية قانونية: ' : 'Legal case: '}
          <bdi dir="ltr">{task.legalCase.reference}</bdi>
        </Link>
      ) : null}
      {task.related.map((related) => (
        <Link
          key={related.id}
          href={`/${portal}/tasks/${encodeURIComponent(related.id)}`}
          prefetch={false}
        >
          {related.relation === 'previous' ? (ar ? 'المهمة السابقة: ' : 'Previous task: ') : ar ? 'مهمة المتابعة: ' : 'Follow-up: '}
          <bdi dir="ltr">{related.reference}</bdi>
          {' · '}
          {taskStatusLabel(related.status, locale)}
        </Link>
      ))}
    </div>
  );
}

function TaskEditDialog({
  data,
  ar,
  busy,
  error,
  onClose,
  onSave,
}: {
  data: TaskWorkflowDetail;
  ar: boolean;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [priority, setPriority] = useState(data.task.priority);
  const [category, setCategory] = useState(data.task.category);
  const [tags, setTags] = useState(data.task.tags.join(', '));
  return (
    <TaskDialog title={ar ? 'تعديل بيانات المهمة' : 'Edit task details'} ar={ar} narrow onClose={onClose}>
      <form
        className="mw-form"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave({
            priority,
            category,
            tags: tags.split(/[,،]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 12),
          });
        }}
      >
        {error ? <p className="mw-error" role="alert">{error}</p> : null}
        <div className="mw-two">
          <label>
            <span>{ar ? 'الأولوية' : 'Priority'}</span>
            <select value={priority} onChange={(event) => setPriority(event.target.value)}>
              {Object.entries(TASK_PRIORITY_LABEL).map(([key, label]) => (
                <option key={key} value={key}>{ar ? label.ar : label.en}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{ar ? 'التصنيف' : 'Category'}</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              {!Object.prototype.hasOwnProperty.call(TASK_CATEGORIES, category) ? (
                <option value={category}>{category}</option>
              ) : null}
              {Object.entries(TASK_CATEGORIES).map(([key, label]) => (
                <option key={key} value={key}>{ar ? label.ar : label.en}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          <span>{ar ? 'الوسوم (افصل بينها بفاصلة)' : 'Tags (separate with commas)'}</span>
          <input value={tags} onChange={(event) => setTags(event.target.value)} />
        </label>
        <div className="mw-actions mw-end">
          <button type="button" className="mw-btn" onClick={onClose} disabled={busy}>
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          <button type="submit" className="mw-btn mw-btn--primary" disabled={busy}>
            {ar ? 'حفظ' : 'Save'}
          </button>
        </div>
      </form>
    </TaskDialog>
  );
}

export function defaultTaskTimes(days = 0): { startsAt: string; dueAt: string } {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const due = new Date(start.getTime() + (days > 0 ? days * 24 : 2) * 60 * 60_000);
  return { startsAt: taskLocalInput(start), dueAt: taskLocalInput(due) };
}

function TaskActionDialog({
  data,
  action,
  locale,
  onClose,
  onDone,
  onFollowUp,
  onRefresh,
}: {
  data: TaskWorkflowDetail;
  action: TaskAction | 'followup' | 'legal';
  locale: 'ar' | 'en';
  onClose: () => void;
  onDone: (next: TaskWorkflowDetail) => void;
  onFollowUp: (id: string) => void;
  onRefresh: () => Promise<void>;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const { task, info } = data;
  const [defaults] = useState(() => defaultTaskTimes());
  const [note, setNote] = useState('');
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? '');
  const [startsAt, setStartsAt] = useState(
    task.startsAt ? taskLocalInput(task.startsAt) : defaults.startsAt,
  );
  const [dueAt, setDueAt] = useState(() => {
    if (task.dueAt) return taskLocalInput(task.dueAt);
    const start = task.startsAt ? new Date(task.startsAt) : parseTaskLocal(defaults.startsAt)!;
    return taskLocalInput(new Date(start.getTime() + 2 * 60 * 60_000));
  });
  const [priority, setPriority] = useState(task.priority);
  const [rating, setRating] = useState(0);
  const [files, setFiles] = useState<TaskUpload[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(data.revision);
  const [lawyerId, setLawyerId] = useState(task.lawyers[0]?.id ?? '');
  const [suggestion, setSuggestion] = useState('');
  const translation = useTaskTranslation(task.id, note);

  const title =
    action === 'followup'
      ? t('إنشاء مهمة متابعة منفصلة', 'Create separate follow-up task')
      : action === 'legal'
        ? t('فتح قضية قانونية', 'Open legal case')
        : ar
          ? TASK_ACTIONS[action].ar
          : TASK_ACTIONS[action].en;
  const required =
    action === 'followup' ||
    (action !== 'legal' && TASK_ACTIONS[action].note === 'required');
  const noteLabel =
    action === 'schedule'
      ? t('تعليمات للمسؤول (اختياري)', 'Instructions for the assignee (optional)')
      : action === 'submit'
        ? t('وصف ما تم إنجازه', 'Description of completed work')
        : action === 'accept' || action === 'rate'
          ? t('ملاحظات التقييم (اختياري)', 'Review notes (optional)')
          : action === 'legal'
            ? t('ملاحظات القضية (اختياري)', 'Case notes (optional)')
            : t('السبب', 'Reason');

  const start = parseTaskLocal(startsAt);
  const end = parseTaskLocal(dueAt);
  const conflicts =
    action === 'schedule' && assigneeId && start && end
      ? info.conflicts.filter((other) => {
          if (other.assigneeId !== assigneeId) return false;
          const otherStart = other.startsAt ? new Date(other.startsAt).getTime() : null;
          const otherEnd = other.dueAt ? new Date(other.dueAt).getTime() : null;
          if (otherStart !== null && otherEnd !== null)
            return start.getTime() < otherEnd && otherStart < end.getTime();
          const point = otherStart ?? otherEnd;
          return point !== null && point >= start.getTime() && point <= end.getTime();
        })
      : [];

  async function suggest() {
    setBusy(true);
    setError(null);
    try {
      if (action === 'submit') {
        const result = await taskPost<{ text: string }>(taskApi(task.id, 'assist'), {
          mode: 'draft_report',
          locale,
        });
        setNote(result.text);
      } else {
        const result = await taskPost<TaskAiPlan>(taskApi(task.id, 'assist'), {
          mode: 'plan',
          locale,
        });
        if (result.assigneeId) setAssigneeId(result.assigneeId);
        const times = defaultTaskTimes(result.suggestedDays);
        setStartsAt(times.startsAt);
        setDueAt(times.dueAt);
        setPriority(result.priority);
        setSuggestion(result.reason);
      }
    } catch (caught) {
      setError(taskError(caught, ar));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (busy) return;
    setError(null);
    if (required && note.trim().length < 5) {
      setError(taskError(new Error('tw_reason'), ar));
      return;
    }
    if (!translation.ready) {
      setError(taskError(new Error('tw_translation'), ar));
      return;
    }
    if (action === 'schedule' && (!assigneeId || !start || !end || end <= start)) {
      setError(taskError(new Error('tw_schedule'), ar));
      return;
    }
    if (action === 'rate' && !rating) {
      setError(t('اختر التقييم من 1 إلى 5.', 'Choose a rating from 1 to 5.'));
      return;
    }
    setBusy(true);
    try {
      const common = {
        note: note.trim(),
        translationToken: translation.translation?.token,
      };
      if (action === 'followup') {
        const result = await taskPost<{ id: string }>(taskApi(task.id, 'followup'), common);
        onFollowUp(result.id);
        return;
      }
      if (action === 'legal') {
        onDone(
          await taskPost<TaskWorkflowDetail>(taskApi(task.id, 'legal'), {
            ...common,
            lawyerPartyId: lawyerId || null,
          }),
        );
        return;
      }
      const next = await taskPost<TaskWorkflowDetail>(taskApi(task.id, 'action'), {
        ...common,
        action,
        revision,
        ...(action === 'schedule' ? { assigneeId, startsAt, dueAt, priority } : {}),
        ...(action === 'accept' || action === 'rate' ? { rating: rating || null } : {}),
        files,
      });
      onDone(next);
    } catch (caught) {
      setError(taskError(caught, ar));
      if (['tw_conflict', 'tw_state'].includes(taskErrorCode(caught))) {
        await onRefresh();
        setConflict(true);
      }
    } finally {
      setBusy(false);
    }
  }

  const [conflict, setConflict] = useState(false);

  return (
    <TaskDialog
      title={title}
      subtitle={
        <>
          <bdi dir="ltr">{task.reference}</bdi>
          <span>{taskTitle({ title: task.title, titleTranslation: info.flow.titleTranslation }, ar)}</span>
        </>
      }
      ar={ar}
      narrow={action !== 'schedule'}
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
        {error ? (
          <p className="mw-error" role="alert">
            {error}
          </p>
        ) : null}
        {conflict ? (
          <div className="mw-actions">
            <TaskBadge stage={info.flow.stage} ar={ar} />
            <button
              type="button"
              className="mw-btn"
              onClick={() => {
                setRevision(data.revision);
                setConflict(false);
                setError(null);
              }}
            >
              {t('راجعت التحديث، متابعة', 'I reviewed the update, continue')}
            </button>
          </div>
        ) : null}

        {action === 'schedule' ? (
          <>
            <div className="mw-between tw-row">
              <p className="mw-muted">
                {t(
                  'سيصل الموعد إلى المسؤول بالبريد الإلكتروني، بتوقيت سلطنة عُمان.',
                  'The assignee will receive the schedule by email, in Oman time.',
                )}
              </p>
              <button type="button" className="mw-btn tw-ai-btn" disabled={busy} onClick={() => void suggest()}>
                {t('✦ اقتراح المسؤول والموعد', '✦ Suggest assignee and schedule')}
              </button>
            </div>
            <div className="mw-two">
              <label>
                <span>{t('المسؤول عن التنفيذ', 'Responsible assignee')} *</span>
                <select required value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)} disabled={busy}>
                  <option value="">{t('اختر المسؤول', 'Choose an assignee')}</option>
                  {info.workload.map((person) => (
                    <option key={person.userId} value={person.userId}>
                      {person.name} — {t(`${person.openTasks ?? 0} مهام مفتوحة`, `${person.openTasks ?? 0} open tasks`)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('الأولوية', 'Priority')}</span>
                <select value={priority} onChange={(event) => setPriority(event.target.value)} disabled={busy}>
                  {Object.entries(TASK_PRIORITY_LABEL).map(([key, label]) => (
                    <option key={key} value={key}>{ar ? label.ar : label.en}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t('وقت البدء', 'Start time')} *</span>
                <input type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} disabled={busy} />
              </label>
              <label>
                <span>{t('وقت الاستحقاق', 'Due time')} *</span>
                <input type="datetime-local" required min={startsAt || undefined} value={dueAt} onChange={(event) => setDueAt(event.target.value)} disabled={busy} />
              </label>
            </div>
            {suggestion ? <p className="tw-ai">✦ {suggestion}</p> : null}
            {conflicts.length ? (
              <div className="mw-warning">
                <strong>{t('لدى المسؤول مهام أخرى في الفترة نفسها:', 'The assignee has other tasks during this period:')}</strong>
                <ul className="tw-plain-list">
                  {conflicts.slice(0, 4).map((item) => (
                    <li key={item.id}>
                      <bdi dir="ltr">{item.reference}</bdi> · {item.title}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}

        {action === 'accept' && info.flow.resolution ? (
          <div className="tw-subsection">
            <h3>{t('وصف الإنجاز', 'Completion details')}</h3>
            <TaskText text={info.flow.resolution} ar={ar} />
          </div>
        ) : null}
        {action === 'submit' ? (
          <div className="mw-between tw-row">
            <p className="mw-muted">
              {t('ستنتقل المهمة إلى الإدارة للمراجعة والاعتماد.', 'The task will go to management for review and approval.')}
            </p>
            <button type="button" className="mw-btn tw-ai-btn" disabled={busy} onClick={() => void suggest()}>
              {t('✦ صياغة وصف الإنجاز', '✦ Draft completion details')}
            </button>
          </div>
        ) : null}
        {action === 'reopen' ? (
          <p className="mw-muted">
            {t(
              'ستُعاد المهمة نفسها إلى مرحلة الجدولة، مع الاحتفاظ بتقارير الإنجاز السابقة.',
              'The same task will return to scheduling, and previous completion reports will be kept.',
            )}
          </p>
        ) : null}
        {action === 'legal' ? (
          <label>
            <span>{t('المحامي', 'Lawyer')}</span>
            <select value={lawyerId} onChange={(event) => setLawyerId(event.target.value)}>
              <option value="">{t('بدون محامٍ محدد', 'No specific lawyer')}</option>
              {task.lawyers.map((lawyer) => (
                <option key={lawyer.id} value={lawyer.id}>{lawyer.name}</option>
              ))}
            </select>
          </label>
        ) : null}
        {action === 'accept' || action === 'rate' ? (
          <TaskRating value={rating} onChange={setRating} ar={ar} disabled={busy} />
        ) : null}
        <TaskTextField
          label={noteLabel}
          value={note}
          onChange={setNote}
          state={translation}
          ar={ar}
          required={required}
          disabled={busy}
        />
        {action === 'submit' || action === 'accept' ? (
          <TaskFilePicker
            files={files}
            onChange={setFiles}
            ar={ar}
            disabled={busy}
            onError={(caught) => setError(taskError(caught, ar))}
            label={
              action === 'submit'
                ? t('صور أو مستندات تثبت الإنجاز (اختياري)', 'Photos or documents showing completion (optional)')
                : undefined
            }
          />
        ) : null}
        <div className="mw-actions mw-end">
          <button type="button" className="mw-btn" disabled={busy} onClick={onClose}>
            {t('رجوع', 'Back')}
          </button>
          <button
            type="submit"
            className={`mw-btn ${action === 'cancel' || action === 'reject' ? 'mw-btn--danger' : 'mw-btn--primary'}`}
            disabled={
              busy ||
              conflict ||
              !translation.ready ||
              (required && note.trim().length < 5) ||
              (action === 'rate' && !rating)
            }
          >
            {busy ? t('جارٍ الحفظ…', 'Saving…') : t('تأكيد وإرسال', 'Confirm and send')}
          </button>
        </div>
      </form>
    </TaskDialog>
  );
}
