'use client';

import { AccountingFinancialDocumentsButton } from '@/components/accounting/accounting-financial-documents';
import {
  AccountingMaintenanceApprovals,
  MaintenancePaymentLinkButton,
} from '@/components/maintenance-payment-link';

import { useSearchParams } from 'next/navigation';
import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccountingMaintenanceInvoices } from '@/components/maintenance-payment';
import { BankReconPanel } from '@/components/accounting/accounting-bank-recon-panel';
import { AccountingChequesPanel } from '@/components/accounting/accounting-cheques-panel';
import { RenewalCollectionActions } from '@/components/accounting/renewal-collection-actions';
import { CollectionEventLogButton } from '@/components/accounting/collection-event-log';
import { NoteAttachmentField } from '@/components/accounting/note-attachment-field';
import { FilePreviewDialog, type PreviewFile } from '@/components/file-preview';
import { ChequeMatchHistory } from '@/components/cheque-match-history';
import { NoteTranslateBar } from '@/components/note-translate';
import type { ChequeMatchCase } from '@/lib/cheque-match-return';
import { NOTE_TRANSLATE_MAX, noteForLocale } from '@/lib/note-translation';
import { StaffPhotoReplace } from '@/components/staff-photo-replace';
import { filesToNoteAttachments } from '@/lib/collection-event';
import { ListReportButton } from '@/components/list-report-panel';
import { useAccountingTrustConfirm } from '@/components/accounting/accounting-trust-confirm';
import {
  AccountingCollectionBoard,
  type CollectionOutlook,
} from '@/components/accounting/accounting-collection-board';
import {
  AccountingFollowTask,
  AccountingTasksAlert,
  AccountingTasksInbox,
  AccountingTasksProvider,
} from '@/components/accounting/accounting-follow-task';
import { AccountingRecordActions } from '@/components/accounting/accounting-record-actions';
import { AccountingRowMenu } from '@/components/accounting/accounting-row-menu';
import { AccountingEntryDrawer } from '@/components/accounting/accounting-entry-drawer';
import { AccountingJournalComposerModal } from '@/components/accounting/accounting-journal-composer';
import {
  ReceiptVoucherFields,
  muscatTodayClient,
  receiptVoucherReady,
} from '@/components/accounting/receipt-voucher-fields';
import { propertyAccountCode, unitAccountCode } from '@/lib/accounting-dimension-accounts';
import {
  AccountingExpenseIncomeModal,
  AccountingTradingModal,
} from '@/components/accounting/accounting-ops-modals';
import { AccountingSettingsPanel } from '@/components/accounting/accounting-settings-panel';
import { DepositLedgerPanel } from '@/components/accounting/deposit-ledger';
import {
  AccountingSerialFields,
  useNextJournalReference,
} from '@/components/accounting/accounting-serial-fields';
import { AccountingRefundsAlert } from '@/components/accounting/accounting-refunds-alert';
import { AccountingIntegrityPanel } from '@/components/accounting/accounting-integrity-panel';
import {
  AccountingWorkspace,
  AccountingWorkspaceSection,
} from '@/components/accounting/accounting-workspace';
import { usePathname } from '@/i18n/navigation';
import {
  ACCOUNTING_HUB_TABS,
  parseAccountingHubTab,
  type AccountingHubTab,
  type LedgerAccountType,
} from '@/lib/accounting-gl';
import { accountingHubCopy } from '@/lib/accounting-hub-copy';
import {
  accountingAccountTypeLabel,
  accountingAgingBucketLabel,
  accountingAuditResourceLabel,
  accountingAuditStatusTransition,
  accountingDisplayText,
  accountingDocKindLabel,
  accountingExpenseStatusLabel,
  accountingJournalStatusLabel,
  accountingSourceTypeLabel,
  accountingStatusChipClass,
  accountingStatusChipLabel,
  accountingStatusTone,
} from '@/lib/accounting-i18n';
import { workflowEventLabel } from '@/lib/ui-labels';
import { openAccountingPrint, printAccountingDocument } from '@/lib/accounting-print';
import {
  fetchAccountingJson,
  getAccountingCache,
  invalidateAccountingCache,
  isAccountingCacheFresh,
  warmAccountingHubSecondary,
} from '@/lib/accounting-client-cache';
import { ApiError, browserMutation, browserNextMutation } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { PENDING_APPROVALS_CHANGED_EVENT } from '@/lib/pending-approvals-shared';
import { replaceSoftPortalUrl, SOFT_PORTAL_NAV_EVENT } from '@/lib/soft-portal-nav';

/** Keep every tab mounted; only visibility flips so switches stay instant. */
function AccountingTabPanel({
  id,
  tab,
  children,
}: {
  id: AccountingHubTab;
  tab: AccountingHubTab;
  children: ReactNode;
}) {
  const selected = tab === id;
  return (
    <div
      role="tabpanel"
      id={`accounting-panel-${id}`}
      hidden={!selected}
      inert={!selected || undefined}
      className="accounting-hub__slot"
    >
      {children}
    </div>
  );
}

type Caps = { manage: boolean; post: boolean; replacePhotos?: boolean };
type HubDash = {
  totalsByCurrency: Array<{
    currency: string;
    receivableMinor: string;
    collectedMinor: string;
    expenseMinor: string;
    depositsMinor?: string;
    openChequesMinor?: string;
  }>;
  draftJournals: number;
  overdueInvoices: number;
  openChequeCount?: number;
  accountCount: number;
  postedJournals: number;
  needsSetup?: boolean;
  recentActivity?: Array<{
    id: string;
    kind: string;
    label: string;
    amountMinor: string;
    currency: string;
    at: string;
  }>;
  pendingRenewals?: Array<{
    leaseId: string;
    contractId: string | null;
    contractRef: string;
    endsOn: string | null;
    tenantName: string | null;
    propertyId?: string | null;
    unitId?: string | null;
    propertyName: string | null;
    unitCode: string | null;
    unitName?: string | null;
    waiveRequestRef?: string | null;
    openInvoices?: Array<{
      id: string;
      invoiceNumber: string;
      status: string;
      dueOn: string;
      totalMinor: string;
      paidMinor: string;
      currency: string;
      notes?: string | null;
    }>;
    settledInvoices?: Array<{
      id: string;
      invoiceNumber: string;
      status: string;
      dueOn: string;
      totalMinor: string;
      paidMinor: string;
      currency: string;
      notes?: string | null;
    }>;
    cheques?: Array<{
      id: string;
      chequeNumber: string;
      bankName: string;
      dueOn: string;
      amountMinor: string;
      currency: string;
      reviewStatus: string;
      reviewNotes?: string | null;
      purpose?: string | null;
      imageUrl?: string | null;
      imageContentType?: string | null;
      photoCode?: string | null;
    }>;
    chequePhotos?: Array<{ code: string; fileName: string | null }>;
    chequeMatch?: ChequeMatchCase | null;
  }>;
  capabilities: Caps;
};
type Account = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  type: LedgerAccountType;
  active: boolean;
  system: boolean;
  parentId?: string | null;
};
type JournalRow = {
  id: string;
  reference: string;
  documentNumber?: string | null;
  occurredOn: string;
  description: string;
  status: string;
  sourceType?: string | null;
  archived?: boolean;
  currency: string | null;
  debitMinor: string | null;
  creditMinor: string | null;
};
type ExpenseRow = {
  id: string;
  reference: string;
  journalReference?: string | null;
  documentNumber?: string | null;
  category: string;
  description: string;
  amountMinor: string;
  taxMinor: string;
  currency: string;
  status: string;
  issuedOn: string;
  archived?: boolean;
};
type PeriodRow = {
  id: string;
  from: string;
  to: string;
  locked: boolean;
  note: string | null;
  at: string;
};
type AuditRow = {
  id: string;
  resourceType: string;
  resourceId: string;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  occurredAt: string;
};
type DocRow = {
  id: string;
  kind: 'invoice' | 'receipt' | 'journal';
  reference: string;
  title: string;
  status: string;
  amountMinor: string;
  currency: string;
  occurredOn: string;
  partyName: string | null;
  propertyLabel: string | null;
  journalId: string | null;
  journalReference?: string | null;
  documentNumber?: string | null;
  note: string | null;
  sourceType?: string | null;
  archived?: boolean;
};

const TYPE_LABEL: Record<LedgerAccountType, { ar: string; en: string }> = {
  asset: { ar: 'أصل', en: 'Asset' },
  liability: { ar: 'التزام', en: 'Liability' },
  equity: { ar: 'حقوق ملكية', en: 'Equity' },
  revenue: { ar: 'إيراد', en: 'Revenue' },
  expense: { ar: 'مصروف', en: 'Expense' },
};

const TAB_MARK: Record<string, string> = {
  dashboard: '▣',
  documents: '▤',
  journal: '≡',
  tasks: '✓',
  deposits: '◈',
  expenses: '↘',
  trading: '⇄',
  cheques: '▦',
  reports: '◔',
  accounts: '#',
  ledgers: '▦',
  periods: '◷',
  settings: '⚙',
  audit: '◎',
};

function TabMark({ id }: { id: string }) {
  return (
    <span className={`accounting-tab-icon accounting-tab-icon--${id}`} aria-hidden="true">
      {TAB_MARK[id] ?? '•'}
    </span>
  );
}

function renewalAccountantActionLabel(
  row: {
    chequeMatch?: { status?: string } | null;
    cheques?: Array<{ reviewStatus: string }>;
    openInvoices?: unknown[];
  },
  ar: boolean,
) {
  if (row.chequeMatch?.status === 'returned_to_admin') {
    return ar ? 'بانتظار قرار الإدارة' : 'Awaiting management decision';
  }
  const pendingCheques = (row.cheques ?? []).filter((chq) => chq.reviewStatus === 'pending').length;
  if (pendingCheques > 0) {
    return ar ? 'مطابقة الشيك واستلامه' : 'Match cheque and confirm receipt';
  }
  if ((row.openInvoices ?? []).length > 0) {
    return ar ? 'تسوية الفاتورة ثم الاعتماد' : 'Settle the invoice, then approve';
  }
  return ar ? 'اعتماد تفعيل التجديد' : 'Approve renewal activation';
}

