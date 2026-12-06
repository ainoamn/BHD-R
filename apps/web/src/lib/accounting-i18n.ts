/** Display labels for accounting hub — follow the active locale (AR / EN). */

type Locale = 'ar' | 'en';

const JOURNAL_STATUS: Record<string, { ar: string; en: string }> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  posted: { ar: 'مرحّل', en: 'Posted' },
  reversed: { ar: 'معكوس', en: 'Reversed' },
};

const EXPENSE_STATUS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'قيد الانتظار', en: 'Pending' },
  approved: { ar: 'معتمد', en: 'Approved' },
  paid: { ar: 'مدفوع', en: 'Paid' },
  void: { ar: 'ملغى', en: 'Void' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
  issued: { ar: 'صادرة', en: 'Issued' },
  partially_paid: { ar: 'مدفوعة جزئياً', en: 'Part paid' },
  overdue: { ar: 'متأخرة', en: 'Overdue' },
  succeeded: { ar: 'محصّلة', en: 'Collected' },
  draft: { ar: 'مسودة', en: 'Draft' },
  upcoming: { ar: 'قادم', en: 'Upcoming' },
  collecting: { ar: 'قيد التحصيل', en: 'Being collected' },
  due_soon: { ar: 'مستحق قريباً', en: 'Due soon' },
  bounced: { ar: 'مرتجع', en: 'Bounced' },
};

const SOURCE_TYPE: Record<string, { ar: string; en: string }> = {
  manual: { ar: 'يدوي', en: 'Manual' },
  journal_reversal: { ar: 'عكس قيد', en: 'Journal reversal' },
  reservation_deposit: { ar: 'عربون حجز', en: 'Booking deposit' },
  stay_deposit_held: { ar: 'تأمين إقامة', en: 'Stay deposit held' },
  stay_payment: { ar: 'تحصيل إقامة', en: 'Stay payment' },
  rent_payment: { ar: 'تحصيل إيجار', en: 'Rent payment' },
  cheque_clear: { ar: 'تحصيل شيك', en: 'Cheque cleared' },
  cheque_op: { ar: 'عملية شيك', en: 'Cheque operation' },
  cheque_op_undone: { ar: 'عملية شيك ملغاة', en: 'Cheque operation undone' },
  /** Legacy / alternate key seen in some document party columns. */
  cheque_clear_undone: { ar: 'تراجع تحصيل شيك', en: 'Cheque clear undone' },
  expense: { ar: 'مصروف', en: 'Expense' },
  ops_income: { ar: 'دخل تشغيلي', en: 'Operating income' },
  ops_purchase: { ar: 'مشتريات', en: 'Purchase' },
  ops_sale: { ar: 'مبيعات', en: 'Sale' },
  deposit_refund: { ar: 'استرداد تأمين', en: 'Deposit refund' },
  deposit_retained: { ar: 'خصم تأمين', en: 'Deposit retained' },
  tenant_charge: { ar: 'رسوم مستأجر', en: 'Tenant charge' },
  invoice: { ar: 'فاتورة', en: 'Invoice' },
  payment: { ar: 'دفعة', en: 'Payment' },
  year_close: { ar: 'إقفال السنة', en: 'Year close' },
};

const INTEGRITY_GAP_KIND: Record<string, { ar: string; en: string }> = {
  payment_unposted: { ar: 'دفعة بلا قيد', en: 'Payment unposted' },
  cheque_unposted: { ar: 'شيك بلا تحصيل', en: 'Cheque unposted' },
  ar_variance: { ar: 'فرق ذمم', en: 'AR variance' },
  draft_unbalanced: { ar: 'مسودة غير متوازنة', en: 'Unbalanced draft' },
};

const AUDIT_RESOURCE_TYPE: Record<string, { ar: string; en: string }> = {
  journal_entry: { ar: 'قيد يومية', en: 'Journal entry' },
  accounting_settings: { ar: 'إعدادات المحاسبة', en: 'Accounting settings' },
  ledger_account: { ar: 'حساب دفتر', en: 'Ledger account' },
  expense: { ar: 'مصروف', en: 'Expense' },
  invoice: { ar: 'فاتورة', en: 'Invoice' },
  accounting_period: { ar: 'فترة محاسبية', en: 'Accounting period' },
  period: { ar: 'فترة محاسبية', en: 'Accounting period' },
};

const AGING_BUCKET: Record<string, { ar: string; en: string }> = {
  current: { ar: 'جاري', en: 'Current' },
  '1-30': { ar: '1–30 يوماً', en: '1–30 days' },
  '31-60': { ar: '31–60 يوماً', en: '31–60 days' },
  '61-90': { ar: '61–90 يوماً', en: '61–90 days' },
  '90+': { ar: 'أكثر من 90 يوماً', en: '90+ days' },
};

