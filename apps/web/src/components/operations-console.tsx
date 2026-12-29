'use client';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type ChangeEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import type { CurrencyCode } from '@bhd-r/contracts';
import { BrandMark } from '@bhd-r/ui';
import { Link } from '@/i18n/navigation';
import { browserMutation, browserNextMutation, browserApiPath } from '@/lib/api';
import type { BadgeChip } from '@/lib/badges-shared';
import { BadgeChips } from './badges/badge-chips';
import { ContractKindChip, contractKindTone } from './contract-kind-chip';
import {
  bookingNeedsApproval,
  bookingStatusTone,
  compareBookingPriority,
} from '@/lib/booking-priority';
import {
  CONTRACT_CATEGORY_LABELS,
  CONTRACT_STATE_LABELS,
  CONTRACT_STATES,
  CONTRACT_TERM_LABELS,
  CONTRACT_TERMS,
  PROPERTY_USAGE_LABELS,
  PROPERTY_USAGES,
  contractState,
  groupContractRowsByParent,
  isContractCategory,
  muscatToday,
  opsHubPathForContractCategory,
  rowContractCategory,
  type ContractCategory,
} from '@/lib/contract-list-facets';
import { leaseOwnerLifecycleState } from '@/lib/owner-lifecycle-status';
import { formatMoney, toMinorUnits } from '@/lib/format';
import { AccountingLetterheadDoc } from '@/components/accounting/accounting-letterhead-doc';
import type { AccountingPrintDoc } from '@/lib/accounting-letterhead';
import { opsFinancePrintPath } from '@/lib/ops-finance-print';
import { invalidateOpsCache } from '@/lib/portal-ops-client-cache';
import { leaseContractTemplateOptions } from '@/lib/contract-template-labels';
import { hasRenewalDraft } from '@/lib/lease-renewal-draft';
import {
  isLeaseRenewalWindowOpen,
  leaseDaysRemaining,
  leaseExpiryBand,
  leaseExpiryBandLabel,
  leaseExpiryBandTone,
  type LeaseExpiryBand,
} from '@/lib/lease-renewal-window';
import {
  replaceSoftPortalUrl,
  useSoftPortalPathname,
  useSoftPortalSearch,
} from '@/lib/soft-portal-nav';
import {
  formatPropertyOpsStatus,
  propertyOccupancyTone,
} from '@/lib/property-ops-status';
import { domainStatusLabel } from '@/lib/ui-labels';
import {
  opsErrorLabel,
  opsLocalizedCell,
  opsLocalizedText,
  opsOptionLabel,
  opsStatusLabel,
  opsValueLabel,
} from '@/lib/ops-localized-values';
import { TENANT_REQUEST_TYPES, tenantRequestTypeLabel } from '@/lib/tenant-requests-shared';
import type { PortalRole } from '@/lib/types';
import type { OperationsSection } from './operations-workspace';
import { LeasingConvertPanel } from './leasing-convert-panel';
import { OwnerBookingInvitePanel } from './owner-booking-invite-panel';
import { ModalPortal } from './modal-portal';
import { PropertyPortfolioReportPanel } from './property-portfolio-report-panel';
import { ListReportPanel } from './list-report-panel';
import { opsListReportColumns, opsListReportRows } from '@/lib/ops-list-report';
import { NestReconnectButton } from './nest-reconnect-button';
import { PropertyOpsRowKey } from './property-ops-row-key';
import {
  StayOpsBookingsTable,
  type OpsStayBooking,
} from '@/components/stays/stay-ops-bookings-table';
import { StaysPortalNav } from '@/components/stays/stays-portal-nav';
import {
  BOOKING_PURPOSE_TABS,
  matchesBookingPurposeTab,
  opsRowToStayBooking,
  type BookingPurposeTab,
} from '@/lib/unified-bookings-shared';
import {
  PROPERTY_OFFERING_FILTERS,
  offeringChannelBadgeLabel,
  offeringChannelLabel,
  offeringChannelTone,
  offeringFilterLabel,
  rowMatchesOfferingFilter,
  type PropertyOfferingChannel,
  type PropertyOfferingFilter,
} from '@/lib/property-offering-channels';
import {
  leasingRowProperty,
  leasingRowUnit,
  readLeasingIntroCollapsed,
  writeLeasingIntroCollapsed,
  type LeasingPrintRow,
} from '@/lib/leasing-ops-table';
import {
  emptyOpsColumnFilter,
  matchesOpsColumnFilter,
  opsColumnFilterActive,
  opsColumnFilterKind,
  opsSelectValues,
  sortOpsColumnRows,
  withOpsSelectFilter,
  type OpsColumnTableFilter,
} from '@/lib/ops-column-table';
import { OpsThFilterHeader } from '@/components/ops-th-filter-header';

type DataRow = Record<string, unknown>;

interface OptionRow {
  id: string;
  name?: string;
  nameAr?: string;
  nameEn?: string;
  code?: string;
  title?: string;
  invoiceNumber?: string;
  key?: string;
  version?: number;
  currency?: string;
  outstandingMinor?: string;
  status?: string;
}

export interface OperationsContext {
  properties?: OptionRow[];
  units?: Array<OptionRow & { propertyId?: string }>;
  vacantUnits?: Array<
    OptionRow & {
      propertyId?: string;
      listingPurpose?: 'rent' | 'sale' | 'both';
      propertyNameAr?: string;
      propertyNameEn?: string;
      propertySerial?: string;
      ownerName?: string;
    }
  >;
  parties?: OptionRow[];
  owners?: OptionRow[];
  tenants?: OptionRow[];
  users?: OptionRow[];
  vendors?: OptionRow[];
  maintenanceTickets?: OptionRow[];
  leases?: OptionRow[];
  reservations?: Array<OptionRow & { unitId?: string; tenantPartyId?: string }>;
  pendingDepositReservations?: Array<
    OptionRow & {
      unitId?: string;
      tenantPartyId?: string;
      propertyNameAr?: string | null;
      propertyNameEn?: string | null;
      unitCode?: string | null;
      tenantName?: string | null;
    }
  >;
  confirmedReservations?: Array<OptionRow & { unitId?: string; tenantPartyId?: string }>;
  cancelRequestedLeases?: Array<
    OptionRow & {
      unitId?: string;
      cancellationProposedOn?: string;
      depositMinor?: string | null;
      reference?: string | null;
      propertyNameAr?: string | null;
      propertyNameEn?: string | null;
      unitCode?: string | null;
      tenantName?: string | null;
    }
  >;
  clearancePendingLeases?: Array<
    OptionRow & {
      unitId?: string;
      cancellationEffectiveOn?: string;
      depositMinor?: string | null;
      exitKind?: string | null;
      reference?: string | null;
      propertyNameAr?: string | null;
      propertyNameEn?: string | null;
      unitCode?: string | null;
      tenantName?: string | null;
    }
  >;
  renewalDocsReviewLeases?: Array<
    OptionRow & {
      unitId?: string;
      renewalPendingContractId?: string | null;
      renewalPendingEndsOn?: string | null;
      renewalDocsPendingAdminReview?: boolean;
      depositMinor?: string | null;
      reference?: string | null;
      propertyNameAr?: string | null;
      propertyNameEn?: string | null;
      unitCode?: string | null;
      tenantName?: string | null;
    }
  >;
  renewalPendingLeases?: Array<
    OptionRow & {
      unitId?: string;
      renewalPendingContractId?: string | null;
      renewalPendingEndsOn?: string | null;
      renewalDocsPendingAdminReview?: boolean;
      renewalChequeMatchStatus?: string | null;
      depositMinor?: string | null;
      reference?: string | null;
      propertyNameAr?: string | null;
      propertyNameEn?: string | null;
      unitCode?: string | null;
      tenantName?: string | null;
    }
  >;
  chequeMatchReturnLeases?: Array<
    OptionRow & {
      unitId?: string;
      renewalPendingContractId?: string | null;
      renewalChequeMatchStatus?: string | null;
      renewalChequeMatchNote?: string | null;
      renewalChequeMatchName?: string | null;
      renewalChequeMatchAt?: string | null;
      reference?: string | null;
      propertyNameAr?: string | null;
      propertyNameEn?: string | null;
      unitCode?: string | null;
      tenantName?: string | null;
    }
  >;
  transactionDrafts?: Array<
    OptionRow & {
      kind?: 'renewal' | 'booking';
      status?: string;
      reference?: string | null;
      leaseId?: string | null;
      unitId?: string;
      updatedAt?: string | null;
      href?: string;
      resumeHref?: string;
      propertyNameAr?: string | null;
      propertyNameEn?: string | null;
      unitCode?: string | null;
      tenantName?: string | null;
    }
  >;
  invoices?: OptionRow[];
  contractTemplates?: OptionRow[];
  ledgerAccounts?: OptionRow[];
  vacancyFollowUps?: {
    tasks: number;
    maintenance: number;
    legal: number;
    expenses: number;
  };
}

interface Column {
  key: string;
  ar: string;
  en: string;
  format?:
    | 'status'
    | 'money'
    | 'date'
    | 'count'
    | 'kind'
    | 'thumb'
    | 'channels'
    | 'scopes'
    | 'term'
    | 'usage'
    | 'place'
    | 'contract_state';
  fallbackKeys?: string[];
}

interface SectionDefinition {
  titleAr: string;
  titleEn: string;
  introAr: string;
  introEn: string;
  createAr?: string;
  createEn?: string;
  columns: Column[];
  flow: Array<{ value: string; ar: string; en: string }>;
  moneyKey?: string;
}

const API_KEY_SCOPE_OPTIONS: Array<{ value: string; ar: string; en: string }> = [
  { value: 'property.read', ar: 'قراءة العقارات والعناوين', en: 'Read properties & addresses' },
  { value: 'unit.read', ar: 'قراءة الوحدات', en: 'Read units' },
  { value: 'party.read', ar: 'قراءة الأطراف والعناوين', en: 'Read parties & addresses' },
  {
    value: 'party.sensitive.read',
    ar: 'قراءة بيانات الطرف الحساسة',
    en: 'Read sensitive party data',
  },
  { value: 'organization.read', ar: 'قراءة المؤسسة', en: 'Read organization' },
  { value: 'contract.read', ar: 'قراءة العقود', en: 'Read contracts' },
  { value: 'lease.read', ar: 'قراءة الإيجارات', en: 'Read leases' },
  { value: 'reservation.read', ar: 'قراءة الحجوزات', en: 'Read reservations' },
  { value: 'invoice.read', ar: 'قراءة الفواتير', en: 'Read invoices' },
  { value: 'payment.read', ar: 'قراءة المدفوعات (وارد)', en: 'Read inbound payments' },
  { value: 'receipt.read', ar: 'قراءة الإيصالات', en: 'Read receipts' },
  { value: 'cheque.read', ar: 'قراءة الشيكات', en: 'Read cheques' },
  {
    value: 'accounting.read',
    ar: 'قراءة الحسابات والقيود والمصروفات',
    en: 'Read accounts, journals & expenses',
  },
  { value: 'billing.schedule.read', ar: 'قراءة جداول الفوترة', en: 'Read billing schedules' },
  { value: 'stay.booking.read', ar: 'قراءة حجوزات الإقامة', en: 'Read stay bookings' },
  { value: 'sale.read', ar: 'قراءة المبيعات', en: 'Read sales' },
  { value: 'vendor.read', ar: 'قراءة الموردين', en: 'Read vendors' },
  { value: 'maintenance.read', ar: 'قراءة الصيانة', en: 'Read maintenance' },
  { value: 'work_order.read', ar: 'قراءة أوامر العمل', en: 'Read work orders' },
  { value: 'legal.read', ar: 'قراءة القضايا', en: 'Read legal' },
  { value: 'request.read', ar: 'قراءة الطلبات', en: 'Read requests' },
  { value: 'report.read', ar: 'قراءة التقارير', en: 'Read reports' },
  { value: 'report.export', ar: 'تصدير التقارير', en: 'Export reports' },
  { value: 'media.read', ar: 'قراءة الوسائط', en: 'Read media' },
  { value: 'webhook.read', ar: 'قراءة سجلات الويب هوك', en: 'Read webhook logs' },
  { value: 'request.create', ar: 'إنشاء طلبات', en: 'Create requests' },
];

const HISABY_READ_SCOPES = [
  'property.read',
  'unit.read',
  'party.read',
  'party.sensitive.read',
  'organization.read',
  'contract.read',
  'lease.read',
  'reservation.read',
  'invoice.read',
  'payment.read',
  'receipt.read',
  'cheque.read',
  'accounting.read',
  'billing.schedule.read',
  'stay.booking.read',
  'sale.read',
  'vendor.read',
  'maintenance.read',
  'work_order.read',
  'legal.read',
  'request.read',
  'report.read',
  'report.export',
  'media.read',
  'webhook.read',
] as const;

function apiKeyScopeLabel(scope: string, locale: 'ar' | 'en'): string {
  const hit = API_KEY_SCOPE_OPTIONS.find((item) => item.value === scope);
  return hit ? (locale === 'ar' ? hit.ar : hit.en) : scope;
}

