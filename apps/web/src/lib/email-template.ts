/**
 * The one look every BHD R email shares: the company's logo and name, the recipient by name, the
 * details that matter, one clear button, and a warm, slightly cheeky wish to end on. Built from
 * tables and inline styles so it renders the same in Gmail, Outlook and phone mail apps.
 */

import {
  DEFAULT_EMAIL_GREETINGS_ANON,
  DEFAULT_EMAIL_GREETINGS_NAMED,
  DEFAULT_EMAIL_SPARKS,
  DEFAULT_EMAIL_WISHES,
} from '@/lib/email-wish-defaults';

export const COMPANY_NAME_AR = 'شركة بن حمود للتطوير';
export const COMPANY_NAME_EN = 'Bin Hamood Development';
export const PRODUCT_NAME = 'BHD R';
/** Marks HTML that already carries the branded frame, so the dispatcher never wraps it twice. */
export const BRANDED_MARK = 'data-bhd-mail="1"';

export type EmailTone =
  | 'maintenance'
  | 'contract'
  | 'invoice'
  | 'arrears'
  | 'reminder'
  | 'reward'
  | 'upgrade'
  | 'booking'
  | 'listing'
  | 'vacancy'
  | 'request'
  | 'alert'
  | 'team'
  | 'legal'
  | 'deposit'
  | 'general';

export type EmailDetail = { label: string; value: string };

export type BrandedEmailInput = {
  tone: EmailTone;
  recipientName?: string | null | undefined;
  title: string;
  intro?: string | undefined;
  lines?: readonly string[] | undefined;
  details?: readonly EmailDetail[] | undefined;
  cta?: { label: string; url: string } | undefined;
  /** Small print under the button, e.g. why they got this email. */
  footnote?: string | undefined;
  /** Absolute https URL of a hero image (e.g. greeting card); never a data: URL. */
  heroImageUrl?: string | undefined;
  /**
   * When true, append rotating wish/spark lines. Defaults from `emailToneUsesWarmClosing`.
   * Keep false for OTP, money, contracts, legal, cancellations.
   */
  warmClosing?: boolean | undefined;
  documents?: readonly EmailDocumentLink[] | undefined;
  locale?: 'ar' | 'en' | undefined;
  presentation?: EmailPresentation | undefined;
};

/** Friendly wish banner + light footer — only for non-sensitive notifications. */
export function emailToneUsesWarmClosing(tone: EmailTone): boolean {
  switch (tone) {
    case 'team':
    case 'booking':
    case 'listing':
    case 'reward':
    case 'upgrade':
    case 'vacancy':
    case 'general':
      return true;
    default:
      return false;
  }
}

type ToneStyle = { icon: string; accent: string; soft: string; badge: string };

export function toneVisual(tone: EmailTone): {
  icon: string;
  accent: string;
  soft: string;
  badge: string;
} {
  const style = TONES[tone];
  return { icon: style.icon, accent: style.accent, soft: style.soft, badge: style.badge };
}

/**
 * Tone chrome for branded emails. Wish lines live in `email-wish-defaults`
 * (Arabic · English with icons) so the admin page and mail share one library.
 */
const TONES: Record<EmailTone, ToneStyle> = {
  maintenance: {
    icon: '🛠️',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'الصيانة · Maintenance',
  },
  contract: {
    icon: '📜',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'العقود · Contracts',
  },
  invoice: {
    icon: '🧾',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'الفواتير · Invoices',
  },
  arrears: {
    icon: '⏰',
    accent: '#c2410c',
    soft: '#fff3eb',
    badge: 'تذكير ودّي · Gentle reminder',
  },
  reminder: {
    icon: '🔔',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'تنبيه · Reminder',
  },
  reward: {
    icon: '🏆',
    accent: '#b45309',
    soft: '#fff7e6',
    badge: 'المكافآت · Rewards',
  },
  upgrade: {
    icon: '🚀',
    accent: '#7c3aed',
    soft: '#f3edff',
    badge: 'الترقيات · Upgrades',
  },
  booking: {
    icon: '🗝️',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'الحجوزات · Bookings',
  },
  listing: {
    icon: '🏡',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'الإعلانات · Listings',
  },
  vacancy: {
    icon: '🏢',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'الشواغر · Vacancies',
  },
  request: {
    icon: '📨',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'الطلبات · Requests',
  },
  alert: {
    icon: '📣',
    accent: '#be123c',
    soft: '#fff0f3',
    badge: 'تنبيه مهم · Important',
  },
  team: {
    icon: '🤝',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'الفريق · Team',
  },
  legal: {
    icon: '⚖️',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'الشؤون القانونية · Legal',
  },
  deposit: {
    icon: '💰',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'التأمين · Deposit',
  },
  general: {
    icon: '✨',
    accent: '#0d7a6d',
    soft: '#edf5f2',
    badge: 'إشعار · Notice',
  },
};

