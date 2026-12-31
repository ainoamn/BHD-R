'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { ApiError, browserNextMutation } from '@/lib/api';
import { compressPhoto } from '@/components/stays/stay-handover-form';
import { BilingualDescription, requestSubjectForLocale } from '@/components/request-description-translation';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { formatMoney, toMinorUnits } from '@/lib/format';
import type { CurrencyCode } from '@bhd-r/contracts';
import { tenantCostStatusLabel, vatMinorOn } from '@/lib/tenant-requests-shared';
import { HANDOVER_PHOTO_MAX } from '@/lib/stay-handover';
import { guideCategoryLabel, guideFieldValue, guideFields } from '@/lib/tenant-request-guide';
import { requestMediaStageLabel, tenantRequestErrorText } from '@/lib/tenant-requests-shared';
import {
  MAINTENANCE_ERRORS,
  MAINTENANCE_EVENTS,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STAGES,
  currentClosurePhotos,
  isMaintenanceClosed,
  maintenanceDate,
  maintenanceError,
  maintenanceLocalParts,
  maintenanceLocation,
  maintenanceNeedsAction,
  type MaintenanceAccess,
  type MaintenanceDetail,
  type MaintenancePerson,
  type MaintenanceStage,
} from '@/lib/maintenance-workflow-shared';
import {
  MaintenanceBilingualText,
  MaintenanceTranslationPreview,
  useMaintenanceTranslation,
} from '@/components/maintenance-translation';
import { MaintenanceTrackingPanel } from '@/components/maintenance-tracking';
import { PropertyUtilityAlert } from '@/components/property-utility-alert';
import { tabBoundAuthHeaders } from '@/lib/identity/window-session';
import dynamic from 'next/dynamic';
import {
  announceMaintenanceTracking,
  arrivalPosition,
  currentDevicePosition,
  startDrivingLocation,
  stopDrivingLocation,
} from '@/lib/maintenance-tracking-client';
import '@/app/maintenance-workflow.css';

const MaintenanceMovementLogPanel = dynamic(
  () =>
    import('@/components/maintenance-movement-log').then((m) => m.MaintenanceMovementLogPanel),
  { ssr: false },
);

const MaintenanceTripReportsPanel = dynamic(
  () =>
    import('@/components/maintenance-trip-report').then((m) => m.MaintenanceTripReportsPanel),
  { ssr: false },
);
const TechnicianTripReportsDialog = dynamic(
  () =>
    import('@/components/maintenance-trip-report').then((m) => m.TechnicianTripReportsDialog),
  { ssr: false },
);

type CostLineDraft = { description: string; amount: string };

function CostLineEditor({
  line,
  index,
  id,
  side,
  locale,
  currency,
  busy,
  canRemove,
  onChange,
  onRemove,
  onReady,
}: {
  line: CostLineDraft;
  index: number;
  id: string;
  side: MaintenanceSide;
  locale: 'ar' | 'en';
  currency: CurrencyCode;
  busy: boolean;
  canRemove: boolean;
  onChange: (line: CostLineDraft) => void;
  onRemove: () => void;
  onReady: (index: number, token: string | null, ready: boolean) => void;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const translation = useMaintenanceTranslation({
    value: line.description,
    id,
    side,
    enabled: side === 'staff' && Boolean(line.description.trim()),
  });
  useEffect(() => {
    onReady(index, translation.translation?.token ?? null, translation.ready);
  }, [index, onReady, translation.ready, translation.translation?.token]);
  return (
    <div className="mw-cost-line">
      <label>
        <span>{t('البند والتفاصيل', 'Item and details')}</span>
        <input
          className="input"
          maxLength={300}
          required
          value={line.description}
          placeholder={t('مثال: تكلفة المواد', 'Example: material cost')}
          onChange={(event) => onChange({ ...line, description: event.target.value })}
        />
      </label>
      <label>
        <span>{t(`المبلغ (${currency})`, `Amount (${currency})`)}</span>
        <input
          className="input"
          dir="ltr"
          inputMode="decimal"
          required
          value={line.amount}
          onChange={(event) => onChange({ ...line, amount: event.target.value.replace(/[^\d.]/g, '') })}
        />
      </label>
      {canRemove ? (
        <button type="button" className="mw-btn" onClick={onRemove}>
          {t('حذف', 'Remove')}
        </button>
      ) : null}
      <div className="mw-cost-line__translation">
        <MaintenanceTranslationPreview state={translation} ar={ar} disabled={busy} />
      </div>
    </div>
  );
}

function CostAssessmentForm({
  item,
  id,
  side,
  locale,
  note,
  busy,
  lines,
  onLines,
  onNote,
  onSubmit,
}: {
  item: { currency: string | null; vatEnabled?: boolean; vatRatePercent?: number };
  id: string;
  side: MaintenanceSide;
  locale: 'ar' | 'en';
  note: string;
  busy: boolean;
  lines: CostLineDraft[];
  onLines: (lines: CostLineDraft[]) => void;
  onNote: (note: string) => void;
  onSubmit: (payload: {
    lines: Array<CostLineDraft & { descriptionTranslation?: string }>;
    note: string;
    noteTranslation?: string;
  }) => void;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const currency = (item.currency ?? 'OMR') as CurrencyCode;
  const noteTranslation = useMaintenanceTranslation({
    value: note,
    id,
    side,
    enabled: side === 'staff' && Boolean(note.trim()),
  });
  const [lineReady, setLineReady] = useState<Record<number, { token: string | null; ready: boolean }>>(
    {},
  );
  const onLineReady = useCallback((index: number, token: string | null, ready: boolean) => {
    setLineReady((current) => {
      const previous = current[index];
      if (previous && previous.token === token && previous.ready === ready) return current;
      return { ...current, [index]: { token, ready } };
    });
  }, []);
  const subtotal = lines.reduce((sum, line) => {
    try {
      return sum + BigInt(toMinorUnits(line.amount || '0', currency) || '0');
    } catch {
      return sum;
    }
  }, 0n);
  const taxRate = item.vatEnabled ? (item.vatRatePercent ?? 0) : 0;
  const tax = vatMinorOn(subtotal, taxRate);
  const total = subtotal + tax;
  const filled = lines.filter((line) => line.description.trim() && line.amount && Number(line.amount) > 0);
  const translationsReady =
    noteTranslation.ready &&
    lines.every((line, index) => !line.description.trim() || lineReady[index]?.ready);
  const ready = filled.length > 0 && translationsReady;
  return (
    <form
      className="mw-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        onSubmit({
          lines: lines.map((line, index) => ({
            ...line,
            ...(lineReady[index]?.token ? { descriptionTranslation: lineReady[index]!.token! } : {}),
          })),
          note,
          ...(noteTranslation.translation?.token
            ? { noteTranslation: noteTranslation.translation.token }
            : {}),
        });
      }}
    >
      <h3>{t('تقييم الضرر وتحديد التكلفة', 'Assess the damage and set the cost')}</h3>
      <p>
        {t(
          'أدخل بنداً أو أكثر: وصف البند والمبلغ. يجمع النظام المبلغ مباشرة، ويضيف الضريبة إن كانت مفعّلة في ضبط الحسابات، ثم يرسل الفاتورة للمستأجر بعد الاعتماد.',
          'Enter one or more items with a description and amount. The system totals them, adds VAT when accounting settings enable it, then sends the invoice to the tenant after approval.',
        )}
      </p>
      <div className="mw-cost-lines">
        {lines.map((line, index) => (
          <CostLineEditor
            key={index}
            line={line}
            index={index}
            id={id}
            side={side}
            locale={locale}
            currency={currency}
            busy={busy}
            canRemove={lines.length > 1}
            onChange={(next) => onLines(lines.map((entry, i) => (i === index ? next : entry)))}
            onRemove={() => onLines(lines.filter((_, i) => i !== index))}
            onReady={onLineReady}
          />
        ))}
      </div>
      {lines.length < 20 ? (
        <button
          type="button"
          className="mw-btn"
          onClick={() => onLines([...lines, { description: '', amount: '' }])}
        >
          {t('إضافة بند', 'Add item')}
        </button>
      ) : null}
      <dl className="mw-cost-totals">
        <div>
          <dt>{t('المجموع', 'Subtotal')}</dt>
          <dd>{formatMoney(subtotal.toString(), currency, locale)}</dd>
        </div>
        {taxRate > 0 ? (
          <div>
            <dt>{t(`ضريبة القيمة المضافة ${taxRate}%`, `VAT ${taxRate}%`)}</dt>
            <dd>{formatMoney(tax.toString(), currency, locale)}</dd>
          </div>
        ) : (
          <div>
            <dt>{t('الضريبة', 'Tax')}</dt>
            <dd>{t('غير مطبّقة في ضبط الحسابات', 'Not applied in accounting settings')}</dd>
          </div>
        )}
        <div>
          <dt>{t('الإجمالي على المستأجر', 'Total for the tenant')}</dt>
          <dd>{formatMoney(total.toString(), currency, locale)}</dd>
        </div>
      </dl>
      <label>
        <span>{t('ملاحظة التقييم (اختياري)', 'Assessment note (optional)')}</span>
        <textarea
          className="input"
          rows={2}
          maxLength={1000}
          value={note}
          onChange={(event) => onNote(event.target.value)}
        />
      </label>
      <MaintenanceTranslationPreview state={noteTranslation} ar={ar} disabled={busy} />
      <button type="submit" className="mw-btn mw-btn--primary" disabled={busy || !ready || total <= 0n}>
        {t('اعتماد التكلفة وإرسال الفاتورة للمستأجر', 'Approve the cost and send the invoice to the tenant')}
      </button>
    </form>
  );
}