function money(minor: string | null | undefined, currency = 'OMR', ar = true) {
  if (!minor || !/^-?\d+$/.test(minor)) return '—';
  const negative = minor.startsWith('-');
  const abs = negative ? minor.slice(1) : minor;
  const formatted = formatMoney(abs, currency, ar ? 'ar' : 'en');
  return negative ? `−${formatted}` : formatted;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function chartAccountRows(accounts: Account[]) {
  const byParent = new Map<string, Account[]>();
  const ids = new Set(accounts.map((row) => row.id));
  for (const account of accounts) {
    const parent = account.parentId && ids.has(account.parentId) ? account.parentId : '';
    const list = byParent.get(parent) ?? [];
    list.push(account);
    byParent.set(parent, list);
  }
  for (const list of byParent.values()) {
    list.sort((left, right) => left.code.localeCompare(right.code, 'en'));
  }
  const rows: Array<Account & { depth: number }> = [];
  const walk = (parent: string, depth: number) => {
    for (const account of byParent.get(parent) ?? []) {
      rows.push({ ...account, depth });
      walk(account.id, depth + 1);
    }
  };
  walk('', 0);
  return rows;
}

function defaultReceiptVoucher(
  accounts: Account[] | null,
  dims?: { propertyId?: string | null; unitId?: string | null },
) {
  const debitCode = dims?.unitId ? unitAccountCode(dims.unitId) : '';
  const creditCode = dims?.propertyId ? propertyAccountCode(dims.propertyId) : '';
  return {
    debitAccountId: accounts?.find((row) => row.code === debitCode && row.active)?.id ?? '',
    creditAccountId: accounts?.find((row) => row.code === creditCode && row.active)?.id ?? '',
    occurredOn: muscatTodayClient(),
  };
}

async function getJson<T>(path: string, preferCache = false): Promise<T> {
  try {
    return await fetchAccountingJson<T>(path, { preferCache });
  } catch (error) {
    throw new ApiError(
      500,
      'request_failed',
      error instanceof Error ? error.message : 'Request failed',
    );
  }
}

/** Paint retained cache immediately (even if stale) so tabs never flash Loading on revisit. */
function hydrateFromCache<T>(path: string, apply: (value: T) => void) {
  const hit = getAccountingCache<T>(path);
  if (hit !== null) apply(hit);
}

function seedCacheList<T>(path: string, pick: (payload: Record<string, unknown>) => T | null | undefined): T | null {
  const hit = getAccountingCache<Record<string, unknown>>(path);
  if (!hit) return null;
  return pick(hit) ?? null;
}

function tabFromSearchParams(
  search: { get: (key: string) => string | null },
): AccountingHubTab {
  const raw = search.get('tab');
  if (raw) return parseAccountingHubTab(raw);
  if (search.get('focus')) return 'deposits';
  return 'dashboard';
}

function tabFromWindowSearch(): AccountingHubTab {
  if (typeof window === 'undefined') return 'dashboard';
  return tabFromSearchParams(new URLSearchParams(window.location.search));
}

/**
 * World-class owner accounting hub (ported from bhd-om patterns): CoA, balanced journals,
 * IFRS-style statements, period lock, audit — on top of Neon double-entry tables.
 */
export function AccountingHub({
  portal,
  locale,
  active,
}: {
  portal: string;
  locale: 'ar' | 'en';
  active: boolean;
}) {
  const ar = locale === 'ar';
  const trust = useAccountingTrustConfirm(locale);
  const t = useMemo(() => accountingHubCopy(locale), [locale]);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  /** Document/journal highlight id from print “back”; deposits used focus alone historically. */
  const focusId = searchParams.get('focus');
  /** Local tab state so clicks paint instantly; URL is synced softly afterward. */
  const [tab, setTabState] = useState<AccountingHubTab>(() => tabFromSearchParams(searchParams));
  const [dash, setDash] = useState<HubDash | null>(
    () => getAccountingCache<HubDash>('/api/owner/accounting/hub'),
  );
  const [accounts, setAccounts] = useState<Account[] | null>(() =>
    seedCacheList('/api/owner/accounting/accounts', (payload) => payload.accounts as Account[]),
  );
  const [journals, setJournals] = useState<JournalRow[] | null>(() =>
    seedCacheList('/api/owner/accounting/journals', (payload) => payload.journals as JournalRow[]),
  );
  const [expenses, setExpenses] = useState<ExpenseRow[] | null>(() =>
    seedCacheList('/api/owner/accounting/expenses', (payload) => payload.expenses as ExpenseRow[]),
  );
  const [periods, setPeriods] = useState<PeriodRow[] | null>(() =>
    seedCacheList('/api/owner/accounting/periods', (payload) => payload.periods as PeriodRow[]),
  );
  const [audit, setAudit] = useState<AuditRow[] | null>(() =>
    seedCacheList('/api/owner/accounting/audit', (payload) => payload.events as AuditRow[]),
  );
  const [reportKind, setReportKind] = useState('trial');
  const [fromDate, setFromDate] = useState(`${todayIso().slice(0, 4)}-01-01`);
  const [toDate, setToDate] = useState(todayIso());
  const [report, setReport] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);
  const [renewalReview, setRenewalReview] = useState<
    NonNullable<HubDash['pendingRenewals']>[number] | null
  >(null);
  const [renewalNote, setRenewalNote] = useState('');
  const [renewalNotice, setRenewalNotice] = useState<string | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [chequeMatchModal, setChequeMatchModal] = useState<{
    id: string;
    chequeNumber: string;
    bankName: string;
    dueOn: string;
    amountMinor: string;
    currency: string;
    reviewStatus: string;
    purpose?: string | null;
    imageUrl?: string | null;
    imageContentType?: string | null;
    photoCode?: string | null;
    loading?: boolean;
  } | null>(null);
  const [chequeMatchNote, setChequeMatchNote] = useState('');
  const [chequeMatchFiles, setChequeMatchFiles] = useState<File[]>([]);
  const [chequeReturnNote, setChequeReturnNote] = useState('');
  const [chequeReturnError, setChequeReturnError] = useState<string | null>(null);
  const [chequePhotoPreview, setChequePhotoPreview] = useState<PreviewFile | null>(null);
  const [chequeRejectOpen, setChequeRejectOpen] = useState(false);
  const [chequeMatchConfirm, setChequeMatchConfirm] = useState<string | null>(null);
  const [invoiceApproveModal, setInvoiceApproveModal] = useState<{
    id: string;
    invoiceNumber: string;
    dueOn: string;
    leftMinor: string;
    currency: string;
  } | null>(null);
  const [invoiceApproveNote, setInvoiceApproveNote] = useState('');
  const [invoiceApproveFiles, setInvoiceApproveFiles] = useState<File[]>([]);
  const [receiptDebitId, setReceiptDebitId] = useState('');
  const [receiptCreditId, setReceiptCreditId] = useState('');
  const [receiptDate, setReceiptDate] = useState(muscatTodayClient);
  const [receiptOwnerName, setReceiptOwnerName] = useState<string | null>(null);
  const [receiptDocumentNumber, setReceiptDocumentNumber] = useState('');
  const [chequeDocumentNumber, setChequeDocumentNumber] = useState('');
  const nextReceiptReference = useNextJournalReference(
    Boolean(invoiceApproveModal || chequeMatchModal || renewalReview || chequeRejectOpen),
    receiptDate,
  );
  const [contractPreviewId, setContractPreviewId] = useState<string | null>(null);
  const [contractPreviewData, setContractPreviewData] = useState<{
    id: string;
    reference: string | null;
    kind: string;
    status: string;
    unitCode: string | null;
    propertyNameAr: string | null;
    propertyNameEn: string | null;
    owner: { fullName: string; phone: string | null; email: string | null } | null;
    tenant: { fullName: string; phone: string | null; email: string | null } | null;
    payload: Record<string, unknown>;
    sentAt: string | null;
    completedAt: string | null;
    createdAt: string;
  } | null>(null);
  const [contractPreviewLoading, setContractPreviewLoading] = useState(false);
  const [warming, setWarming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountForm, setAccountForm] = useState({
    code: '',
    nameAr: '',
    nameEn: '',
    type: 'expense' as LedgerAccountType,
  });
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [tradingModalOpen, setTradingModalOpen] = useState(false);
  const [periodForm, setPeriodForm] = useState({
    from: `${todayIso().slice(0, 4)}-01-01`,
    to: todayIso(),
    note: '',
  });
  const [ledgerScope, setLedgerScope] = useState<'propertyId' | 'unitId' | 'partyId'>('propertyId');
  const [ledgerId, setLedgerId] = useState(searchParams.get('propertyId') ?? '');
  const [ledgerRows, setLedgerRows] = useState<
    Array<{
      reference: string;
      documentNumber?: string | null;
      occurredOn: string;
      accountCode: string;
      accountNameAr: string;
      accountNameEn: string;
      debitMinor: string;
      creditMinor: string;
      currency: string;
      partyName: string | null;
      propertyNameAr: string | null;
      unitCode: string | null;
      description: string;
    }>
  >([]);
  const [ledgerTotals, setLedgerTotals] = useState({ debitMinor: '0', creditMinor: '0' });
  const [documents, setDocuments] = useState<DocRow[] | null>(() =>
    seedCacheList('/api/owner/accounting/documents', (payload) => payload.documents as DocRow[]),
  );
  const [outlook, setOutlook] = useState<CollectionOutlook | null>(() =>
    getAccountingCache<CollectionOutlook>('/api/owner/accounting/cheques'),
  );
  const [openJournalId, setOpenJournalId] = useState<string | null>(
    searchParams.get('open') && /^[0-9a-f-]{36}$/i.test(searchParams.get('open')!)
      ? searchParams.get('open')
      : null,
  );
  const [composeOpen, setComposeOpen] = useState(false);
  // locale-aware labels for table cells
  const statusLabel = (value: string | null | undefined) =>
    accountingJournalStatusLabel(value, locale);
  const sourceLabel = (value: string | null | undefined) =>
    accountingSourceTypeLabel(value, locale);
  const textLabel = (value: string | null | undefined) => accountingDisplayText(value, locale);

  const caps = dash?.capabilities ?? { manage: false, post: false };
  const omr = dash?.totalsByCurrency.find((row) => row.currency === 'OMR') ??
    dash?.totalsByCurrency[0] ?? {
      currency: 'OMR',
      receivableMinor: '0',
      collectedMinor: '0',
      expenseMinor: '0',
      depositsMinor: '0',
      openChequesMinor: '0',
    };
  const syncedRef = useRef(false);
  const warmedRef = useRef(false);
  const refreshGen = useRef(0);
  const [listsEpoch, setListsEpoch] = useState(0);
  const refreshAllRef = useRef<(opts?: { silent?: boolean; force?: boolean }) => Promise<void>>(
    async () => undefined,
  );
  const reportKindRef = useRef(reportKind);
  const fromDateRef = useRef(fromDate);
  const toDateRef = useRef(toDate);
  const ledgerScopeRef = useRef(ledgerScope);
  const ledgerIdRef = useRef(ledgerId);
  reportKindRef.current = reportKind;
  fromDateRef.current = fromDate;
  toDateRef.current = toDate;
  ledgerScopeRef.current = ledgerScope;
  ledgerIdRef.current = ledgerId;

  const setTab = useCallback(
    (next: AccountingHubTab) => {
      setTabState(next);
      const params = new URLSearchParams(
        typeof window !== 'undefined' ? window.location.search : searchParams.toString(),
      );
      // Manual tab clicks clear row highlight; deposit deep-links keep focus without a tab.
      if (next === 'deposits' && !params.get('tab') && (params.get('focus') || focusId)) {
        /* keep focus */
      } else {
        params.delete('focus');
        params.delete('open');
      }
      if (next === 'dashboard') params.delete('tab');
      else params.set('tab', next);
      const query = params.toString();
      replaceSoftPortalUrl(query ? `${pathname}?${query}` : pathname);
    },
    [focusId, pathname, searchParams],
  );

  useEffect(() => {
    if (!accounts?.length) return;
    if (!invoiceApproveModal && !chequeMatchModal) return;
    if (receiptDebitId && receiptCreditId) return;
    const voucher = defaultReceiptVoucher(accounts, renewalReview ?? undefined);
    if (!receiptDebitId && voucher.debitAccountId) setReceiptDebitId(voucher.debitAccountId);
    if (!receiptCreditId && voucher.creditAccountId) setReceiptCreditId(voucher.creditAccountId);
    if (!receiptDate) setReceiptDate(voucher.occurredOn);
  }, [
    accounts,
    chequeMatchModal,
    invoiceApproveModal,
    receiptCreditId,
    receiptDate,
    receiptDebitId,
    renewalReview,
  ]);

  const loadReceiptDimensionAccounts = (kind: 'invoice' | 'cheque', id: string) => {
    void fetchAccountingJson<{
      debitAccountId: string;
      creditAccountId: string;
      ownerName?: string;
      accounts: Account[];
    }>(`/api/owner/accounting/receipt-accounts?kind=${kind}&id=${encodeURIComponent(id)}`)
      .then((payload) => {
        if (payload.accounts?.length) setAccounts(payload.accounts);
        if (payload.debitAccountId) setReceiptDebitId(payload.debitAccountId);
        if (payload.creditAccountId) setReceiptCreditId(payload.creditAccountId);
        setReceiptOwnerName(payload.ownerName ?? null);
        invalidateAccountingCache('/api/owner/accounting/accounts');
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!renewalReview) return;
    for (const chq of renewalReview.cheques ?? []) {
      if (chq.reviewStatus !== 'pending' || !chq.imageUrl) continue;
      if (chq.imageContentType === 'application/pdf') {
        void fetch(chq.imageUrl, { credentials: 'same-origin' }).catch(() => undefined);
        continue;
      }
      const image = new Image();
      image.src = chq.imageUrl;
    }
  }, [renewalReview]);

  useEffect(() => {
    if (!renewalReview) return;
    const next = dash?.pendingRenewals?.find((row) => row.leaseId === renewalReview.leaseId);
    if (!next) return;
    if (
      renewalReview.chequeMatch?.status === 'returned_to_admin' &&
      next.chequeMatch?.status !== 'returned_to_admin'
    ) {
      return;
    }
    if (
      next.chequeMatch?.status === renewalReview.chequeMatch?.status &&
      next.chequeMatch?.accountantAt === renewalReview.chequeMatch?.accountantAt
    ) {
      return;
    }
    setRenewalReview(next);
  }, [dash, renewalReview]);

  useEffect(() => {
    const sync = () => {
      const next = tabFromWindowSearch();
      setTabState((current) => (current === next ? current : next));
    };
    window.addEventListener('popstate', sync);
    window.addEventListener(SOFT_PORTAL_NAV_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(SOFT_PORTAL_NAV_EVENT, sync);
    };
  }, []);

  useEffect(() => {
    const next = tabFromSearchParams(searchParams);
    setTabState((current) => (current === next ? current : next));
  }, [searchParams]);

  useEffect(() => {
    if (!active || !focusId) return;
    if (tab === 'documents' && documents?.length) {
      const row = documents.find((doc) => doc.id === focusId);
      if (row?.journalId) setOpenJournalId(row.journalId);
      const timer = window.setTimeout(() => {
        document
          .getElementById(`accounting-doc-${focusId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 140);
      return () => window.clearTimeout(timer);
    }
    if (tab === 'journal' && journals?.length) {
      if (/^[0-9a-f-]{36}$/i.test(focusId)) setOpenJournalId(focusId);
      const timer = window.setTimeout(() => {
        document
          .getElementById(`accounting-journal-${focusId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 140);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [active, documents, focusId, journals, tab]);

  const refreshDash = useCallback(async () => {
    const data = await getJson<HubDash>('/api/owner/accounting/hub');
    setDash(data);
    return data;
  }, []);

  const refreshReport = useCallback(async () => {
    const kind = reportKindRef.current;
    const from = fromDateRef.current;
    const to = toDateRef.current;
    const data = await getJson<Record<string, unknown>>(
      `/api/owner/accounting/reports?report=${encodeURIComponent(kind)}&fromDate=${from}&toDate=${to}&asOfDate=${to}`,
    );
    setReport(data);
  }, []);

  const refreshLedgers = useCallback(async () => {
    const id = ledgerIdRef.current.trim();
    if (!id) {
      setLedgerRows([]);
      setLedgerTotals({ debitMinor: '0', creditMinor: '0' });
      return;
    }
    const scope = ledgerScopeRef.current;
    const from = fromDateRef.current;
    const to = toDateRef.current;
    const data = await getJson<{
      rows: typeof ledgerRows;
      totals: { debitMinor: string; creditMinor: string };
    }>(
      `/api/owner/accounting/ledgers?${encodeURIComponent(scope)}=${encodeURIComponent(id)}&fromDate=${from}&toDate=${to}`,
    );
    setLedgerRows(data.rows);
    setLedgerTotals(data.totals);
  }, []);

  /**
   * Soft refresh: keep current UI painted, fetch primary endpoints in parallel,
   * then apply all results in one React batch so nothing flashes or trickles in.
   */
  const refreshAll = useCallback(
    async (opts?: { silent?: boolean; force?: boolean }) => {
      const silent = opts?.silent ?? warmedRef.current;
      const force = opts?.force ?? false;
      const gen = ++refreshGen.current;
      const hadDash = warmedRef.current || Boolean(getAccountingCache('/api/owner/accounting/hub'));
      if (!silent && !hadDash) setWarming(true);
      setError(null);

      // Retained/fresh cache only fills empty slots — never clears painted state.
      hydrateFromCache<HubDash>('/api/owner/accounting/hub', setDash);
      hydrateFromCache<CollectionOutlook>('/api/owner/accounting/cheques', setOutlook);
      hydrateFromCache<{ documents: DocRow[] }>('/api/owner/accounting/documents', (payload) =>
        setDocuments(payload.documents),
      );
      hydrateFromCache<{ journals: JournalRow[] }>('/api/owner/accounting/journals', (payload) =>
        setJournals(payload.journals),
      );
      hydrateFromCache<{ accounts: Account[] }>('/api/owner/accounting/accounts', (payload) =>
        setAccounts(payload.accounts),
      );
      hydrateFromCache<{ expenses: ExpenseRow[] }>('/api/owner/accounting/expenses', (payload) =>
        setExpenses(payload.expenses),
      );
      hydrateFromCache<{ periods: PeriodRow[] }>('/api/owner/accounting/periods', (payload) =>
        setPeriods(payload.periods),
      );
      hydrateFromCache<{ events: AuditRow[] }>('/api/owner/accounting/audit', (payload) =>
        setAudit(payload.events),
      );

      const preferCache = !force;
      try {
        const [
          hub,
          collection,
          docs,
          journalData,
          accountData,
          expenseData,
          periodData,
          auditData,
        ] = await Promise.all([
          getJson<HubDash>('/api/owner/accounting/hub', preferCache),
          getJson<CollectionOutlook>('/api/owner/accounting/cheques', preferCache).catch(
            () => null,
          ),
          getJson<{ documents: DocRow[] }>('/api/owner/accounting/documents', preferCache).catch(
            () => null,
          ),
          getJson<{ journals: JournalRow[] }>('/api/owner/accounting/journals', preferCache).catch(
            () => null,
          ),
          getJson<{ accounts: Account[] }>('/api/owner/accounting/accounts', preferCache).catch(
            () => null,
          ),
          getJson<{ expenses: ExpenseRow[] }>('/api/owner/accounting/expenses', preferCache).catch(
            () => null,
          ),
          getJson<{ periods: PeriodRow[] }>('/api/owner/accounting/periods', preferCache).catch(
            () => null,
          ),
          getJson<{ events: AuditRow[] }>('/api/owner/accounting/audit', preferCache).catch(
            () => null,
          ),
        ]);
        if (gen !== refreshGen.current) return;

        // One soft paint wave for every tab list — keep previous UI until the batch commits.
        const paintLists = () => {
          if (gen !== refreshGen.current) return;
          setDash(hub);
          if (collection) setOutlook(collection);
          if (docs) setDocuments(docs.documents);
          if (journalData) setJournals(journalData.journals);
          if (accountData) setAccounts(accountData.accounts);
          if (expenseData) setExpenses(expenseData.expenses);
          if (periodData) setPeriods(periodData.periods);
          if (auditData) setAudit(auditData.events);
          setListsEpoch((value) => value + 1);
        };
        if (warmedRef.current) startTransition(paintLists);
        else paintLists();
        warmedRef.current = true;
        setWarming(false);

        if (
          accountData &&
          !accountData.accounts.length &&
          (hub.capabilities.manage || hub.capabilities.post)
        ) {
          try {
            await browserNextMutation('/api/owner/accounting/accounts/bootstrap', {
              method: 'POST',
              body: '{}',
            });
            invalidateAccountingCache('/api/owner/accounting/accounts');
            if (gen !== refreshGen.current) return;
            const again = await getJson<{ accounts: Account[] }>(
              '/api/owner/accounting/accounts',
            );
            if (gen !== refreshGen.current) return;
            setAccounts(again.accounts);
          } catch {
            /* manage permission may be missing */
          }
        }

        void Promise.all([
          refreshReport().catch(() => undefined),
          ledgerIdRef.current.trim()
            ? refreshLedgers().catch(() => undefined)
            : Promise.resolve(),
        ]).then(() => {
          void warmAccountingHubSecondary();
        });

        // Background sync once — refresh dashboard totals only (no second full list wave).
        if (!syncedRef.current && (hub.capabilities.manage || hub.capabilities.post)) {
          syncedRef.current = true;
          void (async () => {
            try {
              await browserNextMutation('/api/owner/accounting/sync', {
                method: 'POST',
                body: '{}',
              });
              if (gen !== refreshGen.current) return;
              const nextHub = await getJson<HubDash>('/api/owner/accounting/hub');
              if (gen !== refreshGen.current) return;
              setDash(nextHub);
            } catch {
              /* sync is best-effort in the background */
            }
          })();
        }
      } catch (err) {
        if (gen !== refreshGen.current) return;
        if (!silent || !warmedRef.current) {
          setError(err instanceof ApiError ? err.message : ar ? 'تعذر التحميل' : 'Load failed');
        }
      } finally {
        if (gen === refreshGen.current) setWarming(false);
      }
    },
    [ar, refreshLedgers, refreshReport],
  );
  refreshAllRef.current = refreshAll;

  useEffect(() => {
    if (!active) return;
    void refreshAll({
      silent: warmedRef.current || isAccountingCacheFresh('/api/owner/accounting/hub'),
    });
    let liveTimer: number | null = null;
    const onLive = () => {
      if (liveTimer !== null) window.clearTimeout(liveTimer);
      liveTimer = window.setTimeout(() => {
        liveTimer = null;
        void refreshAll({ silent: true, force: true });
      }, 350);
    };
    window.addEventListener(LIVE_CHANGE_EVENT, onLive);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshAll({ silent: true });
    }, 45_000);
    return () => {
      window.removeEventListener(LIVE_CHANGE_EVENT, onLive);
      window.clearInterval(timer);
      if (liveTimer !== null) window.clearTimeout(liveTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount/active only; refreshAll identity would loop
  }, [active]);

  useEffect(() => {
    if (!active || !warmedRef.current) return;
    void refreshReport().catch(() => undefined);
  }, [active, fromDate, reportKind, toDate, refreshReport]);

  useEffect(() => {
    if (!active || !warmedRef.current) return;
    void refreshLedgers().catch(() => undefined);
  }, [active, fromDate, ledgerId, ledgerScope, toDate, refreshLedgers]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refreshAll({ silent: true, force: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : ar ? 'تعذر الحفظ' : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  const PRIMARY_TABS: AccountingHubTab[] = [
    'dashboard',
    'documents',
    'journal',
    'tasks',
    'deposits',
    'expenses',
    'trading',
    'cheques',
    'reports',
  ];
  const MORE_TABS: AccountingHubTab[] = ACCOUNTING_HUB_TABS.filter(
    (id) => !PRIMARY_TABS.includes(id),
  );

  const approveChequeMatch = () => {
    const target = chequeMatchModal;
    if (!target?.imageUrl || chequeMatchConfirm || busyRowId === target.id) return;
    if (renewalReview?.chequeMatch?.status === 'returned_to_admin') return;
    if (
      !receiptVoucherReady({
        debitAccountId: receiptDebitId,
        creditAccountId: receiptCreditId,
        occurredOn: receiptDate,
      })
    ) {
      setRenewalNotice(
        ar
          ? 'أكمل سند القبض: الحساب المدين والحساب الدائن وتاريخ الاستلام.'
          : 'Complete the receipt voucher: debit account, credit account, and receipt date.',
      );
      return;
    }
    if (
      !window.confirm(
        ar
          ? `هل تؤكد مطابقة الشيك ${target.chequeNumber} واعتماد استلامه؟`
          : `Confirm matching cheque ${target.chequeNumber} and approving its receipt?`,
      )
    ) {
      return;
    }
    const note = chequeMatchNote.trim() || undefined;
    void (async () => {
      setBusyRowId(target.id);
      setRenewalNotice(null);
      try {
        const attachments = await filesToNoteAttachments(chequeMatchFiles);
        await browserNextMutation('/api/owner/accounting/quick-approve', {
          method: 'POST',
          body: JSON.stringify({
            kind: 'cheque',
            id: target.id,
            debitAccountId: receiptDebitId,
            creditAccountId: receiptCreditId,
            occurredOn: receiptDate,
            ...(chequeDocumentNumber.trim()
              ? { documentNumber: chequeDocumentNumber.trim() }
              : {}),
            ...(note ? { note } : {}),
            ...(attachments.length ? { attachments } : {}),
          }),
        });
        const confirmation = ar
          ? `تم اعتماد استلام الشيك ${target.chequeNumber} بعد المطابقة.`
          : `Receipt of cheque ${target.chequeNumber} was approved after matching.`;
        setRenewalReview((prev) =>
          prev
            ? {
                ...prev,
                cheques: (prev.cheques ?? []).map((row) =>
                  row.id === target.id ? { ...row, reviewStatus: 'in_hand' } : row,
                ),
              }
            : prev,
        );
        setChequePhotoPreview(null);
        setChequeRejectOpen(false);
        setChequeMatchConfirm(confirmation);
        setChequeMatchNote('');
        setChequeMatchFiles([]);
        setRenewalNotice(confirmation);
        void refreshAll({ silent: true, force: true });
      } catch (err) {
        setRenewalNotice(
          err instanceof ApiError
            ? err.message
            : ar
              ? 'تعذر اعتماد مطابقة الشيك.'
              : 'Failed to match cheque.',
        );
      } finally {
        setBusyRowId(null);
      }
    })();
  };

  const submitChequeReturn = () => {
    const target = chequeMatchModal;
    if (!target || busyRowId === target.id) return;
    const note = chequeReturnNote.trim();
    if (note.length < 3) {
      setChequeReturnError(
        ar
          ? 'اكتب ملاحظة الرفض قبل إرسال الطلب إلى الإدارة.'
          : 'Write the rejection note before sending the request to management.',
      );
      return;
    }
    void (async () => {
      setBusyRowId(target.id);
      setRenewalNotice(null);
      try {
        const returned = await browserNextMutation<ChequeMatchCase>(
          '/api/owner/accounting/cheque-match-return',
          {
            method: 'POST',
            body: JSON.stringify({ chequeId: target.id, note }),
          },
        );
        setChequePhotoPreview(null);
        setChequeRejectOpen(false);
        setChequeMatchConfirm(null);
        setChequeReturnNote('');
        setRenewalReview((prev) => (prev ? { ...prev, chequeMatch: returned } : prev));
        setRenewalNotice(
          ar
            ? `رُفض الشيك ${target.chequeNumber} وأُرجع إلى الإدارة مع ملاحظتك.`
            : `Cheque ${target.chequeNumber} was rejected and returned to management with your note.`,
        );
        window.dispatchEvent(new Event(PENDING_APPROVALS_CHANGED_EVENT));
        window.dispatchEvent(new Event(LIVE_CHANGE_EVENT));
        void refreshAll({ silent: true, force: true });
      } catch (err) {
        setChequeReturnError(
          err instanceof ApiError
            ? err.message
            : ar
              ? 'تعذر رفض الشيك وإرجاعه إلى الإدارة.'
              : 'Failed to reject the cheque and return it to management.',
        );
      } finally {
        setBusyRowId(null);
      }
    })();
  };

  return (
    <AccountingTasksProvider active={active}>
      {trust.gate}
      <section className="accounting-hub" data-testid="accounting-hub" hidden={!active}>
        <header className="accounting-hub__head accounting-hub__head--fin">
          <div>
            <p className="accounting-hub__eyebrow">{t.eyebrow}</p>
            <h1>
              <span className="accounting-hub__title-mark" aria-hidden="true">
                ر.ع
              </span>
              {t.title}
            </h1>
            <p>{t.subtitle}</p>
          </div>
          <div className="accounting-hub__actions">
            <button
              type="button"
              className="button button--quiet button--sm"
              disabled={busy || warming}
              onClick={() => void refreshAll({ silent: true, force: true })}
              title={ar ? 'تحديث' : 'Refresh'}
            >
              {ar ? 'تحديث' : 'Refresh'}
            </button>
            <a
              className="button button--quiet button--sm"
              href="https://hisaby.bhd-om.com"
              target="_blank"
              rel="noreferrer"
            >
              {t.hisaby}
            </a>
          </div>
        </header>

        <div
          className="accounting-hub__tabs"
          role="tablist"
          aria-label={
            ar ? 'أقسام المحاسبة · Accounting sections' : 'Accounting sections · أقسام المحاسبة'
          }
        >
          {PRIMARY_TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              className={`accounting-hub__tab accounting-hub__tab--${id}`}
              aria-selected={tab === id}
              aria-controls={`accounting-panel-${id}`}
              id={`accounting-tab-${id}`}
              onClick={() => setTab(id)}
            >
              <TabMark id={id} />
              {t.tabLabel(id)}
            </button>
          ))}
          {MORE_TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              className={`accounting-hub__tab accounting-hub__tab--muted accounting-hub__tab--${id}`}
              aria-selected={tab === id}
              aria-controls={`accounting-panel-${id}`}
              id={`accounting-tab-${id}`}
              onClick={() => setTab(id)}
            >
              <TabMark id={id} />
              {t.tabLabel(id)}
            </button>
          ))}
        </div>

        {error ? <p className="accounting-hub__error">{error}</p> : null}
        {warming && !dash ? (
          <p className="accounting-hub__muted accounting-hub__muted--soft">{t.warming}</p>
        ) : null}

        <AccountingTabPanel id="dashboard" tab={tab}>
          <div className="fin-dash accounting-book">
            <AccountingMaintenanceInvoices locale={locale} active={active} />
            <AccountingMaintenanceApprovals locale={locale} active={active} />
            <AccountingTasksAlert locale={locale} onOpen={() => setTab('tasks')} />
            <AccountingRefundsAlert locale={locale} onOpen={() => setTab('deposits')} />
            {dash?.pendingRenewals?.length ? (
              <section
                className="fin-dash__section"
                aria-label={ar ? 'طلبات مطابقة شيك التجديد واستلامه' : 'Renewal cheque matching and receipt'}
                style={{
                  border: '2px solid #dc2626',
                  background: '#fef2f2',
                  borderRadius: '12px',
                  padding: '0.85rem 1rem',
                  boxShadow: '0 2px 10px rgba(220, 38, 38, 0.12)',
                }}
              >
                <h2 style={{ color: '#991b1b', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span
                    aria-hidden="true"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '1.45rem',
                      height: '1.45rem',
                      borderRadius: '999px',
                      background: '#dc2626',
                      color: '#fff',
                      fontWeight: 700,
                      fontSize: '0.85rem',
                    }}
                  >
                    !
                  </span>
                  {ar
                    ? `طلبات التجديد بانتظار المحاسب بعد اعتماد الإدارة (${dash.pendingRenewals.length})`
                    : `Renewal requests awaiting the accountant after management approval (${dash.pendingRenewals.length})`}
                </h2>
                <div className="accounting-hub__table-wrap">
                  <table className="accounting-hub__table">
                    <thead>
                      <tr>
                        <th>{ar ? 'العقد' : 'Contract'}</th>
                        <th>{ar ? 'المستأجر' : 'Tenant'}</th>
                        <th>{ar ? 'العقار / الوحدة' : 'Property / Unit'}</th>
                        <th>{ar ? 'نهاية التجديد' : 'New end'}</th>
                        <th>{ar ? 'إجراء' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dash.pendingRenewals.map((row) => (
                        <tr
                          key={row.leaseId}
                          style={{
                            background: '#fff5f5',
                            borderInlineStart: '4px solid #dc2626',
                          }}
                        >
                          <td>
                            {row.contractId ? (
                              <a
                                href={`/${locale}/owner/contracts/${encodeURIComponent(row.contractId)}`}
                                style={{ color: '#991b1b' }}
                              >
                                <strong>{row.contractRef}</strong>
                              </a>
                            ) : (
                              <strong style={{ color: '#991b1b' }}>{row.contractRef}</strong>
                            )}
                          </td>
                          <td>{row.tenantName || '—'}</td>
                          <td>
                            {[row.propertyName, row.unitCode].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td>{row.endsOn || '—'}</td>
                          <td>
                            <div className="accounting-hub__actions">
                              <button
                                type="button"
                                className="button button--primary"
                                style={{
                                  background: '#dc2626',
                                  borderColor: '#b91c1c',
                                  color: '#fff',
                                }}
                                onClick={() => {
                                  setRenewalReview(row);
                                  setRenewalNote('');
                                  setRenewalNotice(null);
                                }}
                              >
                                {renewalAccountantActionLabel(row, ar)}
                              </button>
                              {row.waiveRequestRef ? (
                                <span
                                  style={{
                                    color: '#991b1b',
                                    fontWeight: 600,
                                    fontSize: '0.82rem',
                                  }}
                                >
                                  {ar
                                    ? `طُلِب استثناء (${row.waiveRequestRef})`
                                    : `Waive requested (${row.waiveRequestRef})`}
                                </span>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            {renewalReview ? (
              <div
                className="accounting-hub__modal accounting-renewal-overlay"
                role="dialog"
                aria-modal="true"
                aria-label={ar ? 'مراجعة اعتماد تجديد العقد' : 'Review lease renewal approval'}
              >
                <div className="accounting-hub__modal-card accounting-renewal-review accounting-doc-modal">
                  <div className="accounting-hub__modal-head">
                    <h2>
                      {ar
                        ? `مراجعة واعتماد تجديد العقد ${renewalReview.contractRef}`
                        : `Review & approve renewal ${renewalReview.contractRef}`}
                    </h2>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => setRenewalReview(null)}
                    >
                      {ar ? 'إغلاق' : 'Close'}
                    </button>
                  </div>
                  <div className="accounting-renewal-review__scroll">
                  <AccountingSerialFields
                    locale={locale}
                    serial={nextReceiptReference}
                    documentNumber={renewalReview.contractRef}
                  />

                  {(() => {
                    const openInvCount = renewalReview.openInvoices?.length ?? 0;
                    const pendingChqCount = (renewalReview.cheques ?? []).filter(
                      (c) => c.reviewStatus === 'pending',
                    ).length;
                    const invStatusAr = (s: string) => {
                      const map: Record<string, string> = {
                        issued: 'صادرة (غير مسدّدة)',
                        partially_paid: 'مدفوعة جزئياً',
                        overdue: 'متأخرة السداد',
                        paid: 'مسدّدة',
                        draft: 'مسوّدة',
                        void: 'ملغاة',
                      };
                      return ar ? (map[s] ?? s) : s;
                    };
                    const chqStatusAr = (s: string) => {
                      const map: Record<string, string> = {
                        pending: 'بانتظار الاستلام والمطابقة',
                        in_hand: 'في اليد (مُستلم)',
                        under_collection: 'قيد التحصيل',
                        deposited: 'مُودع في البنك',
                        cleared: 'مُحصّل',
                        bounced: 'مرتجع',
                        cancelled: 'ملغي',
                        replaced: 'مُستبدل',
                      };
                      return ar ? (map[s] ?? s) : s;
                    };
                    const reviewCheques = [...(renewalReview.cheques ?? [])].sort((left, right) => {
                      const leftPending = left.reviewStatus === 'pending' ? 0 : 1;
                      const rightPending = right.reviewStatus === 'pending' ? 0 : 1;
                      if (leftPending !== rightPending) return leftPending - rightPending;
                      return left.dueOn.localeCompare(right.dueOn);
                    });
                    const pendingCheques = reviewCheques.filter((chq) => chq.reviewStatus === 'pending');
                    const awaitingAdmin = renewalReview.chequeMatch?.status === 'returned_to_admin';
                    const openChequeMatch = (chq: (typeof reviewCheques)[number]) => {
                      setChequeMatchNote(renewalNote);
                      setChequeReturnNote('');
                      setChequeReturnError(null);
                      setChequePhotoPreview(null);
                      setChequeRejectOpen(false);
                      setChequeMatchConfirm(null);
                      const knownUrl = chq.imageUrl ?? null;
                      const voucher = defaultReceiptVoucher(accounts, renewalReview);
                      setReceiptDebitId(voucher.debitAccountId);
                      setReceiptCreditId(voucher.creditAccountId);
                      setReceiptDate(voucher.occurredOn);
                      setChequeDocumentNumber(chq.chequeNumber);
                      loadReceiptDimensionAccounts('cheque', chq.id);
                      setChequeMatchModal({
                        ...chq,
                        imageUrl: knownUrl,
                        imageContentType: chq.imageContentType ?? null,
                        loading: !knownUrl,
                      });
                      if (knownUrl) return;
                      void fetch(
                        `/api/owner/accounting/quick-approve?chequeId=${encodeURIComponent(chq.id)}`,
                        { credentials: 'include' },
                      )
                        .then((res) => (res.ok ? res.json() : null))
                        .then((data) => {
                          setChequeMatchModal((prev) =>
                            prev && prev.id === chq.id
                              ? {
                                  ...prev,
                                  imageUrl: data?.imageUrl ?? null,
                                  imageContentType: data?.imageContentType ?? null,
                                  loading: false,
                                }
                              : prev,
                          );
                        })
                        .catch(() => {
                          setChequeMatchModal((prev) =>
                            prev && prev.id === chq.id ? { ...prev, loading: false } : prev,
                          );
                        });
                    };
                    return (
                      <>
                        <div
                          style={{
                            border: openInvCount > 0 ? '2px solid #dc2626' : '2px solid #16a34a',
                            background: openInvCount > 0 ? '#fef2f2' : '#f0fdf4',
                            borderRadius: '10px',
                            padding: '0.85rem 1rem',
                            marginBottom: '0.75rem',
                          }}
                        >
                          <h3
                            style={{
                              margin: '0 0 0.45rem',
                              color: openInvCount > 0 ? '#991b1b' : '#166534',
                              fontSize: '0.98rem',
                            }}
                          >
                            {ar ? 'المطلوب اعتماده في هذه المراجعة:' : 'What requires approval:'}
                          </h3>
                          <ul style={{ margin: 0, paddingInlineStart: '1.25rem', lineHeight: 1.7 }}>
                            <li>
                              <strong>{ar ? 'اعتماد تفعيل تجديد العقد:' : 'Lease renewal activation:'}</strong>{' '}
                              {ar
                                ? `تأكيد جاهزية العقد (${renewalReview.contractRef}) مالياً لتفعيل فترة التجديد الجديدة حتى ${renewalReview.endsOn || '—'}.`
                                : `Confirm financial clearance of ${renewalReview.contractRef} to activate renewal through ${renewalReview.endsOn || '—'}.`}
                            </li>
                            <li style={{ color: openInvCount > 0 ? '#991b1b' : '#166534' }}>
                              <strong>{ar ? 'الفواتير المفتوحة:' : 'Open invoices:'}</strong>{' '}
                              {openInvCount > 0
                                ? ar
                                  ? `توجد (${openInvCount}) فاتورة غير مسدّدة تمنع الاعتماد المباشر — يجب تسويتها أو إرسال «طلب استثناء من المدير».`
                                  : `${openInvCount} open invoice(s) block direct approval — settle them or request a manager exception.`
                                : ar
                                  ? 'لا توجد فواتير مفتوحة — الشرط مستوفى.'
                                  : 'No open invoices — requirement met.'}
                            </li>
                            <li style={{ color: pendingChqCount > 0 ? '#92400e' : '#166534' }}>
                              <strong>{ar ? 'الشيكات:' : 'Cheques:'}</strong>{' '}
                              {pendingChqCount > 0
                                ? ar
                                  ? `يوجد (${pendingChqCount}) شيك بحالة «بانتظار الاستلام والمطابقة». طابق الصورة مع الشيك ثم أكّد الاستلام.`
                                  : `${pendingChqCount} cheque(s) awaiting matching and receipt.`
                                : ar
                                  ? 'جميع الشيكات المسجّلة تمت مراجعتها/استلامها.'
                                  : 'All registered cheques are received/reviewed.'}
                            </li>
                          </ul>
                        </div>

                        {pendingCheques.length ? (
                          <div
                            className="accounting-form-section"
                            style={{
                              border: '2px solid #dc2626',
                              background: '#fff1f2',
                              borderRadius: '10px',
                              padding: '0.85rem 1rem',
                              marginBottom: '0.75rem',
                            }}
                          >
                            <h3 style={{ margin: '0 0 0.35rem', color: '#991b1b', fontSize: '0.98rem' }}>
                              {pendingCheques.length > 1
                                ? ar
                                  ? `الشيكات المطلوب مطابقتها واعتمادها (${pendingCheques.length})`
                                  : `Cheques awaiting match and approval (${pendingCheques.length})`
                                : ar
                                  ? 'الشيك المطلوب مطابقته واعتماده'
                                  : 'Cheque awaiting match and approval'}
                            </h3>
                            {pendingCheques.length > 1 ? (
                              <p style={{ margin: '0 0 0.55rem', color: '#9f1239', fontSize: '0.86rem' }}>
                                {ar
                                  ? 'كل شيك له بطاقة مستقلة. طابق كل صورة على حدة ثم اعتمد الاستلام أو أرجع الشيك.'
                                  : 'Each cheque has its own card. Match each photo separately, then approve receipt or return the cheque.'}
                              </p>
                            ) : null}
                            {awaitingAdmin ? (
                              <div
                                style={{
                                  border: '1px solid #b45309',
                                  background: '#fffbeb',
                                  borderRadius: '8px',
                                  padding: '0.65rem 0.75rem',
                                  marginBottom: '0.55rem',
                                  color: '#92400e',
                                }}
                              >
                                <strong>{ar ? 'أُعيد الشيك إلى الإدارة.' : 'The cheque was returned to management.'}</strong>{' '}
                                {ar
                                  ? 'بانتظار قرار الإدارة: إعادته للمحاسب أو للمستأجر. سجل الشيك والتعليقات ظاهر أدناه.'
                                  : 'Waiting for management to return it to the accountant or the tenant. The cheque log is below.'}
                                <div style={{ marginTop: '0.55rem' }}>
                                  <ChequeMatchHistory
                                    history={renewalReview.chequeMatch?.history ?? []}
                                    ar={ar}
                                  />
                                </div>
                              </div>
                            ) : null}
                            {renewalReview.chequeMatch?.status === 'returned_to_accountant' &&
                            renewalReview.chequeMatch.adminNote ? (
                              <div
                                style={{
                                  border: '1px solid #b45309',
                                  background: '#fffbeb',
                                  borderRadius: '8px',
                                  padding: '0.65rem 0.75rem',
                                  marginBottom: '0.55rem',
                                  color: '#92400e',
                                }}
                              >
                                <strong>{ar ? 'ملاحظة الإدارة بعد المراجعة:' : 'Management note after review:'}</strong>{' '}
                                {noteForLocale(renewalReview.chequeMatch.adminNote, ar ? 'ar' : 'en')}
                                {renewalReview.chequeMatch.adminName
                                  ? ` · ${renewalReview.chequeMatch.adminName}`
                                  : ''}
                              </div>
                            ) : null}
                            {pendingCheques.map((chq, index) => (
                              <div
                                key={chq.id}
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  gap: '0.65rem',
                                  padding: '0.65rem 0.75rem',
                                  border: '1px solid #f1a8b2',
                                  borderRadius: '8px',
                                  background: '#fff',
                                  marginBottom: '0.45rem',
                                }}
                              >
                                {chq.imageUrl && chq.imageContentType !== 'application/pdf' ? (
                                  <img
                                    src={chq.imageUrl}
                                    alt=""
                                    style={{
                                      width: '72px',
                                      height: '52px',
                                      objectFit: 'cover',
                                      borderRadius: '6px',
                                      border: '1px solid #fecdd3',
                                      background: '#fff1f2',
                                    }}
                                  />
                                ) : chq.imageUrl ? (
                                  <span
                                    style={{
                                      display: 'grid',
                                      placeItems: 'center',
                                      width: '72px',
                                      height: '52px',
                                      borderRadius: '6px',
                                      background: '#fff1f2',
                                      color: '#9f1239',
                                      fontWeight: 700,
                                      fontSize: '0.75rem',
                                    }}
                                  >
                                    PDF
                                  </span>
                                ) : null}
                                <div style={{ flex: '1 1 12rem', minWidth: 0 }}>
                                  {pendingCheques.length > 1 ? (
                                    <div style={{ color: '#9f1239', fontWeight: 700, fontSize: '0.78rem' }}>
                                      {ar
                                        ? `الشيك ${index + 1} من ${pendingCheques.length}`
                                        : `Cheque ${index + 1} of ${pendingCheques.length}`}
                                    </div>
                                  ) : null}
                                  <strong>{chq.chequeNumber}</strong>
                                  <div className="accounting-hub__muted">
                                    {ar ? 'الاستحقاق' : 'Due'} {chq.dueOn}
                                    {' · '}
                                    {money(chq.amountMinor, chq.currency, ar)}
                                    {' · '}
                                    {chqStatusAr(chq.reviewStatus)}
                                  </div>
                                </div>
                                {caps.manage || caps.post ? (
                                  <button
                                    type="button"
                                    className="button button--primary"
                                    style={{ background: '#9f1239', borderColor: '#9f1239', color: '#fff' }}
                                    onClick={() => openChequeMatch(chq)}
                                  >
                                    {awaitingAdmin
                                      ? ar
                                        ? 'سجل الشيك والتعليقات'
                                        : 'Cheque log and comments'
                                      : ar
                                        ? 'عرض ومطابقة الشيك'
                                        : 'Review & match cheque'}
                                  </button>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        ) : null}

                        <div className="accounting-form-section">
                          <h3>{ar ? 'تفاصيل العقد' : 'Contract details'}</h3>
                          <dl className="accounting-renewal-review__facts">
                            <div>
                              <dt>{ar ? 'المستأجر' : 'Tenant'}</dt>
                              <dd>{renewalReview.tenantName || '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'العقار' : 'Property'}</dt>
                              <dd>
                                {[renewalReview.propertyName, renewalReview.unitCode].filter(Boolean).join(' · ') ||
                                  '—'}
                              </dd>
                            </div>
                            <div>
                              <dt>{ar ? 'نهاية التجديد' : 'New end'}</dt>
                              <dd>{renewalReview.endsOn || '—'}</dd>
                            </div>
                          </dl>
                          {renewalReview.contractId ? (
                            <p>
                              <button
                                type="button"
                                className="button button--quiet"
                                onClick={() => {
                                  const cid = renewalReview.contractId!;
                                  setContractPreviewId(cid);
                                  setContractPreviewData(null);
                                  setContractPreviewLoading(true);
                                  void fetch(`/api/owner/accounting/contract-preview?id=${encodeURIComponent(cid)}`, {
                                    credentials: 'include',
                                  })
                                    .then((res) => (res.ok ? res.json() : null))
                                    .then((data) => setContractPreviewData(data))
                                    .catch(() => setContractPreviewData(null))
                                    .finally(() => setContractPreviewLoading(false));
                                }}
                              >
                                {ar ? 'عرض العقد (نافذة منبثقة)' : 'View contract (popup)'}
                              </button>
                            </p>
                          ) : null}
                        </div>

                        <div className="accounting-hub__form accounting-hub__form--modal" style={{ marginBottom: '0.75rem' }}>
                          <label>
                            {ar
                              ? 'ملاحظة المحاسب (اختياري — تُرفق عند اعتماد الإيجار أو مطابقة الشيك أو طلب الاستثناء)'
                              : 'Accountant note (optional — attached to rent approval, cheque matching, or exception)'}
                            <textarea
                              rows={3}
                              maxLength={NOTE_TRANSLATE_MAX}
                              value={renewalNote}
                              onChange={(event) => setRenewalNote(event.target.value)}
                              placeholder={
                                ar
                                  ? 'اختياري — يمكنك الاعتماد مباشرة بدون كتابة ملاحظة'
                                  : 'Optional — you can approve without entering a note'
                              }
                            />
                          </label>
                          <NoteTranslateBar
                            value={renewalNote}
                            onChange={setRenewalNote}
                            locale={locale}
                            max={NOTE_TRANSLATE_MAX}
                            disabled={busy}
                          />
                        </div>

                        <div className="accounting-form-section">
                          <h3>
                            {ar
                              ? `الفواتير المفتوحة على العقد (${openInvCount})`
                              : `Open invoices on lease (${openInvCount})`}
                          </h3>
                          {renewalReview.openInvoices?.length ? (
                            <div className="accounting-hub__table-wrap">
                              <table className="accounting-hub__table accounting-renewal-review__table">
                                <thead>
                                  <tr>
                                    <th>{ar ? 'نوع المعاملة' : 'Type'}</th>
                                    <th>{ar ? 'رقم الفاتورة' : 'Invoice'}</th>
                                    <th>{ar ? 'تاريخ الاستحقاق' : 'Due'}</th>
                                    <th className="num">{ar ? 'الإجمالي' : 'Total'}</th>
                                    <th className="num">{ar ? 'المبلغ المتبقي' : 'Open'}</th>
                                    <th>{ar ? 'الحالة' : 'Status'}</th>
                                    <th>{ar ? 'إجراء الاعتماد' : 'Approval action'}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {renewalReview.openInvoices.map((inv) => {
                                    const left = (
                                      BigInt(inv.totalMinor || '0') - BigInt(inv.paidMinor || '0')
                                    ).toString();
                                    return (
                                      <tr key={inv.id} style={{ background: '#fff5f5' }}>
                                        <td data-label={ar ? 'نوع المعاملة' : 'Type'} style={{ whiteSpace: 'nowrap' }}>
                                          <span
                                            style={{
                                              display: 'inline-block',
                                              padding: '0.15rem 0.5rem',
                                              borderRadius: '999px',
                                              fontSize: '0.78rem',
                                              fontWeight: 700,
                                              background: '#e0f2fe',
                                              color: '#0369a1',
                                            }}
                                          >
                                            {ar ? 'إيجار / فاتورة' : 'Rent / Invoice'}
                                          </span>
                                        </td>
                                        <td data-label={ar ? 'رقم الفاتورة' : 'Invoice'} style={{ whiteSpace: 'nowrap' }}>
                                          <strong>{inv.invoiceNumber}</strong>
                                          <AccountingFinancialDocumentsButton
                                            invoiceId={inv.id}
                                            invoiceNumber={inv.invoiceNumber}
                                            locale={locale === 'en' ? 'en' : 'ar'}
                                          />
                                        </td>
                                        <td data-label={ar ? 'تاريخ الاستحقاق' : 'Due'} style={{ whiteSpace: 'nowrap' }}>
                                          {inv.dueOn}
                                        </td>
                                        <td className="num" data-label={ar ? 'الإجمالي' : 'Total'} style={{ whiteSpace: 'nowrap' }}>
                                          {money(inv.totalMinor, inv.currency, ar)}
                                        </td>
                                        <td
                                          className="num"
                                          data-label={ar ? 'المبلغ المتبقي' : 'Open'}
                                          style={{ whiteSpace: 'nowrap', color: '#991b1b', fontWeight: 700 }}
                                        >
                                          {money(left, inv.currency, ar)}
                                        </td>
                                        <td
                                          data-label={ar ? 'الحالة' : 'Status'}
                                          style={{ whiteSpace: 'nowrap', color: '#991b1b', fontWeight: 600 }}
                                        >
                                          {invStatusAr(inv.status)}
                                          {inv.notes ? (
                                            <div className="accounting-hub__muted" style={{ whiteSpace: 'normal', fontWeight: 500 }}>
                                              {inv.notes}
                                            </div>
                                          ) : null}
                                        </td>
                                        <td data-label={ar ? 'إجراء الاعتماد' : 'Approval action'}>
                                          {caps.manage || caps.post ? (
                                            <div className="accounting-renewal-review__action">
                                            <AccountingRowMenu
                                              locale={locale}
                                              portal
                                              glyph="lines"
                                              zIndex={1100}
                                              label={ar ? 'إجراءات الفاتورة' : 'Invoice actions'}
                                            >
                                              <button
                                                type="button"
                                                role="menuitem"
                                                className="accounting-act accounting-act--approve"
                                                disabled={busyRowId === inv.id}
                                                onClick={() => {
                                                  const voucher = defaultReceiptVoucher(accounts, renewalReview);
                                                  setReceiptDebitId(voucher.debitAccountId);
                                                  setReceiptCreditId(voucher.creditAccountId);
                                                  setReceiptDate(voucher.occurredOn);
                                                  setReceiptDocumentNumber(inv.invoiceNumber);
                                                  loadReceiptDimensionAccounts('invoice', inv.id);
                                                  setInvoiceApproveNote('');
                                                  setInvoiceApproveFiles([]);
                                                  setInvoiceApproveModal({
                                                    id: inv.id,
                                                    invoiceNumber: inv.invoiceNumber,
                                                    dueOn: inv.dueOn,
                                                    leftMinor: left,
                                                    currency: inv.currency,
                                                  });
                                                }}
                                              >
                                                {ar ? 'اعتماد استلام الإيجار' : 'Approve rent receipt'}
                                              </button>
                                              {inv.invoiceNumber.startsWith('MNT-') ? (
                                                <MaintenancePaymentLinkButton
                                                  invoiceId={inv.id}
                                                  locale={locale}
                                                  menu
                                                />
                                              ) : null}
                                              <CollectionEventLogButton
                                                locale={locale}
                                                kind="invoice"
                                                id={inv.id}
                                                title={inv.invoiceNumber}
                                              />
                                              <RenewalCollectionActions
                                                locale={locale}
                                                kind="invoice"
                                                id={inv.id}
                                                title={`${inv.invoiceNumber} · ${renewalReview.tenantName || ''}`}
                                                detail={renewalReview.contractRef}
                                                dueOn={inv.dueOn}
                                                status={inv.status}
                                                disabled={busyRowId === inv.id}
                                                onError={(message) => setRenewalNotice(message)}
                                                onDone={(result) => {
                                                  setRenewalReview((prev) =>
                                                    prev
                                                      ? {
                                                          ...prev,
                                                          openInvoices: (prev.openInvoices ?? []).map((row) =>
                                                            row.id === inv.id
                                                              ? {
                                                                  ...row,
                                                                  dueOn: result.dueOn ?? row.dueOn,
                                                                  status: result.status ?? row.status,
                                                                  notes: result.notes ?? row.notes ?? null,
                                                                }
                                                              : row,
                                                          ),
                                                        }
                                                      : prev,
                                                  );
                                                  setRenewalNotice(
                                                    ar
                                                      ? `تم تسجيل الإجراء على الفاتورة ${inv.invoiceNumber}.`
                                                      : `Saved the action on invoice ${inv.invoiceNumber}.`,
                                                  );
                                                  void refreshAll({ silent: true, force: true });
                                                }}
                                              />
                                            </AccountingRowMenu>
                                            </div>
                                          ) : (
                                            '—'
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <p className="accounting-hub__muted">
                              {ar ? 'لا توجد فواتير مفتوحة — جاهز لاعتماد المحاسب.' : 'No open invoices — ready for accountant clearance.'}
                            </p>
                          )}
                          {renewalReview.settledInvoices?.length ? (
                            <div className="accounting-hub__table-wrap">
                              <table className="accounting-hub__table accounting-renewal-review__table">
                                <thead>
                                  <tr>
                                    <th>{ar ? 'نوع المعاملة' : 'Type'}</th>
                                    <th>{ar ? 'رقم الفاتورة' : 'Invoice'}</th>
                                    <th>{ar ? 'تاريخ الاستحقاق' : 'Due'}</th>
                                    <th className="num">{ar ? 'الإجمالي' : 'Total'}</th>
                                    <th className="num">{ar ? 'المبلغ المتبقي' : 'Open'}</th>
                                    <th>{ar ? 'الحالة' : 'Status'}</th>
                                    <th>{ar ? 'إجراء الاعتماد' : 'Approval action'}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {renewalReview.settledInvoices.map((inv) => {
                                    const left = (
                                      BigInt(inv.totalMinor || '0') - BigInt(inv.paidMinor || '0')
                                    ).toString();
                                    return (
                                      <tr key={inv.id}>
                                        <td data-label={ar ? 'نوع المعاملة' : 'Type'} style={{ whiteSpace: 'nowrap' }}>
                                          <span className="accounting-renewal-review__kind accounting-renewal-review__kind--settled">
                                            {ar ? 'فاتورة مسددة' : 'Settled invoice'}
                                          </span>
                                        </td>
                                        <td data-label={ar ? 'رقم الفاتورة' : 'Invoice'} style={{ whiteSpace: 'nowrap' }}>
                                          <strong>{inv.invoiceNumber}</strong>
                                          <AccountingFinancialDocumentsButton
                                            invoiceId={inv.id}
                                            invoiceNumber={inv.invoiceNumber}
                                            locale={locale === 'en' ? 'en' : 'ar'}
                                          />
                                        </td>
                                        <td data-label={ar ? 'تاريخ الاستحقاق' : 'Due'} style={{ whiteSpace: 'nowrap' }}>
                                          {inv.dueOn}
                                        </td>
                                        <td className="num" data-label={ar ? 'الإجمالي' : 'Total'} style={{ whiteSpace: 'nowrap' }}>
                                          {money(inv.totalMinor, inv.currency, ar)}
                                        </td>
                                        <td className="num" data-label={ar ? 'المبلغ المتبقي' : 'Open'} style={{ whiteSpace: 'nowrap' }}>
                                          {money(left, inv.currency, ar)}
                                        </td>
                                        <td data-label={ar ? 'الحالة' : 'Status'}>{invStatusAr(inv.status)}</td>
                                        <td data-label={ar ? 'إجراء الاعتماد' : 'Approval action'}>
                                          <div className="accounting-renewal-review__action">
                                            <AccountingRowMenu
                                              locale={locale}
                                              portal
                                              glyph="lines"
                                              zIndex={1100}
                                              label={ar ? 'سجل الفاتورة' : 'Invoice log'}
                                            >
                                              <CollectionEventLogButton
                                                locale={locale}
                                                kind="invoice"
                                                id={inv.id}
                                                title={inv.invoiceNumber}
                                              />
                                            </AccountingRowMenu>
                                          </div>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          ) : null}
                        </div>

                        <div className="accounting-form-section">
                          <h3>
                            {ar
                              ? `الشيكات المسجّلة على العقد (${renewalReview.cheques?.length ?? 0})`
                              : `Lease cheques (${renewalReview.cheques?.length ?? 0})`}
                          </h3>
                          {renewalReview.contractId && renewalReview.chequePhotos?.length ? (
                            <div style={{ margin: '0 0 0.55rem', display: 'grid', gap: '0.45rem' }}>
                              {renewalReview.chequePhotos.map((photo) => {
                                const href = `/api/owner/contracts/${encodeURIComponent(renewalReview.contractId!)}/renewal-documents/${encodeURIComponent(photo.code)}`;
                                return (
                                  <div
                                    key={photo.code}
                                    style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}
                                  >
                                    <a
                                      className="button button--secondary"
                                      href={href}
                                      target="_blank"
                                      rel="noreferrer"
                                    >
                                      {ar ? 'عرض صورة الشيك المرفوعة' : 'View uploaded cheque photo'}
                                    </a>
                                    {caps.replacePhotos ? (
                                      <StaffPhotoReplace
                                        ar={ar}
                                        href={href}
                                        uploadPath={href}
                                        fileName={photo.fileName}
                                        onReplaced={() => void refreshAll({ silent: true, force: true })}
                                      />
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}
                          {renewalReview.cheques?.length ? (
                            <div className="accounting-hub__table-wrap">
                              <table className="accounting-hub__table accounting-renewal-review__table">
                                <thead>
                                  <tr>
                                    <th>{ar ? 'نوع المعاملة' : 'Type'}</th>
                                    <th>{ar ? 'رقم الشيك' : 'Cheque #'}</th>
                                    <th>{ar ? 'البنك' : 'Bank'}</th>
                                    <th>{ar ? 'تاريخ الاستحقاق' : 'Due'}</th>
                                    <th className="num">{ar ? 'المبلغ' : 'Amount'}</th>
                                    <th>{ar ? 'الحالة' : 'Status'}</th>
                                    <th>{ar ? 'إجراء الاعتماد' : 'Approval action'}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {reviewCheques.map((chq) => {
                                    const isDep = /DEP/i.test(chq.chequeNumber);
                                    const isRent = /RENT/i.test(chq.chequeNumber);
                                    return (
                                      <tr
                                        key={chq.id}
                                        style={
                                          chq.reviewStatus === 'pending'
                                            ? {
                                                background: '#fff1f2',
                                                boxShadow: 'inset 0 0 0 2px #dc2626',
                                              }
                                            : undefined
                                        }
                                      >
                                        <td data-label={ar ? 'نوع المعاملة' : 'Type'} style={{ whiteSpace: 'nowrap' }}>
                                          <span
                                            style={{
                                              display: 'inline-block',
                                              padding: '0.15rem 0.5rem',
                                              borderRadius: '999px',
                                              fontSize: '0.78rem',
                                              fontWeight: 700,
                                              background: isDep ? '#f3e8ff' : '#fef3c7',
                                              color: isDep ? '#6b21a8' : '#92400e',
                                            }}
                                          >
                                            {isDep
                                              ? ar
                                                ? 'شيك تأمين'
                                                : 'Deposit cheque'
                                              : isRent
                                                ? ar
                                                  ? 'شيك إيجار'
                                                  : 'Rent cheque'
                                                : ar
                                                  ? 'شيك'
                                                  : 'Cheque'}
                                          </span>
                                        </td>
                                        <td data-label={ar ? 'رقم الشيك' : 'Cheque #'} style={{ whiteSpace: 'nowrap' }}>
                                          <strong>{chq.chequeNumber}</strong>
                                        </td>
                                        <td data-label={ar ? 'البنك' : 'Bank'}>{chq.bankName}</td>
                                        <td data-label={ar ? 'تاريخ الاستحقاق' : 'Due'} style={{ whiteSpace: 'nowrap' }}>
                                          {chq.dueOn}
                                        </td>
                                        <td className="num" data-label={ar ? 'المبلغ' : 'Amount'} style={{ whiteSpace: 'nowrap' }}>
                                          {money(chq.amountMinor, chq.currency, ar)}
                                        </td>
                                        <td
                                          data-label={ar ? 'الحالة' : 'Status'}
                                          style={{
                                            whiteSpace: 'nowrap',
                                            fontWeight: 600,
                                            color:
                                              chq.reviewStatus === 'pending'
                                                ? '#b45309'
                                                : chq.reviewStatus === 'bounced'
                                                  ? '#991b1b'
                                                  : '#166534',
                                          }}
                                        >
                                          {chqStatusAr(chq.reviewStatus)}
                                          {chq.reviewNotes ? (
                                            <div className="accounting-hub__muted" style={{ whiteSpace: 'normal', fontWeight: 500 }}>
                                              {chq.reviewNotes}
                                            </div>
                                          ) : null}
                                        </td>
                                        <td data-label={ar ? 'إجراء الاعتماد' : 'Approval action'}>
                                          {chq.reviewStatus === 'pending' && (caps.manage || caps.post) ? (
                                            <div className="accounting-renewal-review__action">
                                            <AccountingRowMenu
                                              locale={locale}
                                              portal
                                              glyph="lines"
                                              zIndex={1100}
                                              label={
                                                renewalReview.chequeMatch?.status === 'returned_to_admin'
                                                  ? ar
                                                    ? 'سجل الشيك'
                                                    : 'Cheque log'
                                                  : ar
                                                    ? 'إجراءات الشيك'
                                                    : 'Cheque actions'
                                              }
                                            >
                                              <button
                                                type="button"
                                                role="menuitem"
                                                className="accounting-act accounting-act--match"
                                                onClick={() => openChequeMatch(chq)}
                                              >
                                                {renewalReview.chequeMatch?.status === 'returned_to_admin'
                                                  ? ar
                                                    ? 'سجل الشيك والتعليقات'
                                                    : 'Cheque log and comments'
                                                  : ar
                                                    ? 'عرض ومطابقة الشيك'
                                                    : 'Review & match cheque'}
                                              </button>
                                              {renewalReview.chequeMatch?.status === 'returned_to_admin' ? null : (
                                              <>
                                              <CollectionEventLogButton
                                                locale={locale}
                                                kind="cheque"
                                                id={chq.id}
                                                title={chq.chequeNumber}
                                              />
                                              <RenewalCollectionActions
                                                locale={locale}
                                                kind="cheque"
                                                id={chq.id}
                                                title={`${chq.chequeNumber} · ${renewalReview.tenantName || ''}`}
                                                detail={[renewalReview.contractRef, chq.bankName]
                                                  .filter(Boolean)
                                                  .join(' · ')}
                                                dueOn={chq.dueOn}
                                                status={chq.reviewStatus}
                                                disabled={busyRowId === chq.id}
                                                onError={(message) => setRenewalNotice(message)}
                                                onDone={(result) => {
                                                  setRenewalReview((prev) =>
                                                    prev
                                                      ? {
                                                          ...prev,
                                                          cheques: (prev.cheques ?? []).map((row) =>
                                                            row.id === chq.id
                                                              ? {
                                                                  ...row,
                                                                  dueOn: result.dueOn ?? row.dueOn,
                                                                  reviewStatus:
                                                                    result.status ?? row.reviewStatus,
                                                                  reviewNotes:
                                                                    result.notes ?? row.reviewNotes ?? null,
                                                                }
                                                              : row,
                                                          ),
                                                        }
                                                      : prev,
                                                  );
                                                  setRenewalNotice(
                                                    ar
                                                      ? `تم تسجيل الإجراء على الشيك ${chq.chequeNumber}.`
                                                      : `Saved the action on cheque ${chq.chequeNumber}.`,
                                                  );
                                                  void refreshAll({ silent: true, force: true });
                                                }}
                                              />
                                              </>
                                              )}
                                            </AccountingRowMenu>
                                            </div>
                                          ) : (
                                            <div className="accounting-renewal-review__action">
                                              <span className="accounting-renewal-review__action-status">
                                                {ar ? 'تمت المطابقة ✓' : 'Matched ✓'}
                                              </span>
                                              <AccountingRowMenu
                                                locale={locale}
                                                portal
                                                glyph="lines"
                                                zIndex={1100}
                                                label={ar ? 'سجل الشيك' : 'Cheque log'}
                                              >
                                                <CollectionEventLogButton
                                                  locale={locale}
                                                  kind="cheque"
                                                  id={chq.id}
                                                  title={chq.chequeNumber}
                                                />
                                              </AccountingRowMenu>
                                            </div>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <p className="accounting-hub__muted">
                              {ar ? 'لا توجد شيكات مسجّلة على هذا العقد.' : 'No cheques registered on this lease.'}
                            </p>
                          )}
                        </div>
                      </>
                    );
                  })()}

                  <div className="accounting-hub__form accounting-hub__form--modal">
                    <label>
                      {ar ? 'ملاحظة المحاسب / سبب طلب الاستثناء' : 'Accountant note / exception reason'}
                      <textarea
                        rows={3}
                        maxLength={NOTE_TRANSLATE_MAX}
                        value={renewalNote}
                        onChange={(event) => setRenewalNote(event.target.value)}
                        placeholder={
                          ar
                            ? 'اختياري عند الاعتماد، ومفيد عند طلب استثناء المدير'
                            : 'Optional for clearance; helpful for manager exception'
                        }
                      />
                    </label>
                    <NoteTranslateBar
                      value={renewalNote}
                      onChange={setRenewalNote}
                      locale={locale}
                      max={NOTE_TRANSLATE_MAX}
                      disabled={busy}
                    />
                  </div>

                  {renewalNotice ? <p className="notice notice--info">{renewalNotice}</p> : null}
                  </div>

                  <div className="accounting-hub__actions">
                    {caps.manage || caps.post ? (
                      <>
                        <button
                          type="button"
                          className="button button--primary"
                          disabled={
                            busy ||
                            Boolean(renewalReview.openInvoices?.length) ||
                            renewalReview.chequeMatch?.status === 'returned_to_admin'
                          }
                          onClick={() => {
                            const target = renewalReview;
                            void (async () => {
                              setBusy(true);
                              setError(null);
                              setRenewalNotice(null);
                              try {
                                await browserMutation(`/v1/leasing/leases/${target.leaseId}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({
                                    action: 'confirm_renewal',
                                    ...(renewalNote.trim() ? { note: renewalNote.trim() } : {}),
                                  }),
                                });
                                setRenewalReview(null);
                                await refreshAll({ silent: true, force: true });
                              } catch (caught) {
                                const msg = caught instanceof Error ? caught.message : '';
                                setRenewalNotice(
                                  /open service\/rent invoices/i.test(msg)
                                    ? ar
                                      ? 'لا يمكن اعتماد المحاسب قبل تسوية الفواتير المفتوحة على العقد، أو أرسل طلب استثناء للمدير.'
                                      : 'Settle open lease invoices first, or request a manager exception.'
                                    : msg || (ar ? 'تعذر الاعتماد' : 'Approval failed'),
                                );
                              } finally {
                                setBusy(false);
                              }
                            })();
                          }}
                        >
                          {ar ? 'اعتماد المحاسب' : 'Accountant confirm'}
                        </button>
                        <button
                          type="button"
                          className="button button--quiet"
                          disabled={busy}
                          onClick={() => {
                            const target = renewalReview;
                            void (async () => {
                              setBusy(true);
                              setError(null);
                              setRenewalNotice(null);
                              try {
                                const res = await browserNextMutation<{
                                  reference?: string;
                                  alreadyRequested?: boolean;
                                }>('/api/owner/accounting/renewal-waive-request', {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    leaseId: target.leaseId,
                                    ...(renewalNote.trim() ? { note: renewalNote.trim() } : {}),
                                  }),
                                });
                                setRenewalNotice(
                                  ar
                                    ? res.alreadyRequested
                                      ? `تم إرسال طلب الاستثناء مسبقاً للمدير (${res.reference ?? ''}).`
                                      : `تم إرسال طلب الاستثناء للمدير بنجاح (${res.reference ?? ''}) وسيظهر في صفحة الاعتمادات.`
                                    : res.alreadyRequested
                                      ? `Manager exception already requested (${res.reference ?? ''}).`
                                      : `Manager exception sent (${res.reference ?? ''}) — visible in Approvals.`,
                                );
                                await refreshAll({ silent: true, force: true });
                              } catch (caught) {
                                setRenewalNotice(
                                  caught instanceof Error
                                    ? caught.message
                                    : ar
                                      ? 'تعذر إرسال طلب الاستثناء'
                                      : 'Could not send request',
                                );
                              } finally {
                                setBusy(false);
                              }
                            })();
                          }}
                        >
                          {ar ? 'طلب استثناء من المدير' : 'Request manager exception'}
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {invoiceApproveModal && renewalReview ? (
              <div
                className="accounting-hub__modal"
                role="dialog"
                aria-modal="true"
                aria-label={ar ? 'تأكيد اعتماد استلام الإيجار' : 'Confirm rent receipt approval'}
                style={{ zIndex: 1150 }}
              >
                <div className="accounting-hub__modal-card accounting-receipt-modal accounting-doc-modal">
                  <div className="accounting-hub__modal-head">
                    <h2>
                      {ar
                        ? `سند قبض — ${invoiceApproveModal.invoiceNumber}`
                        : `Receipt voucher — ${invoiceApproveModal.invoiceNumber}`}
                    </h2>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => setInvoiceApproveModal(null)}
                    >
                      {ar ? 'إغلاق' : 'Close'}
                    </button>
                  </div>

                  <AccountingSerialFields
                    locale={locale}
                    serial={nextReceiptReference}
                    documentNumber={receiptDocumentNumber}
                    onDocumentNumber={setReceiptDocumentNumber}
                    disabled={busyRowId === invoiceApproveModal.id}
                  />

                  <dl className="accounting-receipt-facts">
                    <div>
                      <dt>{ar ? 'المستأجر' : 'Tenant'}</dt>
                      <dd>{renewalReview.tenantName || '—'}</dd>
                    </div>
                    <div>
                      <dt>{ar ? 'العقار / الوحدة' : 'Property / unit'}</dt>
                      <dd>
                        {[renewalReview.propertyName, renewalReview.unitName || renewalReview.unitCode]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt>{ar ? 'الاستحقاق' : 'Due'}</dt>
                      <dd>{invoiceApproveModal.dueOn}</dd>
                    </div>
                    <div className="is-amount">
                      <dt>{ar ? 'مبلغ السند' : 'Voucher amount'}</dt>
                      <dd>{money(invoiceApproveModal.leftMinor, invoiceApproveModal.currency, ar)}</dd>
                    </div>
                  </dl>

                  <ReceiptVoucherFields
                    locale={locale}
                    accounts={accounts}
                    debitAccountId={receiptDebitId}
                    creditAccountId={receiptCreditId}
                    occurredOn={receiptDate}
                    ownerName={receiptOwnerName}
                    amountLabel={money(invoiceApproveModal.leftMinor, invoiceApproveModal.currency, ar)}
                    disabled={busyRowId === invoiceApproveModal.id}
                    onDebitAccountId={setReceiptDebitId}
                    onCreditAccountId={setReceiptCreditId}
                    onOccurredOn={setReceiptDate}
                  />

                  <div className="accounting-hub__form accounting-hub__form--modal">
                    <NoteAttachmentField
                      locale={locale}
                      files={invoiceApproveFiles}
                      onChange={setInvoiceApproveFiles}
                    />
                    <details className="accounting-optional-details">
                      <summary>{ar ? 'ملاحظات' : 'Notes'}</summary>
                      <div className="accounting-optional-details__body">
                        <label>
                          {ar ? 'ملاحظات سند القبض' : 'Receipt notes'}
                          <textarea
                            rows={2}
                            maxLength={NOTE_TRANSLATE_MAX}
                            value={invoiceApproveNote}
                            onChange={(event) => setInvoiceApproveNote(event.target.value)}
                            placeholder={
                              ar
                                ? 'مثال: تم التحقق من التحويل البنكي / الإيصال'
                                : 'e.g. Verified bank transfer / receipt'
                            }
                          />
                        </label>
                        <NoteTranslateBar
                          value={invoiceApproveNote}
                          onChange={setInvoiceApproveNote}
                          locale={locale}
                          max={NOTE_TRANSLATE_MAX}
                          disabled={busyRowId === invoiceApproveModal.id}
                        />
                      </div>
                    </details>
                  </div>

                  <div className="accounting-hub__actions">
                    <button
                      type="button"
                      className="button button--primary"
                      style={{ background: '#0f766e', borderColor: '#0f766e', color: '#fff' }}
                      disabled={
                        busyRowId === invoiceApproveModal.id ||
                        !receiptVoucherReady({
                          debitAccountId: receiptDebitId,
                          creditAccountId: receiptCreditId,
                          occurredOn: receiptDate,
                        })
                      }
                      onClick={() => {
                        const target = invoiceApproveModal;
                        const note = invoiceApproveNote.trim() || undefined;
                        void (async () => {
                          setBusyRowId(target.id);
                          setRenewalNotice(null);
                          try {
                            const attachments = await filesToNoteAttachments(invoiceApproveFiles);
                            await browserNextMutation('/api/owner/accounting/quick-approve', {
                              method: 'POST',
                              body: JSON.stringify({
                                kind: 'invoice',
                                id: target.id,
                                debitAccountId: receiptDebitId,
                                creditAccountId: receiptCreditId,
                                occurredOn: receiptDate,
                                ...(receiptDocumentNumber.trim()
                                  ? { documentNumber: receiptDocumentNumber.trim() }
                                  : {}),
                                ...(note ? { note } : {}),
                                ...(attachments.length ? { attachments } : {}),
                              }),
                            });
                            setRenewalReview((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    openInvoices: (prev.openInvoices ?? []).filter(
                                      (x) => x.id !== target.id,
                                    ),
                                    settledInvoices: [
                                      ...(prev.settledInvoices ?? []),
                                      ...((prev.openInvoices ?? [])
                                        .filter((x) => x.id === target.id)
                                        .map((x) => ({ ...x, status: 'paid', paidMinor: x.totalMinor }))),
                                    ],
                                  }
                                : prev,
                            );
                            setInvoiceApproveModal(null);
                            setInvoiceApproveNote('');
                            setInvoiceApproveFiles([]);
                            setRenewalNotice(
                              ar
                                ? `تم اعتماد استلام الإيجار وتسوية الفاتورة ${target.invoiceNumber}.`
                                : `Approved rent receipt for ${target.invoiceNumber}.`,
                            );
                            void refreshAll({ silent: true, force: true });
                          } catch (err) {
                            setRenewalNotice(
                              err instanceof ApiError
                                ? err.message
                                : ar
                                  ? 'تعذر تسجيل قبض الفاتورة.'
                                  : 'Failed to settle invoice.',
                            );
                          } finally {
                            setBusyRowId(null);
                          }
                        })();
                      }}
                    >
                      {busyRowId === invoiceApproveModal.id
                        ? ar
                          ? 'جارٍ الاعتماد...'
                          : 'Approving...'
                        : ar
                          ? 'اعتماد سند القبض'
                          : 'Approve receipt voucher'}
                    </button>
                    <AccountingRowMenu
                      locale={locale}
                      portal
                      compact
                      glyph="lines"
                      zIndex={1180}
                      label={ar ? 'إجراءات أخرى للفاتورة' : 'Other invoice actions'}
                    >
                      <RenewalCollectionActions
                        locale={locale}
                        kind="invoice"
                        id={invoiceApproveModal.id}
                        title={`${invoiceApproveModal.invoiceNumber} · ${renewalReview.tenantName || ''}`}
                        detail={renewalReview.contractRef}
                        dueOn={invoiceApproveModal.dueOn}
                        status="issued"
                        disabled={busyRowId === invoiceApproveModal.id}
                        onError={(message) => setRenewalNotice(message)}
                        onDone={(result) => {
                          setRenewalReview((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  openInvoices: (prev.openInvoices ?? []).map((row) =>
                                    row.id === invoiceApproveModal.id
                                      ? {
                                          ...row,
                                          dueOn: result.dueOn ?? row.dueOn,
                                          status: result.status ?? row.status,
                                          notes: result.notes ?? row.notes ?? null,
                                        }
                                      : row,
                                  ),
                                }
                              : prev,
                          );
                          setInvoiceApproveModal(null);
                          setRenewalNotice(
                            ar
                              ? `تم تسجيل الإجراء على الفاتورة ${invoiceApproveModal.invoiceNumber}.`
                              : `Saved the action on invoice ${invoiceApproveModal.invoiceNumber}.`,
                          );
                          void refreshAll({ silent: true, force: true });
                        }}
                      />
                    </AccountingRowMenu>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => setInvoiceApproveModal(null)}
                    >
                      {ar ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {chequeMatchModal && renewalReview ? (
              <div
                className="accounting-hub__modal"
                role="dialog"
                aria-modal="true"
                aria-label={ar ? 'مراجعة ومطابقة الشيك مع الأصل' : 'Review & match physical cheque'}
                style={{ zIndex: 1150 }}
              >
                <div className="accounting-hub__modal-card accounting-cheque-match accounting-doc-modal">
                  <div className="accounting-hub__modal-head">
                    <h2>
                      {renewalReview.chequeMatch?.status === 'returned_to_admin'
                        ? ar
                          ? `سجل الشيك ${chequeMatchModal.chequeNumber}`
                          : `Cheque log ${chequeMatchModal.chequeNumber}`
                        : ar
                          ? `مراجعة ومطابقة الشيك ${chequeMatchModal.chequeNumber}`
                          : `Review & match cheque ${chequeMatchModal.chequeNumber}`}
                    </h2>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => {
                        setChequePhotoPreview(null);
                        setChequeRejectOpen(false);
                        setChequeMatchConfirm(null);
                        setChequeMatchModal(null);
                      }}
                    >
                      {ar ? 'إغلاق' : 'Close'}
                    </button>
                  </div>

                  {chequeMatchConfirm ? (
                    <p className="accounting-cheque-match__confirm" role="status">
                      {chequeMatchConfirm}
                    </p>
                  ) : (
                    <div className="accounting-cheque-match__lead">
                      {renewalReview.chequeMatch?.status === 'returned_to_admin'
                        ? ar
                          ? 'رُفض هذا الشيك وأُعيد إلى الإدارة. لا يمكن الاعتماد أو الرفض حتى تقرر الإدارة. يظهر أدناه سجل الشيك والتعليقات.'
                          : 'This cheque was rejected and returned to management. Approve and reject stay hidden until management decides. The cheque log is below.'
                        : ar
                          ? 'يُرجى مطابقة بيانات الشيك وصورته مع الشيك الورقي الأصلي الذي في يدك قبل تأكيد الاستلام والاعتماد.'
                          : 'Please match the cheque details and uploaded image against the physical cheque in hand before approving receipt.'}
                    </div>
                  )}

                  <AccountingSerialFields
                    locale={locale}
                    serial={nextReceiptReference}
                    documentNumber={chequeDocumentNumber || chequeMatchModal.chequeNumber}
                    onDocumentNumber={setChequeDocumentNumber}
                    disabled={busyRowId === chequeMatchModal.id}
                  />

                  <div className="accounting-cheque-match__body">
                    <div className="accounting-cheque-match__doc">
                      <h3>{ar ? 'صورة الشيك المرفوعة' : 'Uploaded cheque image'}</h3>
                      {chequeMatchModal.loading ? (
                        <p className="accounting-hub__muted">
                          {ar ? 'جارٍ تجهيز صورة الشيك...' : 'Preparing cheque image...'}
                        </p>
                      ) : chequeMatchModal.imageUrl ? (
                        <>
                          {chequeMatchModal.imageContentType === 'application/pdf' ? (
                            <button
                              type="button"
                              className="button button--secondary"
                              onClick={() =>
                                setChequePhotoPreview({
                                  href: chequeMatchModal.imageUrl!,
                                  label: chequeMatchModal.chequeNumber,
                                })
                              }
                            >
                              {ar ? 'عرض صورة الشيك' : 'Open cheque image'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="accounting-cheque-match__photo"
                              onClick={() =>
                                setChequePhotoPreview({
                                  href: chequeMatchModal.imageUrl!,
                                  label: ar
                                    ? `صورة الشيك ${chequeMatchModal.chequeNumber}`
                                    : `Cheque photo ${chequeMatchModal.chequeNumber}`,
                                })
                              }
                            >
                              <img src={chequeMatchModal.imageUrl} alt={chequeMatchModal.chequeNumber} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="button button--secondary"
                            onClick={() =>
                              setChequePhotoPreview({
                                href: chequeMatchModal.imageUrl!,
                                label: ar
                                  ? `صورة الشيك ${chequeMatchModal.chequeNumber}`
                                  : `Cheque photo ${chequeMatchModal.chequeNumber}`,
                                details: (
                                  <span>
                                    {chequeMatchModal.dueOn} · {money(chequeMatchModal.amountMinor, chequeMatchModal.currency, ar)}
                                  </span>
                                ),
                              })
                            }
                          >
                            {ar ? 'تكبير وعرض كامل' : 'Zoom and full view'}
                          </button>
                          {caps.replacePhotos &&
                          renewalReview.contractId &&
                          chequeMatchModal.photoCode &&
                          chequeMatchModal.imageUrl ? (
                            <StaffPhotoReplace
                              ar={ar}
                              href={chequeMatchModal.imageUrl}
                              uploadPath={`/api/owner/contracts/${encodeURIComponent(renewalReview.contractId)}/renewal-documents/${encodeURIComponent(chequeMatchModal.photoCode)}`}
                              fileName={`${chequeMatchModal.chequeNumber}.jpg`}
                              disabled={busyRowId === chequeMatchModal.id}
                              onReplaced={() => {
                                setChequeMatchModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        imageUrl: `${prev.imageUrl?.split('&t=')[0] ?? ''}&t=${Date.now()}`,
                                      }
                                    : prev,
                                );
                                void refreshAll({ silent: true, force: true });
                              }}
                            />
                          ) : null}
                        </>
                      ) : (
                        <p className="accounting-cheque-match__missing">
                          {ar
                            ? 'لم يقم المستأجر برفع صورة هذا الشيك بعد — لا يظهر زر الاعتماد إلا بعد رفع صورة الشيك من قبل المستأجر.'
                            : 'The tenant has not uploaded an image for this cheque yet — approval is only available after the cheque image is uploaded.'}
                        </p>
                      )}
                    </div>

                    <div className="accounting-cheque-match__side">
                      <div className="accounting-form-section">
                        <h3>{ar ? 'تفاصيل الشيك' : 'Cheque details'}</h3>
                        <dl className="accounting-cheque-match__facts">
                          <div>
                            <dt>{ar ? 'رقم الشيك' : 'Cheque #'}</dt>
                            <dd>{chequeMatchModal.chequeNumber}</dd>
                          </div>
                          <div>
                            <dt>{ar ? 'البنك' : 'Bank'}</dt>
                            <dd>{chequeMatchModal.bankName}</dd>
                          </div>
                          <div>
                            <dt>{ar ? 'تاريخ الاستحقاق' : 'Due date'}</dt>
                            <dd>{chequeMatchModal.dueOn}</dd>
                          </div>
                          <div>
                            <dt>{ar ? 'المبلغ' : 'Amount'}</dt>
                            <dd>{money(chequeMatchModal.amountMinor, chequeMatchModal.currency, ar)}</dd>
                          </div>
                          <div>
                            <dt>{ar ? 'العقد' : 'Contract'}</dt>
                            <dd>{renewalReview.contractRef}</dd>
                          </div>
                          <div>
                            <dt>{ar ? 'المستأجر' : 'Tenant'}</dt>
                            <dd>{renewalReview.tenantName || '—'}</dd>
                          </div>
                        </dl>
                      </div>

                      {renewalReview.chequeMatch?.status === 'returned_to_accountant' &&
                      renewalReview.chequeMatch.chequeId === chequeMatchModal.id &&
                      renewalReview.chequeMatch.adminNote ? (
                        <p className="accounting-cheque-match__admin-note">
                          <strong>{ar ? 'ملاحظة الإدارة:' : 'Management note:'}</strong>{' '}
                          {noteForLocale(renewalReview.chequeMatch.adminNote, ar ? 'ar' : 'en')}
                        </p>
                      ) : null}

                      {renewalReview.chequeMatch?.history?.length ? (
                        <div className="accounting-cheque-match__admin-note">
                          <strong>{ar ? 'سجل الشيك والتعليقات' : 'Cheque log and comments'}</strong>
                          <div style={{ marginTop: '0.45rem' }}>
                            <ChequeMatchHistory history={renewalReview.chequeMatch.history} ar={ar} />
                          </div>
                        </div>
                      ) : null}

                      {chequeMatchModal.imageUrl &&
                      !chequeMatchConfirm &&
                      renewalReview.chequeMatch?.status !== 'returned_to_admin' ? (
                        <>
                        <ReceiptVoucherFields
                          locale={locale}
                          accounts={accounts}
                          debitAccountId={receiptDebitId}
                          creditAccountId={receiptCreditId}
                          occurredOn={receiptDate}
                          ownerName={receiptOwnerName}
                          amountLabel={money(chequeMatchModal.amountMinor, chequeMatchModal.currency, ar)}
                          disabled={busyRowId === chequeMatchModal.id}
                          onDebitAccountId={setReceiptDebitId}
                          onCreditAccountId={setReceiptCreditId}
                          onOccurredOn={setReceiptDate}
                        />
                        <div className="accounting-hub__form accounting-hub__form--modal">
                          <NoteAttachmentField
                            locale={locale}
                            files={chequeMatchFiles}
                            onChange={setChequeMatchFiles}
                          />
                          <details className="accounting-optional-details">
                            <summary>{ar ? 'ملاحظات' : 'Notes'}</summary>
                            <div className="accounting-optional-details__body">
                              <label>
                                {ar ? 'ملاحظات سند القبض' : 'Receipt notes'}
                                <textarea
                                  rows={2}
                                  maxLength={NOTE_TRANSLATE_MAX}
                                  value={chequeMatchNote}
                                  onChange={(event) => setChequeMatchNote(event.target.value)}
                                  placeholder={
                                    ar
                                      ? 'مثال: تمت المطابقة مع الشيك الورقي الأصلي واستلامه'
                                      : 'e.g. Verified against physical cheque and received'
                                  }
                                />
                              </label>
                              <NoteTranslateBar
                                value={chequeMatchNote}
                                onChange={setChequeMatchNote}
                                locale={locale}
                                max={NOTE_TRANSLATE_MAX}
                                disabled={busyRowId === chequeMatchModal.id}
                              />
                            </div>
                          </details>
                        </div>
                        </>
                      ) : null}

                      <div className="accounting-hub__actions accounting-cheque-match__actions">
                        {!chequeMatchModal.loading &&
                        chequeMatchModal.imageUrl &&
                        !chequeMatchConfirm &&
                        renewalReview.chequeMatch?.status !== 'returned_to_admin' ? (
                          <button
                            type="button"
                            className="button button--primary"
                            style={{ background: '#0f766e', borderColor: '#0f766e', color: '#fff' }}
                            disabled={
                              busyRowId === chequeMatchModal.id ||
                              !receiptVoucherReady({
                                debitAccountId: receiptDebitId,
                                creditAccountId: receiptCreditId,
                                occurredOn: receiptDate,
                              })
                            }
                            onClick={() => approveChequeMatch()}
                          >
                            {busyRowId === chequeMatchModal.id
                              ? ar
                                ? 'جارٍ الاعتماد...'
                                : 'Approving...'
                              : ar
                                ? 'اعتماد سند قبض الشيك'
                                : 'Approve cheque receipt voucher'}
                          </button>
                        ) : null}
                        {caps.post &&
                        !chequeMatchConfirm &&
                        renewalReview.chequeMatch?.status !== 'returned_to_admin' ? (
                          <button
                            type="button"
                            className="button"
                            style={{ background: '#9f1239', borderColor: '#9f1239', color: '#fff' }}
                            disabled={busyRowId === chequeMatchModal.id}
                            onClick={() => {
                              setChequeReturnError(null);
                              setChequeRejectOpen(true);
                            }}
                          >
                            {ar ? 'رفض الشيك' : 'Reject cheque'}
                          </button>
                        ) : null}
                        {renewalReview.chequeMatch?.status === 'returned_to_admin' ? null : (
                        <AccountingRowMenu
                          locale={locale}
                          portal
                          compact
                          glyph="lines"
                          zIndex={1180}
                          label={ar ? 'إجراءات أخرى للشيك' : 'Other cheque actions'}
                        >
                          <RenewalCollectionActions
                            locale={locale}
                            kind="cheque"
                            id={chequeMatchModal.id}
                            title={`${chequeMatchModal.chequeNumber} · ${renewalReview.tenantName || ''}`}
                            detail={[renewalReview.contractRef, chequeMatchModal.bankName]
                              .filter(Boolean)
                              .join(' · ')}
                            dueOn={chequeMatchModal.dueOn}
                            status={chequeMatchModal.reviewStatus}
                            disabled={busyRowId === chequeMatchModal.id || Boolean(chequeMatchConfirm)}
                            onError={(message) => setRenewalNotice(message)}
                            onDone={(result) => {
                              setRenewalReview((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      cheques: (prev.cheques ?? []).map((row) =>
                                        row.id === chequeMatchModal.id
                                          ? {
                                              ...row,
                                              dueOn: result.dueOn ?? row.dueOn,
                                              reviewStatus: result.status ?? row.reviewStatus,
                                              reviewNotes: result.notes ?? row.reviewNotes ?? null,
                                            }
                                          : row,
                                      ),
                                    }
                                  : prev,
                              );
                              setChequeMatchModal(null);
                              setRenewalNotice(
                                ar
                                  ? `تم تسجيل الإجراء على الشيك ${chequeMatchModal.chequeNumber}.`
                                  : `Saved the action on cheque ${chequeMatchModal.chequeNumber}.`,
                              );
                              void refreshAll({ silent: true, force: true });
                            }}
                          />
                        </AccountingRowMenu>
                        )}
                        <button
                          type="button"
                          className="button button--quiet"
                          onClick={() => {
                            setChequePhotoPreview(null);
                            setChequeRejectOpen(false);
                            setChequeMatchConfirm(null);
                            setChequeMatchModal(null);
                          }}
                        >
                          {ar ? 'إغلاق' : 'Close'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {chequePhotoPreview ? (
              <FilePreviewDialog
                file={{
                  ...chequePhotoPreview,
                  actions:
                    chequeMatchModal?.imageUrl &&
                    !chequeMatchConfirm &&
                    renewalReview?.chequeMatch?.status !== 'returned_to_admin' ? (
                      <>
                        <button
                          type="button"
                          className="file-preview__button renewal-docs-review__approve"
                          disabled={busyRowId === chequeMatchModal.id}
                          onClick={() => approveChequeMatch()}
                        >
                          {ar ? 'اعتماد' : 'Approve'}
                        </button>
                        {caps.post ? (
                          <button
                            type="button"
                            className="file-preview__button renewal-docs-review__reject"
                            disabled={busyRowId === chequeMatchModal.id}
                            onClick={() => {
                              setChequePhotoPreview(null);
                              setChequeReturnError(null);
                              setChequeRejectOpen(true);
                            }}
                          >
                            {ar ? 'رفض' : 'Reject'}
                          </button>
                        ) : null}
                      </>
                    ) : undefined,
                }}
                ar={ar}
                zIndex={1300}
                onClose={() => setChequePhotoPreview(null)}
              />
            ) : null}

            {chequeRejectOpen && chequeMatchModal ? (
              <div
                className="accounting-hub__modal"
                role="dialog"
                aria-modal="true"
                aria-label={ar ? 'ملاحظة رفض الشيك' : 'Cheque rejection note'}
                style={{ zIndex: 1460 }}
              >
                <div className="accounting-hub__modal-card accounting-cheque-reject accounting-doc-modal">
                  <div className="accounting-hub__modal-head">
                    <h2>{ar ? 'رفض الشيك وإرجاعه إلى الإدارة' : 'Reject the cheque and return it to management'}</h2>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => setChequeRejectOpen(false)}
                    >
                      {ar ? 'إغلاق' : 'Close'}
                    </button>
                  </div>
                  <AccountingSerialFields
                    locale={locale}
                    serial={nextReceiptReference}
                    documentNumber={chequeDocumentNumber || chequeMatchModal.chequeNumber}
                    onDocumentNumber={setChequeDocumentNumber}
                  />
                  <p className="accounting-hub__muted">
                    {ar
                      ? `اكتب سبب رفض الشيك ${chequeMatchModal.chequeNumber}. يصل الطلب إلى الإدارة مع ملاحظتك.`
                      : `Write why cheque ${chequeMatchModal.chequeNumber} is rejected. The request goes to management with your note.`}
                  </p>
                  <label>
                    {ar ? 'ملاحظة الرفض (مطلوبة)' : 'Rejection note (required)'}
                    <textarea
                      value={chequeReturnNote}
                      onChange={(event) => {
                        setChequeReturnNote(event.target.value);
                        setChequeReturnError(null);
                      }}
                      rows={4}
                      maxLength={NOTE_TRANSLATE_MAX}
                      placeholder={
                        ar
                          ? 'مثال: رقم الشيك في الصورة لا يطابق الشيك الورقي'
                          : 'e.g. The cheque number on the photo does not match the physical cheque'
                      }
                    />
                  </label>
                  <NoteTranslateBar
                    value={chequeReturnNote}
                    onChange={(next) => {
                      setChequeReturnNote(next);
                      setChequeReturnError(null);
                    }}
                    locale={locale}
                    max={NOTE_TRANSLATE_MAX}
                    disabled={busyRowId === chequeMatchModal.id}
                  />
                  {chequeReturnError ? (
                    <p role="alert" className="accounting-cheque-match__error">
                      {chequeReturnError}
                    </p>
                  ) : null}
                  <div className="accounting-hub__actions">
                    <button
                      type="button"
                      className="button"
                      style={{ background: '#9f1239', borderColor: '#9f1239', color: '#fff' }}
                      disabled={busyRowId === chequeMatchModal.id}
                      onClick={() => submitChequeReturn()}
                    >
                      {busyRowId === chequeMatchModal.id
                        ? ar
                          ? 'جارٍ الإرسال...'
                          : 'Sending...'
                        : ar
                          ? 'إرسال الرفض إلى الإدارة'
                          : 'Send rejection to management'}
                    </button>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => setChequeRejectOpen(false)}
                    >
                      {ar ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {contractPreviewId && renewalReview ? (
              <div
                className="accounting-hub__modal"
                role="dialog"
                aria-modal="true"
                aria-label={ar ? 'عرض العقد' : 'Contract view'}
                style={{ zIndex: 1100 }}
              >
                <div
                  className="accounting-hub__modal-card accounting-doc-modal"
                >
                  <div className="accounting-hub__modal-head">
                    <h2>
                      {ar
                        ? `مستند العقد ${contractPreviewData?.reference || renewalReview.contractRef}`
                        : `Contract ${contractPreviewData?.reference || renewalReview.contractRef}`}
                    </h2>
                    <button
                      type="button"
                      className="button button--quiet"
                      onClick={() => {
                        setContractPreviewId(null);
                        setContractPreviewData(null);
                      }}
                    >
                      {ar ? 'إغلاق' : 'Close'}
                    </button>
                  </div>
                  <AccountingSerialFields
                    locale={locale}
                    serial={nextReceiptReference}
                    documentNumber={
                      contractPreviewData?.reference || renewalReview.contractRef
                    }
                  />
                  {contractPreviewLoading ? (
                    <p className="accounting-hub__muted">
                      {ar ? 'جارٍ تحميل وثيقة العقد...' : 'Loading contract document...'}
                    </p>
                  ) : (
                    (() => {
                      const p = (contractPreviewData?.payload ?? {}) as Record<string, unknown>;
                      const str = (k: string) =>
                        p[k] !== null && p[k] !== undefined && String(p[k]).trim() !== ''
                          ? String(p[k])
                          : null;
                      const payMethodMap: Record<string, string> = {
                        bank_transfer: 'تحويل بنكي',
                        cheque: 'شيكات',
                        cheques: 'شيكات',
                        cash: 'نقداً',
                        card: 'بطاقة بنكية',
                        online: 'دفع إلكتروني',
                      };
                      const freqMap: Record<string, string> = {
                        monthly: 'شهري',
                        quarterly: 'ربع سنوي',
                        semi_annual: 'نصف سنوي',
                        yearly: 'سنوي',
                        annual: 'سنوي',
                      };
                      const rawMethod = str('paymentMethod') ?? '';
                      const rawFreq = str('paymentFrequency') ?? '';
                      const methodLabel = ar ? (payMethodMap[rawMethod] ?? (rawMethod || '—')) : (rawMethod || '—');
                      const freqLabel = ar ? (freqMap[rawFreq] ?? (rawFreq || '—')) : (rawFreq || '—');
                      const startsOn = str('startsOn') ?? '—';
                      const endsOn = str('endsOn') ?? renewalReview.endsOn ?? '—';
                      const months = str('months');
                      const billingDay = str('billingDay');
                      const graceDays = str('graceDays');
                      const graceAsDiscount = p.graceAsDiscount === true;
                      const rentMinor = str('rentMinor') ?? str('monthlyRentMinor');
                      const depositMinor = str('depositMinor') ?? str('securityDepositMinor');
                      const currency = str('currency') ?? 'OMR';
                      const specialTerms = str('specialTerms') ?? str('notes') ?? str('terms');

                      return (
                        <div
                          style={{
                            border: '1px solid #cbd5e1',
                            borderRadius: '10px',
                            background: '#fff',
                            padding: '1.5rem 1.75rem',
                            lineHeight: 1.9,
                            color: '#0f172a',
                          }}
                        >
                          <div
                            style={{
                              textAlign: 'center',
                              borderBottom: '2px solid #0f766e',
                              paddingBottom: '0.85rem',
                              marginBottom: '1.1rem',
                            }}
                          >
                            <h3 style={{ margin: 0, fontSize: '1.25rem', color: '#0f766e' }}>
                              {contractPreviewData?.kind === 'renewal'
                                ? ar
                                  ? 'وثيقة تجديد عقد إيجار'
                                  : 'Lease Renewal Contract'
                                : ar
                                  ? 'وثيقة عقد إيجار'
                                  : 'Lease Contract'}
                            </h3>
                            <p style={{ margin: '0.25rem 0 0', fontSize: '0.9rem', color: '#475569' }}>
                              {ar ? 'رقم العقد:' : 'Contract No:'}{' '}
                              <strong>{contractPreviewData?.reference || renewalReview.contractRef}</strong>
                            </p>
                          </div>

                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                              gap: '0.75rem',
                              marginBottom: '1rem',
                            }}
                          >
                            <div
                              style={{
                                background: '#f8fafc',
                                border: '1px solid #e2e8f0',
                                borderRadius: '8px',
                                padding: '0.75rem 1rem',
                              }}
                            >
                              <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 700 }}>
                                {ar ? 'الطرف الأول (المؤجر / المالك)' : 'First Party (Lessor / Owner)'}
                              </div>
                              <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                                {contractPreviewData?.owner?.fullName || '—'}
                              </div>
                              {contractPreviewData?.owner?.phone ? (
                                <div style={{ fontSize: '0.86rem', color: '#475569' }}>
                                  {ar ? 'الهاتف:' : 'Phone:'} {contractPreviewData.owner.phone}
                                </div>
                              ) : null}
                            </div>

                            <div
                              style={{
                                background: '#f8fafc',
                                border: '1px solid #e2e8f0',
                                borderRadius: '8px',
                                padding: '0.75rem 1rem',
                              }}
                            >
                              <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 700 }}>
                                {ar ? 'الطرف الثاني (المستأجر)' : 'Second Party (Tenant)'}
                              </div>
                              <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                                {contractPreviewData?.tenant?.fullName || renewalReview.tenantName || '—'}
                              </div>
                              {contractPreviewData?.tenant?.phone ? (
                                <div style={{ fontSize: '0.86rem', color: '#475569' }}>
                                  {ar ? 'الهاتف:' : 'Phone:'} {contractPreviewData.tenant.phone}
                                </div>
                              ) : null}
                            </div>
                          </div>

                          <div style={{ marginBottom: '1rem' }}>
                            <h4 style={{ margin: '0 0 0.4rem', color: '#0f766e', fontSize: '0.98rem' }}>
                              {ar ? 'أولاً: بيانات العين المؤجرة' : '1. Leased Property'}
                            </h4>
                            <p style={{ margin: 0 }}>
                              {ar ? 'العقار والوحدة:' : 'Property & Unit:'}{' '}
                              <strong>
                                {[
                                  ar
                                    ? contractPreviewData?.propertyNameAr || renewalReview.propertyName
                                    : contractPreviewData?.propertyNameEn || renewalReview.propertyName,
                                  contractPreviewData?.unitCode || renewalReview.unitCode,
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || '—'}
                              </strong>
                            </p>
                          </div>

                          <div style={{ marginBottom: '1rem' }}>
                            <h4 style={{ margin: '0 0 0.4rem', color: '#0f766e', fontSize: '0.98rem' }}>
                              {ar ? 'ثانياً: مدة العقد والشروط المالية' : '2. Term & Financial Conditions'}
                            </h4>
                            <ol style={{ margin: 0, paddingInlineStart: '1.25rem' }}>
                              <li>
                                {ar
                                  ? `تبدأ مدة العقد من تاريخ ${startsOn} وتنتهي في تاريخ ${endsOn}${months ? ` (لمدة ${months} شهر)` : ''}.`
                                  : `Lease runs from ${startsOn} to ${endsOn}${months ? ` (${months} month(s))` : ''}.`}
                              </li>
                              {rentMinor ? (
                                <li>
                                  {ar ? 'قيمة الإيجار المتفق عليها:' : 'Agreed rent:'}{' '}
                                  <strong>{money(rentMinor, currency, ar)}</strong> ({freqLabel})
                                </li>
                              ) : (
                                <li>
                                  {ar ? 'دورية السداد:' : 'Payment frequency:'} <strong>{freqLabel}</strong>
                                </li>
                              )}
                              {depositMinor ? (
                                <li>
                                  {ar ? 'مبلغ التأمين:' : 'Security deposit:'}{' '}
                                  <strong>{money(depositMinor, currency, ar)}</strong>
                                </li>
                              ) : null}
                              <li>
                                {ar ? 'طريقة السداد المعتمدة:' : 'Payment method:'}{' '}
                                <strong>{methodLabel}</strong>
                                {billingDay
                                  ? ar
                                    ? ` — يوم الاستحقاق الشهري: اليوم ${billingDay} من كل شهر.`
                                    : ` — Billing day: day ${billingDay} of each month.`
                                  : '.'}
                              </li>
                              {graceDays !== null ? (
                                <li>
                                  {ar
                                    ? `فترة السماح: ${graceDays} يوم${graceAsDiscount ? ' (تُحتسب كخصم ضمن المدة)' : ''}.`
                                    : `Grace period: ${graceDays} day(s)${graceAsDiscount ? ' (applied as discount)' : ''}.`}
                                </li>
                              ) : null}
                            </ol>
                          </div>

                          {specialTerms ? (
                            <div style={{ marginBottom: '1rem' }}>
                              <h4 style={{ margin: '0 0 0.4rem', color: '#0f766e', fontSize: '0.98rem' }}>
                                {ar ? 'ثالثاً: شروط وملاحظات إضافية' : '3. Additional Terms'}
                              </h4>
                              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{specialTerms}</p>
                            </div>
                          ) : null}

                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '1fr 1fr',
                              gap: '1rem',
                              marginTop: '1.25rem',
                              paddingTop: '0.85rem',
                              borderTop: '1px dashed #cbd5e1',
                              fontSize: '0.86rem',
                              color: '#475569',
                            }}
                          >
                            <div>
                              <strong>{ar ? 'توقيع الطرف الأول (المالك):' : 'Owner signature:'}</strong>{' '}
                              {contractPreviewData?.owner?.fullName || '—'}
                            </div>
                            <div>
                              <strong>{ar ? 'توقيع الطرف الثاني (المستأجر):' : 'Tenant signature:'}</strong>{' '}
                              {contractPreviewData?.tenant?.fullName || renewalReview.tenantName || '—'}
                            </div>
                          </div>
                        </div>
                      );
                    })()
                  )}
                  <div className="accounting-hub__actions">
                    <button
                      type="button"
                      className="button button--primary"
                      onClick={() => {
                        setContractPreviewId(null);
                        setContractPreviewData(null);
                      }}
                    >
                      {ar ? 'إغلاق والعودة للمراجعة' : 'Close & return to review'}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="fin-dash__metrics">
              <div className="fin-dash__metric fin-dash__metric--revenue">
                <div className="fin-dash__metric-top">
                  <span className="fin-dash__metric-icon" aria-hidden="true">
                    ↑
                  </span>
                  <span className="fin-dash__metric-badge">
                    {ar ? 'محصّل' : 'In'}
                  </span>
                </div>
                <p className="fin-dash__metric-label">{t.collected}</p>
                <p className="fin-dash__metric-value">
                  {money(omr.collectedMinor, omr.currency, ar)}
                </p>
              </div>
              <div className="fin-dash__metric fin-dash__metric--expense">
                <div className="fin-dash__metric-top">
                  <span className="fin-dash__metric-icon" aria-hidden="true">
                    ↓
                  </span>
                  <span className="fin-dash__metric-badge">
                    {ar ? 'مصروف' : 'Out'}
                  </span>
                </div>
                <p className="fin-dash__metric-label">{t.expenses}</p>
                <p className="fin-dash__metric-value">
                  {money(omr.expenseMinor, omr.currency, ar)}
                </p>
              </div>
              <div className="fin-dash__metric fin-dash__metric--profit">
                <div className="fin-dash__metric-top">
                  <span className="fin-dash__metric-icon" aria-hidden="true">
                    Σ
                  </span>
                  <span className="fin-dash__metric-badge">
                    {ar ? 'صافي' : 'Net'}
                  </span>
                </div>
                <p className="fin-dash__metric-label">
                  {ar ? 'صافي التحصيل' : 'Net collections'}
                </p>
                <p className="fin-dash__metric-value">
                  {money(
                    (
                      BigInt(omr.collectedMinor || '0') - BigInt(omr.expenseMinor || '0')
                    ).toString(),
                    omr.currency,
                    ar,
                  )}
                </p>
              </div>
              <button
                type="button"
                className="fin-dash__metric fin-dash__metric--cash"
                onClick={() => setTab('cheques')}
              >
                <div className="fin-dash__metric-top">
                  <span className="fin-dash__metric-icon" aria-hidden="true">
                    ⌬
                  </span>
                  <span className="fin-dash__metric-badge">
                    {dash?.openChequeCount ?? 0}
                  </span>
                </div>
                <p className="fin-dash__metric-label">
                  {ar ? 'شيكات مفتوحة' : 'Open cheques'}
                </p>
                <p className="fin-dash__metric-value">
                  {money(omr.openChequesMinor ?? '0', omr.currency, ar)}
                </p>
              </button>
            </div>

            <div className="fin-dash__secondary">
              <div className="fin-dash__stat">
                <span>{t.receivables}</span>
                <strong>{money(omr.receivableMinor, omr.currency, ar)}</strong>
              </div>
              <div className="fin-dash__stat">
                <span>{t.depositsHeld}</span>
                <strong>{money(omr.depositsMinor ?? '0', omr.currency, ar)}</strong>
              </div>
              <div className="fin-dash__stat">
                <span>{ar ? 'قيود مرحّلة' : 'Posted journals'}</span>
                <strong>{dash?.postedJournals ?? 0}</strong>
              </div>
              <div className="fin-dash__stat">
                <span>{ar ? 'فواتير متأخرة' : 'Overdue'}</span>
                <strong>{dash?.overdueInvoices ?? 0}</strong>
              </div>
            </div>

            <AccountingCollectionBoard
              locale={locale}
              outlook={outlook}
              canManage={caps.manage}
              onChanged={() => void refreshAll({ silent: true })}
            />

            <section className="fin-dash__section">
              <h2>
                <span aria-hidden="true">▣</span>
                {ar ? 'الأنظمة المالية الرئيسية' : 'Main financial modules'}
              </h2>
              <div className="fin-dash__modules">
                {(
                  [
                    {
                      id: 'documents' as const,
                      name: ar ? 'المستندات والفواتير' : 'Documents & invoices',
                      desc: ar ? 'إيصالات ومطالبات' : 'Receipts & demands',
                      tone: 'blue',
                    },
                    {
                      id: 'journal' as const,
                      name: ar ? 'القيود اليومية' : 'General journal',
                      desc: ar ? 'قيد مزدوج متوازن' : 'Balanced double-entry',
                      tone: 'indigo',
                    },
                    {
                      id: 'expenses' as const,
                      name: ar ? 'صرف ودخل' : 'Expense & income',
                      desc: ar ? 'تشغيل يومي' : 'Day-to-day ops',
                      tone: 'green',
                    },
                    {
                      id: 'trading' as const,
                      name: ar ? 'مشتريات ومبيعات' : 'Purchases & sales',
                      desc: ar ? 'قيود تجارية' : 'Trading entries',
                      tone: 'teal',
                    },
                    {
                      id: 'cheques' as const,
                      name: ar ? 'الشيكات' : 'Cheques',
                      desc: ar ? 'تحصيل وجدولة' : 'Collection & schedule',
                      tone: 'purple',
                    },
                    {
                      id: 'deposits' as const,
                      name: ar ? 'أمانات التأمين' : 'Security deposits',
                      desc: ar ? 'عربون وتأمين' : 'Deposits held',
                      tone: 'orange',
                    },
                    {
                      id: 'accounts' as const,
                      name: ar ? 'دليل الحسابات' : 'Chart of accounts',
                      desc: ar ? 'شجرة الحسابات' : 'Account tree',
                      tone: 'blue',
                    },
                    {
                      id: 'ledgers' as const,
                      name: ar ? 'أستاذ تحليلي' : 'Dimensional ledger',
                      desc: ar ? 'مبنى / وحدة / طرف' : 'Property / unit / party',
                      tone: 'indigo',
                    },
                    {
                      id: 'tasks' as const,
                      name: ar ? 'مهام المتابعة' : 'Follow-up tasks',
                      desc: ar ? 'تنبيهات وتحصيل' : 'Alerts & chase',
                      tone: 'orange',
                    },
                    {
                      id: 'settings' as const,
                      name: ar ? 'ضبط الحسابات' : 'Accounting settings',
                      desc: ar ? 'ترويسة وفترات' : 'Letterhead & periods',
                      tone: 'teal',
                    },
                  ] as const
                ).map((mod) => (
                  <button
                    key={mod.id}
                    type="button"
                    className={`fin-dash__module fin-dash__module--${mod.tone}`}
                    onClick={() => setTab(mod.id)}
                  >
                    <span className="fin-dash__module-icon" aria-hidden="true">
                      <TabMark id={mod.id} />
                    </span>
                    <span className="fin-dash__module-name">{mod.name}</span>
                    <span className="fin-dash__module-desc">{mod.desc}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="fin-dash__section">
              <h2>{ar ? 'الإجراءات السريعة' : 'Quick actions'}</h2>
              <div className="fin-dash__quick">
                {(
                  [
                    { id: 'documents' as const, label: ar ? 'الفواتير' : 'Invoices', tone: 'blue' },
                    {
                      id: 'expenses' as const,
                      label: ar ? 'المدفوعات' : 'Payments',
                      tone: 'green',
                    },
                    { id: 'cheques' as const, label: ar ? 'الشيكات' : 'Cheques', tone: 'purple' },
                    {
                      id: 'reports' as const,
                      label: ar ? 'الذمم' : 'Receivables',
                      tone: 'orange',
                      report: 'aging',
                    },
                    {
                      id: 'trading' as const,
                      label: ar ? 'المشتريات' : 'Purchases',
                      tone: 'red',
                    },
                    {
                      id: 'accounts' as const,
                      label: ar ? 'دليل الحسابات' : 'Accounts',
                      tone: 'indigo',
                    },
                  ] as const
                ).map((action) => (
                  <button
                    key={action.label}
                    type="button"
                    className={`fin-dash__quick-btn fin-dash__quick-btn--${action.tone}`}
                    onClick={() => {
                      if ('report' in action && action.report) setReportKind(action.report);
                      setTab(action.id);
                    }}
                  >
                    <TabMark id={action.id} />
                    <span>{action.label}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="fin-dash__section">
              <h2>
                <span aria-hidden="true">◎</span>
                {ar ? 'التقارير المالية' : 'Financial reports'}
              </h2>
              <div className="fin-dash__reports">
                {(
                  [
                    {
                      kind: 'balance',
                      title: ar ? 'الميزانية العمومية' : 'Balance sheet',
                      en: 'Balance Sheet',
                      tone: 'blue',
                    },
                    {
                      kind: 'income',
                      title: ar ? 'قائمة الدخل' : 'Income statement',
                      en: 'Income Statement',
                      tone: 'green',
                    },
                    {
                      kind: 'cashflow',
                      title: ar ? 'التدفقات النقدية' : 'Cash flow',
                      en: 'Cash Flow',
                      tone: 'purple',
                    },
                    {
                      kind: 'trial',
                      title: ar ? 'ميزان المراجعة' : 'Trial balance',
                      en: 'Trial Balance',
                      tone: 'orange',
                    },
                    {
                      kind: 'aging',
                      title: ar ? 'أعمار الذمم' : 'AR aging',
                      en: 'Receivables Aging',
                      tone: 'indigo',
                    },
                    {
                      kind: 'income',
                      title: ar ? 'الأرباح والخسائر' : 'Profit & loss',
                      en: 'P&L Statement',
                      tone: 'teal',
                    },
                  ] as const
                ).map((rep) => (
                  <button
                    key={`${rep.kind}-${rep.en}`}
                    type="button"
                    className={`fin-dash__report fin-dash__report--${rep.tone}`}
                    onClick={() => {
                      setReportKind(rep.kind);
                      setTab('reports');
                    }}
                  >
                    <strong>{rep.title}</strong>
                    <span>{rep.en}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="fin-dash__report fin-dash__report--all"
                  onClick={() => setTab('reports')}
                >
                  <strong>{ar ? 'عرض جميع التقارير ←' : 'View all reports →'}</strong>
                  <span>{ar ? 'ميزان · دخل · تدفقات · ذمم' : 'Trial · income · cash · aging'}</span>
                </button>
              </div>
            </section>

            {(dash?.recentActivity?.length ?? 0) > 0 ? (
              <section className="fin-dash__section fin-dash__activity">
                <h2>{ar ? 'آخر التحصيلات' : 'Recent collections'}</h2>
                <ul>
                  {dash!.recentActivity!.map((row) => (
                    <li key={`${row.kind}-${row.id}`}>
                      <span>
                        <em>{accountingSourceTypeLabel(row.kind, ar ? 'ar' : 'en')}</em>
                        {row.label}
                      </span>
                      <strong>{money(row.amountMinor, row.currency, ar)}</strong>
                    </li>
                  ))}
                </ul>
              </section>
            ) : dash ? (
              <p className="accounting-hub__muted">
                {Number(omr.openChequesMinor ?? '0') > 0
                  ? ar
                    ? 'لا تحصيلات مرحّلة بعد — أكّد تحصيل الشيكات المفتوحة من تبويب الشيكات.'
                    : 'No posted collections yet — confirm open cheques from the Cheques tab.'
                  : ar
                    ? 'لا تحصيلات ظاهرة بعد — ستظهر هنا بعد التسجيل أو المزامنة.'
                    : 'No collections yet — they appear here after recording or sync.'}
              </p>
            ) : null}
          </div>
        </AccountingTabPanel>

        <AccountingTabPanel id="deposits" tab={tab}>
          <DepositLedgerPanel
            portal={portal}
            locale={locale}
            active={active && tab === 'deposits'}
          />
        </AccountingTabPanel>

        <AccountingTabPanel id="accounts" tab={tab}>
          <AccountingWorkspace
            title={ar ? 'دليل الحسابات' : 'Chart of accounts'}
            hint={
              ar
                ? 'حساب المالك يجمع عقاراته، وتحت كل عقار حسابات وحداته. الحسابات الأخرى للقيود والتقارير.'
                : 'Each owner account groups that owner’s properties, and each property holds its unit accounts.'
            }
            stats={[
              {
                key: 'accounts',
                label: ar ? 'إجمالي الحسابات' : 'Accounts',
                value: String(accounts?.length ?? dash?.accountCount ?? '—'),
              },
            ]}
            actions={
              caps.manage ? (
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await browserNextMutation('/api/owner/accounting/accounts/bootstrap', {
                        method: 'POST',
                        body: '{}',
                      });
                    })
                  }
                >
                  {ar ? 'تهيئة الدليل الافتراضي' : 'Bootstrap default chart'}
                </button>
              ) : null
            }
          >
            {caps.manage ? (
              <form
                className="accounting-hub__form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    await browserNextMutation('/api/owner/accounting/accounts', {
                      method: 'POST',
                      body: JSON.stringify(accountForm),
                    });
                    setAccountForm({ code: '', nameAr: '', nameEn: '', type: 'expense' });
                  });
                }}
              >
                <div className="accounting-hub__form-grid">
                  <label>
                    {ar ? 'الرمز' : 'Code'}
                    <input
                      value={accountForm.code}
                      onChange={(event) =>
                        setAccountForm((current) => ({ ...current, code: event.target.value }))
                      }
                      required
                    />
                  </label>
                  <label>
                    {ar ? 'الاسم عربي' : 'Arabic name'}
                    <input
                      value={accountForm.nameAr}
                      onChange={(event) =>
                        setAccountForm((current) => ({ ...current, nameAr: event.target.value }))
                      }
                      required
                    />
                  </label>
                  <label>
                    {ar ? 'الاسم إنجليزي' : 'English name'}
                    <input
                      value={accountForm.nameEn}
                      onChange={(event) =>
                        setAccountForm((current) => ({ ...current, nameEn: event.target.value }))
                      }
                      required
                    />
                  </label>
                  <label>
                    {ar ? 'النوع' : 'Type'}
                    <select
                      value={accountForm.type}
                      onChange={(event) =>
                        setAccountForm((current) => ({
                          ...current,
                          type: event.target.value as LedgerAccountType,
                        }))
                      }
                    >
                      {(Object.keys(TYPE_LABEL) as LedgerAccountType[]).map((type) => (
                        <option key={type} value={type}>
                          {ar ? TYPE_LABEL[type].ar : TYPE_LABEL[type].en}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button className="button button--primary" type="submit" disabled={busy}>
                  {ar ? 'إضافة حساب' : 'Add account'}
                </button>
              </form>
            ) : null}
            <div className="accounting-hub__table-wrap">
              <table className="accounting-hub__table">
                <thead>
                  <tr>
                    <th>{ar ? 'الرمز' : 'Code'}</th>
                    <th>{ar ? 'الحساب' : 'Account'}</th>
                    <th>{ar ? 'النوع' : 'Type'}</th>
                  </tr>
                </thead>
                <tbody>
                  {chartAccountRows(accounts ?? []).map((account) => (
                    <tr key={account.id}>
                      <td>{account.code}</td>
                      <td style={{ paddingInlineStart: `${0.4 + account.depth * 1.1}rem` }}>
                        {ar ? account.nameAr : account.nameEn}
                      </td>
                      <td>{accountingAccountTypeLabel(account.type, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {accounts === null ? (
              <p className="fin-dash__empty">{ar ? 'جاري التحميل…' : 'Loading…'}</p>
            ) : accounts.length === 0 ? (
              <p className="fin-dash__empty">
                {ar
                  ? 'لا حسابات بعد — اضغط تهيئة الدليل الافتراضي.'
                  : 'No accounts yet — bootstrap the chart.'}
              </p>
            ) : null}
          </AccountingWorkspace>
        </AccountingTabPanel>

        <AccountingTabPanel id="documents" tab={tab}>
          <AccountingWorkspace
            title={t.docsTitle}
            hint={t.docsHint}
            stats={[
              {
                key: 'docs',
                label: ar ? 'المستندات' : 'Documents',
                value: documents === null ? '—' : String(documents.length),
              },
            ]}
            actions={
              <ListReportButton
                locale={locale}
                title={ar ? 'تقرير المستندات المحاسبية' : 'Accounting documents report'}
                subtitle={ar ? 'الفواتير والإيصالات والقيود' : 'Invoices, receipts, and journals'}
                columns={
                    ar
                      ? ['النوع', 'الحالة', 'الرقم المتسلسل', 'رقم المستند', 'العنوان', 'الطرف / العقار', 'المبلغ']
                      : ['Kind', 'Status', 'Serial', 'Document no.', 'Title', 'Party / property', 'Amount']
                }
                rows={(documents ?? []).map((row) => [
                  row.kind === 'receipt' ? (ar ? 'إيصال' : 'Receipt') : row.kind === 'invoice' ? (ar ? 'فاتورة' : 'Invoice') : ar ? 'قيد' : 'Journal',
                  accountingStatusChipLabel({ status: row.status }, locale),
                  row.journalReference || (row.kind === 'journal' ? row.reference : '—'),
                  row.documentNumber || row.reference,
                  row.title,
                  [row.partyName, row.propertyLabel].filter(Boolean).join(' · ') || '—',
                  money(row.amountMinor, row.currency, ar),
                ])}
              />
            }
          >
            <div className="accounting-hub__table-wrap">
              <table className="accounting-hub__table accounting-hub__table--interactive">
                <thead>
                  <tr>
                    <th>{ar ? 'النوع' : 'Kind'}</th>
                    <th>{ar ? 'الحالة' : 'Status'}</th>
                    <th>{ar ? 'الرقم المتسلسل' : 'Serial'}</th>
                    <th>{ar ? 'رقم المستند' : 'Document no.'}</th>
                    <th>{ar ? 'العنوان' : 'Title'}</th>
                    <th>{ar ? 'الطرف / العقار' : 'Party / property'}</th>
                    <th>{ar ? 'ملاحظة' : 'Note'}</th>
                    <th className="num">{ar ? 'المبلغ' : 'Amount'}</th>
                    <th>{ar ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {documents === null ? (
                    <tr>
                      <td colSpan={9}>{ar ? 'جاري التحميل…' : 'Loading…'}</td>
                    </tr>
                  ) : documents.length === 0 ? (
                    <tr>
                      <td colSpan={9}>
                        {ar
                          ? 'لا مستندات بعد — سجّل قبض إيجار أو ادفع إقامة ثم اضغط مزامنة المدفوعات.'
                          : 'No documents yet — record rent or stay payments, then sync.'}
                      </td>
                    </tr>
                  ) : (
                    documents.map((row) => {
                      const statusInput = {
                        status: row.status,
                        sourceType: row.sourceType ?? row.propertyLabel,
                        text: `${row.title} ${row.propertyLabel ?? ''} ${row.note ?? ''}`,
                      };
                      return (
                      <tr
                        key={`${row.kind}-${row.id}`}
                        id={`accounting-doc-${row.id}`}
                        data-kind={row.kind}
                        className={
                          [
                            `is-status-${accountingStatusTone(statusInput)}`,
                            row.journalId ? 'is-clickable' : '',
                            focusId === row.id ? 'is-focus' : '',
                          ]
                            .filter(Boolean)
                            .join(' ') || undefined
                        }
                        onClick={() => {
                          if (row.journalId) setOpenJournalId(row.journalId);
                        }}
                      >
                        <td>
                          <span
                            className={
                              row.kind === 'receipt'
                                ? 'tenant-doc-link tenant-doc-link--receipt'
                                : row.kind === 'invoice'
                                  ? 'tenant-doc-link tenant-doc-link--invoice'
                                  : `accounting-hub__chip accounting-hub__chip--${row.kind}`
                            }
                          >
                            {row.kind === 'receipt' || row.kind === 'invoice' ? null : (
                              <i aria-hidden="true" />
                            )}
                            {row.kind === 'receipt'
                              ? ar
                                ? 'إيصال القبض'
                                : 'Receipt'
                              : row.kind === 'invoice'
                                ? ar
                                  ? 'الفاتورة'
                                  : 'Invoice'
                                : accountingDocKindLabel(row.kind, locale)}
                          </span>
                        </td>
                        <td>
                          <span className={accountingStatusChipClass(statusInput)}>
                            {accountingStatusChipLabel(statusInput, locale)}
                          </span>
                          {row.archived ? (
                            <span className="accounting-hub__status accounting-hub__status--archived">
                              {ar ? 'أرشيف' : 'Archived'}
                            </span>
                          ) : null}
                        </td>
                        <td dir="ltr">{row.journalReference || (row.kind === 'journal' ? row.reference : '—')}</td>
                        <td>{row.documentNumber || row.reference}</td>
                        <td>{textLabel(row.title)}</td>
                        <td>
                          {[row.partyName, textLabel(row.propertyLabel)]
                            .filter((part) => part && part !== '—')
                            .join(' · ') || '—'}
                        </td>
                        <td>{row.note ?? '—'}</td>
                        <td className="num">
                          {row.amountMinor !== '0' ? money(row.amountMinor, row.currency, ar) : '—'}
                        </td>
                        <td onClick={(event) => event.stopPropagation()}>
                          <AccountingRowMenu locale={locale}>
                            <button
                              type="button"
                              role="menuitem"
                              className={
                                row.kind === 'receipt'
                                  ? 'tenant-doc-link tenant-doc-link--receipt'
                                  : row.kind === 'invoice'
                                    ? 'tenant-doc-link tenant-doc-link--invoice'
                                    : 'accounting-act accounting-act--print'
                              }
                              onClick={() => {
                                void printAccountingDocument(row, locale).then((failed) => {
                                  if (failed) setError(failed);
                                });
                              }}
                            >
                              {row.kind === 'receipt'
                                ? ar
                                  ? 'إيصال القبض'
                                  : 'Receipt'
                                : row.kind === 'invoice'
                                  ? ar
                                    ? 'الفاتورة'
                                    : 'Invoice'
                                  : ar
                                    ? 'طباعة'
                                    : 'Print'}
                            </button>
                            {row.kind === 'invoice' ||
                            (row.kind === 'receipt' && row.sourceType === 'rent_payment') ? (
                              <CollectionEventLogButton
                                locale={locale}
                                kind="invoice"
                                id={row.id}
                                title={row.reference}
                              />
                            ) : null}
                            {row.kind === 'receipt' && row.sourceType === 'cheque_clear' ? (
                              <CollectionEventLogButton
                                locale={locale}
                                kind="cheque"
                                id={row.id}
                                title={row.reference}
                              />
                            ) : null}
                            <button
                              type="button"
                              role="menuitem"
                              className="accounting-act accounting-act--send"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  const result = await browserNextMutation<{
                                    emailed: number;
                                    whatsappUrl: string | null;
                                  }>('/api/owner/accounting/send', {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      kind: 'document',
                                      id: row.id,
                                      channel: 'both',
                                      locale,
                                    }),
                                  });
                                  if (result.whatsappUrl) {
                                    window.open(
                                      result.whatsappUrl,
                                      '_blank',
                                      'noopener,noreferrer',
                                    );
                                  }
                                })
                              }
                            >
                              {ar ? 'إرسال' : 'Send'}
                            </button>
                            <AccountingRecordActions
                              locale={locale}
                              kind={row.kind}
                              id={row.id}
                              journalId={row.journalId}
                              status={row.status}
                              sourceType={row.sourceType}
                              archived={row.archived}
                              disabled={busy}
                              onDone={() => void refreshAll({ silent: true })}
                              onError={(message) => setError(message)}
                            />
                            <AccountingFollowTask
                              locale={locale}
                              kind={
                                row.kind === 'receipt'
                                  ? 'receipt'
                                  : row.kind === 'invoice'
                                    ? 'invoice'
                                    : 'journal'
                              }
                              sourceId={row.id}
                              title={`${row.reference} · ${textLabel(row.title)}`}
                              detail={[row.partyName, textLabel(row.propertyLabel), row.note]
                                .filter(Boolean)
                                .join(' · ')}
                              dueOn={row.occurredOn}
                              status={row.status}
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
        </AccountingTabPanel>

        <AccountingTabPanel id="journal" tab={tab}>
          <AccountingWorkspace
            title={t.journalTitle}
            hint={t.journalHint}
            stats={[
              {
                key: 'journals',
                label: ar ? 'القيود' : 'Journals',
                value: journals === null ? '—' : String(journals.length),
              },
              {
                key: 'drafts',
                label: ar ? 'مسودات' : 'Drafts',
                value: String(dash?.draftJournals ?? '—'),
              },
              {
                key: 'posted',
                label: ar ? 'مرحّلة' : 'Posted',
                value: String(dash?.postedJournals ?? '—'),
              },
            ]}
            actions={
              <>
                <ListReportButton
                  locale={locale}
                  title={ar ? 'تقرير القيود المحاسبية' : 'Journal report'}
                  subtitle={ar ? 'قيود اليومية الحالية' : 'Current journal entries'}
                  columns={
                    ar
                      ? ['الرقم المتسلسل', 'رقم القيد اليدوي', 'التاريخ', 'البيان', 'مدين', 'دائن', 'الحالة']
                      : ['Serial', 'Manual number', 'Date', 'Description', 'Debit', 'Credit', 'Status']
                  }
                  rows={(journals ?? []).map((row) => [
                    row.reference,
                    row.documentNumber || '—',
                    row.occurredOn,
                    row.description,
                    money(row.debitMinor, row.currency ?? 'OMR', ar),
                    money(row.creditMinor, row.currency ?? 'OMR', ar),
                    accountingJournalStatusLabel(row.status, locale),
                  ])}
                />
                {caps.manage ? (
                  <button
                    type="button"
                    className="button button--primary"
                    onClick={() => setComposeOpen(true)}
                  >
                    {t.newJournal}
                  </button>
                ) : null}
              </>
            }
          >
            <AccountingJournalComposerModal
              open={composeOpen}
              onClose={() => setComposeOpen(false)}
              locale={locale}
              accounts={accounts ?? []}
              canPost={caps.post}
              busy={busy}
              onSaved={(journalId) => {
                if (journalId) setOpenJournalId(journalId);
                void refreshAll({ silent: true });
              }}
            />
            <div className="accounting-hub__table-wrap">
              <table className="accounting-hub__table accounting-hub__table--interactive">
                <thead>
                  <tr>
                    <th>{ar ? 'الرقم المتسلسل' : 'Serial'}</th>
                    <th>{ar ? 'رقم القيد اليدوي' : 'Manual number'}</th>
                    <th>{ar ? 'التاريخ' : 'Date'}</th>
                    <th>{ar ? 'البيان' : 'Description'}</th>
                    <th>{ar ? 'المصدر' : 'Source'}</th>
                    <th>{ar ? 'الحالة' : 'Status'}</th>
                    <th className="num">{ar ? 'المبلغ' : 'Amount'}</th>
                    <th>{ar ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {journals === null ? (
                    <tr>
                      <td colSpan={8}>{ar ? 'جاري التحميل…' : 'Loading…'}</td>
                    </tr>
                  ) : journals.length === 0 ? (
                    <tr>
                      <td colSpan={8}>
                        {ar
                          ? 'لا قيود بعد — أنشئ قيداً أعلاه أو اضغط مزامنة المدفوعات لترحيل التحصيلات.'
                          : 'No journals yet — compose an entry above or sync payments.'}
                      </td>
                    </tr>
                  ) : (
                    journals.map((row) => {
                      const statusInput = {
                        status: row.status,
                        sourceType: row.sourceType,
                        text: row.description,
                      };
                      return (
                      <tr
                        key={row.id}
                        id={`accounting-journal-${row.id}`}
                        data-kind="journal"
                        className={`is-clickable is-status-${accountingStatusTone(statusInput)}${focusId === row.id || openJournalId === row.id ? ' is-focus' : ''}`}
                        onClick={() => setOpenJournalId(row.id)}
                      >
                        <td>
                          <span className="accounting-hub__chip accounting-hub__chip--journal">
                            <i aria-hidden="true" />
                          </span>{' '}
                          {row.reference}
                        </td>
                        <td>{row.documentNumber || '—'}</td>
                        <td>{row.occurredOn}</td>
                        <td>{textLabel(row.description)}</td>
                        <td>{sourceLabel(row.sourceType)}</td>
                        <td>
                          <span className={accountingStatusChipClass(statusInput)}>
                            {accountingStatusChipLabel(statusInput, locale)}
                          </span>
                          {row.archived ? (
                            <span className="accounting-hub__status accounting-hub__status--archived">
                              {ar ? 'أرشيف' : 'Archived'}
                            </span>
                          ) : null}
                        </td>
                        <td className="num">{money(row.debitMinor, row.currency ?? 'OMR', ar)}</td>
                        <td onClick={(event) => event.stopPropagation()}>
                          <AccountingRowMenu locale={locale}>
                            <AccountingRecordActions
                              locale={locale}
                              kind="journal"
                              id={row.id}
                              status={row.status}
                              sourceType={row.sourceType}
                              archived={row.archived}
                              disabled={busy}
                              onDone={() => void refreshAll({ silent: true })}
                              onError={(message) => setError(message)}
                            />
                            <AccountingFollowTask
                              locale={locale}
                              kind="journal"
                              sourceId={row.id}
                              title={`${row.reference} · ${textLabel(row.description)}`}
                              detail={sourceLabel(row.sourceType)}
                              dueOn={row.occurredOn}
                              status={row.status}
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
        </AccountingTabPanel>

        <AccountingTabPanel id="tasks" tab={tab}>
          <AccountingTasksInbox locale={locale} markSeen={active && tab === 'tasks'} />
        </AccountingTabPanel>

        <AccountingTabPanel id="expenses" tab={tab}>
          <AccountingWorkspace
            title={t.expensesTitle}
            hint={t.expensesHint}
            stats={[
              {
                key: 'rows',
                label: ar ? 'العمليات' : 'Entries',
                value: expenses === null ? '—' : String(expenses.length),
              },
              {
                key: 'out',
                label: t.expenses,
                value: money(omr.expenseMinor, omr.currency, ar),
              },
            ]}
            actions={
              caps.manage ? (
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() => setExpenseModalOpen(true)}
                >
                  {t.addExpenseIncome}
                </button>
              ) : null
            }
          >
            <AccountingExpenseIncomeModal
              open={expenseModalOpen}
              onClose={() => setExpenseModalOpen(false)}
              locale={locale}
              accounts={accounts}
              busy={busy}
              onBusy={setBusy}
              onDone={() => void refreshAll({ silent: true })}
              onError={(message) => setError(message)}
            />
            <div className="accounting-hub__table-wrap">
              <table className="accounting-hub__table">
                <thead>
                  <tr>
                    <th>{ar ? 'الرقم المتسلسل' : 'Serial'}</th>
                    <th>{ar ? 'رقم المستند' : 'Document no.'}</th>
                    <th>{ar ? 'التصنيف' : 'Category'}</th>
                    <th>{t.description}</th>
                    <th>{t.status}</th>
                    <th className="num">{t.colAmount}</th>
                    <th>{ar ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {expenses === null ? (
                    <tr>
                      <td colSpan={7}>{ar ? 'جاري التحميل…' : 'Loading…'}</td>
                    </tr>
                  ) : expenses.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        {ar ? 'لا مصروفات مسجّلة بعد.' : 'No expenses recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    expenses.map((row) => {
                      const statusInput = {
                        status: row.status,
                        sourceType: 'expense',
                        text: row.description,
                      };
                      return (
                      <tr
                        key={row.id}
                        data-kind="expense"
                        className={`is-status-${accountingStatusTone(statusInput)}`}
                      >
                        <td>
                          <span className="accounting-hub__chip accounting-hub__chip--expense">
                            <i aria-hidden="true" />
                          </span>{' '}
                          {row.journalReference || '—'}
                        </td>
                        <td>{row.documentNumber || row.reference}</td>
                        <td>{row.category}</td>
                        <td>{textLabel(row.description)}</td>
                        <td>
                          <span className={accountingStatusChipClass(statusInput)}>
                            {accountingStatusChipLabel(statusInput, locale)}
                          </span>
                          {row.archived ? (
                            <span className="accounting-hub__status accounting-hub__status--archived">
                              {ar ? 'أرشيف' : 'Archived'}
                            </span>
                          ) : null}
                        </td>
                        <td className="num">{money(row.amountMinor, row.currency, ar)}</td>
                        <td>
                          <AccountingRowMenu locale={locale}>
                            <AccountingRecordActions
                              locale={locale}
                              kind="expense"
                              id={row.id}
                              status={row.status}
                              sourceType="expense"
                              archived={row.archived}
                              disabled={busy}
                              onDone={() => void refreshAll({ silent: true })}
                              onError={(message) => setError(message)}
                            />
                            <AccountingFollowTask
                              locale={locale}
                              kind="expense"
                              sourceId={row.id}
                              title={`${row.reference} · ${textLabel(row.description)}`}
                              detail={row.category}
                              dueOn={row.issuedOn}
                              status={row.status}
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
        </AccountingTabPanel>

        <AccountingTabPanel id="trading" tab={tab}>
          <AccountingWorkspace
            title={t.tradingTitle}
            hint={t.tradingHint}
            actions={
              caps.manage ? (
                <button
                  type="button"
                  className="button button--primary"
                  onClick={() => setTradingModalOpen(true)}
                >
                  {t.addTrading}
                </button>
              ) : null
            }
          >
            <AccountingTradingModal
              open={tradingModalOpen}
              onClose={() => setTradingModalOpen(false)}
              locale={locale}
              accounts={accounts}
              busy={busy}
              onBusy={setBusy}
              onDone={() => void refreshAll({ silent: true })}
              onError={(message) => setError(message)}
            />
            <p className="fin-dash__empty">
              {ar
                ? 'بعد الحفظ يظهر القيد في دفتر اليومية والمستندات. استخدم «إضافة مشتريات / مبيعات» لكل حركة جديدة.'
                : 'After saving, the journal appears under Journal and Documents. Use “Add purchase / sale” for each new entry.'}
            </p>
          </AccountingWorkspace>
        </AccountingTabPanel>

        <AccountingTabPanel id="cheques" tab={tab}>
          <AccountingChequesPanel
            locale={locale}
            active={active && tab === 'cheques'}
            canManage={caps.manage}
            accounts={accounts}
            listsEpoch={listsEpoch}
          />
        </AccountingTabPanel>

        <AccountingTabPanel id="ledgers" tab={tab}>
          <AccountingWorkspace
            title={ar ? 'أستاذ تحليلي (مبنى / وحدة / طرف)' : 'Dimensional ledger'}
            hint={
              ar
                ? 'اعرض حركة القيود المرحّلة المرتبطة بمبنى أو وحدة أو طرف — الإيجار والتأمين والمصروفات تظهر هنا عند الربط الصحيح.'
                : 'Posted journal activity scoped to a property, unit, or party — rent, deposits, and expenses appear when dimensions are set.'
            }
            stats={[
              {
                key: 'debit',
                label: ar ? 'إجمالي مدين' : 'Total debit',
                value: money(ledgerTotals.debitMinor, 'OMR', ar),
              },
              {
                key: 'credit',
                label: ar ? 'إجمالي دائن' : 'Total credit',
                value: money(ledgerTotals.creditMinor, 'OMR', ar),
              },
              {
                key: 'rows',
                label: ar ? 'الحركات' : 'Rows',
                value: String(ledgerRows.length),
              },
            ]}
          >
            <div className="accounting-hub__toolbar">
              <label>
                {ar ? 'النطاق' : 'Scope'}
                <select
                  value={ledgerScope}
                  onChange={(event) =>
                    setLedgerScope(event.target.value as 'propertyId' | 'unitId' | 'partyId')
                  }
                >
                  <option value="propertyId">{ar ? 'مبنى' : 'Property'}</option>
                  <option value="unitId">{ar ? 'وحدة' : 'Unit'}</option>
                  <option value="partyId">{ar ? 'طرف' : 'Party'}</option>
                </select>
              </label>
              <label>
                {ar ? 'المعرّف' : 'ID'}
                <input
                  value={ledgerId}
                  onChange={(event) => setLedgerId(event.target.value)}
                  placeholder="UUID"
                />
              </label>
              <label>
                {ar ? 'من' : 'From'}
                <input
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                />
              </label>
              <label>
                {ar ? 'إلى' : 'To'}
                <input
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                />
              </label>
              <button
                className="button button--primary"
                type="button"
                disabled={busy || !ledgerId.trim()}
                onClick={() => {
                  void run(async () => {
                    await refreshLedgers();
                  });
                }}
              >
                {ar ? 'عرض' : 'Load'}
              </button>
            </div>
            <div className="accounting-hub__table-wrap">
              <table className="accounting-hub__table">
                <thead>
                  <tr>
                    <th>{ar ? 'التاريخ' : 'Date'}</th>
                    <th>{ar ? 'الرقم المتسلسل' : 'Serial'}</th>
                    <th>{ar ? 'رقم القيد اليدوي' : 'Manual number'}</th>
                    <th>{ar ? 'الحساب' : 'Account'}</th>
                    <th>{ar ? 'الطرف' : 'Party'}</th>
                    <th>{ar ? 'المبنى / الوحدة' : 'Property / unit'}</th>
                    <th className="num">{ar ? 'مدين' : 'Debit'}</th>
                    <th className="num">{ar ? 'دائن' : 'Credit'}</th>
                    <th>{ar ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {ledgerRows.length === 0 ? (
                    <tr>
                      <td colSpan={9}>
                        {ar
                          ? ledgerId.trim()
                            ? 'لا توجد حركات ضمن النطاق'
                            : 'أدخل معرّف المبنى أو الوحدة أو الطرف'
                          : ledgerId.trim()
                            ? 'No rows in scope'
                            : 'Enter a property, unit, or party id'}
                      </td>
                    </tr>
                  ) : (
                    ledgerRows.map((row, index) => (
                      <tr key={`${row.reference}-${row.accountCode}-${index}`}>
                        <td>{row.occurredOn}</td>
                        <td dir="ltr">{row.reference}</td>
                        <td>{row.documentNumber || '—'}</td>
                        <td>
                          {row.accountCode} · {ar ? row.accountNameAr : row.accountNameEn}
                        </td>
                        <td>{row.partyName ?? '—'}</td>
                        <td>
                          {[row.propertyNameAr, row.unitCode].filter(Boolean).join(' / ') || '—'}
                        </td>
                        <td className="num">
                          {row.debitMinor !== '0' ? money(row.debitMinor, row.currency, ar) : '—'}
                        </td>
                        <td className="num">
                          {row.creditMinor !== '0' ? money(row.creditMinor, row.currency, ar) : '—'}
                        </td>
                        <td>
                          <AccountingRowMenu locale={locale}>
                            <AccountingFollowTask
                              locale={locale}
                              kind="ledger"
                              sourceId={`${row.reference}:${row.accountCode}:${row.occurredOn}`}
                              title={`${row.reference} · ${row.accountCode}`}
                              detail={row.description}
                              dueOn={row.occurredOn}
                            />
                          </AccountingRowMenu>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </AccountingWorkspace>
        </AccountingTabPanel>

        <AccountingTabPanel id="reports" tab={tab}>
          <AccountingWorkspace
            title={ar ? 'التقارير المالية' : 'Financial reports'}
            hint={
              ar
                ? 'اختر التقرير والفترة ثم اعرض أو اطبع أو أرسل الملخص.'
                : 'Pick a report and period, then run, print, or send the summary.'
            }
            beforeSection={
              <div className="fin-dash__reports">
                {(
                  [
                    ['trial', ar ? 'ميزان المراجعة' : 'Trial balance', 'blue'],
                    ['income', ar ? 'قائمة الدخل' : 'Income', 'green'],
                    ['balance', ar ? 'الميزانية' : 'Balance sheet', 'indigo'],
                    ['cashflow', ar ? 'التدفقات' : 'Cash flow', 'teal'],
                    ['aging', ar ? 'أعمار مدينة' : 'AR aging', 'orange'],
                    ['ap-aging', ar ? 'أعمار دائنة' : 'AP aging', 'purple'],
                    ['vat', ar ? 'ضريبة القيمة' : 'VAT', 'blue'],
                    ['owner', ar ? 'بيان المالك' : 'Owner', 'green'],
                  ] as const
                ).map(([kind, label, tone]) => (
                  <button
                    key={kind}
                    type="button"
                    className={`fin-dash__report fin-dash__report--${tone}${
                      reportKind === kind ? ' is-active' : ''
                    }`}
                    onClick={() => setReportKind(kind)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
            actions={
              <>
                <button
                  type="button"
                  className="button button--primary"
                  disabled={busy}
                  onClick={() => void run(async () => refreshReport())}
                >
                  {ar ? 'عرض' : 'Run'}
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={!report || busy}
                  onClick={() => {
                    if (!report) return;
                    void openAccountingPrint(locale, 'report', `${reportKind}-${toDate}`, {
                      report: reportKind,
                      fromDate,
                      toDate,
                    });
                  }}
                >
                  {t.printReport}
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={!report || busy}
                  onClick={() =>
                    void run(async () => {
                      if (!report) return;
                      const summary = reportShareSummary(report, reportKind, fromDate, toDate, ar);
                      const result = await browserNextMutation<{
                        emailed: number;
                        whatsappUrl: string | null;
                      }>('/api/owner/accounting/send', {
                        method: 'POST',
                        body: JSON.stringify({
                          kind: 'report',
                          id: `${reportKind}-${fromDate}-${toDate}`,
                          channel: 'both',
                          locale,
                          reportSummary: summary,
                        }),
                      });
                      if (result.whatsappUrl) {
                        window.open(result.whatsappUrl, '_blank', 'noopener,noreferrer');
                      }
                    })
                  }
                >
                  {ar ? 'إرسال التقرير' : 'Send report'}
                </button>
              </>
            }
          >
            <div className="accounting-hub__toolbar">
              <label>
                {ar ? 'التقرير' : 'Report'}
                <select value={reportKind} onChange={(event) => setReportKind(event.target.value)}>
                  <option value="trial">{ar ? 'ميزان المراجعة' : 'Trial balance'}</option>
                  <option value="income">{ar ? 'قائمة الدخل' : 'Income statement'}</option>
                  <option value="balance">{ar ? 'الميزانية العمومية' : 'Balance sheet'}</option>
                  <option value="cashflow">{ar ? 'التدفقات النقدية' : 'Cash flow'}</option>
                  <option value="aging">{ar ? 'أعمار الذمم المدينة' : 'AR aging'}</option>
                  <option value="ap-aging">{ar ? 'أعمار الذمم الدائنة' : 'AP aging'}</option>
                  <option value="vat">{ar ? 'ملخص ضريبة القيمة المضافة' : 'VAT control'}</option>
                  <option value="owner">{ar ? 'بيان المالك حسب العقار' : 'Owner by property'}</option>
                </select>
              </label>
              <label>
                {ar ? 'من' : 'From'}
                <input
                  type="date"
                  value={fromDate}
                  onChange={(event) => setFromDate(event.target.value)}
                />
              </label>
              <label>
                {ar ? 'إلى' : 'To'}
                <input
                  type="date"
                  value={toDate}
                  onChange={(event) => setToDate(event.target.value)}
                />
              </label>
            </div>
            <ReportView ar={ar} report={report} />
          </AccountingWorkspace>
        </AccountingTabPanel>

        <AccountingTabPanel id="periods" tab={tab}>
          <AccountingWorkspace
            title={ar ? 'إقفال الفترات والسنة المالية' : 'Fiscal period & year close'}
            hint={
              ar
                ? 'إقفال الفترة يمنع الترحيل بتاريخ داخل النطاق. إقفال السنة ينقل صافي الدخل إلى الأرباح المحتجزة (3100) ثم يقفل السنة.'
                : 'Period lock blocks posting in-range. Year close sweeps P&L into retained earnings (3100) then locks the year.'
            }
            stats={[
              {
                key: 'locked',
                label: ar ? 'فترات مقفلة' : 'Locked periods',
                value:
                  periods === null
                    ? '—'
                    : String(periods.filter((period) => period.locked).length),
              },
              {
                key: 'open',
                label: ar ? 'مفتوحة' : 'Open',
                value:
                  periods === null
                    ? '—'
                    : String(periods.filter((period) => !period.locked).length),
              },
            ]}
            afterSection={
              <>
                <BankReconPanel
                  locale={locale}
                  canManage={caps.manage}
                  active={active && tab === 'periods'}
                />
                <AccountingWorkspaceSection
                  title={ar ? 'الفترات المسجّلة' : 'Recorded periods'}
                >
                  <div className="accounting-hub__table-wrap">
                    <table className="accounting-hub__table">
                      <thead>
                        <tr>
                          <th>{ar ? 'من' : 'From'}</th>
                          <th>{ar ? 'إلى' : 'To'}</th>
                          <th>{ar ? 'الحالة' : 'Status'}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {periods === null ? (
                          <tr>
                            <td colSpan={4}>{ar ? 'جاري التحميل…' : 'Loading…'}</td>
                          </tr>
                        ) : periods.length === 0 ? (
                          <tr>
                            <td colSpan={4}>
                              {ar ? 'لا فترات مقفلة بعد.' : 'No locked periods yet.'}
                            </td>
                          </tr>
                        ) : (
                          periods.map((period) => (
                            <tr key={period.id}>
                              <td>{period.from}</td>
                              <td>{period.to}</td>
                              <td>
                                {period.locked
                                  ? ar
                                    ? 'مقفلة'
                                    : 'Locked'
                                  : ar
                                    ? 'مفتوحة'
                                    : 'Open'}
                              </td>
                              <td>
                                {caps.manage && period.locked ? (
                                  <button
                                    type="button"
                                    className="button button--quiet button--sm"
                                    disabled={busy}
                                    onClick={() =>
                                      void run(async () => {
                                        const ok = await trust.ask({
                                          title: ar ? 'فتح الفترة المقفلة' : 'Unlock period',
                                          rows: [
                                            { label: ar ? 'من' : 'From', value: period.from },
                                            { label: ar ? 'إلى' : 'To', value: period.to },
                                          ],
                                          impact: ar
                                            ? 'سيُسمح مجدداً بالترحيل داخل هذا النطاق — سجّل سبباً إن أمكن.'
                                            : 'Posting inside this range will be allowed again — note a reason when possible.',
                                          tone: 'danger',
                                          confirmLabel: ar ? 'تأكيد الفتح' : 'Confirm unlock',
                                        });
                                        if (!ok) return;
                                        await browserNextMutation(
                                          '/api/owner/accounting/periods',
                                          {
                                            method: 'POST',
                                            body: JSON.stringify({
                                              from: period.from,
                                              to: period.to,
                                              lock: false,
                                            }),
                                          },
                                        );
                                      })
                                    }
                                  >
                                    {ar ? 'فتح' : 'Unlock'}
                                  </button>
                                ) : null}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </AccountingWorkspaceSection>
              </>
            }
          >
            {caps.manage ? (
              <form
                className="accounting-hub__form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const year = Number(periodForm.from.slice(0, 4));
                    const isYearClose =
                      periodForm.from.endsWith('-01-01') &&
                      periodForm.to.endsWith('-12-31') &&
                      periodForm.from.slice(0, 4) === periodForm.to.slice(0, 4);
                    const ok = await trust.ask({
                      title: isYearClose
                        ? ar
                          ? `تأكيد إقفال السنة ${year}`
                          : `Confirm year close ${year}`
                        : ar
                          ? 'تأكيد إقفال الفترة'
                          : 'Confirm period lock',
                      rows: [
                        { label: ar ? 'من' : 'From', value: periodForm.from },
                        { label: ar ? 'إلى' : 'To', value: periodForm.to },
                        ...(periodForm.note
                          ? [{ label: ar ? 'ملاحظة' : 'Note', value: periodForm.note }]
                          : []),
                      ],
                      impact: isYearClose
                        ? ar
                          ? 'سيُرحَّل قيد إقفال إلى الأرباح المحتجزة (3100) ثم تُقفل السنة بالكامل.'
                          : 'A closing journal will post into retained earnings (3100), then the year locks.'
                        : ar
                          ? 'أي ترحيل بتاريخ داخل الفترة سيُرفض حتى تُفتح مجدداً.'
                          : 'Any posting dated inside the range will be rejected until unlocked.',
                      tone: 'danger',
                      confirmLabel: isYearClose
                        ? ar
                          ? 'تأكيد إقفال السنة'
                          : 'Confirm year close'
                        : ar
                          ? 'تأكيد الإقفال'
                          : 'Confirm lock',
                    });
                    if (!ok) return;
                    if (isYearClose) {
                      await browserNextMutation('/api/owner/accounting/periods', {
                        method: 'POST',
                        body: JSON.stringify({
                          action: 'year_close',
                          year,
                          ...(periodForm.note ? { note: periodForm.note } : {}),
                        }),
                      });
                      return;
                    }
                    await browserNextMutation('/api/owner/accounting/periods', {
                      method: 'POST',
                      body: JSON.stringify({ ...periodForm, lock: true }),
                    });
                  });
                }}
              >
                <div className="accounting-hub__form-grid">
                  <label>
                    {ar ? 'من' : 'From'}
                    <input
                      type="date"
                      value={periodForm.from}
                      onChange={(event) =>
                        setPeriodForm((current) => ({ ...current, from: event.target.value }))
                      }
                      required
                    />
                  </label>
                  <label>
                    {ar ? 'إلى' : 'To'}
                    <input
                      type="date"
                      value={periodForm.to}
                      onChange={(event) =>
                        setPeriodForm((current) => ({ ...current, to: event.target.value }))
                      }
                      required
                    />
                  </label>
                  <label>
                    {ar ? 'ملاحظة' : 'Note'}
                    <input
                      value={periodForm.note}
                      onChange={(event) =>
                        setPeriodForm((current) => ({ ...current, note: event.target.value }))
                      }
                    />
                  </label>
                </div>
                <button className="button button--primary" type="submit" disabled={busy}>
                  {ar ? 'إقفال الفترة / السنة' : 'Lock period / year'}
                </button>
                <p className="accounting-hub__hint">
                  {ar
                    ? 'لإقفال سنة كاملة مع قيد الأرباح المحتجزة: من 01-01 إلى 12-31 لنفس السنة.'
                    : 'For full year close with retained-earnings journal: from 01-01 to 12-31 of the same year.'}
                </p>
              </form>
            ) : null}
          </AccountingWorkspace>
        </AccountingTabPanel>

        <AccountingTabPanel id="settings" tab={tab}>
          <AccountingSettingsPanel
            locale={locale}
            active={active && tab === 'settings'}
            canManage={caps.manage}
            busy={busy}
            onBusy={setBusy}
            onError={(message) => setError(message)}
          />
        </AccountingTabPanel>

        <AccountingTabPanel id="audit" tab={tab}>
          <div className="fin-dash fin-dash--workspace accounting-book">
            <AccountingIntegrityPanel locale={locale} active={active && tab === 'audit'} />
            <AccountingWorkspace
              title={ar ? 'سجل التدقيق المحاسبي' : 'Accounting audit trail'}
              hint={
                ar
                  ? 'أحداث الترحيل والإقفال والتغييرات المسجّلة على المستندات المحاسبية.'
                  : 'Posting, lock, and mutation events recorded on accounting documents.'
              }
              stats={[
                {
                  key: 'events',
                  label: ar ? 'الأحداث' : 'Events',
                  value: audit === null ? '—' : String(audit.length),
                },
              ]}
            >
              <div className="accounting-hub__table-wrap">
                <table className="accounting-hub__table">
                  <thead>
                    <tr>
                      <th>{ar ? 'الوقت' : 'When'}</th>
                      <th>{ar ? 'الحدث' : 'Event'}</th>
                      <th>{ar ? 'المورد' : 'Resource'}</th>
                      <th>{ar ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit === null ? (
                      <tr>
                        <td colSpan={4}>{ar ? 'جاري التحميل…' : 'Loading…'}</td>
                      </tr>
                    ) : audit.length === 0 ? (
                      <tr>
                        <td colSpan={4}>{ar ? 'لا أحداث بعد.' : 'No events yet.'}</td>
                      </tr>
                    ) : (
                      audit.map((row) => (
                        <tr key={row.id}>
                          <td>{row.occurredAt.replace('T', ' ').slice(0, 19)}</td>
                          <td>{workflowEventLabel(row.eventType, locale)}</td>
                          <td>
                            {accountingAuditResourceLabel(
                              row.resourceType,
                              row.resourceId,
                              locale,
                            )}
                          </td>
                          <td>
                            {accountingAuditStatusTransition(
                              row.fromStatus,
                              row.toStatus,
                              locale,
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </AccountingWorkspace>
          </div>
        </AccountingTabPanel>

        <AccountingEntryDrawer
          journalId={openJournalId}
          locale={locale}
          busy={busy}
          canPost={caps.post}
          onClose={() => setOpenJournalId(null)}
          onPost={(id) =>
            void run(async () => {
              const ok = await trust.ask({
                title: ar ? 'تأكيد ترحيل القيد' : 'Confirm journal post',
                rows: [{ label: ar ? 'معرّف القيد' : 'Journal id', value: id.slice(0, 8) + '…' }],
                impact: ar
                  ? 'سيُرحَّل القيد إلى الدفتر الرسمي ويظهر في التقارير.'
                  : 'The journal will post to the official books and appear in reports.',
                tone: 'success',
              });
              if (!ok) return;
              await browserNextMutation(`/api/owner/accounting/journals/${id}/post`, {
                method: 'POST',
                body: '{}',
              });
              setOpenJournalId(id);
            })
          }
          onChanged={() => void refreshAll({ silent: true })}
          onReverse={(id) => {
            void (async () => {
              const reviewOk = await trust.ask({
                title: ar ? 'تأكيد عكس القيد' : 'Confirm journal reverse',
                rows: [{ label: ar ? 'معرّف القيد' : 'Journal id', value: id.slice(0, 8) + '…' }],
                impact: ar
                  ? 'سيُنشأ قيد عكسي. للمعاملات الإلكترونية يلزم توثيق الاسترداد.'
                  : 'A reversing entry will be posted. Electronic lines require documented refund.',
                tone: 'danger',
                confirmLabel: ar ? 'متابعة وإدخال السبب' : 'Continue & enter reason',
              });
              if (!reviewOk) return;
              const reason = window.prompt(
                ar
                  ? 'سبب العكس / الاسترداد (مطلوب للمعاملات المرتبطة أو الإلكترونية):'
                  : 'Reason for reverse / refund (required for linked or electronic lines):',
                '',
              );
              if (reason === null) return;
              const refundOk = await trust.ask({
                title: ar ? 'توثيق الاسترداد' : 'Refund documentation',
                rows: [
                  {
                    label: ar ? 'التأكيد' : 'Confirm',
                    value: ar
                      ? 'الاسترداد أو فشل التحصيل موثّق'
                      : 'Refund or collection failure is documented',
                  },
                ],
                impact: ar
                  ? 'بدون هذا التأكيد لا يُسمح بعكس قيد إلكتروني.'
                  : 'Electronic reverse is blocked without this confirmation.',
                tone: 'danger',
                confirmLabel: ar ? 'نعم، موثّق' : 'Yes, documented',
              });
              if (!refundOk) return;
              await run(async () => {
                await browserNextMutation(`/api/owner/accounting/journals/${id}/reverse`, {
                  method: 'POST',
                  body: JSON.stringify({
                    occurredOn: todayIso(),
                    note: reason.trim() || undefined,
                    refundConfirmed: true,
                  }),
                });
                setOpenJournalId(null);
              });
            })();
          }}
        />
      </section>
    </AccountingTasksProvider>
  );
}

function reportCurrency(report: Record<string, unknown>): string {
  return typeof report.currency === 'string' && report.currency ? report.currency : 'OMR';
}

function reportTitle(kind: string, ar: boolean): string {
  const map: Record<string, { ar: string; en: string }> = {
    trial: { ar: 'ميزان المراجعة', en: 'Trial balance' },
    income: { ar: 'قائمة الدخل', en: 'Income statement' },
    balance: { ar: 'الميزانية العمومية', en: 'Balance sheet' },
    cashflow: { ar: 'التدفقات النقدية', en: 'Cash flow' },
    aging: { ar: 'أعمار الذمم', en: 'AR aging' },
  };
  const row = map[kind];
  return row ? (ar ? row.ar : row.en) : kind;
}

function reportShareSummary(
  report: Record<string, unknown>,
  kind: string,
  fromDate: string,
  toDate: string,
  ar: boolean,
): string {
  const currency = reportCurrency(report);
  const title = reportTitle(kind, ar);
  if (kind === 'income') {
    return `${title} (${fromDate} → ${toDate}): ${ar ? 'صافي الدخل' : 'net'} ${money(String(report.netIncomeMinor), currency, ar)}`;
  }
  if (kind === 'cashflow') {
    return `${title} (${fromDate} → ${toDate}): ${ar ? 'صافي النقد' : 'net cash'} ${money(String(report.netMinor), currency, ar)}`;
  }
  if (kind === 'aging') {
    return `${title}: ${ar ? 'المستحق' : 'outstanding'} ${money(String(report.totalOutstandingMinor), currency, ar)}`;
  }
  if (kind === 'balance') {
    return `${title} @ ${toDate}: ${report.balanced ? (ar ? 'متوازنة' : 'balanced') : ar ? 'غير متوازنة' : 'unbalanced'}`;
  }
  return `${title} (${fromDate} → ${toDate})`;
}

function ReportView({ ar, report }: { ar: boolean; report: Record<string, unknown> | null }) {
  if (!report) {
    return (
      <p className="accounting-hub__muted">
        {ar ? 'اختر تقريراً ثم اضغط عرض.' : 'Pick a report and run it.'}
      </p>
    );
  }
  const locale = ar ? 'ar' : 'en';
  const currency = reportCurrency(report);
  if (report.report === 'trial' && Array.isArray(report.rows)) {
    const rows = report.rows as Array<{
      code: string;
      nameAr: string;
      nameEn: string;
      type: string;
      currency: string;
      debitMinor: string;
      creditMinor: string;
    }>;
    return (
      <div className="accounting-hub__table-wrap">
        <table className="accounting-hub__table">
          <thead>
            <tr>
              <th>{ar ? 'الرمز' : 'Code'}</th>
              <th>{ar ? 'الحساب' : 'Account'}</th>
              <th>{ar ? 'النوع' : 'Type'}</th>
              <th className="num">{ar ? 'مدين' : 'Debit'}</th>
              <th className="num">{ar ? 'دائن' : 'Credit'}</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((row) => row.debitMinor !== '0' || row.creditMinor !== '0')
              .map((row) => (
                <tr key={`${row.code}-${row.currency}`}>
                  <td>{row.code}</td>
                  <td>{ar ? row.nameAr : row.nameEn}</td>
                  <td>{accountingAccountTypeLabel(row.type, locale)}</td>
                  <td className="num">{money(row.debitMinor, row.currency, ar)}</td>
                  <td className="num">{money(row.creditMinor, row.currency, ar)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (report.report === 'income') {
    const revenue = report.revenue as {
      totalMinor: string;
      rows: Array<{ code: string; nameAr: string; nameEn: string; balanceMinor: string }>;
    };
    const expenses = report.expenses as typeof revenue;
    return (
      <div className="accounting-hub__panel">
        <p>
          <strong>{ar ? 'صافي الدخل' : 'Net income'}:</strong>{' '}
          {money(String(report.netIncomeMinor), currency, ar)}
        </p>
        <SectionTable
          ar={ar}
          title={ar ? 'الإيرادات' : 'Revenue'}
          section={revenue}
          currency={currency}
        />
        <SectionTable
          ar={ar}
          title={ar ? 'المصروفات' : 'Expenses'}
          section={expenses}
          currency={currency}
        />
      </div>
    );
  }
  if (report.report === 'balance') {
    const assets = report.assets as {
      totalMinor: string;
      rows: Array<{ code: string; nameAr: string; nameEn: string; balanceMinor: string }>;
    };
    const liabilities = report.liabilities as typeof assets;
    const equity = report.equity as typeof assets;
    return (
      <div className="accounting-hub__panel">
        <p>
          {ar ? 'متوازنة؟' : 'Balanced?'}{' '}
          <strong>{report.balanced ? (ar ? 'نعم' : 'Yes') : ar ? 'لا' : 'No'}</strong>
          {!report.balanced ? ` · Δ ${money(String(report.differenceMinor), currency, ar)}` : null}
        </p>
        <SectionTable
          ar={ar}
          title={ar ? 'الأصول' : 'Assets'}
          section={assets}
          currency={currency}
        />
        <SectionTable
          ar={ar}
          title={ar ? 'الالتزامات' : 'Liabilities'}
          section={liabilities}
          currency={currency}
        />
        <SectionTable
          ar={ar}
          title={ar ? 'حقوق الملكية' : 'Equity'}
          section={equity}
          currency={currency}
        />
      </div>
    );
  }
  if (report.report === 'cashflow') {
    return (
      <div className="accounting-hub__panel">
        <p>
          {ar ? 'صافي النقد' : 'Net cash'}:{' '}
          <strong>{money(String(report.netMinor), currency, ar)}</strong>
        </p>
        <p className="accounting-hub__muted">
          {ar ? 'وارد' : 'In'} {money(String(report.inflowMinor), currency, ar)} ·{' '}
          {ar ? 'صادر' : 'Out'} {money(String(report.outflowMinor), currency, ar)}
        </p>
        {Array.isArray(report.lines) && report.lines.length ? (
          <div className="accounting-hub__table-wrap">
            <table className="accounting-hub__table">
              <thead>
                <tr>
                  <th>{ar ? 'التاريخ' : 'Date'}</th>
                  <th>{ar ? 'الرقم المتسلسل' : 'Serial'}</th>
                  <th>{ar ? 'رقم القيد اليدوي' : 'Manual number'}</th>
                  <th>{ar ? 'البيان' : 'Description'}</th>
                  <th className="num">{ar ? 'وارد' : 'In'}</th>
                  <th className="num">{ar ? 'صادر' : 'Out'}</th>
                </tr>
              </thead>
              <tbody>
                {(report.lines as Array<{
                  occurredOn: string;
                  reference: string;
                  documentNumber?: string | null;
                  description: string;
                  debitMinor: string;
                  creditMinor: string;
                }>).map((line, index) => (
                  <tr key={`${line.reference}-${index}`}>
                    <td>{line.occurredOn}</td>
                    <td dir="ltr">{line.reference}</td>
                    <td>{line.documentNumber || '—'}</td>
                    <td>{line.description}</td>
                    <td className="num">
                      {line.debitMinor !== '0' ? money(line.debitMinor, currency, ar) : '—'}
                    </td>
                    <td className="num">
                      {line.creditMinor !== '0' ? money(line.creditMinor, currency, ar) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    );
  }
  if (report.report === 'aging') {
    const buckets = report.buckets as Record<string, string>;
    const ledger = String(report.ledger || 'ar');
    return (
      <div className="accounting-hub__panel">
        <p>
          {ledger === 'ap'
            ? ar
              ? 'إجمالي الدائن'
              : 'Payables outstanding'
            : ar
              ? 'إجمالي المدين'
              : 'Receivables outstanding'}
          : <strong>{money(String(report.totalOutstandingMinor), currency, ar)}</strong>
        </p>
        <div className="accounting-hub__kpis">
          {Object.entries(buckets).map(([key, value]) => (
            <div className="accounting-hub__kpi" key={key}>
              <span>{accountingAgingBucketLabel(key, locale)}</span>
              <strong>{money(value, currency, ar)}</strong>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (report.report === 'vat') {
    return (
      <div className="accounting-hub__panel">
        <p className="accounting-hub__muted">
          {ar ? String(report.noteAr || '') : String(report.noteEn || '')}
        </p>
        <div className="accounting-hub__kpis">
          <div className="accounting-hub__kpi">
            <span>{ar ? 'مخرجات (2200)' : 'Output (2200)'}</span>
            <strong>{money(String(report.outputVatMinor), currency, ar)}</strong>
          </div>
          <div className="accounting-hub__kpi">
            <span>{ar ? 'مدخلات (1400)' : 'Input (1400)'}</span>
            <strong>{money(String(report.inputVatMinor), currency, ar)}</strong>
          </div>
          <div className="accounting-hub__kpi">
            <span>{ar ? 'صافي مستحق' : 'Net payable'}</span>
            <strong>{money(String(report.netPayableMinor), currency, ar)}</strong>
          </div>
        </div>
      </div>
    );
  }
  if (report.report === 'owner' && Array.isArray(report.properties)) {
    const rows = report.properties as Array<{
      propertyId: string;
      nameAr: string;
      nameEn: string;
      revenueMinor: string;
      expenseMinor: string;
      netMinor: string;
    }>;
    return (
      <div className="accounting-hub__panel">
        <p>
          {ar ? 'صافي المحفظة' : 'Portfolio net'}:{' '}
          <strong>{money(String(report.netMinor), currency, ar)}</strong>
        </p>
        <div className="accounting-hub__table-wrap">
          <table className="accounting-hub__table">
            <thead>
              <tr>
                <th>{ar ? 'العقار' : 'Property'}</th>
                <th className="num">{ar ? 'إيراد' : 'Revenue'}</th>
                <th className="num">{ar ? 'مصروف' : 'Expense'}</th>
                <th className="num">{ar ? 'صافي' : 'Net'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.propertyId}>
                  <td>{ar ? row.nameAr : row.nameEn}</td>
                  <td className="num">{money(row.revenueMinor, currency, ar)}</td>
                  <td className="num">{money(row.expenseMinor, currency, ar)}</td>
                  <td className="num">{money(row.netMinor, currency, ar)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  return <pre className="accounting-hub__muted">{JSON.stringify(report, null, 2)}</pre>;
}

function SectionTable({
  ar,
  title,
  section,
  currency,
}: {
  ar: boolean;
  title: string;
  section: {
    totalMinor: string;
    rows: Array<{ code: string; nameAr: string; nameEn: string; balanceMinor: string }>;
  };
  currency: string;
}) {
  return (
    <div>
      <h3>
        {title} · {money(section.totalMinor, currency, ar)}
      </h3>
      <div className="accounting-hub__table-wrap">
        <table className="accounting-hub__table">
          <tbody>
            {section.rows.map((row) => (
              <tr key={row.code}>
                <td>{row.code}</td>
                <td>{ar ? row.nameAr : row.nameEn}</td>
                <td className="num">{money(row.balanceMinor, currency, ar)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
