import {
  cleanEmailText,
  emailLanguage,
  emailTextBlocks,
  renderBrandedEmail,
  type BrandedEmailInput,
  type EmailTone,
} from '@/lib/email-template';

export type MessageChannel = 'email' | 'whatsapp';

export type MessagePhrase = { key: string; field: string; text: string };

export type MessageTemplateDefinition = {
  id: string;
  category: string;
  nameAr: string;
  nameEn: string;
  sourceAr: string;
  sourceEn: string;
  sourceFile: string;
  recipientAr: string;
  tone: EmailTone;
  phrases: MessagePhrase[];
  variables: Record<string, { label: string; sample: string }>;
  details: string[];
  whatsapp?: 'automatic' | 'manual' | 'none';
};

export type EmailTemplateSettings = {
  subject: string;
  greeting: string;
  title: string;
  body: string;
  button: string;
  closing: string;
  footer: string;
  downloadText: string;
  theme: 'owner' | 'tenant';
  showDetails: boolean;
  phrases: Record<string, string>;
};

export type WhatsAppTemplateSettings = {
  body: string;
  phrases: Record<string, string>;
};

export type SavedMessageTemplates = {
  email?: Partial<EmailTemplateSettings>;
  whatsapp?: Partial<WhatsAppTemplateSettings>;
};

export type MessageTemplateStore = Record<string, SavedMessageTemplates>;

export const MESSAGE_CATEGORIES: Record<string, { ar: string; en: string }> = {
  finance: { ar: 'الفواتير والمدفوعات', en: 'Invoices and payments' },
  maintenance: { ar: 'الطلبات والصيانة', en: 'Requests and maintenance' },
  contract: { ar: 'العقود', en: 'Contracts' },
  booking: { ar: 'الحجوزات', en: 'Bookings' },
  viewing: { ar: 'المعاينة والإعلانات', en: 'Viewings and listings' },
  reminder: { ar: 'التذكيرات', en: 'Reminders' },
  team: { ar: 'الفريق', en: 'Team' },
  account: { ar: 'الحساب والإدارة', en: 'Account and administration' },
};

function extra(
  id: string,
  category: string,
  nameAr: string,
  nameEn: string,
  tone: EmailTone,
  sourceFile: string,
  sourceAr: string,
  phrases: string[] = [],
  whatsapp: MessageTemplateDefinition['whatsapp'] = 'none',
): MessageTemplateDefinition {
  return {
    id,
    category,
    nameAr,
    nameEn,
    tone,
    sourceFile,
    sourceAr,
    sourceEn: sourceAr,
    recipientAr: 'المستلم المحدد في العملية',
    phrases: phrases.map((text, i) => ({ key: `extra${i}`, field: 'lines', text })),
    variables: {},
    details: [],
    whatsapp,
  };
}