function escape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function seedIndex(seed: string, length: number): number {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return length ? hash % length : 0;
}

/** Split a bilingual “Arabic · English” (or reversed) line into language halves. */
export function splitBilingualLine(line: string): { ar: string; en: string } {
  const parts = line.split(' · ');
  if (parts.length < 2) return { ar: line, en: line };
  const left = parts[0]!.trim();
  const right = parts.slice(1).join(' · ').trim();
  const leftAr = /[\u0600-\u06FF]/.test(left);
  const rightAr = /[\u0600-\u06FF]/.test(right);
  if (leftAr && !rightAr) return { ar: left, en: right };
  if (rightAr && !leftAr) return { ar: right, en: left };
  return { ar: left, en: right };
}

/** Optional admin overrides (platform_settings) — hydrated on the server before send/preview. */
export type EmailWishPoolOverride = {
  wishes?: Partial<Record<EmailTone, string[]>>;
  sparks?: string[];
  greetingsNamed?: string[];
  greetingsAnon?: string[];
};

let wishPoolOverride: EmailWishPoolOverride | null = null;

export function setEmailWishPoolOverride(next: EmailWishPoolOverride | null): void {
  wishPoolOverride = next;
}

export function getEmailWishPoolOverride(): EmailWishPoolOverride | null {
  return wishPoolOverride;
}

export function defaultWishLines(tone: EmailTone): readonly string[] {
  return DEFAULT_EMAIL_WISHES[tone];
}

export function defaultSparkLines(): readonly string[] {
  return DEFAULT_EMAIL_SPARKS;
}

export function defaultGreetingNamedTemplates(): readonly string[] {
  return DEFAULT_EMAIL_GREETINGS_NAMED;
}

export function defaultGreetingAnonLines(): readonly string[] {
  return DEFAULT_EMAIL_GREETINGS_ANON;
}

function wishLines(tone: EmailTone): readonly string[] {
  const custom = wishPoolOverride?.wishes?.[tone];
  return custom?.length ? custom : DEFAULT_EMAIL_WISHES[tone];
}

function sparkLines(): readonly string[] {
  const custom = wishPoolOverride?.sparks;
  return custom?.length ? custom : DEFAULT_EMAIL_SPARKS;
}

function greetingNamedTemplates(): readonly string[] {
  const custom = wishPoolOverride?.greetingsNamed;
  return custom?.length ? custom : DEFAULT_EMAIL_GREETINGS_NAMED;
}

function greetingAnonLines(): readonly string[] {
  const custom = wishPoolOverride?.greetingsAnon;
  return custom?.length ? custom : DEFAULT_EMAIL_GREETINGS_ANON;
}

/** Tone wish + rotating spark; stable for the same seed (retries), varied across messages. */
export function emailWish(tone: EmailTone, seed: string): string {
  const wishes = wishLines(tone);
  const wish = wishes[seedIndex(seed, wishes.length)]!;
  const sparks = sparkLines();
  const spark = sparks[seedIndex(`${seed}:spark`, sparks.length)]!;
  return `${wish}\n${spark}`;
}

/** Same pool as emailWish, split so WhatsApp can send AR and EN cleanly. */
export function emailWishParts(
  tone: EmailTone,
  seed: string,
): { wishAr: string; wishEn: string; sparkAr: string; sparkEn: string } {
  const wishes = wishLines(tone);
  const wish = splitBilingualLine(wishes[seedIndex(seed, wishes.length)]!);
  const sparks = sparkLines();
  const spark = splitBilingualLine(sparks[seedIndex(`${seed}:spark`, sparks.length)]!);
  return { wishAr: wish.ar, wishEn: wish.en, sparkAr: spark.ar, sparkEn: spark.en };
}

export function emailGreeting(name: string | null | undefined, seed = 'greet'): string {
  const clean = name?.trim();
  if (clean) {
    const templates = greetingNamedTemplates();
    const greet = templates[seedIndex(`${seed}:hi`, templates.length)]!;
    return greet.includes('{name}') ? greet.replaceAll('{name}', clean) : `${greet} ${clean}`;
  }
  const anon = greetingAnonLines();
  return anon[seedIndex(`${seed}:hi`, anon.length)]!;
}

