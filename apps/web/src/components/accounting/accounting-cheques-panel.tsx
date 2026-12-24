'use client';

import { memo, startTransition, useEffect, useMemo, useRef, useState } from 'react';
import { AccountingFollowTask } from '@/components/accounting/accounting-follow-task';
import { CollectionEventLogButton } from '@/components/accounting/collection-event-log';
import { NoteAttachmentField } from '@/components/accounting/note-attachment-field';
import { AccountingRowMenu } from '@/components/accounting/accounting-row-menu';
import { filesToNoteAttachments, type NoteAttachmentInput } from '@/lib/collection-event';
import { useAccountingTrustConfirm } from '@/components/accounting/accounting-trust-confirm';
import {
  AccountingDocFacts,
  AccountingOptionalDetails,
  minorToOmrInput,
  omrInputToMinor,
} from '@/components/accounting/accounting-document';
import {
  AccountingSerialFields,
  useNextJournalReference,
} from '@/components/accounting/accounting-serial-fields';
import {
  muscatTodayClient,
  receiptVoucherReady,
  type ReceiptVoucherAccount,
} from '@/components/accounting/receipt-voucher-fields';
import {
  AccountingVoucherAccounts,
  accountIdByCode,
  voucherAccountName,
} from '@/components/accounting/accounting-voucher-accounts';
import {
  AccountingWorkspace,
  AccountingWorkspaceSection,
  type AccountingWorkspaceStat,
} from '@/components/accounting/accounting-workspace';
import { accountingHubCopy } from '@/lib/accounting-hub-copy';
import { outstandingMinorOf, RentDocLinks } from '@/components/rent-doc-links';
import {
  fetchAccountingJson,
  getAccountingCache,
  isAccountingCacheFresh,
} from '@/lib/accounting-client-cache';
import { accountingChequeStatusLabel } from '@/lib/accounting-i18n';
import { browserNextMutation } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { ListReportButton } from '@/components/list-report-panel';

type ChequeOp = {
  id: string;
  operation: string;
  fromStatus: string | null;
  toStatus: string | null;
  occurredOn: string;
  notes: string | null;
  bounceReason: string | null;
  journalEntryId: string | null;
  createdAt: string;
};

type ChequeRow = {
  id: string;
  chequeNumber: string;
  bankName: string;
  amountMinor: string;
  collectedMinor?: string | null;
  paidMinor?: string;
  currency: string;
  dueOn: string;
  reviewStatus: string;
  bounceReason?: string | null;
  receivedOn?: string | null;
  depositedOn?: string | null;
  clearedOn?: string | null;
  lineStatus?: string;
  kind?: string;
  lineKey?: string | null;
  leaseId: string | null;
  tenantName: string | null;
  propertyName: string | null;
  unitCode: string | null;
  ownerName?: string | null;
  purpose?: string | null;
  operations?: ChequeOp[];
  reservationId?: string | null;
  submissionKey?: string | null;
  awaitingTenantUpload?: boolean;
  journalReference?: string | null;
  documentNumber?: string | null;
};

const MONTH_LABELS_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function dueMonthYear(dueOn: string, ar: boolean): { month: string; year: string; label: string } {
  const match = /^(\d{4})-(\d{2})/.exec(dueOn);
  const year = match?.[1];
  const monthPart = match?.[2];
  if (!year || !monthPart) return { month: '—', year: '—', label: '—' };
  const monthIndex = Number(monthPart) - 1;
  const month = ar
    ? MONTH_LABELS_AR[monthIndex] ?? monthPart
    : new Date(Date.UTC(Number(year), monthIndex, 1)).toLocaleString('en', {
        month: 'short',
        timeZone: 'UTC',
      });
  return { month, year, label: `${month} ${year}` };
}

type Summary = {
  arrearsMinor: string;
  expectedMinor: string;
  overdueCount: number;
  upcomingCount: number;
  paidCount?: number;
  paidMinor?: string;
  remainingCount?: number;
  remainingMinor?: string;
  pastCount?: number;
  depositCount?: number;
  depositMinor?: string;
  currency: string;
};

type Filter =
  | 'all'
  | 'past'
  | 'upcoming'
  | 'in_hand'
  | 'under_collection'
  | 'cleared'
  | 'bounced'
  | 'cancelled'
  | 'on_hold';

type ActionDef = {
  operation: string;
  ar: string;
  en: string;
  needs?: 'dueOn' | 'bounce' | 'hold' | 'replace' | 'partial' | 'follow_up';
  primary?: boolean;
};

type BounceReason = { code: string; labelAr: string; labelEn: string };
type CmsAlert = {
  id: string;
  severity: 'urgent' | 'warn' | 'info';
  code: string;
  labelAr: string;
  labelEn: string;
  count: number;
  amountMinor: string;
};

const DEFAULT_BOUNCE_REASONS: BounceReason[] = [
  { code: 'insufficient_funds', labelAr: 'عدم كفاية الرصيد', labelEn: 'Insufficient funds' },
  { code: 'account_closed', labelAr: 'الحساب مغلق', labelEn: 'Account closed' },
  { code: 'signature', labelAr: 'التوقيع غير مطابق', labelEn: 'Signature mismatch' },
  { code: 'amount_mismatch', labelAr: 'اختلاف المبلغ كتابةً ورقماً', labelEn: 'Amount mismatch' },
  { code: 'alteration', labelAr: 'تعديل غير معتمد', labelEn: 'Unauthorised alteration' },
  { code: 'stop_payment', labelAr: 'طلب إيقاف دفع', labelEn: 'Stop-payment order' },
  { code: 'post_dated', labelAr: 'شيك بتاريخ مستقبلي', labelEn: 'Post-dated' },
  { code: 'stale', labelAr: 'شيك منتهي المدة', labelEn: 'Stale / expired' },
  { code: 'technical', labelAr: 'خطأ فني', labelEn: 'Technical error' },
  { code: 'other', labelAr: 'سبب آخر', labelEn: 'Other' },
];

