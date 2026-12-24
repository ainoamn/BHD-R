'use client';

import { useSearchParams } from 'next/navigation';
import {
  Fragment,
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from '@/i18n/navigation';
import { AccountingFollowTask } from '@/components/accounting/accounting-follow-task';
import {
  AccountingSerialFields,
  useNextJournalReference,
} from '@/components/accounting/accounting-serial-fields';
import { muscatTodayClient } from '@/components/accounting/receipt-voucher-fields';
import { AccountingRowMenu } from '@/components/accounting/accounting-row-menu';
import { DepositClaimsAdmin } from '@/components/accounting/deposit-claims-admin';
import { DepositReconciliation } from '@/components/accounting/deposit-receipts';
import {
  AccountingWorkspace,
  type AccountingWorkspaceStat,
} from '@/components/accounting/accounting-workspace';
import { accountingHubCopy } from '@/lib/accounting-hub-copy';
import { ModalPortal } from '@/components/modal-portal';
import {
  DepositRefundCell,
  DepositRefundForm,
  type RefundSubmit,
} from '@/components/stays/stay-deposit-refund-admin';
import {
  fetchAccountingJson,
  getAccountingCache,
} from '@/lib/accounting-client-cache';
import { ApiError, browserNextMutation } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { PENDING_APPROVALS_CHANGED_EVENT } from '@/lib/pending-approvals-shared';
import type { DepositClaimView } from '@/lib/stay-deposit-claims';
import {
  depositRefundDocHref,
  depositTransferReceiptHref,
} from '@/lib/stay-deposit-settlement-docs';
import { domainStatusLabel } from '@/lib/ui-labels';

type Row = Record<string, string | null>;
type Viewer = { canPayRefunds: boolean; canDecideRefunds: boolean };
type DepositsPayload = {
  rows?: Row[];
  claims?: Record<string, DepositClaimView[]>;
  viewer?: Viewer;
};
type Filter = 'open' | 'awaiting_refund_transfer' | 'deposit_held' | 'deposit_settled' | 'all';

const ORDER: Record<string, number> = {
  awaiting_refund_transfer: 0,
  awaiting_deposit_refund: 1,
  deposit_held: 2,
  deposit_settled: 3,
};

const TONE: Record<string, string> = {
  awaiting_refund_transfer: 'danger',
  awaiting_deposit_refund: 'warn',
  deposit_held: 'info',
  deposit_settled: 'ready',
};

function totals(rows: Row[], pick: (row: Row) => string | null | undefined) {
  const sums = new Map<string, bigint>();
  for (const row of rows) {
    const value = pick(row);
    if (!value || !/^\d+$/.test(value)) continue;
    const currency = row.currency || 'OMR';
    sums.set(currency, (sums.get(currency) ?? 0n) + BigInt(value));
  }
  return [...sums.entries()];
}

/** Refund and deduction once the host decided; both null while the decision is pending. */
function settlementSplit(row: Row): { refund: string | null; deducted: string | null } {
  const deposit = row.depositMinor;
  if (!deposit || !/^\d+$/.test(deposit)) return { refund: null, deducted: null };
  if (row.refundStatus === 'rejected') return { refund: '0', deducted: deposit };
  const amount = row.refundAmountMinor;
  if (
    (row.refundStatus !== 'approved' && row.refundStatus !== 'executed') ||
    !amount ||
    !/^\d+$/.test(amount)
  ) {
    return { refund: null, deducted: null };
  }
  const kept = BigInt(deposit) - BigInt(amount);
  return { refund: amount, deducted: (kept > 0n ? kept : 0n).toString() };
}

function formatDay(value: string, ar: boolean): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(ar ? 'ar-OM-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Muscat',
  }).format(date);
}

function pendingRefund(row: Row): string | null {
  return row.status === 'awaiting_refund_transfer'
    ? (row.refundDueMinor ?? row.refundAmountMinor ?? null)
    : null;
}

/**
 * Stay deposits on the accountant page: money held in trust, apart from income, rent,
 * maintenance and salaries. The accountant transfers approved refunds from here; whatever the
 * owner deducted becomes the property's income, with a receipt linked to the refund receipt.
 */