/** Greeting halves for channel-specific copy (WhatsApp AR / EN bubbles). */
export function emailGreetingParts(
  name: string | null | undefined,
  seed = 'greet',
): { ar: string; en: string } {
  return splitBilingualLine(emailGreeting(name, seed));
}

/** How many rotating lines a tone carries (studio / docs). */
export function emailWishPoolSize(tone: EmailTone): number {
  return wishLines(tone).length * sparkLines().length;
}

export const EMAIL_TONES = Object.keys(TONES) as EmailTone[];

export type EmailDocumentLink = {
  kind: 'invoice' | 'receipt' | 'document';
  url: string;
  reference?: string | undefined;
};

export type EmailPresentation = {
  greeting?: string | undefined;
  closing?: string | undefined;
  footer?: string | undefined;
  downloadText?: string | undefined;
  theme?: 'owner' | 'tenant' | undefined;
};

const ARABIC = /[\u0600-\u06FF]/;
const LATIN = /[A-Za-z]/;
const URL_PATTERN = /https?:\/\/[^\s<>"'«»]+/gi;

const FORMAL_COPY: ReadonlyArray<readonly [string, string]> = [
  ['وصل طلبك بأمان، ونحن عليه', 'تم استلام طلبك'],
  ['وصل بلاغك بأمان، ونحن عليه', 'تم استلام بلاغك'],
  ['هناك جديد على طلبك', 'تحديث على طلبك'],
  ['تم الإصلاح! عاد كل شيء إلى مكانه', 'تم إنجاز أعمال الصيانة'],
  ['يمكنك مراجعتها في كشف حسابك، والسداد قبل الموعد يجعل يومك (ويومنا) أجمل.', 'يمكنكم مراجعة تفاصيل المطالبة في كشف الحساب. يرجى السداد قبل تاريخ الاستحقاق.'],
  ['حسابك على هذه الفاتورة صافٍ تماماً. نحب هذا النوع من الأخبار', 'تم سداد هذه الفاتورة بالكامل. شكراً لالتزامكم بالسداد.'],
  ['بقي جزء صغير، ونحن واثقون أنك ستنهيه قريباً.', 'يرجى سداد المبلغ المتبقي وفق التفاصيل الموضحة أعلاه.'],
  ['هذا البند صار صافياً تماماً.', 'تم سداد هذا البند بالكامل.'],
  ['نعرف أن الأيام تمضي سريعاً، فإليك الملخص لتسوّيه بنقرة.', 'يرجى مراجعة تفاصيل المبالغ المستحقة أدناه وإتمام السداد.'],
  ['تذكير سريع قبل أن يفاجئك التقويم: ', 'نود تذكيركم بأن '],
  ['عقدك يقترب من خط النهاية', 'عقد الإيجار يقترب من تاريخ الانتهاء'],
  ['إعلانك على الهواء مباشرة!', 'تم نشر إعلانك'],
  ['حجزك مؤكد، فجهّز حقيبتك!', 'تم تأكيد حجزك'],
  ['للأسف، التواريخ لم تناسب المضيف هذه المرة', 'التواريخ المطلوبة غير متاحة'],
  ['استلمنا دفعتك كاملة، شكراً لك!', 'تم استلام الدفعة بالكامل'],
  ['تم السداد بالكامل، شكراً لك!', 'تم سداد الفاتورة بالكامل'],
  ['سجّلنا دفعة على حسابك', 'تم تسجيل دفعة على حسابك'],
  ['لديك مستحقات تنتظر التسوية', 'تذكير بمبالغ مستحقة'],
  ['إن كنت سدّدت للتوّ فتجاهل هذه الرسالة، وشكراً لك', 'إذا تم السداد مؤخراً، يرجى تجاهل هذا التذكير.'],
  ['صار منشوراً', 'تم نشره'],
];

/** Removes decorative symbols and replaces informal phrases with professional wording. */
export function cleanEmailText(value: string): string {
  let text = value.replace(
    /(?:\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}]|\uFE0F|\u200D|\u20E3)/gu,
    '',
  );
  for (const [from, to] of FORMAL_COPY) {
    if (from !== to && text.includes(from)) text = text.replaceAll(from, to);
  }
  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^\s+|\s+$/g, '')
    .trim();
}

export function emailLanguage(input: Pick<BrandedEmailInput, 'title' | 'intro' | 'lines'> & {
  locale?: 'ar' | 'en' | undefined;
}): 'ar' | 'en' {
  if (input.locale) return input.locale;
  for (const value of [input.title, input.intro ?? '', ...(input.lines ?? [])]) {
    const withoutUrls = value.replace(URL_PATTERN, '');
    if (ARABIC.test(withoutUrls)) return 'ar';
    if (LATIN.test(withoutUrls)) return 'en';
  }
  return 'ar';
}