const definitions: Record<OperationsSection, SectionDefinition> = {
  properties: {
    titleAr: 'المحفظة العقارية',
    titleEn: 'Property portfolio',
    introAr: 'العقارات والوحدات وحالتها التشغيلية والإعلانية في سجل موحد.',
    introEn: 'Properties, units, operational availability and publishing in one register.',
    createAr: 'إضافة عقار متكامل',
    createEn: 'Add complete property',
    columns: [
      { key: 'coverImageUrl', ar: 'الصورة', en: 'Photo', format: 'thumb' },
      { key: 'serialNumber', ar: 'رقم العقار', en: 'Property no.' },
      { key: 'nameAr', fallbackKeys: ['nameEn', 'name'], ar: 'العقار', en: 'Property' },
      { key: 'location', fallbackKeys: ['governorate', 'city'], ar: 'الموقع', en: 'Location' },
      { key: 'kind', ar: 'النوع', en: 'Kind', format: 'kind' },
      { key: 'channels', ar: 'نوع العرض', en: 'Offering', format: 'channels' },
      { key: 'units', ar: 'الوحدات', en: 'Units', format: 'count' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
    ],
    flow: [
      { value: 'draft', ar: 'مسودة', en: 'Draft' },
      { value: 'active', ar: 'نشط', en: 'Active' },
      { value: 'inactive', ar: 'متوقف', en: 'Inactive' },
      { value: 'archived', ar: 'مؤرشف', en: 'Archived' },
    ],
  },
  contacts: {
    titleAr: 'الأطراف ودفتر العناوين',
    titleEn: 'Parties & address book',
    introAr: 'سجل موحد وآمن للأفراد والشركات والملاك والمستأجرين والموردين والمفوّضين وعناوينهم.',
    introEn:
      'A secure register for people, companies, owners, tenants, vendors, representatives and addresses.',
    createAr: 'إضافة طرف',
    createEn: 'Add party',
    columns: [
      { key: 'displayName', ar: 'الاسم', en: 'Name' },
      { key: 'type', ar: 'النوع', en: 'Type', format: 'kind' },
      { key: 'roles', ar: 'الأدوار', en: 'Roles', format: 'count' },
      { key: 'email', ar: 'البريد', en: 'Email' },
      { key: 'phone', ar: 'الهاتف', en: 'Phone' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
    ],
    flow: [
      { value: 'active', ar: 'نشط', en: 'Active' },
      { value: 'inactive', ar: 'غير نشط', en: 'Inactive' },
      { value: 'archived', ar: 'مؤرشف', en: 'Archived' },
    ],
  },
  requests: {
    titleAr: 'مركز الطلبات وخدمة العملاء',
    titleEn: 'Requests & customer service',
    introAr: 'استقبال الطلبات وربطها بالعقار أو الوحدة وإسنادها ومتابعة زمن إنجازها.',
    introEn: 'Receive, assign and track requests connected to properties and units.',
    createAr: 'طلب جديد',
    createEn: 'New request',
    columns: [
      { key: 'reference', ar: 'المرجع', en: 'Reference' },
      { key: 'subject', ar: 'الموضوع', en: 'Subject' },
      { key: 'type', ar: 'النوع', en: 'Type' },
      { key: 'priority', ar: 'الأولوية', en: 'Priority', format: 'status' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'dueAt', ar: 'الاستحقاق', en: 'Due', format: 'date' },
    ],
    flow: [
      { value: 'pending', ar: 'جديد', en: 'New' },
      { value: 'approved', ar: 'معتمد', en: 'Approved' },
      { value: 'in_progress', ar: 'قيد التنفيذ', en: 'In progress' },
      { value: 'completed', ar: 'مكتمل', en: 'Completed' },
    ],
  },
  bookings: {
    titleAr: 'الحجوزات والمعاينات',
    titleEn: 'Bookings & viewings',
    introAr:
      'شاشة واحدة لكل الحجوزات والمعاينات في جميع العقارات: الإقامات اليومية، والحجز الشهري والسنوي، والمعاينات. الحجز الشهري/السنوي يبقى معلّقاً حتى يعتمد المحاسب العربون، ثم يُحوَّل لعقد إيجار.',
    introEn:
      'One control screen for the bookings and viewings of every property: daily stays, monthly and yearly reservations, and viewings. Long-term reservations stay pending until the accountant confirms the deposit, then convert to a lease.',
    createAr: 'حجز جديد (دعوة مستأجر)',
    createEn: 'New booking (invite tenant)',
    columns: [
      { key: 'recordKind', ar: 'السجل', en: 'Record', format: 'kind' },
      { key: 'bookingPurpose', ar: 'الغرض', en: 'Purpose', format: 'kind' },
      { key: 'reference', fallbackKeys: ['id'], ar: 'المرجع', en: 'Reference' },
      { key: 'unitId', ar: 'الوحدة', en: 'Unit' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      {
        key: 'scheduledAt',
        fallbackKeys: ['preferredAt', 'expiresAt', 'checkInOn'],
        ar: 'الموعد/الانتهاء',
        en: 'Schedule/expiry',
        format: 'date',
      },
    ],
    flow: [
      { value: 'requested', ar: 'طلب معاينة', en: 'Requested' },
      { value: 'scheduled', ar: 'مجدول', en: 'Scheduled' },
      { value: 'pending', ar: 'بانتظار المحاسب', en: 'Awaiting accountant' },
      { value: 'confirmed', ar: 'محجوز مؤكد', en: 'Deposit confirmed' },
      { value: 'converted', ar: 'تحول لعقد', en: 'Converted' },
    ],
  },
  leasing: {
    titleAr: 'التأجير والعقود',
    titleEn: 'Leasing & contracts',
    introAr:
      'إدارة الإيجار اليومي وطويل الأجل من مكان واحد: عرض العقد، التجديد، الإنهاء للمحاسب، وطلب الإلغاء — مع التصفية والفرز وتقرير القائمة.',
    introEn:
      'Manage daily and long-term leases in one place: open the contract, renew, end for clearance, or request cancel — with filters, sorting, and a printable list.',
    createAr: 'تحويل لعقد إيجار',
    createEn: 'Convert to lease',
    columns: [
      { key: 'reference', fallbackKeys: ['contractId', 'id'], ar: 'العقد', en: 'Contract' },
      { key: 'property', ar: 'المبنى', en: 'Building' },
      { key: 'unit', ar: 'الوحدة', en: 'Unit' },
      { key: 'owner', ar: 'المالك', en: 'Owner' },
      { key: 'tenant', ar: 'المستأجر', en: 'Tenant' },
      { key: 'state', ar: 'الحالة', en: 'Status', format: 'contract_state' },
      { key: 'startsOn', ar: 'البداية', en: 'Starts', format: 'date' },
      { key: 'endsOn', ar: 'النهاية', en: 'Ends', format: 'date' },
      { key: 'rentMinor', ar: 'الإيجار', en: 'Rent', format: 'money' },
    ],
    flow: [
      { value: 'active', ar: 'ساري', en: 'In force' },
      { value: 'ended', ar: 'منتهي', en: 'Ended' },
      { value: 'cancelled', ar: 'ملغي', en: 'Cancelled' },
      { value: 'pending', ar: 'معلق', en: 'Pending' },
    ],
    moneyKey: 'rentMinor',
  },
  sales: {
    titleAr: 'البيع وعقود البيع',
    titleEn: 'Sales & sale contracts',
    introAr:
      'مسار البيع من العميل المحتمل حتى الإغلاق والعمولة، مع عقود البيع المرتبطة — دون قائمة عقود منفصلة.',
    introEn:
      'Sales pipeline from lead through closing and commission, including linked sale contracts — no separate contracts list.',
    createAr: 'صفقة بيع جديدة',
    createEn: 'New sales deal',
    columns: [
      { key: 'reference', ar: 'الصفقة', en: 'Deal' },
      { key: 'propertyId', ar: 'العقار', en: 'Property' },
      { key: 'status', ar: 'المرحلة', en: 'Stage', format: 'status' },
      { key: 'askingPriceMinor', ar: 'السعر المطلوب', en: 'Asking price', format: 'money' },
      { key: 'agreedPriceMinor', ar: 'السعر المتفق', en: 'Agreed price', format: 'money' },
      { key: 'expectedClosingOn', ar: 'الإغلاق المتوقع', en: 'Expected close', format: 'date' },
    ],
    flow: [
      { value: 'lead', ar: 'عميل محتمل', en: 'Lead' },
      { value: 'qualified', ar: 'مؤهل', en: 'Qualified' },
      { value: 'viewing', ar: 'معاينة', en: 'Viewing' },
      { value: 'offer', ar: 'عرض', en: 'Offer' },
      { value: 'negotiation', ar: 'تفاوض', en: 'Negotiation' },
      { value: 'reserved', ar: 'محجوز', en: 'Reserved' },
      { value: 'contracting', ar: 'تعاقد', en: 'Contracting' },
      { value: 'closed_won', ar: 'مغلقة بنجاح', en: 'Closed won' },
    ],
    moneyKey: 'askingPriceMinor',
  },
  contracts: {
    titleAr: 'عقود الشراء',
    titleEn: 'Purchase contracts',
    introAr:
      'عقود شراء العقارات من البائعين مع التوقيع الإلكتروني. الإيجار يُدار من التأجير، والبيع من المبيعات.',
    introEn:
      'Purchase contracts from sellers with e-signatures. Rentals are under Leasing; sales under Sales.',
    columns: [
      { key: 'reference', fallbackKeys: ['id'], ar: 'العقد', en: 'Contract' },
      { key: 'tenantName', ar: 'المستأجر / المشتري', en: 'Tenant / buyer' },
      { key: 'propertyNameAr', ar: 'العقار والوحدة', en: 'Property & unit', format: 'place' },
      { key: 'term', ar: 'نوع العقد', en: 'Contract term', format: 'term' },
      { key: 'usage', ar: 'نوع العقار', en: 'Property use', format: 'usage' },
      { key: 'signedAt', ar: 'تاريخ التوقيع', en: 'Signed on', format: 'date' },
      { key: 'startsOn', ar: 'تاريخ البداية', en: 'Starts', format: 'date' },
      { key: 'endsOn', ar: 'تاريخ الانتهاء', en: 'Ends', format: 'date' },
      { key: 'state', ar: 'حالة العقد', en: 'Contract status', format: 'contract_state' },
    ],
    flow: CONTRACT_STATES.map((state) => ({ value: state, ...CONTRACT_STATE_LABELS[state] })),
  },
  invoices: {
    titleAr: 'الفواتير والاستحقاقات',
    titleEn: 'Invoices & receivables',
    introAr: 'إصدار الفواتير ومتابعة الاستحقاق والتحصيل الجزئي والكامل والمتأخرات.',
    introEn: 'Issue invoices and track due, partial, paid and overdue balances.',
    createAr: 'إصدار فاتورة',
    createEn: 'Issue invoice',
    columns: [
      { key: 'invoiceNumber', ar: 'رقم الفاتورة', en: 'Invoice' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'totalMinor', ar: 'الإجمالي', en: 'Total', format: 'money' },
      { key: 'paidMinor', ar: 'المدفوع', en: 'Paid', format: 'money' },
      { key: 'dueOn', ar: 'الاستحقاق', en: 'Due', format: 'date' },
    ],
    flow: [
      { value: 'issued', ar: 'صادرة', en: 'Issued' },
      { value: 'partially_paid', ar: 'مدفوعة جزئياً', en: 'Part paid' },
      { value: 'paid', ar: 'مدفوعة', en: 'Paid' },
      { value: 'overdue', ar: 'متأخرة', en: 'Overdue' },
    ],
    moneyKey: 'totalMinor',
  },
  payments: {
    titleAr: 'المدفوعات والإيصالات',
    titleEn: 'Payments & receipts',
    introAr:
      'مدفوعات الفواتير والإيصالات وشيكات الإيجار في قائمة واحدة — مع مطابقة المراجع ومنع التكرار.',
    introEn:
      'Invoice payments, receipts, and rent cheques in one list — with reference matching and duplicate protection.',
    createAr: 'تسجيل دفعة',
    createEn: 'Record payment',
    columns: [
      { key: 'recordKind', ar: 'السجل', en: 'Record', format: 'kind' },
      {
        key: 'providerReference',
        fallbackKeys: ['receiptNumber', 'chequeNumber'],
        ar: 'المرجع',
        en: 'Reference',
      },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'amountMinor', ar: 'المبلغ', en: 'Amount', format: 'money' },
      { key: 'method', ar: 'الطريقة', en: 'Method', format: 'kind' },
      { key: 'receivedAt', ar: 'الاستلام', en: 'Received', format: 'date' },
    ],
    flow: [
      { value: 'pending', ar: 'معلقة', en: 'Pending' },
      { value: 'in_hand', ar: 'باليد', en: 'In hand' },
      { value: 'under_collection', ar: 'قيد التحصيل', en: 'Under collection' },
      { value: 'succeeded', ar: 'ناجحة', en: 'Succeeded' },
      { value: 'cleared', ar: 'محصّل', en: 'Cleared' },
      { value: 'refunded', ar: 'مستردة', en: 'Refunded' },
      { value: 'failed', ar: 'فاشلة', en: 'Failed' },
    ],
    moneyKey: 'amountMinor',
  },
  accounting: {
    titleAr: 'المحاسبة التشغيلية',
    titleEn: 'Operational accounting',
    introAr:
      'سجل حركات العقار: مدفوعات الإقامة، وعربون حجوزات الإيجار والشراء، والقيود. افتح التفاصيل للطباعة، أو صدّر كشف الفترة. المحاسبة المفصّلة والكشوفات الكاملة في Hisaby.',
    introEn:
      'Property ledger: stay payments, rent and purchase booking deposits, and journals. Open details to print, or export a period statement. Full GL and statements live in Hisaby.',
    createAr: 'قيد يومية متوازن',
    createEn: 'Balanced journal',
    columns: [
      { key: 'reference', ar: 'المرجع', en: 'Reference' },
      {
        key: 'occurredOn',
        ar: 'التاريخ',
        en: 'Date',
        format: 'date',
        fallbackKeys: ['createdAt', 'postedAt'],
      },
      {
        key: 'description',
        ar: 'البيان',
        en: 'Description',
        fallbackKeys: ['memo', 'narrative'],
      },
      { key: 'debitMinor', ar: 'وارد / مدين', en: 'In / Debit', format: 'money' },
      { key: 'creditMinor', ar: 'صادر / دائن', en: 'Out / Credit', format: 'money' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
    ],
    flow: [
      { value: 'draft', ar: 'مسودة', en: 'Draft' },
      { value: 'posted', ar: 'مرحّل', en: 'Posted' },
      { value: 'reversed', ar: 'معكوس', en: 'Reversed' },
    ],
    moneyKey: 'debitMinor',
  },
  expenses: {
    titleAr: 'المصروفات والموافقات',
    titleEn: 'Expenses & approvals',
    introAr: 'مصروفات العقارات والوحدات وأوامر العمل مع الضريبة والموافقة والدفع.',
    introEn: 'Property, unit and work-order expenses with tax, approval and payment.',
    createAr: 'مصروف جديد',
    createEn: 'New expense',
    columns: [
      { key: 'reference', ar: 'المرجع', en: 'Reference' },
      { key: 'description', ar: 'البيان', en: 'Description' },
      { key: 'category', ar: 'الفئة', en: 'Category', format: 'kind' },
      { key: 'amountMinor', ar: 'المبلغ', en: 'Amount', format: 'money' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'issuedOn', ar: 'التاريخ', en: 'Date', format: 'date' },
    ],
    flow: [
      { value: 'pending', ar: 'بانتظار الموافقة', en: 'Pending' },
      { value: 'approved', ar: 'معتمد', en: 'Approved' },
      { value: 'in_progress', ar: 'قيد الدفع', en: 'Processing' },
      { value: 'completed', ar: 'مدفوع', en: 'Paid' },
    ],
    moneyKey: 'amountMinor',
  },
  maintenance: {
    titleAr: 'بلاغات الصيانة',
    titleEn: 'Maintenance tickets',
    introAr: 'بلاغات المستأجرين والأعطال والأولوية وتأثير العطل على توفر الوحدة.',
    introEn: 'Tenant tickets, faults, priority and their effect on unit availability.',
    createAr: 'بلاغ صيانة',
    createEn: 'Maintenance ticket',
    columns: [
      { key: 'title', ar: 'البلاغ', en: 'Ticket' },
      { key: 'category', ar: 'الفئة', en: 'Category', format: 'kind' },
      { key: 'priority', ar: 'الأولوية', en: 'Priority', format: 'status' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'blocksAvailability', ar: 'يوقف العرض', en: 'Blocks listing', format: 'kind' },
      { key: 'createdAt', ar: 'تاريخ البلاغ', en: 'Opened', format: 'date' },
    ],
    flow: [
      { value: 'open', ar: 'مفتوح', en: 'Open' },
      { value: 'assigned', ar: 'مسند', en: 'Assigned' },
      { value: 'in_progress', ar: 'قيد التنفيذ', en: 'In progress' },
      { value: 'resolved', ar: 'تم الحل', en: 'Resolved' },
      { value: 'closed', ar: 'مغلق', en: 'Closed' },
    ],
  },
  'work-orders': {
    titleAr: 'أوامر العمل والموردون',
    titleEn: 'Work orders & vendors',
    introAr: 'تسعير واعتماد وجدولة وتنفيذ وفحص أعمال الصيانة مع مقارنة التكلفة.',
    introEn: 'Quote, approve, schedule, execute and verify maintenance work with cost control.',
    createAr: 'أمر عمل',
    createEn: 'New work order',
    columns: [
      { key: 'reference', ar: 'أمر العمل', en: 'Work order' },
      { key: 'scope', ar: 'النطاق', en: 'Scope' },
      { key: 'status', ar: 'المرحلة', en: 'Stage', format: 'status' },
      { key: 'estimateMinor', ar: 'التقدير', en: 'Estimate', format: 'money' },
      { key: 'actualMinor', ar: 'الفعلي', en: 'Actual', format: 'money' },
      { key: 'scheduledAt', ar: 'الموعد', en: 'Scheduled', format: 'date' },
    ],
    flow: [
      { value: 'draft', ar: 'مسودة', en: 'Draft' },
      { value: 'quoted', ar: 'مسعر', en: 'Quoted' },
      { value: 'awaiting_approval', ar: 'بانتظار الاعتماد', en: 'Awaiting approval' },
      { value: 'approved', ar: 'معتمد', en: 'Approved' },
      { value: 'scheduled', ar: 'مجدول', en: 'Scheduled' },
      { value: 'in_progress', ar: 'قيد التنفيذ', en: 'In progress' },
      { value: 'verified', ar: 'مفحوص ومغلق', en: 'Verified' },
    ],
    moneyKey: 'estimateMinor',
  },
  tasks: {
    titleAr: 'المهام وسير العمل',
    titleEn: 'Tasks & workflow',
    introAr: 'مهام مرتبطة بالعقار والعقد والطلب مع مسؤول وموعد وأولوية وقائمة تحقق.',
    introEn: 'Assigned, due and prioritized tasks linked to every operational record.',
    createAr: 'مهمة جديدة',
    createEn: 'New task',
    columns: [
      { key: 'reference', ar: 'المهمة', en: 'Task' },
      { key: 'title', ar: 'العنوان', en: 'Title' },
      { key: 'category', ar: 'الفئة', en: 'Category', format: 'kind' },
      { key: 'priority', ar: 'الأولوية', en: 'Priority', format: 'status' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'dueAt', ar: 'الاستحقاق', en: 'Due', format: 'date' },
    ],
    flow: [
      { value: 'pending', ar: 'جديدة', en: 'New' },
      { value: 'approved', ar: 'معتمدة', en: 'Approved' },
      { value: 'in_progress', ar: 'قيد التنفيذ', en: 'In progress' },
      { value: 'on_hold', ar: 'معلقة', en: 'On hold' },
      { value: 'completed', ar: 'مكتملة', en: 'Completed' },
    ],
  },
  legal: {
    titleAr: 'المحاماة والقضايا',
    titleEn: 'Legal cases',
    introAr: 'الإنذارات والقضايا والجلسات والتنفيذ والتسويات والمبالغ المستردة والمواعيد.',
    introEn: 'Notices, cases, hearings, enforcement, settlements, recovery and deadlines.',
    createAr: 'فتح ملف قانوني',
    createEn: 'Open legal case',
    columns: [
      { key: 'reference', ar: 'الملف', en: 'Case' },
      { key: 'title', ar: 'الموضوع', en: 'Subject' },
      { key: 'caseType', ar: 'النوع', en: 'Type', format: 'kind' },
      { key: 'status', ar: 'المرحلة', en: 'Stage', format: 'status' },
      { key: 'claimAmountMinor', ar: 'المطالبة', en: 'Claim', format: 'money' },
      { key: 'nextHearingAt', ar: 'الجلسة القادمة', en: 'Next hearing', format: 'date' },
    ],
    flow: [
      { value: 'assessment', ar: 'تقييم', en: 'Assessment' },
      { value: 'notice', ar: 'إنذار', en: 'Notice' },
      { value: 'filed', ar: 'مرفوعة', en: 'Filed' },
      { value: 'hearing', ar: 'جلسات', en: 'Hearing' },
      { value: 'judgment', ar: 'حكم', en: 'Judgment' },
      { value: 'enforcement', ar: 'تنفيذ', en: 'Enforcement' },
      { value: 'closed', ar: 'مغلقة', en: 'Closed' },
    ],
    moneyKey: 'claimAmountMinor',
  },
  approvals: {
    titleAr: 'مركز الاعتمادات',
    titleEn: 'Approval center',
    introAr:
      'كل ما ينتظر قرارك في مكان واحد: مستندات الحجوزات، العقود بانتظار التوقيع، طلبات اعتماد المصروفات وأوامر الصيانة، وسجل العقود الموقّعة إلكترونياً بأرقامها المتسلسلة.',
    introEn:
      'Everything awaiting your decision in one place: booking documents, contracts to sign, expense and work-order approvals, and the register of e-signed contracts with their serials.',
    columns: [
      { key: 'reference', ar: 'الطلب', en: 'Request' },
      { key: 'subject', ar: 'الموضوع', en: 'Subject' },
      { key: 'type', ar: 'النوع', en: 'Type', format: 'kind' },
      { key: 'status', ar: 'القرار', en: 'Decision', format: 'status' },
      { key: 'createdAt', ar: 'الطلب', en: 'Requested', format: 'date' },
      { key: 'decidedAt', ar: 'البت', en: 'Decided', format: 'date' },
    ],
    flow: [
      { value: 'pending', ar: 'بانتظار القرار', en: 'Pending' },
      { value: 'approved', ar: 'معتمد', en: 'Approved' },
      { value: 'rejected', ar: 'مرفوض', en: 'Rejected' },
    ],
  },
  reports: {
    titleAr: 'التقارير ومؤشرات الأداء',
    titleEn: 'Reports & performance',
    introAr: 'تقارير الإشغال والتحصيل والمتأخرات والمبيعات والصيانة والقضايا والمحاسبة.',
    introEn: 'Occupancy, collection, arrears, sales, maintenance, legal and accounting reports.',
    createAr: 'إنشاء تقرير',
    createEn: 'Generate report',
    columns: [
      { key: 'type', ar: 'التقرير', en: 'Report', format: 'kind' },
      { key: 'format', ar: 'الصيغة', en: 'Format' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'createdAt', ar: 'الطلب', en: 'Requested', format: 'date' },
      { key: 'expiresAt', ar: 'انتهاء الملف', en: 'Expires', format: 'date' },
    ],
    flow: [
      { value: 'queued', ar: 'في الطابور', en: 'Queued' },
      { value: 'processing', ar: 'قيد الإنشاء', en: 'Processing' },
      { value: 'ready', ar: 'جاهز', en: 'Ready' },
      { value: 'failed', ar: 'تعذر', en: 'Failed' },
    ],
  },
  team: {
    titleAr: 'الفريق والممثلون',
    titleEn: 'Team & representatives',
    introAr: 'المشرفون والممثلون والأدوار والصلاحيات المفوضة لإدارة المحفظة.',
    introEn: 'Supervisors, representatives, roles and delegated portfolio permissions.',
    columns: [
      { key: 'displayName', fallbackKeys: ['name', 'userId'], ar: 'المستخدم', en: 'User' },
      { key: 'roleKey', ar: 'الدور', en: 'Role', format: 'kind' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'createdAt', ar: 'منذ', en: 'Since', format: 'date' },
    ],
    flow: [
      { value: 'active', ar: 'نشط', en: 'Active' },
      { value: 'inactive', ar: 'موقوف', en: 'Inactive' },
    ],
  },
  'api-keys': {
    titleAr: 'مفاتيح تكامل العقارات (API)',
    titleEn: 'Property integration API keys',
    introAr:
      'مفاتيح يُصدرها برنامج العقارات للشركاء (مثل Hisaby) لقراءة البيانات فقط. رمز استقبال الأحداث داخل Hisaby يُنشأ من حسابات Hisaby وليس من هذه الصفحة. القيمة السرية تظهر مرة واحدة.',
    introEn:
      'Keys issued by the property app for partners (e.g. Hisaby) for read access. Hisaby inbound tokens are created inside Hisaby, not here. The secret is shown only once.',
    createAr: 'إنشاء مفتاح API',
    createEn: 'Create API key',
    columns: [
      { key: 'name', ar: 'اسم المفتاح', en: 'Name' },
      { key: 'prefix', ar: 'البادئة', en: 'Prefix' },
      { key: 'scopes', ar: 'الصلاحيات', en: 'Scopes', format: 'scopes' },
      { key: 'status', ar: 'الحالة', en: 'Status', format: 'status' },
      { key: 'lastUsedAt', ar: 'آخر استخدام', en: 'Last used', format: 'date' },
      { key: 'expiresAt', ar: 'ينتهي في', en: 'Expires', format: 'date' },
    ],
    flow: [
      { value: 'active', ar: 'نشط', en: 'Active' },
      { value: 'expired', ar: 'منتهي', en: 'Expired' },
      { value: 'revoked', ar: 'ملغى', en: 'Revoked' },
    ],
  },
};

const CONTRACT_STATE_TONE: Record<keyof typeof CONTRACT_STATE_LABELS, string> = {
  active: 'positive',
  ended: 'neutral',
  cancelled: 'negative',
  pending: 'warning',
};

/** Why a contract is pending (or how it was cancelled), shown under its status. */
const CONTRACT_SIGNING_LABELS: Record<string, { ar: string; en: string }> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  sent: { ar: 'بانتظار التوقيع', en: 'Awaiting signature' },
  partially_signed: { ar: 'توقيع جزئي', en: 'Partially signed' },
  terminated: { ar: 'مفسوخ', en: 'Terminated' },
};

const EMPTY_CONTRACT_FILTER = { term: '', usage: '', from: '', to: '' };
type ContractFilter = typeof EMPTY_CONTRACT_FILTER;

/**
 * The contracts page of one sidebar kind: its own title and intro, the other party named
 * for that kind, and the term column only where it varies (long-term or all contracts).
 */
function contractsDefinition(
  definition: SectionDefinition,
  kind: ContractCategory | null,
): SectionDefinition {
  if (!kind) return definition;
  const labels = CONTRACT_CATEGORY_LABELS[kind];
  return {
    ...definition,
    titleAr: labels.ar,
    titleEn: labels.en,
    introAr: labels.introAr,
    introEn: labels.introEn,
    columns: definition.columns
      .filter((column) => column.key !== 'term' || kind === 'long_term')
      .map((column) =>
        column.key === 'tenantName'
          ? { ...column, ar: labels.partyAr, en: labels.partyEn }
          : column.key === 'term'
            ? { ...column, ar: 'مدة العقد', en: 'Term' }
            : column,
      ),
  };
}

/** Term, property use, and a date window the contract term overlaps. */
function matchesContractFilter(row: DataRow, filter: ContractFilter): boolean {
  if (filter.term && safeString(row.term) !== filter.term) return false;
  if (filter.usage && safeString(row.usage) !== filter.usage) return false;
  const startsOn = safeString(row.startsOn).slice(0, 10);
  const endsOn = safeString(row.endsOn).slice(0, 10);
  if ((filter.from || filter.to) && (!startsOn || !endsOn)) return false;
  if (filter.from && endsOn < filter.from) return false;
  if (filter.to && startsOn > filter.to) return false;
  return true;
}

function scalar(row: DataRow, column: Column): unknown {
  const keys = [column.key, ...(column.fallbackKeys ?? [])];
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}

type FinanceDetailSection = 'invoices' | 'payments' | 'accounting' | 'expenses';

function isFinanceDetailSection(section: string): section is FinanceDetailSection {
  return (
    section === 'invoices' ||
    section === 'payments' ||
    section === 'accounting' ||
    section === 'expenses'
  );
}

function isFinanceRefColumn(section: string, columnKey: string): boolean {
  if (section === 'invoices') return columnKey === 'invoiceNumber' || columnKey === 'reference';
  if (section === 'payments') return columnKey === 'providerReference';
  if (section === 'accounting' || section === 'expenses') return columnKey === 'reference';
  return false;
}

function financeSlipReference(row: DataRow, section: FinanceDetailSection): string {
  if (section === 'invoices') {
    return safeString(row.invoiceNumber) || safeString(row.reference) || safeString(row.id).slice(0, 8);
  }
  if (section === 'payments') {
    return (
      safeString(row.providerReference) ||
      safeString(row.receiptNumber) ||
      safeString(row.chequeNumber) ||
      safeString(row.reference) ||
      safeString(row.id).slice(0, 8)
    );
  }
  return safeString(row.reference) || safeString(row.id).slice(0, 8);
}

function financeDetailTitle(section: FinanceDetailSection, ar: boolean): string {
  if (section === 'invoices') return ar ? 'تفاصيل الفاتورة' : 'Invoice details';
  if (section === 'payments') return ar ? 'تفاصيل المدفوعة / الإيصال' : 'Payment / receipt details';
  if (section === 'expenses') return ar ? 'تفاصيل المصروف' : 'Expense details';
  return ar ? 'تفاصيل الحركة المحاسبية' : 'Accounting entry details';
}

/**
 * Kind of an accounting list line: stay payment, rent or purchase booking deposit, deposit
 * deduction kept as income, or journal.
 */
function accountingKindLabel(recordKind: string, ar: boolean, long = false): string {
  if (recordKind === 'stay_payment') {
    return long ? (ar ? 'تحصيل إقامة (وارد)' : 'Stay payment (inbound)') : ar ? 'إقامة' : 'stay';
  }
  if (recordKind === 'reservation_deposit') {
    return long
      ? ar
        ? 'عربون حجز مستلم (أمانة حتى العقد)'
        : 'Booking deposit received (held until the contract)'
      : ar
        ? 'عربون حجز'
        : 'booking deposit';
  }
  if (recordKind === 'deposit_retained') {
    return long
      ? ar
        ? 'دخل من خصم التأمين (وارد)'
        : 'Kept from a deposit (income)'
      : ar
        ? 'خصم تأمين'
        : 'deposit deduction';
  }
  return long ? (ar ? 'قيد يومية' : 'Journal') : ar ? 'قيد' : 'journal';
}

function safeString(value: unknown): string {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  )
    return String(value);
  return '';
}

function labelForOption(option: OptionRow, locale: 'ar' | 'en'): string {
  return (
    (locale === 'ar' ? option.nameAr : option.nameEn) ??
    option.name ??
    option.title ??
    option.invoiceNumber ??
    option.code ??
    option.key ??
    option.id
  );
}

function leaseAlertLabel(
  row: OptionRow & {
    reference?: string | null;
    propertyNameAr?: string | null;
    propertyNameEn?: string | null;
    unitCode?: string | null;
    tenantName?: string | null;
  },
  locale: 'ar' | 'en',
): string {
  const property =
    locale === 'ar' ? row.propertyNameAr || row.propertyNameEn : row.propertyNameEn || row.propertyNameAr;
  const parts = [row.reference, property, row.unitCode, row.tenantName].filter(Boolean);
  if (parts.length) return parts.join(' · ');
  const fallback = labelForOption(row, locale);
  return /·\s*(renewal pending clearance|cancel requested|clearance pending|booking draft|pending deposit|confirmed)\b/i.test(
    fallback,
  )
    ? fallback.split('·')[0]!.trim()
    : fallback;
}

function text(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

function optional(value: string): string | undefined {
  return value || undefined;
}

function toIsoDateTime(value: string): string | undefined {
  return value ? new Date(value).toISOString() : undefined;
}

function moneyFromRecord(row: DataRow, key: string, locale: 'ar' | 'en'): string {
  const value = row[key];
  if (value === undefined || value === null || value === '') {
    if (Array.isArray(row.amounts)) {
      const rendered = row.amounts.flatMap((amount) => {
        if (!amount || typeof amount !== 'object') return [];
        const item = amount as DataRow;
        const currency = safeString(item.currency);
        const minor = safeString(item[key]);
        return currency && minor ? [formatMoney(minor, currency, locale)] : [];
      });
      if (rendered.length) return rendered.join(' · ');
    }
    return '—';
  }
  if (typeof row.currency !== 'string') return '—';
  const currency = row.currency;
  return formatMoney(safeString(value), currency, locale);
}

const BOOKING_RECORD_KINDS = new Set(['stay_booking', 'reservation', 'viewing', 'hold']);

const BOOKING_TYPE_FACETS: Record<string, { ar: string; en: string; tone: string }> = {
  stay_booking: { ar: 'إقامة يومية', en: 'Daily stay', tone: 'daily' },
  reservation: { ar: 'حجز إيجار', en: 'Lease reservation', tone: 'reservation' },
  viewing: { ar: 'معاينة', en: 'Viewing', tone: 'viewing' },
  hold: { ar: 'حجز مؤقت', en: 'Hold', tone: 'hold' },
  daily: { ar: 'يومي', en: 'Daily', tone: 'daily' },
  monthly: { ar: 'شهري', en: 'Monthly', tone: 'monthly' },
  yearly: { ar: 'سنوي', en: 'Yearly', tone: 'yearly' },
  sale: { ar: 'بيع', en: 'Sale', tone: 'sale' },
};

function bookingTypeTone(row: DataRow): string {
  const kind = safeString(row.recordKind);
  if (kind === 'viewing' || kind === 'hold') return kind;
  if (kind === 'stay_booking') return 'daily';
  const purpose = safeString(row.bookingPurpose);
  if (purpose === 'daily' || purpose === 'monthly' || purpose === 'yearly' || purpose === 'sale') {
    return purpose;
  }
  return 'monthly';
}

function bookingTypeFacet(kind: string, locale: 'ar' | 'en'): ReactNode | null {
  const hit = BOOKING_TYPE_FACETS[kind];
  if (!hit) return null;
  return (
    <span className={`ops-facet ops-facet--${hit.tone}`}>
      {locale === 'ar' ? hit.ar : hit.en}
    </span>
  );
}

function statusTone(status: string, recordKind?: string): string {
  if (recordKind && BOOKING_RECORD_KINDS.has(recordKind)) {
    return bookingStatusTone(status, recordKind);
  }
  if (['request_pending', 'pending_manager_approval', 'awaiting_approval'].includes(status)) {
    return 'approval';
  }
  if (
    [
      'active',
      'approved',
      'completed',
      'closed_won',
      'paid',
      'posted',
      'ready',
      'verified',
      'signed',
      'succeeded',
    ].includes(status)
  )
    return 'positive';
  if (
    ['urgent', 'overdue', 'failed', 'rejected', 'cancelled', 'terminated', 'closed_lost'].includes(
      status,
    )
  )
    return 'negative';
  if (['pending', 'draft', 'on_hold', 'partially_paid', 'partially_signed'].includes(status))
    return 'warning';
  return 'neutral';
}

function bookingSortKey(row: DataRow) {
  const date =
    safeString(row.scheduledAt) ||
    safeString(row.preferredAt) ||
    safeString(row.startsAt) ||
    safeString(row.checkInOn) ||
    safeString(row.expiresAt);
  return {
    status: safeString(row.status),
    recordKind: safeString(row.recordKind),
    date: date ? date.slice(0, 10) : null,
  };
}

function badgesOf(value: unknown): BadgeChip[] | null {
  return Array.isArray(value) && value.length ? (value as BadgeChip[]) : null;
}

/** Awards the server attached to a row, for the column that names their holder. */
function cellBadges(row: DataRow, column: Column): BadgeChip[] | null {
  if (column.key === 'nameAr') return badgesOf(row.badges);
  if (column.key === 'tenantName') return badgesOf(row.tenantBadges);
  if (column.format === 'place') return badgesOf(row.propertyBadges);
  return null;
}

function displayCell(
  row: DataRow,
  column: Column,
  locale: 'ar' | 'en',
  context: OperationsContext,
  flow?: Array<{ value: string; ar: string; en: string }>,
): ReactNode {
  const content = displayCellValue(row, column, locale, context, flow);
  const chips = cellBadges(row, column);
  if (!chips) return content;
  return (
    <span className="name-with-mark">
      {content}
      <BadgeChips badges={chips} locale={locale} size={18} />
    </span>
  );
}

function leasingRowExpiryBand(row: DataRow): LeaseExpiryBand | null {
  const state = safeString(row.state);
  const status = safeString(row.status);
  const live =
    state === 'active' ||
    status === 'active' ||
    status === 'signed' ||
    state === 'current';
  if (!live) return null;
  return leaseExpiryBand(safeString(row.endsOn), muscatToday());
}

function expiryStatusClass(band: LeaseExpiryBand | null): string | null {
  const tone = leaseExpiryBandTone(band);
  if (!tone) return null;
  if (tone === 'danger') return 'negative';
  if (tone === 'orange') return 'orange';
  if (tone === 'warn') return 'warning';
  return 'positive';
}

function displayCellValue(
  row: DataRow,
  column: Column,
  locale: 'ar' | 'en',
  context: OperationsContext,
  flow?: Array<{ value: string; ar: string; en: string }>,
): ReactNode {
  const value = scalar(row, column);
  if (value === null) return '—';
  if (column.format === 'count') return Array.isArray(value) ? value.length : safeString(value);
  if (column.format === 'money') return moneyFromRecord(row, column.key, locale);
  if (column.format === 'scopes') {
    const scopes = Array.isArray(row.scopes) ? row.scopes.map((item) => String(item)) : [];
    if (!scopes.length) return '—';
    return (
      <span className="ops-scope-chips">
        {scopes.map((scope) => (
          <span key={scope} className="ops-scope-chip" title={scope} dir="auto">
            {apiKeyScopeLabel(scope, locale)}
          </span>
        ))}
      </span>
    );
  }
  if (column.format === 'date') {
    const raw = safeString(value);
    const date = new Date(raw);
    const formatted = Number.isNaN(date.valueOf())
      ? raw
      : new Intl.DateTimeFormat(locale === 'ar' ? 'ar-OM' : 'en-OM', {
          dateStyle: 'medium',
          timeZone: /^\d{4}-\d{2}-\d{2}$/.test(raw) ? 'UTC' : 'Asia/Muscat',
        }).format(date);
    if (column.key === 'endsOn' && !Number.isNaN(date.valueOf())) {
      const active =
        safeString(row.state) === 'active' || safeString(row.status) === 'active';
      const band = active ? leaseExpiryBand(raw, muscatToday()) : null;
      if (band) {
        return (
          <span
            className={`ops-expiry ops-expiry--${band}`}
            title={leaseExpiryBandLabel(band, locale)}
          >
            <span className="ops-expiry__date">{formatted}</span>
            <span className="ops-expiry__mark">{leaseExpiryBandLabel(band, locale)}</span>
          </span>
        );
      }
    }
    return formatted;
  }
  if (column.format === 'term' || column.format === 'usage') {
    const key = safeString(value);
    const labels: Record<string, { ar: string; en: string }> =
      column.format === 'term' ? CONTRACT_TERM_LABELS : PROPERTY_USAGE_LABELS;
    const label = labels[key];
    if (!label) return '—';
    return (
      <span className={`ops-facet ops-facet--${key}`}>{locale === 'ar' ? label.ar : label.en}</span>
    );
  }
  if (column.format === 'place') {
    const property =
      (locale === 'ar' ? safeString(row.propertyNameAr) : safeString(row.propertyNameEn)) ||
      safeString(row.propertyNameAr) ||
      safeString(row.propertyNameEn);
    const unitName =
      (locale === 'ar' ? safeString(row.unitNameAr) : safeString(row.unitNameEn)) ||
      safeString(row.unitCode);
    const unit =
      property && unitName.startsWith(property)
        ? unitName.slice(property.length).replace(/^[\s—–\-·]+/, '') || unitName
        : unitName;
    if (!property && !unit) return '—';
    return (
      <span className="ops-place">
        <span>{property || '—'}</span>
        {unit && unit !== property ? <small>{unit}</small> : null}
      </span>
    );
  }
  if (column.format === 'contract_state') {
    const state = safeString(value) as keyof typeof CONTRACT_STATE_LABELS;
    const label = CONTRACT_STATE_LABELS[state];
    if (!label) return '—';
    const status = safeString(row.status);
    const contractStatus = safeString(row.contractStatus) || status;
    const detailKey =
      state === 'pending' || contractStatus === 'terminated' || status === 'terminated'
        ? contractStatus || status
        : '';
    const detail = detailKey ? CONTRACT_SIGNING_LABELS[detailKey] : null;
    const expiryClass =
      state === 'active' ? expiryStatusClass(leasingRowExpiryBand(row)) : null;
    return (
      <span className="ops-contract-state">
        <span
          className={`ops-status ops-status--${expiryClass ?? CONTRACT_STATE_TONE[state]}`}
        >
          {locale === 'ar' ? label.ar : label.en}
        </span>
        {detail ? <small>{locale === 'ar' ? detail.ar : detail.en}</small> : null}
      </span>
    );
  }
  if (column.format === 'status') {
    const status = safeString(value);
    const lifecycleLabel =
      column.key === 'priority'
        ? locale === 'ar'
          ? opsValueLabel(status, locale)
          : opsOptionLabel(status, locale)
        : opsStatusLabel(status, locale, flow);
    const occupancy = safeString(row.occupancy) || null;
    const label = formatPropertyOpsStatus(status, occupancy, locale, lifecycleLabel);
    const occTone = propertyOccupancyTone(occupancy);
    const expiryClass =
      status === 'active' || status === 'signed'
        ? expiryStatusClass(leasingRowExpiryBand(row))
        : null;
    return (
      <span
        className={`ops-status ops-status--${
          expiryClass ?? occTone ?? statusTone(status, safeString(row.recordKind))
        }`}
      >
        {label}
      </span>
    );
  }
  if (column.format === 'channels') {
    const channels = Array.isArray(row.channels) ? row.channels.map((item) => String(item)) : [];
    if (!channels.length) return '—';
    const counts =
      row.channelCounts && typeof row.channelCounts === 'object'
        ? (row.channelCounts as Partial<Record<PropertyOfferingChannel, number>>)
        : null;
    const showCounts =
      safeString(row.kind) === 'multi_unit' && Number(row.units ?? 0) > 1 && Boolean(counts);
    const loc = locale === 'ar' ? 'ar' : 'en';
    return (
      <span className="ops-channel-badges">
        {channels.map((code) => {
          const channel = code as PropertyOfferingChannel;
          const count = showCounts ? counts?.[channel] : undefined;
          return (
            <span
              key={code}
              className={`status-pill status-pill--${offeringChannelTone(channel)}`}
              title={
                typeof count === 'number'
                  ? loc === 'ar'
                    ? `${offeringChannelLabel(channel, loc)} — ${count} من ${Number(row.units)} وحدات`
                    : `${offeringChannelLabel(channel, loc)} — ${count} of ${Number(row.units)} units`
                  : undefined
              }
            >
              {offeringChannelBadgeLabel(channel, loc, count)}
            </span>
          );
        })}
      </span>
    );
  }
  if (column.format === 'thumb') {
    return null;
  }
  if (column.key === 'kind' || column.key === 'recordKind' || column.key === 'bookingPurpose') {
    const kind = safeString(value);
    const facet = bookingTypeFacet(kind, locale);
    if (facet) return facet;
    if (kind === 'unit') return locale === 'ar' ? 'وحدة' : 'Unit';
    if (kind === 'multi_unit') return locale === 'ar' ? 'مبنى متعدد' : 'Multi-unit';
    if (kind === 'single_unit') return locale === 'ar' ? 'عقار واحد' : 'Single unit';
    if (kind === 'stay_booking') return locale === 'ar' ? 'إقامة يومية' : 'Daily stay';
    if (kind === 'reservation') return locale === 'ar' ? 'حجز إيجار' : 'Lease reservation';
    if (kind === 'viewing') return locale === 'ar' ? 'معاينة' : 'Viewing';
    if (kind === 'hold') return locale === 'ar' ? 'حجز مؤقت' : 'Hold';
    if (kind === 'daily') return locale === 'ar' ? 'يومي' : 'Daily';
    if (kind === 'monthly') return locale === 'ar' ? 'شهري' : 'Monthly';
    if (kind === 'yearly') return locale === 'ar' ? 'سنوي' : 'Yearly';
    if (kind === 'sale') return locale === 'ar' ? 'بيع' : 'Sale';
    if (kind === 'payment') return locale === 'ar' ? 'دفعة' : 'Payment';
    if (kind === 'receipt') return locale === 'ar' ? 'إيصال' : 'Receipt';
    if (kind === 'cheque') return locale === 'ar' ? 'شيك' : 'Cheque';
  }
  if (typeof value === 'boolean')
    return value ? (locale === 'ar' ? 'نعم' : 'Yes') : locale === 'ar' ? 'لا' : 'No';
  const localized = opsLocalizedCell(column.key, column.format, value, locale);
  if (localized !== null) return localized;
  if (column.key.endsWith('Id')) {
    const sources = [
      ...(context.properties ?? []),
      ...(context.units ?? []),
      ...(context.parties ?? []),
      ...(context.users ?? []),
      ...(context.vendors ?? []),
      ...(context.maintenanceTickets ?? []),
      ...(context.leases ?? []),
    ];
    const match = sources.find((option) => option.id === safeString(value));
    return match ? labelForOption(match, locale) : safeString(value).slice(0, 8);
  }
  if (typeof value === 'object') return Array.isArray(value) ? String(value.length) : '—';
  return safeString(value).replaceAll('_', ' ');
}

function closeOpsActionMenu(_from?: EventTarget | null) {
  document.querySelectorAll('details.ops-action-menu[open]').forEach((el) => {
    el.removeAttribute('open');
  });
}

type OpsNoticeTone = 'urgent' | 'warning' | 'attention' | 'draft';

/** Compact ops notice queue — attention-colored alert strip, not brand-green chrome. */
function OpsNoticeList({
  title,
  lead,
  label,
  count,
  tone = 'attention',
  rows,
}: {
  title: string;
  lead: string;
  label: string;
  count: number;
  ar: boolean;
  tone?: OpsNoticeTone;
  columns: { key: string; ar: string; en: string }[];
  rows: Array<{
    id: string;
    cells: ReactNode[];
    actions?: ReactNode;
  }>;
}) {
  if (!rows.length) return null;
  return (
    <section className={`ops-notice-list ops-notice-list--${tone}`} aria-label={label} role="status">
      <header className="ops-notice-list__head">
        <h2>
          <i className="ops-notice-list__icon" aria-hidden="true" />
          {title}
          <span>{count}</span>
        </h2>
        <p>{lead}</p>
      </header>
      <ul className="ops-notice-list__rows">
        {rows.map((row) => (
          <li key={row.id} className="ops-notice-list__row">
            <div className="ops-notice-list__main">
              <div className="ops-notice-list__title">{row.cells[0]}</div>
              {row.cells[1] ? <div className="ops-notice-list__meta">{row.cells[1]}</div> : null}
            </div>
            {row.actions ? <div className="ops-notice-list__actions">{row.actions}</div> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function OpsActionMenu({ ar, children }: { ar: boolean; children: ReactNode }) {
  const rootRef = useRef<HTMLDetailsElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const placePanel = () => {
    const trigger = rootRef.current?.querySelector('summary');
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const rect = trigger.getBoundingClientRect();
    const pw = panel.offsetWidth || 200;
    const ph = panel.offsetHeight || 120;
    const rtl = document.documentElement.dir === 'rtl';
    let left = rtl ? rect.left : rect.right - pw;
    left = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - pw - 8));
    let top = rect.bottom + 6;
    if (top + ph > window.innerHeight - 8 && rect.top - ph - 6 > 8) {
      top = rect.top - ph - 6;
    }
    panel.style.top = `${top}px`;
    panel.style.left = `${left}px`;
  };

  useLayoutEffect(() => {
    if (!open) return;
    placePanel();
    const onReposition = () => placePanel();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (rootRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      closeOpsActionMenu();
    };
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  return (
    <details
      ref={rootRef}
      className="ops-action-menu"
      onClick={(event) => event.stopPropagation()}
      onToggle={(event) => {
        const isOpen = event.currentTarget.open;
        setOpen(isOpen);
        if (!isOpen) return;
        const current = event.currentTarget;
        document.querySelectorAll('details.ops-action-menu[open]').forEach((el) => {
          if (el !== current) el.removeAttribute('open');
        });
      }}
    >
      <summary
        className="ops-action-menu__trigger"
        aria-label={ar ? 'الإجراء التالي' : 'Next action'}
      >
        <span aria-hidden="true">⋯</span>
      </summary>
      {open
        ? createPortal(
            <div
              ref={panelRef}
              className="ops-action-menu__panel ops-action-menu__panel--portal"
              role="menu"
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </details>
  );
}

function LeasingNextActions({
  row,
  ar,
  busy,
  onLifecycle,
  onRenew,
}: {
  row: DataRow;
  ar: boolean;
  busy: boolean;
  onLifecycle: (
    row: DataRow,
    action:
      | 'activate'
      | 'end'
      | 'request_cancellation'
      | 'approve_cancellation'
      | 'clear_cancellation'
      | 'terminate'
      | 'confirm_renewal'
      | 'waive_renewal_gate',
  ) => void;
  onRenew: (row: DataRow) => void;
}) {
  const status = safeString(row.status);
  const items: ReactNode[] = [];

  if (status === 'draft') {
    items.push(
      <button
        key="activate"
        className="ops-action"
        type="button"
        role="menuitem"
        disabled={busy}
        onClick={(event) => {
          closeOpsActionMenu(event.currentTarget);
          void onLifecycle(row, 'activate');
        }}
      >
        {ar ? 'تفعيل (ساري)' : 'Activate'}
      </button>,
      <button
        key="void"
        className="ops-action ops-action--danger"
        type="button"
        role="menuitem"
        disabled={busy}
        onClick={(event) => {
          closeOpsActionMenu(event.currentTarget);
          void onLifecycle(row, 'terminate');
        }}
      >
        {ar ? 'إلغاء مسودة' : 'Void draft'}
      </button>,
    );
  }

  if (status === 'active') {
    const draft = hasRenewalDraft(safeString(row.id));
    const endsOn = safeString(row.endsOn).slice(0, 10);
    const today = muscatToday();
    const renewalOpen = !endsOn || isLeaseRenewalWindowOpen(endsOn, today);
    const daysLeft = endsOn ? leaseDaysRemaining(endsOn, today) : 0;
    items.push(
      <button
        key="renew"
        className="ops-action"
        type="button"
        role="menuitem"
        disabled={busy}
        title={
          renewalOpen
            ? undefined
            : ar
              ? `متبقٍ ${daysLeft} يوماً — التجديد المبكر استثناء للمدير أو المالك مع تأكيد.`
              : `${daysLeft} days left — early renewal is an owner/manager exception with confirmation.`
        }
        onClick={(event) => {
          closeOpsActionMenu(event.currentTarget);
          onRenew(row);
        }}
      >
        {draft
          ? ar
            ? 'مسودة تجديد'
            : 'Renewal draft'
          : !renewalOpen
            ? ar
              ? `تجديد استثنائي (${daysLeft} ي)`
              : `Early renew (${daysLeft}d)`
            : ar
              ? 'تجديد'
              : 'Renew'}
      </button>,
    );
    if (row.renewalPendingContractId) {
      items.push(
        <button
          key="confirm-renewal"
          className="ops-action"
          type="button"
          role="menuitem"
          disabled={busy}
          onClick={(event) => {
            closeOpsActionMenu(event.currentTarget);
            void onLifecycle(row, 'confirm_renewal');
          }}
        >
          {ar ? 'اعتماد تجديد (محاسب)' : 'Confirm renewal'}
        </button>,
        <button
          key="waive-renewal"
          className="ops-action"
          type="button"
          role="menuitem"
          disabled={busy}
          onClick={(event) => {
            closeOpsActionMenu(event.currentTarget);
            void onLifecycle(row, 'waive_renewal_gate');
          }}
        >
          {ar ? 'استثناء مدير' : 'Manager waive'}
        </button>,
      );
    }
    items.push(
      <button
        key="end"
        className="ops-action"
        type="button"
        role="menuitem"
        disabled={busy}
        onClick={(event) => {
          closeOpsActionMenu(event.currentTarget);
          void onLifecycle(row, 'end');
        }}
      >
        {ar ? 'إنهاء → محاسب' : 'End → clearance'}
      </button>,
      <button
        key="cancel-request"
        className="ops-action ops-action--danger"
        type="button"
        role="menuitem"
        disabled={busy}
        onClick={(event) => {
          closeOpsActionMenu(event.currentTarget);
          void onLifecycle(row, 'request_cancellation');
        }}
      >
        {ar ? 'طلب إلغاء' : 'Request cancel'}
      </button>,
    );
  }

  if (status === 'cancel_requested') {
    items.push(
      <button
        key="approve-cancel"
        className="ops-action"
        type="button"
        role="menuitem"
        disabled={busy}
        onClick={(event) => {
          closeOpsActionMenu(event.currentTarget);
          void onLifecycle(row, 'approve_cancellation');
        }}
      >
        {ar ? 'اعتماد الإدارة + تاريخ' : 'Admin approve + date'}
      </button>,
    );
  }

  if (status === 'clearance_pending') {
    items.push(
      <button
        key="clear-cancel"
        className="ops-action"
        type="button"
        role="menuitem"
        disabled={busy}
        onClick={(event) => {
          closeOpsActionMenu(event.currentTarget);
          void onLifecycle(row, 'clear_cancellation');
        }}
      >
        {ar ? 'تصفية محاسب (لا متأخرات)' : 'Accountant clear'}
      </button>,
    );
  }

  if (!items.length) return <span>—</span>;
  return <OpsActionMenu ar={ar}>{items}</OpsActionMenu>;
}

function SelectOptions({
  name,
  label,
  options,
  locale,
  required = false,
  defaultValue = '',
}: {
  name: string;
  label: string;
  options: OptionRow[];
  locale: 'ar' | 'en';
  required?: boolean;
  defaultValue?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className="select" name={name} required={required} defaultValue={defaultValue}>
        <option value="">{locale === 'ar' ? 'اختر…' : 'Select…'}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {labelForOption(option, locale)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Input({
  name,
  label,
  type = 'text',
  required = false,
  defaultValue,
  value,
  onChange,
  min,
  max,
  step,
  placeholder,
  inputMode,
  autoComplete,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  defaultValue?: string;
  value?: string;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  min?: string;
  max?: string;
  step?: string;
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  autoComplete?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        className="input"
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        value={value}
        onChange={onChange}
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete={autoComplete}
      />
    </label>
  );
}

function CurrencySelect({ locale }: { locale: 'ar' | 'en' }) {
  return (
    <label className="field">
      <span>{locale === 'ar' ? 'العملة' : 'Currency'}</span>
      <select className="select" name="currency" defaultValue="OMR">
        {['OMR', 'AED', 'SAR', 'BHD', 'KWD', 'QAR', 'USD'].map((currency) => (
          <option key={currency} value={currency}>
            {opsOptionLabel(currency, locale)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Localized choices for fields that also accept a custom value. */
function LocalizedCodeField({
  name,
  label,
  locale,
  defaultValue,
  options,
  required = false,
}: {
  name: string;
  label: string;
  locale: 'ar' | 'en';
  defaultValue: string;
  options: readonly string[];
  required?: boolean;
}) {
  const [selected, setSelected] = useState(defaultValue);
  const ar = locale === 'ar';
  const custom = selected === '__custom__';
  return (
    <div className="field">
      <label className="field">
        <span>{label}</span>
        <select
          className="select"
          name={custom ? undefined : name}
          value={selected}
          required={required && !custom}
          onChange={(event) => setSelected(event.target.value)}
        >
          {options.map((option) => (
            <option key={option} value={option}>
              {name === 'type' && TENANT_REQUEST_TYPES.some((type) => type === option)
                ? tenantRequestTypeLabel(option as (typeof TENANT_REQUEST_TYPES)[number], ar)
                : opsOptionLabel(option, locale)}
            </option>
          ))}
          <option value="__custom__">{ar ? 'إدخال قيمة أخرى…' : 'Enter another value…'}</option>
        </select>
      </label>
      {custom ? (
        <input
          className="input"
          name={name}
          aria-label={label}
          placeholder={label}
          required={required}
          minLength={2}
        />
      ) : null}
    </div>
  );
}

function PrioritySelect({ locale }: { locale: 'ar' | 'en' }) {
  return (
    <label className="field">
      <span>{locale === 'ar' ? 'الأولوية' : 'Priority'}</span>
      <select className="select" name="priority" defaultValue="normal">
        <option value="low">{locale === 'ar' ? 'منخفضة' : 'Low'}</option>
        <option value="normal">{locale === 'ar' ? 'عادية' : 'Normal'}</option>
        <option value="high">{locale === 'ar' ? 'عالية' : 'High'}</option>
        <option value="urgent">{locale === 'ar' ? 'عاجلة' : 'Urgent'}</option>
      </select>
    </label>
  );
}

function CreateFields({
  section,
  locale,
  context,
  prefillUnitId = '',
  prefillReservationId = '',
  prefillTenantId = '',
}: {
  section: OperationsSection;
  locale: 'ar' | 'en';
  context: OperationsContext;
  prefillUnitId?: string;
  prefillReservationId?: string;
  prefillTenantId?: string;
}) {
  const ar = locale === 'ar';
  const today = new Date().toISOString().slice(0, 10);
  const inOneMonth = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const nextHour = new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 16);
  const tomorrow = new Date(Date.now() + 24 * 60 * 60_000).toISOString().slice(0, 16);
  const unitOptions = context.vacantUnits?.length
    ? [...(context.vacantUnits ?? []), ...(context.units ?? [])].filter(
        (row, index, all) => all.findIndex((item) => item.id === row.id) === index,
      )
    : (context.units ?? []);
  switch (section) {
    case 'contacts':
      return (
        <>
          <label className="field">
            <span>{ar ? 'نوع الطرف' : 'Party type'}</span>
            <select className="select" name="partyType" defaultValue="person">
              <option value="person">{ar ? 'فرد' : 'Person'}</option>
              <option value="company">{ar ? 'شركة' : 'Company'}</option>
            </select>
          </label>
          <label className="field">
            <span>{ar ? 'الدور الرئيسي' : 'Primary role'}</span>
            <select className="select" name="partyRole" defaultValue="tenant">
              <option value="tenant">{ar ? 'مستأجر' : 'Tenant'}</option>
              <option value="owner">{ar ? 'مالك' : 'Owner'}</option>
              <option value="prospect">{ar ? 'عميل محتمل' : 'Prospect'}</option>
              <option value="supplier">{ar ? 'مورد' : 'Supplier'}</option>
              <option value="partner">{ar ? 'شريك' : 'Partner'}</option>
              <option value="authorized_representative">
                {ar ? 'مفوّض بالتوقيع' : 'Authorized representative'}
              </option>
              <option value="lawyer">{ar ? 'محامٍ' : 'Lawyer'}</option>
              <option value="government">{ar ? 'جهة حكومية' : 'Government'}</option>
              <option value="other">{ar ? 'أخرى' : 'Other'}</option>
            </select>
          </label>
          <Input
            name="displayName"
            label={ar ? 'الاسم الكامل/التجاري' : 'Full/legal name'}
            required
          />
          <Input name="email" label={ar ? 'البريد الإلكتروني' : 'Email'} type="email" />
          <Input name="phone" label={ar ? 'رقم الهاتف' : 'Phone'} />
          <Input name="civilId" label={ar ? 'الرقم المدني (للفرد)' : 'Civil ID (person)'} />
          <Input
            name="commercialRegistration"
            label={ar ? 'السجل التجاري (للشركة)' : 'Commercial registration (company)'}
          />
          <Input name="governorate" label={ar ? 'المحافظة' : 'Governorate'} required />
          <Input name="wilayat" label={ar ? 'الولاية' : 'Wilayat'} required />
          <Input name="city" label={ar ? 'المدينة/القرية' : 'City/village'} required />
          <Input name="area" label={ar ? 'المنطقة' : 'Area'} />
          <Input name="street" label={ar ? 'الشارع' : 'Street'} />
          <Input name="buildingNumber" label={ar ? 'رقم المبنى' : 'Building number'} />
        </>
      );
    case 'requests':
      return (
        <>
          <Input name="subject" label={ar ? 'موضوع الطلب' : 'Request subject'} required />
          <LocalizedCodeField
            name="type"
            label={ar ? 'نوع الطلب' : 'Request type'}
            locale={locale}
            required
            defaultValue="customer_service"
            options={['customer_service', 'complaint', 'inquiry', ...TENANT_REQUEST_TYPES]}
          />
          <PrioritySelect locale={locale} />
          <SelectOptions
            name="propertyId"
            label={ar ? 'العقار' : 'Property'}
            options={context.properties ?? []}
            locale={locale}
          />
          <SelectOptions
            name="unitId"
            label={ar ? 'الوحدة' : 'Unit'}
            options={context.units ?? []}
            locale={locale}
          />
          <Input name="dueAt" label={ar ? 'موعد الاستحقاق' : 'Due date'} type="datetime-local" />
          <label className="field span-2">
            <span>{ar ? 'التفاصيل' : 'Details'}</span>
            <textarea className="textarea" name="description" />
          </label>
        </>
      );
    case 'tasks':
      return (
        <>
          <Input name="title" label={ar ? 'عنوان المهمة' : 'Task title'} required />
          <LocalizedCodeField
            name="category"
            label={ar ? 'الفئة' : 'Category'}
            locale={locale}
            required
            defaultValue="operations"
            options={['operations', 'maintenance', 'leasing', 'sales', 'finance', 'collection', 'inspection', 'follow_up', 'legal', 'other']}
          />
          <PrioritySelect locale={locale} />
          <SelectOptions
            name="assignedToUserId"
            label={ar ? 'المسؤول' : 'Assignee'}
            options={context.users ?? []}
            locale={locale}
          />
          <SelectOptions
            name="propertyId"
            label={ar ? 'العقار' : 'Property'}
            options={context.properties ?? []}
            locale={locale}
          />
          <SelectOptions
            name="unitId"
            label={ar ? 'الوحدة الشاغرة/المرتبطة' : 'Related / vacant unit'}
            options={unitOptions}
            locale={locale}
            defaultValue={prefillUnitId}
          />
          <Input name="dueAt" label={ar ? 'موعد الإنجاز' : 'Due'} type="datetime-local" />
          <label className="field span-2">
            <span>{ar ? 'الوصف' : 'Description'}</span>
            <textarea className="textarea" name="description" />
          </label>
        </>
      );
    case 'bookings':
      return (
        <>
          <label className="field">
            <span>{ar ? 'نوع الإجراء' : 'Booking action'}</span>
            <select className="select" name="bookingKind" defaultValue="reservation">
              <option value="reservation">{ar ? 'حجز وحدة شاغرة' : 'Reserve vacant unit'}</option>
              <option value="viewing">{ar ? 'طلب معاينة' : 'Viewing request'}</option>
              <option value="hold">{ar ? 'حجز مؤقت' : 'Temporary hold'}</option>
            </select>
          </label>
          <SelectOptions
            name="unitId"
            label={ar ? 'الوحدة الشاغرة' : 'Vacant unit'}
            options={context.vacantUnits ?? []}
            locale={locale}
            required
            defaultValue={prefillUnitId}
          />
          {!context.vacantUnits?.length ? (
            <p className="ops-hint span-2">
              {ar
                ? 'لا توجد وحدات شاغرة حالياً (كل الوحدات مؤجرة أو عليها حجز/حجز مؤقت ساري).'
                : 'No vacant units right now (all units are leased or have an active reservation/hold).'}
            </p>
          ) : null}
          <SelectOptions
            name="prospectPartyId"
            label={ar ? 'المستأجر (من سجل العناوين)' : 'Tenant (address book)'}
            options={context.tenants?.length ? context.tenants : (context.parties ?? [])}
            locale={locale}
            required
          />
          <Input
            name="scheduledAt"
            label={ar ? 'موعد المعاينة' : 'Viewing time'}
            type="datetime-local"
            defaultValue={nextHour}
          />
          <Input
            name="expiresAt"
            label={ar ? 'انتهاء الحجز' : 'Reservation expiry'}
            type="datetime-local"
            defaultValue={tomorrow}
            required
          />
          <LocalizedCodeField
            name="channel"
            label={ar ? 'المصدر' : 'Channel'}
            locale={locale}
            defaultValue="ops"
            options={['ops', 'website', 'phone', 'email', 'walk_in', 'tenant_portal', 'owner_portal']}
          />
          <label className="field span-2">
            <span>{ar ? 'ملاحظات / مبالغ إضافية' : 'Notes / other amounts'}</span>
            <textarea className="textarea" name="notes" />
          </label>
          <p className="ops-hint">
            {ar
              ? 'بعد الحفظ يبقى الحجز «بانتظار المحاسب». يعتمد المحاسب الضمان من زر المتابعة في الجدول، ثم يُحوَّل لعقد من التأجير.'
              : 'After save the reservation stays “awaiting accountant”. Confirm the deposit from the row action, then convert under Leasing.'}
          </p>
        </>
      );
    case 'leasing':
      return (
        <>
          <SelectOptions
            name="reservationId"
            label={ar ? 'حجز مؤكد (إلزامي للمسار التشغيلي)' : 'Confirmed reservation (ops path)'}
            options={
              context.confirmedReservations?.length
                ? context.confirmedReservations
                : (context.reservations ?? [])
            }
            locale={locale}
            defaultValue={prefillReservationId}
          />
          <SelectOptions
            name="unitId"
            label={ar ? 'الوحدة' : 'Unit'}
            options={context.units ?? []}
            locale={locale}
            required
            defaultValue={prefillUnitId}
          />
          <SelectOptions
            name="ownerPartyId"
            label={ar ? 'المالك (سجل العناوين)' : 'Owner (address book)'}
            options={context.owners?.length ? context.owners : (context.parties ?? [])}
            locale={locale}
            required
          />
          <SelectOptions
            name="tenantPartyId"
            label={ar ? 'المستأجر (سجل العناوين)' : 'Tenant (address book)'}
            options={context.tenants?.length ? context.tenants : (context.parties ?? [])}
            locale={locale}
            required
            defaultValue={prefillTenantId}
          />
          <SelectOptions
            name="templateVersionId"
            label={ar ? 'قالب العقد' : 'Contract template'}
            options={leaseContractTemplateOptions(context.contractTemplates, locale)}
            locale={locale}
            required
          />
          <Input
            name="startsOn"
            label={ar ? 'تاريخ البداية' : 'Starts'}
            type="date"
            required
            defaultValue={today}
          />
          <Input
            name="endsOn"
            label={ar ? 'تاريخ النهاية' : 'Ends'}
            type="date"
            required
            defaultValue={inOneMonth}
          />
          <Input name="rent" label={ar ? 'الإيجار' : 'Rent'} type="number" min="0" required />
          <Input name="deposit" label={ar ? 'التأمين/الضمان' : 'Deposit'} type="number" min="0" />
          <Input
            name="graceDays"
            label={ar ? 'أيام السماح' : 'Grace days'}
            type="number"
            min="0"
            defaultValue="0"
            required
          />
          <Input
            name="graceAmount"
            label={ar ? 'مبلغ السماح/الغرامة' : 'Grace / late amount'}
            type="number"
            min="0"
          />
          <Input
            name="handoverOn"
            label={ar ? 'تاريخ تسليم الوحدة' : 'Unit handover date'}
            type="date"
            defaultValue={today}
          />
          <Input
            name="billingDay"
            label={ar ? 'يوم الفوترة' : 'Billing day'}
            type="number"
            min="1"
            defaultValue="1"
            required
          />
          <label className="field">
            <span>{ar ? 'سلسلة الاعتماد' : 'Approval chain'}</span>
            <select className="select" name="approvalChain" defaultValue="accountant">
              <option value="accountant">{ar ? 'محاسب فقط' : 'Accountant only'}</option>
              <option value="accountant_finance">
                {ar ? 'محاسب ← مدير مالي' : 'Accountant → Finance'}
              </option>
              <option value="accountant_finance_admin">
                {ar ? 'محاسب ← مالي ← إدارة' : 'Accountant → Finance → Admin'}
              </option>
            </select>
          </label>
          <Input
            name="cheque1Bank"
            label={ar ? 'شيك 1 — البنك' : 'Cheque 1 — bank'}
            placeholder={ar ? 'اختياري' : 'Optional'}
          />
          <Input name="cheque1Number" label={ar ? 'شيك 1 — الرقم' : 'Cheque 1 — number'} />
          <Input
            name="cheque1Amount"
            label={ar ? 'شيك 1 — المبلغ' : 'Cheque 1 — amount'}
            type="number"
            min="0"
          />
          <Input
            name="cheque1DueOn"
            label={ar ? 'شيك 1 — الاستحقاق' : 'Cheque 1 — due'}
            type="date"
          />
          <Input name="cheque2Bank" label={ar ? 'شيك 2 — البنك' : 'Cheque 2 — bank'} />
          <Input name="cheque2Number" label={ar ? 'شيك 2 — الرقم' : 'Cheque 2 — number'} />
          <Input
            name="cheque2Amount"
            label={ar ? 'شيك 2 — المبلغ' : 'Cheque 2 — amount'}
            type="number"
            min="0"
          />
          <Input
            name="cheque2DueOn"
            label={ar ? 'شيك 2 — الاستحقاق' : 'Cheque 2 — due'}
            type="date"
          />
          <CurrencySelect locale={locale} />
          <p className="ops-hint">
            {ar
              ? 'بعد الحفظ يكون العقد قيد الإجراء. يعتمد المحاسب الشيكات والمبالغ، ثم سلسلة الاعتماد، ثم الإرسال للتوقيع الإلكتروني، وأخيراً التفعيل ليصبح ساري المفعول.'
              : 'After save the lease stays in progress. Accounting accepts cheques, then the approval chain, then e-sign send, then activation to make it active.'}
          </p>
        </>
      );
    case 'sales':
      return (
        <>
          <SelectOptions
            name="propertyId"
            label={ar ? 'العقار' : 'Property'}
            options={context.properties ?? []}
            locale={locale}
            required
          />
          <SelectOptions
            name="unitId"
            label={ar ? 'الوحدة' : 'Unit'}
            options={context.units ?? []}
            locale={locale}
          />
          <SelectOptions
            name="sellerPartyId"
            label={ar ? 'البائع' : 'Seller'}
            options={context.parties ?? []}
            locale={locale}
            required
          />
          <SelectOptions
            name="buyerPartyId"
            label={ar ? 'المشتري المحتمل' : 'Buyer'}
            options={context.parties ?? []}
            locale={locale}
          />
          <Input
            name="askingPrice"
            label={ar ? 'السعر المطلوب' : 'Asking price'}
            type="number"
            min="0"
            required
          />
          <Input name="commission" label={ar ? 'العمولة' : 'Commission'} type="number" min="0" />
          <CurrencySelect locale={locale} />
          <Input
            name="expectedClosingOn"
            label={ar ? 'الإغلاق المتوقع' : 'Expected close'}
            type="date"
          />
        </>
      );
    case 'invoices':
      return (
        <>
          <SelectOptions
            name="leaseId"
            label={ar ? 'عقد الإيجار' : 'Lease'}
            options={context.leases ?? []}
            locale={locale}
            required
          />
          <Input
            name="description"
            label={ar ? 'بيان الفاتورة' : 'Invoice line'}
            required
            defaultValue={ar ? 'إيجار العقار' : 'Property rent'}
          />
          <Input name="amount" label={ar ? 'المبلغ' : 'Amount'} type="number" min="0" required />
          <CurrencySelect locale={locale} />
          <Input
            name="issuedOn"
            label={ar ? 'تاريخ الإصدار' : 'Issue date'}
            type="date"
            defaultValue={today}
            required
          />
          <Input
            name="dueOn"
            label={ar ? 'تاريخ الاستحقاق' : 'Due date'}
            type="date"
            defaultValue={inOneMonth}
            required
          />
          <Input
            name="taxRate"
            label={ar ? 'الضريبة %' : 'Tax %'}
            type="number"
            min="0"
            defaultValue="0"
          />
        </>
      );
    case 'payments':
      return (
        <>
          <SelectOptions
            name="invoiceId"
            label={ar ? 'الفاتورة' : 'Invoice'}
            options={context.invoices ?? []}
            locale={locale}
            required
          />
          <Input name="amount" label={ar ? 'المبلغ' : 'Amount'} type="number" min="0" required />
          <CurrencySelect locale={locale} />
          <label className="field">
            <span>{ar ? 'طريقة الدفع' : 'Payment method'}</span>
            <select className="select" name="method" defaultValue="bank_transfer">
              <option value="bank_transfer">{ar ? 'تحويل بنكي' : 'Bank transfer'}</option>
              <option value="card">{ar ? 'بطاقة' : 'Card'}</option>
              <option value="cash">{ar ? 'نقداً' : 'Cash'}</option>
              <option value="cheque">{ar ? 'شيك' : 'Cheque'}</option>
            </select>
          </label>
          <LocalizedCodeField
            name="provider"
            label={ar ? 'مزود الدفع' : 'Provider'}
            locale={locale}
            defaultValue="manual"
            required
            options={['manual', 'bank_transfer', 'cash', 'card', 'cheque', 'online']}
          />
          <Input
            name="providerReference"
            label={ar ? 'مرجع الدفع' : 'Provider reference'}
            required
          />
          <Input
            name="receivedAt"
            label={ar ? 'وقت الاستلام' : 'Received at'}
            type="datetime-local"
            required
          />
        </>
      );
    case 'accounting':
      return (
        <>
          <Input
            name="occurredOn"
            label={ar ? 'تاريخ القيد' : 'Journal date'}
            type="date"
            defaultValue={today}
            required
          />
          <Input name="description" label={ar ? 'بيان القيد' : 'Description'} required />
          <SelectOptions
            name="debitAccountId"
            label={ar ? 'الحساب المدين' : 'Debit account'}
            options={context.ledgerAccounts ?? []}
            locale={locale}
            required
          />
          <SelectOptions
            name="creditAccountId"
            label={ar ? 'الحساب الدائن' : 'Credit account'}
            options={context.ledgerAccounts ?? []}
            locale={locale}
            required
          />
          <Input name="amount" label={ar ? 'المبلغ' : 'Amount'} type="number" min="0" required />
          <CurrencySelect locale={locale} />
          <SelectOptions
            name="unitId"
            label={ar ? 'الوحدة المرتبطة (شاغرة)' : 'Linked vacant unit'}
            options={unitOptions}
            locale={locale}
            defaultValue={prefillUnitId}
          />
        </>
      );
    case 'expenses':
      return (
        <>
          <Input name="description" label={ar ? 'بيان المصروف' : 'Description'} required />
          <LocalizedCodeField
            name="category"
            label={ar ? 'الفئة' : 'Category'}
            locale={locale}
            defaultValue="operations"
            required
            options={['operations', 'maintenance', 'repairs', 'electricity', 'water', 'utilities', 'cleaning', 'security', 'insurance', 'taxes', 'management_fee', 'commission', 'salaries', 'marketing', 'legal', 'other']}
          />
          <Input name="amount" label={ar ? 'المبلغ' : 'Amount'} type="number" min="0" required />
          <Input name="tax" label={ar ? 'الضريبة' : 'Tax'} type="number" min="0" defaultValue="0" />
          <CurrencySelect locale={locale} />
          <Input
            name="issuedOn"
            label={ar ? 'تاريخ المصروف' : 'Expense date'}
            type="date"
            defaultValue={today}
            required
          />
          <SelectOptions
            name="propertyId"
            label={ar ? 'العقار' : 'Property'}
            options={context.properties ?? []}
            locale={locale}
          />
          <SelectOptions
            name="vendorId"
            label={ar ? 'المورد' : 'Vendor'}
            options={context.vendors ?? []}
            locale={locale}
          />
        </>
      );
    case 'maintenance':
      return (
        <>
          <SelectOptions
            name="unitId"
            label={ar ? 'الوحدة' : 'Unit'}
            options={context.units ?? []}
            locale={locale}
            required
            defaultValue={prefillUnitId}
          />
          <Input name="title" label={ar ? 'عنوان البلاغ' : 'Ticket title'} required />
          <label className="field">
            <span>{ar ? 'التصنيف' : 'Category'}</span>
            <select className="select" name="category" defaultValue="other">
              {['plumbing', 'electricity', 'hvac', 'appliance', 'structural', 'other'].map(
                (value) => (
                  <option key={value} value={value}>
                    {opsOptionLabel(value, locale)}
                  </option>
                ),
              )}
            </select>
          </label>
          <PrioritySelect locale={locale} />
          <label className="field span-2">
            <span>{ar ? 'وصف المشكلة' : 'Issue description'}</span>
            <textarea className="textarea" name="description" required />
          </label>
        </>
      );
    case 'work-orders':
      return (
        <>
          <SelectOptions
            name="ticketId"
            label={ar ? 'بلاغ الصيانة' : 'Maintenance ticket'}
            options={context.maintenanceTickets ?? []}
            locale={locale}
            required
          />
          <SelectOptions
            name="vendorId"
            label={ar ? 'المورد' : 'Vendor'}
            options={context.vendors ?? []}
            locale={locale}
          />
          <Input
            name="estimate"
            label={ar ? 'التكلفة التقديرية' : 'Estimate'}
            type="number"
            min="0"
          />
          <CurrencySelect locale={locale} />
          <Input
            name="scheduledAt"
            label={ar ? 'موعد التنفيذ' : 'Schedule'}
            type="datetime-local"
          />
          <label className="field span-2">
            <span>{ar ? 'نطاق العمل' : 'Scope of work'}</span>
            <textarea className="textarea" name="scope" required />
          </label>
        </>
      );
    case 'legal':
      return (
        <>
          <Input name="title" label={ar ? 'موضوع الملف' : 'Case subject'} required />
          <LocalizedCodeField
            name="caseType"
            label={ar ? 'نوع القضية' : 'Case type'}
            locale={locale}
            defaultValue="collection"
            required
            options={['collection', 'eviction', 'dispute', 'damage', 'contract', 'other']}
          />
          <SelectOptions
            name="unitId"
            label={ar ? 'الوحدة المرتبطة' : 'Related unit'}
            options={unitOptions}
            locale={locale}
            defaultValue={prefillUnitId}
          />
          <Input name="caseNumber" label={ar ? 'رقم القضية' : 'Case number'} />
          <Input name="court" label={ar ? 'المحكمة' : 'Court'} />
          <SelectOptions
            name="counterpartyId"
            label={ar ? 'الطرف المقابل' : 'Counterparty'}
            options={context.parties ?? []}
            locale={locale}
          />
          <SelectOptions
            name="lawyerPartyId"
            label={ar ? 'المحامي' : 'Lawyer'}
            options={context.parties ?? []}
            locale={locale}
          />
          <Input
            name="claimAmount"
            label={ar ? 'مبلغ المطالبة' : 'Claim amount'}
            type="number"
            min="0"
            defaultValue="0"
          />
          <CurrencySelect locale={locale} />
          <Input
            name="openedOn"
            label={ar ? 'تاريخ الفتح' : 'Opened on'}
            type="date"
            defaultValue={today}
            required
          />
          <Input
            name="nextHearingAt"
            label={ar ? 'الجلسة القادمة' : 'Next hearing'}
            type="datetime-local"
          />
          <label className="field span-2">
            <span>{ar ? 'التفاصيل' : 'Details'}</span>
            <textarea className="textarea" name="description" />
          </label>
        </>
      );
    case 'reports':
      return (
        <>
          <label className="field">
            <span>{ar ? 'نوع التقرير' : 'Report type'}</span>
            <select className="select" name="type" defaultValue="portfolio">
              {[
                'portfolio',
                'occupancy',
                'rent_roll',
                'income',
                'arrears',
                'maintenance',
                'sales_pipeline',
                'legal_cases',
                'task_performance',
                'requests',
                'trial_balance',
                'general_ledger',
                'expenses',
              ].map((value) => (
                <option key={value} value={value}>
                  {ar ? opsOptionLabel(value, locale) : value.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{ar ? 'الصيغة' : 'Format'}</span>
            <select className="select" name="format" defaultValue="xlsx">
              {['xlsx', 'pdf', 'csv'].map((format) => (
                <option key={format} value={format}>
                  {opsOptionLabel(format, locale)}
                </option>
              ))}
            </select>
          </label>
        </>
      );
    case 'team':
      return (
        <>
          <Input name="displayName" label={ar ? 'الاسم الكامل' : 'Full name'} required />
          <Input name="email" label={ar ? 'البريد الإلكتروني' : 'Email'} type="email" required />
          <label className="field span-2">
            <span>{ar ? 'الدور المفوض' : 'Delegated role'}</span>
            <select className="select" name="roleKey" defaultValue="property_manager" required>
              {[
                'organization_admin',
                'developer_admin',
                'property_manager',
                'finance_manager',
                'maintenance_agent',
                'auditor',
              ].map((role) => (
                <option key={role} value={role}>
                  {ar ? opsValueLabel(role, locale) : role.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          </label>
          <p className="notice notice--info span-2">
            {ar
              ? 'سيُنشأ حساب موحد ويرسل رابط تفعيل أحادي الاستخدام. يخضع العدد لحد الباقة.'
              : 'A unified account and one-time activation link will be created. Plan limits apply.'}
          </p>
        </>
      );
    case 'api-keys':
      return (
        <>
          <p className="notice notice--info span-2">
            {ar
              ? 'هذا المفتاح تصدره منصة العقارات ليقرأه شريك مثل Hisaby. رمز استقبال المدفوعات في Hisaby يُنشأ من داخل Hisaby ثم يُلصق لاحقاً في إعدادات الربط هنا.'
              : 'This key is issued by the property platform for a partner such as Hisaby to read data. Hisaby inbound tokens are created inside Hisaby and pasted into link settings later.'}
          </p>
          <Input
            name="name"
            label={ar ? 'اسم المفتاح' : 'Key name'}
            placeholder={ar ? 'مثال: Hisaby — قراءة مالية' : 'e.g. Hisaby — finance read'}
            required
          />
          <Input
            name="expiresAt"
            label={ar ? 'تاريخ ووقت الانتهاء' : 'Expiry date & time'}
            type="datetime-local"
            defaultValue={new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 16)}
            required
          />
          <fieldset className="field span-2">
            <legend>
              {ar ? 'الصلاحيات المحدودة (قراءة في الغالب)' : 'Limited scopes (mostly read)'}
            </legend>
            <div className="form-actions" style={{ marginBottom: '0.75rem' }}>
              <button
                type="button"
                className="button button--quiet button--sm"
                onClick={(event) => {
                  const form = event.currentTarget.form;
                  if (!form) return;
                  const boxes = form.querySelectorAll<HTMLInputElement>('input[name="scopes"]');
                  for (const box of boxes) {
                    box.checked = (HISABY_READ_SCOPES as readonly string[]).includes(box.value);
                  }
                }}
              >
                {ar
                  ? 'تعبئة صلاحيات حسابي الكاملة (عقارات، عناوين، فواتير، مدفوعات وارد/صادر، حسابات، تواريخ)'
                  : 'Fill full Hisaby read scopes (properties, addresses, invoices, in/out payments, accounts, dates)'}
              </button>
            </div>
            <div className="permission-grid">
              {API_KEY_SCOPE_OPTIONS.map((scope) => (
                <label className="checkbox-row" key={scope.value}>
                  <input name="scopes" type="checkbox" value={scope.value} />
                  <span>
                    <strong>{ar ? scope.ar : scope.en}</strong>
                    <small dir="ltr"> {scope.value}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <Input
            name="totpCode"
            label={ar ? 'رمز التحقق الثنائي TOTP (إن كان مفعّلاً)' : 'TOTP code (when enabled)'}
            inputMode="numeric"
            autoComplete="one-time-code"
          />
        </>
      );
    default:
      return null;
  }
}

const creatable = new Set<OperationsSection>([
  'contacts',
  'requests',
  'bookings',
  'leasing',
  'sales',
  'invoices',
  'payments',
  'accounting',
  'expenses',
  'maintenance',
  'work-orders',
  'tasks',
  'legal',
  'reports',
  'team',
  'api-keys',
]);

function creationRequest(section: OperationsSection, form: FormData) {
  const currency = (text(form.get('currency')) || 'OMR') as CurrencyCode;
  const amount = (name: string) => toMinorUnits(text(form.get(name)) || '0', currency);
  switch (section) {
    case 'contacts': {
      const type = text(form.get('partyType')) as 'person' | 'company';
      const civilId = text(form.get('civilId'));
      const registration = text(form.get('commercialRegistration'));
      return {
        path: '/v1/parties',
        body: {
          type,
          displayName: text(form.get('displayName')),
          email: optional(text(form.get('email'))),
          phone: optional(text(form.get('phone'))),
          roles: [text(form.get('partyRole'))],
          address: {
            countryCode: 'OM',
            governorate: text(form.get('governorate')),
            wilayat: text(form.get('wilayat')),
            city: text(form.get('city')),
            area: optional(text(form.get('area'))),
            street: optional(text(form.get('street'))),
            buildingNumber: optional(text(form.get('buildingNumber'))),
            primary: true,
          },
          identityDocuments: [
            ...(civilId
              ? [{ documentType: 'civil_id' as const, number: civilId, issuingCountryCode: 'OM' }]
              : []),
            ...(registration
              ? [
                  {
                    documentType: 'commercial_registration' as const,
                    number: registration,
                    issuingCountryCode: 'OM',
                  },
                ]
              : []),
          ],
        },
      };
    }
    case 'requests':
      return {
        path: '/v1/operations/requests',
        body: {
          subject: text(form.get('subject')),
          type: text(form.get('type')),
          priority: text(form.get('priority')),
          description: optional(text(form.get('description'))),
          propertyId: optional(text(form.get('propertyId'))),
          unitId: optional(text(form.get('unitId'))),
          dueAt: toIsoDateTime(text(form.get('dueAt'))),
        },
      };
    case 'tasks':
      return {
        path: '/v1/operations/tasks',
        body: {
          title: text(form.get('title')),
          category: text(form.get('category')),
          priority: text(form.get('priority')),
          description: optional(text(form.get('description'))),
          assignedToUserId: optional(text(form.get('assignedToUserId'))),
          propertyId: optional(text(form.get('propertyId'))),
          unitId: optional(text(form.get('unitId'))),
          dueAt: toIsoDateTime(text(form.get('dueAt'))),
        },
      };
    case 'bookings':
      if (text(form.get('bookingKind')) === 'hold')
        return {
          path: '/v1/leasing/holds',
          body: {
            unitId: text(form.get('unitId')),
            prospectPartyId: text(form.get('prospectPartyId')),
            expiresAt: toIsoDateTime(text(form.get('expiresAt'))),
            note: optional(text(form.get('notes'))),
          },
        };
      if (text(form.get('bookingKind')) === 'reservation')
        return {
          path: '/v1/leasing/reservations',
          body: {
            unitId: text(form.get('unitId')),
            tenantPartyId: text(form.get('prospectPartyId')),
            expiresAt: toIsoDateTime(text(form.get('expiresAt'))),
          },
        };
      return {
        path: '/v1/operations/viewings',
        body: {
          unitId: text(form.get('unitId')),
          prospectPartyId: text(form.get('prospectPartyId')),
          channel: text(form.get('channel')),
          scheduledAt: toIsoDateTime(text(form.get('scheduledAt'))),
          notes: optional(text(form.get('notes'))),
        },
      };
    case 'leasing':
      return {
        path: '/v1/leasing/leases',
        body: {
          unitId: text(form.get('unitId')),
          ownerPartyId: text(form.get('ownerPartyId')),
          tenantPartyId: text(form.get('tenantPartyId')),
          templateVersionId: text(form.get('templateVersionId')),
          startsOn: text(form.get('startsOn')),
          endsOn: text(form.get('endsOn')),
          rent: { amountMinor: amount('rent'), currency },
          ...(text(form.get('deposit'))
            ? { deposit: { amountMinor: amount('deposit'), currency } }
            : {}),
          billingDay: Number(text(form.get('billingDay'))),
          graceDays: Number(text(form.get('graceDays')) || '0'),
          ...(text(form.get('graceAmount'))
            ? { graceAmount: { amountMinor: amount('graceAmount'), currency } }
            : {}),
          ...(text(form.get('handoverOn')) ? { handoverOn: text(form.get('handoverOn')) } : {}),
          approvalChain: text(form.get('approvalChain')) || 'accountant',
          cheques: [1, 2]
            .map((index) => {
              const bankName = text(form.get(`cheque${index}Bank`));
              const chequeNumber = text(form.get(`cheque${index}Number`));
              const chequeAmount = text(form.get(`cheque${index}Amount`));
              const dueOn = text(form.get(`cheque${index}DueOn`));
              if (!bankName || !chequeNumber || !chequeAmount || !dueOn) return null;
              return {
                bankName,
                chequeNumber,
                amount: { amountMinor: amount(`cheque${index}Amount`), currency },
                dueOn,
              };
            })
            .filter(Boolean),
          ...(text(form.get('reservationId'))
            ? { reservationId: text(form.get('reservationId')) }
            : {}),
        },
      };
    case 'sales':
      return {
        path: '/v1/operations/sales',
        body: {
          propertyId: text(form.get('propertyId')),
          unitId: optional(text(form.get('unitId'))),
          sellerPartyId: text(form.get('sellerPartyId')),
          buyerPartyId: optional(text(form.get('buyerPartyId'))),
          askingPriceMinor: amount('askingPrice'),
          commissionMinor: amount('commission'),
          currency,
          expectedClosingOn: optional(text(form.get('expectedClosingOn'))),
        },
      };
    case 'invoices':
      return {
        path: '/v1/finance/invoices',
        body: {
          leaseId: text(form.get('leaseId')),
          issuedOn: text(form.get('issuedOn')),
          dueOn: text(form.get('dueOn')),
          lines: [
            {
              description: text(form.get('description')),
              quantity: '1',
              unitAmount: { amountMinor: amount('amount'), currency },
              taxRateBasisPoints: Math.round(Number(text(form.get('taxRate')) || '0') * 100),
            },
          ],
        },
      };
    case 'payments':
      return {
        path: '/v1/finance/payments',
        body: {
          invoiceId: text(form.get('invoiceId')),
          amount: { amountMinor: amount('amount'), currency },
          provider: text(form.get('provider')),
          providerReference: text(form.get('providerReference')),
          receivedAt: toIsoDateTime(text(form.get('receivedAt'))),
          method: text(form.get('method')),
        },
      };
    case 'accounting': {
      const value = amount('amount');
      const unitId = optional(text(form.get('unitId')));
      return {
        path: '/v1/accounting/journals',
        body: {
          occurredOn: text(form.get('occurredOn')),
          description: text(form.get('description')),
          lines: [
            {
              accountId: text(form.get('debitAccountId')),
              debitMinor: value,
              creditMinor: '0',
              currency,
              ...(unitId ? { unitId } : {}),
            },
            {
              accountId: text(form.get('creditAccountId')),
              debitMinor: '0',
              creditMinor: value,
              currency,
              ...(unitId ? { unitId } : {}),
            },
          ],
        },
      };
    }
    case 'expenses':
      return {
        path: '/v1/accounting/expenses',
        body: {
          description: text(form.get('description')),
          category: text(form.get('category')),
          amountMinor: amount('amount'),
          taxMinor: amount('tax'),
          currency,
          issuedOn: text(form.get('issuedOn')),
          propertyId: optional(text(form.get('propertyId'))),
          vendorId: optional(text(form.get('vendorId'))),
        },
      };
    case 'maintenance':
      return {
        path: '/v1/maintenance',
        body: {
          unitId: text(form.get('unitId')),
          title: text(form.get('title')),
          description: text(form.get('description')),
          category: text(form.get('category')),
          priority: text(form.get('priority')),
        },
      };
    case 'work-orders':
      return {
        path: '/v1/operations/work-orders',
        body: {
          ticketId: text(form.get('ticketId')),
          vendorId: optional(text(form.get('vendorId'))),
          scope: text(form.get('scope')),
          estimateMinor: amount('estimate'),
          currency,
          scheduledAt: toIsoDateTime(text(form.get('scheduledAt'))),
        },
      };
    case 'legal':
      return {
        path: '/v1/operations/legal-cases',
        body: {
          title: text(form.get('title')),
          caseType: text(form.get('caseType')),
          caseNumber: optional(text(form.get('caseNumber'))),
          court: optional(text(form.get('court'))),
          counterpartyId: optional(text(form.get('counterpartyId'))),
          lawyerPartyId: optional(text(form.get('lawyerPartyId'))),
          unitId: optional(text(form.get('unitId'))),
          claimAmountMinor: amount('claimAmount'),
          currency,
          openedOn: text(form.get('openedOn')),
          nextHearingAt: toIsoDateTime(text(form.get('nextHearingAt'))),
          description: optional(text(form.get('description'))),
        },
      };
    case 'reports':
      return {
        path: '/v1/reports',
        body: {
          type: text(form.get('type')),
          format: text(form.get('format')),
          filters: {},
        },
      };
    case 'team':
      return {
        path: '/v1/organizations/current/representatives',
        body: {
          displayName: text(form.get('displayName')),
          email: text(form.get('email')),
          roleKey: text(form.get('roleKey')),
        },
      };
    case 'api-keys':
      return {
        path: '/v1/auth/api-keys',
        body: {
          name: text(form.get('name')),
          scopes: form
            .getAll('scopes')
            .filter((scope): scope is string => typeof scope === 'string'),
          expiresAt: toIsoDateTime(text(form.get('expiresAt'))),
          totpCode: optional(text(form.get('totpCode'))),
        },
      };
    default:
      throw new Error('create_not_supported');
  }
}

function nextAction(section: OperationsSection, row: DataRow) {
  const status = safeString(row.status);
  const id = safeString(row.id);
  if (!id) return null;
  const statusProgression: Partial<Record<OperationsSection, Record<string, string>>> = {
    requests: {
      draft: 'pending',
      pending: 'approved',
      approved: 'in_progress',
      in_progress: 'completed',
    },
    tasks: {
      draft: 'pending',
      pending: 'approved',
      approved: 'in_progress',
      in_progress: 'completed',
    },
    sales: {
      lead: 'qualified',
      qualified: 'viewing',
      viewing: 'offer',
      offer: 'negotiation',
      negotiation: 'reserved',
      reserved: 'contracting',
      contracting: 'closed_won',
    },
    expenses: {
      draft: 'pending',
      approved: 'in_progress',
      in_progress: 'completed',
    },
    maintenance: {
      open: 'assigned',
      assigned: 'in_progress',
      in_progress: 'resolved',
      resolved: 'closed',
    },
    'work-orders': {
      draft: 'quoted',
      quoted: 'awaiting_approval',
      approved: 'scheduled',
      scheduled: 'in_progress',
      in_progress: 'completed',
      completed: 'verified',
    },
    legal: {
      assessment: 'notice',
      notice: 'filed',
      filed: 'hearing',
      hearing: 'judgment',
      judgment: 'enforcement',
      enforcement: 'settled',
      settled: 'closed',
    },
  };
  const next = statusProgression[section]?.[status];
  if (next) {
    const endpoint: Partial<Record<OperationsSection, string>> = {
      requests: `/v1/operations/requests/${id}`,
      tasks: `/v1/operations/tasks/${id}`,
      sales: `/v1/operations/sales/${id}`,
      expenses: `/v1/accounting/expenses/${id}`,
      maintenance: `/v1/maintenance/${id}`,
      'work-orders': `/v1/operations/work-orders/${id}`,
      legal: `/v1/operations/legal-cases/${id}`,
    };
    return { path: endpoint[section]!, method: 'PATCH', body: { status: next }, next };
  }
  if (section === 'accounting' && status === 'draft')
    return { path: `/v1/accounting/journals/${id}/post`, method: 'POST', body: {}, next: 'posted' };
  if (
    section === 'contracts' &&
    status === 'draft' &&
    safeString(row.approvalStatus) === 'approved'
  )
    return { path: `/v1/leasing/contracts/${id}/send`, method: 'POST', body: {}, next: 'sent' };
  if (section === 'approvals' && status === 'pending')
    return {
      path: `/v1/operations/approvals/${id}`,
      method: 'PATCH',
      body: { decision: 'approved' },
      next: 'approved',
    };
  if (section === 'bookings') {
    const kind = safeString(row.recordKind);
    if (kind === 'reservation' && status === 'pending')
      return {
        path: `/v1/leasing/reservations/${id}`,
        method: 'PATCH',
        body: {
          status: 'confirmed',
          note: 'Accountant confirmed security deposit receipt',
        },
        next: 'confirmed',
      };
    if (kind === 'viewing' && status === 'requested')
      return {
        path: `/v1/operations/viewings/${id}`,
        method: 'PATCH',
        body: { status: 'scheduled' },
        next: 'scheduled',
      };
  }
  if (section === 'leasing' && status === 'draft')
    return {
      path: `/v1/leasing/leases/${id}`,
      method: 'PATCH',
      body: { action: 'activate' },
      next: 'active',
    };
  if (section === 'leasing' && status === 'active')
    return {
      path: `/v1/leasing/leases/${id}`,
      method: 'PATCH',
      body: { action: 'end' },
      next: 'ended',
    };
  return null;
}

export function OperationsConsole({
  portal,
  section,
  locale,
  records: loadedRecords,
  summary,
  secondary,
  context,
  apiOnline = true,
  nestConfigured = true,
  recordsEmpty = false,
  apiUnauthorized = false,
  dataFromDb = false,
  active = true,
  loading = false,
  loadError = false,
  beforeList = null,
  listOverride = null,
  allowCreate = true,
}: {
  portal: PortalRole;
  section: OperationsSection;
  locale: 'ar' | 'en';
  records: DataRow[];
  summary: DataRow;
  secondary: DataRow[];
  context: OperationsContext;
  apiOnline?: boolean;
  nestConfigured?: boolean;
  recordsEmpty?: boolean;
  apiUnauthorized?: boolean;
  dataFromDb?: boolean;
  active?: boolean;
  loading?: boolean;
  loadError?: boolean;
  /** Section panel shown under the page header, above the metrics and the list. */
  beforeList?: ReactNode;
  /** Replaces the metrics, purpose tabs and generic list with a section-specific list. */
  listOverride?: ReactNode;
  /** False hides the section's create button for viewers who may only read or follow up. */
  allowCreate?: boolean;
}) {
  const router = useRouter();
  const softSearch = useSoftPortalSearch();
  const ar = locale === 'ar';
  const today = useMemo(() => muscatToday(), []);
  const softPathname = useSoftPortalPathname();
  const onContractsList = section === 'contracts' && softPathname === `/${portal}/contracts`;
  const contractKind: ContractCategory | null = useMemo(() => {
    if (!onContractsList) return null;
    const kind = new URLSearchParams(softSearch).get('kind');
    return isContractCategory(kind) ? kind : null;
  }, [softSearch, onContractsList]);
  // Merged nav: only while this contracts list is visible — never when a keep-alive
  // contracts pane is hidden after soft-nav to leasing/sales/etc.
  // Wait until we know the kind from the live query string so we do not bounce
  // ?kind=purchase away before soft-search has synced.
  useEffect(() => {
    if (!active || !onContractsList) return;
    if (contractKind === 'purchase') return;
    // Soft search still catching up after pushState — do not redirect yet.
    if (!softSearch && typeof window !== 'undefined') {
      const liveKind = new URLSearchParams(window.location.search).get('kind');
      if (liveKind === 'purchase') return;
    }
    const hub = opsHubPathForContractCategory(contractKind);
    replaceSoftPortalUrl(`/${portal}${hub}`);
  }, [active, onContractsList, contractKind, portal, softSearch]);
  const definition = useMemo(
    () =>
      contractsDefinition(
        definitions[section],
        onContractsList && contractKind === 'purchase' ? 'purchase' : null,
      ),
    [section, onContractsList, contractKind],
  );
  // Contracts / leasing: same four owner-facing states (ساري / منتهي / ملغي / معلق).
  const records = useMemo((): DataRow[] => {
    if (section === 'leasing') {
      return loadedRecords.map((row) => ({
        ...row,
        property: leasingRowProperty(row, ar),
        unit: leasingRowUnit(row, ar),
        owner: safeString(row.ownerName),
        tenant: safeString(row.tenantName),
        state: leaseOwnerLifecycleState({
          leaseStatus: safeString(row.status),
          endsOn: safeString(row.endsOn),
          today,
          sourceType: safeString(row.sourceType) || null,
          contractStatus: safeString(row.contractStatus) || null,
          linkedBookingStatus: safeString(row.linkedBookingStatus) || null,
        }),
      }));
    }
    if (section !== 'contracts') return loadedRecords;
    return loadedRecords
      .map((row) => ({
        ...row,
        category: rowContractCategory(row.category, row.term),
        state: contractState({
          status: safeString(row.status),
          endsOn: safeString(row.endsOn),
          linkedStatus: safeString(row.linkedStatus),
          today,
        }),
      }))
      .filter((row) => !contractKind || row.category === contractKind);
  }, [loadedRecords, section, contractKind, today, ar]);
  const manageMode =
    section === 'properties' && new URLSearchParams(softSearch).get('mode') === 'manage';
  const showActionColumn = section !== 'properties' || manageMode;
  const refreshWorkspace = () => {
    invalidateOpsCache(portal, section);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bhd-r-ops-refresh', { detail: { portal, section } }));
    }
    router.refresh();
  };
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [contractFilter, setContractFilter] = useState(EMPTY_CONTRACT_FILTER);
  const contractFilterActive = Object.values(contractFilter).some(Boolean);
  const [columnFilter, setColumnFilter] = useState<OpsColumnTableFilter>(() =>
    emptyOpsColumnFilter(''),
  );
  const [columnOpenFilter, setColumnOpenFilter] = useState<string | null>(null);
  const columnsFilterActive = opsColumnFilterActive(columnFilter);
  const [leasingIntroCollapsed, setLeasingIntroCollapsed] = useState(false);
  const [opsNoticesOpen, setOpsNoticesOpen] = useState(false);
  const [leasingReportOpen, setLeasingReportOpen] = useState(false);
  const [propertyReportOpen, setPropertyReportOpen] = useState(false);
  const [listReportOpen, setListReportOpen] = useState(false);
  const [leasingReportBusy, setLeasingReportBusy] = useState(false);
  useEffect(() => {
    if (section === 'leasing') setLeasingIntroCollapsed(readLeasingIntroCollapsed());
    setOpsNoticesOpen(false);
  }, [section]);
  useEffect(() => {
    const defaultSort =
      section === 'bookings'
        ? ''
        : (definition.columns.find((column) => column.format === 'date')?.key ??
          definition.columns.find((column) => opsColumnFilterKind(column.format) !== 'none')?.key ??
          '');
    setColumnFilter(emptyOpsColumnFilter(defaultSort));
    setColumnOpenFilter(null);
    setQuery('');
    setStatusFilter('');
    if (section === 'contracts') setContractFilter(EMPTY_CONTRACT_FILTER);
  }, [section, contractKind, definition.columns]);
  const [archiveMode, setArchiveMode] = useState(false);
  const [archiveRecords, setArchiveRecords] = useState<DataRow[] | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiKeySecret, setApiKeySecret] = useState<string | null>(null);
  const [apiKeyCopied, setApiKeyCopied] = useState(false);
  const [revokeKeyRow, setRevokeKeyRow] = useState<DataRow | null>(null);
  const [revokeTotp, setRevokeTotp] = useState('');
  const [hisabyLink, setHisabyLink] = useState<{
    linked: boolean;
    status: string;
    eventsUrl: string | null;
    hisabyCompanyId: string | null;
    lastSyncAt: string | null;
    lastSyncStatus: string | null;
    lastSyncError: string | null;
    exportPath: string;
  } | null>(null);
  const [hisabyLinkNotice, setHisabyLinkNotice] = useState<string | null>(null);
  const [prefillUnitId, setPrefillUnitId] = useState('');
  const [prefillReservationId, setPrefillReservationId] = useState('');
  const [prefillTenantId, setPrefillTenantId] = useState('');
  const [propertyFilter, setPropertyFilter] = useState('');
  const [bookingPurposeTab, setBookingPurposeTab] = useState<BookingPurposeTab>('all');
  const [propertyOfferingFilter, setPropertyOfferingFilter] = useState<PropertyOfferingFilter>(
    () => {
      const offering = new URLSearchParams(softSearch).get('offering');
      return offering === 'rent' || offering === 'sale' || offering === 'stay' ? offering : 'all';
    },
  );

  useEffect(() => {
    if (section !== 'properties') return;
    const offering = new URLSearchParams(softSearch).get('offering');
    const next: PropertyOfferingFilter =
      offering === 'rent' || offering === 'sale' || offering === 'stay' ? offering : 'all';
    setPropertyOfferingFilter(next);
  }, [softSearch, section]);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [hideApiBanner, setHideApiBanner] = useState(false);
  const [expandedProperties, setExpandedProperties] = useState<Set<string>>(() => new Set());
  const [accountingDetail, setAccountingDetail] = useState<DataRow | null>(null);
  const [financeDetailSection, setFinanceDetailSection] =
    useState<FinanceDetailSection>('accounting');
  const [financePrintDoc, setFinancePrintDoc] = useState<AccountingPrintDoc | null>(null);
  const [accountingJournalLines, setAccountingJournalLines] = useState<DataRow[]>([]);
  const [accountingDetailBusy, setAccountingDetailBusy] = useState(false);
  const showOpsDiagnostics = portal === 'platform';

  useEffect(() => {
    if (!active || section !== 'api-keys') return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/v1/integrations/hisaby/connection', {
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
        });
        if (!response.ok) return;
        const payload = (await response.json()) as {
          linked: boolean;
          status: string;
          eventsUrl: string | null;
          hisabyCompanyId: string | null;
          lastSyncAt: string | null;
          lastSyncStatus: string | null;
          lastSyncError: string | null;
          exportPath: string;
        };
        if (!cancelled) setHisabyLink(payload);
      } catch {
        /* Nest cold / offline — keep form usable */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, section]);

  useEffect(() => {
    if (!active) return;
    const params = new URLSearchParams(softSearch);
    const unitId = params.get('unitId') ?? '';
    const reservationId = params.get('reservationId') ?? '';
    const tenantId = params.get('tenantId') ?? '';
    const propertyId = params.get('propertyId') ?? '';
    setPrefillUnitId(unitId);
    setPrefillReservationId(reservationId);
    setPrefillTenantId(tenantId);
    // Portfolio lists every property — ?propertyId= is for bookings/leasing filters only.
    setPropertyFilter(section === 'properties' ? '' : propertyId);
    const tabRaw = params.get('tab');
    if (
      section === 'bookings' &&
      (tabRaw === 'all' ||
        tabRaw === 'daily' ||
        tabRaw === 'monthly' ||
        tabRaw === 'yearly' ||
        tabRaw === 'sale')
    ) {
      setBookingPurposeTab(tabRaw);
    }
    if (reservationId && !tenantId) {
      const match = (context.confirmedReservations ?? context.reservations ?? []).find(
        (row) => row.id === reservationId,
      );
      if (match?.tenantPartyId) setPrefillTenantId(match.tenantPartyId);
      if (match?.unitId && !unitId) setPrefillUnitId(match.unitId);
    }
    // Convert from a confirmed booking → open the same full contract page as bookings.
    if (section === 'leasing' && params.get('create') === '1' && reservationId) {
      router.push(`/${portal}/bookings/${encodeURIComponent(reservationId)}`);
      return;
    }
    if (params.get('create') === '1') setShowCreate(true);
  }, [
    active,
    softSearch,
    section,
    portal,
    router,
    context.confirmedReservations,
    context.reservations,
  ]);

  const vacantUnits = context.vacantUnits ?? [];
  const pendingDeposits = context.pendingDepositReservations ?? [];
  const cancelRequestedLeases = context.cancelRequestedLeases ?? [];
  const clearancePendingLeases = context.clearancePendingLeases ?? [];
  const renewalDocsReviewLeases = context.renewalDocsReviewLeases ?? [];
  const renewalPendingLeases = context.renewalPendingLeases ?? [];
  const chequeMatchReturnLeases = context.chequeMatchReturnLeases ?? [];
  const transactionDrafts = context.transactionDrafts ?? [];
  const leasingDrafts = transactionDrafts.filter((row) => row.kind === 'renewal' || !row.kind);
  const bookingDrafts = transactionDrafts.filter((row) => row.kind === 'booking');
  const vacancyFollowUps = context.vacancyFollowUps;
  const vacancyFollowUpTotal = vacancyFollowUps
    ? vacancyFollowUps.tasks +
      vacancyFollowUps.maintenance +
      vacancyFollowUps.legal +
      vacancyFollowUps.expenses
    : 0;
  const sourceRecords = section === 'properties' && archiveMode ? (archiveRecords ?? []) : records;
  const propertyReportRecords = useMemo(() => {
    if (section !== 'properties') return [] as DataRow[];
    const ownerByProperty = new Map<string, string>();
    for (const unit of context.vacantUnits ?? []) {
      if (unit.propertyId && unit.ownerName) ownerByProperty.set(unit.propertyId, unit.ownerName);
    }
    return sourceRecords
      .filter((row) => {
        const status = safeString(row.status);
        if (archiveMode) {
          if (status !== 'archived') return false;
        } else if (status === 'archived') {
          return false;
        }
        return rowMatchesOfferingFilter(row.channels, propertyOfferingFilter);
      })
      .map((row) => {
        const ownerName = safeString(row.ownerName) || ownerByProperty.get(safeString(row.id)) || '';
        return ownerName ? { ...row, ownerName } : row;
      });
  }, [section, sourceRecords, archiveMode, propertyOfferingFilter, context.vacantUnits]);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const unitIdsForProperty = propertyFilter
      ? new Set(
          [...(context.units ?? []), ...(context.vacantUnits ?? [])]
            .filter((unit) => unit.propertyId === propertyFilter)
            .map((unit) => unit.id),
        )
      : null;
    return sourceRecords.filter((row) => {
      if (section === 'bookings' && !matchesBookingPurposeTab(row, bookingPurposeTab)) {
        return false;
      }
      const status = safeString(
        section === 'contracts' || section === 'leasing' ? row.state : row.status,
      );
      if (section === 'properties') {
        if (archiveMode) {
          if (status !== 'archived') return false;
        } else if (statusFilter) {
          if (status !== statusFilter) return false;
          if (status === 'archived') return false;
        } else if (status === 'archived') {
          return false;
        }
        if (!rowMatchesOfferingFilter(row.channels, propertyOfferingFilter)) {
          return false;
        }
      } else if (statusFilter && status !== statusFilter) {
        return false;
      }
      if (propertyFilter && section !== 'properties') {
        const rowPropertyId = safeString(row.propertyId);
        const rowUnitId = safeString(row.unitId);
        const matchesProperty =
          rowPropertyId === propertyFilter ||
          (rowUnitId && unitIdsForProperty?.has(rowUnitId)) ||
          JSON.stringify(row).includes(propertyFilter);
        if (!matchesProperty) return false;
      }
      if (section === 'contracts' && !matchesContractFilter(row, contractFilter)) {
        return false;
      }
      if (
        !matchesOpsColumnFilter(row, columnFilter, definition.columns, (item, key) => {
          const column = definition.columns.find((entry) => entry.key === key);
          const raw = column ? scalar(item, column) : item[key];
          if (
            column &&
            ar &&
            !opsSelectValues(columnFilter.select[key]).length &&
            columnFilter.text[key]?.trim() &&
            typeof raw === 'string'
          ) {
            const localized =
              column.format === 'status'
                ? column.key === 'priority'
                  ? opsValueLabel(raw, locale)
                  : opsStatusLabel(raw, locale, definition.flow)
                : opsLocalizedCell(column.key, column.format, raw, locale);
            if (localized) return `${raw} ${localized}`;
          }
          return raw;
        })
      ) {
        return false;
      }
      if (!normalized) return true;
      if (JSON.stringify(row).toLocaleLowerCase().includes(normalized)) return true;
      if (!ar) return false;
      return definition.columns.some((column) => {
        const raw = scalar(row, column);
        if (typeof raw !== 'string') return false;
        const localized =
          column.format === 'status'
            ? column.key === 'priority'
              ? opsValueLabel(raw, locale)
              : opsStatusLabel(raw, locale, definition.flow)
            : opsLocalizedCell(column.key, column.format, raw, locale);
        return Boolean(localized?.toLocaleLowerCase().includes(normalized));
      });
    });
  }, [
    query,
    sourceRecords,
    statusFilter,
    contractFilter,
    columnFilter,
    definition.columns,
    propertyFilter,
    propertyOfferingFilter,
    context.units,
    context.vacantUnits,
    section,
    archiveMode,
    bookingPurposeTab,
    ar,
    locale,
    definition.flow,
  ]);

  const dailyStayItems = useMemo(() => {
    if (section !== 'bookings' || bookingPurposeTab !== 'daily') return [] as OpsStayBooking[];
    return filtered
      .map((row) => opsRowToStayBooking(row))
      .filter((item): item is OpsStayBooking => Boolean(item));
  }, [section, bookingPurposeTab, filtered]);

  const isDailyBookings = section === 'bookings' && bookingPurposeTab === 'daily';
  const leasingNoticeCount =
    cancelRequestedLeases.length +
    clearancePendingLeases.length +
    renewalDocsReviewLeases.length +
    chequeMatchReturnLeases.length +
    renewalPendingLeases.length +
    leasingDrafts.length;
  const bookingNoticeCount =
    (!isDailyBookings ? pendingDeposits.length : 0) + bookingDrafts.length;
  const opsNoticeCount =
    section === 'leasing' ? leasingNoticeCount : section === 'bookings' ? bookingNoticeCount : 0;
  const bookingApprovalCount =
    section === 'bookings'
      ? records.filter((row) => {
          if (bookingNeedsApproval(safeString(row.status), safeString(row.recordKind))) {
            return true;
          }
          if (safeString(row.recordKind) !== 'stay_booking') return false;
          const pending = row.pendingReschedule;
          return (
            pending &&
            typeof pending === 'object' &&
            (pending as { status?: unknown }).status === 'awaiting_owner'
          );
        }).length
      : 0;

  useEffect(() => {
    if (!opsNoticeCount) setOpsNoticesOpen(false);
  }, [opsNoticeCount]);

  function setBookingTab(tab: BookingPurposeTab) {
    setBookingPurposeTab(tab);
    if (tab === 'daily') {
      setQuery('');
      setStatusFilter('');
    }
    const params = new URLSearchParams(softSearch);
    if (tab === 'all') params.delete('tab');
    else params.set('tab', tab);
    const qs = params.toString();
    router.replace(`/${locale}/${portal}/bookings${qs ? `?${qs}` : ''}`, { scroll: false });
  }
  const contractGroups = useMemo(() => {
    if (section !== 'contracts') return [] as Array<{ root: DataRow; attachments: DataRow[] }>;
    const keyed = filtered.map((row) => ({
      row,
      id: safeString(row.id),
      parentContractId: safeString(row.parentContractId) || null,
      createdAt: safeString(row.createdAt),
    }));
    return groupContractRowsByParent(keyed).map(({ root, attachments }) => ({
      root: root.row,
      attachments: attachments.map((item) => item.row),
    }));
  }, [section, filtered]);

  const contractAttachmentsById = useMemo(() => {
    const map = new Map<string, DataRow[]>();
    for (const group of contractGroups) {
      map.set(safeString(group.root.id), group.attachments);
    }
    return map;
  }, [contractGroups]);

  const columnValueOf = (row: Record<string, unknown>, key: string) => {
    const column = definition.columns.find((entry) => entry.key === key);
    return column ? scalar(row, column) : row[key];
  };
  const columnFormatOf = (key: string) =>
    definition.columns.find((entry) => entry.key === key)?.format;

  const tableRows = useMemo(() => {
    const sorted = columnFilter.sortKey
      ? sortOpsColumnRows(filtered, columnFilter, locale, columnValueOf, columnFormatOf)
      : filtered;
    if (section === 'bookings') {
      if (columnFilter.sortKey) return sorted;
      return [...filtered].sort((a, b) =>
        compareBookingPriority(bookingSortKey(a), bookingSortKey(b)),
      );
    }
    if (section === 'contracts') {
      const roots = contractGroups.map((group) => group.root);
      return columnFilter.sortKey
        ? sortOpsColumnRows(roots, columnFilter, locale, columnValueOf, columnFormatOf)
        : roots;
    }
    if (section !== 'properties') return sorted;
    const rows: DataRow[] = [];
    for (const row of sorted) {
      rows.push(row);
      const childUnits = Array.isArray(row.childUnits) ? (row.childUnits as DataRow[]) : [];
      if (
        safeString(row.kind) === 'multi_unit' &&
        childUnits.length &&
        expandedProperties.has(safeString(row.id))
      ) {
        rows.push(...childUnits);
      }
    }
    return rows;
  }, [
    expandedProperties,
    filtered,
    section,
    contractGroups,
    columnFilter,
    definition.columns,
    locale,
  ]);
  const openCount = records.filter((row) => {
    const status = safeString(
      section === 'contracts' || section === 'leasing' ? row.state : row.status,
    );
    return ![
      'completed',
      'closed',
      'closed_won',
      'paid',
      'posted',
      'ready',
      'verified',
      'signed',
      'ended',
      'cancelled',
      'rejected',
    ].includes(status);
  }).length;
  const completedCount = Math.max(0, records.length - openCount);
  const amountTotals = new Map<string, bigint>();
  if (definition.moneyKey) {
    for (const row of records) {
      const nested = Array.isArray(row.amounts) ? row.amounts : [row];
      for (const candidate of nested) {
        if (!candidate || typeof candidate !== 'object') continue;
        const item = candidate as DataRow;
        const currency = safeString(item.currency);
        const amount = safeString(item[definition.moneyKey]);
        if (!currency || !/^-?\d+$/.test(amount)) continue;
        amountTotals.set(currency, (amountTotals.get(currency) ?? 0n) + BigInt(amount));
      }
    }
  }

  function closeCreate() {
    setApiKeySecret(null);
    setApiKeyCopied(false);
    setShowCreate(false);
  }

  async function submitCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const request = creationRequest(section, new FormData(event.currentTarget));
      const result = await browserMutation<{ key?: string }>(request.path, {
        method: 'POST',
        body: JSON.stringify(request.body),
      });
      if (section === 'api-keys' && result.key) {
        setApiKeySecret(result.key);
        refreshWorkspace();
        return;
      }
      setShowCreate(false);
      refreshWorkspace();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  async function advance(row: DataRow) {
    const action = nextAction(section, row);
    if (!action) return;
    setBusy(true);
    setError(null);
    setSuccessNotice(null);
    try {
      await browserMutation(action.path, {
        method: action.method,
        body: JSON.stringify(action.body),
      });
      if (
        section === 'bookings' &&
        safeString(row.recordKind) === 'reservation' &&
        action.next === 'confirmed'
      ) {
        setSuccessNotice(
          ar
            ? 'تم تأكيد العربون وترحيل القيد المحاسبي (إن وُجد مبلغ ضمان). يمكنك الآن تحويل الحجز لعقد قيد الإجراء.'
            : 'Deposit confirmed and ledger journal posted (when deposit amount exists). You can convert the reservation to an in-progress lease.',
        );
      }
      refreshWorkspace();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  async function leaseLifecycle(
    row: DataRow,
    action:
      | 'activate'
      | 'end'
      | 'terminate'
      | 'request_cancellation'
      | 'approve_cancellation'
      | 'clear_cancellation'
      | 'confirm_renewal'
      | 'waive_renewal_gate',
  ) {
    const id = safeString(row.id);
    if (!id) return;
    let body: Record<string, string> = { action };
    if (action === 'request_cancellation') {
      const proposed =
        window.prompt(
          ar ? 'تاريخ الإلغاء المقترح (YYYY-MM-DD)' : 'Proposed cancel date (YYYY-MM-DD)',
          safeString(row.endsOn) || undefined,
        ) ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(proposed)) {
        setError(ar ? 'تاريخ غير صالح' : 'Invalid date');
        return;
      }
      body = { action, proposedEndsOn: proposed, source: 'admin' };
    }
    if (action === 'approve_cancellation') {
      const effective =
        window.prompt(
          ar ? 'تاريخ الإلغاء المعتمد (YYYY-MM-DD)' : 'Approved cancel date (YYYY-MM-DD)',
          safeString(row.cancellationProposedOn) || safeString(row.endsOn) || undefined,
        ) ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(effective)) {
        setError(ar ? 'تاريخ غير صالح' : 'Invalid date');
        return;
      }
      body = { action, effectiveOn: effective };
    }
    if (
      action === 'clear_cancellation' ||
      action === 'confirm_renewal' ||
      action === 'waive_renewal_gate'
    ) {
      const noteRequired =
        action === 'clear_cancellation' && Number(safeString(row.depositMinor) || '0') > 0;
      const note =
        window.prompt(
          noteRequired
            ? ar
              ? 'ملاحظة المحاسب إلزامية: تأكيد تصفية التأمين/المطالبات'
              : 'Required: confirm deposit/claims settlement'
            : ar
              ? 'ملاحظة المحاسب / المدير (اختياري)'
              : 'Accountant/manager note (optional)',
        ) ?? '';
      if (noteRequired && !note.trim()) {
        setError(
          ar
            ? 'يلزم تأكيد المحاسب لتصفية التأمين قبل الإلغاء'
            : 'Deposit settlement note required before clearance',
        );
        return;
      }
      if (note) body = { ...body, note };
    }
    setBusy(true);
    setError(null);
    try {
      await browserMutation(`/v1/leasing/leases/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      refreshWorkspace();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  async function decideApproval(row: DataRow, decision: 'approved' | 'rejected') {
    const id = safeString(row.id);
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      await browserMutation(`/v1/operations/approvals/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      refreshWorkspace();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  async function revokeApiKey(row: DataRow, totpCode: string) {
    const id = safeString(row.id);
    if (!id) return;
    setBusy(true);
    setError(null);
    try {
      await browserMutation(`/v1/auth/api-keys/${encodeURIComponent(id)}/revoke`, {
        method: 'PATCH',
        body: JSON.stringify({ ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}) }),
      });
      setRevokeKeyRow(null);
      setRevokeTotp('');
      refreshWorkspace();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  async function saveHisabyLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    setHisabyLinkNotice(null);
    try {
      const result = await browserMutation<{
        linked: boolean;
        status: string;
        eventsUrl: string | null;
        hisabyCompanyId: string | null;
        lastSyncAt: string | null;
        lastSyncStatus: string | null;
        lastSyncError: string | null;
        exportPath: string;
      }>('/v1/integrations/hisaby/connection', {
        method: 'PUT',
        body: JSON.stringify({
          eventsUrl: text(form.get('eventsUrl')),
          inboundToken: text(form.get('inboundToken')),
          ...(text(form.get('hisabyCompanyId'))
            ? { hisabyCompanyId: text(form.get('hisabyCompanyId')) }
            : {}),
          status: text(form.get('status')) === 'paused' ? 'paused' : 'active',
        }),
      });
      setHisabyLink(result);
      setHisabyLinkNotice(
        ar
          ? 'تم حفظ ربط Hisaby. الدفع التلقائي إلى https://hisaby.bhd-om.com/api/integrations/bhd-r/events مفعّل.'
          : 'Hisaby link saved. Automatic push to https://hisaby.bhd-om.com/api/integrations/bhd-r/events is on.',
      );
      event.currentTarget.reset();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  async function testHisabyLink() {
    setBusy(true);
    setError(null);
    setHisabyLinkNotice(null);
    try {
      await browserMutation('/v1/integrations/hisaby/connection/test', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setHisabyLinkNotice(ar ? 'اختبار الاتصال نجح.' : 'Connection test succeeded.');
      const response = await fetch('/v1/integrations/hisaby/connection', {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      if (response.ok) {
        setHisabyLink(
          (await response.json()) as {
            linked: boolean;
            status: string;
            eventsUrl: string | null;
            hisabyCompanyId: string | null;
            lastSyncAt: string | null;
            lastSyncStatus: string | null;
            lastSyncError: string | null;
            exportPath: string;
          },
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  function ledgerAccountLabel(accountId: string): string {
    const hit = (context.ledgerAccounts ?? []).find((item) => item.id === accountId);
    if (!hit) return accountId;
    return (ar ? hit.nameAr : hit.nameEn) ?? hit.name ?? hit.code ?? accountId;
  }

  function closeFinanceDetail() {
    setAccountingDetail(null);
    setAccountingJournalLines([]);
    setFinancePrintDoc(null);
    setFinanceDetailSection('accounting');
  }

  async function openFinanceDetail(targetSection: FinanceDetailSection, row: DataRow) {
    setError(null);
    setFinanceDetailSection(targetSection);
    setAccountingDetail(row);
    setAccountingJournalLines([]);
    setFinancePrintDoc(null);
    const id = safeString(row.id);
    if (!id) return;
    setAccountingDetailBusy(true);
    try {
      const printResponse = await fetch(
        `/api/owner/ops/finance-print?section=${encodeURIComponent(targetSection)}&id=${encodeURIComponent(id)}&locale=${encodeURIComponent(locale)}`,
        {
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
          cache: 'no-store',
          signal: AbortSignal.timeout(25_000),
        },
      );
      if (printResponse.ok) {
        const payload = (await printResponse.json()) as { doc?: AccountingPrintDoc };
        if (payload.doc) setFinancePrintDoc(payload.doc);
      }

      if (targetSection === 'accounting') {
        const kind = safeString(row.recordKind);
        if (
          kind !== 'stay_payment' &&
          kind !== 'deposit_retained' &&
          kind !== 'reservation_deposit'
        ) {
          const response = await fetch(
            browserApiPath(`/v1/accounting/journals/${encodeURIComponent(id)}`),
            {
              credentials: 'same-origin',
              headers: { accept: 'application/json' },
              cache: 'no-store',
              signal: AbortSignal.timeout(20_000),
            },
          );
          if (response.ok) {
            const payload = (await response.json()) as DataRow & { lines?: DataRow[] };
            setAccountingDetail({ ...row, ...payload });
            setAccountingJournalLines(Array.isArray(payload.lines) ? payload.lines : []);
          }
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setAccountingDetailBusy(false);
    }
  }

  function printFinanceDetail() {
    if (!accountingDetail) return;
    const id = safeString(accountingDetail.id);
    if (!id) return;
    const href = opsFinancePrintPath(locale, financeDetailSection, id);
    const popup = window.open(href, '_blank', 'noopener,noreferrer');
    if (!popup) {
      setError(ar ? 'اسمح بالنوافذ المنبثقة للطباعة' : 'Allow pop-ups to print');
    }
  }

  function exportAccountingCsv() {
    const header = [
      ar ? 'المرجع' : 'reference',
      ar ? 'التاريخ' : 'date',
      ar ? 'البيان' : 'description',
      ar ? 'وارد_مدين' : 'debit_in',
      ar ? 'صادر_دائن' : 'credit_out',
      ar ? 'العملة' : 'currency',
      ar ? 'الحالة' : 'status',
      ar ? 'النوع' : 'kind',
    ];
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const rows = filtered.map((row) => {
      const kind = accountingKindLabel(safeString(row.recordKind), ar);
      return [
        safeString(row.reference),
        safeString(row.occurredOn) || safeString(row.createdAt).slice(0, 10),
        opsLocalizedText(safeString(row.description) || safeString(row.memo), locale),
        safeString(row.debitMinor) || safeString(row.amountMinor) || '0',
        safeString(row.creditMinor) || '0',
        ar ? opsValueLabel(safeString(row.currency) || 'OMR', locale) : safeString(row.currency) || 'OMR',
        ar && row.status ? opsStatusLabel(safeString(row.status), locale, definition.flow) : safeString(row.status),
        kind,
      ].map((cell) => escape(cell));
    });
    const csv = `\uFEFF${[header.map(escape).join(','), ...rows.map((line) => line.join(','))].join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `bhd-r-accounting-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  function printAccountingStatement() {
    const currency = 'OMR';
    const bodyRows = filtered
      .map((row) => {
        const cur = safeString(row.currency) || currency;
        return `<tr>
<td>${safeString(row.reference) || '—'}</td>
<td>${safeString(row.occurredOn) || safeString(row.createdAt).slice(0, 10) || '—'}</td>
<td>${opsLocalizedText(safeString(row.description) || safeString(row.memo), locale) || '—'}</td>
<td dir="ltr">${formatMoney(safeString(row.debitMinor) || safeString(row.amountMinor) || '0', cur, locale)}</td>
<td dir="ltr">${formatMoney(safeString(row.creditMinor) || '0', cur, locale)}</td>
<td>${row.status ? (ar ? opsStatusLabel(safeString(row.status), locale, definition.flow) : safeString(row.status)) : '—'}</td>
<td>${accountingKindLabel(safeString(row.recordKind), ar)}</td>
</tr>`;
      })
      .join('');
    const html = `<!DOCTYPE html><html lang="${locale}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"/><title>${ar ? 'كشف محاسبي تشغيلي' : 'Operational accounting statement'}</title>
<style>body{font-family:Tahoma,Arial,sans-serif;padding:20px}h1{font-size:1.2rem}table{width:100%;border-collapse:collapse;margin-top:1rem}th,td{border:1px solid #bbb;padding:.35rem .5rem;font-size:.85rem;text-align:start}th{background:#eee}.note{margin-top:1rem;color:#555;font-size:.85rem}</style></head><body>
<h1>BHD R · ${ar ? 'كشف حركات محاسبية (تشغيلي)' : 'Operational accounting statement'}</h1>
<p>${ar ? 'عدد السجلات' : 'Rows'}: ${filtered.length} · ${new Date().toLocaleString(locale === 'ar' ? 'ar-OM' : 'en-GB')}</p>
<table><thead><tr>
<th>${ar ? 'المرجع' : 'Ref'}</th><th>${ar ? 'التاريخ' : 'Date'}</th><th>${ar ? 'البيان' : 'Description'}</th>
<th>${ar ? 'وارد' : 'In'}</th><th>${ar ? 'صادر' : 'Out'}</th><th>${ar ? 'الحالة' : 'Status'}</th><th>${ar ? 'النوع' : 'Kind'}</th>
</tr></thead><tbody>${bodyRows || `<tr><td colspan="7">${ar ? 'لا بيانات' : 'No data'}</td></tr>`}</tbody></table>
<p class="note">${ar ? 'هذا كشف تشغيلي من برنامج العقارات. الميزان والأستاذ التفصيلي والضريبة في Hisaby (حسابي).' : 'Operational statement from the property app. Trial balance, full GL and tax live in Hisaby.'}</p>
<script>window.onload=()=>{window.print();}</script></body></html>`;
    const popup = window.open('', '_blank', 'noopener,noreferrer,width=1000,height=800');
    if (!popup) {
      setError(ar ? 'اسمح بالنوافذ المنبثقة لطباعة الكشف' : 'Allow pop-ups to print the statement');
      return;
    }
    popup.document.write(html);
    popup.document.close();
  }

  async function updateMemberAccess(row: DataRow, status: 'active' | 'inactive') {
    const userId = safeString(row.userId);
    const roleKey = safeString(row.roleKey);
    if (!userId || !roleKey) return;
    if (
      status === 'inactive' &&
      !window.confirm(
        ar
          ? 'سيتم إلغاء جلسات هذا المستخدم فوراً. هل تريد المتابعة؟'
          : 'This user’s sessions will be revoked immediately. Continue?',
      )
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await browserMutation(`/v1/organizations/current/members/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ roleKey, status }),
      });
      refreshWorkspace();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  async function downloadReport(id: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/v1/reports/${encodeURIComponent(id)}/download`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      });
      if (!response.ok) throw new Error(ar ? 'ملف التقرير غير متاح بعد' : 'Report is not ready');
      const payload = (await response.json()) as { downloadUrl: string };
      window.location.assign(payload.downloadUrl);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'download_failed');
    } finally {
      setBusy(false);
    }
  }

  async function downloadFinanceDocument(kind: 'invoice' | 'receipt', id: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/v1/finance/${kind === 'invoice' ? 'invoices' : 'receipts'}/${encodeURIComponent(id)}/document`,
        { credentials: 'same-origin', headers: { accept: 'application/json' } },
      );
      if (!response.ok)
        throw new Error(ar ? 'المستند غير جاهز بعد' : 'The document is not ready yet');
      const payload = (await response.json()) as { url: string };
      const target = new URL(payload.url);
      if (
        target.protocol !== 'https:' &&
        !(target.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(target.hostname))
      )
        throw new Error(ar ? 'رابط مستند غير آمن' : 'Unsafe document URL');
      window.location.assign(target.href);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'download_failed');
    } finally {
      setBusy(false);
    }
  }

  const canCreate =
    allowCreate && creatable.has(section) && !(portal === 'tenant' && section !== 'requests');
  const emptyTitle =
    contractKind && !records.length
      ? ar
        ? `لا توجد ${CONTRACT_CATEGORY_LABELS[contractKind].ar} بعد`
        : `No ${CONTRACT_CATEGORY_LABELS[contractKind].en.toLowerCase()} yet`
      : ar
        ? 'لا توجد سجلات مطابقة'
        : 'No matching records';
  const execChrome = portal === 'owner' || portal === 'tenant';
  return (
    <div
      className={`ops-workspace ops-workspace--${section}${execChrome ? ' ops-workspace--exec' : ''}`}
    >
      <header
        className={
          section === 'leasing' && leasingIntroCollapsed
            ? 'ops-header ops-header--leasing-collapsed'
            : 'ops-header'
        }
      >
        <div>
          {section === 'leasing' && leasingIntroCollapsed ? null : (
            <span className="ops-kicker">
              {portal === 'tenant'
                ? ar
                  ? 'بوابة المستأجر'
                  : 'Tenant portal'
                : ar
                  ? 'بوابة المالك'
                  : 'Owner portal'}{' '}
              · {ar ? definition.titleAr : definition.titleEn}
            </span>
          )}
          {manageMode ? (
            <>
              <h1>{ar ? 'إدارة العقارات' : 'Manage properties'}</h1>
              <p>
                {ar
                  ? 'اختر العقار أو الوحدة التي تريد إدارتها.'
                  : 'Choose the property or unit you want to manage.'}
              </p>
            </>
          ) : section === 'leasing' && leasingIntroCollapsed ? null : (
            <>
              <h1>{ar ? definition.titleAr : definition.titleEn}</h1>
              <p>{ar ? definition.introAr : definition.introEn}</p>
            </>
          )}
          {(section === 'leasing' && !leasingIntroCollapsed) || section === 'contracts' ? (
            <ul
              className="ops-expiry-legend"
              aria-label={ar ? 'دليل ألوان الحالة حسب المدة المتبقية' : 'Status colour by days left'}
            >
              <li className="ops-expiry-legend__item ops-expiry-legend__item--ok">
                <span />
                {ar ? 'أكثر من 90 يوماً' : 'Over 90 days'}
              </li>
              <li className="ops-expiry-legend__item ops-expiry-legend__item--d90">
                <span />
                {ar ? 'أقل من 90 يوماً' : 'Under 90 days'}
              </li>
              <li className="ops-expiry-legend__item ops-expiry-legend__item--d60">
                <span />
                {ar ? 'أقل من 60 يوماً' : 'Under 60 days'}
              </li>
              <li className="ops-expiry-legend__item ops-expiry-legend__item--d30">
                <span />
                {ar ? 'أقل من 30 يوماً' : 'Under 30 days'}
              </li>
            </ul>
          ) : null}
          {section === 'api-keys' ? (
            <div className="notice notice--info api-keys-guide" role="note">
              <p>
                <strong>
                  {ar ? 'ربط Hisaby (المحاسبة المفصّلة)' : 'Hisaby (detailed accounting) link'}
                </strong>
              </p>
              <ol>
                <li>
                  {ar
                    ? 'من Hisaby (/bhd-r) أنشئ رمز التكامل الوارد. الصقه أدناه مع https://hisaby.bhd-om.com/api/integrations/bhd-r/events'
                    : 'In Hisaby (/bhd-r) create the inbound token. Paste it below with https://hisaby.bhd-om.com/api/integrations/bhd-r/events'}
                </li>
                <li>
                  {ar
                    ? 'بعد الحفظ، تدفع BHD-R تلقائياً أحداث الفواتير/المدفوعات/الإقامة إلى Hisaby دون تدخل بشري.'
                    : 'After save, BHD-R automatically pushes invoice/payment/stay events to Hisaby with no manual steps.'}
                </li>
                <li>
                  {ar
                    ? 'مفتاح القراءة من هذه الصفحة اختياري لسحب لقطة كاملة عبر GET /v1/integrations/hisaby/export.'
                    : 'A read key from this page is optional for full pull via GET /v1/integrations/hisaby/export.'}
                </li>
                <li>
                  {ar ? (
                    <>
                      الدخول اليومي عبر SSO:{' '}
                      <a href="https://hisaby.bhd-om.com" target="_blank" rel="noreferrer">
                        hisaby.bhd-om.com
                      </a>
                    </>
                  ) : (
                    <>
                      Daily access via SSO:{' '}
                      <a href="https://hisaby.bhd-om.com" target="_blank" rel="noreferrer">
                        hisaby.bhd-om.com
                      </a>
                    </>
                  )}
                </li>
              </ol>
              {hisabyLink ? (
                <p>
                  {ar ? 'حالة الربط:' : 'Link status:'}{' '}
                  <strong dir="ltr">
                    {hisabyLink.linked ? 'active' : hisabyLink.status}
                    {hisabyLink.lastSyncStatus ? ` · last sync ${hisabyLink.lastSyncStatus}` : ''}
                  </strong>
                  {hisabyLink.lastSyncError ? (
                    <>
                      <br />
                      <span className="notice notice--warn">{hisabyLink.lastSyncError}</span>
                    </>
                  ) : null}
                </p>
              ) : null}
              {hisabyLinkNotice ? (
                <p className="notice notice--success">{hisabyLinkNotice}</p>
              ) : null}
              <form className="ops-form hisaby-link-form" onSubmit={saveHisabyLink}>
                <label className="field">
                  <span>
                    {ar
                      ? 'رابط استقبال الأحداث (HTTPS على hisaby.bhd-om.com)'
                      : 'Events URL (HTTPS on hisaby.bhd-om.com)'}
                  </span>
                  <input
                    className="input"
                    name="eventsUrl"
                    type="url"
                    required
                    placeholder="https://hisaby.bhd-om.com/api/integrations/bhd-r/events"
                    defaultValue={hisabyLink?.eventsUrl ?? ''}
                  />
                </label>
                <label className="field">
                  <span>
                    {ar ? 'رمز التكامل الوارد من Hisaby' : 'Hisaby inbound integration token'}
                  </span>
                  <input
                    className="input"
                    name="inboundToken"
                    type="password"
                    required
                    minLength={16}
                    autoComplete="off"
                    placeholder={ar ? 'يُلصق مرة واحدة من Hisaby' : 'Paste once from Hisaby'}
                  />
                </label>
                <label className="field">
                  <span>{ar ? 'معرّف شركة Hisaby (اختياري)' : 'Hisaby company id (optional)'}</span>
                  <input
                    className="input"
                    name="hisabyCompanyId"
                    defaultValue={hisabyLink?.hisabyCompanyId ?? ''}
                  />
                </label>
                <label className="field">
                  <span>{ar ? 'حالة المزامنة' : 'Sync status'}</span>
                  <select
                    className="select"
                    name="status"
                    defaultValue={hisabyLink?.status === 'paused' ? 'paused' : 'active'}
                  >
                    <option value="active">
                      {ar ? 'نشط — مزامنة تلقائية' : 'Active — auto sync'}
                    </option>
                    <option value="paused">{ar ? 'متوقف مؤقتاً' : 'Paused'}</option>
                  </select>
                </label>
                <div className="form-actions">
                  <button type="submit" className="button button--primary" disabled={busy}>
                    {ar ? 'حفظ الربط التلقائي' : 'Save auto-sync link'}
                  </button>
                  <button
                    type="button"
                    className="button button--quiet"
                    disabled={busy || !hisabyLink?.linked}
                    onClick={() => void testHisabyLink()}
                  >
                    {ar ? 'اختبار الاتصال' : 'Test connection'}
                  </button>
                </div>
              </form>
            </div>
          ) : null}
          {propertyFilter ? (
            <p className="notice">
              {ar ? 'معروض فقط ما يخص هذا العقار.' : 'Showing records for this property only.'}{' '}
              <Link href={`/${portal}/${section}`} prefetch scroll={false}>
                {ar ? 'إظهار الكل' : 'Show all'}
              </Link>
            </p>
          ) : null}
        </div>
        <div className="ops-header__actions">
          {opsNoticeCount ? (
            <button
              type="button"
              className="ops-notice-bell"
              aria-haspopup="dialog"
              aria-expanded={opsNoticesOpen}
              aria-label={
                ar
                  ? `ملاحظات تحتاج إجراء (${opsNoticeCount})`
                  : `Notes that need action (${opsNoticeCount})`
              }
              onClick={() => setOpsNoticesOpen(true)}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M12 3a6 6 0 0 0-6 6v2.3L4.4 14.1A1 1 0 0 0 5.2 16h13.6a1 1 0 0 0 .8-1.9L18 11.3V9a6 6 0 0 0-6-6Zm0 18a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 21Z"
                />
              </svg>
              <span>{ar ? 'ملاحظات' : 'Notes'}</span>
              <strong>{opsNoticeCount}</strong>
            </button>
          ) : null}
          {section === 'leasing' ? (
            <button
              type="button"
              className="button button--quiet"
              aria-expanded={!leasingIntroCollapsed}
              onClick={() => {
                const next = !leasingIntroCollapsed;
                setLeasingIntroCollapsed(next);
                writeLeasingIntroCollapsed(next);
              }}
            >
              {leasingIntroCollapsed ? (ar ? 'توسيع' : 'Expand') : ar ? 'طي' : 'Collapse'}
            </button>
          ) : null}
          {section === 'leasing' && leasingIntroCollapsed ? (
            canCreate ? (
              <button
                className="button button--primary"
                type="button"
                onClick={() => {
                  setApiKeySecret(null);
                  setApiKeyCopied(false);
                  setShowCreate(true);
                }}
              >
                ＋ {ar ? definition.createAr : definition.createEn}
              </button>
            ) : null
          ) : (
            <>
              {section === 'properties' ? (
                <>
                  <button
                    type="button"
                    className={`button ${archiveMode ? 'button--primary' : 'button--quiet'}`}
                    disabled={archiveBusy}
                    onClick={() => {
                      if (archiveMode) {
                        setArchiveMode(false);
                        setStatusFilter('');
                        return;
                      }
                      setArchiveBusy(true);
                      void (async () => {
                        try {
                          const path =
                            portal === 'developer'
                              ? '/v1/developer/projects?view=archive'
                              : '/v1/owner/properties?view=archive';
                          const response = await fetch(browserApiPath(path), {
                            credentials: 'same-origin',
                            headers: { accept: 'application/json' },
                            cache: 'no-store',
                            signal: AbortSignal.timeout(20_000),
                          });
                          if (!response.ok) throw new Error('archive_load_failed');
                          const payload = (await response.json()) as
                            DataRow[] | { items?: DataRow[] };
                          const rows = Array.isArray(payload)
                            ? payload
                            : Array.isArray(payload.items)
                              ? payload.items
                              : [];
                          setArchiveRecords(rows);
                          setArchiveMode(true);
                          setStatusFilter('archived');
                        } catch {
                          setError(
                            ar
                              ? 'تعذر تحميل الأرشيف — تحقق من Nest ثم أعد المحاولة.'
                              : 'Could not load archive — check Nest and retry.',
                          );
                        } finally {
                          setArchiveBusy(false);
                        }
                      })();
                    }}
                  >
                    {archiveMode
                      ? ar
                        ? 'العقارات النشطة'
                        : 'Active properties'
                      : ar
                        ? 'الأرشيف'
                        : 'Archive'}
                  </button>
                  <button
                    type="button"
                    className="button button--quiet"
                    disabled={!propertyReportRecords.length}
                    onClick={() => setPropertyReportOpen(true)}
                  >
                    {ar ? 'تقارير / طباعة' : 'Reports / print'}
                  </button>
                  {!archiveMode ? (
                    <Link
                      className="button button--primary"
                      href={`/${portal}/properties/new`}
                      prefetch
                    >
                      ＋ {ar ? definition.createAr : definition.createEn}
                    </Link>
                  ) : null}
                </>
              ) : null}
              {section === 'accounting' && !context.ledgerAccounts?.length ? (
                <button
                  className="button button--quiet"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void browserMutation('/v1/accounting/accounts/bootstrap', {
                      method: 'POST',
                      body: '{}',
                    }).then(() => refreshWorkspace())
                  }
                >
                  {ar ? 'تهيئة دليل الحسابات' : 'Initialize chart of accounts'}
                </button>
              ) : null}
              {canCreate && !(section === 'bookings' && bookingPurposeTab === 'daily') ? (
                <button
                  className="button button--primary"
                  type="button"
                  onClick={() => {
                    setApiKeySecret(null);
                    setApiKeyCopied(false);
                    setShowCreate(true);
                  }}
                >
                  ＋ {ar ? definition.createAr : definition.createEn}
                </button>
              ) : null}
            </>
          )}
        </div>
      </header>

      {!hideApiBanner && (!nestConfigured || !apiOnline) && !(dataFromDb && !recordsEmpty) ? (
        <div className="ops-api-banner" role="status">
          <button
            type="button"
            className="ops-api-banner__dismiss"
            aria-label={ar ? 'إخفاء' : 'Dismiss'}
            onClick={() => setHideApiBanner(true)}
          >
            ×
          </button>
          <strong>
            {showOpsDiagnostics
              ? !nestConfigured
                ? ar
                  ? 'Nest API غير مضبوط على Vercel'
                  : 'Nest API is not configured on Vercel'
                : ar
                  ? 'تعذّر الوصول إلى Nest API'
                  : 'Nest API is unreachable'
              : ar
                ? 'بعض الإجراءات غير متاحة مؤقتاً'
                : 'Some actions are temporarily unavailable'}
          </strong>
          <p>
            {showOpsDiagnostics
              ? !nestConfigured
                ? ar
                  ? 'Nest غير منشور بعد. انشر apps/api على Render (render.yaml) ثم أضف على Vercel: API_INTERNAL_ORIGIN و API_ORIGIN = رابط Nest HTTPS (ليس localhost). الدليل: docs/implementation/NEST-API-HOSTING.md و VERCEL-MANUAL-AR.md'
                  : 'Nest is not hosted yet. Deploy apps/api on Render (render.yaml), then set Vercel API_INTERNAL_ORIGIN and API_ORIGIN to that HTTPS URL (never localhost). See docs/implementation/NEST-API-HOSTING.md'
                : ar
                  ? 'الرابط مضبوط على Vercel لكن خادم Nest على Render لا يستجيب الآن (غالباً الخدمة نائمة أو فشل النشر). من لوحة Render افتح الخدمة → Logs، ثم Manual Deploy لآخر commit ناجح، وانتظر حتى تصبح Live.'
                  : 'Vercel has API_INTERNAL_ORIGIN set, but Nest on Render is not responding (sleeping or failed deploy). In Render open the service → Logs, Manual Deploy the latest good commit, wait until Live.'
              : dataFromDb
                ? ar
                  ? 'يمكنك تصفح السجلات. للحفظ أو إضافة عقار جديد سجّل خروجاً ثم ادخلاً مجدداً من الهاتف أو الكمبيوتر.'
                  : 'You can browse records. To save or add a property, sign out and sign in again on phone or desktop.'
                : ar
                  ? 'الخدمة الخلفية غير جاهزة مؤقتاً. إن استمرت الحالة جرّب بعد لحظات دون إعادة تسجيل الدخول.'
                  : 'The backend is temporarily unavailable. If this persists, wait a moment — you usually do not need to sign in again.'}
          </p>
          {showOpsDiagnostics && nestConfigured ? <NestReconnectButton locale={locale} /> : null}
          {recordsEmpty ? (
            <p className="ops-api-banner__note">
              {ar
                ? 'لا سجلات معروضة حالياً لهذا القسم.'
                : 'No records shown for this section right now.'}
            </p>
          ) : dataFromDb && showOpsDiagnostics ? (
            <p className="ops-api-banner__note">
              {ar
                ? 'تُعرض السجلات من قاعدة البيانات مباشرة (قراءة). الحفظ والإجراءات تحتاج Nest على Render Live.'
                : 'Records are shown from the database (read-only path). Saves and actions need Nest Live on Render.'}
            </p>
          ) : null}
        </div>
      ) : null}

      {loading && !listOverride ? (
        <div className="ops-api-banner" role="status">
          <strong>{ar ? 'جاري تحميل السجلات…' : 'Loading records…'}</strong>
          <p>
            {ar
              ? 'نُحضّر المحفظة من قاعدة البيانات. لن تُعرض رسالة «لا توجد سجلات» قبل انتهاء التحميل.'
              : 'Fetching the portfolio from the database. The empty state will not appear until loading finishes.'}
          </p>
        </div>
      ) : null}

      {loadError && !loading && !listOverride ? (
        <div className="ops-api-banner" role="alert">
          <strong>{ar ? 'تعذّر تحميل السجلات' : 'Could not load records'}</strong>
          <p>
            {ar
              ? 'انتهت مهلة الاتصال أو الخدمة غير جاهزة. اضغط إعادة المحاولة — هذه ليست محفظة فارغة.'
              : 'The request timed out or the service is unavailable. Tap retry — this is not an empty portfolio.'}
          </p>
          <button type="button" className="button button--primary" onClick={refreshWorkspace}>
            {ar ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      ) : null}

      {!hideApiBanner && apiUnauthorized && !dataFromDb ? (
        <div className="ops-api-banner ops-api-banner--soft" role="status">
          <button
            type="button"
            className="ops-api-banner__dismiss"
            aria-label={ar ? 'إخفاء' : 'Dismiss'}
            onClick={() => setHideApiBanner(true)}
          >
            ×
          </button>
          <strong>
            {ar ? 'أعد تسجيل الدخول لإكمال بعض الإجراءات' : 'Sign in again to finish some actions'}
          </strong>
          <p>
            {ar
              ? 'التصفح متاح من قاعدة البيانات. إن احتجت إجراءً لا يعمل: اخرج ثم ادخل من جديد.'
              : 'Browsing works from the database. If an action fails: sign out and sign in again.'}
          </p>
          {recordsEmpty ? (
            <p className="ops-api-banner__note">
              {ar
                ? 'لا سجلات معروضة حالياً لهذا القسم — غالباً بسبب انتهاء الجلسة.'
                : 'No records shown for this section — usually because the session expired.'}
            </p>
          ) : null}
        </div>
      ) : null}

      {successNotice ? (
        <div className="notice notice--success" role="status">
          {successNotice}
        </div>
      ) : null}

      {bookingApprovalCount ? (
        <div className="ops-approval-banner" role="status">
          <strong>{bookingApprovalCount}</strong>
          <span>
            {ar
              ? 'معاملة بانتظار الاعتماد — تظهر أولاً في القائمة.'
              : bookingApprovalCount === 1
                ? 'item awaits approval — listed first.'
                : 'items await approval — listed first.'}
          </span>
        </div>
      ) : null}

      {opsNoticesOpen && opsNoticeCount ? (
        <ModalPortal onClose={() => setOpsNoticesOpen(false)}>
          <div
            className="ops-modal ops-modal--notices"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setOpsNoticesOpen(false);
            }}
          >
            <section
              className="ops-modal__card ops-modal__card--wide ops-notices-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ops-notices-title"
            >
              <header className="ops-notices-modal__head">
                <div>
                  <span className="ops-kicker">{ar ? 'ملاحظات تحتاج إجراء' : 'Notes that need action'}</span>
                  <h2 id="ops-notices-title">
                    {section === 'bookings'
                      ? ar
                        ? 'ملاحظات الحجوزات'
                        : 'Booking notes'
                      : ar
                        ? 'ملاحظات التأجير'
                        : 'Leasing notes'}
                  </h2>
                  <p>
                    {ar
                      ? `${opsNoticeCount} ملاحظة. راجعها واتخذ الإجراء من هنا.`
                      : `${opsNoticeCount} notes. Review and act from here.`}
                  </p>
                </div>
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setOpsNoticesOpen(false)}
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </header>
              <div
                className="ops-alerts"
                aria-label={
                  section === 'bookings'
                    ? ar
                      ? 'ملاحظات الحجوزات'
                      : 'Booking notes'
                    : ar
                      ? 'ملاحظات التأجير'
                      : 'Leasing notes'
                }
              >
      {section === 'bookings' && !isDailyBookings && pendingDeposits.length ? (
        <OpsNoticeList
          ar={ar}
          tone="warning"
          label={ar ? 'طابور تأكيد العربون' : 'Deposit confirmation queue'}
          title={ar ? 'بانتظار تأكيد المحاسب للعربون' : 'Awaiting accountant deposit confirmation'}
          lead={
            ar
              ? 'أكد الاستلام لترحيل القيد ثم حوّل الحجز لعقد قيد الإجراء.'
              : 'Confirm receipt to post the ledger entry, then convert to an in-progress lease.'
          }
          count={pendingDeposits.length}
          columns={[
            { key: 'item', ar: 'الحجز', en: 'Booking' },
            { key: 'status', ar: 'الحالة', en: 'Status' },
          ]}
          rows={pendingDeposits.slice(0, 12).map((row) => ({
            id: row.id,
            cells: [
              <strong key="item">{leaseAlertLabel(row, locale)}</strong>,
              <span key="status" className="ops-notice-pill ops-notice-pill--warning">
                {ar ? 'بانتظار العربون' : 'Awaiting deposit'}
              </span>,
            ],
            actions: (
              <div className="ops-notice-list__action-group">
                <button
                  className="ops-action ops-action--primary"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void advance({
                      ...row,
                      recordKind: 'reservation',
                      status: 'pending',
                      id: row.id,
                    })
                  }
                >
                  {ar ? 'تأكيد العربون' : 'Confirm deposit'}
                </button>
                <Link
                  href={`/${portal}/bookings/${encodeURIComponent(row.id)}`}
                  className="ops-action"
                  prefetch
                >
                  {ar ? 'المستندات' : 'Documents'}
                </Link>
              </div>
            ),
          }))}
        />
      ) : null}

      {section === 'leasing' ? (
        <>
          {cancelRequestedLeases.length ? (
            <OpsNoticeList
              ar={ar}
              tone="urgent"
              label={ar ? 'طلبات إلغاء بانتظار الإدارة' : 'Cancel requests awaiting admin'}
              title={ar ? 'طلبات إلغاء — اعتماد الإدارة' : 'Cancel requests — admin approval'}
              lead={
                ar
                  ? 'ثبّت تاريخ الإلغاء ثم يمر للعقد إلى بوابة المحاسب.'
                  : 'Set the cancellation date, then the lease moves to accountant clearance.'
              }
              count={cancelRequestedLeases.length}
              columns={[
                { key: 'item', ar: 'العقد', en: 'Lease' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
              ]}
              rows={cancelRequestedLeases.slice(0, 12).map((row) => ({
                id: safeString(row.id),
                cells: [
                  <strong key="item">{leaseAlertLabel(row, locale)}</strong>,
                  <span key="status" className="ops-notice-pill ops-notice-pill--urgent">
                    {ar ? 'طلب إلغاء' : 'Cancel requested'}
                  </span>,
                ],
                actions: (
                  <button
                    className="ops-action ops-action--primary"
                    type="button"
                    disabled={busy}
                    onClick={() => void leaseLifecycle({ ...row }, 'approve_cancellation')}
                  >
                    {ar ? 'اعتماد + تاريخ' : 'Approve + date'}
                  </button>
                ),
              }))}
            />
          ) : null}

          {clearancePendingLeases.length ? (
            <OpsNoticeList
              ar={ar}
              tone="warning"
              label={ar ? 'بانتظار تصفية المحاسب' : 'Awaiting accountant clearance'}
              title={ar ? 'تصفية محاسب قبل الإلغاء/الإنهاء' : 'Accountant clearance before exit'}
              lead={
                ar
                  ? 'لا متأخرات ولا فواتير مفتوحة؛ ملاحظة التأمين إلزامية إن وُجد ضمان.'
                  : 'No open invoices; deposit note required when a security deposit exists.'
              }
              count={clearancePendingLeases.length}
              columns={[
                { key: 'item', ar: 'العقد', en: 'Lease' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
              ]}
              rows={clearancePendingLeases.slice(0, 12).map((row) => ({
                id: safeString(row.id),
                cells: [
                  <strong key="item">{leaseAlertLabel(row, locale)}</strong>,
                  <span key="status" className="ops-notice-pill ops-notice-pill--warning">
                    {ar ? 'بانتظار التصفية' : 'Clearance pending'}
                  </span>,
                ],
                actions: (
                  <button
                    className="ops-action ops-action--primary"
                    type="button"
                    disabled={busy}
                    onClick={() => void leaseLifecycle({ ...row }, 'clear_cancellation')}
                  >
                    {ar ? 'تصفية محاسب' : 'Clear'}
                  </button>
                ),
              }))}
            />
          ) : null}

          {chequeMatchReturnLeases.length ? (
            <OpsNoticeList
              ar={ar}
              tone="urgent"
              label={ar ? 'شيك معاد من المحاسب' : 'Cheque returned by the accountant'}
              title={ar ? 'شيك تجديد بانتظار قرار الإدارة' : 'Renewal cheque awaiting management'}
              lead={
                ar
                  ? 'راجع ملاحظة المحاسب، ثم أعد الشيك للمحاسب أو للمستأجر مع ملاحظتك.'
                  : 'Review the accountant note, then return the cheque to the accountant or the tenant with your note.'
              }
              count={chequeMatchReturnLeases.length}
              columns={[
                { key: 'item', ar: 'العقد', en: 'Lease' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
              ]}
              rows={chequeMatchReturnLeases.slice(0, 12).map((row) => ({
                id: safeString(row.id),
                cells: [
                  <strong key="item">{leaseAlertLabel(row, locale)}</strong>,
                  <span key="status" className="ops-notice-pill ops-notice-pill--urgent">
                    {ar ? 'مرفوض ومعاد من المحاسب' : 'Rejected and returned by the accountant'}
                    {row.renewalChequeMatchNote ? ` · ${row.renewalChequeMatchNote}` : ''}
                    {row.renewalChequeMatchName ? ` · ${row.renewalChequeMatchName}` : ''}
                    {row.renewalChequeMatchAt
                      ? ` · ${new Date(row.renewalChequeMatchAt).toLocaleString(ar ? 'ar-OM' : 'en-GB')}`
                      : ''}
                  </span>,
                ],
                actions: row.renewalPendingContractId ? (
                  <a
                    className="ops-action ops-action--primary"
                    href={`/${locale}/owner/contracts/${encodeURIComponent(row.renewalPendingContractId)}`}
                  >
                    {ar ? 'مراجعة ملاحظة المحاسب' : 'Review accountant note'}
                  </a>
                ) : null,
              }))}
            />
          ) : null}

          {renewalDocsReviewLeases.length ? (
            <OpsNoticeList
              ar={ar}
              tone="attention"
              label={ar ? 'تجديد بانتظار مراجعة المستندات' : 'Renewals awaiting document review'}
              title={ar ? 'مستندات التجديد بانتظار اعتماد الإدارة' : 'Renewal documents awaiting management'}
              lead={
                ar
                  ? 'راجع المستندات واعتمد الطلب. بعدها يظهر طلب مطابقة الشيك للمحاسب.'
                  : 'Review the documents and approve the request. Cheque matching then moves to the accountant.'
              }
              count={renewalDocsReviewLeases.length}
              columns={[
                { key: 'item', ar: 'العقد', en: 'Lease' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
              ]}
              rows={renewalDocsReviewLeases.slice(0, 12).map((row) => ({
                id: safeString(row.id),
                cells: [
                  <strong key="item">{leaseAlertLabel(row, locale)}</strong>,
                  <span key="status" className="ops-notice-pill ops-notice-pill--attention">
                    {ar ? 'بانتظار مراجعة المستندات' : 'Awaiting document review'}
                  </span>,
                ],
                actions: row.renewalPendingContractId ? (
                  <a
                    className="ops-action ops-action--primary"
                    href={`/${locale}/owner/contracts/${encodeURIComponent(row.renewalPendingContractId)}`}
                  >
                    {ar ? 'مراجعة المستندات واعتماد الطلب' : 'Review documents and approve'}
                  </a>
                ) : null,
              }))}
            />
          ) : null}

          {renewalPendingLeases.length ? (
            <OpsNoticeList
              ar={ar}
              tone="attention"
              label={ar ? 'تجديد بانتظار الاعتماد' : 'Renewals awaiting confirmation'}
              title={ar ? 'تجديد موقّع — بوابة المحاسب' : 'Signed renewal — accountant gate'}
              lead={
                ar
                  ? 'أكد الشيكات/الفواتير أو استخدم استثناء المدير.'
                  : 'Confirm cheques/invoices or use the manager waive.'
              }
              count={renewalPendingLeases.length}
              columns={[
                { key: 'item', ar: 'العقد', en: 'Lease' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
              ]}
              rows={renewalPendingLeases.slice(0, 12).map((row) => ({
                id: safeString(row.id),
                cells: [
                  <strong key="item">{leaseAlertLabel(row, locale)}</strong>,
                  <span key="status" className="ops-notice-pill ops-notice-pill--attention">
                    {ar ? 'بانتظار اعتماد المحاسب' : 'Awaiting accountant'}
                  </span>,
                ],
                actions: (
                  <div className="ops-notice-list__action-group">
                    <a
                      className="ops-action ops-action--primary"
                      href={`/${locale}/owner/accounting`}
                    >
                      {ar ? 'مراجعة واعتماد في المحاسبة' : 'Review in Accounting'}
                    </a>
                    <button
                      className="ops-action"
                      type="button"
                      disabled={busy}
                      onClick={() => void leaseLifecycle({ ...row }, 'waive_renewal_gate')}
                    >
                      {ar ? 'استثناء مدير' : 'Waive'}
                    </button>
                  </div>
                ),
              }))}
            />
          ) : null}

          {leasingDrafts.length ? (
            <OpsNoticeList
              ar={ar}
              tone="draft"
              label={ar ? 'مسودات المعاملات' : 'Transaction drafts'}
              title={ar ? 'المسودات' : 'Drafts'}
              lead={
                ar
                  ? 'معاملات غير مكتملة يمكنك متابعتها أو إلغاءها والبدء من جديد.'
                  : 'Incomplete transactions you can resume or abandon and start again.'
              }
              count={leasingDrafts.length}
              columns={[
                { key: 'item', ar: 'المعاملة', en: 'Transaction' },
                { key: 'status', ar: 'الحالة', en: 'Status' },
              ]}
              rows={leasingDrafts.slice(0, 12).map((row) => ({
                id: safeString(row.id),
                cells: [
                  <strong key="item">{leaseAlertLabel(row, locale)}</strong>,
                  <span key="status" className="ops-notice-pill ops-notice-pill--draft">
                    {row.status === 'draft'
                      ? ar
                        ? 'مسودة'
                        : 'Draft'
                      : row.status === 'sent'
                        ? ar
                          ? 'مُرسل'
                          : 'Sent'
                        : row.status === 'partially_signed'
                          ? ar
                            ? 'توقيع جزئي'
                            : 'Partial'
                          : row.status || '—'}
                  </span>,
                ],
                actions: (
                  <div className="ops-notice-list__action-group">
                    {row.resumeHref ? (
                      <Link className="ops-action ops-action--primary" href={row.resumeHref}>
                        {ar ? 'تعديل الحقول' : 'Edit fields'}
                      </Link>
                    ) : null}
                    {row.href ? (
                      <Link className="ops-action" href={row.href}>
                        {ar ? 'عرض المستند' : 'View document'}
                      </Link>
                    ) : null}
                  </div>
                ),
              }))}
            />
          ) : null}
        </>
      ) : null}

      {section === 'bookings' && bookingDrafts.length ? (
        <OpsNoticeList
          ar={ar}
          tone="draft"
          label={ar ? 'مسودات الحجوزات' : 'Booking drafts'}
          title={ar ? 'مسودات الحجوزات' : 'Booking drafts'}
          lead={
            ar
              ? 'دعوات أو حجوزات بانتظار إكمال الدفع أو البيانات.'
              : 'Invites or bookings waiting for payment or missing details.'
          }
          count={bookingDrafts.length}
          columns={[
            { key: 'item', ar: 'الحجز', en: 'Booking' },
            { key: 'status', ar: 'الحالة', en: 'Status' },
          ]}
          rows={bookingDrafts.slice(0, 12).map((row) => ({
            id: safeString(row.id),
            cells: [
              <strong key="item">{leaseAlertLabel(row, locale)}</strong>,
              <span key="status" className="ops-notice-pill ops-notice-pill--draft">
                {ar ? 'مسودة' : 'Draft'}
              </span>,
            ],
            actions:
              row.resumeHref || row.href ? (
                <Link
                  className="ops-action ops-action--primary"
                  href={row.resumeHref || row.href || '/owner/bookings'}
                >
                  {ar ? 'متابعة' : 'Resume'}
                </Link>
              ) : null,
          }))}
        />
      ) : null}
              </div>
            </section>
          </div>
        </ModalPortal>
      ) : null}

      {beforeList}

      {/* One compact pulse for every ops section — no duplicated KPI/metrics stacks. */}
      {!isDailyBookings && !(portal === 'owner' && section === 'requests' && listOverride) ? (
        <section
          className="ops-section-pulse"
          aria-label={ar ? 'ملخص القسم ومراحل الحالة' : 'Section pulse and status stages'}
        >
          <p className="ops-section-pulse__summary">
            <strong>{filtered.length}</strong>
            <span>{ar ? 'سجل' : 'records'}</span>
            <i aria-hidden="true">·</i>
            <strong>{openCount}</strong>
            <span>{ar ? 'متابعة' : 'open'}</span>
            <i aria-hidden="true">·</i>
            <strong>{completedCount}</strong>
            <span>{ar ? 'مغلق' : 'closed'}</span>
            {definition.moneyKey ? (
              <>
                <i aria-hidden="true">·</i>
                <strong>
                  {amountTotals.size === 1
                    ? [...amountTotals].map(([currency, amount]) =>
                        formatMoney(amount.toString(), currency, locale),
                      )[0]
                    : amountTotals.size > 1
                      ? `${amountTotals.size} ${ar ? 'عملات' : 'currencies'}`
                      : '—'}
                </strong>
                <span>{ar ? 'قيمة' : 'value'}</span>
              </>
            ) : null}
          </p>
          {definition.flow.length ? (
            <div className="ops-flow ops-flow--compact" aria-label={ar ? 'مراحل الحالة' : 'Status stages'}>
              {definition.flow.map((stage, index) => {
                const count = filtered.filter(
                  (row) =>
                    safeString(
                      section === 'contracts' || section === 'leasing' ? row.state : row.status,
                    ) === stage.value,
                ).length;
                return (
                  <article key={stage.value} className={count ? 'is-active' : undefined}>
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <div>
                      <strong>{ar ? stage.ar : stage.en}</strong>
                      <small>
                        {count} {ar ? 'سجل' : 'records'}
                      </small>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : null}
        </section>
      ) : null}

      {listOverride}

      {vacancyFollowUpTotal > 0 &&
      !isDailyBookings &&
      !listOverride &&
      (section === 'tasks' ||
        section === 'maintenance' ||
        section === 'legal' ||
        section === 'expenses' ||
        section === 'accounting' ||
        section === 'bookings') ? (
        <section
          className="ops-vacancy-pipeline"
          aria-label={ar ? 'متابعة الشغور' : 'Vacancy follow-ups'}
        >
          <header>
            <h2>{ar ? 'متابعة الوحدات الشاغرة (تلقائي)' : 'Vacancy follow-ups (auto)'}</h2>
            <p>
              {ar
                ? 'بعد إنهاء/فسخ العقد تُنشأ مهمة وصيانة ومحاماة ومصروف مخالصة.'
                : 'After lease end/terminate, task, maintenance, legal, and settlement expense are seeded.'}
            </p>
          </header>
          <ul>
            <li>
              <Link href={`/${portal}/tasks`} prefetch>
                {ar ? 'مهام' : 'Tasks'} <strong>{vacancyFollowUps?.tasks ?? 0}</strong>
              </Link>
            </li>
            <li>
              <Link href={`/${portal}/maintenance`} prefetch>
                {ar ? 'صيانة' : 'Maintenance'} <strong>{vacancyFollowUps?.maintenance ?? 0}</strong>
              </Link>
            </li>
            <li>
              <Link href={`/${portal}/legal`} prefetch>
                {ar ? 'محاماة' : 'Legal'} <strong>{vacancyFollowUps?.legal ?? 0}</strong>
              </Link>
            </li>
            <li>
              <Link href={`/${portal}/expenses`} prefetch>
                {ar ? 'مصروفات' : 'Expenses'} <strong>{vacancyFollowUps?.expenses ?? 0}</strong>
              </Link>
            </li>
          </ul>
        </section>
      ) : null}

      {vacantUnits.length &&
      !isDailyBookings &&
      !listOverride &&
      (section === 'bookings' ||
        section === 'tasks' ||
        section === 'maintenance' ||
        section === 'legal' ||
        section === 'accounting') ? (
        <details className="ops-vacant-strip" aria-label={ar ? 'الوحدات الشاغرة' : 'Vacant units'}>
          <summary className="ops-vacant-strip__toggle">
            <span>
              <strong>{ar ? 'وحدات شاغرة — إجراءات سريعة' : 'Vacant units — quick actions'}</strong>
              <small>
                {ar
                  ? 'بعد شغور الوحدة اربطها بمهمة أو صيانة أو محاماة أو قيد محاسبي.'
                  : 'When a unit is vacant, link it to a task, maintenance, legal case, or journal.'}
              </small>
            </span>
            <em>
              {vacantUnits.length} {ar ? 'وحدة' : vacantUnits.length === 1 ? 'unit' : 'units'}
              <i className="ops-stats__chevron" aria-hidden="true" />
            </em>
          </summary>
          <ul>
            {vacantUnits.map((unit) => {
              const label = labelForOption(unit, locale);
              return (
                <li key={unit.id}>
                  <strong>{label}</strong>
                  <div className="ops-vacant-strip__actions">
                    <Link href={`/${portal}/bookings?create=1&unitId=${unit.id}`} prefetch>
                      {ar ? 'حجز' : 'Book'}
                    </Link>
                    <Link href={`/${portal}/tasks?create=1&unitId=${unit.id}`} prefetch>
                      {ar ? 'مهمة' : 'Task'}
                    </Link>
                    <Link href={`/${portal}/maintenance?create=1&unitId=${unit.id}`} prefetch>
                      {ar ? 'صيانة' : 'Maintenance'}
                    </Link>
                    <Link href={`/${portal}/legal?create=1&unitId=${unit.id}`} prefetch>
                      {ar ? 'محاماة' : 'Legal'}
                    </Link>
                    <Link href={`/${portal}/accounting?create=1&unitId=${unit.id}`} prefetch>
                      {ar ? 'حسابات' : 'Accounts'}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}

      {section === 'bookings' && !listOverride ? (
        <nav
          className="purpose-tabs"
          aria-label={ar ? 'تصفية نوع الحجز' : 'Booking purpose filter'}
        >
          {BOOKING_PURPOSE_TABS.map((tab) => {
            const count = records.filter((row) => matchesBookingPurposeTab(row, tab.id)).length;
            return (
              <button
                key={tab.id}
                type="button"
                className={
                  bookingPurposeTab === tab.id
                    ? `purpose-tabs__item purpose-tabs__item--${tab.id} is-active`
                    : `purpose-tabs__item purpose-tabs__item--${tab.id}`
                }
                aria-current={bookingPurposeTab === tab.id ? 'page' : undefined}
                onClick={() => setBookingTab(tab.id)}
              >
                {ar ? tab.ar : tab.en}
                <span className="muted"> {count}</span>
              </button>
            );
          })}
        </nav>
      ) : null}

      {section === 'properties' && !listOverride ? (
        <nav className="purpose-tabs" aria-label={ar ? 'فرز نوع العرض' : 'Offering type filter'}>
          {PROPERTY_OFFERING_FILTERS.map((filter) => {
            const count =
              filter === 'all'
                ? sourceRecords.filter(
                    (row) => safeString(row.status) !== 'archived' || archiveMode,
                  ).length
                : sourceRecords.filter(
                    (row) =>
                      (archiveMode
                        ? safeString(row.status) === 'archived'
                        : safeString(row.status) !== 'archived') &&
                      rowMatchesOfferingFilter(row.channels, filter),
                  ).length;
            return (
              <button
                key={filter}
                type="button"
                className={
                  propertyOfferingFilter === filter
                    ? 'purpose-tabs__item is-active'
                    : 'purpose-tabs__item'
                }
                aria-current={propertyOfferingFilter === filter ? 'page' : undefined}
                onClick={() => setPropertyOfferingFilter(filter)}
              >
                {offeringFilterLabel(filter, locale === 'ar' ? 'ar' : 'en')}
                <span className="muted"> {count}</span>
              </button>
            );
          })}
        </nav>
      ) : null}

      {isDailyBookings && (portal === 'owner' || portal === 'developer') ? (
        <StaysPortalNav locale={locale} portal={portal} section="bookings" />
      ) : null}

      {listOverride ? null : (
        <section className={isDailyBookings ? 'ops-panel ops-panel--bare' : 'ops-panel'}>
          {isDailyBookings ? null : (
            <>
              {execChrome ? (
                <div className="ops-panel__head">
                  <div>
                    <h2>{ar ? 'سجل البيانات' : 'Records'}</h2>
                    <p>
                      {ar
                        ? 'ابحث وصفِّ ثم افتح أي صف للمتابعة.'
                        : 'Search and filter, then open a row to continue.'}
                    </p>
                  </div>
                  <span className="ops-panel__count">
                    {section === 'contracts' || section === 'leasing'
                      ? tableRows.length
                      : filtered.length}
                  </span>
                </div>
              ) : null}
            <div className="ops-toolbar">
              <label className="ops-search">
                <span className="sr-only">{ar ? 'بحث' : 'Search'}</span>
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={
                    section === 'contracts'
                      ? ar
                        ? 'ابحث برقم العقد أو المستأجر أو العقار أو الوحدة…'
                        : 'Search contract no., tenant, property or unit…'
                      : section === 'leasing'
                        ? ar
                          ? 'ابحث بالعقد أو المبنى أو الوحدة أو المالك أو المستأجر…'
                          : 'Search contract, building, unit, owner or tenant…'
                        : ar
                          ? 'ابحث بالاسم أو المرجع أو الحالة…'
                          : 'Search name, reference or status…'
                  }
                />
              </label>
              <label>
                <span className="sr-only">{ar ? 'تصفية الحالة' : 'Filter status'}</span>
                <select
                  value={
                    statusFilter ||
                    (opsSelectValues(columnFilter.select.state).length === 1
                      ? opsSelectValues(columnFilter.select.state)[0]
                      : '') ||
                    (opsSelectValues(columnFilter.select.status).length === 1
                      ? opsSelectValues(columnFilter.select.status)[0]
                      : '') ||
                    ''
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    setStatusFilter(value);
                    setColumnFilter((current) => {
                      let next = current;
                      if (definition.columns.some((column) => column.key === 'state')) {
                        next = withOpsSelectFilter(next, 'state', value);
                      }
                      if (definition.columns.some((column) => column.key === 'status')) {
                        next = withOpsSelectFilter(next, 'status', value);
                      }
                      return next;
                    });
                  }}
                >
                  <option value="">{ar ? 'كل الحالات' : 'All statuses'}</option>
                  {definition.flow.map((stage) => (
                    <option key={stage.value} value={stage.value}>
                      {ar ? stage.ar : stage.en}
                    </option>
                  ))}
                </select>
              </label>
              <span className="ops-result-count">
                {section === 'contracts' || section === 'leasing'
                  ? tableRows.length
                  : filtered.length}{' '}
                {ar ? 'نتيجة' : 'results'}
              </span>
              {columnsFilterActive || query || statusFilter || contractFilterActive ? (
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={() => {
                    const defaultSort =
                      definition.columns.find((column) => column.format === 'date')?.key ??
                      definition.columns.find(
                        (column) => opsColumnFilterKind(column.format) !== 'none',
                      )?.key ??
                      '';
                    setColumnFilter(emptyOpsColumnFilter(defaultSort));
                    setColumnOpenFilter(null);
                    setQuery('');
                    setStatusFilter('');
                    setContractFilter(EMPTY_CONTRACT_FILTER);
                  }}
                >
                  {ar ? 'مسح التصفية' : 'Clear filters'}
                </button>
              ) : null}
              {section === 'properties' ? (
                <span className="ops-inline-actions">
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    disabled={!propertyReportRecords.length}
                    onClick={() => setPropertyReportOpen(true)}
                  >
                    {ar ? 'تقرير / تنزيل' : 'Report / download'}
                  </button>
                </span>
              ) : null}
              {section !== 'properties' ? (
                <span className="ops-inline-actions">
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    disabled={!tableRows.length}
                    onClick={() => setListReportOpen(true)}
                  >
                    {ar ? 'تقرير / طباعة' : 'Report / print'}
                  </button>
                </span>
              ) : null}
              {section === 'leasing' ? (
                <span className="ops-inline-actions">
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    disabled={!tableRows.length || leasingReportBusy}
                    onClick={() => setLeasingReportOpen(true)}
                  >
                    {ar ? 'تقرير التأجير' : 'Leasing report'}
                  </button>
                </span>
              ) : null}
              {section === 'accounting' ? (
                <span className="ops-inline-actions ops-toolbar__accounting">
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    disabled={!filtered.length}
                    onClick={() => printAccountingStatement()}
                  >
                    {ar ? 'طباعة الكشف' : 'Print statement'}
                  </button>
                  <button
                    type="button"
                    className="button button--quiet button--sm"
                    disabled={!filtered.length}
                    onClick={() => exportAccountingCsv()}
                  >
                    {ar ? 'تصدير CSV' : 'Export CSV'}
                  </button>
                  <a
                    className="button button--quiet button--sm"
                    href="https://hisaby.bhd-om.com"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {ar ? 'فتح حسابي (كشوفات مفصّلة)' : 'Open Hisaby (full statements)'}
                  </a>
                </span>
              ) : null}
            </div>
            </>
          )}
          {section === 'contracts' ? (
            <div
              className="ops-filters"
              role="group"
              aria-label={ar ? 'تصفية العقود' : 'Filter contracts'}
            >
              {!contractKind || contractKind === 'long_term' ? (
                <label>
                  <span>{ar ? 'مدة العقد' : 'Contract term'}</span>
                  <select
                    value={contractFilter.term}
                    onChange={(event) =>
                      setContractFilter((current) => ({ ...current, term: event.target.value }))
                    }
                  >
                    <option value="">{ar ? 'الكل' : 'All'}</option>
                    {CONTRACT_TERMS.filter(
                      (term) => !contractKind || term === 'monthly' || term === 'yearly',
                    ).map((term) => (
                      <option key={term} value={term}>
                        {ar ? CONTRACT_TERM_LABELS[term].ar : CONTRACT_TERM_LABELS[term].en}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label>
                <span>{ar ? 'نوع العقار' : 'Property use'}</span>
                <select
                  value={contractFilter.usage}
                  onChange={(event) =>
                    setContractFilter((current) => ({ ...current, usage: event.target.value }))
                  }
                >
                  <option value="">{ar ? 'الكل' : 'All'}</option>
                  {PROPERTY_USAGES.map((usage) => (
                    <option key={usage} value={usage}>
                      {ar ? PROPERTY_USAGE_LABELS[usage].ar : PROPERTY_USAGE_LABELS[usage].en}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{ar ? 'من تاريخ' : 'From'}</span>
                <input
                  type="date"
                  value={contractFilter.from}
                  max={contractFilter.to || undefined}
                  onChange={(event) =>
                    setContractFilter((current) => ({ ...current, from: event.target.value }))
                  }
                />
              </label>
              <label>
                <span>{ar ? 'إلى تاريخ' : 'To'}</span>
                <input
                  type="date"
                  value={contractFilter.to}
                  min={contractFilter.from || undefined}
                  onChange={(event) =>
                    setContractFilter((current) => ({ ...current, to: event.target.value }))
                  }
                />
              </label>
              {contractFilterActive || columnsFilterActive || query || statusFilter ? (
                <button
                  type="button"
                  className="button button--quiet button--sm"
                  onClick={() => {
                    const defaultSort =
                      definition.columns.find((column) => column.format === 'date')?.key ??
                      definition.columns.find(
                        (column) => opsColumnFilterKind(column.format) !== 'none',
                      )?.key ??
                      '';
                    setContractFilter(EMPTY_CONTRACT_FILTER);
                    setColumnFilter(emptyOpsColumnFilter(defaultSort));
                    setColumnOpenFilter(null);
                    setQuery('');
                    setStatusFilter('');
                  }}
                >
                  {ar ? 'مسح التصفية' : 'Clear filters'}
                </button>
              ) : null}
            </div>
          ) : null}
          {error ? (
            <div className="notice notice--error" role="alert">
              {opsErrorLabel(error, locale)}
            </div>
          ) : null}
          {section === 'bookings' && bookingPurposeTab === 'daily' ? (
            <StayOpsBookingsTable
              locale={locale}
              portal={portal === 'developer' ? 'developer' : 'owner'}
              items={dailyStayItems}
            />
          ) : (
            <>
              <div className="data-table-wrap ops-desktop-table">
                <table className="data-table ops-table">
                  <thead>
                    <tr>
                      {definition.columns.map((column) => {
                        const baseKind = opsColumnFilterKind(column.format);
                        let selectOptions:
                          Array<{ value: string; ar: string; en: string }> | undefined;
                        if (baseKind === 'select') {
                          if (column.key === 'status' || column.key === 'state') {
                            selectOptions = definition.flow;
                          } else if (column.format === 'term') {
                            selectOptions = CONTRACT_TERMS.map((term) => ({
                              value: term,
                              ar: CONTRACT_TERM_LABELS[term].ar,
                              en: CONTRACT_TERM_LABELS[term].en,
                            }));
                          } else if (column.format === 'usage') {
                            selectOptions = PROPERTY_USAGES.map((usage) => ({
                              value: usage,
                              ar: PROPERTY_USAGE_LABELS[usage].ar,
                              en: PROPERTY_USAGE_LABELS[usage].en,
                            }));
                          }
                        }
                        const kind =
                          baseKind === 'select' && !selectOptions?.length ? 'text' : baseKind;
                        return (
                          <OpsThFilterHeader
                            key={column.key}
                            label={ar ? column.ar : column.en}
                            columnKey={column.key}
                            kind={kind}
                            ar={ar}
                            filter={columnFilter}
                            openKey={columnOpenFilter}
                            {...(selectOptions ? { selectOptions } : {})}
                            onOpenKey={setColumnOpenFilter}
                            onFilterChange={(next) => {
                              setColumnFilter(next);
                              if (column.key === 'status' || column.key === 'state') {
                                const picked = opsSelectValues(next.select[column.key]);
                                setStatusFilter(picked.length === 1 ? picked[0]! : '');
                              }
                            }}
                          />
                        );
                      })}
                      {showActionColumn ? (
                        <th>
                          {manageMode
                            ? ar
                              ? 'الإدارة'
                              : 'Manage'
                            : ar
                              ? 'الإجراء التالي'
                              : 'Next action'}
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((row, index) => {
                      const isChildUnit = safeString(row.rowKind) === 'unit';
                      const childUnits = Array.isArray(row.childUnits)
                        ? (row.childUnits as DataRow[])
                        : [];
                      const canExpand =
                        section === 'properties' &&
                        !isChildUnit &&
                        safeString(row.kind) === 'multi_unit' &&
                        childUnits.length > 0;
                      const propertyId = safeString(row.id);
                      const isExpanded = expandedProperties.has(propertyId);
                      const action = nextAction(section, row);
                      const reportId = section === 'reports' ? safeString(row.id) : '';
                      const reportReady = Boolean(
                        reportId && safeString(row.status) === 'completed',
                      );
                      const bookingTone = section === 'bookings' ? bookingTypeTone(row) : '';
                      const bookingApproval =
                        section === 'bookings' &&
                        bookingNeedsApproval(safeString(row.status), safeString(row.recordKind));
                      const expiryBand =
                        section === 'leasing' || section === 'contracts'
                          ? leasingRowExpiryBand(row)
                          : null;
                      return (
                        <tr
                          key={safeString(row.id ?? row.reference) || String(index)}
                          className={
                            [
                              isChildUnit ? 'ops-table__child-row' : '',
                              bookingTone ? `ops-table__row--${bookingTone}` : '',
                              bookingApproval ? 'ops-table__row--approval' : '',
                              expiryBand ? `ops-table__row--expiry-${expiryBand}` : '',
                            ]
                              .filter(Boolean)
                              .join(' ') || undefined
                          }
                        >
                          {definition.columns.map((column) => (
                            <td
                              key={column.key}
                              className={
                                column.format === 'thumb' ? 'ops-table__thumb-cell' : undefined
                              }
                            >
                              {section === 'properties' && column.format === 'thumb' ? (
                                <span className="ops-table__thumb-wrap">
                                  {canExpand ? (
                                    <button
                                      type="button"
                                      className={`ops-expand${isExpanded ? ' ops-expand--open' : ''}`}
                                      aria-expanded={isExpanded}
                                      aria-label={ar ? 'عرض وحدات المبنى' : 'Show building units'}
                                      onClick={() =>
                                        setExpandedProperties((current) => {
                                          const next = new Set(current);
                                          if (next.has(propertyId)) next.delete(propertyId);
                                          else next.add(propertyId);
                                          return next;
                                        })
                                      }
                                    >
                                      {isExpanded ? '▾' : '▸'}
                                    </button>
                                  ) : isChildUnit ? (
                                    <span
                                      className="ops-expand ops-expand--spacer"
                                      aria-hidden="true"
                                    />
                                  ) : null}
                                  <PropertyOpsRowKey
                                    propertyId={
                                      isChildUnit
                                        ? safeString(row.parentPropertyId)
                                        : safeString(row.id)
                                    }
                                    coverImageUrl={
                                      typeof row.coverImageUrl === 'string'
                                        ? row.coverImageUrl
                                        : null
                                    }
                                    locale={locale}
                                    {...(() => {
                                      const n =
                                        safeString(row.nameAr) ||
                                        safeString(row.nameEn) ||
                                        safeString(row.name);
                                      return n ? { name: n } : {};
                                    })()}
                                  />
                                </span>
                              ) : section === 'leasing' && column.key === 'reference' ? (
                                safeString(row.contractId) ? (
                                  <Link
                                    className="ops-action"
                                    href={`/${portal}/contracts/${encodeURIComponent(safeString(row.contractId))}`}
                                    prefetch
                                  >
                                    <bdi>
                                      {displayCell(row, column, locale, context, definition.flow)}
                                    </bdi>
                                  </Link>
                                ) : (
                                  <bdi>
                                    {displayCell(row, column, locale, context, definition.flow)}
                                  </bdi>
                                )
                              ) : section === 'contracts' && column.key === 'reference' ? (
                                <div className="tenant-contract-ref">
                                  <span className="tenant-table__ref-head">
                                    <ContractKindChip
                                      kind={safeString(row.kind) || 'initial'}
                                      ar={ar}
                                    />
                                    <bdi>
                                      {displayCell(row, column, locale, context, definition.flow)}
                                    </bdi>
                                  </span>
                                  {(() => {
                                    const attachments =
                                      contractAttachmentsById.get(safeString(row.id)) ?? [];
                                    if (!attachments.length) return null;
                                    return (
                                      <details
                                        className="tenant-contract-attach"
                                        onClick={(event) => event.stopPropagation()}
                                      >
                                        <summary>
                                          {ar
                                            ? `المرفقات (${attachments.length})`
                                            : `Attached (${attachments.length})`}
                                        </summary>
                                        <ul>
                                          {attachments.map((item) => (
                                            <li key={safeString(item.id)}>
                                              <Link
                                                href={`/${portal}/contracts/${encodeURIComponent(safeString(item.id))}`}
                                                prefetch
                                              >
                                                <ContractKindChip
                                                  kind={safeString(item.kind) || 'initial'}
                                                  ar={ar}
                                                />{' '}
                                                <bdi>
                                                  {safeString(item.reference) ||
                                                    safeString(item.id).slice(0, 8)}
                                                </bdi>
                                              </Link>
                                              <span>
                                                {domainStatusLabel(
                                                  safeString(item.state) || safeString(item.status),
                                                  ar,
                                                )}
                                              </span>
                                            </li>
                                          ))}
                                        </ul>
                                      </details>
                                    );
                                  })()}
                                </div>
                              ) : isFinanceDetailSection(section) &&
                                isFinanceRefColumn(section, column.key) ? (
                                <button
                                  type="button"
                                  className="ops-ref-link"
                                  disabled={busy || accountingDetailBusy}
                                  onClick={() => void openFinanceDetail(section, row)}
                                >
                                  <bdi>
                                    {displayCell(row, column, locale, context, definition.flow)}
                                  </bdi>
                                </button>
                              ) : (
                                displayCell(row, column, locale, context, definition.flow)
                              )}
                            </td>
                          ))}
                          {showActionColumn ? (
                            <td>
                              {section === 'leasing' ? (
                                <LeasingNextActions
                                  row={row}
                                  ar={ar}
                                  busy={busy}
                                  onLifecycle={leaseLifecycle}
                                  onRenew={(target) => {
                                    const id = safeString(target.id);
                                    if (!id) return;
                                    router.push(
                                      `/${portal}/leasing/${encodeURIComponent(id)}/renew`,
                                    );
                                  }}
                                />
                              ) : section === 'team' ? (
                                <button
                                  className={`ops-action ${safeString(row.status) === 'active' ? 'ops-action--danger' : ''}`}
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void updateMemberAccess(
                                      row,
                                      safeString(row.status) === 'active' ? 'inactive' : 'active',
                                    )
                                  }
                                >
                                  {safeString(row.status) === 'active'
                                    ? ar
                                      ? 'تعطيل وإلغاء الجلسات'
                                      : 'Disable & revoke sessions'
                                    : ar
                                      ? 'إعادة التفعيل'
                                      : 'Reactivate'}
                                </button>
                              ) : section === 'api-keys' && safeString(row.status) === 'active' ? (
                                <button
                                  className="ops-action ops-action--danger"
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setRevokeKeyRow(row);
                                    setRevokeTotp('');
                                    setError(null);
                                  }}
                                >
                                  {ar ? 'إلغاء المفتاح' : 'Revoke key'}
                                </button>
                              ) : section === 'approvals' &&
                                safeString(row.status) === 'pending' ? (
                                <span className="ops-inline-actions">
                                  <button
                                    className="ops-action"
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void decideApproval(row, 'approved')}
                                  >
                                    {ar ? 'اعتماد' : 'Approve'}
                                  </button>
                                  <button
                                    className="ops-action ops-action--danger"
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void decideApproval(row, 'rejected')}
                                  >
                                    {ar ? 'رفض' : 'Reject'}
                                  </button>
                                </span>
                              ) : section === 'bookings' &&
                                safeString(row.recordKind) === 'stay_booking' ? (
                                <Link
                                  className="ops-action ops-action--primary"
                                  href={`/${portal}/stays/bookings/${encodeURIComponent(safeString(row.id))}`}
                                  prefetch
                                >
                                  {ar ? 'عقد الإقامة' : 'Stay contract'}
                                </Link>
                              ) : section === 'bookings' &&
                                safeString(row.recordKind) === 'viewing' ? (
                                <Link
                                  className="ops-action ops-action--primary"
                                  href={`/${portal}/bookings/viewings/${encodeURIComponent(safeString(row.id))}`}
                                  prefetch
                                >
                                  {ar ? 'فتح المعاينة والرد' : 'Open & reply'}
                                </Link>
                              ) : section === 'bookings' &&
                                safeString(row.recordKind) === 'reservation' ? (
                                <span className="ops-inline-actions">
                                  {safeString(row.status) === 'pending' ? (
                                    <button
                                      className="ops-action"
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void advance(row)}
                                    >
                                      {ar ? 'تأكيد العربون (محاسب)' : 'Confirm deposit'}
                                    </button>
                                  ) : null}
                                  {safeString(row.status) === 'confirmed' ? (
                                    <Link
                                      className="ops-action ops-action--primary"
                                      href={`/${portal}/bookings/${encodeURIComponent(safeString(row.id))}`}
                                      prefetch
                                    >
                                      {ar ? 'تحويل لعقد إيجار' : 'Convert to lease'}
                                    </Link>
                                  ) : null}
                                  <Link
                                    className="ops-action"
                                    href={`/${portal}/bookings/${encodeURIComponent(safeString(row.id))}`}
                                    prefetch
                                  >
                                    {ar ? 'المستندات' : 'Documents'}
                                  </Link>
                                  {safeString(row.status) === 'confirmed' ? (
                                    <Link
                                      className="ops-action"
                                      href={`/${portal}/accounting`}
                                      prefetch
                                    >
                                      {ar ? 'القيد المحاسبي' : 'Ledger'}
                                    </Link>
                                  ) : null}
                                </span>
                              ) : section === 'properties' ? (
                                <span className="ops-action-group">
                                  {isChildUnit ? (
                                    <Link
                                      className="ops-action ops-action--primary"
                                      href={`/${portal}/properties/${encodeURIComponent(safeString(row.parentPropertyId))}?unit=${encodeURIComponent(safeString(row.id))}`}
                                      prefetch
                                    >
                                      {ar ? 'إدارة الوحدة' : 'Manage unit'}
                                    </Link>
                                  ) : (
                                    <Link
                                      className="ops-action ops-action--primary"
                                      href={`/${portal}/properties/${encodeURIComponent(safeString(row.id))}`}
                                      prefetch
                                    >
                                      {ar ? 'إدارة العقار' : 'Manage property'}
                                    </Link>
                                  )}
                                </span>
                              ) : section === 'contracts' ? (
                                <Link
                                  className="ops-action"
                                  href={`/${portal}/contracts/${encodeURIComponent(safeString(row.id))}`}
                                  prefetch
                                >
                                  {ar ? 'عرض العقد' : 'View contract'}
                                </Link>
                              ) : isFinanceDetailSection(section) ? (
                                <span className="ops-inline-actions">
                                  <button
                                    className="ops-action ops-action--primary"
                                    type="button"
                                    disabled={busy || accountingDetailBusy}
                                    onClick={() => void openFinanceDetail(section, row)}
                                  >
                                    {ar ? 'التفاصيل' : 'Details'}
                                  </button>
                                  {section === 'accounting' && action ? (
                                    <button
                                      className="ops-action"
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void advance(row)}
                                    >
                                      {ar ? 'ترحيل' : 'Post'}
                                    </button>
                                  ) : null}
                                  {section === 'accounting' &&
                                  safeString(row.recordKind) === 'stay_payment' &&
                                  safeString(row.bookingId) ? (
                                    <Link
                                      className="ops-action"
                                      href={`/${portal}/stays/bookings/${encodeURIComponent(safeString(row.bookingId))}`}
                                      prefetch
                                    >
                                      {ar ? 'الحجز' : 'Booking'}
                                    </Link>
                                  ) : null}
                                  {section === 'accounting' &&
                                  safeString(row.recordKind) === 'deposit_retained' &&
                                  safeString(row.bookingId) ? (
                                    <Link
                                      className="ops-action"
                                      href={`/${portal}/accounting?focus=${encodeURIComponent(safeString(row.bookingId))}#deposits`}
                                      prefetch={false}
                                    >
                                      {ar ? 'التأمين' : 'Deposit'}
                                    </Link>
                                  ) : null}
                                  {section === 'accounting' &&
                                  safeString(row.recordKind) === 'reservation_deposit' &&
                                  safeString(row.propertyId) &&
                                  safeString(row.reservationId) ? (
                                    <Link
                                      className="ops-action"
                                      href={`/${portal}/properties/${encodeURIComponent(safeString(row.propertyId))}?section=bookings&focus=${encodeURIComponent(safeString(row.reservationId))}`}
                                      prefetch={false}
                                    >
                                      {ar ? 'الحجز' : 'Booking'}
                                    </Link>
                                  ) : null}
                                </span>
                              ) : reportReady ? (
                                <button
                                  className="ops-action"
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void downloadReport(reportId)}
                                >
                                  {ar ? 'تنزيل آمن' : 'Secure download'}
                                </button>
                              ) : action ? (
                                <button
                                  className="ops-action"
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void advance(row)}
                                >
                                  {ar
                                    ? `نقل إلى ${opsStatusLabel(action.next, locale, definition.flow)}`
                                    : `Move to ${action.next.replaceAll('_', ' ')}`}
                                </button>
                              ) : (
                                <span className="muted">—</span>
                              )}
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                    {!tableRows.length ? (
                      <tr>
                        <td colSpan={definition.columns.length + (showActionColumn ? 1 : 0)}>
                          <div className="ops-empty">
                            <span className="ops-empty__mark" aria-hidden="true">
                              <BrandMark />
                            </span>
                            <strong>
                              {loading
                                ? ar
                                  ? 'جاري التحميل…'
                                  : 'Loading…'
                                : loadError
                                  ? ar
                                    ? 'تعذّر التحميل'
                                    : 'Load failed'
                                  : emptyTitle}
                            </strong>
                            <p>
                              {loading
                                ? ar
                                  ? 'نحضّر قائمة العقارات الآن.'
                                  : 'Preparing the property list.'
                                : loadError
                                  ? ar
                                    ? 'استخدم زر إعادة المحاولة أعلاه.'
                                    : 'Use the retry button above.'
                                  : ar
                                    ? 'أنشئ أول سجل أو غيّر التصفية.'
                                    : 'Create the first record or change the filters.'}
                            </p>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>
              <div className="ops-mobile-cards" aria-label={ar ? 'قائمة السجلات' : 'Records list'}>
                {(section === 'bookings' || section === 'contracts' || section === 'leasing'
                  ? tableRows
                  : filtered
                ).map((row, index) => {
                  const serial = safeString(row.serialNumber);
                  const contractAttachments =
                    section === 'contracts'
                      ? (contractAttachmentsById.get(safeString(row.id)) ?? [])
                      : [];
                  const name =
                    (section === 'contracts' || section === 'leasing'
                      ? safeString(row.reference)
                      : '') ||
                    (isFinanceDetailSection(section)
                      ? financeSlipReference(row, section)
                      : '') ||
                    safeString(row.nameAr) ||
                    safeString(row.nameEn) ||
                    safeString(row.displayName) ||
                    safeString(row.name) ||
                    '—';
                  const location =
                    section === 'leasing'
                      ? [
                          safeString(row.property),
                          safeString(row.unit),
                          safeString(row.owner),
                          safeString(row.tenant),
                        ]
                          .filter(Boolean)
                          .join(' · ') || '—'
                      : safeString(row.location) ||
                        [safeString(row.governorate), safeString(row.city)]
                          .filter(Boolean)
                          .join(' · ') ||
                        '—';
                  const statusRaw =
                    (section === 'leasing' || section === 'contracts'
                      ? safeString(row.state)
                      : '') ||
                    safeString(row.status) ||
                    '—';
                  const statusLabeled =
                    definition.flow.find((item) => item.value === statusRaw) ?? null;
                  const lifecycleLabel = statusLabeled
                    ? ar
                      ? statusLabeled.ar
                      : statusLabeled.en
                    : ar && statusRaw !== '—'
                      ? opsStatusLabel(statusRaw, locale, definition.flow)
                      : statusRaw;
                  const status =
                    section === 'properties'
                      ? formatPropertyOpsStatus(
                          statusRaw,
                          safeString(row.occupancy) || null,
                          ar ? 'ar' : 'en',
                          lifecycleLabel,
                        )
                      : lifecycleLabel;
                  const cover = typeof row.coverImageUrl === 'string' ? row.coverImageUrl : null;
                  const contractTone =
                    section === 'contracts'
                      ? contractKindTone(safeString(row.kind) || 'initial')
                      : null;
                  const bookingTone = section === 'bookings' ? bookingTypeTone(row) : '';
                  const bookingApproval =
                    section === 'bookings' &&
                    bookingNeedsApproval(safeString(row.status), safeString(row.recordKind));
                  const expiryBand =
                    section === 'leasing' || section === 'contracts'
                      ? leasingRowExpiryBand(row)
                      : null;
                  return (
                    <article
                      className={
                        [
                          'ops-mobile-card',
                          bookingTone ? `ops-mobile-card--${bookingTone}` : '',
                          bookingApproval ? 'ops-mobile-card--approval' : '',
                          contractTone === 'renewal' ? 'ops-mobile-card--contract-renewal' : '',
                          contractTone === 'new' ? 'ops-mobile-card--contract-new' : '',
                          expiryBand ? `ops-mobile-card--expiry-${expiryBand}` : '',
                        ]
                          .filter(Boolean)
                          .join(' ')
                      }
                      key={safeString(row.id ?? row.reference) || `m-${index}`}
                    >
                      <div className="ops-mobile-card__head">
                        {section === 'properties' ? (
                          <PropertyOpsRowKey
                            propertyId={safeString(row.id)}
                            coverImageUrl={cover}
                            locale={locale}
                            {...(name && name !== '—' ? { name } : {})}
                          />
                        ) : null}
                        <div className="ops-mobile-card__head-copy">
                          <h3 className="ops-mobile-card__title">
                            {section === 'contracts' ? (
                              <ContractKindChip kind={safeString(row.kind) || 'initial'} ar={ar} />
                            ) : null}{' '}
                            {isFinanceDetailSection(section) ? (
                              <button
                                type="button"
                                className="ops-ref-link"
                                disabled={busy || accountingDetailBusy}
                                onClick={() => void openFinanceDetail(section, row)}
                              >
                                <bdi>{name}</bdi>
                              </button>
                            ) : (
                              name
                            )}
                            <BadgeChips badges={badgesOf(row.badges)} locale={locale} size={18} />
                          </h3>
                          {contractAttachments.length ? (
                            <details
                              className="tenant-contract-attach"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <summary>
                                {ar
                                  ? `المرفقات (${contractAttachments.length})`
                                  : `Attached (${contractAttachments.length})`}
                              </summary>
                              <ul>
                                {contractAttachments.map((item) => (
                                  <li key={safeString(item.id)}>
                                    <Link
                                      href={`/${portal}/contracts/${encodeURIComponent(safeString(item.id))}`}
                                      prefetch
                                    >
                                      <ContractKindChip
                                        kind={safeString(item.kind) || 'initial'}
                                        ar={ar}
                                      />{' '}
                                      <bdi>
                                        {safeString(item.reference) ||
                                          safeString(item.id).slice(0, 8)}
                                      </bdi>
                                    </Link>
                                    <span>
                                      {domainStatusLabel(
                                        safeString(item.state) || safeString(item.status),
                                        ar,
                                      )}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          ) : null}
                          {serial ? (
                            <p className="ops-mobile-card__serial" dir="ltr">
                              {serial}
                            </p>
                          ) : null}
                          {section === 'properties' &&
                          Array.isArray(row.channels) &&
                          row.channels.length ? (
                            <div className="ops-channel-badges ops-channel-badges--mobile">
                              {(row.channels as unknown[]).map((code) => {
                                const channel = String(code) as PropertyOfferingChannel;
                                const counts =
                                  row.channelCounts && typeof row.channelCounts === 'object'
                                    ? (row.channelCounts as Partial<
                                        Record<PropertyOfferingChannel, number>
                                      >)
                                    : null;
                                const count =
                                  safeString(row.kind) === 'multi_unit' &&
                                  Number(row.units ?? 0) > 1
                                    ? counts?.[channel]
                                    : undefined;
                                return (
                                  <span
                                    key={channel}
                                    className={`status-pill status-pill--${offeringChannelTone(channel)}`}
                                  >
                                    {offeringChannelBadgeLabel(
                                      channel,
                                      locale === 'ar' ? 'ar' : 'en',
                                      count,
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <dl className="ops-mobile-card__meta">
                        {section === 'properties' ? (
                          <>
                            <div>
                              <dt>{ar ? 'الموقع' : 'Location'}</dt>
                              <dd>{location}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الحالة' : 'Status'}</dt>
                              <dd>{status}</dd>
                            </div>
                          </>
                        ) : (
                          (section === 'contracts'
                            ? definition.columns.slice(1)
                            : definition.columns.slice(0, 4)
                          ).map((column) => (
                            <div key={column.key}>
                              <dt>{ar ? column.ar : column.en}</dt>
                              <dd>{displayCell(row, column, locale, context, definition.flow)}</dd>
                            </div>
                          ))
                        )}
                      </dl>
                      {section === 'properties' ? (
                        manageMode ? (
                          <div className="ops-action-group">
                            <Link
                              className="ops-action button button--quiet ops-action--primary"
                              href={`/${portal}/properties/${encodeURIComponent(safeString(row.id))}`}
                              prefetch
                            >
                              {ar ? 'إدارة العقار' : 'Manage property'}
                            </Link>
                          </div>
                        ) : null
                      ) : isFinanceDetailSection(section) ? (
                        <div className="ops-action-group">
                          <button
                            type="button"
                            className="ops-action button button--quiet ops-action--primary"
                            disabled={busy || accountingDetailBusy}
                            onClick={() => void openFinanceDetail(section, row)}
                          >
                            {ar ? 'التفاصيل والطباعة' : 'Details & print'}
                          </button>
                        </div>
                      ) : section === 'contracts' ? (
                        <div className="ops-action-group">
                          <Link
                            className="ops-action button button--quiet ops-action--primary"
                            href={`/${portal}/contracts/${encodeURIComponent(safeString(row.id))}`}
                            prefetch
                          >
                            {ar ? 'عرض العقد' : 'View contract'}
                          </Link>
                        </div>
                      ) : section === 'bookings' && safeString(row.recordKind) === 'viewing' ? (
                        <div className="ops-action-group">
                          <Link
                            className="ops-action button button--quiet ops-action--primary"
                            href={`/${portal}/bookings/viewings/${encodeURIComponent(safeString(row.id))}`}
                            prefetch
                          >
                            {ar ? 'فتح المعاينة والرد' : 'Open & reply'}
                          </Link>
                        </div>
                      ) : section === 'bookings' &&
                        safeString(row.recordKind) === 'stay_booking' ? (
                        <div className="ops-action-group">
                          <Link
                            className="ops-action button button--quiet ops-action--primary"
                            href={`/${portal}/stays/bookings/${encodeURIComponent(safeString(row.id))}`}
                            prefetch
                          >
                            {ar ? 'عقد الإقامة' : 'Stay contract'}
                          </Link>
                        </div>
                      ) : section === 'bookings' && safeString(row.recordKind) === 'reservation' ? (
                        <div className="ops-action-group">
                          <Link
                            className="ops-action button button--quiet ops-action--primary"
                            href={`/${portal}/bookings/${encodeURIComponent(safeString(row.id))}`}
                            prefetch
                          >
                            {ar ? 'المستندات' : 'Documents'}
                          </Link>
                        </div>
                      ) : section === 'leasing' ? (
                        <div className="ops-action-group">
                          <LeasingNextActions
                            row={row}
                            ar={ar}
                            busy={busy}
                            onLifecycle={leaseLifecycle}
                            onRenew={(target) => {
                              const id = safeString(target.id);
                              if (!id) return;
                              router.push(`/${portal}/leasing/${encodeURIComponent(id)}/renew`);
                            }}
                          />
                        </div>
                      ) : null}
                    </article>
                  );
                })}
                {!filtered.length ? (
                  <div className="ops-empty">
                    <span className="ops-empty__mark" aria-hidden="true">
                      <BrandMark />
                    </span>
                    <strong>{emptyTitle}</strong>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </section>
      )}

      {accountingDetail ? (
        <ModalPortal>
          <div
            className="ops-modal"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeFinanceDetail();
            }}
          >
            <section
              className={`ops-modal__card ops-modal__card--wide accounting-detail-modal${financePrintDoc ? ' accounting-detail-modal--voucher' : ''}`}
              role="dialog"
              aria-modal="true"
              aria-labelledby="ops-accounting-detail-title"
            >
              <header>
                <h2 id="ops-accounting-detail-title">
                  {financePrintDoc
                    ? ar
                      ? financePrintDoc.titleAr
                      : financePrintDoc.titleEn
                    : financeDetailTitle(financeDetailSection, ar)}
                </h2>
                <button type="button" className="button button--quiet" onClick={closeFinanceDetail}>
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </header>
              {accountingDetailBusy ? (
                <p className="notice">{ar ? 'جاري تحميل التفاصيل…' : 'Loading details…'}</p>
              ) : (
                <div className="accounting-detail-body">
                  {financePrintDoc ? (
                    <div className="finance-voucher-preview">
                      <AccountingLetterheadDoc doc={financePrintDoc} locale={locale} />
                    </div>
                  ) : (
                    <>
                      <dl className="ops-mobile-card__meta">
                        <div>
                          <dt>
                            {financeDetailSection === 'invoices'
                              ? ar
                                ? 'رقم الفاتورة'
                                : 'Invoice'
                              : financeDetailSection === 'payments'
                                ? ar
                                  ? 'رقم الوصل / المرجع'
                                  : 'Receipt / reference'
                                : ar
                                  ? 'المرجع'
                                  : 'Reference'}
                          </dt>
                          <dd dir="ltr">
                            {financeSlipReference(accountingDetail, financeDetailSection) || '—'}
                          </dd>
                        </div>
                        {financeDetailSection === 'invoices' ? (
                          <>
                            <div>
                              <dt>{ar ? 'الحالة' : 'Status'}</dt>
                              <dd>{accountingDetail.status ? opsStatusLabel(safeString(accountingDetail.status), locale, definition.flow) : '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الإجمالي' : 'Total'}</dt>
                              <dd dir="ltr">
                                {formatMoney(
                                  safeString(accountingDetail.totalMinor) || '0',
                                  safeString(accountingDetail.currency) || 'OMR',
                                  locale,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt>{ar ? 'المدفوع' : 'Paid'}</dt>
                              <dd dir="ltr">
                                {formatMoney(
                                  safeString(accountingDetail.paidMinor) || '0',
                                  safeString(accountingDetail.currency) || 'OMR',
                                  locale,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الإصدار' : 'Issued'}</dt>
                              <dd>{safeString(accountingDetail.issuedOn) || '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الاستحقاق' : 'Due'}</dt>
                              <dd>{safeString(accountingDetail.dueOn) || '—'}</dd>
                            </div>
                          </>
                        ) : null}
                        {financeDetailSection === 'payments' ? (
                          <>
                            <div>
                              <dt>{ar ? 'النوع' : 'Kind'}</dt>
                              <dd>{accountingDetail.recordKind ? (ar ? opsValueLabel(safeString(accountingDetail.recordKind), locale) : safeString(accountingDetail.recordKind)) : '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الحالة' : 'Status'}</dt>
                              <dd>{accountingDetail.status ? opsStatusLabel(safeString(accountingDetail.status), locale, definition.flow) : '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'المبلغ' : 'Amount'}</dt>
                              <dd dir="ltr">
                                {formatMoney(
                                  safeString(accountingDetail.amountMinor) || '0',
                                  safeString(accountingDetail.currency) || 'OMR',
                                  locale,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الطريقة' : 'Method'}</dt>
                              <dd>{accountingDetail.method ? (ar ? opsValueLabel(safeString(accountingDetail.method), locale) : safeString(accountingDetail.method)) : '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الاستلام' : 'Received'}</dt>
                              <dd>
                                {safeString(accountingDetail.receivedAt) ||
                                  safeString(accountingDetail.dueOn) ||
                                  safeString(accountingDetail.issuedAt) ||
                                  '—'}
                              </dd>
                            </div>
                            {safeString(accountingDetail.bankName) ? (
                              <div>
                                <dt>{ar ? 'البنك' : 'Bank'}</dt>
                                <dd>{safeString(accountingDetail.bankName)}</dd>
                              </div>
                            ) : null}
                          </>
                        ) : null}
                        {financeDetailSection === 'expenses' ? (
                          <>
                            <div>
                              <dt>{ar ? 'البيان' : 'Description'}</dt>
                              <dd>{opsLocalizedText(safeString(accountingDetail.description), locale) || '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الفئة' : 'Category'}</dt>
                              <dd>{accountingDetail.category ? (ar ? opsValueLabel(safeString(accountingDetail.category), locale) : safeString(accountingDetail.category)) : '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'المبلغ' : 'Amount'}</dt>
                              <dd dir="ltr">
                                {formatMoney(
                                  safeString(accountingDetail.amountMinor) || '0',
                                  safeString(accountingDetail.currency) || 'OMR',
                                  locale,
                                )}
                              </dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الحالة' : 'Status'}</dt>
                              <dd>{accountingDetail.status ? opsStatusLabel(safeString(accountingDetail.status), locale, definition.flow) : '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'التاريخ' : 'Date'}</dt>
                              <dd>
                                {safeString(accountingDetail.issuedOn) ||
                                  safeString(accountingDetail.createdAt).slice(0, 10) ||
                                  '—'}
                              </dd>
                            </div>
                          </>
                        ) : null}
                        {financeDetailSection === 'accounting' ? (
                          <>
                            <div>
                              <dt>{ar ? 'التاريخ' : 'Date'}</dt>
                              <dd>
                                {safeString(accountingDetail.occurredOn) ||
                                  safeString(accountingDetail.createdAt).slice(0, 10) ||
                                  '—'}
                              </dd>
                            </div>
                            <div>
                              <dt>{ar ? 'البيان' : 'Description'}</dt>
                              <dd>
                                {opsLocalizedText(
                                  safeString(accountingDetail.description) ||
                                    safeString(accountingDetail.memo),
                                  locale,
                                ) || '—'}
                              </dd>
                            </div>
                            <div>
                              <dt>{ar ? 'الحالة' : 'Status'}</dt>
                              <dd>{accountingDetail.status ? opsStatusLabel(safeString(accountingDetail.status), locale, definition.flow) : '—'}</dd>
                            </div>
                            <div>
                              <dt>{ar ? 'النوع' : 'Kind'}</dt>
                              <dd>
                                {accountingKindLabel(
                                  safeString(accountingDetail.recordKind),
                                  ar,
                                  true,
                                )}
                              </dd>
                            </div>
                            {safeString(accountingDetail.recordKind) === 'deposit_retained' ? (
                              <>
                                <div>
                                  <dt>{ar ? 'المبلغ' : 'Amount'}</dt>
                                  <dd dir="ltr">
                                    {formatMoney(
                                      safeString(accountingDetail.amountMinor) || '0',
                                      safeString(accountingDetail.currency) || 'OMR',
                                      locale,
                                    )}
                                  </dd>
                                </div>
                                <div>
                                  <dt>{ar ? 'من تأمين مستلم' : 'Out of a deposit of'}</dt>
                                  <dd dir="ltr">
                                    {formatMoney(
                                      safeString(accountingDetail.depositMinor) || '0',
                                      safeString(accountingDetail.currency) || 'OMR',
                                      locale,
                                    )}
                                  </dd>
                                </div>
                                <div>
                                  <dt>
                                    {ar ? 'إيصال الاسترداد المرتبط' : 'Linked refund receipt'}
                                  </dt>
                                  <dd dir="ltr">
                                    {safeString(accountingDetail.refundReceiptNo) || '—'}
                                  </dd>
                                </div>
                              </>
                            ) : null}
                            {safeString(accountingDetail.recordKind) === 'reservation_deposit' ? (
                              <>
                                <div>
                                  <dt>{ar ? 'المبلغ' : 'Amount'}</dt>
                                  <dd dir="ltr">
                                    {formatMoney(
                                      safeString(accountingDetail.amountMinor) || '0',
                                      safeString(accountingDetail.currency) || 'OMR',
                                      locale,
                                    )}
                                  </dd>
                                </div>
                                <div>
                                  <dt>{ar ? 'العميل' : 'Client'}</dt>
                                  <dd>{safeString(accountingDetail.party) || '—'}</dd>
                                </div>
                                <div>
                                  <dt>{ar ? 'المزود' : 'Provider'}</dt>
                                  <dd>{accountingDetail.provider ? (ar ? opsValueLabel(safeString(accountingDetail.provider), locale) : safeString(accountingDetail.provider)) : '—'}</dd>
                                </div>
                              </>
                            ) : null}
                            {safeString(accountingDetail.recordKind) === 'stay_payment' ? (
                              <>
                                <div>
                                  <dt>{ar ? 'المبلغ' : 'Amount'}</dt>
                                  <dd dir="ltr">
                                    {formatMoney(
                                      safeString(accountingDetail.amountMinor) ||
                                        safeString(accountingDetail.debitMinor) ||
                                        '0',
                                      safeString(accountingDetail.currency) || 'OMR',
                                      locale,
                                    )}
                                  </dd>
                                </div>
                                <div>
                                  <dt>{ar ? 'المزود' : 'Provider'}</dt>
                                  <dd>{accountingDetail.provider ? (ar ? opsValueLabel(safeString(accountingDetail.provider), locale) : safeString(accountingDetail.provider)) : '—'}</dd>
                                </div>
                                <div>
                                  <dt>{ar ? 'الوصول / المغادرة' : 'Check-in / out'}</dt>
                                  <dd>
                                    {safeString(accountingDetail.checkInOn) || '—'} →{' '}
                                    {safeString(accountingDetail.checkOutOn) || '—'}
                                  </dd>
                                </div>
                              </>
                            ) : null}
                          </>
                        ) : null}
                      </dl>
                      {financeDetailSection === 'accounting' && accountingJournalLines.length ? (
                        <div className="data-table-wrap">
                          <table className="data-table">
                            <thead>
                              <tr>
                                <th>{ar ? 'الحساب' : 'Account'}</th>
                                <th>{ar ? 'مدين' : 'Debit'}</th>
                                <th>{ar ? 'دائن' : 'Credit'}</th>
                                <th>{ar ? 'بيان السطر' : 'Line memo'}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {accountingJournalLines.map((line, index) => (
                                <tr key={safeString(line.id) || String(index)}>
                                  <td>{ledgerAccountLabel(safeString(line.accountId))}</td>
                                  <td dir="ltr">
                                    {formatMoney(
                                      safeString(line.debitMinor) || '0',
                                      safeString(line.currency) ||
                                        safeString(accountingDetail.currency) ||
                                        'OMR',
                                      locale,
                                    )}
                                  </td>
                                  <td dir="ltr">
                                    {formatMoney(
                                      safeString(line.creditMinor) || '0',
                                      safeString(line.currency) ||
                                        safeString(accountingDetail.currency) ||
                                        'OMR',
                                      locale,
                                    )}
                                  </td>
                                  <td>{safeString(line.memo) || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                      {financeDetailSection === 'accounting' ? (
                        <p className="notice notice--info">
                          {ar
                            ? 'للميزان والأستاذ والكشوفات الضريبية استخدم Hisaby. هذا العرض تشغيلي من برنامج العقارات.'
                            : 'Use Hisaby for trial balance, full GL and tax statements. This view is operational from the property app.'}{' '}
                          <a href="https://hisaby.bhd-om.com" target="_blank" rel="noreferrer">
                            hisaby.bhd-om.com
                          </a>
                        </p>
                      ) : null}
                    </>
                  )}
                  <div className="form-actions finance-detail-print">
                    <button
                      type="button"
                      className="button button--primary"
                      onClick={printFinanceDetail}
                    >
                      {ar ? 'طباعة الوصل الرسمي' : 'Print official voucher'}
                    </button>
                    {(financeDetailSection === 'invoices' ||
                      (financeDetailSection === 'payments' &&
                        safeString(accountingDetail.recordKind) === 'receipt')) &&
                    accountingDetail.documentReady ? (
                      <button
                        type="button"
                        className="button button--quiet"
                        disabled={busy}
                        onClick={() =>
                          void downloadFinanceDocument(
                            financeDetailSection === 'invoices' ? 'invoice' : 'receipt',
                            safeString(accountingDetail.id),
                          )
                        }
                      >
                        {ar ? 'عرض PDF آمن' : 'View secure PDF'}
                      </button>
                    ) : null}
                    {financeDetailSection === 'accounting' &&
                    safeString(accountingDetail.recordKind) === 'stay_payment' &&
                    safeString(accountingDetail.bookingId) ? (
                      <Link
                        className="button button--quiet"
                        href={`/${portal}/stays/bookings/${encodeURIComponent(safeString(accountingDetail.bookingId))}`}
                        prefetch
                      >
                        {ar ? 'فتح الحجز' : 'Open booking'}
                      </Link>
                    ) : null}
                    {financeDetailSection === 'accounting' &&
                    safeString(accountingDetail.recordKind) === 'deposit_retained' &&
                    safeString(accountingDetail.bookingId) ? (
                      <Link
                        className="button button--quiet"
                        href={`/${portal}/accounting?focus=${encodeURIComponent(safeString(accountingDetail.bookingId))}#deposits`}
                        prefetch={false}
                        onClick={closeFinanceDetail}
                      >
                        {ar ? 'تسوية التأمين والإيصالات' : 'Deposit settlement & receipts'}
                      </Link>
                    ) : null}
                  </div>
                </div>
              )}
            </section>
          </div>
        </ModalPortal>
      ) : null}

      {propertyReportOpen ? (
        <PropertyPortfolioReportPanel
          locale={locale}
          offering={propertyOfferingFilter}
          records={propertyReportRecords}
          onClose={() => setPropertyReportOpen(false)}
        />
      ) : null}

      {listReportOpen ? (
        <ListReportPanel
          locale={locale}
          title={ar ? `تقرير ${definition.titleAr}` : `${definition.titleEn} report`}
          subtitle={
            ar
              ? `القائمة الحالية بعد التصفية · ${tableRows.length} سجل`
              : `Current filtered list · ${tableRows.length} rows`
          }
          columns={opsListReportColumns(definition.columns, locale)}
          rows={opsListReportRows(tableRows, definition.columns, locale, context, definition.flow)}
          onClose={() => setListReportOpen(false)}
        />
      ) : null}

      {leasingReportOpen ? (
        <ModalPortal onClose={() => !leasingReportBusy && setLeasingReportOpen(false)}>
          <div
            className="ops-modal"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !leasingReportBusy) {
                setLeasingReportOpen(false);
              }
            }}
          >
            <section
              className="ops-modal__card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="leasing-report-title"
            >
              <header>
                <div>
                  <span className="ops-kicker">BHD R · REPORT</span>
                  <h2 id="leasing-report-title">
                    {ar ? 'تنزيل تقرير التأجير' : 'Download leasing report'}
                  </h2>
                  <p>
                    {ar
                      ? 'اختر النوع: ملف Excel للتنزيل المباشر، أو تقرير PDF رسمي (شعار وباركود) ثم اختر طولي أو عرضي للتنزيل كملف حقيقي.'
                      : 'Choose a type: Excel for direct download, or an official PDF report (logo and barcode) then pick portrait or landscape for a real file download.'}
                  </p>
                </div>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={leasingReportBusy}
                  onClick={() => setLeasingReportOpen(false)}
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </header>
              <div className="form-actions">
                <button
                  type="button"
                  className="button button--primary"
                  disabled={leasingReportBusy || !tableRows.length}
                  onClick={() => {
                    void (async () => {
                      setLeasingReportBusy(true);
                      setError(null);
                      try {
                        const rows: LeasingPrintRow[] = tableRows.map((row) => {
                          const stateValue = safeString(row.state);
                          const stateLabel =
                            definition.flow.find((item) => item.value === stateValue) ?? null;
                          return {
                            reference:
                              safeString(row.reference) ||
                              safeString(row.contractId) ||
                              safeString(row.id),
                            property: safeString(row.property),
                            unit: safeString(row.unit),
                            owner: safeString(row.owner),
                            tenant: safeString(row.tenant),
                            state: stateLabel
                              ? ar
                                ? stateLabel.ar
                                : stateLabel.en
                              : stateValue || '—',
                            startsOn: safeString(row.startsOn).slice(0, 10) || '—',
                            endsOn: safeString(row.endsOn).slice(0, 10) || '—',
                            rent: moneyFromRecord(row, 'rentMinor', locale),
                          };
                        });
                        const issued = await browserNextMutation<{
                          token: string;
                          reportPath: string;
                        }>('/api/owner/leasing/report', {
                          method: 'POST',
                          body: JSON.stringify({
                            locale,
                            title: ar ? 'تقرير إدارة التأجير' : 'Leasing management report',
                            rows,
                          }),
                        });
                        setLeasingReportOpen(false);
                        window.location.assign(issued.reportPath);
                      } catch (caught) {
                        setError(
                          caught instanceof Error && caught.message
                            ? caught.message
                            : ar
                              ? 'تعذّر إنشاء تقرير PDF.'
                              : 'Could not create the PDF report.',
                        );
                      } finally {
                        setLeasingReportBusy(false);
                      }
                    })();
                  }}
                >
                  {leasingReportBusy
                    ? ar
                      ? 'جارٍ التجهيز…'
                      : 'Preparing…'
                    : ar
                      ? 'تقرير PDF (رسمي)'
                      : 'PDF report (official)'}
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  disabled={leasingReportBusy || !tableRows.length}
                  onClick={() => {
                    void (async () => {
                      setLeasingReportBusy(true);
                      setError(null);
                      try {
                        const rows: LeasingPrintRow[] = tableRows.map((row) => {
                          const stateValue = safeString(row.state);
                          const stateLabel =
                            definition.flow.find((item) => item.value === stateValue) ?? null;
                          return {
                            reference:
                              safeString(row.reference) ||
                              safeString(row.contractId) ||
                              safeString(row.id),
                            property: safeString(row.property),
                            unit: safeString(row.unit),
                            owner: safeString(row.owner),
                            tenant: safeString(row.tenant),
                            state: stateLabel
                              ? ar
                                ? stateLabel.ar
                                : stateLabel.en
                              : stateValue || '—',
                            startsOn: safeString(row.startsOn).slice(0, 10) || '—',
                            endsOn: safeString(row.endsOn).slice(0, 10) || '—',
                            rent: moneyFromRecord(row, 'rentMinor', locale),
                          };
                        });
                        const issued = await browserNextMutation<{ token: string }>(
                          '/api/owner/leasing/report',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              locale,
                              title: ar ? 'تقرير إدارة التأجير' : 'Leasing management report',
                              rows,
                            }),
                          },
                        );
                        const response = await fetch(
                          `/api/owner/leasing/report?token=${encodeURIComponent(issued.token)}&format=xlsx`,
                          { credentials: 'same-origin', cache: 'no-store' },
                        );
                        if (!response.ok) throw new Error('download_failed');
                        const blob = await response.blob();
                        const url = URL.createObjectURL(blob);
                        const anchor = document.createElement('a');
                        anchor.href = url;
                        anchor.download = `bhd-r-leasing-${new Date().toISOString().slice(0, 10)}.xlsx`;
                        anchor.rel = 'noopener';
                        document.body.appendChild(anchor);
                        anchor.click();
                        anchor.remove();
                        window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
                        setLeasingReportOpen(false);
                      } catch {
                        setError(ar ? 'تعذّر تنزيل ملف Excel.' : 'Could not download Excel.');
                      } finally {
                        setLeasingReportBusy(false);
                      }
                    })();
                  }}
                >
                  {ar ? 'تنزيل Excel' : 'Download Excel'}
                </button>
              </div>
            </section>
          </div>
        </ModalPortal>
      ) : null}

      {showCreate ? (
        <ModalPortal onClose={closeCreate}>
          <div
            className="ops-modal ops-modal--create"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) closeCreate();
            }}
          >
            <section
              className="ops-modal__card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ops-create-title"
            >
              <header>
                <div>
                  <span className="ops-kicker">
                    {section === 'api-keys'
                      ? ar
                        ? 'تكامل BHD R'
                        : 'BHD R integration'
                      : ar
                        ? 'سير العمل'
                        : 'BHD R WORKFLOW'}
                  </span>
                  <h2 id="ops-create-title">{ar ? definition.createAr : definition.createEn}</h2>
                </div>
                <button type="button" onClick={closeCreate} aria-label={ar ? 'إغلاق' : 'Close'}>
                  ×
                </button>
              </header>
              {apiKeySecret ? (
                <div className="api-key-secret" role="status">
                  <strong>{ar ? 'انسخ المفتاح السري الآن' : 'Copy the secret key now'}</strong>
                  <p>
                    {ar
                      ? 'لن تُعرض هذه القيمة مرة أخرى بعد إغلاق النافذة. احفظها في Hisaby أو مدير أسرار فوراً.'
                      : 'This value will not be shown again after closing. Save it in Hisaby or a secrets manager now.'}
                  </p>
                  <code dir="ltr">{apiKeySecret}</code>
                  <div className="form-actions">
                    <button
                      className="button button--primary"
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(apiKeySecret).then(
                          () => setApiKeyCopied(true),
                          () => setApiKeyCopied(false),
                        );
                      }}
                    >
                      {apiKeyCopied
                        ? ar
                          ? 'تم النسخ'
                          : 'Copied'
                        : ar
                          ? 'نسخ المفتاح'
                          : 'Copy key'}
                    </button>
                    <button
                      className="button button--quiet"
                      type="button"
                      onClick={() => {
                        setApiKeyCopied(false);
                        closeCreate();
                      }}
                    >
                      {ar ? 'إغلاق' : 'Close'}
                    </button>
                  </div>
                </div>
              ) : section === 'leasing' ? (
                <LeasingConvertPanel
                  portal={portal}
                  locale={locale}
                  vacantUnits={[...(context.vacantUnits ?? []), ...(context.units ?? [])]}
                  tenants={
                    (context.tenants?.length ? context.tenants : context.parties) as Array<{
                      id: string;
                      displayName?: string;
                      name?: string;
                      nameAr?: string;
                      nameEn?: string;
                      type?: string;
                      email?: string | null;
                      phone?: string | null;
                    }>
                  }
                  reservations={context.confirmedReservations ?? []}
                  {...(prefillReservationId ? { prefillReservationId } : {})}
                  onDone={() => {
                    closeCreate();
                    refreshWorkspace();
                  }}
                  onCancel={closeCreate}
                />
              ) : section === 'bookings' ? (
                <OwnerBookingInvitePanel
                  portal={portal}
                  locale={locale}
                  initialMode={bookingPurposeTab === 'sale' ? 'sale' : 'rent'}
                  vacantUnits={[...(context.vacantUnits ?? [])]}
                  tenants={
                    (context.tenants?.length ? context.tenants : context.parties) as Array<{
                      id: string;
                      displayName?: string;
                      name?: string;
                      nameAr?: string;
                      nameEn?: string;
                      type?: string;
                      email?: string | null;
                      phone?: string | null;
                    }>
                  }
                  onDone={() => {
                    closeCreate();
                    refreshWorkspace();
                  }}
                  onCancel={closeCreate}
                />
              ) : (
                <form onSubmit={(event) => void submitCreate(event)}>
                  <div className="form-grid">
                    <CreateFields
                      section={section}
                      locale={locale}
                      context={context}
                      prefillUnitId={prefillUnitId}
                      prefillReservationId={prefillReservationId}
                      prefillTenantId={prefillTenantId}
                    />
                  </div>
                  {error ? (
                    <div className="notice notice--error" role="alert">
                      {opsErrorLabel(error, locale)}
                    </div>
                  ) : null}
                  <div className="form-actions">
                    <button className="button button--quiet" type="button" onClick={closeCreate}>
                      {ar ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button className="button button--primary" type="submit" disabled={busy}>
                      {busy
                        ? ar
                          ? 'جارٍ الحفظ…'
                          : 'Saving…'
                        : section === 'api-keys'
                          ? ar
                            ? 'إنشاء المفتاح'
                            : 'Create key'
                          : ar
                            ? 'حفظ وبدء سير العمل'
                            : 'Save & start workflow'}
                    </button>
                  </div>
                </form>
              )}
            </section>
          </div>
        </ModalPortal>
      ) : null}

      {revokeKeyRow ? (
        <ModalPortal>
          <div
            className="ops-modal"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                setRevokeKeyRow(null);
                setRevokeTotp('');
              }
            }}
          >
            <section
              className="ops-modal__card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ops-revoke-key-title"
            >
              <header>
                <div>
                  <span className="ops-kicker">{ar ? 'أمان التكامل' : 'Integration security'}</span>
                  <h2 id="ops-revoke-key-title">{ar ? 'إلغاء مفتاح API' : 'Revoke API key'}</h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRevokeKeyRow(null);
                    setRevokeTotp('');
                  }}
                  aria-label={ar ? 'إغلاق' : 'Close'}
                >
                  ×
                </button>
              </header>
              <p>
                {ar
                  ? `سيتم إيقاف المفتاح «${safeString(revokeKeyRow.name) || safeString(revokeKeyRow.prefix)}» فوراً. أي تكامل يستخدمه (مثل Hisaby) سيفشل حتى تُنشئ مفتاحاً جديداً.`
                  : `Key “${safeString(revokeKeyRow.name) || safeString(revokeKeyRow.prefix)}” will stop immediately. Partners using it (e.g. Hisaby) will fail until you create a new key.`}
              </p>
              <div className="form-grid">
                <Input
                  name="revokeTotp"
                  label={
                    ar ? 'رمز التحقق الثنائي TOTP (إن كان مفعّلاً)' : 'TOTP code (when enabled)'
                  }
                  value={revokeTotp}
                  onChange={(event) => setRevokeTotp(event.target.value)}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                />
              </div>
              {error ? (
                <div className="notice notice--error" role="alert">
                  {opsErrorLabel(error, locale)}
                </div>
              ) : null}
              <div className="form-actions">
                <button
                  className="button button--quiet"
                  type="button"
                  onClick={() => {
                    setRevokeKeyRow(null);
                    setRevokeTotp('');
                  }}
                >
                  {ar ? 'تراجع' : 'Cancel'}
                </button>
                <button
                  className="button button--primary"
                  type="button"
                  disabled={busy}
                  onClick={() => void revokeApiKey(revokeKeyRow, revokeTotp)}
                >
                  {busy
                    ? ar
                      ? 'جارٍ الإلغاء…'
                      : 'Revoking…'
                    : ar
                      ? 'تأكيد الإلغاء'
                      : 'Confirm revoke'}
                </button>
              </div>
            </section>
          </div>
        </ModalPortal>
      ) : null}
    </div>
  );
}
