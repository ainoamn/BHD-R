'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, browserNextMutation } from '@/lib/api';
import {
  DEFAULT_EMAIL_TEMPLATE,
  MESSAGE_CATEGORIES,
  renderConfiguredEmail,
  renderConfiguredWhatsApp,
  resolveEmailTemplate,
  resolveWhatsAppTemplate,
  sampleMessage,
  sampleWhatsApp,
  type EmailTemplateSettings,
  type MessageChannel,
  type MessageTemplateDefinition,
  type MessageTemplateStore,
  type WhatsAppTemplateSettings,
} from '@/lib/message-templates-shared';
import '@/app/message-templates-admin.css';

type Delivery = {
  id: string;
  channel: string;
  subject: string | null;
  template_id: string | null;
  aggregate_type: string;
  occurred_at: string;
  published_at: string | null;
  attempts: number;
  error: string | null;
};

type Draft = EmailTemplateSettings | WhatsAppTemplateSettings;

const FIELD_LABELS: Record<string, [string, string]> = {
  subject: ['عنوان البريد', 'Email subject'],
  title: ['العنوان الرئيسي', 'Main heading'],
  intro: ['المقدمة', 'Introduction'],
  lines: ['نص الرسالة', 'Message text'],
  button: ['نص الزر', 'Button text'],
  footnote: ['ملاحظة أسفل الرسالة', 'Footnote'],
};

function inheritedStore(store: MessageTemplateStore, id: string): MessageTemplateStore {
  if (id === 'global') return {};
  return store.global ? { global: store.global } : {};
}

function difference<T extends Record<string, unknown>>(value: T, base: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(value) as Array<keyof T>) {
    if (key === 'phrases') {
      const phrases = value.phrases as Record<string, string>;
      if (phrases && Object.keys(phrases).length) result[key] = value[key];
    } else if (JSON.stringify(value[key]) !== JSON.stringify(base[key])) {
      result[key] = value[key];
    }
  }
  return result;
}

