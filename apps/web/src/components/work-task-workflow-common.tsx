'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, browserNextMutation } from '@/lib/api';
import { tabBoundAuthHeaders } from '@/lib/identity/window-session';
import { TASK_ERRORS, TASK_STAGES, taskLocalized, type TaskStage, type TaskUpload } from '@/lib/work-task-workflow-shared';
import { TASK_PRIORITY_LABEL } from '@/lib/work-task-ui';
import '@/app/maintenance-workflow.css';
import '@/app/work-task-workflow.css';

export const TASK_API = '/api/portal/task-workflow';

export function taskApi(id?: string, operation?: string): string {
  return id
    ? `${TASK_API}/${encodeURIComponent(id)}${operation ? `/${operation}` : ''}`
    : TASK_API;
}

export async function taskGet<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: tabBoundAuthHeaders({ accept: 'application/json' }),
    signal: AbortSignal.timeout(20_000),
  });
  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: { code?: string } })
    | null;
  if (!response.ok || !payload)
    throw new ApiError(response.status, payload?.error?.code ?? 'load_failed', '');
  return payload;
}

export function taskPost<T>(url: string, body: Record<string, unknown>): Promise<T> {
  return browserNextMutation<T>(url, { method: 'POST', body: JSON.stringify(body) });
}

export function taskErrorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : error instanceof Error ? error.message : '';
}

export function taskError(error: unknown, ar: boolean): string {
  const code = taskErrorCode(error);
  const known = Object.prototype.hasOwnProperty.call(TASK_ERRORS, code)
    ? TASK_ERRORS[code]
    : undefined;
  if (known) return known[ar ? 0 : 1];
  return ar ? 'تعذّر إكمال العملية. حاول مرة أخرى.' : 'The operation could not be completed. Try again.';
}

export function TaskBadge({ stage, ar }: { stage: TaskStage; ar: boolean }) {
  const item = TASK_STAGES[stage];
  return <span className={`mw-badge mw-badge--${item.tone}`}>{ar ? item.ar : item.en}</span>;
}

export function TaskPriority({ priority, ar }: { priority: string; ar: boolean }) {
  const label = TASK_PRIORITY_LABEL[priority];
  return (
    <span className={`mw-priority mw-priority--${priority}`}>
      {label ? (ar ? label.ar : label.en) : priority}
    </span>
  );
}

export function TaskProgress({ done, total, ar }: { done: number; total: number; ar: boolean }) {
  if (!total) return <span className="mw-muted">—</span>;
  const percent = Math.round((done / total) * 100);
  return (
    <div className="tw-progress">
      <div
        className="tw-progress__bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={ar ? 'نسبة إنجاز المهام الفرعية' : 'Subtask progress'}
      >
        <i style={{ width: `${percent}%` }} />
      </div>
      <small dir="ltr">
        {done}/{total}
      </small>
    </div>
  );
}

export function TaskDialog({
  title,
  subtitle,
  onClose,
  children,
  ar,
  narrow = false,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  ar: boolean;
  narrow?: boolean;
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
      className={`mw-dialog tw-dialog${narrow ? ' mw-dialog--narrow' : ''}`}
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

type Translation = { original: string; ar: string; en: string; token: string };

export function useTaskTranslation(id: string, value: string) {
  const text = value.trim();
  const [result, setResult] = useState<{ id: string; data: Translation } | null>(null);
  const [failed, setFailed] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!text) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setFailed('');
      browserNextMutation<Translation>(taskApi(id, 'translate'), {
        method: 'POST',
        body: JSON.stringify({ text }),
        signal: controller.signal,
      })
        .then((data) => {
          if (controller.signal.aborted) return;
          if (data.original !== text || !data.ar?.trim() || !data.en?.trim() || !data.token)
            throw new Error('translation_empty');
          setResult({ id, data });
        })
        .catch(() => {
          if (!controller.signal.aborted) setFailed(text);
        });
    }, 550);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [id, text, attempt]);

  const translation =
    text && result?.id === id && result.data.original === text ? result.data : null;
  return {
    text,
    translation,
    ready: !text || Boolean(translation),
    failed: Boolean(text && failed === text && !translation),
    retry: () => {
      setFailed('');
      setAttempt((n) => n + 1);
    },
  };
}

