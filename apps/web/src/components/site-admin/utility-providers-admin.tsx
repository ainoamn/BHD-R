'use client';

import { useEffect, useState } from 'react';
import { adminGet, adminErrorText, type AdminNotice } from './admin-fetch';
import { browserNextMutation } from '@/lib/api';
import type { UtilityProviderAdmin, UtilityProvidersAdmin } from '@/lib/property-utilities-providers';

export function UtilityProvidersAdmin({ locale }: { locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const [settings, setSettings] = useState<UtilityProvidersAdmin | null>(null);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  useEffect(() => {
    adminGet<UtilityProvidersAdmin>('/api/site-admin/utility-providers')
      .then(setSettings)
      .catch((error) =>
        setNotice({
          tone: 'error',
          text: adminErrorText(error, ar, 'تعذّر تحميل ربط شركات الخدمة.', 'Could not load provider links.'),
        }),
      );
  }, [ar]);

  function patch(code: string, next: Partial<UtilityProviderAdmin>) {
    setSettings((current) =>
      current
        ? {
            ...current,
            providers: current.providers.map((row) => (row.code === code ? { ...row, ...next } : row)),
          }
        : current,
    );
  }

  async function save() {
    if (!settings) return;
    setBusy(true);
    setNotice(null);
    try {
      const saved = await browserNextMutation<UtilityProvidersAdmin>('/api/site-admin/utility-providers', {
        method: 'PUT',
        body: JSON.stringify({
          inquiryEnabled: settings.inquiryEnabled,
          providers: settings.providers.map((row) => ({
            code: row.code,
            inquiryUrl: row.inquiryUrl,
            liveEnabled: row.liveEnabled,
            apiBaseUrl: row.apiBaseUrl,
            ...(keys[row.code]?.trim() ? { apiKey: keys[row.code]!.trim() } : {}),
          })),
        }),
      });
      setSettings(saved);
      setKeys({});
      setNotice({
        tone: 'success',
        text: ar ? 'حُفظ ربط شركات الخدمة.' : 'Provider links saved.',
      });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: adminErrorText(error, ar, 'تعذّر حفظ ربط شركات الخدمة.', 'Could not save provider links.'),
      });
    } finally {
      setBusy(false);
    }
  }

  if (!settings) return notice ? <p role="status">{notice.text}</p> : null;

  return (
    <section className="sa-hub__module" style={{ marginTop: '1rem' }}>
      <h2>{ar ? 'ربط شركات الخدمة' : 'Utility provider links'}</h2>
      <p>
        {ar
          ? 'زر الاستعلام في حسابات الخدمة يفتح صفحة المزوّد الآن. بعد التصاريح يُدخل عنوان الواجهة والمفتاح هنا، ثم يُفعّل الربط المباشر لجلب الفاتورة داخل الصفحة.'
          : 'The inquiry button on service accounts opens the provider page for now. After approval, enter the API URL and key here, then enable the live link to fetch the bill on the page.'}
      </p>
      <label>
        <input
          type="checkbox"
          checked={settings.inquiryEnabled}
          disabled={busy}
          onChange={(event) => setSettings({ ...settings, inquiryEnabled: event.currentTarget.checked })}
        />{' '}
        {ar ? 'إظهار زر الاستعلام في حسابات الخدمة' : 'Show the inquiry button on service accounts'}
      </label>
      {settings.providers.map((provider) => (
        <fieldset key={provider.code} style={{ marginTop: '0.7rem', border: '1px solid #d9dee3', padding: '0.55rem' }}>
          <legend>{ar ? provider.nameAr : provider.nameEn}</legend>
          <label style={{ display: 'grid', gap: '0.2rem', marginBottom: '0.4rem' }}>
            {ar ? 'صفحة الاستعلام' : 'Inquiry page'}
            <input
              dir="ltr"
              value={provider.inquiryUrl}
              disabled={busy}
              onChange={(event) => patch(provider.code, { inquiryUrl: event.currentTarget.value })}
            />
          </label>
          <label style={{ display: 'grid', gap: '0.2rem', marginBottom: '0.4rem' }}>
            {ar ? 'عنوان واجهة الربط المباشر' : 'Live API URL'}
            <input
              dir="ltr"
              value={provider.apiBaseUrl}
              disabled={busy}
              placeholder="https://"
              onChange={(event) => patch(provider.code, { apiBaseUrl: event.currentTarget.value })}
            />
          </label>
          <label style={{ display: 'grid', gap: '0.2rem', marginBottom: '0.4rem' }}>
            {ar ? 'مفتاح الربط' : 'API key'}
            <input
              dir="ltr"
              type="password"
              value={keys[provider.code] ?? ''}
              disabled={busy}
              placeholder={provider.hasApiKey ? (ar ? 'محفوظ — اتركه فارغاً للإبقاء عليه' : 'Saved — leave blank to keep') : ''}
              onChange={(event) => setKeys((current) => ({ ...current, [provider.code]: event.currentTarget.value }))}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={provider.liveEnabled}
              disabled={busy}
              onChange={(event) => patch(provider.code, { liveEnabled: event.currentTarget.checked })}
            />{' '}
            {ar ? 'تفعيل الجلب المباشر بعد توفر التصريح' : 'Enable live fetch after approval'}
          </label>
          <p>
            {provider.liveReady
              ? ar
                ? 'الربط المباشر جاهز لهذا المزوّد.'
                : 'Live link is ready for this provider.'
              : ar
                ? 'الوضع الحالي: استعلام عبر صفحة المزوّد.'
                : 'Current mode: inquiry through the provider page.'}
          </p>
        </fieldset>
      ))}
      <button type="button" disabled={busy} onClick={() => void save()}>
        {ar ? 'حفظ الربط' : 'Save links'}
      </button>
      {notice ? <p role="status">{notice.text}</p> : null}
    </section>
  );
}