export function MessageTemplatesAdmin({ locale }: { locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const t = (arabic: string, english: string) => (ar ? arabic : english);
  const [templates, setTemplates] = useState<MessageTemplateDefinition[]>([]);
  const [store, setStore] = useState<MessageTemplateStore>({});
  const [recent, setRecent] = useState<Delivery[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [selected, setSelected] = useState('global');
  const [channel, setChannel] = useState<MessageChannel>('email');
  const [channelFilter, setChannelFilter] = useState<'all' | 'email' | 'whatsapp'>('all');
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Draft>(DEFAULT_EMAIL_TEMPLATE);
  const [baseline, setBaseline] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<'templates' | 'log'>('templates');
  const [mobilePreview, setMobilePreview] = useState(false);
  const focused = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
        const response = await fetch('/api/site-admin/message-templates', {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: tabBoundAuthHeaders({ accept: 'application/json' }),
        });
        if (!response.ok) throw new Error('load_failed');
        const data = (await response.json()) as {
          templates: MessageTemplateDefinition[];
          store: MessageTemplateStore;
          recent: Delivery[];
          canEdit: boolean;
        };
        if (!active) return;
        setTemplates(data.templates);
        setStore(data.store);
        setRecent(data.recent);
        setCanEdit(data.canEdit);
        const initial = resolveEmailTemplate(data.store, 'global');
        setDraft(initial);
        setBaseline(JSON.stringify(initial));
      } catch {
        if (active) setError(ar ? 'تعذّر تحميل قوالب الرسائل.' : 'Unable to load message templates.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [ar]);

  const dirty = baseline !== '' && JSON.stringify(draft) !== baseline;
  const definition = templates.find((item) => item.id === selected);

  function select(id: string, nextChannel: MessageChannel, nextStore = store) {
    if (dirty && !window.confirm(t('لديك تعديلات غير محفوظة. هل تريد تجاهلها؟', 'Discard unsaved changes?'))) {
      return;
    }
    const value =
      nextChannel === 'email'
        ? resolveEmailTemplate(nextStore, id)
        : resolveWhatsAppTemplate(nextStore, id);
    setSelected(id);
    setChannel(nextChannel);
    setDraft(value);
    setBaseline(JSON.stringify(value));
    setError(null);
    setNotice(null);
    focused.current = null;
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return templates.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (
        channelFilter === 'whatsapp' &&
        item.id !== 'global' &&
        (!item.whatsapp || item.whatsapp === 'none')
      ) {
        return false;
      }
      if (!query) return true;
      return [item.nameAr, item.nameEn, item.sourceAr, item.sourceEn, item.id]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [templates, category, search, channelFilter]);

  const preview = useMemo(() => {
    if (!definition) return null;
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://r.bhd-om.com';
    const sample = sampleMessage(definition, origin);
    const previewStore: MessageTemplateStore =
      channel === 'email'
        ? { [definition.id]: { email: draft as EmailTemplateSettings } }
        : { [definition.id]: { whatsapp: draft as WhatsAppTemplateSettings } };
    try {
      if (channel === 'email') {
        return {
          email: renderConfiguredEmail(sample, definition, previewStore, {
            origin,
            seed: definition.id,
          }),
          whatsapp: null,
        };
      }
      return {
        email: null,
        whatsapp: renderConfiguredWhatsApp(sampleWhatsApp(sample), definition, previewStore),
      };
    } catch {
      return null;
    }
  }, [definition, draft, channel]);

  async function save(reset = false) {
    if (!definition || busy) return;
    if (
      reset &&
      !window.confirm(t('هل تريد استعادة القالب الافتراضي؟', 'Restore the default template?'))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const inherited = inheritedStore(store, selected);
      const changes =
        channel === 'email'
          ? difference(
              draft as EmailTemplateSettings as unknown as Record<string, unknown>,
              resolveEmailTemplate(inherited, selected) as unknown as Record<string, unknown>,
            )
          : difference(
              draft as WhatsAppTemplateSettings as unknown as Record<string, unknown>,
              resolveWhatsAppTemplate(inherited, selected) as unknown as Record<string, unknown>,
            );
      const result = await browserNextMutation<{ store: MessageTemplateStore }>(
        '/api/site-admin/message-templates',
        {
          method: 'PUT',
          body: JSON.stringify({
            id: selected,
            channel,
            reset,
            ...(reset ? {} : { [channel]: changes }),
          }),
        },
      );
      setStore(result.store);
      const next =
        channel === 'email'
          ? resolveEmailTemplate(result.store, selected)
          : resolveWhatsAppTemplate(result.store, selected);
      setDraft(next);
      setBaseline(JSON.stringify(next));
      setNotice(
        reset
          ? t('تمت استعادة القالب الافتراضي.', 'Default template restored.')
          : t('تم حفظ القالب، وسيُطبق على الرسائل القادمة.', 'Template saved for upcoming messages.'),
      );
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : '';
      setError(
        code === 'security_content_required'
          ? t(
              'يجب أن تحتفظ رسالة الأمان بالمتغير {message} لإرسال رمز التحقق أو رابط الاستعادة.',
              'Security messages must retain {message} to send the verification code or recovery link.',
            )
          : t('تعذّر حفظ القالب. راجع الحقول وحاول مرة أخرى.', 'Unable to save. Check the fields and try again.'),
      );
    } finally {
      setBusy(false);
    }
  }

  function setField(key: string, value: string | boolean) {
    setDraft((current) => ({ ...current, [key]: value }) as Draft);
    setNotice(null);
  }

  function setPhrase(key: string, original: string, value: string) {
    setDraft((current) => {
      const phrases = { ...current.phrases };
      if (value === original) delete phrases[key];
      else phrases[key] = value;
      return { ...current, phrases };
    });
    setNotice(null);
  }

  function insertVariable(variable: string) {
    const element = focused.current;
    if (!element || !definition) return;
    const field = element.dataset.field;
    const phrase = element.dataset.phrase;
    const start = element.selectionStart ?? element.value.length;
    const end = element.selectionEnd ?? start;
    const token = `{${variable}}`;
    const value = element.value.slice(0, start) + token + element.value.slice(end);
    if (phrase) {
      const original = definition.phrases.find((item) => item.key === phrase)?.text ?? '';
      setPhrase(phrase, original, value);
    } else if (field) {
      setField(field, value);
    }
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(start + token.length, start + token.length);
    });
  }

  const email = channel === 'email' ? (draft as EmailTemplateSettings) : null;
  const whatsapp = channel === 'whatsapp' ? (draft as WhatsAppTemplateSettings) : null;

  function input(
    key: string,
    label: string,
    value: string,
    multiline = false,
    rows = 2,
  ) {
    return (
      <label className="msg-admin__field" key={key}>
        <span>{label}</span>
        {multiline ? (
          <textarea
            dir="auto"
            rows={rows}
            value={value}
            data-field={key}
            disabled={!canEdit || busy}
            onFocus={(event) => {
              focused.current = event.currentTarget;
            }}
            onChange={(event) => setField(key, event.target.value)}
          />
        ) : (
          <input
            dir="auto"
            value={value}
            data-field={key}
            disabled={!canEdit || busy}
            onFocus={(event) => {
              focused.current = event.currentTarget;
            }}
            onChange={(event) => setField(key, event.target.value)}
          />
        )}
      </label>
    );
  }

  const variables: Array<[string, string]> =
    channel === 'email'
      ? [
          ['name', t('اسم المستلم', 'Recipient name')],
          ['greeting', t('التحية', 'Greeting')],
          ['subject', t('العنوان الأصلي', 'Original subject')],
          ['title', t('العنوان الرئيسي', 'Main heading')],
          ['message', t('محتوى الرسالة', 'Message content')],
          ['details', t('التفاصيل', 'Details')],
          ['button', t('نص الزر', 'Button text')],
        ]
      : [
          ['name', t('اسم المستلم', 'Recipient name')],
          ['title', t('العنوان', 'Title')],
          ['message', t('الرسالة كاملة', 'Full message')],
          ['content', t('محتوى الرسالة', 'Message content')],
          ['details', t('التفاصيل', 'Details')],
          ['link', t('رابط الإجراء', 'Action link')],
          ['documents', t('روابط المستندات', 'Document links')],
        ];

  return (
    <div className="msg-admin" dir={ar ? 'rtl' : 'ltr'}>
      <header className="msg-admin__header">
        <div>
          <h1>{t('قوالب البريد الإلكتروني وواتساب', 'Email and WhatsApp templates')}</h1>
          <p>
            {t(
              'عدّل محتوى الرسائل التي ترسلها المنصة وعاينها قبل الحفظ.',
              'Edit and preview the messages sent by the platform.',
            )}
          </p>
        </div>
        <div className="msg-admin__tabs">
          <button
            type="button"
            className={view === 'templates' ? 'is-active' : ''}
            onClick={() => setView('templates')}
          >
            {t('القوالب', 'Templates')} ({templates.length})
          </button>
          <button
            type="button"
            className={view === 'log' ? 'is-active' : ''}
            onClick={() => setView('log')}
          >
            {t('سجل الإرسال', 'Delivery log')}
          </button>
        </div>
      </header>

      {error ? (
        <p className="msg-admin__error" role="alert">
          {error}
        </p>
      ) : null}
      {loading ? <p role="status">{t('جارٍ تحميل القوالب…', 'Loading templates…')}</p> : null}

      {!loading && view === 'log' ? (
        <div className="msg-admin__log">
          <table>
            <thead>
              <tr>
                <th>{t('التاريخ', 'Date')}</th>
                <th>{t('القناة', 'Channel')}</th>
                <th>{t('الرسالة', 'Message')}</th>
                <th>{t('مصدر الإرسال', 'Source')}</th>
                <th>{t('الحالة', 'Status')}</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((item) => {
                const template = templates.find((entry) => entry.id === item.template_id);
                return (
                  <tr key={item.id}>
                    <td>
                      {new Date(item.occurred_at).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
                        timeZone: 'Asia/Muscat',
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td>
                      {item.channel === 'whatsapp'
                        ? t('واتساب', 'WhatsApp')
                        : t('البريد الإلكتروني', 'Email')}
                    </td>
                    <td>
                      {template ? (
                        <button
                          type="button"
                          className="msg-admin__link"
                          onClick={() => {
                            setView('templates');
                            select(template.id, item.channel === 'whatsapp' ? 'whatsapp' : 'email');
                          }}
                        >
                          {ar ? template.nameAr : template.nameEn || template.nameAr}
                        </button>
                      ) : (
                        item.subject || '—'
                      )}
                    </td>
                    <td>{template ? (ar ? template.sourceAr : template.sourceEn) : item.aggregate_type}</td>
                    <td title={item.error ?? undefined}>
                      {item.published_at
                        ? t('أُرسلت', 'Sent')
                        : item.attempts >= 6
                          ? t('فشل الإرسال', 'Failed')
                          : t('في قائمة الإرسال', 'Queued')}
                    </td>
                  </tr>
                );
              })}
              {!recent.length ? (
                <tr>
                  <td colSpan={5}>{t('لا توجد رسائل مسجلة.', 'No recorded messages.')}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      {!loading && view === 'templates' ? (
        <div className="msg-admin__layout">
          <aside className="msg-admin__list-panel">
            <input
              className="msg-admin__search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('بحث في القوالب…', 'Search templates…')}
              aria-label={t('بحث في القوالب', 'Search templates')}
            />
            <div className="msg-admin__filters">
              <select
                aria-label={t('التصنيف', 'Category')}
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="all">{t('جميع التصنيفات', 'All categories')}</option>
                {Object.entries(MESSAGE_CATEGORIES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {ar ? label.ar : label.en}
                  </option>
                ))}
              </select>
              <select
                aria-label={t('قناة الإرسال', 'Sending channel')}
                value={channelFilter}
                onChange={(event) =>
                  setChannelFilter(event.target.value as 'all' | 'email' | 'whatsapp')
                }
              >
                <option value="all">{t('جميع القنوات', 'All channels')}</option>
                <option value="email">{t('البريد الإلكتروني', 'Email')}</option>
                <option value="whatsapp">{t('واتساب المستخدم', 'Active WhatsApp')}</option>
              </select>
            </div>
            <nav className="msg-admin__list" aria-label={t('قائمة القوالب', 'Template list')}>
              {filtered.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={item.id === selected ? 'is-active' : ''}
                  aria-current={item.id === selected ? 'true' : undefined}
                  onClick={() => {
                    if (item.id !== selected) {
                      const nextChannel =
                        channelFilter === 'whatsapp' || item.id.startsWith('whatsapp-')
                          ? 'whatsapp'
                          : channel;
                      select(item.id, nextChannel);
                    }
                  }}
                >
                  <strong>{ar ? item.nameAr : item.nameEn || item.nameAr}</strong>
                  <small>
                    {ar ? item.sourceAr : item.sourceEn}
                    {store[item.id] ? ` · ${t('معدّل', 'Edited')}` : ''}
                  </small>
                </button>
              ))}
              {!filtered.length ? (
                <p className="msg-admin__muted">{t('لا توجد قوالب مطابقة.', 'No matching templates.')}</p>
              ) : null}
            </nav>
          </aside>

          {definition ? (
            <section className="msg-admin__editor">
              <div className="msg-admin__editor-head">
                <div>
                  <h2>{ar ? definition.nameAr : definition.nameEn || definition.nameAr}</h2>
                  <p>
                    {t('مصدر الإرسال: ', 'Sent from: ')}
                    {ar ? definition.sourceAr : definition.sourceEn}
                    {' · '}
                    {t('المستلم: ', 'Recipient: ')}
                    {definition.recipientAr}
                  </p>
                  <p>
                    {t('واتساب: ', 'WhatsApp: ')}
                    {definition.id === 'global'
                      ? t('إعداد عام', 'Global setting')
                      : definition.whatsapp === 'automatic'
                        ? t('إرسال آلي', 'Automatic')
                        : definition.whatsapp === 'manual'
                          ? t('مشاركة يدوية', 'Manual sharing')
                          : t(
                              'لا يُرسل هذا الحدث آلياً عبر واتساب',
                              'This event is not sent automatically by WhatsApp',
                            )}
                  </p>
                </div>
              </div>
              <div className="msg-admin__tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={channel === 'email'}
                  className={channel === 'email' ? 'is-active' : ''}
                  onClick={() => channel !== 'email' && select(selected, 'email')}
                >
                  {t('البريد الإلكتروني', 'Email')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={channel === 'whatsapp'}
                  className={channel === 'whatsapp' ? 'is-active' : ''}
                  onClick={() => channel !== 'whatsapp' && select(selected, 'whatsapp')}
                >
                  {t('واتساب', 'WhatsApp')}
                </button>
              </div>

              {!canEdit ? (
                <p className="msg-admin__muted">
                  {t('يمكنك الاطلاع على القوالب فقط.', 'You have permission to view templates only.')}
                </p>
              ) : null}

              <div className="msg-admin__variables">
                <span>{t('إدراج متغير:', 'Insert variable:')}</span>
                {variables.map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    title={`{${key}}`}
                    disabled={!canEdit || busy}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => insertVariable(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {definition.phrases.length ? (
                <div className="msg-admin__phrases">
                  <h3>{t('صياغة الرسالة', 'Message wording')}</h3>
                  {definition.phrases.map((phrase) => (
                    <label className="msg-admin__field" key={phrase.key}>
                      <span>
                        {FIELD_LABELS[phrase.field]?.[ar ? 0 : 1] ?? phrase.field}
                      </span>
                      <textarea
                        dir="auto"
                        rows={phrase.text.length > 110 ? 3 : 2}
                        data-phrase={phrase.key}
                        value={draft.phrases[phrase.key] ?? phrase.text}
                        disabled={!canEdit || busy}
                        onFocus={(event) => {
                          focused.current = event.currentTarget;
                        }}
                        onChange={(event) =>
                          setPhrase(phrase.key, phrase.text, event.target.value)
                        }
                      />
                    </label>
                  ))}
                  {Object.keys(definition.variables).length ? (
                    <div className="msg-admin__variable-help">
                      {Object.entries(definition.variables).map(([key, value]) => (
                        <button
                          type="button"
                          key={key}
                          disabled={!canEdit || busy}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => insertVariable(key)}
                        >
                          <bdi dir="ltr">{`{${key}}`}</bdi> {value.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <h3>{t('ترتيب الرسالة ومحتواها', 'Message structure and content')}</h3>
              {email ? (
                <>
                  <div className="msg-admin__grid">
                    {input('subject', t('عنوان البريد', 'Email subject'), email.subject)}
                    {input('title', t('العنوان الرئيسي', 'Main heading'), email.title)}
                  </div>
                  {input('greeting', t('التحية', 'Greeting'), email.greeting)}
                  {input('body', t('محتوى الرسالة', 'Message body'), email.body, true, 4)}
                  <div className="msg-admin__grid">
                    {input('button', t('نص الزر', 'Button text'), email.button)}
                    {input('downloadText', t('نص تنزيل المستند', 'Document download text'), email.downloadText)}
                  </div>
                  {input('closing', t('الخاتمة', 'Closing'), email.closing, true, 2)}
                  {input('footer', t('تذييل الرسالة', 'Footer'), email.footer, true, 2)}
                  <div className="msg-admin__grid">
                    <label className="msg-admin__field">
                      <span>{t('ألوان الرسالة', 'Message theme')}</span>
                      <select
                        value={email.theme}
                        disabled={!canEdit || busy}
                        onChange={(event) => setField('theme', event.target.value)}
                      >
                        <option value="owner">{t('الأخضر — واجهة المالك', 'Green — owner portal')}</option>
                        <option value="tenant">{t('الأزرق — واجهة المستأجر', 'Blue — tenant portal')}</option>
                      </select>
                    </label>
                    <label className="msg-admin__check">
                      <input
                        type="checkbox"
                        checked={email.showDetails}
                        disabled={!canEdit || busy}
                        onChange={(event) => setField('showDetails', event.target.checked)}
                      />
                      {t('إظهار جدول التفاصيل', 'Show details table')}
                    </label>
                  </div>
                </>
              ) : null}
              {whatsapp ? (
                <>
                  {input('body', t('رسالة واتساب', 'WhatsApp message'), whatsapp.body, true, 8)}
                  <p className="msg-admin__muted">
                    {t(
                      'عند استخدام قوالب Meta المعتمدة، تُرسل الرسالة المعدّلة داخل قالب الإشعار العام. تبقى روابط الدفع والمستندات مرفقة بالرسالة.',
                      'When approved Meta templates are used, edited messages are sent through the general notification template. Payment and document links remain included.',
                    )}
                  </p>
                </>
              ) : null}

              <div className="msg-admin__actions">
                <button
                  type="button"
                  className="msg-admin__primary"
                  disabled={!canEdit || busy || !dirty}
                  onClick={() => void save(false)}
                >
                  {busy ? t('جارٍ الحفظ…', 'Saving…') : t('حفظ التعديلات', 'Save changes')}
                </button>
                <button
                  type="button"
                  disabled={!canEdit || busy || !store[selected]?.[channel]}
                  onClick={() => void save(true)}
                >
                  {t('استعادة الافتراضي', 'Restore default')}
                </button>
                {notice ? <span className="msg-admin__success" role="status">{notice}</span> : null}
              </div>
            </section>
          ) : null}

          <section className="msg-admin__preview">
            <div className="msg-admin__preview-head">
              <h3>{t('معاينة الرسالة', 'Message preview')}</h3>
              {channel === 'email' ? (
                <button type="button" onClick={() => setMobilePreview((value) => !value)}>
                  {mobilePreview ? t('عرض سطح المكتب', 'Desktop view') : t('عرض الجوال', 'Mobile view')}
                </button>
              ) : null}
            </div>
            {preview?.email ? (
              <>
                <div className="msg-admin__subject" dir="auto">
                  <strong>{t('العنوان: ', 'Subject: ')}</strong>
                  {preview.email.subject}
                </div>
                <iframe
                  title={t('معاينة البريد الإلكتروني', 'Email preview')}
                  sandbox=""
                  srcDoc={preview.email.html}
                  className={mobilePreview ? 'is-mobile' : ''}
                />
              </>
            ) : null}
            {preview?.whatsapp != null ? (
              <div className="msg-admin__whatsapp" dir="auto">
                {preview.whatsapp}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </div>
  );
}
