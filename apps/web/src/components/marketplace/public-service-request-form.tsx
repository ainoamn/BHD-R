'use client';

import { useState, type FormEvent } from 'react';
import { MARKETPLACE_CITY_LABELS, type MarketplaceCity, type MarketplaceKind } from '@/lib/marketplace-directory';

const CITIES = Object.keys(MARKETPLACE_CITY_LABELS) as MarketplaceCity[];

export function PublicServiceRequestForm({
  locale,
  kind,
  entryId,
  entryName,
}: {
  locale: string;
  kind: MarketplaceKind | 'valuation';
  entryId?: string;
  entryName?: string;
}) {
  const ar = locale !== 'en';
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'idle' | 'ok' | 'err'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (String(data.get('website') ?? '').trim()) {
      setStatus('ok');
      setMessage(ar ? 'تم استلام طلبك.' : 'Your request was received.');
      form.reset();
      return;
    }
    setBusy(true);
    setStatus('idle');
    setMessage(null);
    try {
      const response = await fetch('/api/public/service-request', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({
          kind,
          entryId: entryId ?? '',
          fullName: String(data.get('fullName') ?? '').trim(),
          phone: String(data.get('phone') ?? '').trim(),
          email: String(data.get('email') ?? '').trim(),
          city: String(data.get('city') ?? '').trim(),
          notes: String(data.get('notes') ?? '').trim(),
          consent: data.get('consent') === 'on',
          website: String(data.get('website') ?? ''),
        }),
      });
      if (!response.ok) throw new Error('request_failed');
      setStatus('ok');
      setMessage(
        ar
          ? 'تم استلام الطلب. سيتواصل معك مقدّم الخدمة أو فريق المنصة.'
          : 'Request received. The provider or the platform team will contact you.',
      );
      form.reset();
    } catch {
      setStatus('err');
      setMessage(ar ? 'تعذّر إرسال الطلب الآن. حاول مرة أخرى.' : 'Could not send the request. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="mkt-form" onSubmit={onSubmit} noValidate>
      {entryName ? (
        <p className="mkt-form__status">
          {ar ? `الطلب موجّه إلى: ${entryName}` : `Request addressed to: ${entryName}`}
        </p>
      ) : null}
      <div className="mkt-form__grid">
        <div className="mkt-form__row">
          <label htmlFor="svc-name">{ar ? 'الاسم الكامل' : 'Full name'}</label>
          <input id="svc-name" name="fullName" required maxLength={120} autoComplete="name" />
        </div>
        <div className="mkt-form__row">
          <label htmlFor="svc-phone">{ar ? 'الجوال' : 'Mobile'}</label>
          <input id="svc-phone" name="phone" type="tel" required maxLength={40} autoComplete="tel" dir="ltr" />
        </div>
      </div>
      <div className="mkt-form__grid">
        <div className="mkt-form__row">
          <label htmlFor="svc-email">{ar ? 'البريد' : 'Email'}</label>
          <input id="svc-email" name="email" type="email" maxLength={160} autoComplete="email" dir="ltr" />
        </div>
        <div className="mkt-form__row">
          <label htmlFor="svc-city">{ar ? 'المدينة' : 'City'}</label>
          <select id="svc-city" name="city" defaultValue="muscat">
            {CITIES.map((id) => (
              <option key={id} value={id}>
                {ar ? MARKETPLACE_CITY_LABELS[id].ar : MARKETPLACE_CITY_LABELS[id].en}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="mkt-form__row">
        <label htmlFor="svc-notes">{ar ? 'تفاصيل الطلب' : 'Request details'}</label>
        <textarea id="svc-notes" name="notes" maxLength={1000} />
      </div>
      <label className="mkt-form__consent">
        <input type="checkbox" name="consent" required />
        <span>
          {ar
            ? 'أوافق على التواصل معي بخصوص هذا الطلب وعلى سياسة الخصوصية.'
            : 'I agree to be contacted about this request and to the privacy policy.'}
        </span>
      </label>
      <div className="mkt-form__hp" aria-hidden="true">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {message ? (
        <p
          className={`mkt-form__status ${status === 'ok' ? 'mkt-form__status--ok' : 'mkt-form__status--err'}`}
          role="status"
        >
          {message}
        </p>
      ) : null}
      <button className="button button--gold" type="submit" disabled={busy}>
        {busy ? (ar ? 'جارٍ الإرسال…' : 'Sending…') : ar ? 'إرسال الطلب' : 'Send request'}
      </button>
    </form>
  );
}