export const ADDITIONAL_MESSAGE_TEMPLATES: MessageTemplateDefinition[] = [
  extra('global', 'account', 'الإعدادات العامة لجميع الرسائل', 'Global message settings', 'general', 'lib/email-template.ts', 'تُطبق على جميع الرسائل ما لم يُحفظ تخصيص للقالب نفسه'),
  extra('stay-payment-receipt', 'booking', 'تأكيد الإقامة وإيصال الدفع', 'Stay confirmation and payment receipt', 'booking', 'lib/public-stays-payment-neon.ts', 'تأكيد دفع حجز الإقامة', ['تم تأكيد حجز الإقامة واستلام الدفعة. يمكنكم تنزيل إيصال الدفع من هذه الرسالة.']),
  extra('stay-deposit-refund', 'booking', 'تحديث استرداد تأمين الإقامة', 'Stay deposit refund update', 'deposit', 'lib/stay-deposit-refund-neon.ts', 'استرداد تأمين الإقامة'),
  extra('stay-deposit-complaint', 'booking', 'شكوى تأمين الإقامة', 'Stay deposit complaint', 'deposit', 'lib/stay-deposit-claims-neon.ts', 'تصعيد شكوى التأمين إلى إدارة الموقع', [], 'manual'),
  extra('legal-case-update', 'contract', 'تحديث قضية قانونية', 'Legal case update', 'legal', 'lib/legal-case-neon.ts', 'القضايا القانونية', ['افتح القضية في BHD R للاطلاع والرد. لا نرسل محتوى الرسائل أو المرفقات بالبريد.']),
  extra('accounting-document-share', 'finance', 'إرسال الفاتورة أو إيصال القبض من المحاسبة', 'Invoice or receipt sent by accounting', 'invoice', 'lib/financial-documents-neon.ts', 'مراجعة واعتماد تجديد العقد', [], 'automatic'),
  extra('whatsapp-renewal-reminder', 'contract', 'تذكير تجديد العقد عبر واتساب', 'Contract renewal WhatsApp reminder', 'contract', 'lib/email-reminders-neon.ts', 'التذكيرات اليومية', [], 'automatic'),
  extra('whatsapp-booking-invite', 'booking', 'دعوة الحجز عبر واتساب', 'Booking invitation WhatsApp', 'booking', 'lib/owner-booking-invite-neon.ts', 'دعوات الحجز', [], 'automatic'),
  extra('whatsapp-accounting-share', 'finance', 'مشاركة مستند محاسبي عبر واتساب', 'Accounting document WhatsApp share', 'invoice', 'lib/accounting-send-neon.ts', 'المحاسبة', [], 'manual'),
  extra('whatsapp-team-invite', 'team', 'دعوة عضو فريق عبر واتساب', 'Team invitation WhatsApp', 'team', 'components/team-manager.tsx', 'إدارة الفريق', [], 'manual'),
  extra('worker-contract', 'contract', 'إشعار توقيع العقد من خدمة الخلفية', 'Background contract signature notice', 'contract', 'apps/worker/src/outbox.ts', 'خدمة الخلفية'),
  extra('worker-credentials', 'account', 'تفعيل الحساب واستعادة كلمة المرور من خدمة الخلفية', 'Background activation and password reset', 'alert', 'apps/worker/src/notifications', 'خدمة الخلفية'),
  extra('whatsapp-test', 'account', 'رسالة اختبار اتصال واتساب', 'WhatsApp connection test', 'general', 'lib/whatsapp-settings-neon.ts', 'إعدادات واتساب', [], 'automatic'),
  extra('request-department-routing', 'maintenance', 'تحويل الطلب المعتمد إلى القسم المختص', 'Approved request transferred to department', 'request', 'lib/request-routing-neon.ts', 'اعتماد طلب المستأجر وتحويله إلى القسم المختص'),
  extra('maintenance-appointment', 'maintenance', 'موعد الصيانة وتعيين الفني', 'Maintenance appointment and assignment', 'maintenance', 'lib/maintenance-workflow-neon.ts', 'تحديد موعد الصيانة أو تعديله', [], 'automatic'),
  extra('maintenance-assignment', 'maintenance', 'إسناد الصيانة أو تغيير المسؤول', 'Maintenance assignment', 'maintenance', 'lib/maintenance-workflow-neon.ts', 'إسناد بلاغ الصيانة أو تحويله إلى مهمة', [], 'automatic'),
  extra('maintenance-closed', 'maintenance', 'إغلاق بلاغ الصيانة', 'Maintenance report closed', 'maintenance', 'lib/maintenance-workflow-neon.ts', 'إغلاق البلاغ بعد تصوير الحل', [], 'automatic'),
  extra('maintenance-reopened', 'maintenance', 'إعادة فتح بلاغ الصيانة', 'Maintenance report reopened', 'maintenance', 'lib/maintenance-workflow-neon.ts', 'إعادة فتح البلاغ من الإدارة أو فريق الصيانة', [], 'automatic'),
  extra('maintenance-update', 'maintenance', 'تحديثات بلاغ الصيانة', 'Maintenance report updates', 'maintenance', 'lib/maintenance-workflow-neon.ts', 'اعتماد البلاغ وبدء العمل والتعليقات والتقييم', [], 'automatic'),
  extra('general', 'account', 'رسائل أخرى', 'Other messages', 'general', 'lib/email-outbox.ts', 'أي رسالة لا ترتبط بقالب مخصص', [], 'automatic'),
];

export const DEFAULT_EMAIL_TEMPLATE: EmailTemplateSettings = {
  subject: '{subject}',
  greeting: '{greeting}',
  title: '{title}',
  body: '{message}',
  button: '{button}',
  closing: '',
  footer: '{footer}',
  downloadText: '{download}',
  theme: 'owner',
  showDetails: true,
  phrases: {},
};

