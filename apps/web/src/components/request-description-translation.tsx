'use client';

import { useEffect, useRef, useState } from 'react';
import { TENANT_NOTE_SERVICE } from '@/components/note-translate';
import {
  hasNoteTranslation,
  joinNoteTranslation,
  noteForLocale,
  noteLanguage,
  otherLanguage,
  type NoteLang,
} from '@/lib/note-translation';

type Translation = { text: string; target: NoteLang };

const cache = new Map<string, Translation>();
const pending = new Map<string, Promise<Translation>>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export const BILINGUAL_DESCRIPTION_MAX = 4100;

export function cachedDescriptionTranslation(value: string): Translation | null {
  return cache.get(value.trim()) ?? null;
}

export function translateDescription(value: string): Promise<Translation> {
  const original = value.trim();
  const cached = cache.get(original);
  if (cached) return Promise.resolve(cached);
  const running = pending.get(original);
  if (running) return running;
  const target = otherLanguage(noteLanguage(original));
  const promise = TENANT_NOTE_SERVICE.translate(original, target)
    .then((result) => {
      const text = result.text?.trim();
      if (!text) throw new Error('translation_empty');
      const translation = { text, target };
      if (cache.size >= 100) {
        const first = cache.keys().next().value;
        if (first !== undefined) cache.delete(first);
      }
      cache.set(original, translation);
      notify();
      return translation;
    })
    .finally(() => pending.delete(original));
  pending.set(original, promise);
  return promise;
}

export function bilingualDescription(value: string): string {
  const original = value.trim();
  const translation = cache.get(original);
  if (!translation) return original;
  return joinNoteTranslation(original, translation.text, translation.target);
}

/** Live translation of a request description; the wizard saves both languages before moving on. */
export function RequestDescriptionTranslation({
  value,
  locale,
}: {
  value: string;
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const original = value.trim();
  const [, setVersion] = useState(0);
  const [status, setStatus] = useState<{ text: string; state: 'loading' | 'error' } | null>(null);
  const translation = cachedDescriptionTranslation(original);
  const waitingSince = useRef<number | null>(null);

  useEffect(() => {
    const listener = () => setVersion((version) => version + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!original || cachedDescriptionTranslation(original)) {
      waitingSince.current = null;
      return;
    }
    let active = true;
    const now = Date.now();
    waitingSince.current ??= now;
    // Wait for a short pause, but still translate during continuous typing.
    const delay = Math.max(0, Math.min(300, 1200 - (now - waitingSince.current)));
    const timer = window.setTimeout(() => {
      waitingSince.current = null;
      setStatus({ text: original, state: 'loading' });
      translateDescription(original)
        .then(() => {
          if (active) {
            setStatus(null);
            setVersion((version) => version + 1);
          }
        })
        .catch(() => {
          if (active) setStatus({ text: original, state: 'error' });
        });
    }, delay);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [original]);

  if (!original) return null;
  const target = translation?.target ?? otherLanguage(noteLanguage(original));
  return (
    <div className="tenant-wizard__translation" aria-live="polite">
      <strong>
        {target === 'en'
          ? ar
            ? 'الترجمة الفورية إلى الإنجليزية'
            : 'Live translation into English'
          : ar
            ? 'الترجمة الفورية إلى العربية'
            : 'Live translation into Arabic'}
      </strong>
      {translation ? (
        <p lang={target} dir={target === 'ar' ? 'rtl' : 'ltr'}>
          {translation.text}
        </p>
      ) : status?.text === original && status.state === 'error' ? (
        <small>
          {ar
            ? 'تعذّرت الترجمة الآن. سيعيد النظام المحاولة عند الضغط على «التالي».'
            : 'Translation is unavailable now. The system will try again when you select “Next”.'}
        </small>
      ) : (
        <small>{ar ? 'جارٍ ترجمة الوصف…' : 'Translating the description…'}</small>
      )}
    </div>
  );
}

/** Show the reader's language for titles generated from the selected request type. */
export function requestSubjectForLocale(subject: string, ar: boolean): string {
  const parts = subject.split(' | ');
  if (
    parts.length === 2 &&
    /[\u0600-\u06FF]/.test(parts[0]!) &&
    /[A-Za-z]/.test(parts[1]!) &&
    !/[\u0600-\u06FF]/.test(parts[1]!)
  ) {
    return ar ? parts[0]! : parts[1]!;
  }
  if (hasNoteTranslation(subject)) return noteForLocale(subject, ar ? 'ar' : 'en');
  return subject;
}

/** Both language versions, each in its own writing direction. */
export function BilingualDescription({ text }: { text: string }) {
  const match = text.match(/^([\s\S]*?)\n(— (?:English|العربية) —)\n([\s\S]+)$/);
  if (!match) return <bdi>{text}</bdi>;
  const target = match[2] === '— العربية —' ? 'ar' : 'en';
  const source = target === 'ar' ? 'en' : 'ar';
  return (
    <>
      <span className="tenant-wizard__language" lang={source} dir={source === 'ar' ? 'rtl' : 'ltr'}>
        {match[1]}
      </span>
      <span className="tenant-wizard__language" lang={target} dir={target === 'ar' ? 'rtl' : 'ltr'}>
        {match[3]}
      </span>
    </>
  );
}
