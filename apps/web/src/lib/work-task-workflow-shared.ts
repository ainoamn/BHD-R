import type { WorkTaskChoice, WorkTaskDetail, WorkTaskSummary } from '@/lib/work-task-shared';

export type TaskStage =
  | 'draft'
  | 'new'
  | 'approved'
  | 'scheduled'
  | 'received'
  | 'in_progress'
  | 'on_hold'
  | 'review'
  | 'completed'
  | 'cancelled'
  | 'rejected';

export type TaskAction =
  | 'publish'
  | 'approve'
  | 'reject'
  | 'schedule'
  | 'receive'
  | 'start'
  | 'hold'
  | 'resume'
  | 'submit'
  | 'accept'
  | 'return'
  | 'cancel'
  | 'reopen'
  | 'rate'
  | 'comment';

type Tone = 'new' | 'warn' | 'info' | 'good' | 'bad' | 'muted';

export const TASK_STAGES: Record<TaskStage, { ar: string; en: string; tone: Tone }> = {
  draft: { ar: 'مسودة', en: 'Draft', tone: 'muted' },
  new: { ar: 'جديدة — بانتظار الاعتماد', en: 'New — awaiting approval', tone: 'new' },
  approved: { ar: 'معتمدة — بانتظار الجدولة', en: 'Approved — awaiting schedule', tone: 'info' },
  scheduled: { ar: 'مجدولة — بانتظار الاستلام', en: 'Scheduled — awaiting receipt', tone: 'info' },
  received: { ar: 'استلمها المسؤول', en: 'Received by assignee', tone: 'info' },
  in_progress: { ar: 'قيد التنفيذ', en: 'In progress', tone: 'info' },
  on_hold: { ar: 'معلقة', en: 'On hold', tone: 'warn' },
  review: { ar: 'بانتظار مراجعة الإدارة', en: 'Awaiting management review', tone: 'warn' },
  completed: { ar: 'مكتملة', en: 'Completed', tone: 'good' },
  cancelled: { ar: 'ملغاة', en: 'Cancelled', tone: 'muted' },
  rejected: { ar: 'مرفوضة', en: 'Rejected', tone: 'bad' },
};

export const TASK_CATEGORIES: Record<string, { ar: string; en: string }> = {
  general: { ar: 'عامة', en: 'General' },
  maintenance: { ar: 'صيانة', en: 'Maintenance' },
  accounting: { ar: 'محاسبة', en: 'Accounting' },
  collection: { ar: 'تحصيل', en: 'Collection' },
  leasing: { ar: 'تأجير وعقود', en: 'Leasing and contracts' },
  legal: { ar: 'قانونية', en: 'Legal' },
  administrative: { ar: 'إدارية', en: 'Administrative' },
  inspection: { ar: 'معاينة وتفتيش', en: 'Inspection' },
};

export function taskCategoryLabel(category: string, ar: boolean): string {
  const value = TASK_CATEGORIES[category];
  return value ? (ar ? value.ar : value.en) : category || (ar ? 'عامة' : 'General');
}

export type TaskReport = {
  cycle: number;
  closedAt: string;
  closedBy: string;
  assigneeName: string | null;
  resolution: string;
  workSeconds: number;
  holds: number;
  returns: number;
  checklistTotal: number;
  checklistDone: number;
  files: number;
  dueAt: string | null;
  lateSeconds: number;
  rating: number | null;
  ratingComment: string;
};

export type TaskFlow = {
  stage: TaskStage;
  titleTranslation?: string;
  status: string;
  assigneeId: string | null;
  version: number;
  cycle: number;
  receivedAt: string | null;
  startedAt: string | null;
  runningSince: string | null;
  workSeconds: number;
  resumeStage: TaskStage | null;
  holdReason: string;
  instructions: string;
  resolution: string;
  submittedAt?: string | null;
  holds: number;
  returns: number;
  reports: TaskReport[];
};

export type TaskViewer = {
  userId: string;
  manager: boolean;
  canUpdate: boolean;
  canCreate: boolean;
};

export type TaskPerson = {
  userId: string;
  name: string;
  roles?: string[];
  openTasks?: number;
};