export const DEFAULT_WHATSAPP_TEMPLATE: WhatsAppTemplateSettings = {
  body: '{message}',
  phrases: {},
};

export function resolveEmailTemplate(
  store: MessageTemplateStore,
  id: string,
): EmailTemplateSettings {
  const global = id === 'global' ? {} : (store.global?.email ?? {});
  const own = store[id]?.email ?? {};
  return {
    ...DEFAULT_EMAIL_TEMPLATE,
    ...global,
    ...own,
    phrases: { ...(own.phrases ?? {}) },
  };
}

export function resolveWhatsAppTemplate(
  store: MessageTemplateStore,
  id: string,
): WhatsAppTemplateSettings {
  const global = id === 'global' ? {} : (store.global?.whatsapp ?? {});
  const own = store[id]?.whatsapp ?? {};
  return {
    ...DEFAULT_WHATSAPP_TEMPLATE,
    ...global,
    ...own,
    phrases: { ...(own.phrases ?? {}) },
  };
}

function regexEscape(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key]! : whole,
  );
}

/** Finds the dynamic values of an original sentence inside the message being sent. */
export function extractPhraseVariables(
  definition: MessageTemplateDefinition | undefined,
  texts: readonly string[],
): Map<string, Record<string, string>> {
  const result = new Map<string, Record<string, string>>();
  if (!definition) return result;
  for (const phrase of definition.phrases) {
    const keys: string[] = [];
    const parts = phrase.text.split(/(\{v\d+\})/g);
    const pattern = parts
      .map((part) => {
        const m = part.match(/^\{(v\d+)\}$/);
        if (m) {
          keys.push(m[1]!);
          return '([\\s\\S]*?)';
        }
        return regexEscape(part);
      })
      .join('');
    if (!keys.length) {
      if (texts.some((text) => text.includes(phrase.text))) result.set(phrase.key, {});
      continue;
    }
    const literal = parts.filter((part) => !/^\{v\d+\}$/.test(part)).join('');
    if (literal.trim().length < 2) continue;
    const anchored = new RegExp(`^${pattern}$`);
    const loose = new RegExp(pattern);
    for (const text of texts) {
      const match = anchored.exec(text) ?? loose.exec(text);
      if (match) {
        const values: Record<string, string> = {};
        keys.forEach((key, index) => {
          values[key] = match[index + 1] ?? '';
        });
        result.set(phrase.key, values);
        break;
      }
    }
  }
  return result;
}

function applyPhrases(
  value: string,
  definition: MessageTemplateDefinition | undefined,
  replacements: Record<string, string>,
  extracted: Map<string, Record<string, string>>,
): string {
  if (!definition || !Object.keys(replacements).length) return value;
  let output = value;
  // Longer original sentences first so a short phrase cannot alter part of a longer one.
  const phrases = [...definition.phrases].sort((a, b) => b.text.length - a.text.length);
  const changes: Array<{ from: string; to: string }> = [];
  for (const phrase of phrases) {
    const replacement = replacements[phrase.key];
    if (replacement === undefined || replacement === phrase.text) continue;
    const vars = extracted.get(phrase.key);
    if (!vars) continue;
    const from = fillTemplate(phrase.text, vars);
    if (from) changes.push({ from, to: fillTemplate(replacement, vars) });
  }
  if (!changes.length) return output;
  const map = new Map(changes.map((change) => [change.from, change.to]));
  const pattern = changes
    .map((change) => change.from)
    .sort((a, b) => b.length - a.length)
    .map(regexEscape)
    .join('|');
  output = output.replace(new RegExp(pattern, 'g'), (match) => map.get(match) ?? match);
  return output;
}

export type StoredEmailContent = BrandedEmailInput & {
  subject: string;
  templateId?: string | undefined;
};

