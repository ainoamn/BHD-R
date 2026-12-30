'use client';

import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatMoney } from '@/lib/format';
import { BadgeChips } from '@/components/badges/badge-chips';
import {
  FilterableTenantTable,
  type TenantTableColumn,
  type TenantTableRow,
} from '@/components/filterable-tenant-table';
import { ModalPortal } from '@/components/modal-portal';
import {
  ContractKindChip,
  contractKindChipLabel,
  contractKindTone,
} from '@/components/contract-kind-chip';
import { SoftPortalLink as Link } from '@/components/soft-portal-link';
import { TenantRenewalIntentList } from '@/components/tenant-renewal-intent-list';
import { TenantRequestLauncher } from '@/components/tenant-request-form';
import { TenantRequestsList, tenantCanPayMaintenance } from '@/components/tenant-requests-list';
import { MaintenancePaymentButton } from '@/components/maintenance-payment';
import { TenantRowActionLink, TenantRowActionMenu } from '@/components/tenant-row-action-menu';
import {
  requestLeasesOf,
  TenantArrearsSummary,
  TenantStatements,
} from '@/components/tenant-statement';
import type { BadgeChip } from '@/lib/badges-shared';
import {
  stayPaymentKindLabel,
  stayPaymentMethodLabel,
  tenantDepositRefundPhase,
  tenantDepositRefundStatusLabel,
  tenantDepositRefundStatusTone,
  tenantPaymentCategoryLabel,
  tenantPaymentHoldStatus,
} from '@/lib/stay-booking-payment-labels';
import { displayStayCheckoutOn } from '@/lib/stay-period-times';
import {
  leaseExpiryBand,
  leaseExpiryBandTone,
} from '@/lib/lease-renewal-window';
import {
  invoiceOutstandingMinor,
  reservationHref,
  stayHref,
  tenancyAlertLabel,
  tenancyContractGroups,
  tenancyEffectiveContractEndsOn,
  tenancyEffectiveLeaseEndsOn,
  tenancyLandlordName,
  tenancyPremisesLabel,
  tenancyUnitLabel,
  viewingHref,
  type MyTenancy,
  type TenancyContract,
  type TenancyDepositRefund,
  type TenancyLease,
} from '@/lib/tenancy-shared';
import {
  collectionPercent,
  isoDay,
  muscatTodayIso,
  tenantContractStats,
  tenantRentFinance,
  tenantUtilityFinance,
  utilityBillIsOverdue,
} from '@/lib/tenant-finance';
import type { TenantRating } from '@/lib/tenant-space-client-cache';
import { OPEN_TENANT_REQUEST } from '@/lib/tenant-requests-shared';
import { TENANT_SPACE_SECTIONS, type TenantSpaceView } from '@/lib/tenant-soft-nav';
import { domainStatusLabel, stayStatusLabel } from '@/lib/ui-labels';

export type { TenantSpaceView };
export { TENANT_SPACE_SECTIONS };

const OPEN_INVOICE = new Set(['issued', 'partially_paid', 'overdue']);

type Ctx = { ar: boolean; locale: 'ar' | 'en'; data: MyTenancy };

function formatDate(value: string | null | undefined, ar: boolean): string {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(ar ? 'ar-OM' : 'en-OM', { dateStyle: 'medium' }).format(date);
}

function period(
  from: string | null,
  to: string | null,
  ar: boolean,
  stayType?: string | null,
): string {
  if (!from && !to) return '—';
  const displayTo = from && to && stayType ? displayStayCheckoutOn(stayType, from, to) : to;
  if (from && displayTo && from.slice(0, 10) === displayTo.slice(0, 10)) {
    return formatDate(from, ar);
  }
  return `${formatDate(from, ar)} ${ar ? '←' : '→'} ${formatDate(displayTo, ar)}`;
}

function clockTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.trim().match(/^(\d{1,2}):(\d{2})/);
  return match ? `${match[1]!.padStart(2, '0')}:${match[2]}` : value.trim();
}

function dayWithTime(
  dateOn: string | null | undefined,
  time: string | null | undefined,
  ar: boolean,
): string {
  if (!dateOn) return '—';
  const day = formatDate(dateOn, ar);
  const clock = clockTime(time);
  return clock ? `${day} · ${clock}` : day;
}

function contractDisplayEndsOn(contract: TenancyContract): string | null {
  if (!contract.startsOn || !contract.endsOn) return contract.endsOn;
  return displayStayCheckoutOn(contract.stayType, contract.startsOn, contract.endsOn);
}

function leaseDisplayEndsOn(lease: MyTenancy['leases'][number]): string {
  return tenancyEffectiveLeaseEndsOn(lease);
}

function money(amountMinor: string | null, currency: string | null, locale: string): string {
  return amountMinor && currency ? formatMoney(amountMinor, currency, locale) : '—';
}

type StatusTone = 'action' | 'good' | 'danger' | 'warn' | 'orange' | 'info' | 'quiet';

function Status({ label, tone }: { label: string; tone?: StatusTone | undefined }) {
  return <span className={`tenant-status${tone ? ` tenant-status--${tone}` : ''}`}>{label}</span>;
}

type PreviewFact = { label: string; value: ReactNode };
type PreviewItem = {
  id: string;
  title: string;
  eyebrow?: string;
  summary?: string;
  /** Visible money on the title row (invoice total, payment amount, …). */
  amount?: string;
  status?: ReactNode;
  tone?: string;
  facts: PreviewFact[];
  /** Rich body for complex records (statements, request threads). */
  detail?: ReactNode;
  href?: string | null;
  hrefLabel?: string | null;
};

function addMinor(map: Map<string, bigint>, currency: string, value: bigint) {
  if (!currency || value === 0n) return;
  map.set(currency, (map.get(currency) ?? 0n) + value);
}

function formatMoneyMap(
  map: Map<string, bigint>,
  locale: string,
  zeroCurrency: string | null,
): string {
  const parts = [...map.entries()]
    .filter(([, value]) => value !== 0n)
    .map(([currency, value]) => formatMoney(value.toString(), currency, locale));
  if (parts.length) return parts.join(' · ');
  return zeroCurrency ? formatMoney('0', zeroCurrency, locale) : '—';
}

function tenantFinanceMoney(data: MyTenancy, locale: string) {
  return tenantRentFinance(data, locale);
}

function tenantUtilityMoney(data: MyTenancy, locale: string) {
  return tenantUtilityFinance(data, locale);
}

type RingTone = 'teal' | 'navy' | 'gold' | 'forest' | 'amber' | 'coral' | 'rose' | 'slate';

function TenantRingMeter({
  valueLabel,
  label,
  percent,
  tone,
  size = 'md',
}: {
  valueLabel: string;
  label: string;
  percent: number;
  tone: RingTone;
  size?: 'lg' | 'md' | 'sm';
}) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <div
      className={`obd-ring obd-ring--${size} obd-ring--${tone}`}
      style={{
        background: `conic-gradient(var(--obd-ring-fill) ${pct}%, var(--obd-ring-track) 0)`,
      }}
      aria-label={`${label}: ${valueLabel}`}
    >
      <div className="obd-ring__core">
        <strong>{valueLabel}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}

/** Rent paid vs deposit held/refunded — for the tenant payments summary. */
function tenantPaymentMoney(data: MyTenancy, locale: string) {
  const rentPaid = new Map<string, bigint>();
  const depositHeld = new Map<string, bigint>();
  const depositRefunded = new Map<string, bigint>();

  for (const payment of data.payments) {
    const amount = BigInt(payment.amountMinor || '0');
    const refundedRaw = BigInt(payment.refundedMinor || '0');
    const refunded = refundedRaw > amount ? amount : refundedRaw;
    const net = amount > refunded ? amount - refunded : 0n;
    if (payment.stayKind === 'deposit') {
      addMinor(depositHeld, payment.currency, net);
      addMinor(depositRefunded, payment.currency, refunded);
    } else {
      addMinor(rentPaid, payment.currency, net);
    }
  }

  // Long-term lease security deposits (outside contract total) still held.
  for (const item of data.statements) {
    for (const line of item.statement.lines) {
      if (line.kind !== 'deposit') continue;
      const paid = BigInt(line.paidMinor || '0');
      if (paid <= 0n) continue;
      addMinor(depositHeld, item.currency, paid);
    }
  }

  const zeroCurrency =
    data.payments[0]?.currency ??
    data.statements[0]?.currency ??
    data.invoices[0]?.currency ??
    null;
  const has = (map: Map<string, bigint>) => [...map.values()].some((value) => value !== 0n);
  return {
    rentPaid: formatMoneyMap(rentPaid, locale, zeroCurrency),
    depositHeld: formatMoneyMap(depositHeld, locale, zeroCurrency),
    depositRefunded: formatMoneyMap(depositRefunded, locale, zeroCurrency),
    hasRentPaid: has(rentPaid),
    hasDepositHeld: has(depositHeld),
    hasDepositRefunded: has(depositRefunded),
  };
}

function takeRows<T>(rows: T[], limit?: number): T[] {
  return limit != null ? rows.slice(0, limit) : rows;
}