function direction(value: string, fallback: 'ar' | 'en' = 'ar'): 'rtl' | 'ltr' {
  const text = value.replace(URL_PATTERN, '');
  const ar = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  const en = (text.match(/[A-Za-z]/g) ?? []).length;
  if (!ar && !en) return fallback === 'ar' ? 'rtl' : 'ltr';
  if (!ar) return 'ltr';
  if (!en) return 'rtl';
  // A translated English paragraph can end with a short Arabic continuation; those are split first.
  const first = text.search(/[\u0600-\u06FFA-Za-z]/);
  if (first >= 0 && ARABIC.test(text[first]!)) return 'rtl';
  return ar >= en ? 'rtl' : 'ltr';
}

const TRANSLATION_MARK = /\s*[—–-]{1,3}\s*(English|Arabic|العربية|الإنجليزية|الانجليزية)\s*[—–-]{1,3}\s*/i;

/** Separates original text and its translation into blocks with one reading direction each. */
export function emailTextBlocks(value: string): string[] {
  let text = cleanEmailText(value);
  if (!text) return [];
  if (TRANSLATION_MARK.test(text)) {
    text = text.replace(/:\s*«([\s\S]*)»\s*$/, ': $1');
    text = text.replace(new RegExp(TRANSLATION_MARK.source, 'gi'), '\n\u0000');
  }
  const blocks: string[] = [];
  let translated = false;
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (line.startsWith('\u0000')) {
      translated = true;
      line = line.slice(1).trim();
    }
    if (!line) continue;
    if (translated && !ARABIC.test(line.slice(0, 1))) {
      // Some senders append another Arabic sentence after the translated note.
      const tail = line.match(/^([\s\S]*?[.!?][\s.]*)\s+([\u0600-\u06FF][\s\S]*)$/);
      if (tail && LATIN.test(tail[1]!)) {
        blocks.push(tail[1]!.trim().replace(/([.!?])[.]+$/, '$1'));
        blocks.push(tail[2]!.trim());
        translated = false;
        continue;
      }
    }
    const parts = line.split(/\s+[·|]\s+/);
    if (parts.length > 1) {
      let current = parts[0]!;
      for (const part of parts.slice(1)) {
        const a = current.replace(URL_PATTERN, '');
        const b = part.replace(URL_PATTERN, '');
        const different =
          (ARABIC.test(a) && LATIN.test(b) && !ARABIC.test(b)) ||
          (!ARABIC.test(a) && LATIN.test(a) && ARABIC.test(b));
        const balanced =
          (current.match(/[«(]/g) ?? []).length === (current.match(/[»)]/g) ?? []).length;
        if (different && balanced) {
          blocks.push(current.trim());
          current = part;
        } else {
          current += ` · ${part}`;
        }
      }
      blocks.push(current.trim());
    } else {
      blocks.push(line);
    }
  }
  return blocks.filter(Boolean);
}

function safeUrl(url: string): string | null {
  const value = url.trim();
  return /^(https?:\/\/|mailto:)/i.test(value) ? value : null;
}

function isDocumentUrl(url: string): boolean {
  return /\/api\/public\/documents\/|[?&](?:doc=(?:invoice|receipt)|view=invoice)\b|\/maintenance-receipt\/|\/receipt(?:[/?#]|$)|\/rent-documents\/|\.pdf(?:[?#]|$)/i.test(
    url,
  );
}

function anchor(url: string, label: string, color: string): string {
  const safe = safeUrl(url);
  if (!safe) return escape(label);
  return `<a href="${escape(safe)}" style="color:${color};font-weight:700;text-decoration:underline">${escape(label)}</a>`;
}

function downloadHtml(
  url: string,
  lang: 'ar' | 'en',
  color: string,
  custom?: string,
): string {
  const label =
    custom?.trim() ||
    (lang === 'ar' ? 'لتنزيل المستند اضغط هنا' : 'To download the document, click here');
  const match = label.match(/(اضغط هنا|اضغط هنا\.|click here)/i);
  if (!match || match.index === undefined) return anchor(url, label, color);
  return (
    escape(label.slice(0, match.index)) +
    anchor(url, match[0], color) +
    escape(label.slice(match.index + match[0].length))
  );
}

function inlineHtml(
  value: string,
  lang: 'ar' | 'en',
  color: string,
  downloadText?: string,
): string {
  let out = '';
  let last = 0;
  const plain = (part: string) =>
    escape(part).replace(
      /\b[A-Z]{2,}(?:-[A-Z0-9]+)+\b/g,
      (ref) =>
        `<span dir="ltr" style="direction:ltr;unicode-bidi:isolate;white-space:nowrap">${ref}</span>`,
    );
  for (const match of value.matchAll(URL_PATTERN)) {
    const index = match.index ?? 0;
    let url = match[0];
    const trailing = url.match(/[.,;:!?،؛)]+$/)?.[0] ?? '';
    if (trailing) url = url.slice(0, -trailing.length);
    out += plain(value.slice(last, index));
    out += isDocumentUrl(url)
      ? downloadHtml(url, lang, color, downloadText)
      : anchor(url, lang === 'ar' ? 'اضغط هنا' : 'Click here', color);
    out += escape(trailing);
    last = index + match[0].length;
  }
  return out + plain(value.slice(last));
}