export function applyEmailTemplate(
  original: StoredEmailContent,
  definition: MessageTemplateDefinition | undefined,
  settings: EmailTemplateSettings,
): StoredEmailContent {
  const texts = [
    original.subject,
    original.title,
    original.intro ?? '',
    ...(original.lines ?? []),
    original.cta?.label ?? '',
    original.footnote ?? '',
  ].map(cleanEmailText);
  const extracted = extractPhraseVariables(definition, texts);
  const variables: Record<string, string> = {};
  for (const values of extracted.values()) {
    for (const [key, value] of Object.entries(values)) {
      if (!(key in variables)) variables[key] = value;
    }
  }
  const change = (value: string) =>
    applyPhrases(cleanEmailText(value), definition, settings.phrases, extracted);
  const subject = change(original.subject);
  const title = change(original.title);
  const intro = original.intro ? change(original.intro) : '';
  const lines = (original.lines ?? []).map(change).filter((line) => line.trim());
  const message = [intro, ...lines].filter(Boolean).join('\n\n');
  const lang = emailLanguage(original);
  const ar = lang === 'ar';
  const name = original.recipientName?.trim() ?? '';
  const greeting = ar ? (name ? `مرحباً ${name}،` : 'مرحباً،') : name ? `Hello ${name},` : 'Hello,';
  const details = original.details ?? [];
  const values: Record<string, string> = {
    ...variables,
    name,
    subject,
    title,
    message,
    greeting,
    button: original.cta ? change(original.cta.label) : '',
    details: details.map((item) => `${item.label}: ${item.value}`).join('\n'),
    footer: ar
      ? 'هذه رسالة آلية من منصة BHD R.'
      : 'This is an automated message from the BHD R platform.',
    download: ar ? 'لتنزيل المستند اضغط هنا' : 'To download the document, click here',
  };
  const body =
    settings.body === DEFAULT_EMAIL_TEMPLATE.body ? null : fillTemplate(settings.body, values);
  const nextSubject = fillTemplate(settings.subject, values).replace(/[\r\n]+/g, ' ').trim();
  const nextTitle = fillTemplate(settings.title, values).trim();
  const nextGreeting = fillTemplate(settings.greeting, values).trim();
  const button = fillTemplate(settings.button, values).trim();
  const presentation = {
    ...original.presentation,
    theme: settings.theme,
    ...(settings.greeting !== DEFAULT_EMAIL_TEMPLATE.greeting && nextGreeting
      ? { greeting: nextGreeting }
      : {}),
    ...(settings.closing.trim() ? { closing: fillTemplate(settings.closing, values) } : {}),
    ...(settings.footer !== DEFAULT_EMAIL_TEMPLATE.footer && settings.footer.trim()
      ? { footer: fillTemplate(settings.footer, values) }
      : {}),
    ...(settings.downloadText !== DEFAULT_EMAIL_TEMPLATE.downloadText && settings.downloadText.trim()
      ? { downloadText: fillTemplate(settings.downloadText, values) }
      : {}),
  };
  return {
    ...original,
    locale: original.locale ?? lang,
    subject: (nextSubject || subject || title).slice(0, 300),
    title: nextTitle || title,
    intro: body === null ? intro || undefined : undefined,
    lines: body === null ? lines : body.split(/\n{2,}/).filter((line) => line.trim()),
    details: settings.showDetails ? details : [],
    cta: original.cta ? { ...original.cta, label: button || original.cta.label } : undefined,
    footnote: original.footnote ? change(original.footnote) : undefined,
    presentation,
  };
}

export function renderConfiguredEmail(
  content: StoredEmailContent,
  definition: MessageTemplateDefinition | undefined,
  store: MessageTemplateStore,
  options: { origin: string; seed: string },
): { subject: string; text: string; html: string } {
  const id = content.templateId ?? definition?.id ?? 'general';
  const applied = applyEmailTemplate(content, definition, resolveEmailTemplate(store, id));
  return { subject: applied.subject, ...renderBrandedEmail(applied, options) };
}

export type WhatsAppContent = {
  templateId?: string | undefined;
  text: string;
  title?: string | undefined;
  name?: string | null | undefined;
  message?: string | undefined;
  details?: string | undefined;
  link?: string | undefined;
  documents?: string | undefined;
};