export type MaintenanceSide = 'staff' | 'tenant';

export function maintenanceApi(side: MaintenanceSide, id?: string): string {
  const base = side === 'staff' ? '/api/owner/maintenance-workflow' : '/api/tenant/maintenance-workflow';
  return id ? `${base}/${encodeURIComponent(id)}` : base;
}

export async function maintenanceFetch<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: tabBoundAuthHeaders({ accept: 'application/json' }),
  });
  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: { code?: string } })
    | null;
  if (!response.ok || !payload)
    throw new ApiError(response.status, payload?.error?.code ?? 'load_failed', '');
  return payload;
}

export function maintenancePost<T = { id: string; taskId?: string }>(
  url: string,
  body: Record<string, unknown>,
): Promise<T> {
  return browserNextMutation<T>(url, { method: 'POST', body: JSON.stringify(body) });
}

export function errorCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

export function errorMessage(error: unknown, ar: boolean): string {
  const code = errorCode(error);
  if (code && !MAINTENANCE_ERRORS[code]) {
    const other = tenantRequestErrorText(code, ar);
    if (code.startsWith('maintenance_') || code.startsWith('tenant_')) return other;
  }
  return maintenanceError(code, ar);
}

export async function prepareMaintenancePhotos(files: FileList | null): Promise<string[]> {
  if (!files) return [];
  const list = Array.from(files);
  if (list.length > 4) throw new ApiError(400, 'mw_photo', '');
  try {
    return await Promise.all(list.map((file) => compressPhoto(file, HANDOVER_PHOTO_MAX)));
  } catch {
    throw new ApiError(400, 'mw_photo', '');
  }
}

export function MaintenanceBadge({ stage, ar }: { stage: MaintenanceStage; ar: boolean }) {
  const item = MAINTENANCE_STAGES[stage];
  return <span className={`mw-badge mw-badge--${item.tone}`}>{ar ? item.ar : item.en}</span>;
}

export function MaintenanceDialog({
  title,
  subtitle,
  onClose,
  children,
  ar,
  narrow = false,
  maintenanceId,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  ar: boolean;
  narrow?: boolean;
  maintenanceId?: string;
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
      className={`mw-dialog${narrow ? ' mw-dialog--narrow' : ''}`}
      data-maintenance-id={maintenanceId}
      dir={ar ? 'rtl' : 'ltr'}
      aria-label={typeof title === 'string' ? title : ar ? 'بلاغ صيانة' : 'Maintenance report'}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="mw-dialog__head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <div className="mw-dialog__sub">{subtitle}</div> : null}
        </div>
        <button type="button" className="mw-btn" onClick={onClose}>
          {ar ? 'إغلاق النافذة' : 'Close window'}
        </button>
      </header>
      <div className="mw-dialog__body">{children}</div>
    </dialog>
  );
}

