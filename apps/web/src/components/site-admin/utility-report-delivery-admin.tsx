'use client';

import { useEffect, useState } from 'react';
import { adminGet, adminErrorText, type AdminNotice } from './admin-fetch';
import { browserNextMutation } from '@/lib/api';

type UtilityReportDelivery = {
  cadence: 'off' | 'weekly' | 'biweekly' | 'monthly';
  sendToOwner: boolean;
  sendToAdministration: boolean;
  recipientEmails: string[];
  lastSent: Record<string, string>;
};

const CADENCE = [
  ['off', 'متوقف', 'Off'],
  ['weekly', 'كل أسبوع', 'Weekly'],
  ['biweekly', 'كل أسبوعين', 'Every two weeks'],
  ['monthly', 'كل شهر', 'Monthly'],
] as const;

export function UtilityReportDeliveryAdmin({ locale }: { locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const [settings, setSettings] = useState<UtilityReportDelivery | null>(null);
  const [emails, setEmails] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  useEffect(() => {
    adminGet<UtilityReportDelivery>('/api/site-admin/utility-report-delivery')
      .then((value) => {
        setSettings(value);
        setEmails(value.recipientEmails.join('\n'));
      })
      .catch((error) =>
        setNotice({
          tone: 'error',
          text: adminErrorText(error, ar, 'تعذّر تحميل ضبط إرسال التقرير.', 'Could not load report delivery settings.'),
        }),
      );
  }, [ar]);

  async function save(next: UtilityReportDelivery, recipientText = emails) {
    setBusy(true);
    setNotice(null);
    try {
      const saved = await browserNextMutation<UtilityReportDelivery>('/api/site-admin/utility-report-delivery', {
        method: 'PUT',
        body: JSON.stringify({
          cadence: next.cadence,
          sendToOwner: next.sendToOwner,
          sendToAdministration: next.sendToAdministration,
          recipientEmails: recipientText
            .split(/[\n,;]+/)
            .map((item) => item.trim())
            .filter(Boolean),
        }),
      });
      setSettings(saved);
      setEmails(saved.recipientEmails.join('\n'));
      setNotice({
        tone: 'success',
        text: ar ? 'حُفظ ضبط إرسال تقرير حسابات الخدمة.' : 'Service account report delivery saved.',
      });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: adminErrorText(error, ar, 'تعذّر حفظ ضبط الإرسال.', 'Could not save delivery settings.'),
      });
    } finally {
      setBusy(false);
    }
  }

  if (!settings) return notice ? <p role="status">{notice.text}</p> : null;

  return (
    <section className="sa-hub__module" style={{ marginTop: '1rem' }}>
      <h2>{ar ? 'إرسال تقرير حسابات الخدمة' : 'Service account report delivery'}</h2>
      <p>
        {ar
          ? 'يُرسل التقرير دورياً للمالك أو من يمثله، ولإدارة الموقع، وللمستلمين الذين تختارهم هنا. الرسالة تتضمن رابط التحقق وتنزيل PDF وExcel.'
          : 'The report is sent on the chosen schedule to the owner or representative, site administration, and the recipients selected here. The message includes the verification link and PDF and Excel downloads.'}
      </p>
      <label>
        {ar ? 'الجدول' : 'Schedule'}{' '}
        <select
          value={settings.cadence}
          disabled={busy}
          onChange={(event) => void save({ ...settings, cadence: event.currentTarget.value as UtilityReportDelivery['cadence'] })}
        >
          {CADENCE.map(([value, labelAr, labelEn]) => (
            <option key={value} value={value}>
              {ar ? labelAr : labelEn}
            </option>
          ))}
        </select>
      </label>
      <label style={{ display: 'block', marginTop: '0.4rem' }}>
        <input
          type="checkbox"
          checked={settings.sendToOwner}
          disabled={busy}
          onChange={(event) => void save({ ...settings, sendToOwner: event.currentTarget.checked })}
        />{' '}
        {ar ? 'المالك أو من يمثله' : 'Owner or representative'}
      </label>
      <label style={{ display: 'block' }}>
        <input
          type="checkbox"
          checked={settings.sendToAdministration}
          disabled={busy}
          onChange={(event) => void save({ ...settings, sendToAdministration: event.currentTarget.checked })}
        />{' '}
        {ar ? 'إدارة الموقع' : 'Site administration'}
      </label>
      <label style={{ display: 'block', marginTop: '0.4rem' }}>
        {ar ? 'مستلمون إضافيون، بريد في كل سطر' : 'Additional recipients, one email per line'}
        <textarea
          rows={3}
          value={emails}
          disabled={busy}
          onChange={(event) => setEmails(event.currentTarget.value)}
          style={{ display: 'block', width: '100%', marginTop: '0.25rem' }}
        />
      </label>
      <button type="button" disabled={busy} onClick={() => void save(settings)}>
        {ar ? 'حفظ المستلمين' : 'Save recipients'}
      </button>
      {notice ? <p role="status">{notice.text}</p> : null}
    </section>
  );
}
