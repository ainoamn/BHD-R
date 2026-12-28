'use client';

import { useCallback, useEffect, useState } from 'react';
import { browserNextMutation } from '@/lib/api';
import { maintenanceTime } from '@/lib/maintenance-payment-shared';
import {
  WHATSAPP_TEMPLATE_TEXT,
  type WhatsAppActionResult,
  type WhatsAppSettingsView,
  type WhatsAppTemplateStatus,
} from '@/lib/whatsapp-settings-shared';
import { adminErrorText, adminGet } from './admin-fetch';
import '@/app/payment-links.css';

const URL = '/api/site-admin/whatsapp';

type Form = {
  enabled: boolean;
  phoneNumberId: string;
  businessAccountId: string;
  token: string;
  appSecret: string;
  useTemplates: boolean;
  language: 'ar' | 'en';
  paymentTemplate: string;
  generalTemplate: string;
};

function formOf(data: WhatsAppSettingsView): Form {
  return {
    enabled: data.source === 'none' ? true : data.enabled,
    phoneNumberId: data.phoneNumberId,
    businessAccountId: data.businessAccountId,
    token: '',
    appSecret: '',
    useTemplates: data.useTemplates,
    language: data.language,
    paymentTemplate: data.paymentTemplate,
    generalTemplate: data.generalTemplate,
  };
}

function templateStatus(status: string | undefined, ar: boolean): string {
  switch (status) {
    case 'APPROVED':
      return ar ? 'معتمد' : 'Approved';
    case 'PENDING':
    case 'IN_APPEAL':
      return ar ? 'بانتظار اعتماد Meta' : 'Awaiting Meta approval';
    case 'REJECTED':
      return ar ? 'مرفوض' : 'Rejected';
    case 'PAUSED':
      return ar ? 'متوقف مؤقتاً' : 'Paused';
    case undefined:
      return ar ? 'غير موجود' : 'Not found';
    default:
      return status;
  }
}