const DOC_KIND: Record<string, { ar: string; en: string }> = {
  receipt: { ar: 'إيصال', en: 'Receipt' },
  invoice: { ar: 'فاتورة', en: 'Invoice' },
  journal: { ar: 'قيد', en: 'Journal' },
};

const ACCOUNT_TYPE: Record<string, { ar: string; en: string }> = {
  asset: { ar: 'أصل', en: 'Asset' },
  liability: { ar: 'التزام', en: 'Liability' },
  equity: { ar: 'حقوق ملكية', en: 'Equity' },
  revenue: { ar: 'إيراد', en: 'Revenue' },
  expense: { ar: 'مصروف', en: 'Expense' },
};

/** Known fixed phrases stored on journals/documents → bilingual display. */
const PHRASE: Array<{
  match: RegExp;
  ar: (m: RegExpMatchArray) => string;
  en: (m: RegExpMatchArray) => string;
}> = [
  {
    match: /^Reversal of\s+(.+)$/i,
    ar: (m) => `عكس القيد ${m[1]}`,
    en: (m) => `Reversal of ${m[1]}`,
  },
  {
    match: /^عكس القيد\s+(.+)$/i,
    ar: (m) => `عكس القيد ${m[1]}`,
    en: (m) => `Reversal of ${m[1]}`,
  },
  {
    match: /^Reversal:\s*(.*)$/i,
    ar: (m) => `عكس: ${m[1] || '—'}`,
    en: (m) => `Reversal: ${m[1] || '—'}`,
  },
  {
    match: /^تحصيل إقامة\s+(.+)$/i,
    ar: (m) => `تحصيل إقامة ${m[1]}`,
    en: (m) => `Stay collection ${m[1]}`,
  },
  {
    match: /^عربون حجز محتجز\s*(.*)$/i,
    ar: (m) => `عربون حجز محتجز${m[1] ? ` ${m[1]}` : ''}`.trim(),
    en: (m) => `Booking deposit held${m[1] ? ` ${m[1]}` : ''}`.trim(),
  },
  {
    match: /^تأمين إقامة محتجز\s*(.*)$/i,
    ar: (m) => `تأمين إقامة محتجز${m[1] ? ` ${m[1]}` : ''}`.trim(),
    en: (m) => `Stay deposit held${m[1] ? ` ${m[1]}` : ''}`.trim(),
  },
  {
    match: /^إيصال إقامة\s*[—\-–]?\s*(.*)$/i,
    ar: (m) => `إيصال إقامة${m[1] ? ` — ${m[1]}` : ''}`,
    en: (m) => `Stay receipt${m[1] ? ` — ${m[1]}` : ''}`,
  },
  {
    match: /^إيصال قبض(?:\s*[—\-–]\s*(.+))?$/i,
    ar: (m) => (m[1] ? `إيصال قبض — ${m[1]}` : 'إيصال قبض'),
    en: (m) => (m[1] ? `Receipt — ${m[1]}` : 'Receipt'),
  },
  {
    match: /^فاتورة مطالبة(?:\s*[—\-–]\s*(.+))?$/i,
    ar: (m) => (m[1] ? `فاتورة مطالبة — ${m[1]}` : 'فاتورة مطالبة'),
    en: (m) => (m[1] ? `Demand invoice — ${m[1]}` : 'Demand invoice'),
  },
  {
    match: /^مصروف\s+(.+)$/i,
    ar: (m) => `مصروف ${m[1]}`,
    en: (m) => `Expense ${m[1]}`,
  },
  {
    match: /^دخل:\s*(.+)$/i,
    ar: (m) => `دخل: ${m[1]}`,
    en: (m) => `Income: ${m[1]}`,
  },
  {
    match: /^مشتريات:\s*(.+)$/i,
    ar: (m) => `مشتريات: ${m[1]}`,
    en: (m) => `Purchase: ${m[1]}`,
  },
  {
    match: /^مبيعات:\s*(.+)$/i,
    ar: (m) => `مبيعات: ${m[1]}`,
    en: (m) => `Sale: ${m[1]}`,
  },
];

function pick(locale: Locale, row: { ar: string; en: string } | undefined, fallback: string) {
  if (!row) return fallback;
  return locale === 'ar' ? row.ar : row.en;
}

export function accountingJournalStatusLabel(status: string | null | undefined, locale: Locale) {
  if (!status) return '—';
  return pick(locale, JOURNAL_STATUS[status], status);
}

const CANCELLED_SOURCE_TYPES = new Set([
  'journal_reversal',
  'cheque_op_undone',
  'cheque_clear_undone',
]);

function looksCancelledText(text: string | null | undefined): boolean {
  if (!text) return false;
  return /عكس|ملغاة|ملغى|reversal|undone|cancelled|canceled/i.test(text);
}