export type TaskWorkflowInfo = {
  flow: TaskFlow;
  createdAt: string;
  updatedAt: string;
  creatorName: string | null;
  creatorId: string;
  viewer: TaskViewer;
  actions: TaskAction[];
  maintenance: { id: string; reference: string; stage: string; status: string } | null;
  workload: TaskPerson[];
  conflicts: Array<{
    id: string;
    reference: string;
    title: string;
    dueAt: string | null;
    startsAt?: string | null;
    assigneeId?: string | null;
  }>;
};

export type TaskListItem = WorkTaskSummary & {
  stage: TaskStage;
  assigneeId: string | null;
  creatorId: string;
  createdAt: string;
  updatedAt: string;
  propertyId: string | null;
  propertyAr: string | null;
  propertyEn: string | null;
  unitAr: string | null;
  unitEn: string | null;
  maintenanceRequestId: string | null;
  followerIds: string[];
  actions: TaskAction[];
  rating: number | null;
  workSeconds: number;
  runningSince: string | null;
  titleTranslation?: string | undefined;
};

export type TaskList = {
  items: TaskListItem[];
  people: TaskPerson[];
  viewer: TaskViewer;
  properties: WorkTaskChoice[];
  units: WorkTaskChoice[];
  parties: WorkTaskChoice[];
};

export type TaskWorkflowDetail = {
  task: WorkTaskDetail;
  info: TaskWorkflowInfo;
  revision: string;
  place: {
    propertyAr: string | null;
    propertyEn: string | null;
    unitAr: string | null;
    unitEn: string | null;
  };
  canEditChecklist: boolean;
  canAddChecklist: boolean;
};

export type TaskUpload = { name: string; data: string };

export type TaskAiPlan = {
  title: string;
  description: string;
  category: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  checklist: string[];
  suggestedDays: number;
  assigneeId: string | null;
  reason: string;
};

export type TaskAiSummary = {
  summary: string;
  risks: string[];
  nextSteps: string[];
};

export const TASK_ACTIONS: Record<
  TaskAction,
  { ar: string; en: string; note?: 'required' | 'optional'; primary?: boolean }
> = {
  publish: { ar: 'إرسال للاعتماد', en: 'Send for approval', primary: true },
  approve: { ar: 'اعتماد المهمة', en: 'Approve task', primary: true },
  reject: { ar: 'رفض المهمة', en: 'Reject task', note: 'required' },
  schedule: { ar: 'تحديد الموعد والمسؤول', en: 'Set schedule and assignee', note: 'optional', primary: true },
  receive: { ar: 'استلام المهمة', en: 'Receive task', primary: true },
  start: { ar: 'بدء التنفيذ', en: 'Start work', primary: true },
  hold: { ar: 'تعليق المهمة', en: 'Put on hold', note: 'required' },
  resume: { ar: 'استئناف التنفيذ', en: 'Resume work', primary: true },
  submit: { ar: 'إرسال الإنجاز للمراجعة', en: 'Submit for review', note: 'required', primary: true },
  accept: { ar: 'اعتماد الإنجاز وإغلاق المهمة', en: 'Approve and close task', note: 'optional', primary: true },
  return: { ar: 'إعادة المهمة للتنفيذ', en: 'Return for rework', note: 'required' },
  cancel: { ar: 'إلغاء المهمة', en: 'Cancel task', note: 'required' },
  reopen: { ar: 'إعادة فتح المهمة نفسها', en: 'Reopen the same task', note: 'required', primary: true },
  rate: { ar: 'تقييم الإنجاز', en: 'Rate completion', note: 'optional' },
  comment: { ar: 'تعليق', en: 'Comment', note: 'required' },
};