/** Title row + «استعراض» modal — keeps the home wide and light on every screen. */
function PreviewList({ items, ar, empty }: { items: PreviewItem[]; ar: boolean; empty: string }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = items.find((item) => item.id === openId) ?? null;
  if (!items.length) {
    return (
      <div className="tenant-home__empty" role="status">
        <p>{empty}</p>
      </div>
    );
  }
  return (
    <>
      <ul className="tenant-preview-list">
        {items.map((item) => (
          <li
            key={item.id}
            className={`tenant-preview-row${item.tone ? ` tenant-preview-row--${item.tone}` : ''}`}
          >
            <div className="tenant-preview-row__main">
              {item.eyebrow ? (
                <span className="tenant-preview-row__eyebrow">{item.eyebrow}</span>
              ) : null}
              <div className="tenant-preview-row__headline">
                <strong className="tenant-preview-row__title">{item.title}</strong>
                {item.amount ? (
                  <strong className="tenant-preview-row__amount" dir="ltr">
                    {item.amount}
                  </strong>
                ) : null}
              </div>
              {item.summary ? (
                <span className="tenant-preview-row__summary">{item.summary}</span>
              ) : null}
            </div>
            <div className="tenant-preview-row__side">
              {item.status}
              {item.href ? (
                <Link href={item.href} className="button button--quiet button--sm">
                  {item.hrefLabel ?? (ar ? 'فتح' : 'Open')}
                </Link>
              ) : null}
              <button
                type="button"
                className="button button--quiet button--sm"
                onClick={() => setOpenId(item.id)}
              >
                {ar ? 'تفاصيل' : 'Details'}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {open ? (
        <ModalPortal onClose={() => setOpenId(null)}>
          <div
            className="ops-modal ops-modal--create tenant-detail-modal"
            role="presentation"
            onClick={() => setOpenId(null)}
          >
            <div
              className="ops-modal__card tenant-detail-modal__card"
              role="dialog"
              aria-modal="true"
              aria-labelledby={`tenant-detail-${open.id}`}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="ops-modal__head">
                <div>
                  {open.eyebrow ? <p className="tenant-kicker">{open.eyebrow}</p> : null}
                  <h2 id={`tenant-detail-${open.id}`}>{open.title}</h2>
                </div>
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setOpenId(null)}
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </header>
              <div className="tenant-detail-modal__body">
                {open.status ? (
                  <div className="tenant-detail-modal__status">{open.status}</div>
                ) : null}
                {open.facts.length ? (
                  <dl className="tenant-detail-modal__facts">
                    {open.facts.map((fact) => (
                      <div key={fact.label}>
                        <dt>{fact.label}</dt>
                        <dd>{fact.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {open.detail ? (
                  <div className="tenant-detail-modal__detail">{open.detail}</div>
                ) : null}
                {open.href ? (
                  <div className="tenant-detail-modal__footer">
                    <Link href={open.href} className="button button--primary">
                      {open.hrefLabel ?? (ar ? 'فتح' : 'Open')}
                    </Link>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </ModalPortal>
      ) : null}
    </>
  );
}

function muscatTodayClient(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat' }).format(new Date());
}

function expiryToneForEndsOn(endsOn: string | null | undefined): StatusTone | null {
  return leaseExpiryBandTone(leaseExpiryBand(endsOn, muscatTodayClient()));
}

function contractLifecycleLabel(
  contract: TenancyContract,
  ar: boolean,
  endsOn?: string | null,
): {
  label: string;
  tone: StatusTone | undefined;
} {
  const awaitingMe =
    ['sent', 'partially_signed'].includes(contract.status) && !contract.tenantSigned;
  if (awaitingMe) {
    return {
      label: ar ? 'بانتظار توقيعك' : 'Awaiting your signature',
      tone: 'action',
    };
  }
  if (contract.status === 'terminated' || contract.status === 'void') {
    return { label: ar ? 'ملغى' : 'Cancelled', tone: 'quiet' };
  }

  const stay = contract.stayBookingStatus;
  if (stay) {
    switch (stay) {
      case 'no_show':
        return { label: ar ? 'تخلف عن الحضور' : 'No-show', tone: 'warn' };
      case 'cancelled':
      case 'expired':
      case 'payment_failed':
        return { label: ar ? 'ملغى' : 'Cancelled', tone: 'quiet' };
      case 'checked_out':
      case 'closed':
        return { label: ar ? 'منتهٍ' : 'Ended', tone: 'info' };
      case 'checked_in':
      case 'confirmed':
      case 'paid':
      case 'pre_arrival': {
        const stayTone = expiryToneForEndsOn(endsOn ?? contract.endsOn) ?? 'good';
        return { label: ar ? 'ساري' : 'Active', tone: stayTone };
      }
      case 'payment_pending':
      case 'request_pending':
        return { label: stayStatusLabel(stay, ar), tone: 'action' };
      default:
        return { label: stayStatusLabel(stay, ar), tone: 'info' };
    }
  }

  if (contract.status === 'signed') {
    const tone = expiryToneForEndsOn(endsOn ?? contract.endsOn) ?? 'good';
    return { label: ar ? 'ساري' : 'Active', tone };
  }
  return { label: domainStatusLabel(contract.status, ar), tone: 'info' };
}

function contractStatusCell(
  contract: TenancyContract,
  ar: boolean,
  endsOn?: string | null,
) {
  const { label, tone } = contractLifecycleLabel(contract, ar, endsOn);
  return <Status label={label} tone={tone} />;
}

function leaseStatusCell(lease: TenancyLease, ar: boolean) {
  const label = domainStatusLabel(lease.status, ar);
  if (lease.status !== 'active') {
    return (
      <Status
        label={label}
        tone={
          lease.status === 'cancel_requested' || lease.status === 'clearance_pending'
            ? 'warn'
            : lease.status === 'cancelled' || lease.status === 'terminated'
              ? 'quiet'
              : lease.status === 'ended'
                ? 'info'
                : undefined
        }
      />
    );
  }
  const tone = expiryToneForEndsOn(leaseDisplayEndsOn(lease)) ?? 'good';
  return <Status label={label} tone={tone} />;
}

function ContractsTable({ ar, locale, data }: Ctx) {
  const groups = tenancyContractGroups(data.contracts);
  const columns: TenantTableColumn[] = [
    { key: 'reference', label: ar ? 'العقد' : 'Contract' },
    { key: 'unit', label: ar ? 'الوحدة' : 'Unit' },
    { key: 'landlord', label: ar ? 'المالك' : 'Landlord' },
    { key: 'startsOn', label: ar ? 'البداية' : 'Starts', kind: 'date' },
    { key: 'endsOn', label: ar ? 'النهاية' : 'Ends', kind: 'date' },
    { key: 'status', label: ar ? 'الحالة' : 'Status', kind: 'text' },
    { key: 'amount', label: ar ? 'القيمة' : 'Value' },
    { key: 'action', label: '', kind: 'none' },
  ];
  const rows: TenantTableRow[] = groups.map(({ root: contract, attachments }) => {
    const effectiveEnds =
      tenancyEffectiveContractEndsOn(contract, attachments, data.leases) ??
      contractDisplayEndsOn(contract);
    const endsOn =
      contract.startsOn && effectiveEnds
        ? displayStayCheckoutOn(contract.stayType, contract.startsOn, effectiveEnds)
        : effectiveEnds;
    const daily = Boolean(contract.stayReference || contract.stayType);
    const status = contractLifecycleLabel(contract, ar, endsOn);
    const relatedIds = new Set([contract.id, ...attachments.map((row) => row.id)]);
    const leaseId =
      data.leases.find(
        (row) =>
          (row.contractId != null && relatedIds.has(row.contractId)) ||
          (row.renewalPendingContractId != null && relatedIds.has(row.renewalPendingContractId)),
      )?.id ??
      data.statements.find((row) => row.contractId != null && relatedIds.has(row.contractId))
        ?.leaseId ??
      null;
    const openRenewal = data.contracts.find(
      (row) =>
        row.kind === 'renewal' &&
        row.parentContractId === contract.id &&
        (row.status === 'sent' || row.status === 'partially_signed') &&
        !row.tenantSigned,
    );
    const renewHref = openRenewal
      ? `/tenant/contracts/${openRenewal.id}`
      : leaseId
        ? `/tenant/leases/${leaseId}/renew`
        : `/tenant/contracts?focus=renewal`;
    const financeHref = leaseId
      ? `/tenant/invoices?lease=${encodeURIComponent(leaseId)}`
      : '/tenant/invoices';
    const notesHref = leaseId
      ? `/tenant/requests?lease=${encodeURIComponent(leaseId)}`
      : '/tenant/requests';
    return {
      id: contract.id,
      values: {
        reference: contract.reference,
        unit: tenancyUnitLabel(contract, ar),
        landlord: tenancyLandlordName(contract.landlord, ar),
        startsOn: contract.startsOn?.slice(0, 10) ?? '',
        endsOn: endsOn?.slice(0, 10) ?? '',
        status: status.label,
        amount: money(contract.amountMinor, contract.currency, locale),
        action: '',
      },
      cells: [
        <span key="ref" className="tenant-table__ref">
          <span className="tenant-table__ref-head">
            <ContractKindChip kind={contract.kind} ar={ar} />
            <Link className="tenant-table__ref-link" href={`/tenant/contracts/${contract.id}`}>
              <bdi>{contract.reference}</bdi>
            </Link>
          </span>
          {attachments.length ? (
            <small className="tenant-table__sub">
              {ar ? `${attachments.length} مرفق` : `${attachments.length} attached`}
              {' · '}
              {attachments
                .map((item) => contractKindChipLabel(item.kind, ar))
                .filter((label, index, all) => all.indexOf(label) === index)
                .join(' · ')}
            </small>
          ) : null}
        </span>,
        <span key="unit">
          {tenancyUnitLabel(contract, ar)}
          {contract.stayReference ? (
            <small className="tenant-table__sub">
              {ar ? 'إقامة يومية' : 'Daily stay'} · <bdi>{contract.stayReference}</bdi>
            </small>
          ) : null}
        </span>,
        tenancyLandlordName(contract.landlord, ar),
        dayWithTime(contract.startsOn, daily ? contract.checkInTime : null, ar),
        dayWithTime(endsOn, daily ? contract.checkOutTime : null, ar),
        contractStatusCell(contract, ar, endsOn),
        money(contract.amountMinor, contract.currency, locale),
        <TenantRowActionMenu key="menu" ar={ar}>
          <TenantRowActionLink href={`/tenant/contracts/${contract.id}`}>
            {ar ? 'الاطلاع على العقد' : 'View contract'}
          </TenantRowActionLink>
          {!daily ? (
            <TenantRowActionLink href={renewHref}>
              {ar ? 'التجديد' : 'Renew'}
            </TenantRowActionLink>
          ) : null}
          <TenantRowActionLink href={financeHref}>
            {ar ? 'الخلفيات المالية' : 'Financial background'}
          </TenantRowActionLink>
          <TenantRowActionLink href={notesHref}>
            {ar ? 'الملاحظات والإجراءات' : 'Notes & actions'}
          </TenantRowActionLink>
        </TenantRowActionMenu>,
      ],
    };
  });
  return (
    <FilterableTenantTable
      columns={columns}
      rows={rows}
      ar={ar}
      empty={ar ? 'لا عقود بعد.' : 'No contracts yet.'}
      defaultSortKey="startsOn"
    />
  );
}

function LeasesTable({ ar, locale, data }: Ctx) {
  const columns: TenantTableColumn[] = [
    { key: 'unit', label: ar ? 'الوحدة' : 'Unit' },
    { key: 'landlord', label: ar ? 'المالك' : 'Landlord' },
    { key: 'type', label: ar ? 'النوع' : 'Type' },
    { key: 'startsOn', label: ar ? 'البداية' : 'Starts', kind: 'date' },
    { key: 'endsOn', label: ar ? 'النهاية' : 'Ends', kind: 'date' },
    { key: 'rent', label: ar ? 'الإيجار' : 'Rent' },
    { key: 'status', label: ar ? 'الحالة' : 'Status' },
    { key: 'action', label: '', kind: 'none' },
  ];
  const rows: TenantTableRow[] = data.leases.map((lease) => {
    const endsOn = leaseDisplayEndsOn(lease);
    return {
    id: lease.id,
    values: {
      unit: tenancyUnitLabel(lease, ar),
      landlord: tenancyLandlordName(lease.landlord, ar),
      type: lease.fromStay ? (ar ? 'إقامة يومية' : 'Daily stay') : ar ? 'إيجار' : 'Lease',
      startsOn: lease.startsOn?.slice(0, 10) ?? '',
      endsOn: endsOn.slice(0, 10),
      rent: money(lease.rentMinor, lease.currency, locale),
      status: domainStatusLabel(lease.status, ar),
      action: '',
    },
    cells: [
      tenancyUnitLabel(lease, ar),
      tenancyLandlordName(lease.landlord, ar),
      lease.fromStay ? (ar ? 'إقامة يومية' : 'Daily stay') : ar ? 'إيجار' : 'Lease',
      formatDate(lease.startsOn, ar),
      formatDate(endsOn, ar),
      money(lease.rentMinor, lease.currency, locale),
      leaseStatusCell(lease, ar),
      lease.contractId ? (
        <Link key="open" className="ops-action" href={`/tenant/contracts/${lease.contractId}`}>
          {ar ? 'العقد' : 'Contract'}
        </Link>
      ) : (
        '—'
      ),
    ],
  };
  });
  return (
    <FilterableTenantTable
      columns={columns}
      rows={rows}
      ar={ar}
      empty={ar ? 'لا إيجارات.' : 'No leases.'}
      defaultSortKey="startsOn"
    />
  );
}

function depositRefundStatusCell(refund: TenancyDepositRefund | null | undefined, ar: boolean) {
  if (!refund) return null;
  const phase = tenantDepositRefundPhase(refund);
  return (
    <Status
      label={tenantDepositRefundStatusLabel(phase, ar)}
      tone={tenantDepositRefundStatusTone(phase)}
    />
  );
}

function InvoicesTable({ ar, locale, data, openOnly = false }: Ctx & { openOnly?: boolean }) {
  const source = openOnly
    ? data.invoices.filter((invoice) => OPEN_INVOICE.has(invoice.status))
    : data.invoices;
  const columns: TenantTableColumn[] = [
    { key: 'number', label: ar ? 'الفاتورة' : 'Invoice' },
    { key: 'premises', label: ar ? 'العقار' : 'Property' },
    { key: 'landlord', label: ar ? 'المالك' : 'Landlord' },
    { key: 'issuedOn', label: ar ? 'الإصدار' : 'Issued', kind: 'date' },
    { key: 'dueOn', label: ar ? 'الاستحقاق' : 'Due', kind: 'date' },
    { key: 'total', label: ar ? 'الإجمالي' : 'Total' },
    { key: 'outstanding', label: ar ? 'المتبقي' : 'Outstanding' },
    { key: 'status', label: ar ? 'الحالة' : 'Status' },
    { key: 'action', label: '', kind: 'none' },
  ];
  const rows: TenantTableRow[] = source.map((invoice) => {
    const refundStatus = depositRefundStatusCell(invoice.depositRefund, ar);
    const pastDue =
      OPEN_INVOICE.has(invoice.status) &&
      Boolean(isoDay(invoice.dueOn) && isoDay(invoice.dueOn) < muscatTodayIso());
    const invoiceStatus = pastDue ? 'overdue' : invoice.status;
    const statusLabel = invoice.depositRefund
      ? tenantDepositRefundStatusLabel(tenantDepositRefundPhase(invoice.depositRefund), ar)
      : domainStatusLabel(invoiceStatus, ar);
    return {
      id: invoice.id,
      values: {
        number: invoice.number,
        premises: tenancyPremisesLabel(invoice, ar),
        landlord: tenancyLandlordName(invoice.landlord, ar),
        issuedOn: invoice.issuedOn?.slice(0, 10) ?? '',
        dueOn: invoice.dueOn?.slice(0, 10) ?? '',
        total: money(invoice.totalMinor, invoice.currency, locale),
        outstanding: money(invoiceOutstandingMinor(invoice), invoice.currency, locale),
        status: statusLabel,
        action: '',
      },
      cells: [
        <span key="num" className="tenant-table__ref">
          <bdi>{invoice.number}</bdi>
          {invoice.stayReference ? (
            <small className="tenant-table__sub">{ar ? 'إقامة يومية' : 'Daily stay'}</small>
          ) : null}
        </span>,
        tenancyPremisesLabel(invoice, ar),
        tenancyLandlordName(invoice.landlord, ar),
        formatDate(invoice.issuedOn, ar),
        formatDate(invoice.dueOn, ar),
        money(invoice.totalMinor, invoice.currency, locale),
        money(invoiceOutstandingMinor(invoice), invoice.currency, locale),
        refundStatus ?? (
          <Status
            key="status"
            label={domainStatusLabel(invoiceStatus, ar)}
            tone={
              invoiceStatus === 'overdue' || invoiceStatus === 'partially_paid'
                ? invoiceStatus === 'overdue'
                  ? 'danger'
                  : 'action'
                : invoiceStatus === 'paid'
                  ? 'good'
                  : undefined
            }
          />
        ),
        <span key="docs" className="tenant-doc-links">
          {invoice.receiptHref ? (
            <Link className="tenant-doc-link tenant-doc-link--receipt" href={invoice.receiptHref}>
              {ar ? 'إيصال القبض' : 'Receipt'}
            </Link>
          ) : OPEN_INVOICE.has(invoice.status) ? (
            <span className="tenant-doc-link tenant-doc-link--invoice">
              {ar ? 'الفاتورة' : 'Invoice'}
            </span>
          ) : null}
          {invoice.depositRefund?.transferReceiptHref ? (
            <a
              className="tenant-doc-link tenant-doc-link--receipt"
              href={invoice.depositRefund.transferReceiptHref}
              target="_blank"
              rel="noreferrer"
            >
              {ar ? 'إيصال التحويل' : 'Transfer slip'}
            </a>
          ) : null}
          {invoice.depositRefund?.refundDocHref ? (
            <Link
              className="tenant-doc-link tenant-doc-link--receipt"
              href={invoice.depositRefund.refundDocHref}
            >
              {ar ? 'مستند عكس المعاملة' : 'Reverse document'}
            </Link>
          ) : null}
        </span>,
      ],
    };
  });
  return (
    <FilterableTenantTable
      columns={columns}
      rows={rows}
      ar={ar}
      empty={
        openOnly ? (ar ? 'لا فواتير مستحقة.' : 'Nothing due.') : ar ? 'لا فواتير.' : 'No invoices.'
      }
      defaultSortKey="dueOn"
    />
  );
}

function UtilityBillsTable({ ar, locale, data }: Ctx) {
  const columns: TenantTableColumn[] = [
    { key: 'service', label: ar ? 'الخدمة' : 'Service' },
    { key: 'premises', label: ar ? 'العقار' : 'Property' },
    { key: 'period', label: ar ? 'الفترة' : 'Period' },
    { key: 'landlord', label: ar ? 'المالك' : 'Landlord' },
    { key: 'dueOn', label: ar ? 'الاستحقاق' : 'Due', kind: 'date' },
    { key: 'total', label: ar ? 'المبلغ' : 'Amount' },
    { key: 'paid', label: ar ? 'المدفوع' : 'Paid' },
    { key: 'outstanding', label: ar ? 'المتبقي' : 'Outstanding' },
    { key: 'status', label: ar ? 'الحالة' : 'Status' },
  ];
  const statusLabel = (status: string) =>
    status === 'paid'
      ? ar
        ? 'مدفوعة'
        : 'Paid'
      : status === 'partial'
        ? ar
          ? 'مدفوعة جزئياً'
          : 'Partly paid'
        : status === 'overdue'
          ? ar
            ? 'متأخرة'
            : 'Overdue'
          : ar
            ? 'مستحقة'
            : 'Due';
  const rows: TenantTableRow[] = (data.utilityBills ?? []).map((bill) => {
    const left = (BigInt(bill.amountMinor || '0') - BigInt(bill.paidMinor || '0')).toString();
    const period = `${bill.periodYear}-${String(bill.periodMonth).padStart(2, '0')}`;
    const billStatus = utilityBillIsOverdue(bill) ? 'overdue' : bill.status;
    return {
      id: bill.id,
      values: {
        service: ar ? bill.serviceAr : bill.serviceEn,
        premises: tenancyPremisesLabel(bill, ar),
        period,
        landlord: tenancyLandlordName(bill.landlord, ar),
        dueOn: bill.dueOn ?? '',
        total: money(bill.amountMinor, bill.currency, locale),
        paid: money(bill.paidMinor, bill.currency, locale),
        outstanding: money(left, bill.currency, locale),
        status: statusLabel(billStatus),
      },
      cells: [
        ar ? bill.serviceAr : bill.serviceEn,
        tenancyPremisesLabel(bill, ar),
        period,
        tenancyLandlordName(bill.landlord, ar),
        bill.dueOn ?? '—',
        money(bill.amountMinor, bill.currency, locale),
        money(bill.paidMinor, bill.currency, locale),
        money(left, bill.currency, locale),
        statusLabel(billStatus),
      ],
    };
  });
  return (
    <FilterableTenantTable
      columns={columns}
      rows={rows}
      ar={ar}
      empty={ar ? 'لا فواتير خدمة لهذا العقار.' : 'No utility bills for this property.'}
      defaultSortKey="dueOn"
    />
  );
}

function PaymentsTable({ ar, locale, data }: Ctx) {
  const columns: TenantTableColumn[] = [
    { key: 'receivedAt', label: ar ? 'التاريخ' : 'Date', kind: 'date' },
    { key: 'reference', label: ar ? 'المرجع' : 'Reference' },
    { key: 'landlord', label: ar ? 'المالك' : 'Landlord' },
    { key: 'amount', label: ar ? 'المبلغ' : 'Amount' },
    { key: 'refunded', label: ar ? 'المسترد' : 'Refunded' },
    { key: 'method', label: ar ? 'الطريقة' : 'Method' },
    { key: 'status', label: ar ? 'الحالة' : 'Status' },
    { key: 'action', label: '', kind: 'none' },
  ];
  const rows: TenantTableRow[] = data.payments.map((payment) => {
    const hold = tenantPaymentHoldStatus(payment, ar);
    const amount = BigInt(payment.amountMinor || '0');
    const refundedRaw = BigInt(payment.refundedMinor || '0');
    const refunded = refundedRaw > amount ? amount : refundedRaw;
    const held = amount > refunded ? amount - refunded : 0n;
    const method = payment.stayReference
      ? stayPaymentMethodLabel(payment.method, ar)
      : payment.method || '—';
    return {
      id: payment.id,
      values: {
        receivedAt: payment.receivedAt?.slice(0, 10) ?? '',
        reference: payment.invoiceNumber ?? '',
        landlord: tenancyLandlordName(payment.landlord, ar),
        amount: money(
          payment.stayKind === 'deposit' ? held.toString() : payment.amountMinor,
          payment.currency,
          locale,
        ),
        refunded: refunded > 0n ? money(refunded.toString(), payment.currency, locale) : '',
        method,
        status: hold.label,
        action: '',
      },
      cells: [
        formatDate(payment.receivedAt, ar),
        <span key="ref" className="tenant-table__ref">
          <bdi>{payment.invoiceNumber}</bdi>
          <small className="tenant-table__sub">
            {tenantPaymentCategoryLabel(payment.stayKind, ar)}
            {payment.stayKind ? ` · ${stayPaymentKindLabel(payment.stayKind, ar)}` : ''}
          </small>
        </span>,
        tenancyLandlordName(payment.landlord, ar),
        money(
          payment.stayKind === 'deposit' ? held.toString() : payment.amountMinor,
          payment.currency,
          locale,
        ),
        refunded > 0n ? money(refunded.toString(), payment.currency, locale) : '—',
        method,
        <Status key="hold" label={hold.label} tone={hold.tone} />,
        <span key="docs" className="tenant-doc-links">
          {payment.receiptHref ? (
            <Link className="tenant-doc-link tenant-doc-link--receipt" href={payment.receiptHref}>
              {ar ? 'إيصال القبض' : 'Receipt'}
            </Link>
          ) : null}
          {payment.depositRefund?.transferReceiptHref ? (
            <a
              className="tenant-doc-link tenant-doc-link--receipt"
              href={payment.depositRefund.transferReceiptHref}
              target="_blank"
              rel="noreferrer"
            >
              {ar ? 'إيصال التحويل' : 'Transfer slip'}
            </a>
          ) : null}
          {payment.depositRefund?.refundDocHref ? (
            <Link
              className="tenant-doc-link tenant-doc-link--receipt"
              href={payment.depositRefund.refundDocHref}
            >
              {ar ? 'مستند عكس المعاملة' : 'Reverse document'}
            </Link>
          ) : null}
        </span>,
      ],
    };
  });
  return (
    <FilterableTenantTable
      columns={columns}
      rows={rows}
      ar={ar}
      empty={ar ? 'لا مدفوعات.' : 'No payments.'}
      defaultSortKey="receivedAt"
    />
  );
}

function BookingsTable({ ar, locale, data }: Ctx) {
  const items = bookingPreviewItems(data, ar, locale);
  const columns: TenantTableColumn[] = [
    { key: 'kind', label: ar ? 'النوع' : 'Type' },
    { key: 'title', label: ar ? 'العنوان' : 'Title' },
    { key: 'summary', label: ar ? 'التفاصيل' : 'Details' },
    { key: 'status', label: ar ? 'الحالة' : 'Status' },
    { key: 'action', label: '', kind: 'none' },
  ];
  const rows: TenantTableRow[] = items.map((item) => ({
    id: item.id,
    values: {
      kind: item.eyebrow ?? '',
      title: item.title,
      summary: item.summary ?? '',
      status: typeof item.status === 'string' ? item.status : (item.eyebrow ?? ''),
      action: '',
    },
    cells: [
      item.eyebrow ?? '—',
      item.title,
      item.summary ?? '—',
      item.status ?? '—',
      item.href ? (
        <Link key="open" className="button button--quiet button--sm" href={item.href}>
          {item.hrefLabel ?? (ar ? 'فتح' : 'Open')}
        </Link>
      ) : (
        '—'
      ),
    ],
  }));
  // Fix status values from facts for search
  for (let i = 0; i < items.length; i += 1) {
    const statusFact = items[i]!.facts.find((fact) =>
      ar ? fact.label === 'الحالة' : fact.label === 'Status',
    );
    if (statusFact && typeof statusFact.value === 'string') {
      rows[i]!.values.status = statusFact.value;
    }
  }
  return (
    <FilterableTenantTable
      columns={columns}
      rows={rows}
      ar={ar}
      empty={ar ? 'لا حجوزات بعد.' : 'No bookings yet.'}
    />
  );
}

/** New vs renewal framing for attention cells (same look as عقودي chips). */
function alertContractFrame(
  alert: MyTenancy['alerts'][number],
  data: MyTenancy,
): { tone: 'contract-new' | 'contract-renewal'; kind: string | null } | null {
  if (alert.kind === 'contract_sign' || alert.kind === 'renewal_docs_fix') {
    const related = data.contracts.find((contract) => contract.id === alert.id);
    const kind = related?.kind ?? 'initial';
    return {
      tone: contractKindTone(kind) === 'renewal' ? 'contract-renewal' : 'contract-new',
      kind,
    };
  }
  // Ending lease → renewal path (orange). New booking awaiting contract → new path (blue).
  if (alert.kind === 'lease_expiring') {
    return { tone: 'contract-renewal', kind: 'renewal' };
  }
  if (
    alert.kind === 'reservation_review' ||
    alert.kind === 'reservation_payment' ||
    alert.kind === 'reservation_sign'
  ) {
    return { tone: 'contract-new', kind: 'initial' };
  }
  return null;
}

function AlertsList({ ar, locale, data }: Ctx) {
  const items: PreviewItem[] = data.alerts.map((alert) => {
    const meta = [
      alert.date ? formatDate(alert.date, ar) : '',
      alert.amountMinor && alert.currency
        ? formatMoney(alert.amountMinor, alert.currency, locale)
        : '',
    ].filter(Boolean);
    const frame = alertContractFrame(alert, data);
    const eyebrow = frame ? contractKindChipLabel(frame.kind, ar) : ar ? 'تنبيه' : 'Alert';
    return {
      id: `alert:${alert.kind}:${alert.id}`,
      title: tenancyAlertLabel(alert.kind, ar),
      eyebrow,
      summary: [alert.reference, ...meta].filter(Boolean).join(' · '),
      tone: 'danger',
      status: (
        <span className="tenant-preview-row__status-stack">
          {frame ? <ContractKindChip kind={frame.kind} ar={ar} /> : null}
          {alert.action ? (
            <Status label={ar ? 'يتطلب إجراءً' : 'Action needed'} tone="action" />
          ) : null}
        </span>
      ),
      facts: [
        { label: ar ? 'المرجع' : 'Reference', value: <bdi>{alert.reference}</bdi> },
        ...(alert.date
          ? [{ label: ar ? 'التاريخ' : 'Date', value: formatDate(alert.date, ar) }]
          : []),
        ...(alert.amountMinor && alert.currency
          ? [
              {
                label: ar ? 'المبلغ' : 'Amount',
                value: formatMoney(alert.amountMinor, alert.currency, locale),
              },
            ]
          : []),
      ],
      href: alert.href,
      hrefLabel:
        alert.kind === 'reservation_sign'
          ? ar
            ? 'رفع وتوقيع'
            : 'Upload & sign'
          : alert.kind === 'lease_expiring'
            ? ar
              ? 'متابعة التجديد'
              : 'Continue renewal'
            : ar
              ? 'متابعة'
              : 'Continue',
    };
  });
  return (
    <PreviewList
      items={items}
      ar={ar}
      empty={ar ? 'لا شيء يحتاج انتباهك الآن.' : 'Nothing needs your attention right now.'}
    />
  );
}

function bookingPreviewItems(
  data: MyTenancy,
  ar: boolean,
  locale: string,
  limit?: number,
): PreviewItem[] {
  const viewings = takeRows(data.viewings, limit).map((viewing) => {
    const place =
      (ar
        ? viewing.propertyNameAr || viewing.propertyNameEn
        : viewing.propertyNameEn || viewing.propertyNameAr) ?? tenancyUnitLabel(viewing, ar);
    const when = viewing.scheduledAt || viewing.preferredAt || viewing.createdAt;
    const href = viewingHref(viewing);
    return {
      id: `viewing:${viewing.id}`,
      title: place,
      eyebrow: ar ? 'معاينة' : 'Viewing',
      summary: `${tenancyUnitLabel(viewing, ar)} · ${formatDate(when, ar)}`,
      status: <Status label={domainStatusLabel(viewing.status, ar)} tone="info" />,
      facts: [
        { label: ar ? 'المرجع' : 'Reference', value: <bdi>{viewing.reference}</bdi> },
        { label: ar ? 'الوحدة' : 'Unit', value: tenancyUnitLabel(viewing, ar) },
        { label: ar ? 'المالك' : 'Landlord', value: tenancyLandlordName(viewing.landlord, ar) },
        {
          label: viewing.scheduledAt ? (ar ? 'الموعد' : 'Appointment') : ar ? 'الطلب' : 'Requested',
          value: formatDate(when, ar),
        },
        { label: ar ? 'الحالة' : 'Status', value: domainStatusLabel(viewing.status, ar) },
      ],
      href,
      ...(href ? { hrefLabel: ar ? 'بطاقة الزيارة' : 'Visit pass' } : {}),
    } satisfies PreviewItem;
  });
  const stays = takeRows(data.stays, limit).map((stay) => {
    const title =
      (ar ? stay.titleAr || stay.titleEn : stay.titleEn || stay.titleAr) ?? stay.referenceCode;
    return {
      id: `stay:${stay.id}`,
      title,
      eyebrow: ar ? 'إقامة يومية' : 'Daily stay',
      summary: period(stay.checkInOn, stay.checkOutOn, ar, stay.stayType),
      status: (
        <Status
          label={stayStatusLabel(stay.status, ar)}
          tone={
            ['payment_pending', 'payment_failed'].includes(stay.status)
              ? 'action'
              : ['confirmed', 'pre_arrival', 'checked_in'].includes(stay.status)
                ? 'good'
                : undefined
          }
        />
      ),
      facts: [
        { label: ar ? 'المرجع' : 'Reference', value: <bdi>{stay.referenceCode}</bdi> },
        {
          label: ar ? 'الفترة' : 'Dates',
          value: period(stay.checkInOn, stay.checkOutOn, ar, stay.stayType),
        },
        {
          label: ar ? 'المبلغ' : 'Amount',
          value: money(stay.totalMinor, stay.currency, locale),
        },
        { label: ar ? 'الحالة' : 'Status', value: stayStatusLabel(stay.status, ar) },
      ],
      href: stayHref(stay),
      hrefLabel: ar ? 'فتح الحجز' : 'Open booking',
    } satisfies PreviewItem;
  });
  const reservations = takeRows(data.reservations, limit).map((reservation) => {
    const href = reservationHref(reservation);
    const awaitingPay = reservation.status === 'pending' && reservation.awaitingPayment;
    const awaitingSign = reservation.awaitingSignature;
    return {
      id: `reservation:${reservation.id}`,
      title: tenancyUnitLabel(reservation, ar),
      eyebrow:
        reservation.mode === 'sale'
          ? ar
            ? 'حجز شراء'
            : 'Purchase booking'
          : ar
            ? 'حجز إيجار'
            : 'Rent booking',
      summary: `${tenancyLandlordName(reservation.landlord, ar)} · ${formatDate(reservation.expiresAt, ar)}`,
      status: (
        <Status
          label={
            awaitingPay
              ? ar
                ? 'بانتظار دفع الضمان'
                : 'Deposit payment due'
              : awaitingSign
                ? ar
                  ? 'بانتظار المستندات والتوقيع'
                  : 'Documents & signature due'
                : domainStatusLabel(reservation.status, ar)
          }
          tone={awaitingPay || awaitingSign || reservation.handover ? 'action' : 'info'}
        />
      ),
      facts: [
        {
          label: ar ? 'المرجع' : 'Reference',
          value: <bdi>{reservation.referenceCode ?? reservation.id.slice(0, 8)}</bdi>,
        },
        { label: ar ? 'المالك' : 'Landlord', value: tenancyLandlordName(reservation.landlord, ar) },
        { label: ar ? 'صالح حتى' : 'Valid until', value: formatDate(reservation.expiresAt, ar) },
        {
          label: ar ? 'العربون' : 'Deposit',
          value: money(reservation.depositMinor, reservation.currency, locale),
        },
        {
          label: ar ? 'الحالة' : 'Status',
          value: domainStatusLabel(reservation.status, ar),
        },
      ],
      href,
      ...(href
        ? {
            hrefLabel: awaitingSign
              ? ar
                ? 'رفع وتوقيع'
                : 'Upload & sign'
              : ar
                ? 'فتح مراحل الحجز'
                : 'Open booking journey',
          }
        : {}),
    } satisfies PreviewItem;
  });
  return [...viewings, ...stays, ...reservations];
}

function Section({
  title,
  hint,
  more,
  children,
  className,
}: {
  title: string;
  hint?: string;
  more?: { href: string; label: string };
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`tenant-section${className ? ` ${className}` : ''}`}>
      <div className="tenant-section__head">
        <div className="tenant-section__titles">
          <h2>{title}</h2>
          {hint ? <p>{hint}</p> : null}
        </div>
        {more ? (
          <Link href={more.href} className="tenant-section__more">
            {more.label}
          </Link>
        ) : null}
      </div>
      <div className="tenant-section__body">{children}</div>
    </section>
  );
}

const VIEW_COPY: Record<
  Exclude<TenantSpaceView, 'overview'>,
  { ar: [string, string]; en: [string, string] }
> = {
  bookings: {
    ar: [
      'حجوزاتي',
      'كل طلبات المعاينة والإقامات اليومية وحجوزات الإيجار أو الشراء في مكان واحد مرتّب.',
    ],
    en: [
      'My bookings',
      'All viewing requests, daily stays, and rent or purchase bookings in one clear place.',
    ],
  },
  contracts: {
    ar: ['عقودي', 'كل عقد أنت فيه الطرف المستأجر، مع حالة التوقيع.'],
    en: ['My contracts', 'Every contract where you are the tenant, with its signature status.'],
  },
  leases: {
    ar: ['إيجاراتي', 'الوحدات المؤجرة لك ومدد الإيجار.'],
    en: ['My leases', 'Units rented to you and their terms.'],
  },
  invoices: {
    ar: [
      'فواتير الإيجار وكشف الحساب',
      'لكل عقد: الأقساط والشيكات بحسب تاريخها كما في العقد، وما دفعته وما تأخر وما تبقى من قيمة العقد، ثم فواتير الإيجار الأخرى والمدفوعات.',
    ],
    en: [
      'Rent invoices & statement',
      'For each lease: installments and cheques by date as in the contract, what you paid, what is overdue and what remains, then other rent invoices and payments.',
    ],
  },
  utilities: {
    ar: [
      'فواتير الخدمة',
      'فواتير الكهرباء والماء وباقي خدمات العقار المستأجر: المدفوع والمتبقي والمتأخر، بمعزل عن فواتير الإيجار.',
    ],
    en: [
      'Utility bills',
      'Electricity, water, and other bills for the rented property: paid, remaining, and overdue — kept apart from rent invoices.',
    ],
  },
  payments: {
    ar: [
      'مدفوعاتي والفواتير',
      'المدفوع للإيجار ومبالغ الضمان المحجوزة والمستردّة، مع حالة كل دفعة: إيجار أو ضمان، ومحجوز أو تم الإرجاع.',
    ],
    en: [
      'My payments & invoices',
      'Rent paid and security deposits held or refunded, with each payment marked rent or deposit and held or returned.',
    ],
  },
  requests: {
    ar: [
      'طلباتي',
      'طلبات الصيانة وتأجيل الشيكات وإيقافها وإلغاء العقد أو تجديده وغيرها. يصل كل طلب إلى المالك مباشرة ويصلك رده هنا.',
    ],
    en: [
      'My requests',
      'Maintenance, postponing or stopping cheques, cancelling or renewing the lease and more. Each reaches the landlord directly; answers arrive here.',
    ],
  },
};

export function TenantSpaceContent({
  locale,
  view,
  data,
  failed,
  badges,
  rating,
  displayName,
  ownerPortal,
}: {
  locale: 'ar' | 'en';
  view: TenantSpaceView;
  data: MyTenancy;
  failed: boolean;
  badges?: readonly BadgeChip[];
  rating?: TenantRating;
  displayName: string;
  ownerPortal: string | null;
}) {
  const ar = locale === 'ar';
  const ctx: Ctx = { ar, locale, data };
  const searchParams = useSearchParams();
  const focusRenewal = searchParams.get('focus') === 'renewal';
  const leaseFilter = searchParams.get('lease');

  const notice = failed ? (
    <p className="tenant-notice" role="status">
      {ar
        ? 'تعذّر تحميل بياناتك الآن. أعد تحميل الصفحة بعد لحظات.'
        : 'Your records could not be loaded right now. Reload in a moment.'}
    </p>
  ) : null;

  if (view !== 'overview') {
    const [title, hint] = ar ? VIEW_COPY[view].ar : VIEW_COPY[view].en;
    const requestLeases = requestLeasesOf(data.statements, ar);
    const longTermStatements = data.statements.filter(
      (item) => !item.fromStay && (!leaseFilter || item.leaseId === leaseFilter),
    );
    const filteredRequests = leaseFilter
      ? data.requests.filter((item) => item.leaseId === leaseFilter)
      : data.requests;
    return (
      <div
        className="dash-shell tenant-space tenant-home tenant-home--section"
        data-view={view}
      >
        <header className="tenant-home__welcome">
          <div className="tenant-home__welcome-copy">
            <p className="tenant-kicker">{ar ? 'مساحة المستأجر' : 'Tenant space'}</p>
            <h1>{title}</h1>
            <p>{hint}</p>
            {leaseFilter && (view === 'invoices' || view === 'payments' || view === 'requests') ? (
              <p className="muted">
                {ar ? 'معروض لعقد/إيجار محدد.' : 'Filtered to one lease.'}{' '}
                <Link href={view === 'requests' ? '/tenant/requests' : '/tenant/invoices'}>
                  {ar ? 'عرض الكل' : 'Show all'}
                </Link>
              </p>
            ) : null}
          </div>
          <div className="tenant-home__welcome-actions">
            {view === 'bookings' ? (
              <Link href="/properties" className="button button--primary">
                {ar ? 'تصفّح العقارات' : 'Browse properties'}
              </Link>
            ) : null}
            <Link href="/tenant" className="button button--secondary">
              {ar ? 'لوحة المستأجر' : 'Tenant dashboard'}
            </Link>
          </div>
        </header>
        {notice}
        {view === 'contracts' || view === 'leases' ? (
          <TenantArrearsSummary statements={longTermStatements} ar={ar} locale={locale} />
        ) : null}
        {view === 'contracts' ? (
          <TenantRenewalIntentList data={data} locale={locale} forceShow={focusRenewal} />
        ) : null}
        {view === 'bookings' || view === 'contracts' || view === 'leases' ? (
          <div className="tenant-home__surface tenant-home__surface--table">
            {view === 'bookings' ? <BookingsTable ar={ar} locale={locale} data={data} /> : null}
            {view === 'contracts' ? <ContractsTable ar={ar} locale={locale} data={data} /> : null}
            {view === 'leases' ? <LeasesTable ar={ar} locale={locale} data={data} /> : null}
          </div>
        ) : null}
        {view === 'invoices' || view === 'payments' ? (
          <div className="tenant-home__surface tenant-home__surface--stack">
            {(() => {
              const moneyStats = tenantFinanceMoney(data, locale);
              const paymentMoney = tenantPaymentMoney(data, locale);
              const contractCount = tenancyContractGroups(data.contracts).length;
              const bookingCount =
                data.stays.length + data.reservations.length + data.viewings.length;
              const emptyKeys = new Set<string>();
              if (!moneyStats.hasOverdue) emptyKeys.add('overdue');
              if (!moneyStats.hasDue) emptyKeys.add('due');
              if (!moneyStats.hasDeferred) emptyKeys.add('deferred');
              if (!paymentMoney.hasRentPaid) emptyKeys.add('rentPaid');
              if (!paymentMoney.hasDepositHeld) emptyKeys.add('depositHeld');
              if (!paymentMoney.hasDepositRefunded) emptyKeys.add('depositRefunded');
              const chips: Array<{
                key: string;
                label: string;
                value: string | number;
                tone: StatusTone;
                href?: string;
              }> =
                view === 'payments'
                  ? [
                      {
                        key: 'rentPaid',
                        label: ar ? 'المدفوع للإيجار' : 'Rent paid',
                        value: paymentMoney.rentPaid,
                        tone: 'good',
                      },
                      {
                        key: 'depositHeld',
                        label: ar ? 'الضمان المحجوز' : 'Deposit held',
                        value: paymentMoney.depositHeld,
                        tone: paymentMoney.hasDepositHeld ? 'info' : 'quiet',
                      },
                      {
                        key: 'depositRefunded',
                        label: ar ? 'الضمان المسترد' : 'Deposit refunded',
                        value: paymentMoney.depositRefunded,
                        tone: paymentMoney.hasDepositRefunded ? 'good' : 'quiet',
                      },
                      {
                        key: 'overdue',
                        label: ar ? 'المتأخر' : 'Overdue',
                        value: moneyStats.overdue,
                        tone: moneyStats.hasOverdue ? 'danger' : 'quiet',
                      },
                      {
                        key: 'contracts',
                        label: ar ? 'العقود' : 'Contracts',
                        value: contractCount,
                        tone: 'info',
                        href: '/tenant/contracts',
                      },
                      {
                        key: 'bookings',
                        label: ar ? 'الحجوزات' : 'Bookings',
                        value: bookingCount,
                        tone: 'info',
                        href: '/tenant/reservations',
                      },
                    ]
                  : [
                      {
                        key: 'paid',
                        label: ar ? 'المدفوع للإيجار' : 'Rent paid',
                        value: moneyStats.paid,
                        tone: 'good',
                      },
                      {
                        key: 'overdue',
                        label: ar ? 'متأخرات الإيجار' : 'Rent overdue',
                        value: moneyStats.overdue,
                        tone: moneyStats.hasOverdue ? 'danger' : 'quiet',
                      },
                      {
                        key: 'due',
                        label: ar ? 'الواجب للدفع' : 'Due to pay',
                        value: moneyStats.due,
                        tone: moneyStats.hasDue ? 'action' : 'quiet',
                      },
                      {
                        key: 'deferred',
                        label: ar ? 'الآجلة' : 'Deferred',
                        value: moneyStats.deferred,
                        tone: moneyStats.hasDeferred ? 'info' : 'quiet',
                      },
                      {
                        key: 'contracts',
                        label: ar ? 'العقود' : 'Contracts',
                        value: contractCount,
                        tone: 'info',
                        href: '/tenant/contracts',
                      },
                      {
                        key: 'bookings',
                        label: ar ? 'الحجوزات' : 'Bookings',
                        value: bookingCount,
                        tone: 'info',
                        href: '/tenant/reservations',
                      },
                    ];
              return (
                <nav
                  className="tenant-home__nav tenant-home__nav--finance"
                  aria-label={ar ? 'ملخص مالي' : 'Finance summary'}
                >
                  {chips.map((chip) => {
                    const className = `tenant-home__chip tenant-home__chip--${chip.tone}${
                      chip.value === 0 || chip.value === '—' || emptyKeys.has(chip.key)
                        ? ' is-empty'
                        : ''
                    }`;
                    const body = (
                      <>
                        <span>{chip.label}</span>
                        <strong>{chip.value}</strong>
                      </>
                    );
                    return chip.href ? (
                      <Link key={chip.key} href={chip.href} className={className}>
                        {body}
                      </Link>
                    ) : (
                      <div key={chip.key} className={className}>
                        {body}
                      </div>
                    );
                  })}
                </nav>
              );
            })()}
            {filteredRequests.some(tenantCanPayMaintenance) ? (
              <div className="maintenance-payment-list">
                {filteredRequests.filter(tenantCanPayMaintenance).map((request) => (
                  <div className="maintenance-payment__bar" key={request.id}>
                    <strong>{ar ? 'فاتورة صيانة' : 'Maintenance invoice'}</strong>
                    <bdi>{request.charge!.invoiceNumber}</bdi>
                    <span>
                      {formatMoney(request.charge!.amountMinor, request.charge!.currency, locale)}
                    </span>
                    <MaintenancePaymentButton
                      requestId={request.id}
                      locale={locale}
                      side="tenant"
                      primary
                      {...(request.charge!.transfer?.status === 'pending'
                        ? { label: ar ? 'التحويل قيد المراجعة' : 'Transfer under review' }
                        : {})}
                    />
                  </div>
                ))}
              </div>
            ) : null}
            {filteredRequests.some(
              (request) => request.type === 'maintenance' && request.charge?.receiptNumber,
            ) ? (
              <details className="maintenance-payment-list">
                <summary>
                  {ar ? 'إيصالات سداد فواتير الصيانة' : 'Maintenance payment receipts'} (
                  {
                    filteredRequests.filter(
                      (request) => request.type === 'maintenance' && request.charge?.receiptNumber,
                    ).length
                  }
                  )
                </summary>
                {filteredRequests
                  .filter((request) => request.type === 'maintenance' && request.charge?.receiptNumber)
                  .map((request) => (
                    <div className="maintenance-payment__bar" key={request.id}>
                      <bdi dir="ltr">{request.charge!.invoiceNumber}</bdi>
                      <span>
                        {formatMoney(request.charge!.amountMinor, request.charge!.currency, locale)}
                      </span>
                      <MaintenancePaymentButton
                        requestId={request.id}
                        locale={locale}
                        side="tenant"
                        label={ar ? 'إيصال الاستلام' : 'View receipt'}
                      />
                    </div>
                  ))}
              </details>
            ) : null}
            <TenantArrearsSummary statements={longTermStatements} ar={ar} locale={locale} />
            <Section title={ar ? 'كشف حساب العقود والشيكات' : 'Lease statements & cheques'}>
              <TenantStatements statements={longTermStatements} ar={ar} locale={locale} />
            </Section>
            <Section title={ar ? 'فواتير الإيجار الصادرة لك' : 'Rent invoices issued to you'}>
              <InvoicesTable ar={ar} locale={locale} data={data} />
            </Section>
            <Section title={ar ? 'المدفوعات المباشرة' : 'Direct payments'}>
              <PaymentsTable ar={ar} locale={locale} data={data} />
            </Section>
          </div>
        ) : null}
        {view === 'utilities' ? (
          <div className="tenant-home__surface tenant-home__surface--stack">
            {(() => {
              const utilityMoney = tenantUtilityMoney(data, locale);
              const emptyKeys = new Set<string>();
              if (!utilityMoney.hasPaid) emptyKeys.add('paid');
              if (!utilityMoney.hasRemaining) emptyKeys.add('remaining');
              if (!utilityMoney.hasOverdue) emptyKeys.add('overdue');
              const chips = [
                {
                  key: 'paid',
                  label: ar ? 'المدفوع' : 'Paid',
                  value: utilityMoney.paid,
                  tone: 'good' as const,
                },
                {
                  key: 'remaining',
                  label: ar ? 'المتبقي' : 'Remaining',
                  value: utilityMoney.remaining,
                  tone: utilityMoney.hasRemaining ? ('action' as const) : ('quiet' as const),
                },
                {
                  key: 'overdue',
                  label: ar ? 'المتأخرات' : 'Overdue',
                  value: utilityMoney.overdue,
                  tone: utilityMoney.hasOverdue ? ('danger' as const) : ('quiet' as const),
                },
              ];
              return (
                <nav
                  className="tenant-home__nav tenant-home__nav--finance"
                  aria-label={ar ? 'ملخص فواتير الخدمة' : 'Utility bills summary'}
                >
                  {chips.map((chip) => (
                    <div
                      key={chip.key}
                      className={`tenant-home__chip tenant-home__chip--${chip.tone}${
                        chip.value === '—' || emptyKeys.has(chip.key) ? ' is-empty' : ''
                      }`}
                    >
                      <span>{chip.label}</span>
                      <strong>{chip.value}</strong>
                    </div>
                  ))}
                </nav>
              );
            })()}
            <Section title={ar ? 'فواتير الخدمة للعقار المستأجر' : 'Utility bills for the rented property'}>
              <UtilityBillsTable ar={ar} locale={locale} data={data} />
            </Section>
          </div>
        ) : null}
        {view === 'requests' ? (
          <div className="tenant-home__surface tenant-home__surface--stack">
            <TenantArrearsSummary statements={longTermStatements} ar={ar} locale={locale} />
            <div className="tenant-space__toolbar">
              <TenantRequestLauncher
                locale={locale}
                leases={requestLeases}
                label={ar ? '＋ طلب جديد' : '＋ New request'}
                className="button button--primary"
              />
              <TenantRequestLauncher
                locale={locale}
                leases={requestLeases}
                type="maintenance"
                label={ar ? 'طلب صيانة' : 'Maintenance'}
                className="button button--secondary"
              />
              <TenantRequestLauncher
                locale={locale}
                leases={requestLeases}
                type="report_property"
                label={ar ? 'بلاغ عن العقار' : 'Report about the property'}
                className="button button--secondary"
              />
              <TenantRequestLauncher
                locale={locale}
                leases={requestLeases}
                type="report_staff"
                label={ar ? 'بلاغ عن موظف' : 'Report a staff member'}
                className="button button--secondary"
              />
            </div>
            {requestLeases.length ? null : (
              <p className="tenant-notice">
                {ar
                  ? 'تظهر إمكانية إرسال الطلبات عندما يكون لديك عقد إيجار أو إقامة يومية سارية.'
                  : 'You can send requests once you have an active lease or daily stay contract.'}
              </p>
            )}
            <TenantRequestsList requests={filteredRequests} locale={locale} />
          </div>
        ) : null}
      </div>
    );
  }

  const openUtilityBills = (data.utilityBills ?? []).filter((bill) => bill.status !== 'paid');
  const openRequests = data.requests.filter((request) => OPEN_TENANT_REQUEST.has(request.status));
  const rentMoney = tenantFinanceMoney(data, locale);
  const utilityMoney = tenantUtilityMoney(data, locale);
  const contracts = tenantContractStats(data, locale);
  const rentPct = collectionPercent(rentMoney.paidTotal, rentMoney.remainingTotal);
  const utilityPct = collectionPercent(utilityMoney.paidTotal, utilityMoney.remainingTotal);
  const todayLabel = new Intl.DateTimeFormat(ar ? 'ar-OM' : 'en-OM', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  const ratingLabel =
    rating?.average != null
      ? `${rating.average.toFixed(1)} / 5`
      : ar
        ? 'لا تقييم بعد'
        : 'No rating yet';
  const kpis: Array<{
    key: string;
    label: string;
    value: string;
    hint: string;
    href: string;
    tone: RingTone;
  }> = [
    {
      key: 'value',
      label: ar ? 'قيمة العقود' : 'Contract value',
      value: contracts.contractTotal,
      hint: ar ? 'كامل العقود المستأجرة' : 'Full rented contract value',
      href: '/tenant/contracts',
      tone: 'navy',
    },
    {
      key: 'paid',
      label: ar ? 'المدفوع حتى اليوم' : 'Paid to date',
      value: contracts.paidToDate,
      hint: ar ? 'ما سُدّد من قيمة العقود' : 'Amount settled so far',
      href: '/tenant/payments',
      tone: 'teal',
    },
    {
      key: 'active',
      label: ar ? 'عقود سارية' : 'Active contracts',
      value: String(contracts.active),
      hint: ar ? 'الإيجارات الجارية الآن' : 'Leases running now',
      href: '/tenant/leases',
      tone: 'forest',
    },
    {
      key: 'expired',
      label: ar ? 'عقود منتهية' : 'Expired contracts',
      value: String(contracts.expired),
      hint: ar ? 'انتهت مدتها أو أُغلقت' : 'Ended or closed',
      href: '/tenant/leases',
      tone: 'slate',
    },
    {
      key: 'renewal',
      label: ar ? 'تحتاج تجديداً' : 'Need renewal',
      value: String(contracts.needsRenewal),
      hint: ar ? 'قرب الانتهاء أو بانتظار قرارك' : 'Ending soon or awaiting you',
      href: '/tenant/contracts?focus=renewal',
      tone: contracts.needsRenewal ? 'amber' : 'gold',
    },
  ];

  return (
    <div className="obd tenant-space" data-view="overview">
      <header className="obd-head">
        <div className="obd-head__copy">
          <p className="obd-head__kicker">
            {ar ? 'مساحة المستأجر' : 'Tenant space'}
            <span aria-hidden="true">·</span>
            {todayLabel}
          </p>
          <h1>{ar ? `أهلاً، ${displayName}` : `Hello, ${displayName}`}</h1>
          <p className="obd-head__meta">
            {ar
              ? 'مؤشرات الإيجار والخدمات والتنبيهات. التفاصيل في صفحات النظام.'
              : 'Rent, utilities, and alerts. Details live on the system pages.'}
          </p>
          <div className="tnd-identity">
            <span>
              {ar ? 'التقييم' : 'Rating'}: <strong>{ratingLabel}</strong>
              {rating?.count ? ` · ${rating.count}` : ''}
            </span>
            <span>
              {ar ? 'التنبيهات' : 'Alerts'}: <strong>{data.alerts.length}</strong>
            </span>
            <span>
              {ar ? 'الإشعارات' : 'Notifications'}: <strong>{data.alerts.length + openRequests.length}</strong>
            </span>
            {badges?.length ? (
              <BadgeChips badges={badges} locale={locale} size={16} max={6} labelled />
            ) : (
              <span>{ar ? 'لا شارات بعد' : 'No badges yet'}</span>
            )}
          </div>
        </div>
        <div className="obd-head__actions">
          <Link href="/tenant/invoices" className="obd-btn obd-btn--solid">
            {ar ? 'فواتير الإيجار' : 'Rent invoices'}
          </Link>
          <Link href="/tenant/utilities" className="obd-btn obd-btn--line">
            {ar ? 'فواتير الخدمة' : 'Utility bills'}
          </Link>
          <Link href="/tenant/requests" className="obd-btn obd-btn--line">
            {ar ? 'طلباتي' : 'My requests'}
          </Link>
          {ownerPortal ? (
            <Link href={`/${ownerPortal}`} className="obd-btn obd-btn--line">
              {ar ? 'مساحة المالك' : 'Owner space'}
            </Link>
          ) : null}
        </div>
      </header>
      {notice}

      <section className="obd-kpis tnd-kpis" aria-label={ar ? 'مؤشرات العقود' : 'Contract indicators'}>
        {kpis.map((kpi) => (
          <Link key={kpi.key} href={kpi.href} className={`obd-kpi obd-kpi--${kpi.tone}`}>
            <div className="obd-kpi__text">
              <span className="obd-kpi__label">{kpi.label}</span>
              <strong className="obd-kpi__value">{kpi.value}</strong>
              <span className="obd-kpi__hint">{kpi.hint}</span>
            </div>
          </Link>
        ))}
      </section>

      <div className="obd-split">
        <section className="obd-panel obd-panel--finance" aria-label={ar ? 'إحصائيات الإيجار' : 'Rent statistics'}>
          <div className="obd-panel__head">
            <div>
              <h2>{ar ? 'إحصائيات الإيجار' : 'Rent statistics'}</h2>
              <p>{ar ? 'المدفوع والمتبقي والمتأخرات لفواتير الإيجار فقط.' : 'Paid, remaining, and overdue for rent invoices only.'}</p>
            </div>
            <Link href="/tenant/invoices" className="obd-panel__link">
              {ar ? 'كشف الحساب' : 'Statement'}
            </Link>
          </div>
          <div className="obd-finance">
            <TenantRingMeter
              valueLabel={`${rentPct}%`}
              label={ar ? 'محصّل' : 'Paid'}
              percent={rentPct}
              tone="teal"
              size="md"
            />
            <div className="obd-finance__body">
              <p className="obd-finance__label">{ar ? 'المدفوع للإيجار' : 'Rent paid'}</p>
              <strong className="obd-finance__value">{rentMoney.paid}</strong>
              <div className="obd-finance__stats">
                <div>
                  <span>{ar ? 'المتبقي' : 'Remaining'}</span>
                  <strong>{rentMoney.remaining}</strong>
                </div>
                <div className={rentMoney.hasOverdue ? 'is-overdue' : undefined}>
                  <span>{ar ? 'المتأخرات' : 'Overdue'}</span>
                  <strong>{rentMoney.overdue}</strong>
                </div>
                <div>
                  <span>{ar ? 'الواجب للدفع' : 'Due now'}</span>
                  <strong>{rentMoney.due}</strong>
                </div>
                <div>
                  <span>{ar ? 'الآجلة' : 'Deferred'}</span>
                  <strong>{rentMoney.deferred}</strong>
                </div>
              </div>
              <div className="obd-finance__links">
                <Link href="/tenant/invoices" className="obd-chip obd-chip--accent">
                  {ar ? 'فواتير الإيجار' : 'Rent invoices'}
                </Link>
                <Link href="/tenant/payments" className="obd-chip">
                  {ar ? 'المدفوعات' : 'Payments'}
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section
          className="obd-panel obd-panel--finance"
          aria-label={ar ? 'إحصائيات فواتير الخدمة' : 'Utility bill statistics'}
        >
          <div className="obd-panel__head">
            <div>
              <h2>{ar ? 'إحصائيات فواتير الخدمة' : 'Utility bill statistics'}</h2>
              <p>
                {ar
                  ? 'المدفوع والمتبقي والمتأخرات للكهرباء والماء وباقي الخدمات.'
                  : 'Paid, remaining, and overdue for electricity, water, and other services.'}
              </p>
            </div>
            <Link href="/tenant/utilities" className="obd-panel__link">
              {ar ? 'الاستعراض' : 'View'}
            </Link>
          </div>
          <div className="obd-finance">
            <TenantRingMeter
              valueLabel={`${utilityPct}%`}
              label={ar ? 'مدفوع' : 'Paid'}
              percent={utilityPct}
              tone={utilityMoney.hasOverdue ? 'coral' : 'gold'}
              size="md"
            />
            <div className="obd-finance__body">
              <p className="obd-finance__label">{ar ? 'المدفوع للخدمات' : 'Utilities paid'}</p>
              <strong className="obd-finance__value">{utilityMoney.paid}</strong>
              <div className="obd-finance__stats">
                <div>
                  <span>{ar ? 'المتبقي' : 'Remaining'}</span>
                  <strong>{utilityMoney.remaining}</strong>
                </div>
                <div className={utilityMoney.hasOverdue ? 'is-overdue' : undefined}>
                  <span>{ar ? 'المتأخرات' : 'Overdue'}</span>
                  <strong>{utilityMoney.overdue}</strong>
                </div>
                <div>
                  <span>{ar ? 'فواتير مفتوحة' : 'Open bills'}</span>
                  <strong>{openUtilityBills.length}</strong>
                </div>
                <div>
                  <span>{ar ? 'كل الفواتير' : 'All bills'}</span>
                  <strong>{(data.utilityBills ?? []).length}</strong>
                </div>
              </div>
              <div className="obd-finance__links">
                <Link href="/tenant/utilities" className="obd-chip obd-chip--accent">
                  {ar ? 'فواتير الخدمة' : 'Utility bills'}
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="obd-panel obd-panel--alerts tnd-alerts" aria-label={ar ? 'التنبيهات والإشعارات' : 'Alerts and notifications'}>
        <div className="obd-panel__head">
          <div>
            <h2>{ar ? 'التنبيهات والإشعارات' : 'Alerts and notifications'}</h2>
            <p>{ar ? 'كل تنبيه يظهر باللون الأحمر حتى تتم متابعته.' : 'Every alert stays red until it is handled.'}</p>
          </div>
        </div>
        <AlertsList {...ctx} />
      </section>
    </div>
  );
}