export type AccountingStatusToneInput = {
  status?: string | null | undefined;
  sourceType?: string | null | undefined;
  text?: string | null | undefined;
};

/** Visual tone for accounting status chips and row accents. */
export function accountingStatusTone(
  input: string | null | undefined | AccountingStatusToneInput,
): 'good' | 'bad' | 'review' | 'neutral' {
  const opts: AccountingStatusToneInput =
    input && typeof input === 'object' ? input : { status: input ?? null };
  const value = (opts.status ?? '').toLowerCase();
  const source = (opts.sourceType ?? '').toLowerCase();
  if (
    value === 'reversed' ||
    value === 'void' ||
    value === 'cancelled' ||
    value === 'bounced' ||
    value === 'rejected' ||
    value === 'failed' ||
    CANCELLED_SOURCE_TYPES.has(source) ||
    looksCancelledText(opts.text) ||
    looksCancelledText(source)
  ) {
    return 'bad';
  }
  if (
    value === 'draft' ||
    value === 'pending' ||
    value === 'overdue' ||
    value === 'collecting' ||
    value === 'deposited' ||
    value === 'under_collection' ||
    value === 'due_soon' ||
    value === 'partially_paid'
  ) {
    return 'review';
  }
  if (
    value === 'posted' ||
    value === 'paid' ||
    value === 'cleared' ||
    value === 'succeeded' ||
    value === 'approved' ||
    value === 'accepted' ||
    value === 'issued' ||
    value === 'in_hand'
  ) {
    return 'good';
  }
  return 'neutral';
}

/** Chip CSS class driven by tone so posted reversals are still red. */
export function accountingStatusChipClass(input: AccountingStatusToneInput): string {
  return `accounting-hub__status accounting-hub__status--tone-${accountingStatusTone(input)}`;
}

/**
 * Human label for the status chip. Cancelled/reversal rows stay red and say
 * «معكوس/ملغى» even when the journal itself is posted.
 */
export function accountingStatusChipLabel(
  input: AccountingStatusToneInput,
  locale: Locale,
): string {
  const tone = accountingStatusTone(input);
  if (tone === 'bad') {
    const status = (input.status ?? '').toLowerCase();
    if (status === 'bounced') return pick(locale, EXPENSE_STATUS.bounced, 'Bounced');
    if (status === 'rejected') {
      return locale === 'ar' ? 'مرفوض' : 'Rejected';
    }
    if (
      status === 'reversed' ||
      CANCELLED_SOURCE_TYPES.has((input.sourceType ?? '').toLowerCase()) ||
      looksCancelledText(input.text)
    ) {
      return pick(locale, JOURNAL_STATUS.reversed, 'Reversed');
    }
    return pick(locale, EXPENSE_STATUS.cancelled, locale === 'ar' ? 'ملغى' : 'Cancelled');
  }
  if (input.status) {
    if (JOURNAL_STATUS[input.status]) return pick(locale, JOURNAL_STATUS[input.status], input.status);
    if (EXPENSE_STATUS[input.status]) return pick(locale, EXPENSE_STATUS[input.status], input.status);
    return accountingChequeStatusLabel(input.status, locale);
  }
  return '—';
}

export function accountingExpenseStatusLabel(status: string | null | undefined, locale: Locale) {
  if (!status) return '—';
  return pick(locale, EXPENSE_STATUS[status] ?? JOURNAL_STATUS[status], status);
}

export function accountingSourceTypeLabel(sourceType: string | null | undefined, locale: Locale) {
  if (!sourceType) return pick(locale, SOURCE_TYPE.manual, locale === 'ar' ? 'يدوي' : 'Manual');
  return pick(locale, SOURCE_TYPE[sourceType], sourceType.replace(/_/g, ' '));
}

export function accountingDocKindLabel(kind: string | null | undefined, locale: Locale) {
  if (!kind) return '—';
  return pick(locale, DOC_KIND[kind], kind);
}

export function accountingAccountTypeLabel(type: string | null | undefined, locale: Locale) {
  if (!type) return '—';
  return pick(locale, ACCOUNT_TYPE[type], type);
}

/** Localize a stored journal/document title or description for the active language. */
export function accountingDisplayText(text: string | null | undefined, locale: Locale): string {
  if (!text) return '—';
  const trimmed = text.trim();
  for (const rule of PHRASE) {
    const match = trimmed.match(rule.match);
    if (match) return locale === 'ar' ? rule.ar(match) : rule.en(match);
  }
  // Raw source-type strings wrongly shown as party/property labels.
  if (SOURCE_TYPE[trimmed]) return pick(locale, SOURCE_TYPE[trimmed], trimmed);
  return trimmed;
}