export const TASK_ERRORS: Record<string, [string, string]> = {
  tw_conflict: [
    'تغيّرت المهمة منذ فتحها. حدّثنا البيانات، راجعها ثم أعد المحاولة.',
    'The task changed since you opened it. The data has been refreshed; review it and try again.',
  ],
  tw_state: ['هذا الإجراء غير متاح في حالة المهمة الحالية.', 'This action is unavailable at the current task stage.'],
  tw_reason: ['اكتب توضيحاً من خمسة أحرف على الأقل.', 'Write an explanation of at least five characters.'],
  tw_translation: [
    'أكمل الترجمة الفورية بالذكاء الاصطناعي قبل الإرسال.',
    'Complete the live AI translation before sending.',
  ],
  tw_schedule: [
    'اختر المسؤول وحدد وقت البدء والاستحقاق، على أن يكون الاستحقاق بعد البدء.',
    'Choose an assignee and set start and due times, with the due time after the start.',
  ],
  tw_checklist: [
    'أكمل جميع المهام الفرعية قبل إرسال الإنجاز للمراجعة.',
    'Complete all subtasks before submitting for review.',
  ],
  tw_file: [
    'تعذّر حفظ المرفق. الحد الأقصى 8 مرفقات من الصور أو ملفات PDF، وحجم كل ملف حوالي 700 ك.ب.',
    'The attachment could not be saved. The limit is 8 images or PDF files of about 700 KB each.',
  ],
  tw_followup: [
    'توجد مهمة متابعة مفتوحة مرتبطة بهذه المهمة.',
    'An open follow-up task is linked to this task.',
  ],
  tw_checklist_limit: ['الحد الأقصى 40 مهمة فرعية.', 'The limit is 40 subtasks.'],
  tw_reminder: [
    'أُرسل تذكير قبل قليل. يمكنك إرسال تذكير آخر بعد عشر دقائق.',
    'A reminder was sent recently. You can send another after ten minutes.',
  ],
  link_locked: ['هذه المهمة مرتبطة بالفعل.', 'This task is already linked.'],
  team_email_invalid: ['البريد الإلكتروني غير صالح.', 'The email address is not valid.'],
  tw_ai: [
    'تعذّر الحصول على اقتراح من الذكاء الاصطناعي. حاول مرة أخرى.',
    'The AI suggestion could not be generated. Try again.',
  ],
  forbidden: ['ليست لديك صلاحية تنفيذ هذا الإجراء.', 'You do not have permission to perform this action.'],
  rate_limited: ['طلبات كثيرة؛ انتظر قليلاً ثم حاول مرة أخرى.', 'Too many requests. Wait a moment and try again.'],
};

export function taskClosed(stage: TaskStage): boolean {
  return stage === 'completed' || stage === 'cancelled' || stage === 'rejected';
}

export function taskObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function taskStatusFor(stage: TaskStage):
  | 'draft'
  | 'pending'
  | 'approved'
  | 'in_progress'
  | 'on_hold'
  | 'completed'
  | 'cancelled'
  | 'rejected' {
  switch (stage) {
    case 'new':
      return 'pending';
    case 'scheduled':
    case 'received':
      return 'approved';
    case 'review':
      return 'in_progress';
    default:
      return stage;
  }
}

export function deriveTaskFlow(
  task: { status: string; assignedToUserId: string | null },
  stored?: unknown,
): TaskFlow {
  const value = taskObject(stored);
  const saved =
    typeof value.stage === 'string' && Object.prototype.hasOwnProperty.call(TASK_STAGES, value.stage)
      ? (value as unknown as TaskFlow)
      : null;
  const base: TaskFlow = saved
    ? { ...saved, reports: Array.isArray(saved.reports) ? saved.reports : [] }
    : {
        stage: 'new',
        status: task.status,
        assigneeId: task.assignedToUserId,
        version: 0,
        cycle: 1,
        receivedAt: null,
        startedAt: null,
        runningSince: null,
        workSeconds: 0,
        resumeStage: null,
        holdReason: '',
        instructions: '',
        resolution: '',
        holds: 0,
        returns: 0,
        reports: [],
      };
  if (saved && saved.status === task.status) {
    if (
      saved.assigneeId !== task.assignedToUserId &&
      (saved.stage === 'scheduled' || saved.stage === 'received')
    ) {
      return {
        ...base,
        assigneeId: task.assignedToUserId,
        stage: task.assignedToUserId ? 'scheduled' : 'approved',
        receivedAt: null,
      };
    }
    return { ...base, assigneeId: task.assignedToUserId };
  }
  let stage: TaskStage;
  switch (task.status) {
    case 'draft':
      stage = 'draft';
      break;
    case 'approved':
      stage = task.assignedToUserId ? 'scheduled' : 'approved';
      break;
    case 'in_progress':
    case 'on_hold':
    case 'completed':
    case 'cancelled':
    case 'rejected':
      stage = task.status;
      break;
    default:
      stage = 'new';
  }
  return {
    ...base,
    stage,
    status: task.status,
    assigneeId: task.assignedToUserId,
    runningSince: stage === 'in_progress' ? base.runningSince : null,
    resumeStage: stage === 'on_hold' ? (base.resumeStage ?? 'in_progress') : null,
  };
}