function kindLabel(kind: string | undefined, ar: boolean) {
  if (kind === 'deposit') return ar ? 'تأمين' : 'Deposit';
  if (kind === 'vat') return ar ? 'ضريبة' : 'VAT';
  if (kind === 'rent') return ar ? 'إيجار' : 'Rent';
  return ar ? 'شيك' : 'Cheque';
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function normalizeStatus(status: string): string {
  if (status === 'pending') return 'pending';
  if (status === 'accepted' || status === 'postponed') return 'in_hand';
  if (status === 'deposited') return 'under_collection';
  if (status === 'insufficient_funds') return 'bounced';
  if (status === 'partially_cleared') return 'cleared';
  if (status === 'rejected') return 'cancelled';
  if (status === 'on_hold') return 'on_hold';
  return status;
}

function actionsFor(status: string): ActionDef[] {
  const s = normalizeStatus(status);
  if (s === 'pending') {
    return [
      {
        operation: 'receive',
        ar: 'اعتماد الاستلام',
        en: 'Confirm receipt',
        primary: true,
      },
    ];
  }
  if (s === 'in_hand') {
    return [
      { operation: 'deposit', ar: 'إيداع بالبنك', en: 'Deposit at bank', primary: true },
      { operation: 'postpone', ar: 'تأجيل التاريخ', en: 'Postpone date', needs: 'dueOn' },
      { operation: 'hold', ar: 'إيقاف مؤقت', en: 'Hold temporarily', needs: 'hold' },
      { operation: 'replace', ar: 'استبدال', en: 'Replace', needs: 'replace' },
      { operation: 'cancel', ar: 'إلغاء / إعادة للعميل', en: 'Cancel / return' },
      { operation: 'undo', ar: 'تراجع عن آخر خطوة', en: 'Undo last step' },
    ];
  }
  if (s === 'on_hold') {
    return [
      { operation: 'release_hold', ar: 'رفع الإيقاف', en: 'Release hold', primary: true },
      { operation: 'postpone', ar: 'تأجيل التاريخ', en: 'Postpone date', needs: 'dueOn' },
      { operation: 'replace', ar: 'استبدال', en: 'Replace', needs: 'replace' },
      { operation: 'cancel', ar: 'إلغاء / إعادة للعميل', en: 'Cancel / return' },
      { operation: 'undo', ar: 'تراجع عن آخر خطوة', en: 'Undo last step' },
    ];
  }
  if (s === 'under_collection') {
    return [
      { operation: 'collect', ar: 'تحصيل', en: 'Collect', primary: true },
      { operation: 'bounce', ar: 'ارتجاع', en: 'Bounce', needs: 'bounce' },
      { operation: 'undo', ar: 'تراجع عن آخر خطوة', en: 'Undo last step' },
    ];
  }
  if (s === 'bounced') {
    return [
      { operation: 'partial_collect', ar: 'تحصيل جزئي', en: 'Partial collect', needs: 'partial', primary: true },
      { operation: 'follow_up', ar: 'تسجيل متابعة', en: 'Log follow-up', needs: 'follow_up' },
      { operation: 'redeposit', ar: 'إعادة إيداع', en: 'Redeposit' },
      { operation: 'replace', ar: 'استبدال', en: 'Replace', needs: 'replace' },
      { operation: 'undo', ar: 'تراجع عن آخر خطوة', en: 'Undo last step' },
    ];
  }
  if (s === 'cleared' || s === 'cancelled') {
    return [{ operation: 'undo', ar: 'تراجع عن آخر خطوة', en: 'Undo last step' }];
  }
  return [];
}

type ChequesPayload = {
  cheques?: ChequeRow[];
  awaitingReceipt?: ChequeRow[];
  summary?: Summary;
  bounceReasons?: BounceReason[];
  alerts?: CmsAlert[];
  leaseOptions?: Array<{ id: string; label: string; currency: string }>;
};

/** Survives remounts within the same SPA session so refresh never falls back to «جاري التحميل». */
let lastChequesSnapshot: ChequesPayload | null = null;

function chequeRowsFingerprint(cheques: ChequeRow[] | undefined): string {
  if (!cheques?.length) return cheques ? '0' : '';
  return `${cheques.length}:${cheques
    .map(
      (row) =>
        `${row.id}:${row.reviewStatus}:${row.lineStatus ?? ''}:${row.paidMinor ?? ''}:${row.amountMinor}`,
    )
    .join('|')}`;
}

function summaryFingerprint(summary: Summary | null | undefined): string {
  if (!summary) return '';
  return [
    summary.currency,
    summary.upcomingCount,
    summary.overdueCount,
    summary.depositCount,
    summary.paidCount,
    summary.remainingCount,
    summary.pastCount,
    summary.arrearsMinor,
    summary.expectedMinor,
    summary.depositMinor,
    summary.paidMinor,
    summary.remainingMinor,
  ].join(':');
}

function readChequesSeed(): ChequesPayload | null {
  return getAccountingCache<ChequesPayload>('/api/owner/accounting/cheques') ?? lastChequesSnapshot;
}

/** PDC cheque register: In hand → Under collection → Cleared (+ bounce / cancel). */
export const AccountingChequesPanel = memo(function AccountingChequesPanel({
  locale,
  active,
  canManage,
  accounts = null,
  listsEpoch = 0,
}: {
  locale: 'ar' | 'en';
  active: boolean;
  canManage: boolean;
  accounts?: ReceiptVoucherAccount[] | null;
  /** Hub soft-refresh counter — re-apply shared cache without blanking the table. */
  listsEpoch?: number;
}) {
  const ar = locale === 'ar';
  const trust = useAccountingTrustConfirm(locale);
  const initialCheques = readChequesSeed();
  const seededRows = Array.isArray(initialCheques?.cheques) ? initialCheques.cheques : null;
  // Once painted, never drop back to the loading placeholder — refresh swaps in place.
  const [rows, setRows] = useState<ChequeRow[]>(() => seededRows ?? []);
  const [ready, setReady] = useState(() => seededRows !== null);
  const [awaitingReceipt, setAwaitingReceipt] = useState<ChequeRow[]>(
    () => initialCheques?.awaitingReceipt ?? [],
  );
  const [summary, setSummary] = useState<Summary | null>(() => initialCheques?.summary ?? null);
  const [bounceReasons, setBounceReasons] = useState<BounceReason[]>(
    () => initialCheques?.bounceReasons?.length ? initialCheques.bounceReasons : DEFAULT_BOUNCE_REASONS,
  );
  const [alerts, setAlerts] = useState<CmsAlert[]>(() => initialCheques?.alerts ?? []);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [csv, setCsv] = useState('');
  const [leaseOptions, setLeaseOptions] = useState<
    Array<{ id: string; label: string; currency: string }>
  >(() => initialCheques?.leaseOptions ?? []);
  const [manualAddOpen, setManualAddOpen] = useState(false);
  const [manualLeaseId, setManualLeaseId] = useState('');
  const [manualNumber, setManualNumber] = useState('');
  const [manualBank, setManualBank] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualDueOn, setManualDueOn] = useState('');
  const [manualPurpose, setManualPurpose] = useState('manual');
  const [manualReceived, setManualReceived] = useState(true);
  const [manualNotes, setManualNotes] = useState('');
  const [manualDocumentNumber, setManualDocumentNumber] = useState('');
  const [manualFiles, setManualFiles] = useState<File[]>([]);
  const [manualDebitAccountId, setManualDebitAccountId] = useState('');
  const [manualCreditAccountId, setManualCreditAccountId] = useState('');
  const [dialogDocumentNumber, setDialogDocumentNumber] = useState('');
  const [dialogDebitAccountId, setDialogDebitAccountId] = useState('');
  const [dialogCreditAccountId, setDialogCreditAccountId] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const rowsFpRef = useRef(chequeRowsFingerprint(seededRows ?? undefined));
  const summaryFpRef = useRef(summaryFingerprint(initialCheques?.summary));
  const awaitingFpRef = useRef(chequeRowsFingerprint(initialCheques?.awaitingReceipt));
  const [dialog, setDialog] = useState<null | {
    row: ChequeRow;
    action: ActionDef;
  }>(null);
  const [dialogDueOn, setDialogDueOn] = useState('');
  const [dialogBounce, setDialogBounce] = useState('insufficient_funds');
  const [dialogNotes, setDialogNotes] = useState('');
  const [dialogFiles, setDialogFiles] = useState<File[]>([]);
  const [dialogHoldUntil, setDialogHoldUntil] = useState('');
  const [dialogReplaceNumber, setDialogReplaceNumber] = useState('');
  const [dialogReplaceBank, setDialogReplaceBank] = useState('');
  const [dialogReplaceDueOn, setDialogReplaceDueOn] = useState('');
  const [dialogReplaceAmount, setDialogReplaceAmount] = useState('');
  const [dialogCollectAmount, setDialogCollectAmount] = useState('');
  const [dialogBankCharge, setDialogBankCharge] = useState('');
  const [dialogFollowUpOn, setDialogFollowUpOn] = useState('');
  useEffect(() => {
    if (!manualAddOpen) return;
    setManualDebitAccountId(accountIdByCode(accounts, '1140'));
    setManualCreditAccountId(accountIdByCode(accounts, '1200'));
  }, [accounts, manualAddOpen]);
  const nextChequeReference = useNextJournalReference(
    manualAddOpen || Boolean(dialog),
    muscatTodayClient(),
  );

  function applyPayload(payload: ChequesPayload, opts?: { soft?: boolean }) {
    const commit = (fn: () => void) => {
      if (opts?.soft && readyRef.current) startTransition(fn);
      else fn();
    };

    commit(() => {
      // Partial/outlook payloads must not wipe a painted register.
      if (Array.isArray(payload.cheques)) {
        const nextFp = chequeRowsFingerprint(payload.cheques);
        if (nextFp !== rowsFpRef.current) {
          rowsFpRef.current = nextFp;
          setRows(payload.cheques);
        }
        setReady(true);
      } else if (!readyRef.current && Array.isArray(lastChequesSnapshot?.cheques)) {
        rowsFpRef.current = chequeRowsFingerprint(lastChequesSnapshot.cheques);
        setRows(lastChequesSnapshot.cheques);
        setReady(true);
      }

      if (Array.isArray(payload.awaitingReceipt)) {
        const nextFp = chequeRowsFingerprint(payload.awaitingReceipt);
        if (nextFp !== awaitingFpRef.current) {
          awaitingFpRef.current = nextFp;
          setAwaitingReceipt(payload.awaitingReceipt);
        }
      }
      if (payload.summary) {
        const nextFp = summaryFingerprint(payload.summary);
        if (nextFp !== summaryFpRef.current) {
          summaryFpRef.current = nextFp;
          setSummary(payload.summary);
        }
      }
      if (payload.bounceReasons?.length) setBounceReasons(payload.bounceReasons);
      if (Array.isArray(payload.alerts)) setAlerts(payload.alerts);
      if (payload.leaseOptions?.length) setLeaseOptions(payload.leaseOptions);
    });

    const next: ChequesPayload = { ...(lastChequesSnapshot ?? {}) };
    if (Array.isArray(payload.cheques)) next.cheques = payload.cheques;
    if (Array.isArray(payload.awaitingReceipt)) next.awaitingReceipt = payload.awaitingReceipt;
    if (payload.summary) next.summary = payload.summary;
    if (payload.bounceReasons?.length) next.bounceReasons = payload.bounceReasons;
    if (Array.isArray(payload.alerts)) next.alerts = payload.alerts;
    if (payload.leaseOptions?.length) next.leaseOptions = payload.leaseOptions;
    lastChequesSnapshot = next;
  }

  function refreshChequesQuietly() {
    // Keep cache + painted rows; only force a network round-trip.
    setReloadKey((key) => key + 1);
  }

  useEffect(() => {
    if (!active || listsEpoch <= 0) return;
    const cached = readChequesSeed();
    if (cached) applyPayload(cached, { soft: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hub epoch only; avoid refetch loops
  }, [active, listsEpoch]);

  useEffect(() => {
    if (!active) return;

    const cached = readChequesSeed();
    if (cached) applyPayload(cached);

    const controller = new AbortController();
    const hadPaint = readyRef.current || Boolean(cached?.cheques);
    const forceNetwork = reloadKey > 0;
    void (async () => {
      try {
        const payload = await fetchAccountingJson<ChequesPayload>('/api/owner/accounting/cheques', {
          // Keep showing painted data; only hit network when forced or cache is stale.
          preferCache:
            !forceNetwork &&
            (hadPaint || isAccountingCacheFresh('/api/owner/accounting/cheques')),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        applyPayload(payload, { soft: hadPaint });
        setFailed(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        // Keep last good rows — never fall back to the loading placeholder after first paint.
        if (!hadPaint) setFailed(true);
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when tab opens or action finishes
  }, [active, reloadKey]);

  const today = new Date().toISOString().slice(0, 10);

  const visible = useMemo(() => {
    const list = [...rows].sort((a, b) => b.dueOn.localeCompare(a.dueOn) || a.chequeNumber.localeCompare(b.chequeNumber));
    return list.filter((row) => {
      const status = normalizeStatus(row.reviewStatus);
      if (filter === 'past') return row.dueOn < today;
      if (filter === 'upcoming') {
        return (
          row.dueOn >= today &&
          status !== 'cleared' &&
          status !== 'cancelled' &&
          status !== 'on_hold'
        );
      }
      if (filter === 'on_hold') return status === 'on_hold';
      if (filter === 'all') return true;
      return status === filter;
    });
  }, [rows, filter, today]);

  const filters: Array<[Filter, string]> = [
    ['all', ar ? 'الكل' : 'All'],
    ['in_hand', ar ? 'في اليد' : 'In hand'],
    ['on_hold', ar ? 'موقوف مؤقتاً' : 'On hold'],
    ['under_collection', ar ? 'برسم التحصيل' : 'Under collection'],
    ['cleared', ar ? 'محصّل' : 'Cleared'],
    ['bounced', ar ? 'مرتجع' : 'Bounced'],
    ['cancelled', ar ? 'ملغى' : 'Cancelled'],
    ['past', ar ? 'سابقة' : 'Past'],
    ['upcoming', ar ? 'لاحقة' : 'Upcoming'],
  ];

  function bounceLabelOf(code: string | null | undefined) {
    if (!code) return null;
    const hit = bounceReasons.find((item) => item.code === code);
    if (!hit) return code;
    return ar ? hit.labelAr : hit.labelEn;
  }

  function chequeTrustRows(
    row: ChequeRow,
    action: ActionDef,
    extra?: {
      dueOn?: string;
      bounceReason?: string;
      notes?: string;
      holdUntil?: string;
      replacementChequeNumber?: string;
      collectAmountMinor?: string;
      bankChargeMinor?: string;
      nextFollowUpOn?: string;
      documentNumber?: string;
    },
  ) {
    const bounceLabel = bounceLabelOf(extra?.bounceReason);
    return [
      {
        label: ar ? 'الرقم المتسلسل' : 'Sequential number',
        value: row.journalReference || nextChequeReference || (ar ? 'يُصدر عند الحفظ' : 'Issued on save'),
      },
      {
        label: ar ? 'رقم القيد اليدوي' : 'Manual number',
        value: extra?.documentNumber || row.documentNumber || row.chequeNumber,
      },
      { label: ar ? 'رقم الشيك' : 'Cheque #', value: row.chequeNumber },
      {
        label: ar ? 'المستأجر' : 'Tenant',
        value: row.tenantName || '—',
      },
      {
        label: ar ? 'المبلغ' : 'Amount',
        value: formatMoney(row.amountMinor, row.currency || 'OMR', locale),
      },
      { label: ar ? 'الاستحقاق' : 'Due', value: extra?.dueOn || row.dueOn },
      {
        label: ar ? 'الحالة الحالية' : 'Current status',
        value: accountingChequeStatusLabel(normalizeStatus(row.reviewStatus), locale),
      },
      {
        label: ar ? 'العملية' : 'Operation',
        value: ar ? action.ar : action.en,
      },
      ...(bounceLabel
        ? [{ label: ar ? 'سبب الارتجاع' : 'Bounce reason', value: bounceLabel }]
        : []),
      ...(extra?.collectAmountMinor
        ? [
            {
              label: ar ? 'المبلغ المحصّل' : 'Collected amount',
              value: formatMoney(extra.collectAmountMinor, row.currency || 'OMR', locale),
            },
          ]
        : []),
      ...(extra?.bankChargeMinor
        ? [
            {
              label: ar ? 'رسوم البنك' : 'Bank fee',
              value: formatMoney(extra.bankChargeMinor, row.currency || 'OMR', locale),
            },
          ]
        : []),
      ...(extra?.nextFollowUpOn
        ? [{ label: ar ? 'متابعة في' : 'Follow up on', value: extra.nextFollowUpOn }]
        : []),
      ...(extra?.holdUntil
        ? [{ label: ar ? 'إيقاف حتى' : 'Hold until', value: extra.holdUntil }]
        : []),
      ...(extra?.replacementChequeNumber
        ? [
            {
              label: ar ? 'الشيك البديل' : 'Replacement cheque',
              value: extra.replacementChequeNumber,
            },
          ]
        : []),
      ...(extra?.notes
        ? [{ label: ar ? 'ملاحظات' : 'Notes', value: extra.notes }]
        : []),
    ];
  }

  async function runOperation(
    row: ChequeRow,
    action: ActionDef,
    extra?: {
      dueOn?: string;
      bounceReason?: string;
      notes?: string;
      holdUntil?: string;
      replacementChequeNumber?: string;
      replacementBankName?: string;
      replacementDueOn?: string;
      replacementAmountMinor?: string;
      collectAmountMinor?: string;
      bankChargeMinor?: string;
      nextFollowUpOn?: string;
      documentNumber?: string;
      debitAccountId?: string;
      creditAccountId?: string;
      attachments?: NoteAttachmentInput[];
    },
  ) {
    if (!isUuid(row.id)) {
      setNotice(
        ar
          ? 'هذا القسط غير مسجّل كشيك بعد — حدّث الصفحة أو اربط رقم الشيك بالعقد.'
          : 'This installment is not registered as a cheque yet — refresh or link a cheque number.',
      );
      return;
    }
    const ok = await trust.ask({
      title: ar ? action.ar : action.en,
      subtitle: ar
        ? `شيك ${row.chequeNumber} — راجع التفاصيل قبل الترحيل`
        : `Cheque ${row.chequeNumber} — review before posting`,
      rows: chequeTrustRows(row, action, extra),
      impact:
        action.operation === 'undo'
          ? ar
            ? 'سيُعكس آخر قيد مسجّل لهذا الشيك وتُعاد الحالة السابقة فقط.'
            : 'Only the last journal for this cheque will be reversed and the previous status restored.'
          : action.operation === 'postpone' || action.operation === 'follow_up'
            ? ar
              ? 'يُحدَّث السجل والمتابعة فقط؛ بدون قيد نقدي جديد إن لم يُحصّل مبلغ.'
              : 'Only the register / follow-up is updated; no cash journal unless an amount is collected.'
            : ar
              ? 'ستُنشأ عملية في سجل الشيكات مع قيد يومية متوازن عبر الحسابات الوسيطة.'
              : 'A cheque-register operation will be logged with a balanced journal through control accounts.',
      tone: action.operation === 'bounce' || action.operation === 'cancel' || action.operation === 'undo'
        ? 'danger'
        : action.operation === 'collect' || action.operation === 'partial_collect'
          ? 'success'
          : 'default',
      confirmLabel: ar ? 'تأكيد العملية' : 'Confirm operation',
    });
    if (!ok) return;

    setBusyId(row.id);
    setNotice(null);
    try {
      await browserNextMutation('/api/owner/accounting/cheques', {
        method: 'POST',
        body: JSON.stringify({
          id: row.id,
          operation: action.operation,
          ...(extra?.dueOn ? { dueOn: extra.dueOn } : {}),
          ...(extra?.bounceReason ? { bounceReason: extra.bounceReason } : {}),
          ...(extra?.notes ? { notes: extra.notes } : {}),
          ...(extra?.holdUntil ? { holdUntil: extra.holdUntil } : {}),
          ...(extra?.replacementChequeNumber
            ? { replacementChequeNumber: extra.replacementChequeNumber }
            : {}),
          ...(extra?.replacementBankName
            ? { replacementBankName: extra.replacementBankName }
            : {}),
          ...(extra?.replacementDueOn ? { replacementDueOn: extra.replacementDueOn } : {}),
          ...(extra?.replacementAmountMinor
            ? { replacementAmountMinor: extra.replacementAmountMinor }
            : {}),
          ...(extra?.collectAmountMinor
            ? { collectAmountMinor: extra.collectAmountMinor }
            : {}),
          ...(extra?.bankChargeMinor ? { bankChargeMinor: extra.bankChargeMinor } : {}),
          ...(extra?.nextFollowUpOn ? { nextFollowUpOn: extra.nextFollowUpOn } : {}),
          ...(extra?.attachments?.length ? { attachments: extra.attachments } : {}),
          ...(extra?.documentNumber ? { documentNumber: extra.documentNumber } : {}),
          ...(extra?.debitAccountId ? { debitAccountId: extra.debitAccountId } : {}),
          ...(extra?.creditAccountId ? { creditAccountId: extra.creditAccountId } : {}),
        }),
      });
      refreshChequesQuietly();
      setDialog(null);
      setNotice(
        ar
          ? `تم تسجيل عملية الشيك ${row.chequeNumber}. التراجع يعكس آخر خطوة فقط.`
          : `Cheque ${row.chequeNumber} updated. Undo reverses the last step only.`,
      );
    } catch {
      setNotice(
        ar
          ? 'تعذر تنفيذ العملية — تحقق من الحالة الحالية للشيك.'
          : 'Could not run operation — check the cheque’s current status.',
      );
    } finally {
      setBusyId(null);
    }
  }

  function startAction(row: ChequeRow, action: ActionDef) {
    if (action.needs === 'dueOn') {
      setDialogDueOn(row.dueOn);
      setDialogNotes('');
      setDialogFiles([]);
      setDialogDocumentNumber(row.documentNumber || row.chequeNumber);
      setDialog({ row, action });
      return;
    }
    if (action.needs === 'bounce') {
      setDialogBounce('insufficient_funds');
      setDialogBankCharge('');
      setDialogFollowUpOn('');
      setDialogNotes('');
      setDialogFiles([]);
      setDialogDocumentNumber(row.documentNumber || row.chequeNumber);
      setDialog({ row, action });
      return;
    }
    if (action.needs === 'hold') {
      setDialogHoldUntil(row.dueOn);
      setDialogNotes('');
      setDialogFiles([]);
      setDialogDocumentNumber(row.documentNumber || row.chequeNumber);
      setDialog({ row, action });
      return;
    }
    if (action.needs === 'replace') {
      setDialogReplaceNumber('');
      setDialogReplaceBank(row.bankName);
      setDialogReplaceDueOn(row.dueOn);
      setDialogReplaceAmount(minorToOmrInput(row.amountMinor));
      setDialogNotes('');
      setDialogFiles([]);
      setDialogDocumentNumber(row.documentNumber || row.chequeNumber);
      setDialog({ row, action });
      return;
    }
    if (action.needs === 'partial') {
      const collected = BigInt(row.collectedMinor || '0');
      const remaining = BigInt(row.amountMinor) - collected;
      setDialogCollectAmount(remaining > 0n ? minorToOmrInput(remaining.toString()) : '');
      setDialogFollowUpOn('');
      setDialogNotes('');
      setDialogFiles([]);
      setDialogDocumentNumber(row.documentNumber || row.chequeNumber);
      setDialog({ row, action });
      return;
    }
    if (action.needs === 'follow_up') {
      setDialogFollowUpOn('');
      setDialogNotes('');
      setDialogFiles([]);
      setDialogDocumentNumber(row.documentNumber || row.chequeNumber);
      setDialog({ row, action });
      return;
    }
    if (
      action.operation === 'receive' ||
      action.operation === 'deposit' ||
      action.operation === 'collect'
    ) {
      const debitCode =
        action.operation === 'deposit' ? '1150' : action.operation === 'collect' ? '1100' : '1140';
      const creditCode =
        action.operation === 'deposit' ? '1140' : action.operation === 'collect' ? '1150' : '1200';
      setDialogDebitAccountId(accountIdByCode(accounts, debitCode));
      setDialogCreditAccountId(accountIdByCode(accounts, creditCode));
      setDialogNotes('');
      setDialogFiles([]);
      setDialogDocumentNumber(row.documentNumber || row.chequeNumber);
      setDialog({ row, action });
      return;
    }
    void runOperation(row, action, {
      documentNumber: row.documentNumber || row.chequeNumber,
    });
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function depositSelectedBatch() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const ok = await trust.ask({
      title: ar ? 'إيداع دفعة شيكات' : 'Deposit cheque batch',
      subtitle: ar ? 'راجع عدد الشيكات قبل ترحيل الإيداع' : 'Confirm the cheque count before posting',
      rows: [
        {
          label: ar ? 'عدد الشيكات' : 'Cheques',
          value: String(ids.length),
        },
      ],
      impact: ar
        ? 'ستُنشأ عملية إيداع واحدة وتربط الشيكات المختارة بقيد إيداع لكل شيك.'
        : 'One deposit batch will be created and each selected cheque will be deposited.',
      confirmLabel: ar ? 'تأكيد الإيداع' : 'Confirm deposit',
    });
    if (!ok) return;
    setBusy(true);
    setNotice(null);
    try {
      const result = await browserNextMutation<{ reference?: string }>('/api/owner/accounting/cheques', {
        method: 'POST',
        body: JSON.stringify({ depositBatch: { chequeIds: ids } }),
      });
      setSelectedIds(new Set());
      refreshChequesQuietly();
      setNotice(
        ar
          ? `تم إيداع الدفعة ${result.reference ?? ''}`.trim()
          : `Deposit batch ${result.reference ?? ''} submitted`.trim(),
      );
    } catch {
      setNotice(ar ? 'تعذر إيداع الدفعة' : 'Could not deposit the batch');
    } finally {
      setBusy(false);
    }
  }

  const currency = summary?.currency || 'OMR';
  const copy = accountingHubCopy(locale);
  const workspaceStats: AccountingWorkspaceStat[] = [
    {
      key: 'all',
      label: ar ? 'الشيكات' : 'Cheques',
      value: ready ? String(rows.length) : '—',
      active: filter === 'all',
      onClick: () => setFilter('all'),
    },
    {
      key: 'cleared',
      label: ar ? 'محصّلة' : 'Cleared',
      value: ready ? String(summary?.paidCount ?? 0) : '—',
      ...(summary
        ? { title: formatMoney(summary.paidMinor ?? '0', currency, locale) }
        : {}),
      active: filter === 'cleared',
      onClick: () => setFilter('cleared'),
    },
    {
      key: 'upcoming',
      label: ar ? 'لاحقة' : 'Upcoming',
      value: ready ? String(summary?.upcomingCount ?? 0) : '—',
      ...(summary ? { title: formatMoney(summary.expectedMinor, currency, locale) } : {}),
      active: filter === 'upcoming',
      onClick: () => setFilter('upcoming'),
    },
    {
      key: 'arrears',
      label: ar ? 'متأخرات' : 'Arrears',
      value: ready ? String(summary?.overdueCount ?? 0) : '—',
      ...(summary ? { title: formatMoney(summary.arrearsMinor, currency, locale) } : {}),
      active: filter === 'past',
      onClick: () => setFilter('past'),
    },
    ...alerts.slice(0, 2).map(
      (alert): AccountingWorkspaceStat => ({
        key: alert.id,
        label: (ar ? alert.labelAr : alert.labelEn).replace(/^شيكات\s*/, ''),
        value: String(alert.count),
        title: formatMoney(alert.amountMinor, currency, locale),
        onClick: () => {
          if (alert.code === 'bounced_open') setFilter('bounced');
          else if (alert.code === 'on_hold') setFilter('on_hold');
          else if (alert.code === 'awaiting_bank') setFilter('under_collection');
          else if (alert.code === 'overdue_deposit' || alert.code === 'due_today') setFilter('in_hand');
          else setFilter('upcoming');
        },
      }),
    ),
  ];

  return (
    <div className="cheque-lifecycle cheque-cms">
      {trust.gate}
      <AccountingWorkspace
        title={copy.chequesTitle}
        hint={copy.chequesHint}
        stats={workspaceStats}
        actions={
          <>
            <ListReportButton
              locale={locale}
              title={ar ? 'تقرير الشيكات' : 'Cheques report'}
              subtitle={ar ? 'الشيكات الظاهرة في التصفية الحالية' : 'Cheques in the current filter'}
              columns={
                ar
                  ? ['رقم الشيك', 'المستأجر', 'العقار', 'الاستحقاق', 'المبلغ', 'الحالة']
                  : ['Cheque', 'Tenant', 'Property', 'Due', 'Amount', 'Status']
              }
              rows={visible.map((row) => [
                row.chequeNumber,
                row.tenantName || '—',
                [row.propertyName, row.unitCode].filter(Boolean).join(' · ') || '—',
                row.dueOn,
                formatMoney(row.amountMinor, row.currency, locale),
                accountingChequeStatusLabel(row.reviewStatus, locale),
              ])}
            />
            {canManage ? (
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={() => {
                  setManualDocumentNumber(manualNumber);
                  setManualAddOpen(true);
                }}
              >
                {ar ? '＋ إضافة شيك' : '+ Add cheque'}
              </button>
            ) : null}
          </>
        }
        beforeSection={
          <>
            {awaitingReceipt.length ? (
              <section className="cheque-awaiting-receipt cheque-cms__awaiting" aria-label={ar ? 'بانتظار اعتماد الاستلام' : 'Awaiting receipt'}>
                <p className="notice notice--info" role="status">
                  {ar
                    ? `${awaitingReceipt.length} شيكاً رفعها المستأجر — طابق الصورة مع الأصل ثم اعتمد الاستلام لتظهر في الشيكات واجبة السداد.`
                    : `${awaitingReceipt.length} cheque(s) uploaded by the tenant — match the photo to the original, then confirm receipt so they appear as due for payment.`}
                </p>
                <div className="accounting-hub__table-wrap">
                  <table className="accounting-hub__table">
                    <thead>
                      <tr>
                        <th>{ar ? 'النوع' : 'Type'}</th>
                        <th>{ar ? 'الرقم المتسلسل' : 'Serial'}</th>
                        <th>{ar ? 'رقم القيد اليدوي' : 'Manual number'}</th>
                        <th>{ar ? 'المستأجر' : 'Tenant'}</th>
                        <th>{ar ? 'الاستحقاق' : 'Due'}</th>
                        <th className="num">{ar ? 'المبلغ' : 'Amount'}</th>
                        <th>{ar ? 'إجراء' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {awaitingReceipt.map((row) => (
                        <tr key={row.id}>
                          <td>{kindLabel(row.purpose || row.kind, ar)}</td>
                          <td dir="ltr">{row.journalReference || '—'}</td>
                          <td>
                            <strong>{row.documentNumber || row.chequeNumber}</strong>
                            {row.bankName && row.bankName !== '—' ? (
                              <div className="accounting-hub__muted--soft">{row.bankName}</div>
                            ) : null}
                          </td>
                          <td>
                            {row.tenantName || '—'}
                            {row.propertyName || row.unitCode ? (
                              <div className="accounting-hub__muted--soft">
                                {[row.propertyName, row.unitCode].filter(Boolean).join(' · ')}
                              </div>
                            ) : null}
                          </td>
                          <td>{row.dueOn}</td>
                          <td className="num">{formatMoney(row.amountMinor, row.currency || currency, locale)}</td>
                          <td>
                            {canManage && isUuid(row.id) ? (
                              <button
                                type="button"
                                className="button button--primary button--small"
                                disabled={busy}
                                onClick={() => {
                                  void runOperation(row, {
                                    operation: 'receive',
                                    ar: 'اعتماد الاستلام',
                                    en: 'Confirm receipt',
                                    primary: true,
                                  });
                                }}
                              >
                                {ar ? 'مطابقة واعتماد' : 'Match & approve'}
                              </button>
                            ) : (
                              <span className="accounting-hub__muted--soft">
                                {ar ? 'بانتظار المحاسب' : 'Awaiting accountant'}
                              </span>
                            )}
                            {row.reservationId ? (
                              <a
                                className="button button--quiet button--small"
                                href={`/${locale}/owner/bookings/${row.reservationId}`}
                              >
                                {ar ? 'الحجز' : 'Booking'}
                              </a>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
          {canManage && selectedIds.size ? (
            <div className="cheque-cms-batch">
              <span>
                {ar
                  ? `${selectedIds.size} شيك محدّد للإيداع`
                  : `${selectedIds.size} cheque(s) selected for deposit`}
              </span>
              <button
                type="button"
                className="button button--primary"
                disabled={busy}
                onClick={() => void depositSelectedBatch()}
              >
                {ar ? 'إيداع كدفعة بنكية' : 'Deposit as bank batch'}
              </button>
              <button
                type="button"
                className="button button--quiet"
                onClick={() => setSelectedIds(new Set())}
              >
                {ar ? 'مسح التحديد' : 'Clear selection'}
              </button>
            </div>
          ) : null}
          </>
        }
        {...(canManage
          ? {
              afterSection: (
                <>
                  <AccountingWorkspaceSection
                    title={ar ? 'مزامنة من العقود' : 'Sync from contracts'}
                    hint={
                      ar
                        ? 'يجلب شيكات العقود النشطة وملحقات التجديد الموقّعة والجداول الناقصة إلى السجل.'
                        : 'Pulls cheques from active leases, signed renewals, and missing schedule rows into the register.'
                    }
                  >
                    <button
                      type="button"
                      className="button button--primary"
                      disabled={busy}
                      onClick={() => {
                        void (async () => {
                          const ok = await trust.ask({
                            title: ar ? 'مزامنة الشيكات من العقود' : 'Sync cheques from contracts',
                            subtitle: ar
                              ? 'ستُضاف الشيكات الناقصة فقط دون تعديل الموجود'
                              : 'Only missing cheques are added; existing rows stay untouched',
                            rows: [],
                            impact: ar
                              ? 'يشمل العقود الجديدة والتجديد المعلّق للصيانة المحاسبية.'
                              : 'Includes new leases and pending renewals for accounting follow-up.',
                            confirmLabel: ar ? 'مزامنة الآن' : 'Sync now',
                          });
                          if (!ok) return;
                          setBusy(true);
                          setNotice(null);
                          try {
                            const result = await browserNextMutation<{ inserted?: number }>(
                              '/api/owner/accounting/cheques',
                              {
                                method: 'POST',
                                body: JSON.stringify({ syncFromContracts: true }),
                              },
                            );
                            setNotice(
                              ar
                                ? `تمت المزامنة — أُضيف ${result.inserted ?? 0} شيكاً.`
                                : `Synced — added ${result.inserted ?? 0} cheque(s).`,
                            );
                            refreshChequesQuietly();
                          } catch {
                            setNotice(ar ? 'تعذّرت المزامنة' : 'Sync failed');
                          } finally {
                            setBusy(false);
                          }
                        })();
                      }}
                    >
                      {ar ? 'مزامنة من العقود والتجديد' : 'Sync from contracts & renewals'}
                    </button>
                  </AccountingWorkspaceSection>
                  <AccountingWorkspaceSection
                    title={ar ? 'استيراد شيكات (CSV)' : 'Import cheques (CSV)'}
                    hint={
                      ar
                        ? 'الأعمدة: رقم الشيك، البنك، المبلغ، تاريخ الاستحقاق (YYYY-MM-DD)، معرّف العقد (اختياري).'
                        : 'Columns: cheque number, bank, amount, due date (YYYY-MM-DD), lease id (optional).'
                    }
                  >
                    <form
                      className="accounting-hub__form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!csv.trim()) return;
                        void (async () => {
                          const ok = await trust.ask({
                            title: ar ? 'استيراد شيكات CSV' : 'Import cheques CSV',
                            subtitle: ar
                              ? 'راجع أن الملف يحتوي أرقام شيكات وتواريخ صحيحة قبل الترحيل'
                              : 'Confirm the file has valid cheque numbers and dates before posting',
                            rows: [
                              {
                                label: ar ? 'عدد الأسطر التقريبي' : 'Approx. lines',
                                value: String(csv.trim().split(/\r?\n/).filter(Boolean).length),
                              },
                            ],
                            impact: ar
                              ? 'ستُضاف الشيكات الجديدة بحالة «في اليد» دون تحصيل نقدي.'
                              : 'New cheques will be added as in-hand with no cash collection.',
                            confirmLabel: ar ? 'تأكيد الاستيراد' : 'Confirm import',
                          });
                          if (!ok) return;
                          setBusy(true);
                          setNotice(null);
                          try {
                            const result = await browserNextMutation<{
                              imported?: number;
                              skipped?: number;
                            }>('/api/owner/accounting/cheques', {
                              method: 'POST',
                              body: JSON.stringify({ csv }),
                            });
                            setCsv('');
                            setNotice(
                              ar
                                ? `تم استيراد ${result.imported ?? 0} شيك، وتخطّي ${result.skipped ?? 0}.`
                                : `Imported ${result.imported ?? 0}, skipped ${result.skipped ?? 0}.`,
                            );
                            refreshChequesQuietly();
                          } catch {
                            setNotice(
                              ar
                                ? 'فشل الاستيراد — تحقق من الأعمدة ومعرّف العقد.'
                                : 'Import failed.',
                            );
                          } finally {
                            setBusy(false);
                          }
                        })();
                      }}
                    >
                      <textarea
                        rows={5}
                        value={csv}
                        onChange={(event) => setCsv(event.target.value)}
                        placeholder="chequeNumber,bankName,amount,dueOn,leaseId"
                      />
                      <button
                        className="button button--primary"
                        type="submit"
                        disabled={busy || !csv.trim()}
                      >
                        {ar ? 'استيراد' : 'Import'}
                      </button>
                    </form>
                  </AccountingWorkspaceSection>
                </>
              ),
            }
          : {})}
      >
        <div className="cheque-cms__status-rail" role="tablist" aria-label={ar ? 'حالة الشيك' : 'Cheque status'}>
          {filters.map(([id, label]) => {
            const count =
              id === 'all'
                ? rows.length
                : rows.filter((row) => {
                    const status = normalizeStatus(row.reviewStatus);
                    if (id === 'past') return row.dueOn < today;
                    if (id === 'upcoming')
                      return row.dueOn >= today && status !== 'cleared' && status !== 'cancelled';
                    return status === id;
                  }).length;
            return (
              <button
                key={id}
                type="button"
                className={`cheque-cms__status-chip${filter === id ? ' is-active' : ''}`}
                aria-selected={filter === id}
                onClick={() => setFilter(id)}
              >
                <span>{label}</span>
                <em>{count}</em>
              </button>
            );
          })}
        </div>

        {filter !== 'all' ? (
          <div className="cheque-cms__filter-bar">
            <span className="ops-result-count">
              {visible.length} {ar ? 'نتيجة' : 'results'}
              {ready ? ` / ${rows.length}` : ''}
            </span>
            <button
              type="button"
              className="button button--quiet button--sm"
              onClick={() => setFilter('all')}
            >
              {ar ? 'مسح التصفية' : 'Clear filters'}
            </button>
          </div>
        ) : null}

        {failed ? (
          <p className="accounting-hub__error">
            {ar ? 'تعذر تحميل الشيكات' : 'Could not load cheques'}
          </p>
        ) : null}
        {notice ? <p className="cheque-cms__notice">{notice}</p> : null}

        <div className="accounting-hub__table-wrap">
          <table className="accounting-hub__table accounting-hub__table--interactive">
            <thead>
              <tr>
                <th>{ar ? 'النوع' : 'Kind'}</th>
                <th>{ar ? 'الحالة' : 'Status'}</th>
                <th>{ar ? 'الرقم المتسلسل' : 'Serial'}</th>
                <th>{ar ? 'رقم القيد اليدوي' : 'Manual number'}</th>
                <th>{ar ? 'العنوان' : 'Title'}</th>
                <th>{ar ? 'الطرف / العقار' : 'Party / property'}</th>
                <th>{ar ? 'ملاحظة' : 'Note'}</th>
                <th className="num">{ar ? 'المبلغ' : 'Amount'}</th>
                <th>{ar ? 'إجراءات' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {!ready ? (
                <tr>
                  <td colSpan={10}>{ar ? 'جاري التحميل…' : 'Loading…'}</td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={10}>
                    {ar
                      ? 'لا شيكات مطابقة — غيّر التصفية أو أضف شيكاً يدوياً.'
                      : 'No matching cheques — change the filter or add a cheque manually.'}
                  </td>
                </tr>
              ) : (
                visible.map((row) => {
                  const paid = row.paidMinor ?? '0';
                  const status = normalizeStatus(row.reviewStatus);
                  const actions = actionsFor(status);
                  const primary = actions.filter((action) => action.primary);
                  const more = actions.filter((action) => !action.primary);
                  const monthYear = dueMonthYear(row.dueOn, ar);
                  const party = [row.tenantName, row.ownerName, row.propertyName, row.unitCode]
                    .filter((part) => part && part !== '—')
                    .join(' · ');
                  const note = [
                    row.dueOn ? `${ar ? 'استحقاق' : 'Due'} ${row.dueOn}` : null,
                    row.receivedOn ? `${ar ? 'استلام' : 'Rcv'} ${row.receivedOn}` : null,
                    row.depositedOn ? `${ar ? 'إيداع' : 'Dep'} ${row.depositedOn}` : null,
                    row.clearedOn ? `${ar ? 'تحصيل' : 'Clr'} ${row.clearedOn}` : null,
                    bounceLabelOf(row.bounceReason),
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  const title = [
                    row.bankName && row.bankName !== '—' ? row.bankName : null,
                    monthYear.label,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <tr
                      key={row.id}
                      data-kind={row.kind || 'cheque'}
                      data-status={status}
                      className={`is-status-${status}`}
                    >
                      <td>
                        <span
                          className={`accounting-hub__chip accounting-hub__chip--${row.kind || 'cheque'}`}
                        >
                          <i aria-hidden="true" />
                          {kindLabel(row.kind, ar)}
                        </span>
                      </td>
                      <td>
                        <span className={`cheque-lifecycle__status cheque-lifecycle__status--${status}`}>
                          {accountingChequeStatusLabel(status, locale)}
                        </span>
                      </td>
                      <td dir="ltr">{row.journalReference || '—'}</td>
                      <td>{row.documentNumber || row.chequeNumber}</td>
                      <td>{title || '—'}</td>
                      <td>{party || '—'}</td>
                      <td>{note || '—'}</td>
                      <td className="num">
                        {formatMoney(row.amountMinor, row.currency || 'OMR', locale)}
                      </td>
                      <td>
                        <AccountingRowMenu locale={locale}>
                          {canManage && status === 'in_hand' && isUuid(row.id) ? (
                            <label className="accounting-hub__check">
                              <input
                                type="checkbox"
                                checked={selectedIds.has(row.id)}
                                onChange={() => toggleSelected(row.id)}
                              />
                              <span>{ar ? 'تحديد للإيداع' : 'Select for deposit'}</span>
                            </label>
                          ) : null}
                          {canManage
                            ? primary.map((action) => (
                                <button
                                  key={action.operation}
                                  type="button"
                                  role="menuitem"
                                  className="accounting-act accounting-act--print"
                                  disabled={busyId === row.id}
                                  onClick={() => startAction(row, action)}
                                >
                                  {ar ? action.ar : action.en}
                                </button>
                              ))
                            : null}
                          {canManage
                            ? more.map((action) => (
                                <button
                                  key={action.operation}
                                  type="button"
                                  role="menuitem"
                                  className="accounting-act"
                                  disabled={busyId === row.id}
                                  onClick={() => startAction(row, action)}
                                >
                                  {ar ? action.ar : action.en}
                                </button>
                              ))
                            : null}
                          {row.leaseId && row.lineKey ? (
                            <RentDocLinks
                              portal="owner"
                              leaseId={row.leaseId}
                              lineKey={row.lineKey}
                              paidMinor={paid}
                              outstandingMinor={outstandingMinorOf(row.amountMinor, paid)}
                              ar={ar}
                            />
                          ) : null}
                          {isUuid(row.id) ? (
                            <CollectionEventLogButton
                              locale={locale}
                              kind="cheque"
                              id={row.id}
                              title={row.chequeNumber}
                            />
                          ) : null}
                          <AccountingFollowTask
                            locale={locale}
                            kind="cheque"
                            sourceId={row.id}
                            title={`${row.chequeNumber} · ${row.tenantName || row.propertyName || ''}`.trim()}
                            detail={[row.propertyName, row.unitCode, row.bankName]
                              .filter(Boolean)
                              .join(' · ')}
                            dueOn={row.dueOn}
                            status={row.lineStatus || status}
                          />
                        </AccountingRowMenu>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </AccountingWorkspace>

      {manualAddOpen ? (
        <div
          className="cheque-lifecycle__dialog"
          role="dialog"
          aria-modal="true"
          aria-label={ar ? 'إضافة شيك يدوياً' : 'Add cheque manually'}
        >
          <div className="cheque-lifecycle__dialog-card cheque-cms__manual-modal accounting-doc-modal">
            <div className="cheque-cms__manual-head accounting-hub__modal-head">
              <div>
                <h3>{ar ? 'إضافة شيك يدوياً' : 'Add cheque manually'}</h3>
              </div>
              <button
                type="button"
                className="button button--quiet"
                onClick={() => setManualAddOpen(false)}
              >
                {ar ? 'إغلاق' : 'Close'}
              </button>
            </div>
            <form
              className="accounting-hub__form accounting-hub__form--modal"
              onSubmit={(event) => {
                event.preventDefault();
                const amountMinor = omrInputToMinor(manualAmount);
                if (
                  !manualLeaseId ||
                  !manualNumber.trim() ||
                  !/^[1-9]\d*$/.test(amountMinor) ||
                  !/^\d{4}-\d{2}-\d{2}$/.test(manualDueOn)
                ) {
                  return;
                }
                if (
                  manualReceived &&
                  !receiptVoucherReady({
                    debitAccountId: manualDebitAccountId,
                    creditAccountId: manualCreditAccountId,
                    occurredOn: manualDueOn,
                  })
                ) {
                  setNotice(
                    ar
                      ? 'اختر حساباً مديناً وحساباً دائناً مختلفين لقيد استلام الشيك.'
                      : 'Pick different debit and credit accounts for the cheque receipt.',
                  );
                  return;
                }
                void (async () => {
                  const lease = leaseOptions.find((row) => row.id === manualLeaseId);
                  const ok = await trust.ask({
                    title: ar ? 'إضافة شيك يدوي' : 'Add manual cheque',
                    subtitle: lease?.label || manualLeaseId,
                    rows: [
                      {
                        label: ar ? 'الرقم المتسلسل' : 'Sequential number',
                        value:
                          nextChequeReference ||
                          (ar ? 'يُصدر عند ترحيل قيد الاستلام' : 'Issued when the receipt journal posts'),
                      },
                      {
                        label: ar ? 'رقم القيد اليدوي' : 'Manual number',
                        value: (manualDocumentNumber || manualNumber).trim() || '—',
                      },
                      {
                        label: ar ? 'رقم الشيك' : 'Cheque #',
                        value: manualNumber.trim(),
                      },
                      {
                        label: ar ? 'المبلغ' : 'Amount',
                        value: formatMoney(amountMinor, lease?.currency || 'OMR', locale),
                      },
                      { label: ar ? 'الاستحقاق' : 'Due', value: manualDueOn },
                      ...(manualReceived
                        ? [
                            {
                              label: ar ? 'مدين' : 'Debit',
                              value: voucherAccountName(accounts, manualDebitAccountId, ar),
                            },
                            {
                              label: ar ? 'دائن' : 'Credit',
                              value: voucherAccountName(accounts, manualCreditAccountId, ar),
                            },
                          ]
                        : []),
                    ],
                    impact: ar
                      ? manualReceived
                        ? 'يُضاف الشيك ويُرحَّل قيد استلام متوازن بالحسابين المختارين.'
                        : 'يُضاف إلى سجل الشيكات ويرتبط بالعقد المختار. القيد يُرحَّل عند الاستلام.'
                      : manualReceived
                        ? 'The cheque is added and a balanced receipt journal posts to the selected accounts.'
                        : 'Added to the cheque register and linked to the selected lease. The journal posts on receipt.',
                    confirmLabel: ar ? 'تأكيد الإضافة' : 'Confirm add',
                  });
                  if (!ok) return;
                  setBusy(true);
                  setNotice(null);
                  try {
                    const attachments = manualFiles.length
                      ? await filesToNoteAttachments(manualFiles)
                      : [];
                    await browserNextMutation('/api/owner/accounting/cheques', {
                      method: 'POST',
                      body: JSON.stringify({
                        manual: {
                          leaseId: manualLeaseId,
                          chequeNumber: manualNumber.trim(),
                          bankName: manualBank.trim() || '—',
                          amountMinor,
                          dueOn: manualDueOn,
                          purpose: manualPurpose,
                          received: manualReceived,
                          ...(manualNotes.trim() ? { notes: manualNotes.trim() } : {}),
                          documentNumber:
                            manualDocumentNumber.trim() || manualNumber.trim(),
                          ...(manualReceived
                            ? {
                                debitAccountId: manualDebitAccountId,
                                creditAccountId: manualCreditAccountId,
                              }
                            : {}),
                          ...(attachments.length ? { attachments } : {}),
                        },
                      }),
                    });
                    setManualNumber('');
                    setManualBank('');
                    setManualAmount('');
                    setManualNotes('');
                    setManualDocumentNumber('');
                    setManualFiles([]);
                    setManualAddOpen(false);
                    setNotice(ar ? 'أُضيف الشيك يدوياً.' : 'Cheque added manually.');
                    refreshChequesQuietly();
                  } catch {
                    setNotice(
                      ar
                        ? 'تعذّرت الإضافة — ربما رقم الشيك مستخدم.'
                        : 'Could not add — cheque number may already exist.',
                    );
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            >
              <AccountingSerialFields
                locale={locale}
                serial={nextChequeReference}
                documentNumber={manualDocumentNumber}
                onDocumentNumber={setManualDocumentNumber}
              />
              <div className="accounting-hub__form-grid accounting-hub__form-grid--modal">
                <label>
                  {ar ? 'العقد / المستأجر' : 'Lease / tenant'}
                  <select
                    value={manualLeaseId}
                    onChange={(event) => setManualLeaseId(event.target.value)}
                    required
                  >
                    <option value="">{ar ? 'اختر عقداً' : 'Select a lease'}</option>
                    {leaseOptions.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {ar ? 'الغرض' : 'Purpose'}
                  <select
                    value={manualPurpose}
                    onChange={(event) => setManualPurpose(event.target.value)}
                  >
                    <option value="manual">{ar ? 'يدوي' : 'Manual'}</option>
                    <option value="rent">{ar ? 'إيجار' : 'Rent'}</option>
                    <option value="deposit">{ar ? 'تأمين' : 'Deposit'}</option>
                    <option value="vat">{ar ? 'ضريبة' : 'VAT'}</option>
                    <option value="maintenance">{ar ? 'صيانة' : 'Maintenance'}</option>
                    <option value="renewal">{ar ? 'تجديد' : 'Renewal'}</option>
                  </select>
                </label>
                <label>
                  {ar ? 'رقم الشيك' : 'Cheque number'}
                  <input
                    type="text"
                    value={manualNumber}
                    onChange={(event) => setManualNumber(event.target.value)}
                    required
                  />
                </label>
                <label>
                  {ar ? 'البنك' : 'Bank'}
                  <input
                    type="text"
                    value={manualBank}
                    onChange={(event) => setManualBank(event.target.value)}
                  />
                </label>
                <label>
                  {ar ? 'المبلغ (ر.ع)' : 'Amount (OMR)'}
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="0.000"
                    value={manualAmount}
                    onChange={(event) => setManualAmount(event.target.value)}
                    required
                  />
                </label>
                <label>
                  {ar ? 'تاريخ الاستحقاق' : 'Due date'}
                  <input
                    type="date"
                    value={manualDueOn}
                    onChange={(event) => setManualDueOn(event.target.value)}
                    required
                  />
                </label>
              </div>
              <label className="accounting-hub__check">
                <input
                  type="checkbox"
                  checked={manualReceived}
                  onChange={(event) => setManualReceived(event.target.checked)}
                />
                {ar ? 'مستلم الآن (في اليد)' : 'Received now (in hand)'}
              </label>
              {manualReceived ? (
                <AccountingVoucherAccounts
                  locale={locale}
                  accounts={accounts}
                  debitAccountId={manualDebitAccountId}
                  creditAccountId={manualCreditAccountId}
                  amountLabel={formatMoney(omrInputToMinor(manualAmount) || '0', 'OMR', locale)}
                  debitHint={ar ? 'من حـ / شيكات في اليد' : 'Dr cheques in hand'}
                  creditHint={ar ? 'إلى حـ / ذمم المستأجرين' : 'Cr tenant receivables'}
                  disabled={busy}
                  onDebitAccountId={setManualDebitAccountId}
                  onCreditAccountId={setManualCreditAccountId}
                />
              ) : (
                <p className="accounting-hub__muted">
                  {ar
                    ? 'عند الاستلام يُرحَّل قيد: مدين شيكات في اليد · دائن ذمم المستأجرين، ويمكن تغيير الحسابين.'
                    : 'On receipt the journal posts Dr cheques in hand · Cr tenant receivables, and both accounts can be changed.'}
                </p>
              )}
              <NoteAttachmentField locale={locale} files={manualFiles} onChange={setManualFiles} />
              <AccountingOptionalDetails locale={locale}>
                <label className="accounting-field--wide">
                  {ar ? 'ملاحظات السجل' : 'Register notes'}
                  <textarea
                    rows={2}
                    value={manualNotes}
                    onChange={(event) => setManualNotes(event.target.value)}
                  />
                </label>
              </AccountingOptionalDetails>
              <div className="cheque-lifecycle__dialog-actions accounting-hub__actions">
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setManualAddOpen(false)}
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </button>
                <button className="button button--primary" type="submit" disabled={busy}>
                  {busy
                    ? ar
                      ? 'جارٍ الإضافة…'
                      : 'Adding…'
                    : ar
                      ? 'إضافة الشيك'
                      : 'Add cheque'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {dialog ? (
        <div className="cheque-lifecycle__dialog" role="dialog" aria-modal="true">
          <div className="cheque-lifecycle__dialog-card accounting-doc-modal">
            <header className="accounting-hub__modal-head">
              <div>
                <p className="accounting-doc-kicker">{ar ? 'حركة شيك' : 'Cheque movement'}</p>
                <h3>
                  {ar ? dialog.action.ar : dialog.action.en} · {dialog.row.chequeNumber}
                </h3>
              </div>
            </header>
            <AccountingSerialFields
              locale={locale}
              serial={dialog.row.journalReference || nextChequeReference}
              documentNumber={dialogDocumentNumber}
              onDocumentNumber={setDialogDocumentNumber}
            />
            <AccountingDocFacts
              items={[
                { label: ar ? 'رقم الشيك' : 'Cheque no.', value: dialog.row.chequeNumber },
                { label: ar ? 'البنك' : 'Bank', value: dialog.row.bankName || '—' },
                { label: ar ? 'الاستحقاق' : 'Due', value: dialog.row.dueOn },
                {
                  label: ar ? 'مبلغ الشيك' : 'Cheque amount',
                  value: formatMoney(dialog.row.amountMinor, dialog.row.currency || 'OMR', locale),
                  amount: true,
                },
              ]}
            />
            {dialog.action.needs === 'dueOn' ? (
              <label>
                {ar ? 'تاريخ الاستحقاق الجديد' : 'New due date'}
                <input
                  type="date"
                  value={dialogDueOn}
                  onChange={(event) => setDialogDueOn(event.target.value)}
                />
              </label>
            ) : null}
            {dialog.action.needs === 'bounce' ? (
              <>
                <label>
                  {ar ? 'سبب الارتجاع' : 'Bounce reason'}
                  <select
                    value={dialogBounce}
                    onChange={(event) => setDialogBounce(event.target.value)}
                  >
                    {bounceReasons.map((reason) => (
                      <option key={reason.code} value={reason.code}>
                        {ar ? reason.labelAr : reason.labelEn}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {ar ? 'رسوم البنك (ر.ع، اختياري)' : 'Bank fee (OMR, optional)'}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={dialogBankCharge}
                    onChange={(event) => setDialogBankCharge(event.target.value)}
                  />
                </label>
                <label>
                  {ar ? 'موعد المتابعة (اختياري)' : 'Follow-up date (optional)'}
                  <input
                    type="date"
                    value={dialogFollowUpOn}
                    onChange={(event) => setDialogFollowUpOn(event.target.value)}
                  />
                </label>
              </>
            ) : null}
            {dialog.action.needs === 'partial' ? (
              <>
                <label>
                  {ar ? 'المبلغ المحصّل (ر.ع)' : 'Collected amount (OMR)'}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={dialogCollectAmount}
                    onChange={(event) => setDialogCollectAmount(event.target.value)}
                  />
                </label>
                <label>
                  {ar ? 'موعد المتابعة التالية (اختياري)' : 'Next follow-up (optional)'}
                  <input
                    type="date"
                    value={dialogFollowUpOn}
                    onChange={(event) => setDialogFollowUpOn(event.target.value)}
                  />
                </label>
              </>
            ) : null}
            {dialog.action.needs === 'follow_up' ? (
              <label>
                {ar ? 'موعد المتابعة التالية' : 'Next follow-up date'}
                <input
                  type="date"
                  value={dialogFollowUpOn}
                  onChange={(event) => setDialogFollowUpOn(event.target.value)}
                />
              </label>
            ) : null}
            {dialog.action.needs === 'hold' ? (
              <label>
                {ar ? 'إيقاف حتى' : 'Hold until'}
                <input
                  type="date"
                  value={dialogHoldUntil}
                  onChange={(event) => setDialogHoldUntil(event.target.value)}
                />
              </label>
            ) : null}
            {dialog.action.needs === 'replace' ? (
              <>
                <label>
                  {ar ? 'رقم الشيك البديل' : 'Replacement cheque #'}
                  <input
                    type="text"
                    value={dialogReplaceNumber}
                    onChange={(event) => setDialogReplaceNumber(event.target.value)}
                  />
                </label>
                <label>
                  {ar ? 'بنك الشيك البديل' : 'Replacement bank'}
                  <input
                    type="text"
                    value={dialogReplaceBank}
                    onChange={(event) => setDialogReplaceBank(event.target.value)}
                  />
                </label>
                <label>
                  {ar ? 'تاريخ استحقاق البديل' : 'Replacement due date'}
                  <input
                    type="date"
                    value={dialogReplaceDueOn}
                    onChange={(event) => setDialogReplaceDueOn(event.target.value)}
                  />
                </label>
                <label>
                  {ar ? 'مبلغ البديل (ر.ع)' : 'Replacement amount (OMR)'}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={dialogReplaceAmount}
                    onChange={(event) => setDialogReplaceAmount(event.target.value)}
                  />
                </label>
              </>
            ) : null}
            <label>
              {ar ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
              <input
                type="text"
                value={dialogNotes}
                onChange={(event) => setDialogNotes(event.target.value)}
              />
            </label>
            {dialog.action.operation === 'receive' ||
            dialog.action.operation === 'deposit' ||
            dialog.action.operation === 'collect' ? (
              <AccountingVoucherAccounts
                locale={locale}
                accounts={accounts}
                debitAccountId={dialogDebitAccountId}
                creditAccountId={dialogCreditAccountId}
                amountLabel={formatMoney(
                  dialog.row.amountMinor,
                  dialog.row.currency || 'OMR',
                  locale,
                )}
                debitHint={
                  dialog.action.operation === 'deposit'
                    ? ar
                      ? 'من حـ / شيكات برسم التحصيل'
                      : 'Dr cheques under collection'
                    : dialog.action.operation === 'collect'
                      ? ar
                        ? 'من حـ / البنك'
                        : 'Dr bank'
                      : ar
                        ? 'من حـ / شيكات في اليد'
                        : 'Dr cheques in hand'
                }
                creditHint={
                  dialog.action.operation === 'deposit'
                    ? ar
                      ? 'إلى حـ / شيكات في اليد'
                      : 'Cr cheques in hand'
                    : dialog.action.operation === 'collect'
                      ? ar
                        ? 'إلى حـ / شيكات برسم التحصيل'
                        : 'Cr cheques under collection'
                      : ar
                        ? 'إلى حـ / ذمم المستأجرين'
                        : 'Cr tenant receivables'
                }
                disabled={busyId === dialog.row.id}
                onDebitAccountId={setDialogDebitAccountId}
                onCreditAccountId={setDialogCreditAccountId}
              />
            ) : null}
            <NoteAttachmentField locale={locale} files={dialogFiles} onChange={setDialogFiles} />
            <div className="cheque-lifecycle__dialog-actions">
              <button
                type="button"
                className="button button--quiet"
                onClick={() => setDialog(null)}
              >
                {ar ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                className="button button--primary"
                disabled={busyId === dialog.row.id}
                onClick={() => {
                  const row = dialog.row;
                  const action = dialog.action;
                  void filesToNoteAttachments(dialogFiles)
                    .then((attachments) => {
                      const fileBit = attachments.length ? { attachments } : {};
                      if (action.needs === 'dueOn') {
                        if (!/^\d{4}-\d{2}-\d{2}$/.test(dialogDueOn)) return;
                        setDialog(null);
                        void runOperation(row, action, {
                          dueOn: dialogDueOn,
                          ...(dialogNotes.trim() ? { notes: dialogNotes.trim() } : {}),
                          ...(dialogDocumentNumber.trim()
                            ? { documentNumber: dialogDocumentNumber.trim() }
                            : {}),
                          ...fileBit,
                        });
                        return;
                      }
                      if (action.needs === 'bounce') {
                        setDialog(null);
                        void runOperation(row, action, {
                          bounceReason: dialogBounce,
                          ...(dialogBankCharge.trim() &&
                          /^[1-9]\d*$/.test(omrInputToMinor(dialogBankCharge))
                            ? { bankChargeMinor: omrInputToMinor(dialogBankCharge) }
                            : {}),
                          ...(dialogFollowUpOn ? { nextFollowUpOn: dialogFollowUpOn } : {}),
                          ...(dialogNotes.trim() ? { notes: dialogNotes.trim() } : {}),
                          ...(dialogDocumentNumber.trim()
                            ? { documentNumber: dialogDocumentNumber.trim() }
                            : {}),
                          ...fileBit,
                        });
                        return;
                      }
                      if (action.needs === 'partial') {
                        const collectMinor = omrInputToMinor(dialogCollectAmount);
                        if (!/^[1-9]\d*$/.test(collectMinor)) return;
                        setDialog(null);
                        void runOperation(row, action, {
                          collectAmountMinor: collectMinor,
                          ...(dialogFollowUpOn ? { nextFollowUpOn: dialogFollowUpOn } : {}),
                          ...(dialogNotes.trim() ? { notes: dialogNotes.trim() } : {}),
                          ...(dialogDocumentNumber.trim()
                            ? { documentNumber: dialogDocumentNumber.trim() }
                            : {}),
                          ...fileBit,
                        });
                        return;
                      }
                      if (action.needs === 'follow_up') {
                        setDialog(null);
                        void runOperation(row, action, {
                          ...(dialogFollowUpOn ? { nextFollowUpOn: dialogFollowUpOn } : {}),
                          ...(dialogNotes.trim() ? { notes: dialogNotes.trim() } : {}),
                          ...(dialogDocumentNumber.trim()
                            ? { documentNumber: dialogDocumentNumber.trim() }
                            : {}),
                          ...fileBit,
                        });
                        return;
                      }
                      if (action.needs === 'hold') {
                        if (dialogHoldUntil && !/^\d{4}-\d{2}-\d{2}$/.test(dialogHoldUntil)) return;
                        setDialog(null);
                        void runOperation(row, action, {
                          ...(dialogHoldUntil ? { holdUntil: dialogHoldUntil } : {}),
                          ...(dialogNotes.trim() ? { notes: dialogNotes.trim() } : {}),
                          ...(dialogDocumentNumber.trim()
                            ? { documentNumber: dialogDocumentNumber.trim() }
                            : {}),
                          ...fileBit,
                        });
                        return;
                      }
                      if (action.needs === 'replace') {
                        if (
                          !dialogReplaceNumber.trim() ||
                          !/^\d{4}-\d{2}-\d{2}$/.test(dialogReplaceDueOn)
                        )
                          return;
                        setDialog(null);
                        void runOperation(row, action, {
                          replacementChequeNumber: dialogReplaceNumber.trim(),
                          replacementBankName: dialogReplaceBank.trim() || row.bankName,
                          replacementDueOn: dialogReplaceDueOn,
                          replacementAmountMinor: dialogReplaceAmount.trim()
                            ? omrInputToMinor(dialogReplaceAmount)
                            : row.amountMinor,
                          ...(dialogNotes.trim() ? { notes: dialogNotes.trim() } : {}),
                          ...(dialogDocumentNumber.trim()
                            ? { documentNumber: dialogDocumentNumber.trim() }
                            : {}),
                          ...fileBit,
                        });
                        return;
                      }
                      if (
                        action.operation === 'receive' ||
                        action.operation === 'deposit' ||
                        action.operation === 'collect'
                      ) {
                        if (
                          !receiptVoucherReady({
                            debitAccountId: dialogDebitAccountId,
                            creditAccountId: dialogCreditAccountId,
                            occurredOn: muscatTodayClient(),
                          })
                        ) {
                          setNotice(
                            ar
                              ? 'اختر حساباً مديناً وحساباً دائناً مختلفين.'
                              : 'Pick different debit and credit accounts.',
                          );
                          return;
                        }
                        setDialog(null);
                        void runOperation(row, action, {
                          debitAccountId: dialogDebitAccountId,
                          creditAccountId: dialogCreditAccountId,
                          ...(dialogNotes.trim() ? { notes: dialogNotes.trim() } : {}),
                          ...(dialogDocumentNumber.trim()
                            ? { documentNumber: dialogDocumentNumber.trim() }
                            : {}),
                          ...fileBit,
                        });
                      }
                    })
                    .catch((reason: unknown) => {
                      setNotice(
                        reason instanceof Error
                          ? reason.message
                          : ar
                            ? 'تعذر قراءة المرفق'
                            : 'Could not read the attachment',
                      );
                    });
                }}
              >
                {ar ? 'متابعة للمراجعة' : 'Continue to review'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
});
