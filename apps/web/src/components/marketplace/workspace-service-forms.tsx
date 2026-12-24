'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from '@/i18n/navigation';
import { browserNextMutation } from '@/lib/api';

export function WorkspaceServiceRequestForm({
  locale,
  defaultKind = 'valuation',
  entryId,
}: {
  locale: 'ar' | 'en';
  defaultKind?: 'valuation' | 'office' | 'appraiser' | 'insurer';
  entryId?: string;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setMessage(null);
    setOk(false);
    try {
      await browserNextMutation('/api/owner/marketplace/services', {
        method: 'POST',
        body: JSON.stringify({
          kind: String(data.get('kind') ?? 'valuation'),
          entryId: String(data.get('entryId') ?? ''),
          fullName: String(data.get('fullName') ?? ''),
          phone: String(data.get('phone') ?? ''),
          email: String(data.get('email') ?? ''),
          city: String(data.get('city') ?? ''),
          notes: String(data.get('notes') ?? ''),
        }),
      });
      form.reset();
      setOk(true);
      setMessage(ar ? 'تم إرسال طلب الخدمة.' : 'Service request sent.');
      router.refresh();
    } catch {
      setMessage(ar ? 'تعذر إرسال الطلب. راجع الاسم ورقم الهاتف.' : 'Could not send the request.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pmh-card marketplace-desk__form" onSubmit={onSubmit}>
      <header className="pmh-card__head">
        <h2>{ar ? 'طلب خدمة' : 'Request a service'}</h2>
      </header>
      <input type="hidden" name="entryId" value={entryId ?? ''} />
      <div className="marketplace-desk__form-grid">
        <label>
          {ar ? 'نوع الخدمة' : 'Service type'}
          <select name="kind" defaultValue={defaultKind}>
            <option value="valuation">{ar ? 'تثمين عقاري' : 'Valuation'}</option>
            <option value="office">{ar ? 'مكتب عقاري' : 'Real estate office'}</option>
            <option value="appraiser">{ar ? 'مثمّن' : 'Appraiser'}</option>
            <option value="insurer">{ar ? 'تأمين' : 'Insurance'}</option>
          </select>
        </label>
        <label>
          {ar ? 'الاسم' : 'Name'}
          <input name="fullName" required minLength={2} />
        </label>
        <label>
          {ar ? 'الهاتف' : 'Phone'}
          <input name="phone" required minLength={6} />
        </label>
        <label>
          {ar ? 'البريد' : 'Email'}
          <input name="email" type="email" />
        </label>
        <label>
          {ar ? 'المدينة' : 'City'}
          <input name="city" />
        </label>
        <label className="marketplace-desk__wide">
          {ar ? 'تفاصيل الطلب' : 'Request details'}
          <textarea name="notes" rows={3} />
        </label>
      </div>
      {message ? (
        <p className={ok ? 'marketplace-desk__ok' : 'marketplace-desk__error'}>{message}</p>
      ) : null}
      <div className="marketplace-desk__actions">
        <button className="button button--primary" type="submit" disabled={busy}>
          {busy ? (ar ? 'جارٍ الإرسال…' : 'Sending…') : ar ? 'إرسال الطلب' : 'Send request'}
        </button>
      </div>
    </form>
  );
}