function standaloneLink(line: string): { url: string; label: string } | null {
  const match = line.match(/^(.*?)(https?:\/\/\S+)\s*$/i);
  if (!match) return null;
  const before = match[1]!.trim();
  if (/https?:\/\//i.test(before)) return null;
  if (before && !/[:：]$/.test(before)) return null;
  return { url: match[2]!, label: before.replace(/[:：]$/, '').trim() };
}

function blockHtml(
  value: string,
  lang: 'ar' | 'en',
  color: string,
  downloadText?: string,
): string {
  return emailTextBlocks(value)
    .map((block) => {
      const dir = direction(block, lang);
      const blockLang = dir === 'rtl' ? 'ar' : 'en';
      const align = dir === 'rtl' ? 'right' : 'left';
      const only = standaloneLink(block);
      let content: string;
      if (only) {
        const document =
          isDocumentUrl(only.url) || /فاتورة|إيصال|مستند|تحميل|تنزيل|invoice|receipt|document|download/i.test(only.label);
        content = document
          ? downloadHtml(only.url, lang, color, downloadText)
          : `${only.label ? `${escape(only.label)}: ` : ''}${anchor(only.url, lang === 'ar' ? 'اضغط هنا' : 'Click here', color)}`;
      } else {
        content = inlineHtml(block, blockLang, color, downloadText);
      }
      const translated = dir !== (lang === 'ar' ? 'rtl' : 'ltr');
      return `<p dir="${dir}" style="margin:0 0 10px;direction:${dir};text-align:${align};unicode-bidi:isolate;overflow-wrap:anywhere;${translated ? 'color:#4b5563;font-size:13px;' : ''}">${content}</p>`;
    })
    .join('');
}

/** Plain-text and HTML bodies for one branded email. `seed` keeps the wish stable on retries. */
export function renderBrandedEmail(
  input: BrandedEmailInput,
  options: { origin: string; seed: string },
): { text: string; html: string } {
  const tone = TONES[input.tone] ?? TONES.general;
  const origin = options.origin.replace(/\/$/, '');
  const lang = emailLanguage(input);
  const ar = lang === 'ar';
  const dir = ar ? 'rtl' : 'ltr';
  const align = ar ? 'right' : 'left';
  const opposite = ar ? 'left' : 'right';
  const tenantTheme = input.presentation?.theme === 'tenant';
  const accent = tenantTheme ? '#1d4e89' : '#0d7a6d';
  const header = tenantTheme ? '#163e70' : '#10372a';
  const soft = tenantTheme ? '#eef3f9' : '#edf5f2';
  const name = input.recipientName?.trim();
  const customGreeting = ar
    ? wishPoolOverride?.greetingsNamed?.length || (!name && wishPoolOverride?.greetingsAnon?.length)
    : false;
  const greeting =
    input.presentation?.greeting?.trim() ||
    (customGreeting
      ? cleanEmailText(emailGreetingParts(name, options.seed).ar)
      : ar
        ? name
          ? `مرحباً ${name}،`
          : 'مرحباً،'
        : name
          ? `Hello ${name},`
          : 'Hello,');
  const title = cleanEmailText(input.title);
  const titleBlocks = emailTextBlocks(title);
  const warm = input.warmClosing ?? emailToneUsesWarmClosing(input.tone);
  const customWish = Boolean(wishPoolOverride?.wishes?.[input.tone]?.length);
  const wish =
    input.presentation?.closing !== undefined
      ? input.presentation.closing.trim()
      : warm && customWish
        ? cleanEmailText(ar ? emailWishParts(input.tone, options.seed).wishAr : emailWishParts(input.tone, options.seed).wishEn)
        : '';
  const lines = (input.lines ?? []).filter((line) => line.trim());
  const details = (input.details ?? []).filter((item) => item.value.trim());
  const documents = (input.documents ?? []).filter((doc) => safeUrl(doc.url));
  const downloadText = input.presentation?.downloadText;
  const downloadLabel =
    downloadText?.trim() || (ar ? 'لتنزيل المستند اضغط هنا' : 'To download the document, click here');
  const cta = input.cta && safeUrl(input.cta.url) ? input.cta : undefined;
  const ctaIsDocument = Boolean(
    cta &&
      (isDocumentUrl(cta.url) ||
        /^(تحميل|تنزيل|download)\b|^(تحميل|تنزيل)\s/i.test(cta.label.trim())),
  );
  const duplicateCta = Boolean(cta && documents.some((doc) => doc.url === cta.url));
  const company = ar ? COMPANY_NAME_AR : COMPANY_NAME_EN;
  const signature = ar
    ? `مع أطيب التحيات،\nفريق ${PRODUCT_NAME} — ${COMPANY_NAME_AR}`
    : `Kind regards,\nThe ${PRODUCT_NAME} team — ${COMPANY_NAME_EN}`;
  const autoNote =
    input.presentation?.footer?.trim() ||
    (ar
      ? 'هذه رسالة آلية من منصة BHD R.'
      : 'This is an automated message from the BHD R platform.');
  const documentName = (doc: EmailDocumentLink) =>
    `${doc.kind === 'invoice' ? (ar ? 'الفاتورة' : 'Invoice') : doc.kind === 'receipt' ? (ar ? 'إيصال القبض' : 'Payment receipt') : ar ? 'المستند' : 'Document'}${doc.reference ? ` ${doc.reference}` : ''}`;
  const footnotes = input.footnote
    ? emailTextBlocks(input.footnote)
    : [];

  const text = [
    ...titleBlocks,
    '',
    greeting,
    ...(input.intro ? ['', ...emailTextBlocks(input.intro)] : []),
    ...(lines.length ? ['', ...lines.flatMap((line) => emailTextBlocks(line))] : []),
    ...(details.length
      ? ['', ...details.map((item) => `${cleanEmailText(item.label)}: ${emailTextBlocks(item.value).join('\n')}`)]
      : []),
    ...(cta && !duplicateCta
      ? ['', `${ctaIsDocument ? downloadLabel : cleanEmailText(cta.label)}: ${cta.url}`]
      : []),
    ...documents.flatMap((doc) => ['', `${documentName(doc)}`, `${downloadLabel}: ${doc.url}`]),
    ...(wish ? ['', wish] : []),
    '',
    signature,
    ...(footnotes.length ? ['', ...footnotes] : []),
    '',
    autoNote,
  ].join('\n');

  const detailRows = details
    .map((item, index) => {
      const bg = index % 2 ? '#ffffff' : '#f7f8f8';
      const bottom = index === details.length - 1 ? '0' : '1px solid #d9dee3';
      const value = emailTextBlocks(item.value)
        .map((block) => {
          const valueDir = direction(block, lang);
          const identifier = !/\s/.test(block.trim()) || /^[\d\s.,:+/-]+(?:[A-Z]{3})?$/.test(block.trim());
          const valueAlign = identifier ? align : valueDir === 'rtl' ? 'right' : 'left';
          return `<div dir="${valueDir}" style="direction:${valueDir};text-align:${valueAlign};unicode-bidi:isolate;overflow-wrap:anywhere">${inlineHtml(block, valueDir === 'rtl' ? 'ar' : 'en', accent, downloadText)}</div>`;
        })
        .join('');
      return `<tr>
        <td class="bhd-label" dir="${dir}" width="34%" valign="top" style="width:34%;padding:10px 12px;background:${bg};border-bottom:${bottom};color:#4b5563;font-size:13px;line-height:1.6;text-align:${align};direction:${dir};overflow-wrap:anywhere">${escape(cleanEmailText(item.label))}</td>
        <td dir="${dir}" valign="top" style="padding:10px 12px;background:${bg};border-bottom:${bottom};color:#1f2933;font-size:14px;font-weight:600;line-height:1.6;text-align:${align};direction:${dir};overflow-wrap:anywhere">${value}</td>
      </tr>`;
    })
    .join('');

  const documentRows = documents
    .map(
      (doc) => `<tr><td dir="${dir}" style="padding:12px 14px;background:${soft};border:1px solid #d9dee3;text-align:${align};direction:${dir};color:#1f2933;font-size:14px;line-height:1.7">
        <div style="font-weight:700;margin-bottom:2px">${inlineHtml(documentName(doc), lang, accent)} <span style="color:#6b7280;font-weight:400;font-size:12px">(PDF)</span></div>
        <div>${downloadHtml(doc.url, lang, accent, downloadText)}</div>
      </td></tr>`,
    )
    .join('');

  const preheader = cleanEmailText(input.intro || lines[0] || title)
    .replace(URL_PATTERN, '')
    .replace(/\s+/g, ' ')
    .slice(0, 140);

  const html = `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="x-apple-disable-message-reformatting">
<title>${escape(titleBlocks[0] ?? title)}</title>
<style>
  html,body{margin:0!important;padding:0!important;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
  table,td{border-collapse:collapse}
  img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic;max-width:100%;height:auto}
  @media only screen and (max-width:620px){
    .bhd-shell{padding:10px 6px!important}
    .bhd-pad{padding-left:16px!important;padding-right:16px!important}
    .bhd-title{font-size:18px!important}
    .bhd-label{width:36%!important;padding:8px!important}
    .bhd-cta a{display:block!important;text-align:center!important}
  }
</style>
<!--[if mso]><style>table,td{font-family:Arial,sans-serif!important}</style><![endif]-->
</head>
<body style="margin:0;padding:0;background:#eceff2;width:100%">
<div ${BRANDED_MARK} data-bhd-version="2" class="bhd-shell" dir="${dir}" style="background:#eceff2;padding:24px 10px;font-family:Tahoma,'Segoe UI',Arial,sans-serif;width:100%;box-sizing:border-box">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escape(preheader)}</div>
  <table role="presentation" class="bhd-wrap" width="100%" cellspacing="0" cellpadding="0" align="center" dir="${dir}" style="width:100%;max-width:620px;margin:0 auto;border:1px solid #d9dee3;border-collapse:separate;border-radius:6px;overflow:hidden;background:#ffffff">
    <tr><td class="bhd-pad" style="background:${header};padding:16px 24px;border-bottom:3px solid #c9a05a;border-radius:5px 5px 0 0">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" dir="${dir}">
        <tr>
          <td dir="${dir}" valign="middle" style="text-align:${align};direction:${dir};color:#ffffff">
            <div style="font-size:17px;font-weight:700;line-height:1.5;color:#ffffff">${company}</div>
            <div dir="ltr" style="font-size:12px;line-height:1.5;color:#e5e7eb;text-align:${align}">${PRODUCT_NAME}</div>
          </td>
          <td valign="middle" width="112" style="width:112px;text-align:${opposite}">
            <a href="${escape(origin)}" style="display:inline-block;background:#ffffff;padding:6px 10px;border-radius:4px;text-decoration:none"><img src="${escape(origin)}/brand/bhd-email-logo.png" width="92" height="29" alt="BHD" style="display:block;border:0;width:92px;height:auto"></a>
          </td>
        </tr>
      </table>
    </td></tr>
    <tr><td class="bhd-pad" dir="${dir}" style="background:#ffffff;padding:22px 24px 8px;text-align:${align};direction:${dir}">
      <span style="display:inline-block;background:${soft};color:${accent};border:1px solid #d9dee3;border-radius:4px;padding:2px 8px;font-size:12px;font-weight:700;line-height:1.6">${escape(splitBilingualLine(tone.badge)[lang])}</span>
      ${
        input.heroImageUrl && /^https:\/\//i.test(input.heroImageUrl)
          ? `<a href="${escape(input.heroImageUrl)}" style="display:block;text-decoration:none;margin-top:12px"><img src="${escape(input.heroImageUrl)}" alt="${escape(title)}" width="568" style="display:block;width:100%;max-width:568px;height:auto;margin:0 auto;border:0;border-radius:4px"></a>`
          : ''
      }
      <h1 class="bhd-title" dir="${dir}" style="margin:10px 0 4px;color:#1f2933;font-size:20px;line-height:1.5;font-weight:700;overflow-wrap:anywhere;text-align:${align}">${inlineHtml(titleBlocks[0] ?? title, lang, accent)}</h1>
      ${titleBlocks
        .slice(1)
        .map((part) => {
          const partDir = direction(part, lang);
          return `<div dir="${partDir}" style="direction:${partDir};text-align:${partDir === 'rtl' ? 'right' : 'left'};color:#6b7280;font-size:14px;line-height:1.5;margin:0 0 4px">${escape(part)}</div>`;
        })
        .join('')}
    </td></tr>
    <tr><td class="bhd-pad bhd-body" dir="${dir}" style="background:#ffffff;padding:8px 24px 4px;color:#1f2933;font-size:14px;line-height:1.8;text-align:${align};direction:${dir};overflow-wrap:anywhere">
      <!--bhd-body-start-->
      <p dir="${dir}" style="margin:0 0 10px;font-size:14px;font-weight:700;color:#1f2933;direction:${dir};text-align:${align}">${escape(greeting)}</p>
      ${input.intro ? blockHtml(input.intro, lang, accent, downloadText) : ''}
      ${lines.map((line) => blockHtml(line, lang, accent, downloadText)).join('')}
      <!--bhd-body-end-->
    </td></tr>
    ${
      detailRows
        ? `<tr><td class="bhd-pad" style="background:#ffffff;padding:6px 24px 4px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" dir="${dir}" style="width:100%;border:1px solid #d9dee3;border-collapse:collapse;table-layout:fixed">${detailRows}</table>
    </td></tr>`
        : ''
    }
    ${
      cta && !duplicateCta
        ? ctaIsDocument
          ? `<tr><td class="bhd-pad" dir="${dir}" style="background:#ffffff;padding:16px 24px 4px;text-align:${align};direction:${dir};font-size:14px;line-height:1.8;color:#1f2933">${downloadHtml(cta.url, lang, accent, downloadText)}</td></tr>`
          : `<tr><td class="bhd-pad bhd-cta" dir="${dir}" style="background:#ffffff;padding:18px 24px 6px;text-align:${align};direction:${dir}">
      <a href="${escape(cta.url)}" style="display:inline-block;box-sizing:border-box;background:${accent};color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;line-height:1.4;padding:11px 22px;border-radius:5px;text-align:center">${escape(emailTextBlocks(cta.label)[0] ?? cleanEmailText(cta.label))}</a>
    </td></tr>`
        : ''
    }
    ${
      documentRows
        ? `<tr><td class="bhd-pad" style="background:#ffffff;padding:14px 24px 4px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" dir="${dir}" style="width:100%;border-collapse:separate;border-spacing:0 4px">${documentRows}</table></td></tr>`
        : ''
    }
    <tr><td class="bhd-pad" dir="${dir}" style="background:#ffffff;padding:16px 24px 20px;color:#1f2933;font-size:13px;line-height:1.8;text-align:${align};direction:${dir}">
      ${wish ? `<div style="margin-bottom:10px">${escape(wish).replaceAll('\n', '<br>')}</div>` : ''}
      <div>${escape(signature).replaceAll('\n', '<br>')}</div>
    </td></tr>
    <tr><td class="bhd-pad" dir="${dir}" style="background:#f3f4f6;border-top:1px solid #d9dee3;border-radius:0 0 5px 5px;padding:12px 24px;text-align:${align};direction:${dir};color:#6b7280;font-size:12px;line-height:1.7;overflow-wrap:anywhere">
      ${footnotes.map((part) => `<div style="margin-bottom:6px">${inlineHtml(part, direction(part, lang) === 'rtl' ? 'ar' : 'en', accent)}</div>`).join('')}
      <div>${escape(autoNote)}</div>
      <div style="margin-top:4px"><a href="${escape(origin)}" style="color:${accent};text-decoration:none">${ar ? 'زيارة منصة BHD R' : 'Visit BHD R'}</a></div>
    </td></tr>
  </table>
</div>
</body>
</html>`;

  return { text, html };
}

/**
 * Puts an email written before the shared look into the branded frame: its own HTML (or its text,
 * paragraph by paragraph) becomes the body, under the logo and above the wish.
 */
export function wrapLegacyEmail(
  message: { subject: string; text: string; html?: string | undefined },
  options: { origin: string; seed: string },
): string {
  if (message.html?.includes(BRANDED_MARK)) return message.html;
  const shell = renderBrandedEmail(
    { tone: 'general', title: message.subject, recipientName: null },
    options,
  ).html;
  const body = message.html
    ? message.html
    : message.text
        .split(/\n{2,}/)
        .map((block) => {
          const dir = direction(block, emailLanguage({ title: message.subject }));
          return `<p dir="${dir}" style="margin:0 0 10px;direction:${dir};text-align:${dir === 'rtl' ? 'right' : 'left'}">${inlineHtml(block, dir === 'rtl' ? 'ar' : 'en', '#0d7a6d').replaceAll('\n', '<br>')}</p>`;
        })
        .join('');
  return shell.replace(
    /<!--bhd-body-start-->[\s\S]*?<!--bhd-body-end-->/,
    () => `<div>${body}</div>`,
  );
}