export function TaskTextField({
  label,
  value,
  onChange,
  state,
  ar,
  required = false,
  disabled = false,
  rows = 3,
  maxLength = 2000,
  singleLine = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  state: ReturnType<typeof useTaskTranslation>;
  ar: boolean;
  required?: boolean;
  disabled?: boolean;
  rows?: number;
  maxLength?: number;
  singleLine?: boolean;
  placeholder?: string;
}) {
  return (
    <div className="tw-field">
      <label>
        <span>
          {label}
          {required ? ' *' : ''}
        </span>
        {singleLine ? (
          <input
            dir="auto"
            value={value}
            required={required}
            minLength={required ? 2 : undefined}
            maxLength={maxLength}
            disabled={disabled}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <textarea
            dir="auto"
            rows={rows}
            value={value}
            required={required}
            maxLength={maxLength}
            disabled={disabled}
            placeholder={placeholder}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </label>
      {state.text ? (
        <div className="mw-translation" aria-live="polite">
          <small className="mw-label">
            {ar
              ? 'الترجمة الفورية بالذكاء الاصطناعي — إلزامية قبل الإرسال'
              : 'Live AI translation — required before sending'}
          </small>
          {state.translation ? (
            <>
              <p lang="ar" dir="rtl">
                {state.translation.ar}
              </p>
              <p lang="en" dir="ltr">
                {state.translation.en}
              </p>
            </>
          ) : state.failed ? (
            <div className="mw-inline">
              <small className="mw-translation__error" role="alert">
                {ar ? 'تعذّرت الترجمة. أعد المحاولة للإرسال.' : 'Translation failed. Retry to send.'}
              </small>
              <button type="button" className="mw-btn" disabled={disabled} onClick={state.retry}>
                {ar ? 'إعادة الترجمة' : 'Retry translation'}
              </button>
            </div>
          ) : (
            <small className="mw-muted">{ar ? 'جارٍ الترجمة…' : 'Translating…'}</small>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function TaskText({
  text,
  ar,
  className = '',
}: {
  text: string | null | undefined;
  ar: boolean;
  className?: string;
}) {
  const [both, setBoth] = useState(false);
  if (!text) return null;
  const match = text.match(/^([\s\S]*?)(?:^|\n)— العربية —\n([\s\S]+?)\n— English —\n([\s\S]+)$/);
  if (!match)
    return (
      <p className={`mw-text ${className}`} dir="auto">
        {text}
      </p>
    );
  return (
    <div className={`tw-bilingual ${className}`}>
      {match[1] ? (
        <p className="mw-text" dir="auto">
          {match[1]}
        </p>
      ) : null}
      {both ? (
        <>
          <p className="mw-text" lang="ar" dir="rtl">
            {match[2]}
          </p>
          <p className="mw-text" lang="en" dir="ltr">
            {match[3]}
          </p>
        </>
      ) : (
        <p className="mw-text" lang={ar ? 'ar' : 'en'} dir={ar ? 'rtl' : 'ltr'}>
          {ar ? match[2] : match[3]}
        </p>
      )}
      <button type="button" className="mw-link tw-small-link" onClick={() => setBoth(!both)}>
        {both ? (ar ? 'عرض لغة واحدة' : 'Show one language') : ar ? 'عرض اللغتين' : 'Show both languages'}
      </button>
    </div>
  );
}

export function taskTitle(
  task: { title: string; titleTranslation?: string | undefined },
  ar: boolean,
): string {
  return taskLocalized(task.titleTranslation || task.title, ar);
}

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('tw_file'));
    reader.onerror = () => reject(new Error('tw_file'));
    reader.readAsDataURL(file);
  });
}

async function prepareFile(file: File): Promise<TaskUpload> {
  if (file.type === 'application/pdf') {
    if (file.size > 700_000) throw new Error('tw_file');
    return { name: file.name.slice(0, 180), data: await readFile(file) };
  }
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type))
    throw new Error('tw_file');
  if (file.size <= 700_000)
    return { name: file.name.slice(0, 180), data: await readFile(file) };
  const { compressPhoto } = await import('@/components/stays/stay-handover-form');
  const data = await compressPhoto(file, 930_000);
  return { name: `${file.name.replace(/\.[^.]+$/, '').slice(0, 170)}.jpg`, data };
}

export function TaskFilePicker({
  files,
  onChange,
  ar,
  disabled = false,
  onError,
  label,
}: {
  files: TaskUpload[];
  onChange: (files: TaskUpload[]) => void;
  ar: boolean;
  disabled?: boolean;
  onError: (error: unknown) => void;
  label?: string | undefined;
}) {
  const [loading, setLoading] = useState(false);
  return (
    <div className="tw-field">
      <label className="tw-upload">
        <span>{loading ? (ar ? 'جارٍ تجهيز الملفات…' : 'Preparing files…') : (label ?? (ar ? 'إرفاق صور أو ملفات PDF' : 'Attach images or PDF files'))}</span>
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
          disabled={disabled || loading || files.length >= 4}
          onChange={async (event) => {
            const selected = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (!selected.length) return;
            if (files.length + selected.length > 4) {
              onError(new Error('tw_file'));
              return;
            }
            setLoading(true);
            try {
              const prepared = await Promise.all(selected.map(prepareFile));
              const next = [...files, ...prepared];
              if (next.reduce((sum, file) => sum + file.data.length, 0) > 3_800_000)
                throw new Error('tw_file');
              onChange(next);
            } catch {
              onError(new Error('tw_file'));
            } finally {
              setLoading(false);
            }
          }}
        />
      </label>
      {files.length ? (
        <div className="tw-chips">
          {files.map((file, index) => (
            <span className="tw-chip" key={`${file.name}-${index}`}>
              {file.data.startsWith('data:image/') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={file.data} alt="" />
              ) : null}
              <span dir="auto">{file.name}</span>
              <button
                type="button"
                className="mw-link"
                disabled={disabled}
                aria-label={ar ? `إزالة ${file.name}` : `Remove ${file.name}`}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function TaskAttachment({
  taskId,
  file,
  ar,
  onError,
}: {
  taskId: string;
  file: { id: string; name: string };
  ar: boolean;
  onError: (error: unknown) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const image = /\.(jpe?g|png|webp|gif)$/i.test(file.name);
  const endpoint = `${taskApi(taskId, 'files')}/${encodeURIComponent(file.id)}`;

  useEffect(() => {
    if (!image) return;
    let active = true;
    let objectUrl: string | null = null;
    void fetch(endpoint, {
      credentials: 'same-origin',
      headers: tabBoundAuthHeaders(),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('load_failed');
        const blob = await response.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        /* The attachment can still be opened manually. */
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [endpoint, image]);

  async function open() {
    const popup = window.open('', '_blank');
    if (popup) popup.opener = null;
    try {
      const response = await fetch(endpoint, {
        credentials: 'same-origin',
        headers: tabBoundAuthHeaders(),
      });
      if (!response.ok) throw new Error('load_failed');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (popup) popup.location.href = objectUrl;
      else {
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = file.name;
        anchor.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (error) {
      popup?.close();
      onError(error);
    }
  }

  return (
    <button type="button" className="tw-attachment" onClick={() => void open()} title={file.name}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={file.name} />
      ) : (
        <span className="tw-attachment__icon">{image ? (ar ? 'صورة' : 'Image') : ar ? 'ملف' : 'File'}</span>
      )}
      <span dir="auto">{file.name}</span>
    </button>
  );
}

export function TaskRating({
  value,
  onChange,
  ar,
  disabled = false,
}: {
  value: number;
  onChange: (value: number) => void;
  ar: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="tw-rating" role="group" aria-label={ar ? 'التقييم' : 'Rating'}>
      <span className="mw-label">{ar ? 'تقييم الإنجاز' : 'Completion rating'}</span>
      {[1, 2, 3, 4, 5].map((score) => (
        <button
          type="button"
          key={score}
          className={score <= value ? 'is-active' : ''}
          aria-pressed={score === value}
          aria-label={`${score} / 5`}
          disabled={disabled}
          onClick={() => onChange(score === value ? 0 : score)}
        >
          ★
        </button>
      ))}
    </div>
  );
}