export function DepositLedgerPanel({
  portal,
  locale,
  active,
}: {
  portal: string;
  locale: 'ar' | 'en';
  active: boolean;
}) {
  const ar = locale === 'ar';
  const searchParams = useSearchParams();
  const focusId = active ? searchParams.get('focus') : null;
  const [rows, setRows] = useState<Row[] | null>(() => {
    const cached = getAccountingCache<DepositsPayload>('/api/owner/accounting/deposits');
    return cached?.rows ?? null;
  });
  const [claims, setClaims] = useState<Record<string, DepositClaimView[]>>(() => {
    const cached = getAccountingCache<DepositsPayload>('/api/owner/accounting/deposits');
    return cached?.claims ?? {};
  });
  const [viewer, setViewer] = useState<Viewer>(() => {
    const cached = getAccountingCache<DepositsPayload>('/api/owner/accounting/deposits');
    return cached?.viewer ?? { canPayRefunds: false, canDecideRefunds: false };
  });
  const [hidden, setHidden] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  /** Open items first — what the accountant usually needs to act on. */
  const [filter, setFilter] = useState<Filter>('open');
  const [payoutId, setPayoutId] = useState<string | null>(null);
  const [payoutDocumentNumber, setPayoutDocumentNumber] = useState('');
  const nextPayoutReference = useNextJournalReference(Boolean(payoutId), muscatTodayClient());
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const silentReload = useRef(false);

  useEffect(() => {
    const onLiveChange = () => {
      silentReload.current = true;
      setReloadKey((key) => key + 1);
    };
    window.addEventListener(LIVE_CHANGE_EVENT, onLiveChange);
    return () => window.removeEventListener(LIVE_CHANGE_EVENT, onLiveChange);
  }, []);

  useEffect(() => {
    if (!active) {
      if (rows === null) {
        const cached = getAccountingCache<DepositsPayload>('/api/owner/accounting/deposits');
        if (cached) {
          setRows(cached.rows ?? []);
          setClaims(cached.claims ?? {});
          setViewer(cached.viewer ?? { canPayRefunds: false, canDecideRefunds: false });
        }
      }
      return;
    }
    const cached = getAccountingCache<DepositsPayload>('/api/owner/accounting/deposits');
    if (cached && rows === null) {
      setRows(cached.rows ?? []);
      setClaims(cached.claims ?? {});
      setViewer(cached.viewer ?? { canPayRefunds: false, canDecideRefunds: false });
    }
    const controller = new AbortController();
    const silent = silentReload.current || rows !== null;
    silentReload.current = false;
    const forceNetwork = reloadKey > 0;
    void (async () => {
      try {
        const payload = await fetchAccountingJson<DepositsPayload>(
          '/api/owner/accounting/deposits',
          { preferCache: !forceNetwork && rows !== null, signal: controller.signal },
        );
        const apply = () => {
          setRows(payload.rows ?? []);
          setClaims(payload.claims ?? {});
          setViewer(payload.viewer ?? { canPayRefunds: false, canDecideRefunds: false });
          setFailed(false);
          setHidden(false);
        };
        if (silent) startTransition(apply);
        else apply();
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : '';
        if (/401|403|unauthorized|forbidden/i.test(message)) {
          setHidden(true);
          return;
        }
        if (!silent && rows === null) setFailed(true);
      }
    })();
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keep rows; reload on tab/live only
  }, [active, reloadKey]);

  useEffect(() => {
    if (!focusId || !rows?.length) return;
    if (rows.some((row) => row.id === focusId)) {
      setFilter('all');
      setExpanded((current) => ({ ...current, [focusId]: true }));
    }
    const timer = window.setTimeout(() => {
      document
        .getElementById(`deposit-${focusId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusId, rows]);

  const claimOpen = useMemo(() => {
    const ids = new Set<string>();
    for (const [bookingId, list] of Object.entries(claims)) {
      if (list.some((claim) => claim.status === 'open' || claim.status === 'escalated')) {
        ids.add(bookingId);
      }
    }
    return ids;
  }, [claims]);

  const sorted = useMemo(
    () =>
      [...(rows ?? [])].sort(
        (a, b) =>
          Number(claimOpen.has(b.id ?? '')) - Number(claimOpen.has(a.id ?? '')) ||
          (ORDER[a.status ?? ''] ?? 9) - (ORDER[b.status ?? ''] ?? 9) ||
          (b.settledOn ?? b.receivedOn ?? '').localeCompare(a.settledOn ?? a.receivedOn ?? ''),
      ),
    [rows, claimOpen],
  );

  const visible = useMemo(
    () =>
      sorted.filter((row) => {
        if (filter === 'all') return true;
        if (filter === 'open')
          return row.status !== 'deposit_settled' || claimOpen.has(row.id ?? '');
        if (filter === 'deposit_held')
          return row.status === 'deposit_held' || row.status === 'awaiting_deposit_refund';
        return row.status === filter;
      }),
    [sorted, filter, claimOpen],
  );

  if (hidden) return null;

  const ready = rows !== null;
  const all = rows ?? [];
  const held = all.filter((row) => row.status !== 'deposit_settled');
  const awaiting = all.filter((row) => row.status === 'awaiting_refund_transfer');
  const copy = accountingHubCopy(locale);
  const filters: Array<[Filter, string]> = [
    ['open', ar ? 'تحتاج إجراء' : 'Needs action'],
    ['awaiting_refund_transfer', ar ? 'للتحويل' : 'To pay'],
    ['deposit_held', ar ? 'محتجزة' : 'Held'],
    ['deposit_settled', ar ? 'محوّلة' : 'Transferred'],
    ['all', ar ? 'الكل' : 'All'],
  ];

  function moneyValues(values: Array<[string, bigint]>) {
    return values.length
      ? values
          .map(([currency, value]) => formatMoney(value.toString(), currency, locale))
          .join(' · ')
      : formatMoney('0', 'OMR', locale);
  }

  const workspaceStats: AccountingWorkspaceStat[] = [
    {
      key: 'all',
      label: ar ? 'الأمانات' : 'Deposits',
      value: ready ? String(all.length) : '—',
      active: filter === 'all',
      onClick: () => setFilter('all'),
    },
    {
      key: 'held',
      label: ar ? 'محتجز' : 'Held',
      value: ready ? moneyValues(totals(held, (row) => row.depositMinor)) : '—',
      title: ar ? 'أمانة' : 'In trust',
      active: filter === 'deposit_held',
      onClick: () => setFilter('deposit_held'),
    },
    {
      key: 'pay',
      label: ar ? 'للتحويل' : 'To pay',
      value: ready ? moneyValues(totals(awaiting, pendingRefund)) : '—',
      title: ar ? 'معتمد' : 'Approved',
      active: filter === 'awaiting_refund_transfer',
      onClick: () => setFilter('awaiting_refund_transfer'),
    },
    {
      key: 'paid',
      label: ar ? 'حُوّل' : 'Paid out',
      value: ready ? moneyValues(totals(all, (row) => row.refundedMinor)) : '—',
      title: ar ? 'للضيوف' : 'To guests',
      active: filter === 'deposit_settled',
      onClick: () => setFilter('deposit_settled'),
    },
    {
      key: 'kept',
      label: ar ? 'مخصوم' : 'Kept',
      value: ready ? moneyValues(totals(all, (row) => row.retainedMinor)) : '—',
      title: ar ? 'دخل العقار' : 'Property income',
    },
  ];

  async function submitPayout(row: Row, value: RefundSubmit) {
    const bookingId = row.id ?? '';
    const propertyId = row.propertyId ?? '';
    if (!bookingId || !propertyId || value.action !== 'refund_payout') return;
    setBusyId(bookingId);
    setNotice(null);
    try {
      await browserNextMutation(`/api/owner/properties/${encodeURIComponent(propertyId)}/records`, {
        method: 'POST',
        body: JSON.stringify({
          ...value,
          bookingId,
          ...(payoutDocumentNumber.trim() ? { documentNumber: payoutDocumentNumber.trim() } : {}),
        }),
      });
      setPayoutId(null);
      const kept =
        /^\d+$/.test(row.depositMinor ?? '') && /^\d+$/.test(row.refundAmountMinor ?? '')
          ? BigInt(row.depositMinor!) - BigInt(row.refundAmountMinor!)
          : 0n;
      const currency = row.currency || 'OMR';
      setNotice({
        tone: 'success',
        text: ar
          ? `تم تسجيل تحويل تأمين الحجز ${row.reference}${
              kept > 0n
                ? `، وسُجّل ${formatMoney(kept.toString(), currency, locale)} دخلاً للعقار بإيصال مرتبط بإيصال الاسترداد`
                : ''
            }. المعاملة مكتملة حتى دون تأكيد الضيف.`
          : `Deposit transfer recorded for ${row.reference}${
              kept > 0n
                ? `; ${formatMoney(kept.toString(), currency, locale)} was booked as property income with a linked receipt`
                : ''
            }. The transfer is complete without guest confirmation.`,
      });
      window.dispatchEvent(new Event(PENDING_APPROVALS_CHANGED_EVENT));
      setReloadKey((key) => key + 1);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      setNotice({
        tone: 'error',
        text:
          code === 'forbidden'
            ? ar
              ? 'تحويل التأمين لمن يملك صلاحية صرف المبالغ المستردة.'
              : 'Only staff allowed to pay refunds can record the transfer.'
            : code === 'refund_not_approved'
              ? ar
                ? 'هذا الاسترداد لم يعد بانتظار التحويل؛ حُدّثت القائمة.'
                : 'This refund is no longer awaiting transfer; the list was refreshed.'
              : ar
                ? 'تعذّر تسجيل التحويل. تحقّق من البيانات وحاول مجدداً.'
                : 'Could not record the transfer. Check the details and try again.',
      });
      if (code === 'refund_not_approved') setReloadKey((key) => key + 1);
    } finally {
      setBusyId(null);
    }
  }

  function kindLabel(kind: string | null | undefined) {
    if (kind === 'reservation_deposit') return ar ? 'عربون' : 'Booking';
    if (kind === 'stay_payment_refund') return ar ? 'إلغاء حجز' : 'Cancel payback';
    return ar ? 'أمانة' : 'Deposit';
  }

  return (
    <div className="deposit-ledger" id="deposits">
      <AccountingWorkspace
        title={copy.depositsTitle}
        hint={copy.depositsHint}
        stats={workspaceStats}
        actions={
          awaiting.length ? (
            <span className="deposit-ledger__cue" role="status">
              {ar
                ? `${awaiting.length} بانتظار تحويلك`
                : `${awaiting.length} awaiting your transfer`}
            </span>
          ) : null
        }
        beforeSection={
          claimOpen.size ? (
            <div className="deposit-ledger__alert" role="status">
              <strong>
                {ar
                  ? `${claimOpen.size} بلاغ ضيف عن التأمين بانتظار تحقق المحاسب`
                  : `${claimOpen.size} guest deposit report(s) awaiting accountant review`}
              </strong>
              <p>
                {ar
                  ? 'افتح التفاصيل من قائمة الإجراءات ثم راجع ملاحظة الضيف.'
                  : 'Open details from the actions menu, then review the guest note.'}
              </p>
            </div>
          ) : null
        }
      >
        <div className="cheque-cms__status-rail" role="tablist" aria-label={ar ? 'تصفية' : 'Filter'}>
          {filters.map(([key, label]) => {
            const count =
              key === 'all'
                ? all.length
                : key === 'open'
                  ? all.filter(
                      (row) =>
                        row.status === 'awaiting_refund_transfer' ||
                        row.status === 'awaiting_deposit_refund' ||
                        claimOpen.has(row.id ?? ''),
                    ).length
                  : all.filter((row) => row.status === key).length;
            return (
              <button
                key={key}
                type="button"
                className={`cheque-cms__status-chip${filter === key ? ' is-active' : ''}`}
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
              >
                <span>{label}</span>
                <em>{ready ? count : '—'}</em>
              </button>
            );
          })}
        </div>

        {notice ? (
          <p
            className={`notice notice--${notice.tone}`}
            role={notice.tone === 'error' ? 'alert' : 'status'}
          >
            {notice.text}
          </p>
        ) : null}

        {failed ? (
          <p className="accounting-hub__error" role="alert">
            {ar ? 'تعذّر تحميل أمانات التأمين.' : 'Could not load the deposits.'}{' '}
            <button
              type="button"
              className="button button--quiet button--sm"
              onClick={() => setReloadKey((key) => key + 1)}
            >
              {ar ? 'إعادة المحاولة' : 'Retry'}
            </button>
          </p>
        ) : null}

        <div className="accounting-hub__table-wrap">
          <table className="accounting-hub__table accounting-hub__table--interactive">
            <thead>
              <tr>
                <th>{ar ? 'النوع' : 'Kind'}</th>
                <th>{ar ? 'الحالة' : 'Status'}</th>
                <th>{ar ? 'المرجع' : 'Ref'}</th>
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
                  <td colSpan={8}>{ar ? 'جاري التحميل…' : 'Loading…'}</td>
                </tr>
              ) : !visible.length ? (
                <tr>
                  <td colSpan={8}>
                    {all.length
                      ? ar
                        ? 'لا توجد مبالغ تأمين في هذا التصنيف.'
                        : 'No deposits in this view.'
                      : ar
                        ? 'لا توجد مبالغ تأمين أو عربون مسجّلة بعد.'
                        : 'No stay deposits or booking deposits yet.'}
                  </td>
                </tr>
              ) : (
                visible.map((row) => {
                  const id = row.id ?? '';
                  const propertyId = row.propertyId ?? '';
                  const status = row.status ?? '';
                  const property = ar ? row.propertyName : row.propertyNameEn;
                  const propertyHref = `/${portal}/properties/${encodeURIComponent(propertyId)}`;
                  const currency = row.currency || 'OMR';
                  const split = settlementSplit(row);
                  const hasClaim = claimOpen.has(id);
                  const isOpen = expanded[id] ?? (hasClaim || focusId === id);
                  const detailsId = `deposit-details-${id}`;
                  const money = (value: string | null) =>
                    value === null ? '—' : formatMoney(value, currency, locale);
                  const claimKinds = (claims[id] ?? []).filter(
                    (claim) => claim.status === 'open' || claim.status === 'escalated',
                  );
                  const notReceivedClaim = claimKinds.some((claim) => claim.kind === 'not_received');
                  const party = [row.party || row.guestName, property, row.unitCode]
                    .filter((part) => part && part !== '—')
                    .join(' · ');
                  const note = [
                    row.refundRequestedAt
                      ? `${ar ? 'طلب' : 'Asked'} ${formatDay(row.refundRequestedAt, ar)}`
                      : null,
                    split.refund && split.refund !== '0'
                      ? `${ar ? 'يرد' : 'Refund'} ${money(split.refund)}`
                      : null,
                    split.deducted && split.deducted !== '0'
                      ? `${ar ? 'خصم' : 'Keep'} ${money(split.deducted)}`
                      : null,
                    hasClaim
                      ? notReceivedClaim
                        ? ar
                          ? 'اعتراض: لم يصل المبلغ'
                          : 'Objection: not received'
                        : ar
                          ? 'اعتراض مفتوح'
                          : 'Open claim'
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  const title = row.guestName || row.party || (ar ? 'تأمين إقامة' : 'Stay deposit');
                  return (
                    <Fragment key={id}>
                      <tr
                        id={`deposit-${id}`}
                        data-kind={row.kind || 'deposit'}
                        data-status={status}
                        className={[
                          `is-status-${TONE[status] ?? 'muted'}`,
                          focusId === id ? 'is-focus' : '',
                          hasClaim ? 'is-claim' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                      >
                        <td>
                          <span
                            className={`accounting-hub__chip accounting-hub__chip--${
                              row.kind === 'reservation_deposit'
                                ? 'deposit'
                                : row.kind === 'stay_payment_refund'
                                  ? 'expense'
                                  : 'cash'
                            }`}
                          >
                            <i aria-hidden="true" />
                            {kindLabel(row.kind)}
                          </span>
                        </td>
                        <td>
                          <span className={`pmh-badge pmh-badge--${TONE[status] ?? 'muted'}`}>
                            {domainStatusLabel(status, locale)}
                          </span>
                        </td>
                        <td dir="ltr">{row.reference || '—'}</td>
                        <td>{title}</td>
                        <td>{party || '—'}</td>
                        <td>{note || '—'}</td>
                        <td className="num">{money(row.depositMinor ?? null)}</td>
                        <td>
                          <AccountingRowMenu locale={locale}>
                            {row.kind !== 'reservation_deposit' &&
                            status === 'awaiting_refund_transfer' &&
                            viewer.canPayRefunds ? (
                              <button
                                type="button"
                                role="menuitem"
                                className="accounting-act accounting-act--print"
                                disabled={busyId === id}
                                onClick={() => {
                                  setNotice(null);
                                  setPayoutDocumentNumber(row.reference ?? '');
                                  setPayoutId(payoutId === id ? null : id);
                                }}
                              >
                                {ar ? 'حوّل' : 'Transfer'}
                              </button>
                            ) : null}
                            {row.kind !== 'reservation_deposit' &&
                            row.refundStatus === 'executed' &&
                            row.reference ? (
                              <>
                                {row.refundReceipt ? (
                                  <a
                                    role="menuitem"
                                    className="accounting-act accounting-act--send"
                                    href={depositTransferReceiptHref(row.reference)}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {ar ? 'إيصال التحويل' : 'Transfer slip'}
                                  </a>
                                ) : null}
                                {row.refundReceiptNo ? (
                                  <Link
                                    role="menuitem"
                                    className="accounting-act"
                                    href={depositRefundDocHref(row.reference)}
                                    prefetch={false}
                                  >
                                    {ar ? 'مستند عكس المعاملة' : 'Reverse document'}
                                  </Link>
                                ) : null}
                              </>
                            ) : null}
                            <AccountingFollowTask
                              locale={locale}
                              kind="deposit"
                              sourceId={id}
                              title={`${row.reference ?? id} · ${property ?? ''}`.trim()}
                              detail={[row.unitCode, row.guestName].filter(Boolean).join(' · ')}
                              dueOn={row.refundRequestedAt?.slice(0, 10)}
                            />
                            <button
                              type="button"
                              role="menuitem"
                              className="accounting-act accounting-act--archive"
                              aria-expanded={isOpen}
                              aria-controls={detailsId}
                              onClick={() =>
                                setExpanded((map) => ({ ...map, [id]: !isOpen }))
                              }
                            >
                              {isOpen
                                ? ar
                                  ? 'إخفاء التفاصيل'
                                  : 'Hide details'
                                : ar
                                  ? 'تفاصيل'
                                  : 'Details'}
                            </button>
                            {row.kind !== 'reservation_deposit' &&
                            status === 'awaiting_deposit_refund' &&
                            viewer.canDecideRefunds ? (
                              <Link
                                role="menuitem"
                                className="accounting-act"
                                href={`${propertyHref}?section=bookings&focus=${encodeURIComponent(id)}`}
                                prefetch={false}
                              >
                                {ar ? 'قرار الاسترداد (المالك)' : 'Refund decision (owner)'}
                              </Link>
                            ) : null}
                            {propertyId ? (
                              <Link
                                role="menuitem"
                                className="accounting-act"
                                href={`${propertyHref}?section=accounting&focus=${encodeURIComponent(id)}`}
                                prefetch={false}
                              >
                                {ar ? 'حسابات العقار' : 'Property accounting'}
                              </Link>
                            ) : null}
                          </AccountingRowMenu>
                        </td>
                      </tr>
                      {row.kind !== 'reservation_deposit' && payoutId === id ? (
                        <tr>
                          <td colSpan={8}>
                            <ModalPortal onClose={() => !busyId && setPayoutId(null)}>
                              <div
                                className="ops-modal ops-modal--create deposit-payout-modal"
                                role="presentation"
                                onMouseDown={(event) => {
                                  if (event.target === event.currentTarget && !busyId) {
                                    setPayoutId(null);
                                  }
                                }}
                              >
                                <section
                                  className="ops-modal__card deposit-payout-modal__card accounting-doc-modal"
                                  role="dialog"
                                  aria-modal="true"
                                  aria-labelledby={`deposit-payout-title-${id}`}
                                  dir={ar ? 'rtl' : 'ltr'}
                                >
                                  <header>
                                    <div>
                                      <span className="ops-kicker" dir="ltr">
                                        {row.reference}
                                      </span>
                                      <h2 id={`deposit-payout-title-${id}`}>
                                        {row.kind === 'stay_payment_refund'
                                          ? ar
                                            ? 'تحويل مبلغ الحجز'
                                            : 'Transfer booking payment'
                                          : ar
                                            ? 'تحويل التأمين'
                                            : 'Transfer deposit'}
                                      </h2>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setPayoutId(null)}
                                      disabled={Boolean(busyId)}
                                      aria-label={ar ? 'إغلاق' : 'Close'}
                                    >
                                      ×
                                    </button>
                                  </header>
                                  <div className="deposit-payout-modal__body">
                                    <AccountingSerialFields
                                      locale={locale}
                                      serial={nextPayoutReference}
                                      documentNumber={payoutDocumentNumber || row.reference || ''}
                                      onDocumentNumber={setPayoutDocumentNumber}
                                      disabled={Boolean(busyId)}
                                    />
                                    <DepositRefundForm
                                      mode="payout"
                                      row={{ ...row, kind: 'deposit_refund' }}
                                      locale={locale}
                                      busy={busyId === id}
                                      defaultAmount=""
                                      onSubmit={(value) => void submitPayout(row, value)}
                                      onCancel={() => setPayoutId(null)}
                                    />
                                  </div>
                                </section>
                              </div>
                            </ModalPortal>
                          </td>
                        </tr>
                      ) : null}
                      {isOpen ? (
                        <tr className="deposit-ledger__detail-row">
                          <td colSpan={8}>
                            <div className="deposit-ledger__details" id={detailsId}>
                              {row.kind === 'reservation_deposit' ? (
                                <p className="accounting-hub__muted--soft">
                                  {row.refundDecisionNote ||
                                    (ar
                                      ? 'عربون مدفوع من موقع الحجز (إيجار/بيع).'
                                      : 'Deposit paid on the website booking (rent/sale).')}
                                </p>
                              ) : (
                                <div className="deposit-ledger__item-body">
                                  <section className="deposit-ledger__panel">
                                    <h3 className="deposit-ledger__panel-title">
                                      {ar ? 'التسوية' : 'Settlement'}
                                    </h3>
                                    <DepositReconciliation
                                      row={row}
                                      locale={locale}
                                      hideNote={Boolean(row.refundStatus)}
                                      onError={(message) =>
                                        setNotice({ tone: 'error', text: message })
                                      }
                                    />
                                  </section>
                                  {row.refundStatus ? (
                                    <section className="deposit-ledger__panel deposit-ledger__panel--refund">
                                      <h3 className="deposit-ledger__panel-title">
                                        {ar ? 'تفاصيل الاسترداد' : 'Refund details'}
                                      </h3>
                                      <DepositRefundCell
                                        row={{ ...row, kind: 'deposit_refund' }}
                                        locale={locale}
                                        receiptHref={
                                          row.refundReceipt && row.reference
                                            ? depositTransferReceiptHref(row.reference)
                                            : null
                                        }
                                      />
                                    </section>
                                  ) : null}
                                  <DepositClaimsAdmin
                                    claims={claims[id] ?? []}
                                    currency={row.currency || 'OMR'}
                                    canRefer={viewer.canDecideRefunds}
                                    canDecide={viewer.canPayRefunds}
                                    locale={locale}
                                    preferOpen={focusId === id}
                                    onDone={(next, reload) => {
                                      setNotice(next);
                                      if (!reload) return;
                                      window.dispatchEvent(
                                        new Event(PENDING_APPROVALS_CHANGED_EVENT),
                                      );
                                      setReloadKey((key) => key + 1);
                                    }}
                                  />
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </AccountingWorkspace>
    </div>
  );
}