const CHEQUE_STATUS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'بانتظار اعتماد الاستلام', en: 'Awaiting receipt approval' },
  in_hand: { ar: 'في اليد', en: 'In hand' },
  under_collection: { ar: 'برسم التحصيل', en: 'Under collection' },
  cleared: { ar: 'محصّل', en: 'Cleared' },
  bounced: { ar: 'مرتجع', en: 'Bounced' },
  cancelled: { ar: 'ملغى', en: 'Cancelled' },
  on_hold: { ar: 'موقوف مؤقتاً', en: 'On hold' },
  // Legacy aliases (normalized on read)
  accepted: { ar: 'في اليد', en: 'In hand' },
  deposited: { ar: 'برسم التحصيل', en: 'Under collection' },
  rejected: { ar: 'ملغى', en: 'Cancelled' },
  postponed: { ar: 'في اليد (مؤجّل)', en: 'In hand (postponed)' },
  insufficient_funds: { ar: 'مرتجع — بلا رصيد', en: 'Bounced — no funds' },
  partially_cleared: { ar: 'محصّل', en: 'Cleared' },
};

const CHEQUE_OPERATION: Record<string, { ar: string; en: string }> = {
  receive: { ar: 'استلام', en: 'Receive' },
  deposit: { ar: 'إيداع', en: 'Deposit' },
  collect: { ar: 'تحصيل', en: 'Collect' },
  bounce: { ar: 'ارتجاع', en: 'Bounce' },
  redeposit: { ar: 'إعادة إيداع', en: 'Redeposit' },
  cancel: { ar: 'إلغاء', en: 'Cancel' },
  postpone: { ar: 'تأجيل', en: 'Postpone' },
  undo: { ar: 'تراجع', en: 'Undo' },
  hold: { ar: 'إيقاف مؤقت', en: 'Hold' },
  release_hold: { ar: 'رفع الإيقاف', en: 'Release hold' },
  replace: { ar: 'استبدال', en: 'Replace' },
  partial_collect: { ar: 'تحصيل جزئي', en: 'Partial collect' },
  follow_up: { ar: 'متابعة مرتجع', en: 'Bounce follow-up' },
};

export function accountingChequeOperationLabel(
  operation: string | null | undefined,
  locale: Locale,
) {
  if (!operation) return '—';
  return pick(locale, CHEQUE_OPERATION[operation], operation);
}

export function accountingChequeStatusLabel(status: string | null | undefined, locale: Locale) {
  if (!status) return '—';
  return pick(locale, CHEQUE_STATUS[status], status);
}

export function accountingIntegrityGapKindLabel(
  kind: string | null | undefined,
  locale: Locale,
) {
  if (!kind) return '—';
  return pick(locale, INTEGRITY_GAP_KIND[kind], kind.replace(/_/g, ' '));
}

export function accountingAuditResourceLabel(
  resourceType: string | null | undefined,
  resourceId: string | null | undefined,
  locale: Locale,
) {
  const typeLabel = pick(
    locale,
    resourceType ? AUDIT_RESOURCE_TYPE[resourceType] : undefined,
    resourceType ? resourceType.replace(/_/g, ' ') : '—',
  );
  const shortId = resourceId ? resourceId.slice(0, 8) : '';
  return shortId ? `${typeLabel} · ${shortId}` : typeLabel;
}

export function accountingAgingBucketLabel(bucket: string | null | undefined, locale: Locale) {
  if (!bucket) return '—';
  return pick(locale, AGING_BUCKET[bucket], bucket);
}

const AUDIT_STATUS_EXTRA: Record<string, { ar: string; en: string }> = {
  active: { ar: 'ساري', en: 'Active' },
  inactive: { ar: 'غير نشط', en: 'Inactive' },
  locked: { ar: 'مقفلة', en: 'Locked' },
  open: { ar: 'مفتوحة', en: 'Open' },
  closed: { ar: 'مغلقة', en: 'Closed' },
};

/** Prefer journal statuses, then known domain statuses, for audit from→to. */
export function accountingAuditStatusLabel(status: string | null | undefined, locale: Locale) {
  if (!status) return '';
  const journal = JOURNAL_STATUS[status];
  if (journal) return pick(locale, journal, status);
  const expense = EXPENSE_STATUS[status];
  if (expense) return pick(locale, expense, status);
  return pick(locale, AUDIT_STATUS_EXTRA[status], status.replace(/_/g, ' '));
}

export function accountingAuditStatusTransition(
  fromStatus: string | null | undefined,
  toStatus: string | null | undefined,
  locale: Locale,
) {
  const parts = [fromStatus, toStatus]
    .filter(Boolean)
    .map((status) => accountingAuditStatusLabel(status, locale));
  return parts.length ? parts.join(' → ') : '—';
}
