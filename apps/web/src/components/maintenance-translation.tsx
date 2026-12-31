'use client';

import { useEffect, useRef, useState } from 'react';
import { ApiError, browserNextMutation } from '@/lib/api';
import { noteLanguage } from '@/lib/note-translation';
import { bilingualizeKnownMaintenanceNote } from '@/lib/tenant-requests-shared';

type Translation = { original: string; ar: string; en: string; token: string };

export function useMaintenanceTranslation({
  value,
  id,
  side,
  enabled = true,
}: {
  value: string;
  id: string;
  side: 'staff' | 'tenant';
  enabled?: boolean;
}) {
  const text = value.trim();
  const [result, setResult] = useState<Translation | null>(null);
  const [failed, setFailed] = useState<{ text: string; limited: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const cache = useRef(new Map<string, Translation>());

  useEffect(() => {
    if (!enabled || !text) return;
    const key = JSON.stringify([id, side, text]);
    const cached = cache.current.get(key);
    if (cached) {
      setResult(cached);
      setFailed(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setFailed(null);
      const base = side === 'staff' ? '/api/owner/maintenance-workflow' : '/api/tenant/maintenance-workflow';
      browserNextMutation<Translation>(`${base}/${encodeURIComponent(id)}/translate`, {
        method: 'POST',
        body: JSON.stringify({ text }),
        signal: controller.signal,
      })
        .then((data) => {
          if (controller.signal.aborted) return;
          if (
            data.original !== text ||
            !data.ar?.trim() ||
            !data.en?.trim() ||
            !data.token
          )
            throw new Error('translation_empty');
          if (cache.current.size >= 30) {
            const first = cache.current.keys().next().value;
            if (first !== undefined) cache.current.delete(first);
          }
          cache.current.set(key, data);
          setResult(data);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setFailed({
            text,
            limited: error instanceof ApiError && error.code === 'rate_limited',
          });
        });
    }, 500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [text, id, side, enabled, attempt]);

  const translation = text && result?.original === text ? result : null;
  return {
    text,
    translation,
    ready: !text || Boolean(translation),
    failed: Boolean(text && failed?.text === text && !translation),
    limited: Boolean(failed?.text === text && failed.limited),
    retry: () => {
      cache.current.delete(JSON.stringify([id, side, text]));
      setResult(null);
      setFailed(null);
      setAttempt((n) => n + 1);
    },
  };
}

export type MaintenanceTranslationState = ReturnType<typeof useMaintenanceTranslation>;

export function MaintenanceTranslationPreview({
  state,
  ar,
  disabled = false,
}: {
  state: MaintenanceTranslationState;
  ar: boolean;
  disabled?: boolean;
}) {
  if (!state.text) return null;
  const source = noteLanguage(state.text);
  const target = source === 'ar' ? 'en' : 'ar';
  const mixed =
    /[\u0600-\u06FF]/.test(state.text) && /[A-Za-z]/.test(state.text);
  return (
    <div className="mw-translation" aria-live="polite">
      <small className="mw-label">
        {ar ? 'الترجمة الفورية بالذكاء الاصطناعي — إلزامية قبل الإرسال' : 'Live AI translation — required before sending'}
      </small>
      {state.translation ? (
        mixed ? (
          <>
            <p lang="ar" dir="rtl">{state.translation.ar}</p>
            <p lang="en" dir="ltr">{state.translation.en}</p>
          </>
        ) : (
          <p lang={target} dir={target === 'ar' ? 'rtl' : 'ltr'}>
            {state.translation[target]}
          </p>
        )
      ) : state.failed ? (
        <div className="mw-inline">
          <small className="mw-translation__error" role="alert">
            {state.limited
              ? ar
                ? 'طلبات ترجمة كثيرة؛ انتظر قليلاً ثم أعد المحاولة.'
                : 'Too many translation requests. Wait a moment and try again.'
              : ar
                ? 'تعذّرت الترجمة. أعد المحاولة لإرسال الرسالة.'
                : 'Translation failed. Try again to send the message.'}
          </small>
          <button type="button" className="mw-btn" disabled={disabled} onClick={state.retry}>
            {ar ? 'إعادة الترجمة' : 'Retry translation'}
          </button>
        </div>
      ) : (
        <small className="mw-muted">{ar ? 'جارٍ الترجمة…' : 'Translating…'}</small>
      )}
    </div>
  );
}

/** Display both saved languages, including messages preceded by appointment details. */
export function MaintenanceBilingualText({ text }: { text: string }) {
  const localized = bilingualizeKnownMaintenanceNote(text);
  const partsLabel = '\nقطع الغيار والمواد · Parts and materials:\n';
  const split = localized.indexOf(partsLabel);
  if (split >= 0 && localized.startsWith('— العربية —\n')) {
    return (
      <div className="mw-bilingual">
        <MaintenanceBilingualText text={localized.slice(0, split)} />
        <MaintenanceBilingualText text={localized.slice(split + 1)} />
      </div>
    );
  }
  const match = localized.match(/^([\s\S]*?)(?:^|\n)— العربية —\n([\s\S]+?)\n— English —\n([\s\S]+)$/);
  if (!match) return <p className="mw-text">{localized}</p>;
  return (
    <div className="mw-bilingual">
      {match[1] ? <p className="mw-text">{match[1]}</p> : null}
      <p className="mw-text" lang="ar" dir="rtl">
        {match[2]}
      </p>
      <p className="mw-text" lang="en" dir="ltr">
        {match[3]}
      </p>
    </div>
  );
}