export function PhotoPicker({
  photos,
  onChange,
  ar,
  label,
  disabled = false,
  onError,
}: {
  photos: string[];
  onChange: (photos: string[]) => void;
  ar: boolean;
  label: string;
  disabled?: boolean;
  onError: (error: unknown) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  async function pick(list: FileList | null) {
    try {
      const added = await prepareMaintenancePhotos(list);
      if (photos.length + added.length > 4) throw new ApiError(400, 'mw_photo', '');
      onChange([...photos, ...added]);
    } catch (error) {
      onError(error);
    }
  }
  return (
    <div className="mw-picker">
      <span className="mw-label">{label}</span>
      <div className="mw-actions">
        <button
          type="button"
          className="mw-btn"
          disabled={disabled || photos.length >= 4}
          onClick={() => camera.current?.click()}
        >
          {ar ? 'تصوير بالكاميرا' : 'Take a photo'}
        </button>
        <button
          type="button"
          className="mw-btn"
          disabled={disabled || photos.length >= 4}
          onClick={() => files.current?.click()}
        >
          {ar ? 'اختيار صور' : 'Choose photos'}
        </button>
      </div>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          void pick(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={files}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        aria-label={label}
        onChange={(e) => {
          void pick(e.target.files);
          e.target.value = '';
        }}
      />
      {photos.length ? (
        <div className="mw-photos">
          {photos.map((photo, index) => (
            <figure key={`${index}-${photo.length}`}>
              <img src={photo} alt={ar ? `صورة ${index + 1}` : `Photo ${index + 1}`} />
              <button
                type="button"
                className="mw-link"
                disabled={disabled}
                onClick={() => onChange(photos.filter((_, i) => i !== index))}
              >
                {ar ? 'إزالة' : 'Remove'}
              </button>
            </figure>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PersonOptions({ people, ar }: { people: MaintenancePerson[]; ar: boolean }) {
  const team = people.filter((p) => p.maintenance);
  const others = people.filter((p) => !p.maintenance);
  return (
    <>
      <option value="">{ar ? 'اختر المسؤول' : 'Choose a person'}</option>
      {team.length ? (
        <optgroup label={ar ? 'فريق الصيانة' : 'Maintenance team'}>
          {team.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </optgroup>
      ) : null}
      {others.length ? (
        <optgroup label={ar ? 'الإدارة' : 'Management'}>
          {others.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  );
}

type Panel = 'main' | 'schedule' | 'hold' | 'reopen' | 'cancel' | 'reject' | 'task';

export function MaintenanceWorkflowDetail({
  id,
  locale,
  side,
  people = [],
  access,
  userId,
  onClose,
  onChanged,
}: {
  id: string;
  locale: 'ar' | 'en';
  side: MaintenanceSide;
  people?: MaintenancePerson[];
  access?: MaintenanceAccess;
  userId?: string;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const ar = locale === 'ar';
  const t = (a: string, e: string) => (ar ? a : e);
  const [item, setItem] = useState<MaintenanceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [costLines, setCostLines] = useState([{ description: '', amount: '' }]);
  const [panel, setPanel] = useState<Panel>('main');
  const [tab, setTab] = useState<'details' | 'history' | 'photos' | 'map' | 'movements' | 'trip_report'>('details');
  const [technicianPage, setTechnicianPage] = useState<string | null>(null);
  const trackedStage = item?.stage;
  useEffect(() => {
    if (!trackedStage) return;
    if (
      trackedStage === 'en_route' ||
      (side === 'staff' && (trackedStage === 'scheduled' || trackedStage === 'received'))
    ) {
      setTab('map');
    } else {
      setTab((current) => (current === 'map' ? 'details' : current));
    }
  }, [trackedStage, side]);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [assignee, setAssignee] = useState('');
  const [duration, setDuration] = useState(60);
  const [priority, setPriority] = useState('normal');
  const [note, setNote] = useState('');
  const [instructions, setInstructions] = useState('');
  const [conflict, setConflict] = useState(false);
  const [parts, setParts] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [internal, setInternal] = useState(false);
  const [score, setScore] = useState(0);
  const [ratingComment, setRatingComment] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const workInput = useRef<HTMLInputElement>(null);
  const initialized = useRef(false);

  const loadSequence = useRef(0);
  const appliedSequence = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    try {
      const data = await maintenanceFetch<MaintenanceDetail>(maintenanceApi(side, id));
      if (sequence >= appliedSequence.current) {
        appliedSequence.current = sequence;
        setItem((current) =>
          current && JSON.stringify(current) === JSON.stringify(data) ? current : data,
        );
      }
      return data;
    } catch (caught) {
      if (sequence >= appliedSequence.current) setError(errorMessage(caught, ar));
      return null;
    }
  }, [id, side, ar]);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    const showMap = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id) {
        setTab('map');
        void load();
      }
    };
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    window.addEventListener('bhd-r-maintenance-show-map', showMap);
    return () => {
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
      window.removeEventListener('bhd-r-maintenance-show-map', showMap);
    };
  }, [load, id]);

  const translatingSchedule =
    side === 'staff' &&
    Boolean(access?.work) &&
    Boolean(item) &&
    (panel === 'schedule' ||
      (panel === 'main' && item !== null && maintenanceNeedsAction(item.stage)));
  const commentTranslation = useMaintenanceTranslation({ value: comment, id, side });
  const customerTranslation = useMaintenanceTranslation({
    value: note,
    id,
    side,
    enabled: translatingSchedule,
  });
  const reopenTranslation = useMaintenanceTranslation({
    value: note,
    id,
    side,
    enabled: side === 'staff' && Boolean(access?.work) && panel === 'reopen',
  });
  const instructionsTranslation = useMaintenanceTranslation({
    value: instructions,
    id,
    side,
    enabled: translatingSchedule,
  });
  const translatingClosure =
    side === 'staff' &&
    Boolean(access?.work) &&
    panel === 'main' &&
    item?.stage === 'in_progress';
  const closureTranslation = useMaintenanceTranslation({
    value: note,
    id,
    side,
    enabled: translatingClosure,
  });
  const partsTranslation = useMaintenanceTranslation({
    value: parts,
    id,
    side,
    enabled: translatingClosure,
  });

  useEffect(() => {
    if (!trackedStage || isMaintenanceClosed(trackedStage)) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [trackedStage, load]);

  const fillSchedule = useCallback((data: MaintenanceDetail) => {
    const local = maintenanceLocalParts(data.flow.scheduledAt);
    setDate(local.date);
    setTime(local.time);
    setAssignee(data.flow.assigneeId ?? '');
    setDuration(data.flow.durationMinutes || 60);
    setPriority(data.priority);
    setConflict(false);
  }, []);

  useEffect(() => {
    if (item && !initialized.current) {
      initialized.current = true;
      fillSchedule(item);
    }
  }, [item, fillSchedule]);

  function openPanel(next: Panel) {
    setError(null);
    setSuccess(null);
    setNote('');
    setConflict(false);
    if (item) {
      if (next === 'schedule') fillSchedule(item);
      if (next === 'task') {
        setTaskTitle(`${item.reference} — ${requestSubjectForLocale(item.subject, ar)}`.slice(0, 200));
        setAssignee(item.flow.assigneeId ?? '');
        setPriority(item.priority);
        setTaskDue(maintenanceLocalParts(item.flow.scheduledAt).date);
      }
    }
    setPanel(next);
  }

  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (!item || busy) return;
    const translationData: Record<string, unknown> = {};
    if (action === 'comment' || action === 'schedule' || action === 'reopen') {
      const primary =
        action === 'comment'
          ? commentTranslation
          : action === 'reopen'
            ? reopenTranslation
            : customerTranslation;
      const original = typeof extra.note === 'string' ? extra.note.trim() : '';
      const internalText =
        action === 'schedule' && typeof extra.instructions === 'string'
          ? extra.instructions.trim()
          : '';
      if (
        (original && primary.translation?.original !== original) ||
        (internalText && instructionsTranslation.translation?.original !== internalText)
      ) {
        setError(maintenanceError('mw_translation_required', ar));
        return;
      }
      if (original) translationData.noteTranslation = primary.translation!.token;
      if (internalText)
        translationData.instructionsTranslation = instructionsTranslation.translation!.token;
    }
    if (action === 'close') {
      const original = typeof extra.note === 'string' ? extra.note.trim() : '';
      const partsText = typeof extra.parts === 'string' ? extra.parts.trim() : '';
      if (
        (original && closureTranslation.translation?.original !== original) ||
        (partsText && partsTranslation.translation?.original !== partsText)
      ) {
        setError(maintenanceError('mw_translation_required', ar));
        return;
      }
      if (original) translationData.noteTranslation = closureTranslation.translation!.token;
      if (partsText) translationData.partsTranslation = partsTranslation.translation!.token;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const position =
        action === 'drive'
          ? await currentDevicePosition()
          : action === 'start' && side === 'staff' && item.stage === 'en_route' && item.flow.assigneeId === userId
            ? await arrivalPosition(id)
            : undefined;
      const result = await maintenancePost<{ id: string; taskId?: string; tripId?: string }>(
        maintenanceApi(side, id),
        {
          action,
          version: item.flow.version,
          ...extra,
          ...translationData,
          ...(position ? { position } : {}),
        },
      );
      if (action === 'drive' && position && result.tripId)
        startDrivingLocation(id, result.tripId, position, false, userId);
      if (!['comment', 'rate', 'priority', 'task'].includes(action) && action !== 'drive')
        stopDrivingLocation(id);
      announceMaintenanceTracking();
      const feedbackOnly = action === 'comment' || action === 'rate';
      if (!feedbackOnly) {
        setPanel('main');
        setNote('');
        setInstructions('');
        setConflict(false);
      }
      if (action === 'comment') {
        setComment('');
        setInternal(false);
      }
      if (action === 'close') {
        setPhotos([]);
        setParts('');
      }
      if (action === 'rate') {
        setScore(0);
        setRatingComment('');
      }
      const messages: Record<string, string> = {
        schedule: item.hasCustomer
          ? t('تم حفظ الموعد وإرسال إشعار إلى العميل والفني.', 'Appointment saved. The customer and technician were notified.')
          : t('تم حفظ الموعد وإرسال إشعار إلى الفني.', 'Appointment saved and the technician was notified.'),
        close: t('أُغلق البلاغ وأُرسل إشعار الإغلاق إلى الأطراف المعنية.', 'Report closed and the relevant parties were notified.'),
        reopen: t('أُعيد فتح البلاغ نفسه وأُرسل إلى فريق الصيانة.', 'The same report was reopened and sent to maintenance.'),
        task: t('أُنشئت مهمة مرتبطة بالبلاغ في نظام المهام.', 'A linked task was created in the task system.'),
        drive: item.hasCustomer
          ? t('بدأت الرحلة وأُبلغ العميل بأن الفني في الطريق.', 'Trip started. The customer was notified that the technician is on the way.')
          : t('بدأت الرحلة ومشاركة الموقع المباشر.', 'Trip started and live location sharing is active.'),
        stop_drive: t('أُوقفت الرحلة ومشاركة الموقع.', 'The trip and location sharing were stopped.'),
        rate: t('شكراً لك، تم تسجيل تقييمك.', 'Thank you. Your rating was saved.'),
      };
      setSuccess(messages[action] ?? t('تم حفظ التحديث.', 'Update saved.'));
      const data = await load();
      if (data && !feedbackOnly) fillSchedule(data);
      onChanged?.();
    } catch (caught) {
      if (errorCode(caught) === 'mw_conflict') setConflict(true);
      setError(
        caught instanceof Error && caught.message === 'mw_location_permission'
          ? maintenanceError('mw_location_permission', ar)
          : errorMessage(caught, ar),
      );
      if (errorCode(caught) === 'mw_state') void load();
      if (errorCode(caught) === 'mw_translation_required') {
        if (action === 'comment') commentTranslation.retry();
        if (action === 'reopen') reopenTranslation.retry();
        if (action === 'close') {
          if (note.trim()) closureTranslation.retry();
          if (parts.trim()) partsTranslation.retry();
        }
        if (action === 'schedule') {
          if (note.trim()) customerTranslation.retry();
          if (instructions.trim()) instructionsTranslation.retry();
        }
      }
    } finally {
      setBusy(false);
    }
  }

  async function uploadWork(file: File | undefined) {
    if (!file || !item) return;
    setBusy(true);
    setError(null);
    try {
      const dataUrl = await compressPhoto(file, HANDOVER_PHOTO_MAX);
      const blob = await (await fetch(dataUrl)).blob();
      await browserNextMutation(`${maintenanceApi(side, id)}/media?stage=${side === 'tenant' ? 'report' : 'work'}`, {
        method: 'POST',
        body: blob,
        headers: { 'content-type': blob.type || 'image/jpeg' },
      });
      await load();
      onChanged?.();
    } catch (caught) {
      setError(errorMessage(caught, ar));
    } finally {
      setBusy(false);
    }
  }

  const title = item ? requestSubjectForLocale(item.subject, ar) : t('بلاغ الصيانة', 'Maintenance report');
  if (!item) {
    return (
      <MaintenanceDialog title={title} onClose={onClose} ar={ar} maintenanceId={id}>
        {error ? (
          <p className="mw-error" role="alert">
            {error}{' '}
            <button type="button" className="mw-link" onClick={() => void load()}>
              {t('إعادة المحاولة', 'Retry')}
            </button>
          </p>
        ) : (
          <p>{t('جارٍ تحميل البلاغ…', 'Loading report…')}</p>
        )}
      </MaintenanceDialog>
    );
  }

  const staff = side === 'staff';
  const work = staff && Boolean(access?.work);
  const admin = staff && Boolean(access?.admin);
  const mine = Boolean(item.flow.assigneeId && item.flow.assigneeId === userId);
  const technician = work && (admin || mine);
  const closed = isMaintenanceClosed(item.stage);
  const mapAvailable =
    item.stage === 'en_route' ||
    (staff && !closed && item.stage !== 'pending_admin');
  const flow = item.flow;
  const closurePhotos = currentClosurePhotos(item.media, flow.cycle);
  const currentRating = flow.ratings.find((r) => r.cycle === flow.cycle);
  const mediaUrl = (mediaId: string) =>
    `${maintenanceApi(side, id)}/media/${encodeURIComponent(mediaId)}`;
  const today = maintenanceLocalParts(new Date().toISOString()).date;

  const steps = [
    t('تقديم البلاغ', 'Submitted'),
    t('اعتماد الإدارة', 'Management approval'),
    t('تحديد الموعد والفني', 'Scheduled and assigned'),
    t('استلام الفني وتنفيذ العمل', 'Technician at work'),
    t('إغلاق البلاغ', 'Closed'),
  ];
  const stepIndex =
    item.stage === 'pending_admin' || item.stage === 'rejected'
      ? 1
      : maintenanceNeedsAction(item.stage)
        ? 2
        : item.stage === 'closed'
          ? 5
          : item.stage === 'cancelled'
            ? -1
            : 3;

  function submitSchedule(event: FormEvent, allowConflict = false) {
    event.preventDefault();
    void act('schedule', {
      date,
      time,
      assigneeId: assignee,
      durationMinutes: duration,
      priority,
      note,
      instructions,
      allowConflict,
    });
  }

  const showSchedule =
    work &&
    !item.awaitingCost &&
    !item.awaitingPayment &&
    (panel === 'schedule' ||
      (panel === 'main' && maintenanceNeedsAction(item.stage)));

  const activeTask = item.tasks.find(
    (task) => !['completed', 'cancelled', 'rejected'].includes(task.status),
  );

  return (
    <MaintenanceDialog
      title={title}
      ar={ar}
      maintenanceId={id}
      onClose={() => {
        if (!busy) onClose();
      }}
      subtitle={
        <>
          <bdi dir="ltr">{item.reference}</bdi>
          <MaintenanceBadge stage={item.stage} ar={ar} />
          <span className={`mw-priority mw-priority--${item.priority}`}>
            {MAINTENANCE_PRIORITIES[item.priority][ar ? 'ar' : 'en']}
          </span>
          {flow.cycle > 1 ? (
            <span>{t(`المرة ${flow.cycle}`, `Cycle ${flow.cycle}`)}</span>
          ) : null}
        </>
      }
    >
      <ol className="mw-steps" aria-label={t('مراحل البلاغ', 'Report progress')}>
        {steps.map((step, index) => (
          <li
            key={step}
            className={index < stepIndex ? 'is-done' : index === stepIndex ? 'is-current' : ''}
            aria-current={index === stepIndex ? 'step' : undefined}
          >
            <span>{index < stepIndex ? '✓' : index + 1}</span>
            {step}
          </li>
        ))}
      </ol>

      {error ? (
        <p className="mw-error" role="alert">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="mw-success" role="status">
          {success}
        </p>
      ) : null}

      {!staff && item.stage === 'en_route' ? (
        <div className="mw-customer-notice" role="alert">
          <div>
            <strong>{t('تنبيه: الفني في طريقه إليك', 'Alert: the technician is on the way')}</strong>
            <span>
              {t(
                ` الفني ${flow.assigneeName ?? ''} متوجه إلى موقع الصيانة. تابع موقعه مباشرة على الخريطة.`,
                ` ${flow.assigneeName ?? 'The technician'} is heading to the maintenance location. Follow their live location on the map.`,
              )}
            </span>
          </div>
          {tab !== 'map' ? (
            <button type="button" className="mw-btn mw-btn--primary" onClick={() => setTab('map')}>
              {t('تتبع الفني مباشرة', 'Track technician live')}
            </button>
          ) : null}
        </div>
      ) : null}
      {staff && mine && item.stage === 'en_route' ? (
        <p className="mw-warning mw-technician-notice" role="alert">
          <strong>
            {t(
              'تنبيه: أبقِ الموقع مفتوحاً حتى تصل.',
              'Alert: keep the site open until you arrive.',
            )}
          </strong>{' '}
          {t(
            'لا تغلق الموقع قبل تسجيل وصولك. تُحفظ تحركاتك للإدارة، ويُستأنف التتبع تلقائياً إذا أعدت فتح الموقع.',
            'Do not close the site before recording your arrival. Your movements are saved for management, and tracking resumes automatically if you reopen the site.',
          )}
        </p>
      ) : null}

      <div
        className={`mw-detail${item.stage === 'en_route' ? ' mw-detail--tracking' : ''}${tab === 'trip_report' ? ' mw-detail--report' : ''}`}
      >
        <div className="mw-detail__main">
          <nav className="mw-tabs" aria-label={t('تفاصيل البلاغ', 'Report details')}>
            {(
              [
                ['details', t('التفاصيل', 'Details')],
                ...(mapAvailable
                  ? ([
                      [
                        'map',
                        item.stage === 'en_route'
                          ? t('الخريطة المباشرة', 'Live map')
                          : t('موقع العقار', 'Property location'),
                      ],
                    ] as const)
                  : []),
                [
                  'photos',
                  `${t('الصور', 'Photos')} (${item.photoCount + item.media.length})`,
                ],
                ...(admin && (item.hasTracking || item.stage === 'en_route')
                  ? ([['movements', t('سجل تحركات الفني', 'Technician movement log')]] as const)
                  : []),
                ...(admin && (item.stage === 'closed' || flow.closures.length > 0)
                  ? ([['trip_report', t('تقرير رحلة الفني', 'Technician trip report')]] as const)
                  : []),
                ['history', `${t('السجل والتعليقات', 'History and comments')} (${item.events.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                aria-pressed={tab === key}
                className={tab === key ? 'is-active' : ''}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </nav>

          {mapAvailable ? (
            <div hidden={tab !== 'map'}>
              <MaintenanceTrackingPanel
                id={id}
                side={side}
                ar={ar}
                stage={item.stage}
                mine={mine}
                onStageChange={() => void load()}
              />
            </div>
          ) : null}

          {admin && tab === 'movements' ? (
            <MaintenanceMovementLogPanel id={id} ar={ar} stage={item.stage} />
          ) : null}

          {admin && tab === 'trip_report' ? (
            <div className="mw-trip-report">
              <MaintenanceTripReportsPanel id={id} ar={ar} stage={item.stage} />
              {flow.assigneeId ? (
                <div className="mw-inline">
                  <button
                    type="button"
                    className="mw-btn"
                    onClick={() => setTechnicianPage(flow.assigneeId)}
                  >
                    {t('صفحة الفني وجميع تقاريره', 'Technician page and all reports')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {admin && technicianPage ? (
            <TechnicianTripReportsDialog
              locale={locale}
              initialTechnician={technicianPage}
              onClose={() => setTechnicianPage(null)}
            />
          ) : null}

          {tab === 'details' ? (
            <>
              <dl className="mw-facts">
                <div>
                  <dt>{t('الموقع', 'Location')}</dt>
                  <dd>{maintenanceLocation(item, ar) || '—'}</dd>
                </div>
                {item.address ? (
                  <div>
                    <dt>{t('العنوان', 'Address')}</dt>
                    <dd>{item.address}</dd>
                  </div>
                ) : null}
                <div>
                  <dt>{t('مصدر البلاغ', 'Source')}</dt>
                  <dd>
                    {item.source === 'tenant'
                      ? t('العميل', 'Customer')
                      : t('الإدارة', 'Management')}
                    {item.customerName ? ` — ${item.customerName}` : ''}
                  </dd>
                </div>
                {staff && item.customerPhone ? (
                  <div>
                    <dt>{t('هاتف العميل', 'Customer phone')}</dt>
                    <dd>
                      <a href={`tel:${item.customerPhone}`} dir="ltr">
                        {item.customerPhone}
                      </a>
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>{t('التصنيف', 'Category')}</dt>
                  <dd>{guideCategoryLabel('maintenance', item.category, ar) || '—'}</dd>
                </div>
                <div>
                  <dt>{t('تاريخ البلاغ', 'Reported')}</dt>
                  <dd>{maintenanceDate(item.createdAt, ar)}</dd>
                </div>
                <div>
                  <dt>{t('موعد الصيانة', 'Appointment')}</dt>
                  <dd>
                    {flow.scheduledAt
                      ? `${maintenanceDate(flow.scheduledAt, ar)} (${t('توقيت عُمان', 'Oman time')})`
                      : t('لم يُحدّد بعد', 'Not scheduled yet')}
                  </dd>
                </div>
                <div>
                  <dt>{t('الفني المسؤول', 'Responsible technician')}</dt>
                  <dd>
                    {admin && flow.assigneeId ? (
                      <button
                        type="button"
                        className="mw-link"
                        onClick={() => setTechnicianPage(flow.assigneeId)}
                      >
                        {flow.assigneeName || t('صفحة الفني', 'Technician page')}
                      </button>
                    ) : (
                      flow.assigneeName || t('لم يُعيّن بعد', 'Not assigned yet')
                    )}
                  </dd>
                </div>
                {item.proposedDate ? (
                  <div>
                    <dt>{t('التاريخ المقترح من العميل', 'Customer preferred date')}</dt>
                    <dd>{item.proposedDate}</dd>
                  </div>
                ) : null}
                {guideFields('maintenance', item.category)
                  .filter((field) => item.specifics[field.id])
                  .map((field) => (
                    <div key={field.id}>
                      <dt>{ar ? field.label.ar : field.label.en}</dt>
                      <dd>{guideFieldValue(field, item.specifics[field.id]!, ar)}</dd>
                    </div>
                  ))}
              </dl>
              {item.emergency ? (
                <p className="mw-warning">
                  {t('بلاغ عاجل: ', 'Emergency: ')}
                  {item.emergency}
                </p>
              ) : null}
              {staff && (item.unitId || item.propertyId) ? (
                <PropertyUtilityAlert
                  locale={locale}
                  propertyId={item.propertyId}
                  unitId={item.unitId}
                />
              ) : null}
              <section className="mw-section">
                <h3>{t('وصف المشكلة', 'Problem description')}</h3>
                <div className="mw-text">
                  {item.description ? <BilingualDescription text={item.description} /> : '—'}
                </div>
              </section>
              {item.tenantCost ? (
                <section className="mw-section">
                  <h3>{t('تكلفة على المستأجر', 'Cost to the tenant')}</h3>
                  <p>{tenantCostStatusLabel(item.tenantCost, ar)}</p>
                  {item.tenantCost.lines?.length ? (
                    <ul className="mw-cost-summary">
                      {item.tenantCost.lines.map((line, index) => (
                        <li key={`${line.description}-${index}`}>
                          <MaintenanceBilingualText text={line.description} />
                          <strong>
                            {formatMoney(
                              line.amountMinor,
                              item.tenantCost?.currency ?? item.currency ?? 'OMR',
                              locale,
                            )}
                          </strong>
                        </li>
                      ))}
                      {item.tenantCost.subtotalMinor ? (
                        <li>
                          <span>{t('المجموع قبل الضريبة', 'Subtotal')}</span>
                          <strong>
                            {formatMoney(
                              item.tenantCost.subtotalMinor,
                              item.tenantCost.currency ?? item.currency ?? 'OMR',
                              locale,
                            )}
                          </strong>
                        </li>
                      ) : null}
                      {item.tenantCost.taxMinor && item.tenantCost.taxMinor !== '0' ? (
                        <li>
                          <span>
                            {t(
                              `ضريبة القيمة المضافة ${item.tenantCost.taxRatePercent ?? ''}%`,
                              `VAT ${item.tenantCost.taxRatePercent ?? ''}%`,
                            )}
                          </span>
                          <strong>
                            {formatMoney(
                              item.tenantCost.taxMinor,
                              item.tenantCost.currency ?? item.currency ?? 'OMR',
                              locale,
                            )}
                          </strong>
                        </li>
                      ) : null}
                    </ul>
                  ) : null}
                  {item.tenantCost.assessmentNote ? (
                    <MaintenanceBilingualText text={item.tenantCost.assessmentNote} />
                  ) : null}
                </section>
              ) : null}
              {item.charge ? (
                <section className="mw-section">
                  <h3>{t('تكلفة الصيانة', 'Maintenance cost')}</h3>
                  <div className="mw-inline">
                    <strong>{formatMoney(item.charge.amountMinor, item.charge.currency, locale)}</strong>
                    <bdi dir="ltr">{item.charge.invoiceNumber}</bdi>
                    <span className={`mw-badge mw-badge--${item.charge.paidAt ? 'good' : 'warn'}`}>
                      {item.charge.paidAt
                        ? t('مسددة', 'Paid')
                        : item.charge.cancelledAt
                          ? t('الفاتورة ملغاة', 'Invoice cancelled')
                          : t('بانتظار الدفع', 'Awaiting payment')}
                    </span>
                    <Link
                      href={
                        staff
                          ? `/owner/tenant-requests?focus=${item.id}`
                          : `/tenant/requests?maintenancePayment=${item.id}`
                      }
                      prefetch={false}
                    >
                      {t('تفاصيل الدفع', 'Payment details')}
                    </Link>
                  </div>
                </section>
              ) : null}
              {flow.holdReason && item.stage === 'on_hold' ? (
                <p className="mw-warning">
                  {t('سبب التعليق: ', 'Hold reason: ')}
                  {flow.holdReason}
                </p>
              ) : null}
              {flow.closures.length ? (
                <section className="mw-section">
                  <h3>{t('تقرير الإنجاز', 'Completion report')}</h3>
                  {[...flow.closures].reverse().map((closure) => {
                    const rating = flow.ratings.find((r) => r.cycle === closure.cycle);
                    return (
                      <div className="mw-closure" key={closure.cycle}>
                        <small>
                          {flow.closures.length > 1 || flow.cycle > 1
                            ? `${t('المرة', 'Cycle')} ${closure.cycle} · `
                            : ''}
                          {closure.byName} · {maintenanceDate(closure.at, ar)}
                        </small>
                        <MaintenanceBilingualText text={closure.resolution} />
                        {closure.parts ? (
                          <div>
                            <strong>{t('قطع الغيار والمواد: ', 'Parts and materials: ')}</strong>
                            <MaintenanceBilingualText text={closure.parts} />
                          </div>
                        ) : null}
                        {rating ? (
                          <p className="mw-rating-result">
                            <span aria-label={`${rating.score}/5`}>
                              {'★'.repeat(rating.score)}
                              {'☆'.repeat(5 - rating.score)}
                            </span>{' '}
                            {rating.comment}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </section>
              ) : null}
              {staff && item.tasks.length ? (
                <section className="mw-section">
                  <h3>{t('المهام المرتبطة', 'Linked tasks')}</h3>
                  <div className="mw-actions">
                    {item.tasks.map((task) => (
                      <Link key={task.id} className="mw-btn" href={`/owner/tasks/${task.id}`} prefetch={false}>
                        <bdi dir="ltr">{task.reference}</bdi> · {task.title}
                      </Link>
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          ) : null}

          {tab === 'photos' ? (
            <section className="mw-section">
              {item.photoCount + item.media.length === 0 ? (
                <p className="mw-muted">{t('لا توجد صور مرفقة.', 'No photos attached.')}</p>
              ) : (
                <div className="mw-photos">
                  {Array.from({ length: item.photoCount }, (_, index) => (
                    <figure key={`initial-${index}`}>
                      <a href={mediaUrl(`initial-${index}`)} target="_blank" rel="noreferrer">
                        <img
                          src={mediaUrl(`initial-${index}`)}
                          alt={t('صورة البلاغ', 'Report photo')}
                          loading="lazy"
                        />
                      </a>
                      <figcaption>{t('صورة البلاغ', 'Report photo')}</figcaption>
                    </figure>
                  ))}
                  {item.media.map((media) => (
                    <figure key={media.id}>
                      {media.kind === 'photo' ? (
                        <a href={mediaUrl(media.id)} target="_blank" rel="noreferrer">
                          <img
                            src={mediaUrl(media.id)}
                            alt={requestMediaStageLabel(media.stage, ar)}
                            loading="lazy"
                          />
                        </a>
                      ) : (
                        <a href={mediaUrl(media.id)} target="_blank" rel="noreferrer">
                          {media.kind === 'video' ? t('فتح الفيديو', 'Open video') : t('فتح المستند', 'Open document')}
                        </a>
                      )}
                      <figcaption>
                        {requestMediaStageLabel(media.stage, ar)}
                        {media.cycle && flow.cycle > 1 ? ` · ${t('المرة', 'Cycle')} ${media.cycle}` : ''}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
              {(side === 'tenant' || (work && (technician || !flow.assigneeId))) &&
              (side === 'tenant' || (!closed && item.stage !== 'pending_admin')) ? (
                <>
                  <input
                    ref={workInput}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      void uploadWork(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    className="mw-btn"
                    disabled={busy}
                    onClick={() => workInput.current?.click()}
                  >
                    {busy ? t('جارٍ الرفع…', 'Uploading…') : t('إضافة صورة', 'Add photo')}
                  </button>
                </>
              ) : null}
            </section>
          ) : null}

          {tab === 'history' ? (
            <ol className="mw-timeline">
              {item.events.map((event) => (
                <li key={event.id} className={event.internal ? 'is-internal' : ''}>
                  <div className="mw-inline">
                    <strong>
                      {MAINTENANCE_EVENTS[event.type]?.[ar ? 'ar' : 'en'] ??
                        t('تحديث البلاغ', 'Report updated')}
                    </strong>
                    <small>
                      {event.actor ? `${event.actor} · ` : ''}
                      {maintenanceDate(event.at, ar)}
                    </small>
                  </div>
                  {event.note ? <MaintenanceBilingualText text={event.note} /> : null}
                </li>
              ))}
            </ol>
          ) : null}

          {!staff || work ? (
            <form
              className="mw-section mw-comment"
              onSubmit={(event) => {
                event.preventDefault();
                void act('comment', { note: comment, internal: staff && internal });
              }}
            >
              <label>
                <span className="mw-label">{t('إضافة تعليق', 'Add a comment')}</span>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={
                    !staff && item.stage === 'closed'
                      ? t(
                          'اكتب ملاحظاتك على الصيانة. إذا لم تُحل المشكلة، ستراجع الإدارة أو فريق الصيانة البلاغ.',
                          'Write your feedback. If the problem remains, management or maintenance will review the report.',
                        )
                      : t('اكتب تعليقاً…', 'Write a comment…')
                  }
                />
              </label>
              <MaintenanceTranslationPreview state={commentTranslation} ar={ar} disabled={busy} />
              <div className="mw-actions mw-between">
                {staff && item.hasCustomer ? (
                  <label className="mw-check">
                    <input
                      type="checkbox"
                      checked={internal}
                      onChange={(e) => setInternal(e.target.checked)}
                    />
                    {t('ملاحظة داخلية لا يراها العميل', 'Internal note hidden from the customer')}
                  </label>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  className="mw-btn"
                  disabled={busy || !comment.trim() || !commentTranslation.ready}
                >
                  {t('إرسال التعليق', 'Send comment')}
                </button>
              </div>
            </form>
          ) : null}
        </div>

        <aside className="mw-detail__side">
          {showSchedule ? (
            <form className="mw-form" onSubmit={(event) => submitSchedule(event)}>
              <h3>
                {flow.scheduledAt
                  ? t('تعديل الموعد أو الفني', 'Change appointment or technician')
                  : t('اعتماد الصيانة وتحديد الموعد', 'Approve maintenance and schedule')}
              </h3>
              <div className="mw-two">
                <label>
                  <span>{t('تاريخ الصيانة', 'Maintenance date')}</span>
                  <input
                    type="date"
                    required
                    min={today}
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      setConflict(false);
                    }}
                  />
                </label>
                <label>
                  <span>{t('الوقت', 'Time')}</span>
                  <input
                    type="time"
                    required
                    value={time}
                    onChange={(e) => {
                      setTime(e.target.value);
                      setConflict(false);
                    }}
                  />
                </label>
              </div>
              <small className="mw-muted">{t('المواعيد بتوقيت سلطنة عُمان.', 'Appointments use Oman time.')}</small>
              <label>
                <span>{t('الشخص المسؤول عن استلام البلاغ وتنفيذه', 'Person responsible for the report')}</span>
                <select
                  required
                  value={assignee}
                  onChange={(e) => {
                    setAssignee(e.target.value);
                    setConflict(false);
                  }}
                >
                  <PersonOptions people={people} ar={ar} />
                </select>
              </label>
              {!people.some((p) => p.maintenance) ? (
                <small className="mw-muted">
                  {t(
                    'يمكنك إسناد البلاغ إلى أحد أعضاء الإدارة، أو إضافة فني من صفحة الفريق.',
                    'Assign the report to a manager or add a technician on the team page.',
                  )}
                </small>
              ) : null}
              <div className="mw-two">
                <label>
                  <span>{t('المدة المتوقعة', 'Expected duration')}</span>
                  <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                    {[30, 60, 90, 120, 180, 240, 480].map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {minutes < 60
                          ? t(`${minutes} دقيقة`, `${minutes} minutes`)
                          : t(`${minutes / 60} ساعة`, `${minutes / 60} h`)}
                      </option>
                    ))}
                  </select>
                </label>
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
              <label>
                <span>
                  {item.hasCustomer
                    ? t('رسالة إلى العميل (اختياري)', 'Message to customer (optional)')
                    : t('ملاحظة (اختياري)', 'Note (optional)')}
                </span>
                <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <MaintenanceTranslationPreview state={customerTranslation} ar={ar} disabled={busy} />
              <label>
                <span>{t('تعليمات داخلية للفني (اختياري)', 'Internal instructions for technician (optional)')}</span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                />
              </label>
              <MaintenanceTranslationPreview state={instructionsTranslation} ar={ar} disabled={busy} />
              <button
                type="submit"
                className="mw-btn mw-btn--primary"
                disabled={busy || !customerTranslation.ready || !instructionsTranslation.ready}
              >
                {busy
                  ? t('جارٍ الحفظ…', 'Saving…')
                  : item.hasCustomer
                    ? t('اعتماد وإرسال الموعد للعميل', 'Approve and notify customer')
                    : t('اعتماد الموعد وتعيين الفني', 'Approve appointment and assign')}
              </button>
              {conflict ? (
                <button
                  type="button"
                  className="mw-btn"
                  disabled={busy || !customerTranslation.ready || !instructionsTranslation.ready}
                  onClick={(event) => submitSchedule(event, true)}
                >
                  {t('تأكيد الموعد رغم التعارض', 'Confirm despite the conflict')}
                </button>
              ) : null}
              {panel === 'schedule' ? (
                <button type="button" className="mw-btn" onClick={() => openPanel('main')}>
                  {t('رجوع', 'Back')}
                </button>
              ) : null}
            </form>
          ) : null}

          {panel === 'main' && !showSchedule ? (
            <div className="mw-form">
              <h3>{t('الإجراء التالي', 'Next action')}</h3>
              {item.stage === 'pending_admin' ? (
                admin ? (
                  <>
                    <p>{t('راجع البلاغ ثم اعتمده لإرساله إلى فريق الصيانة.', 'Review the report and approve it to send it to maintenance.')}</p>
                    <button
                      type="button"
                      className="mw-btn mw-btn--primary"
                      disabled={busy}
                      onClick={() => void act('approve')}
                    >
                      {t('اعتماد وإرسال إلى الصيانة', 'Approve and send to maintenance')}
                    </button>
                    {item.source === 'tenant' ? (
                      <Link className="mw-btn" href={`/owner/tenant-requests?focus=${item.id}`} prefetch={false}>
                        {t('مراجعة التكلفة أو الاعتماد على حساب العميل', 'Review costs or charge the customer')}
                      </Link>
                    ) : null}
                    <button type="button" className="mw-btn mw-btn--danger" onClick={() => openPanel('reject')}>
                      {t('رفض البلاغ', 'Reject report')}
                    </button>
                  </>
                ) : (
                  <p>{t('البلاغ بانتظار مراجعة الإدارة.', 'The report is awaiting management review.')}</p>
                )
              ) : null}

              {item.awaitingCost && work ? (
                <CostAssessmentForm
                  item={item}
                  id={id}
                  side={side}
                  locale={locale}
                  note={note}
                  busy={busy}
                  lines={costLines}
                  onLines={setCostLines}
                  onNote={setNote}
                  onSubmit={(payload) => void act('assess_cost', payload)}
                />
              ) : item.awaitingCost ? (
                <p className="mw-warning">
                  {t(
                    'بانتظار تقييم فريق الصيانة وتحديد التكلفة.',
                    'Awaiting the maintenance team assessment and cost.',
                  )}
                </p>
              ) : null}

              {item.awaitingPayment ? (
                <p className="mw-warning">
                  {t(
                    'اعتمد فريق الصيانة التكلفة. يبدأ التنفيذ بعد سداد المستأجر، ويمكنه رفض الطلب.',
                    'Maintenance approved the cost. Work starts after the tenant pays; the tenant may also reject the request.',
                  )}
                </p>
              ) : null}

              {work &&
              (item.stage === 'scheduled' || item.stage === 'received' || item.stage === 'en_route') ? (
                technician ? (
                  <>
                    {item.stage === 'scheduled' ? (
                      <button
                        type="button"
                        className="mw-btn mw-btn--primary"
                        disabled={busy}
                        onClick={() => void act('receive')}
                      >
                        {t('استلام البلاغ', 'Receive report')}
                      </button>
                    ) : null}
                    {item.stage === 'received' && mine ? (
                      <>
                        <button
                          type="button"
                          className="mw-btn mw-btn--primary"
                          disabled={busy}
                          onClick={() => void act('drive')}
                        >
                          {busy ? t('جارٍ تحديد الموقع…', 'Getting location…') : t('القيادة إلى الموقع', 'Drive to location')}
                        </button>
                        <small className="mw-muted">
                          {t(
                            'يمكنك بدء القيادة قبل الموعد أو في وقته أو بعده. أبقِ الموقع مفتوحاً حتى تصل؛ تُحفظ تحركاتك بالوقت والتاريخ والموقع للإدارة، ويُشارك موقعك المباشر مع العميل وفريق الصيانة.',
                            'You can start driving before, at, or after the appointment. Keep the site open until you arrive. Your movements are saved with date, time, and location for management, and your live location is shared with the customer and maintenance team.',
                          )}
                        </small>
                      </>
                    ) : null}
                    {item.stage === 'en_route' ? (
                      <p>{t('الفني في الطريق إلى موقع الصيانة.', 'The technician is on the way to the property.')}</p>
                    ) : null}
                    {item.stage === 'received' || item.stage === 'en_route' ? (
                      <button
                        type="button"
                        className={`mw-btn${item.stage === 'en_route' || !mine ? ' mw-btn--primary' : ''}`}
                        disabled={busy || item.awaitingPayment || item.awaitingCost}
                        onClick={() => void act('start')}
                      >
                        {t('وصلت إلى الموقع وبدأت الصيانة', 'Arrived and started maintenance')}
                      </button>
                    ) : null}
                    {item.stage === 'en_route' ? (
                      <button
                        type="button"
                        className="mw-btn"
                        disabled={busy}
                        onClick={() => void act('stop_drive')}
                      >
                        {t('إيقاف الرحلة ومشاركة الموقع', 'Stop trip and location sharing')}
                      </button>
                    ) : null}
                  </>
                ) : (
                  <p>
                    {t('البلاغ مسند إلى ', 'Assigned to ')}
                    {flow.assigneeName}.
                  </p>
                )
              ) : null}

              {work && item.stage === 'in_progress' ? (
                technician ? (
                  <form
                    className="mw-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void act('close', { note, parts, photos });
                    }}
                  >
                    <label>
                      <span>{t('وصف العمل الذي تم', 'Work completed')}</span>
                      <textarea
                        required
                        rows={3}
                        maxLength={2000}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={t('اشرح كيف عُولجت المشكلة…', 'Explain how the problem was fixed…')}
                      />
                    </label>
                    <MaintenanceTranslationPreview state={closureTranslation} ar={ar} disabled={busy} />
                    <label>
                      <span>{t('قطع الغيار والمواد (اختياري)', 'Parts and materials (optional)')}</span>
                      <input maxLength={1000} value={parts} onChange={(e) => setParts(e.target.value)} />
                    </label>
                    <MaintenanceTranslationPreview state={partsTranslation} ar={ar} disabled={busy} />
                    <PhotoPicker
                      photos={photos}
                      onChange={setPhotos}
                      ar={ar}
                      disabled={busy}
                      label={t('صور الحل (مطلوبة)', 'Photos of the fix (required)')}
                      onError={(caught) => setError(errorMessage(caught, ar))}
                    />
                    {closurePhotos.length ? (
                      <small className="mw-muted">
                        {t(
                          `توجد ${closurePhotos.length} صورة حل محفوظة لهذا الإصلاح.`,
                          `${closurePhotos.length} saved photo(s) of this fix.`,
                        )}
                      </small>
                    ) : null}
                    <button
                      type="submit"
                      className="mw-btn mw-btn--primary"
                      disabled={
                        busy ||
                        item.awaitingPayment ||
                        !note.trim() ||
                        !closureTranslation.translation ||
                        !partsTranslation.ready ||
                        (!photos.length && !closurePhotos.length)
                      }
                    >
                      {t('إغلاق البلاغ وإرسال الإشعارات', 'Close report and send notifications')}
                    </button>
                  </form>
                ) : (
                  <p>
                    {t('ينفّذ الصيانة ', 'Work is being carried out by ')}
                    {flow.assigneeName}.
                  </p>
                )
              ) : null}

              {work && (item.stage === 'scheduled' || item.stage === 'received') ? (
                <button type="button" className="mw-btn" disabled={busy} onClick={() => openPanel('schedule')}>
                  {t('تعديل الموعد أو الفني', 'Change appointment or technician')}
                </button>
              ) : null}

              {work && item.stage === 'on_hold' ? (
                <button
                  type="button"
                  className="mw-btn mw-btn--primary"
                  disabled={busy || item.awaitingPayment || item.awaitingCost}
                  onClick={() => void act('resume')}
                >
                  {t('استئناف الصيانة', 'Resume maintenance')}
                </button>
              ) : null}

              {item.stage === 'closed' ? (
                <>
                  <p>{t('أُغلق البلاغ بعد إنجاز الصيانة.', 'The report was closed after maintenance was completed.')}</p>
                  {!staff && !currentRating ? (
                    <form
                      className="mw-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void act('rate', { score, note: ratingComment });
                      }}
                    >
                      <fieldset className="mw-stars">
                        <legend>{t('قيّم خدمة الصيانة', 'Rate the maintenance service')}</legend>
                        {[1, 2, 3, 4, 5].map((value) => (
                          <button
                            type="button"
                            key={value}
                            aria-label={t(`${value} من 5`, `${value} out of 5`)}
                            aria-pressed={score === value}
                            className={value <= score ? 'is-on' : ''}
                            onClick={() => setScore(value)}
                          >
                            ★
                          </button>
                        ))}
                      </fieldset>
                      <label>
                        <span>{t('ملاحظات التقييم (اختياري)', 'Rating feedback (optional)')}</span>
                        <textarea
                          rows={3}
                          maxLength={1000}
                          value={ratingComment}
                          onChange={(e) => setRatingComment(e.target.value)}
                        />
                      </label>
                      <button type="submit" className="mw-btn mw-btn--primary" disabled={busy || !score}>
                        {t('إرسال التقييم', 'Submit rating')}
                      </button>
                    </form>
                  ) : null}
                  {!staff && currentRating ? (
                    <p>
                      {t('تقييمك: ', 'Your rating: ')}
                      {currentRating.score} / 5
                    </p>
                  ) : null}
                  {work ? (
                    <button type="button" className="mw-btn mw-btn--primary" onClick={() => openPanel('reopen')}>
                      {t('إعادة فتح البلاغ', 'Reopen report')}
                    </button>
                  ) : null}
                </>
              ) : null}

              {!staff && !closed && item.stage !== 'pending_admin' ? (
                <p>
                  {maintenanceNeedsAction(item.stage)
                    ? t('فريق الصيانة يراجع البلاغ وسيحدّد موعد الزيارة.', 'The maintenance team is reviewing the report and will set an appointment.')
                    : item.stage === 'in_progress'
                      ? t('الفني ينفّذ أعمال الصيانة الآن.', 'The technician is carrying out the maintenance.')
                      : item.stage === 'on_hold'
                        ? t('الصيانة معلّقة مؤقتاً.', 'Maintenance is temporarily on hold.')
                        : item.stage === 'en_route'
                          ? t('الفني في طريقه إليك.', 'The technician is on the way.')
                          : t('تم تحديد موعد الصيانة وتعيين الفني المسؤول.', 'The appointment is set and a technician is assigned.')}
                </p>
              ) : null}
              {staff && !work ? <p>{t('لديك صلاحية الاطلاع فقط.', 'You have read-only access.')}</p> : null}
            </div>
          ) : null}

          {['hold', 'reopen', 'cancel', 'reject'].includes(panel) ? (
            <form
              className="mw-form"
              onSubmit={(event) => {
                event.preventDefault();
                void act(panel, { note });
              }}
            >
              <h3>
                {panel === 'hold'
                  ? t('تعليق الصيانة', 'Put maintenance on hold')
                  : panel === 'reopen'
                    ? t('إعادة فتح البلاغ نفسه', 'Reopen the same report')
                    : panel === 'cancel'
                      ? t('إلغاء البلاغ', 'Cancel report')
                      : t('رفض البلاغ', 'Reject report')}
              </h3>
              <label>
                <span>{t('السبب', 'Reason')}</span>
                <textarea
                  required
                  rows={4}
                  maxLength={2000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              {panel === 'reopen' ? (
                <MaintenanceTranslationPreview state={reopenTranslation} ar={ar} disabled={busy} />
              ) : null}
              <div className="mw-actions">
                <button
                  type="submit"
                  className={`mw-btn ${panel === 'cancel' || panel === 'reject' ? 'mw-btn--danger' : 'mw-btn--primary'}`}
                  disabled={
                    busy ||
                    !note.trim() ||
                    (panel === 'reopen' && (!reopenTranslation.ready || !reopenTranslation.translation))
                  }
                >
                  {t('تأكيد', 'Confirm')}
                </button>
                <button type="button" className="mw-btn" disabled={busy} onClick={() => openPanel('main')}>
                  {t('رجوع', 'Back')}
                </button>
              </div>
            </form>
          ) : null}

          {panel === 'task' ? (
            <form
              className="mw-form"
              onSubmit={(event) => {
                event.preventDefault();
                void act('task', {
                  title: taskTitle,
                  assigneeId: assignee || null,
                  priority,
                  dueDate: taskDue || undefined,
                  note,
                });
              }}
            >
              <h3>{t('تحويل البلاغ إلى مهمة', 'Convert report to a task')}</h3>
              <label>
                <span>{t('عنوان المهمة', 'Task title')}</span>
                <input required minLength={2} maxLength={200} value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} />
              </label>
              <label>
                <span>{t('المسؤول عن المهمة', 'Task assignee')}</span>
                <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <PersonOptions people={people} ar={ar} />
                </select>
              </label>
              <div className="mw-two">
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
                <label>
                  <span>{t('تاريخ الاستحقاق', 'Due date')}</span>
                  <input type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
                </label>
              </div>
              <label>
                <span>{t('تفاصيل إضافية (اختياري)', 'Additional details (optional)')}</span>
                <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div className="mw-actions">
                <button type="submit" className="mw-btn mw-btn--primary" disabled={busy}>
                  {t('إنشاء المهمة', 'Create task')}
                </button>
                <button type="button" className="mw-btn" disabled={busy} onClick={() => openPanel('main')}>
                  {t('رجوع', 'Back')}
                </button>
              </div>
            </form>
          ) : null}

          {work && item.stage !== 'pending_admin' ? (
            <div className="mw-secondary">
              <h3>{t('إجراءات أخرى', 'Other actions')}</h3>
              <div className="mw-actions">
                {activeTask ? (
                  <Link className="mw-btn" href={`/owner/tasks/${activeTask.id}`} prefetch={false}>
                    {t('فتح المهمة المرتبطة', 'Open linked task')}
                  </Link>
                ) : item.stage !== 'cancelled' && item.stage !== 'rejected' ? (
                  <button type="button" className="mw-btn" disabled={busy} onClick={() => openPanel('task')}>
                    {t('تحويل إلى مهمة', 'Convert to task')}
                  </button>
                ) : null}
                {!closed &&
                item.stage !== 'on_hold' &&
                !item.awaitingPayment &&
                !item.awaitingCost &&
                (technician || !flow.assigneeId) ? (
                  <button type="button" className="mw-btn" disabled={busy} onClick={() => openPanel('hold')}>
                    {t('تعليق', 'Put on hold')}
                  </button>
                ) : null}
                {admin &&
                !closed &&
                !(item.charge && (item.charge.paidAt || item.charge.payment === 'before_work' && item.charge.paidAt)) ? (
                  <button
                    type="button"
                    className="mw-btn mw-btn--danger"
                    disabled={busy}
                    onClick={() => openPanel('cancel')}
                  >
                    {t('إلغاء البلاغ', 'Cancel report')}
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </aside>
      </div>
    </MaintenanceDialog>
  );
}
