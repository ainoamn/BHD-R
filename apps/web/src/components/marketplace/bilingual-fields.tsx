'use client';

import { useEffect, useRef, useState } from 'react';
import { browserNextMutation } from '@/lib/api';

type Pair = { ar: string; en: string };

export function BilingualFields({
  locale,
  kind,
  title,
  location,
  description,
  facts,
  onTitle,
  onLocation,
  onDescription,
  titleLabelAr,
  titleLabelEn,
  locationLabelAr,
  locationLabelEn,
}: {
  locale: 'ar' | 'en';
  kind: 'auction' | 'project' | 'service';
  title: Pair;
  location: Pair;
  description: Pair;
  facts: string;
  onTitle: (next: Pair) => void;
  onLocation: (next: Pair) => void;
  onDescription: (next: Pair) => void;
  titleLabelAr: string;
  titleLabelEn: string;
  locationLabelAr: string;
  locationLabelEn: string;
}) {
  const ar = locale === 'ar';
  const [busy, setBusy] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const timers = useRef<Record<string, number>>({});

  async function translate(text: string, target: 'ar' | 'en') {
    const result = await browserNextMutation<{ text: string }>('/api/owner/marketplace/assist', {
      method: 'POST',
      body: JSON.stringify({ action: 'translate', text, target }),
    });
    return result.text;
  }

  function schedule(key: string, source: string, target: 'ar' | 'en', apply: (value: string) => void) {
    window.clearTimeout(timers.current[key]);
    if (source.trim().length < 3) return;
    timers.current[key] = window.setTimeout(() => {
      void (async () => {
        setBusy(key);
        try {
          apply(await translate(source, target));
          setHint(ar ? 'تُرجم الحقل المقابل فوراً.' : 'The matching field was translated instantly.');
        } catch {
          setHint(ar ? 'تعذرت الترجمة الفورية. يمكن إعادة المحاولة.' : 'Instant translation failed. Try again.');
        } finally {
          setBusy(null);
        }
      })();
    }, 700);
  }

  useEffect(() => {
    const current = timers.current;
    return () => {
      Object.values(current).forEach((id) => window.clearTimeout(id));
    };
  }, []);

  async function draft() {
    setBusy('draft');
    setHint(null);
    try {
      const result = await browserNextMutation<{
        titleAr: string;
        titleEn: string;
        descriptionAr: string;
        descriptionEn: string;
        locationAr: string;
        locationEn: string;
      }>('/api/owner/marketplace/assist', {
        method: 'POST',
        body: JSON.stringify({
          action: 'draft',
          kind,
          locale,
          title: title.ar || title.en,
          location: location.ar || location.en,
          facts,
        }),
      });
      onTitle({ ar: result.titleAr, en: result.titleEn });
      onLocation({ ar: result.locationAr, en: result.locationEn });
      onDescription({ ar: result.descriptionAr, en: result.descriptionEn });
      setHint(ar ? 'صيغ الإعلان بالعربية والإنجليزية من البيانات المدخلة.' : 'The listing was drafted in Arabic and English from the entered facts.');
    } catch {
      setHint(ar ? 'تعذرت الصياغة الآن.' : 'Could not draft the listing now.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="marketplace-bilingual">
      <div className="marketplace-desk__actions">
        <button className="button button--secondary button--small" type="button" onClick={() => void draft()} disabled={busy === 'draft'}>
          {busy === 'draft' ? (ar ? 'جارٍ الصياغة…' : 'Drafting…') : ar ? 'صياغة بالذكاء الاصطناعي' : 'Draft with AI'}
        </button>
        <span className="marketplace-desk__hint">
          {ar ? 'الترجمة الفورية تملأ اللغة الأخرى أثناء الكتابة.' : 'Instant translation fills the other language as you type.'}
        </span>
      </div>
      <div className="marketplace-desk__form-grid">
        <label>
          {titleLabelAr}
          <input
            name="titleAr"
            required
            minLength={3}
            value={title.ar}
            onChange={(event) => {
              const value = event.target.value;
              onTitle({ ...title, ar: value });
              if (!title.en.trim()) schedule('title-en', value, 'en', (en) => onTitle({ ar: value, en }));
            }}
          />
        </label>
        <label>
          {titleLabelEn}
          <input
            name="titleEn"
            value={title.en}
            onChange={(event) => {
              const value = event.target.value;
              onTitle({ ...title, en: value });
              if (!title.ar.trim()) schedule('title-ar', value, 'ar', (nextAr) => onTitle({ ar: nextAr, en: value }));
            }}
          />
        </label>
        <label>
          {locationLabelAr}
          <input
            name="locationAr"
            required
            value={location.ar}
            onChange={(event) => {
              const value = event.target.value;
              onLocation({ ...location, ar: value });
              if (!location.en.trim()) schedule('loc-en', value, 'en', (en) => onLocation({ ar: value, en }));
            }}
          />
        </label>
        <label>
          {locationLabelEn}
          <input
            name="locationEn"
            value={location.en}
            onChange={(event) => {
              const value = event.target.value;
              onLocation({ ...location, en: value });
              if (!location.ar.trim()) schedule('loc-ar', value, 'ar', (nextAr) => onLocation({ ar: nextAr, en: value }));
            }}
          />
        </label>
        <label className="marketplace-desk__wide">
          {ar ? 'الوصف بالعربية' : 'Arabic description'}
          <textarea
            name="descriptionAr"
            rows={4}
            value={description.ar}
            onChange={(event) => {
              const value = event.target.value;
              onDescription({ ...description, ar: value });
              if (!description.en.trim()) {
                schedule('desc-en', value, 'en', (en) => onDescription({ ar: value, en }));
              }
            }}
          />
        </label>
        <label className="marketplace-desk__wide">
          {ar ? 'الوصف بالإنجليزية' : 'English description'}
          <textarea
            name="descriptionEn"
            rows={4}
            value={description.en}
            onChange={(event) => {
              const value = event.target.value;
              onDescription({ ...description, en: value });
              if (!description.ar.trim()) {
                schedule('desc-ar', value, 'ar', (nextAr) => onDescription({ ar: nextAr, en: value }));
              }
            }}
          />
        </label>
      </div>
      {busy && busy !== 'draft' ? (
        <p className="marketplace-desk__hint">{ar ? 'جارٍ الترجمة…' : 'Translating…'}</p>
      ) : null}
      {hint ? <p className="marketplace-desk__ok">{hint}</p> : null}
    </div>
  );
}