export function WhatsAppConnectionAdmin({ locale }: { locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const [data, setData] = useState<WhatsAppSettingsView | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [tab, setTab] = useState<'settings' | 'guide' | 'activity'>('settings');
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState('');
  const [templates, setTemplates] = useState<WhatsAppTemplateStatus[] | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(
    async (reset = true) => {
      const result = await adminGet<WhatsAppSettingsView>(URL);
      setData(result);
      if (reset) setForm(formOf(result));
    },
    [],
  );

  useEffect(() => {
    load().catch((error) =>
      setNotice({
        ok: false,
        text: adminErrorText(error, ar, 'تعذّر تحميل إعدادات واتساب.', 'Could not load WhatsApp settings.'),
      }),
    );
  }, [load, ar]);

  function set<K extends keyof Form>(key: K, value: Form[K]) {
    setForm((current) => (current ? { ...current, [key]: value } : current));
  }

  async function run(body: Record<string, unknown>, save = false) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await browserNextMutation<WhatsAppActionResult>(URL, {
        method: save ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      if (result.settings) {
        setData(result.settings);
        setForm(formOf(result.settings));
      }
      if (result.templates) setTemplates(result.templates);
      if (body.action === 'disconnect') setTemplates(null);
      setNotice({ ok: result.ok, text: ar ? result.messageAr : result.messageEn });
    } catch (error) {
      setNotice({
        ok: false,
        text: adminErrorText(error, ar, 'تعذّر تنفيذ العملية. تحقق من البيانات المدخلة.', 'The action failed. Check the entered details.'),
      });
    } finally {
      setBusy(false);
    }
  }

  function copyButton(value: string, key: string) {
    return (
      <button
        type="button"
        className="button button--quiet button--tiny"
        onClick={() => {
          void navigator.clipboard
            .writeText(value)
            .then(() => setCopied(key))
            .catch(() => setCopied(null));
        }}
      >
        {copied === key ? (ar ? 'تم النسخ' : 'Copied') : ar ? 'نسخ' : 'Copy'}
      </button>
    );
  }

  const dirty = Boolean(
    data &&
      form &&
      JSON.stringify(form) !== JSON.stringify(formOf(data)),
  );
  const saved = Boolean(data?.hasToken && data.phoneNumberId);
  const actionsDisabled = busy || dirty || !saved;

  return (
    <section
      className="whatsapp-admin"
      dir={ar ? 'rtl' : 'ltr'}
      aria-labelledby="whatsapp-admin-title"
    >
      <header className="whatsapp-admin__head">
        <div>
          <h2 id="whatsapp-admin-title">{ar ? 'ربط واتساب بالموقع' : 'Connect WhatsApp to the site'}</h2>
          <span
            className="whatsapp-admin__status"
            data-enabled={data?.enabled && data.hasToken ? 'true' : 'false'}
          >
            {!data
              ? ar
                ? 'جارٍ التحميل…'
                : 'Loading…'
              : data.enabled && data.hasToken
                ? ar
                  ? 'الإرسال مفعّل'
                  : 'Sending enabled'
                : ar
                  ? 'غير مفعّل'
                  : 'Not enabled'}
          </span>
        </div>
        <div className="whatsapp-admin__tabs" role="tablist">
          {(
            [
              ['settings', 'إعدادات الربط', 'Connection settings'],
              ['guide', 'طريقة الربط', 'Setup guide'],
              ['activity', 'آخر الرسائل', 'Recent messages'],
            ] as const
          ).map(([id, labelAr, labelEn]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                if (id === 'activity') void load(false).catch(() => null);
              }}
            >
              {ar ? labelAr : labelEn}
            </button>
          ))}
        </div>
      </header>

      {notice ? (
        <p
          className={`whatsapp-admin__notice ${notice.ok ? 'is-success' : 'is-error'}`}
          role={notice.ok ? 'status' : 'alert'}
        >
          {notice.text}
        </p>
      ) : null}

      {tab === 'settings' && form && data ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run({ ...form }, true);
          }}
        >
          <div className="whatsapp-admin__grid">
            <fieldset disabled={busy}>
              <legend>{ar ? 'بيانات Meta — WhatsApp Cloud API' : 'Meta — WhatsApp Cloud API'}</legend>
              <label>
                <span>{ar ? 'معرّف رقم الهاتف' : 'Phone number ID'} <bdi dir="ltr">Phone Number ID</bdi></span>
                <input
                  className="input"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]{5,30}"
                  required={form.enabled}
                  value={form.phoneNumberId}
                  onChange={(event) => set('phoneNumberId', event.target.value.trim())}
                />
              </label>
              <label>
                <span>
                  {ar ? 'معرّف حساب واتساب للأعمال' : 'WhatsApp Business Account ID'}{' '}
                  <bdi dir="ltr">WABA ID</bdi>
                </span>
                <input
                  className="input"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]{5,30}"
                  value={form.businessAccountId}
                  onChange={(event) => set('businessAccountId', event.target.value.trim())}
                />
              </label>
              <label>
                <span>{ar ? 'رمز الوصول الدائم' : 'Permanent access token'}</span>
                <input
                  className="input"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required={form.enabled && !data.hasToken}
                  placeholder={
                    data.hasToken
                      ? ar
                        ? 'محفوظ — اتركه فارغاً للإبقاء عليه'
                        : 'Saved — leave blank to keep it'
                      : ''
                  }
                  value={form.token}
                  onChange={(event) => set('token', event.target.value)}
                />
              </label>
              <label>
                <span>{ar ? 'المفتاح السري للتطبيق (اختياري)' : 'App secret (optional)'}</span>
                <input
                  className="input"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  placeholder={
                    data.hasAppSecret
                      ? ar
                        ? 'محفوظ — اتركه فارغاً للإبقاء عليه'
                        : 'Saved — leave blank to keep it'
                      : ''
                  }
                  value={form.appSecret}
                  onChange={(event) => set('appSecret', event.target.value)}
                />
              </label>
            </fieldset>

            <fieldset disabled={busy}>
              <legend>{ar ? 'قوالب الرسائل' : 'Message templates'}</legend>
              <label className="whatsapp-admin__check">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(event) => set('enabled', event.target.checked)}
                />
                <span>{ar ? 'تفعيل إرسال رسائل واتساب من الموقع' : 'Enable WhatsApp messages from the site'}</span>
              </label>
              <label className="whatsapp-admin__check">
                <input
                  type="checkbox"
                  checked={form.useTemplates}
                  onChange={(event) => set('useTemplates', event.target.checked)}
                />
                <span>{ar ? 'استخدام قوالب معتمدة من Meta' : 'Use Meta-approved templates'}</span>
              </label>
              {form.useTemplates ? (
                <div className="whatsapp-admin__templates">
                  <label>
                    <span>{ar ? 'لغة القوالب' : 'Template language'}</span>
                    <select
                      className="input"
                      value={form.language}
                      onChange={(event) => {
                        set('language', event.target.value === 'en' ? 'en' : 'ar');
                        setTemplates(null);
                      }}
                    >
                      <option value="ar">العربية</option>
                      <option value="en">English</option>
                    </select>
                  </label>
                  <label>
                    <span>{ar ? 'قالب الفاتورة والدفع' : 'Invoice and payment template'}</span>
                    <input
                      className="input"
                      dir="ltr"
                      required
                      pattern="[a-z0-9_]{1,120}"
                      value={form.paymentTemplate}
                      onChange={(event) => set('paymentTemplate', event.target.value.trim())}
                    />
                  </label>
                  <label>
                    <span>{ar ? 'قالب الإشعارات الأخرى' : 'Other notifications template'}</span>
                    <input
                      className="input"
                      dir="ltr"
                      pattern="[a-z0-9_]{1,120}"
                      value={form.generalTemplate}
                      onChange={(event) => set('generalTemplate', event.target.value.trim())}
                    />
                  </label>
                </div>
              ) : (
                <p className="whatsapp-admin__hint">
                  {ar
                    ? 'الرسائل النصية العادية تصل فقط إذا راسل العميل رقم النشاط خلال آخر 24 ساعة.'
                    : 'Plain text messages are delivered only if the customer messaged the business number within the last 24 hours.'}
                </p>
              )}
              {templates ? (
                <ul className="whatsapp-admin__template-status">
                  {[data.paymentTemplate, data.generalTemplate].filter(Boolean).map((name) => (
                    <li key={name}>
                      <bdi dir="ltr">{name}</bdi>
                      <span>
                        {templateStatus(
                          templates.find((item) => item.name === name)?.status,
                          ar,
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </fieldset>
          </div>

          <div className="whatsapp-admin__actions">
            <button type="submit" className="button button--primary button--tiny" disabled={busy}>
              {ar ? 'حفظ الإعدادات' : 'Save settings'}
            </button>
            <button
              type="button"
              className="button button--quiet button--tiny"
              disabled={actionsDisabled}
              onClick={() => void run({ action: 'check' })}
            >
              {ar ? 'التحقق من الاتصال' : 'Check connection'}
            </button>
            <button
              type="button"
              className="button button--quiet button--tiny"
              disabled={actionsDisabled || !form.useTemplates}
              onClick={() => void run({ action: 'create_templates' })}
            >
              {ar ? 'إنشاء القوالب لدى Meta' : 'Create templates in Meta'}
            </button>
            <div className="whatsapp-admin__test">
              <input
                className="input"
                dir="ltr"
                type="tel"
                value={phone}
                placeholder={ar ? 'رقم الجوال للتجربة' : 'Test mobile number'}
                aria-label={ar ? 'رقم الجوال للرسالة التجريبية' : 'Mobile number for test message'}
                onChange={(event) => setPhone(event.target.value)}
              />
              <button
                type="button"
                className="button button--quiet button--tiny"
                disabled={actionsDisabled || !phone.trim()}
                onClick={() => void run({ action: 'test', phone: phone.trim() })}
              >
                {ar ? 'إرسال رسالة تجريبية' : 'Send test message'}
              </button>
            </div>
            {data.source === 'database' && data.hasToken ? (
              <button
                type="button"
                className="button button--danger button--tiny"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      ar
                        ? 'فصل واتساب وحذف بيانات الربط المحفوظة؟'
                        : 'Disconnect WhatsApp and delete the saved connection details?',
                    )
                  ) {
                    void run({ action: 'disconnect' });
                  }
                }}
              >
                {ar ? 'فصل الربط' : 'Disconnect'}
              </button>
            ) : null}
          </div>
          {dirty ? (
            <p className="whatsapp-admin__hint">
              {ar ? 'احفظ التغييرات قبل التحقق أو الإرسال التجريبي.' : 'Save your changes before checking or sending a test.'}
            </p>
          ) : null}
        </form>
      ) : null}

      {tab === 'guide' ? (
        <div className="whatsapp-admin__guide">
          <ol>
            <li>
              {ar ? (
                <>
                  افتح{' '}
                  <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">
                    Meta for Developers
                  </a>{' '}
                  وأنشئ تطبيقاً من نوع Business، ثم أضف إليه منتج WhatsApp.
                </>
              ) : (
                <>
                  Open{' '}
                  <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">
                    Meta for Developers
                  </a>
                  , create a Business app, and add the WhatsApp product.
                </>
              )}
            </li>
            <li>
              {ar
                ? 'من WhatsApp ← API Setup أضف رقم النشاط، وانسخ Phone Number ID وWhatsApp Business Account ID إلى هذه الصفحة.'
                : 'In WhatsApp → API Setup, add the business number and copy the Phone Number ID and WhatsApp Business Account ID to this page.'}
            </li>
            <li>
              {ar ? (
                <>
                  من{' '}
                  <a
                    href="https://business.facebook.com/settings/system-users"
                    target="_blank"
                    rel="noreferrer"
                  >
                    إعدادات أعمال Meta
                  </a>{' '}
                  أنشئ مستخدم نظام (System User)، وامنحه صلاحية الوصول إلى التطبيق وحساب واتساب، ثم أنشئ رمزاً دائماً بالصلاحيتين{' '}
                  <bdi dir="ltr">whatsapp_business_messaging</bdi> و
                  <bdi dir="ltr">whatsapp_business_management</bdi>.
                </>
              ) : (
                <>
                  In{' '}
                  <a
                    href="https://business.facebook.com/settings/system-users"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Meta Business Settings
                  </a>
                  , create a System User, assign it the app and WhatsApp account, and generate a permanent token with{' '}
                  <bdi dir="ltr">whatsapp_business_messaging</bdi> and{' '}
                  <bdi dir="ltr">whatsapp_business_management</bdi>.
                </>
              )}
            </li>
            <li>
              {ar
                ? 'احفظ الإعدادات، واضغط «التحقق من الاتصال»، ثم «إنشاء القوالب لدى Meta». بعد اعتماد القوالب أرسل رسالة تجريبية.'
                : 'Save the settings, select Check connection, then Create templates in Meta. Send a test message after the templates are approved.'}
            </li>
            <li>
              {ar
                ? 'أضف وسيلة دفع في WhatsApp Manager، وحوّل التطبيق في Meta إلى وضع Live، وأكمل توثيق النشاط لرفع حدود الإرسال.'
                : 'Add a payment method in WhatsApp Manager, switch the Meta app to Live mode, and complete business verification to raise sending limits.'}
            </li>
          </ol>

          <div className="whatsapp-admin__webhook">
            <strong>{ar ? 'استقبال حالات التسليم (اختياري)' : 'Delivery status updates (optional)'}</strong>
            <p className="whatsapp-admin__hint">
              {ar
                ? 'أدخل App Secret من App settings ← Basic في تطبيق Meta واحفظه. ثم أضف الرابط ورمز التحقق أدناه في WhatsApp ← Configuration ← Webhook، واشترك في حقل messages، واضغط «تفعيل استقبال الحالات».'
                : 'Enter and save the App Secret from App settings → Basic in the Meta app. Add the URL and verify token below under WhatsApp → Configuration → Webhook, subscribe to messages, then select Enable status updates.'}
            </p>
            {data?.verifyToken ? (
              <>
                <div className="whatsapp-admin__copy">
                  <span>Callback URL</span>
                  <input className="input" dir="ltr" readOnly value={data.webhookUrl} aria-label="Callback URL" />
                  {copyButton(data.webhookUrl, 'url')}
                </div>
                <div className="whatsapp-admin__copy">
                  <span>Verify token</span>
                  <input className="input" dir="ltr" readOnly value={data.verifyToken} aria-label="Verify token" />
                  {copyButton(data.verifyToken, 'verify')}
                </div>
                <div>
                  <button
                    type="button"
                    className="button button--quiet button--tiny"
                    disabled={actionsDisabled || !data.businessAccountId}
                    onClick={() => void run({ action: 'subscribe' })}
                  >
                    {ar ? 'تفعيل استقبال الحالات' : 'Enable status updates'}
                  </button>
                </div>
              </>
            ) : (
              <p className="whatsapp-admin__hint">
                {ar ? 'يظهر رابط الاستقبال بعد حفظ الإعدادات أول مرة.' : 'The callback details appear after you first save the settings.'}
              </p>
            )}
            <details>
              <summary>{ar ? 'نص القوالب' : 'Template text'}</summary>
              <p dir={form?.language === 'en' ? 'ltr' : 'rtl'}>
                <bdi dir="ltr">{form?.paymentTemplate}</bdi>:{' '}
                {WHATSAPP_TEMPLATE_TEXT[form?.language ?? 'ar'].payment}
              </p>
              <p dir={form?.language === 'en' ? 'ltr' : 'rtl'}>
                <bdi dir="ltr">{form?.generalTemplate}</bdi>:{' '}
                {WHATSAPP_TEMPLATE_TEXT[form?.language ?? 'ar'].general}
              </p>
            </details>
          </div>
        </div>
      ) : null}

      {tab === 'activity' && data ? (
        data.recent.length ? (
          <div className="whatsapp-admin__activity">
            <table>
              <thead>
                <tr>
                  <th>{ar ? 'المستلم' : 'Recipient'}</th>
                  <th>{ar ? 'الوقت' : 'Time'}</th>
                  <th>{ar ? 'الحالة' : 'Status'}</th>
                  <th>{ar ? 'التفاصيل' : 'Details'}</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((item) => (
                  <tr key={item.id}>
                    <td><bdi dir="ltr">{item.recipient}</bdi></td>
                    <td>{maintenanceTime(item.at, ar)}</td>
                    <td>
                      {
                        {
                          sent: ar ? 'أُرسلت' : 'Sent',
                          delivered: ar ? 'وصلت' : 'Delivered',
                          read: ar ? 'قُرئت' : 'Read',
                          queued: ar ? 'في قائمة الإرسال' : 'Queued',
                          failed: ar ? 'فشل الإرسال' : 'Failed',
                        }[item.status]
                      }
                    </td>
                    <td dir="auto">{item.error ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="whatsapp-admin__hint">{ar ? 'لا توجد رسائل واتساب بعد.' : 'No WhatsApp messages yet.'}</p>
        )
      ) : null}
    </section>
  );
}