export function renderConfiguredWhatsApp(
  content: WhatsAppContent,
  definition: MessageTemplateDefinition | undefined,
  store: MessageTemplateStore,
): string {
  const id = content.templateId ?? definition?.id ?? 'general';
  const settings = resolveWhatsAppTemplate(store, id);
  const texts = [content.text, content.title ?? '', content.message ?? ''];
  const extracted = extractPhraseVariables(definition, texts);
  const variables: Record<string, string> = {};
  for (const values of extracted.values()) {
    for (const [key, value] of Object.entries(values)) {
      if (!(key in variables)) variables[key] = value;
    }
  }
  const change = (value: string) =>
    applyPhrases(value, definition, settings.phrases, extracted);
  const values = {
    ...variables,
    name: content.name ?? '',
    title: change(content.title ?? ''),
    message: change(content.text),
    content: change(content.message ?? content.text),
    details: content.details ?? '',
    link: content.link ?? '',
    documents: content.documents ?? '',
  };
  let result = fillTemplate(settings.body || '{message}', values).trim();
  // Preserve access to payment and documents even if an edited template omits those variables.
  for (const required of [content.link, ...(content.documents ?? '').match(/https?:\/\/\S+/g) ?? []]) {
    if (required && /^https?:\/\//.test(required) && !result.includes(required)) {
      result += `\n${required}`;
    }
  }
  return result.slice(0, 4000);
}

export function sampleMessage(
  definition: MessageTemplateDefinition,
  origin = 'https://r.bhd-om.com',
): StoredEmailContent {
  const vars = Object.fromEntries(
    Object.entries(definition.variables).map(([key, value]) => [key, value.sample]),
  );
  const first = (field: string) => {
    const phrase = definition.phrases.find((item) => item.field === field);
    return phrase ? fillTemplate(phrase.text, vars) : '';
  };
  const title = first('title') || definition.nameAr;
  const subject = first('subject') || title;
  const intro = first('intro');
  const lines = definition.phrases
    .filter((item) => item.field === 'lines')
    .slice(0, 4)
    .map((item) => fillTemplate(item.text, vars));
  const finance = definition.category === 'finance';
  const receipt = /إيصال|سداد|دفع.*تم|تم دفع|عربون مدفوع/.test(definition.nameAr) &&
    !/رابط دفع|تذكير|تمديد/.test(definition.nameAr);
  return {
    templateId: definition.id,
    tone: definition.tone,
    recipientName: 'عبد الحميد الرواحي',
    subject,
    title,
    intro: intro || (lines.length ? undefined : `نرسل إليكم تفاصيل ${definition.nameAr}.`),
    lines,
    details: (definition.details.length
      ? definition.details
      : finance
        ? ['رقم الفاتورة', 'المبلغ', 'تاريخ الاستحقاق']
        : ['الرقم المرجعي']
    ).map((label) => ({
      label,
      value: /مبلغ|قيمة|تكلفة|إجمالي|المتبقي|المدفوع|متأخرات/.test(label)
        ? '50.000 ر.ع'
        : /تاريخ|موعد|استحقاق/.test(label)
          ? '2026-12-28'
          : /رقم|مرجع/.test(label)
            ? 'INV-2026-000001'
            : 'مبنى النور - U-01',
    })),
    cta: {
      label: first('button') || 'عرض التفاصيل',
      url: `${origin}/ar/portal`,
    },
    ...(finance
      ? {
          documents: [
            {
              kind: receipt ? ('receipt' as const) : ('invoice' as const),
              reference: receipt ? 'RCP-261228-000001' : 'INV-2026-000001',
              url: `${origin}/api/public/documents/sample`,
            },
          ],
        }
      : {}),
  };
}

export function sampleWhatsApp(content: StoredEmailContent): WhatsAppContent {
  const details = (content.details ?? []).map((item) => `• ${item.label}: ${item.value}`).join('\n');
  const message = [content.intro, ...(content.lines ?? [])]
    .filter(Boolean)
    .flatMap((line) => emailTextBlocks(line!))
    .join('\n\n');
  const documents = (content.documents ?? [])
    .map((doc) => `لتنزيل المستند:\n${doc.url}`)
    .join('\n');
  const text = [
    `*${content.title}*`,
    '',
    `مرحباً ${content.recipientName ?? ''}،`,
    message,
    '',
    details,
    '',
    content.cta ? `${content.cta.label}:\n${content.cta.url}` : '',
    documents,
    '',
    'فريق BHD R — شركة بن حمود للتطوير',
  ]
    .filter((line, index, all) => line || (index > 0 && all[index - 1]))
    .join('\n')
    .trim();
  return {
    templateId: content.templateId,
    text,
    title: content.title,
    name: content.recipientName,
    message,
    details,
    link: content.cta?.url,
    documents,
  };
}