export function availableTaskActions(
  flow: TaskFlow,
  viewer: TaskViewer,
  options: { creatorId?: string; executor?: boolean; openFollowUp?: boolean } = {},
): TaskAction[] {
  const manager = viewer.manager;
  const mine = Boolean(flow.assigneeId && flow.assigneeId === viewer.userId);
  const worker = viewer.canUpdate && (manager || mine || Boolean(options.executor));
  const actions: TaskAction[] = [];
  const add = (condition: boolean, action: TaskAction) => {
    if (condition) actions.push(action);
  };
  switch (flow.stage) {
    case 'draft':
      add(manager || (viewer.canUpdate && options.creatorId === viewer.userId), 'publish');
      break;
    case 'new':
      add(manager, 'approve');
      add(manager, 'reject');
      break;
    case 'approved':
      add(manager, 'schedule');
      add(manager, 'reject');
      break;
    case 'scheduled':
      add(viewer.canUpdate && mine, 'receive');
      add(manager, 'schedule');
      add(worker, 'hold');
      break;
    case 'received':
      add(worker, 'start');
      add(manager, 'schedule');
      add(worker, 'hold');
      break;
    case 'in_progress':
      add(worker, 'submit');
      add(worker, 'hold');
      add(manager, 'schedule');
      break;
    case 'on_hold':
      add(worker, 'resume');
      add(manager, 'schedule');
      break;
    case 'review':
      add(manager, 'accept');
      add(manager, 'return');
      break;
    case 'completed':
      add(manager && !options.openFollowUp, 'reopen');
      add(
        (manager || options.creatorId === viewer.userId) &&
          flow.reports.length > 0 &&
          flow.reports[flow.reports.length - 1]!.rating === null,
        'rate',
      );
      break;
    case 'cancelled':
    case 'rejected':
      add(manager && !options.openFollowUp, 'reopen');
      break;
  }
  add(manager && !taskClosed(flow.stage), 'cancel');
  if (viewer.canUpdate) add(true, 'comment');
  return actions;
}

export function taskDate(value: string | null | undefined, ar: boolean, time = true): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(ar ? 'ar-OM-u-nu-latn' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(time ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
  });
}

export function taskLocalInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() + 4 * 60 * 60_000).toISOString().slice(0, 16);
}

export function parseTaskLocal(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+04:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function taskDayKey(value: string | Date | null | undefined): string {
  return taskLocalInput(value).slice(0, 10);
}

export function taskDuration(seconds: number, ar: boolean): string {
  const value = Math.max(0, Math.round(seconds));
  const days = Math.floor(value / 86400);
  const hours = Math.floor((value % 86400) / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const parts: string[] = [];
  if (days) parts.push(ar ? `${days} يوم` : `${days} d`);
  if (hours) parts.push(ar ? `${hours} س` : `${hours} h`);
  if (minutes || !parts.length) parts.push(ar ? `${minutes} د` : `${minutes} min`);
  return parts.join(' ');
}

export function taskLocalized(text: string | null | undefined, ar: boolean): string {
  if (!text) return '';
  const match = text.match(/^— العربية —\n([\s\S]+?)\n— English —\n([\s\S]+)$/);
  if (match) return (ar ? match[1] : match[2]) ?? text;
  const parts = text.split(' | ');
  if (parts.length === 2) {
    const [a, b] = parts as [string, string];
    if (/[\u0600-\u06FF]/.test(a) && !/[\u0600-\u06FF]/.test(b)) return ar ? a : b;
  }
  return text;
}

export function taskOverdue(
  task: { dueAt: string | null; status: string },
  now = Date.now(),
): boolean {
  return Boolean(
    task.dueAt &&
      !['completed', 'cancelled', 'rejected'].includes(task.status) &&
      new Date(task.dueAt).getTime() < now,
  );
}

