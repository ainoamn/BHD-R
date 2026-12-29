'use client';

import { useEffect, useState } from 'react';
import { adminGet, adminErrorText, type AdminNotice } from './admin-fetch';
import { browserNextMutation } from '@/lib/api';
import type { UtilityCatalog } from '@/lib/property-utilities-shared';

const OPTIONS = [
  ['internet', 'الإنترنت', 'Internet'],
  ['phone', 'الهاتف', 'Phone'],
  ['gas', 'الغاز', 'Gas'],
  ['cooling', 'التبريد', 'Cooling'],
] as const;

export function UtilityServicesAdmin({ locale }: { locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const [catalog, setCatalog] = useState<UtilityCatalog | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  useEffect(() => {
    adminGet<UtilityCatalog>('/api/site-admin/utility-services')
      .then(setCatalog)
      .catch((error) =>
        setNotice({
          tone: 'error',
          text: adminErrorText(error, ar, 'تعذّر تحميل إعداد الخدمات.', 'Could not load service settings.'),
        }),
      );
  }, [ar]);

  async function save(next: UtilityCatalog) {
    setBusy(true);
    setNotice(null);
    try {
      const saved = await browserNextMutation<UtilityCatalog>('/api/site-admin/utility-services', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      setCatalog(saved);
      setNotice({
        tone: 'success',
        text: ar ? 'حُفظ إعداد خدمات العقارات.' : 'Property service settings saved.',
      });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: adminErrorText(error, ar, 'تعذّر حفظ إعداد الخدمات.', 'Could not save service settings.'),
      });
    } finally {
      setBusy(false);
    }
  }

  if (!catalog) return null;

  return (
    <section className="sa-hub__module" style={{ marginTop: '1rem' }}>
      <h2>{ar ? 'خدمات العقارات' : 'Property services'}</h2>
      <p>
        {ar
          ? 'في عُمان يكون الماء والصرف الصحي حساباً واحداً. يمكن فصلهما هنا إذا استُخدم النظام في دولة أخرى. أرقام الحسابات تُدخل من تعديل العقار.'
          : 'In Oman, water and sewage share one account. Split them here if the system is used in another country. Account numbers are entered on the property edit page.'}
      </p>
      <label>
        <input
          type="checkbox"
          checked={catalog.waterSewageCombined}
          disabled={busy}
          onChange={(event) =>
            void save({ ...catalog, waterSewageCombined: event.currentTarget.checked })
          }
        />{' '}
        {ar ? 'دمج الماء والصرف الصحي في حساب واحد' : 'Combine water and sewage in one account'}
      </label>
      <div>
        {OPTIONS.map(([code, labelAr, labelEn]) => (
          <label key={code} style={{ display: 'inline-flex', gap: '0.3rem', marginInlineEnd: '0.8rem' }}>
            <input
              type="checkbox"
              checked={catalog.enabled.includes(code)}
              disabled={busy}
              onChange={(event) => {
                const enabled = event.currentTarget.checked
                  ? [...catalog.enabled, code]
                  : catalog.enabled.filter((item) => item !== code);
                void save({ ...catalog, enabled });
              }}
            />
            {ar ? labelAr : labelEn}
          </label>
        ))}
      </div>
      {notice ? <p role="status">{notice.text}</p> : null}
    </section>
  );
}
