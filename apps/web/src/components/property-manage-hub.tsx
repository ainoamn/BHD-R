'use client';

import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { BadgeChips } from '@/components/badges/badge-chips';
import { PropertySectionRecords } from '@/components/property-section-records';
import { PropertyUtilityAlert } from '@/components/property-utility-alert';
import { PropertyUtilityPanel } from '@/components/property-utility-panel';
import { PropertyViewingContactCard } from '@/components/property-viewing-contact-card';
import type { BadgeChip } from '@/lib/badges-shared';
import type { PropertyRecordSection } from '@/lib/property-records-neon';
import { clearBrowserCsrfCache, fetchBrowserCsrfToken } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { formatListingLocation } from '@/lib/listing-card-copy';
import { listingPurposeCaption, occupancyLabel } from '@/lib/listing-purpose-display';
import {
  aggregateOfferingChannels,
  offeringChannelBadgeLabel,
  offeringChannelLabel,
  offeringChannelTone,
} from '@/lib/property-offering-channels';
import { inferUnitKind, unitKindLabel } from '@/lib/unit-identity';
import { depositForMode } from '@/lib/booking-deposit';
import { offeringModesFromListingPurpose } from '@/lib/unit-offering-modes';
import { Icon, type IconName } from '@/components/pmh-icon';
import type { ManagedProperty } from '@/components/property-detail-manager';
import type { AccountingSettings } from '@/lib/accounting-integrity';
import {
  isRentBankAccountComplete,
  resolveRentBankAccount,
} from '@/lib/accounting-integrity';
import type { PropertyOpsPulse } from '@/lib/property-ops-pulse-neon';

type HubUnit = ManagedProperty['units'][number];

/** Sections shown inside the property page, narrowed to this property. */
const HUB_SECTIONS = [
  'bookings',
  'contracts',
  'leasing',
  'sales',
  'maintenance',
  'invoices',
  'accounting',
] as const satisfies readonly PropertyRecordSection[];
type HubSection = (typeof HUB_SECTIONS)[number];

/** What the viewer's role opens on this page; the server enforces the same rules. */
export type PropertyHubAccess = {
  sections: readonly PropertyRecordSection[];
  edit: boolean;
  archive: boolean;
  stays: boolean;
  terms: boolean;
  finance: boolean;
};

const FULL_HUB_ACCESS: PropertyHubAccess = {
  sections: HUB_SECTIONS,
  edit: true,
  archive: true,
  stays: true,
  terms: true,
  finance: true,
};

function parseHubSection(value: string | null): HubSection | null {
  return (HUB_SECTIONS as readonly string[]).includes(value ?? '') ? (value as HubSection) : null;
}

/** Which booking deposits a unit needs: rent (monthly/yearly) and/or purchase. */
function depositNeeds(unit: HubUnit): { rent: boolean; sale: boolean } {
  const modes = unit.offeringModes ?? offeringModesFromListingPurpose(unit.listingPurpose);
  return {
    rent: modes.includes('monthly') || modes.includes('yearly'),
    sale: modes.includes('sale'),
  };
}

function stayStatusLabel(status: string, ar: boolean): string {
  const map: Record<string, [string, string]> = {
    payment_pending: ['بانتظار الدفع', 'Payment pending'],
    request_pending: ['بانتظار الاعتماد', 'Request pending'],
    confirmed: ['مؤكّد', 'Confirmed'],
    pre_arrival: ['قبل الوصول', 'Pre-arrival'],
    checked_in: ['تم الوصول', 'Checked in'],
    checked_out: ['تم المغادرة', 'Checked out'],
    closed: ['مغلق', 'Closed'],
    cancelled: ['ملغى', 'Cancelled'],
    expired: ['منتهي', 'Expired'],
  };
  const pair = map[status];
  return pair ? (ar ? pair[0] : pair[1]) : status;
}

function lifecycleLabel(status: string, ar: boolean): { text: string; tone: string } {
  switch (status) {
    case 'active':
      return { text: ar ? 'نشط' : 'Active', tone: 'ready' };
    case 'draft':
      return { text: ar ? 'مسودة' : 'Draft', tone: 'warn' };
    case 'inactive':
      return { text: ar ? 'غير نشط' : 'Inactive', tone: 'muted' };
    case 'archived':
      return { text: ar ? 'مؤرشف' : 'Archived', tone: 'muted' };
    default:
      return { text: status, tone: 'muted' };
  }
}

function contractStatusLabel(status: string, ar: boolean): string {
  const map: Record<string, [string, string]> = {
    draft: ['مسودة', 'Draft'],
    sent: ['مُرسل للتوقيع', 'Sent'],
    partially_signed: ['موقّع جزئياً', 'Partially signed'],
    signed: ['موقّع', 'Signed'],
    void: ['ملغى', 'Void'],
    terminated: ['منتهي', 'Terminated'],
    active: ['ساري', 'Active'],
    pending_start: ['بانتظار البدء', 'Pending start'],
    ended: ['منتهي', 'Ended'],
    cancelled: ['ملغى', 'Cancelled'],
  };
  const pair = map[status];
  return pair ? (ar ? pair[0] : pair[1]) : status;
}

const CATEGORY_LABELS: Record<string, [string, string]> = {
  apartment: ['شقة', 'Apartment'],
  villa: ['فيلا', 'Villa'],
  building: ['مبنى', 'Building'],
  office: ['مكتب', 'Office'],
  shop: ['محل', 'Shop'],
  warehouse: ['مستودع', 'Warehouse'],
  land: ['أرض', 'Land'],
  other: ['أخرى', 'Other'],
};

function Card({
  title,
  icon,
  link,
  children,
  className,
}: {
  title: string;
  icon: IconName;
  link?: { href: string; label: string } | undefined;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className ? `pmh-card ${className}` : 'pmh-card'}>
      <header className="pmh-card__head">
        <h2>
          <span className="pmh-card__icon">
            <Icon name={icon} />
          </span>
          {title}
        </h2>
        {link ? (
          <Link className="pmh-card__link" href={link.href} prefetch>
            {link.label}
          </Link>
        ) : null}
      </header>
      {children}
    </section>
  );
}

export function PropertyManageHub({
  property,
  locale,
  portal,
  staysEnabled = false,
  opsPulse,
  access = FULL_HUB_ACCESS,
  badges,
}: {
  property: ManagedProperty;
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  staysEnabled?: boolean;
  opsPulse?: PropertyOpsPulse | null;
  access?: PropertyHubAccess;
  badges?: readonly BadgeChip[] | undefined;
}) {
  const router = useRouter();
  const ar = locale === 'ar';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rentBankMissing, setRentBankMissing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/owner/accounting/settings', { credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { settings?: AccountingSettings };
        if (cancelled || !data.settings) return;
        const bank = resolveRentBankAccount(data.settings.bankAccounts, property.id);
        setRentBankMissing(!isRentBankAccountComplete(bank));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [property.id]);

  useEffect(() => {
    const root = rootRef.current;
    const chrome = document.querySelector<HTMLElement>('.portal-chrome');
    if (!root || !chrome) return;
    const apply = () => root.style.setProperty('--pmh-sticky-top', `${chrome.offsetHeight}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(chrome);
    return () => observer.disconnect();
  }, []);

  const requestedSection = parseHubSection(useSearchParams().get('section'));
  const activeSection =
    requestedSection && access.sections.includes(requestedSection) ? requestedSection : null;
  const base = `/${portal}`;
  const propertyId = encodeURIComponent(property.id);
  const publicPath = `/${locale}/properties/${property.id}`;
  const pageHref = `${base}/properties/${property.id}`;
  const editHref = `${pageHref}/edit`;
  const staysSetupHref = `${base}/stays/setup?propertyId=${propertyId}`;
  const sectionHref = (section: HubSection) => `${pageHref}?section=${section}`;
  const bookingsHref = sectionHref('bookings');
  const contractsHref = sectionHref('contracts');
  const accountingHref = sectionHref('accounting');

  /** Swap the in-page view without a server round-trip; Next keeps useSearchParams in sync. */
  const openSection = (event: MouseEvent<HTMLAnchorElement>, section: HubSection | null) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    if (section !== activeSection) {
      window.history.pushState(
        null,
        '',
        `${window.location.pathname}${section ? `?section=${section}` : ''}`,
      );
    }
    window.scrollTo({ top: 0 });
  };

  const name = ar ? property.nameAr || property.nameEn : property.nameEn || property.nameAr;
  const status = lifecycleLabel(property.status, ar);
  const archived = property.status === 'archived';
  const publishedUnits = property.units.filter((unit) => unit.listingEnabled).length;
  const unpublishedUnits = property.units.length - publishedUnits;
  const primaryUnit = property.units[0];
  const currency = primaryUnit?.currency ?? property.defaultCurrency;
  const primaryNeeds = primaryUnit ? depositNeeds(primaryUnit) : { rent: false, sale: false };
  const depositFacts = (['rent', 'sale'] as const)
    .filter((mode) => primaryNeeds[mode])
    .map((mode) => {
      const amount = primaryUnit
        ? depositForMode(mode, primaryUnit.depositMinor, primaryUnit.saleDepositMinor)
        : null;
      return {
        mode,
        label:
          mode === 'rent'
            ? ar
              ? 'عربون حجز التأجير'
              : 'Rent booking deposit'
            : ar
              ? 'عربون حجز الشراء'
              : 'Purchase booking deposit',
        value: amount ? formatMoney(amount, currency, locale) : null,
      };
    });
  const cover = useMemo(
    () =>
      [...(property.gallery ?? [])].sort((a, b) => a.position - b.position).find((item) => item.url)
        ?.url ?? null,
    [property.gallery],
  );
  const addressLine = property.address
    ? formatListingLocation({
        governorate: property.address.governorate,
        wilayat: property.address.wilayat,
        city: property.address.city,
        area: property.address.area,
        street: property.address.street,
      })
    : '';
  const currentOwner =
    property.ownership.find((row) => !row.endsOn)?.partyName ??
    property.ownerPartyName ??
    property.ownership[0]?.partyName ??
    null;
  const categoryPair = CATEGORY_LABELS[property.category];
  const kindLabel =
    property.kind === 'multi_unit'
      ? ar
        ? 'مبنى متعدد الوحدات'
        : 'Multi-unit building'
      : categoryPair
        ? ar
          ? categoryPair[0]
          : categoryPair[1]
        : property.category;

  const pulse = opsPulse ?? null;
  const liveStayCount =
    pulse?.stayBookings.filter((row) =>
      ['confirmed', 'pre_arrival', 'checked_in', 'payment_pending', 'request_pending'].includes(
        row.status,
      ),
    ).length ?? 0;
  const liveLeaseCount =
    pulse?.leases.filter((row) => ['active', 'pending_start', 'draft'].includes(row.status))
      .length ?? 0;
  const offeringSummary = useMemo(() => {
    const stayUnitIds = new Set(pulse?.stayUnitIds ?? []);
    return aggregateOfferingChannels(
      property.units.map((unit) => ({
        purpose: unit.listingPurpose,
        hasDailyStay: stayUnitIds.has(unit.id),
      })),
    );
  }, [property.units, pulse?.stayUnitIds]);
  const showOfferingCounts = property.kind === 'multi_unit' && property.units.length > 1;

  const alerts = useMemo(() => {
    const items: Array<{ text: string; href?: string }> = [];
    if (property.status === 'archived') {
      items.push({
        text: ar ? 'العقار مؤرشف — الإعلانات متوقفة.' : 'Property is archived — listings are off.',
      });
    }
    if (!property.gallery?.length) {
      items.push({
        text: ar ? 'لا صور في المعرض بعد.' : 'Gallery has no photos yet.',
        href: editHref,
      });
    }
    if (unpublishedUnits > 0) {
      items.push({
        text: ar
          ? `${unpublishedUnits} وحدة غير منشورة للجمهور.`
          : `${unpublishedUnits} unit(s) not published publicly.`,
        href: editHref,
      });
    }
    const missingDeposit = property.units.filter((unit) => {
      const needs = depositNeeds(unit);
      return (
        (needs.rent && !depositForMode('rent', unit.depositMinor, unit.saleDepositMinor)) ||
        (needs.sale && !depositForMode('sale', unit.depositMinor, unit.saleDepositMinor))
      );
    }).length;
    if (missingDeposit > 0) {
      items.push({
        text: ar
          ? 'حدّد عربون حجز التأجير وعربون حجز الشراء من تعديل العقار ← الوحدات حتى يعمل زر «احجز الآن».'
          : 'Set the rent and purchase booking deposits under Edit property → Units so Book now works.',
        href: editHref,
      });
    }
    if (!property.address) {
      items.push({
        text: ar ? 'عنوان العقار غير مكتمل.' : 'Property address is incomplete.',
        href: editHref,
      });
    }
    if (rentBankMissing) {
      items.push({
        text: ar
          ? 'نقص في بيانات العقار: أضف حساباً بنكياً مكتملًا لمستفيد شيكات الإيجار (الاسم، البنك، رقم الحساب) من الحسابات واربطه بهذا العقار.'
          : 'Property data gap: add a complete rent cheque payee bank account (name, bank, account number) in Accounting and link it to this property.',
        href: `${base}/accounting?tab=settings`,
      });
    }
    if (liveStayCount > 0) {
      items.push({
        text: ar
          ? `${liveStayCount} حجوزات إقامة يومية نشطة أو بانتظار إجراء.`
          : `${liveStayCount} active or pending daily stay booking(s).`,
        href: bookingsHref,
      });
    }
    const refundDecisions = pulse?.depositRefunds.decision ?? 0;
    if (refundDecisions > 0) {
      items.push({
        text: ar
          ? `${refundDecisions} استرداد تأمين بانتظار قرارك (موافقة أو رفض) لإغلاق الحجز نهائياً.`
          : `${refundDecisions} deposit refund(s) awaiting your decision to fully close the booking.`,
        href: bookingsHref,
      });
    }
    const refundTransfers = pulse?.depositRefunds.transfer ?? 0;
    if (refundTransfers > 0) {
      items.push({
        text: ar
          ? `${refundTransfers} تأمين معتمد لدى المحاسب للتحويل من «الحسابات».`
          : `${refundTransfers} approved deposit(s) with the accountant to transfer from Accounting.`,
        href: accountingHref,
      });
    }
    if ((pulse?.contracts.length ?? 0) > 0) {
      items.push({
        text: ar
          ? `${pulse!.contracts.length} عقود مرتبطة بوحدات هذا العقار.`
          : `${pulse!.contracts.length} contract(s) linked to this property’s units.`,
        href: contractsHref,
      });
    }
    const canFollow = (href: string): boolean => {
      if (href === editHref) return access.edit;
      const section = parseHubSection(new URLSearchParams(href.split('?')[1]).get('section'));
      return !section || access.sections.includes(section);
    };
    // A link the viewer cannot open stays as plain text.
    return items.map((item) => (item.href && !canFollow(item.href) ? { text: item.text } : item));
  }, [
    access,
    accountingHref,
    ar,
    base,
    bookingsHref,
    contractsHref,
    editHref,
    liveStayCount,
    property,
    pulse,
    rentBankMissing,
    unpublishedUnits,
  ]);

  async function runLifecycle(action: 'archive' | 'restore' | 'purge') {
    const once = async (csrfToken: string) =>
      fetch(`/api/owner/properties/${encodeURIComponent(property.id)}/lifecycle`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify({ action }),
        signal: AbortSignal.timeout(45_000),
      });

    clearBrowserCsrfCache();
    let csrfToken = await fetchBrowserCsrfToken(true);
    let response = await once(csrfToken);
    if (response.status === 403) {
      clearBrowserCsrfCache();
      csrfToken = await fetchBrowserCsrfToken(true);
      response = await once(csrfToken);
    }
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        error?: { message?: string; messageAr?: string };
      } | null;
      throw new Error(payload?.error?.messageAr ?? payload?.error?.message ?? 'تعذر تنفيذ الإجراء');
    }
  }

  async function archiveOrRestore() {
    const restoring = property.status === 'archived';
    if (
      !restoring &&
      !window.confirm(
        ar
          ? 'هل تريد أرشفة العقار وإيقاف كل إعلاناته؟'
          : 'Archive the property and unpublish every listing?',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runLifecycle(restoring ? 'restore' : 'archive');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  async function purgePermanently() {
    if (property.status !== 'archived') return;
    if (
      !window.confirm(
        ar
          ? 'حذف نهائي لا يمكن التراجع عنه. يُسمح فقط للعقارات المؤرشفة بلا عقود. هل تريد المتابعة؟'
          : 'Permanent delete cannot be undone. Only archived properties without leases are allowed. Continue?',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await runLifecycle('purge');
      router.push(`${base}/properties`);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  const actions: Array<{
    href: string;
    label: string;
    icon: IconName;
    primary?: boolean;
    external?: boolean;
    section?: HubSection;
  }> = [
    ...(!archived
      ? [
          {
            href: editHref,
            label: ar ? 'تعديل العقار' : 'Edit property',
            icon: 'edit' as const,
            primary: true,
          },
        ]
      : []),
    { href: publicPath, label: ar ? 'عرض للجمهور' : 'Public listing', icon: 'eye', external: true },
    ...(staysEnabled
      ? [
          {
            href: staysSetupHref,
            label: ar ? 'الإقامة اليومية' : 'Daily stay',
            icon: 'sun' as const,
          },
        ]
      : []),
    {
      href: bookingsHref,
      label: ar ? 'الحجوزات والمعاينات' : 'Bookings & viewings',
      icon: 'calendar',
      section: 'bookings',
    },
    { href: contractsHref, label: ar ? 'العقود' : 'Contracts', icon: 'file', section: 'contracts' },
    {
      href: `${pageHref}/terms`,
      label: ar ? 'الشروط والأحكام' : 'Terms & conditions',
      icon: 'scale',
    },
    {
      href: sectionHref('leasing'),
      label: ar ? 'التأجير' : 'Leasing',
      icon: 'key',
      section: 'leasing',
    },
    { href: sectionHref('sales'), label: ar ? 'البيع' : 'Sales', icon: 'tag', section: 'sales' },
    {
      href: sectionHref('maintenance'),
      label: ar ? 'الصيانة' : 'Maintenance',
      icon: 'wrench',
      section: 'maintenance',
    },
    {
      href: sectionHref('invoices'),
      label: ar ? 'الفواتير' : 'Invoices',
      icon: 'receipt',
      section: 'invoices',
    },
    {
      href: sectionHref('accounting'),
      label: ar ? 'الحسابات' : 'Accounting',
      icon: 'chart',
      section: 'accounting',
    },
  ];
  const visibleActions = actions.filter((action) =>
    action.section
      ? access.sections.includes(action.section)
      : action.href === editHref
        ? access.edit
        : action.href === staysSetupHref
          ? access.stays
          : action.href === `${pageHref}/terms`
            ? access.terms
            : true,
  );

  const stats: Array<{ label: string; value: number; icon: IconName; hint?: string }> = [
    {
      label: ar ? 'الوحدات' : 'Units',
      value: property.units.length,
      icon: 'home',
      hint: ar ? `${publishedUnits} منشورة` : `${publishedUnits} published`,
    },
    {
      label: ar ? 'إقامات نشطة' : 'Live stays',
      value: liveStayCount,
      icon: 'calendar',
    },
    {
      label: ar ? 'عقود وإيجارات' : 'Leases',
      value: liveLeaseCount || pulse?.leases.length || 0,
      icon: 'file',
    },
    {
      label: ar ? 'الصور' : 'Photos',
      value: property.gallery?.length ?? 0,
      icon: 'image',
    },
  ];

  const financeRows: Array<{
    label: string;
    rows: Array<{ currency: string; amountMinor: string }>;
  }> = [
    {
      label: ar ? 'محصّل الإقامات اليومية' : 'Daily stay collected',
      rows: pulse?.finance.stayCollectedMinorByCurrency ?? [],
    },
    {
      label: ar ? 'محصّل فواتير الإيجار' : 'Lease invoices collected',
      rows: pulse?.finance.leaseCollectedMinorByCurrency ?? [],
    },
    {
      label: ar ? 'فواتير إيجار مفتوحة' : 'Open lease invoices',
      rows: pulse?.finance.leaseInvoiceOpenMinorByCurrency ?? [],
    },
  ];
  const succeededPayments =
    pulse?.stayPayments.filter((payment) => payment.status === 'succeeded').slice(0, 5) ?? [];
  const sortedUnits = useMemo(
    () => [...property.units].sort((a, b) => a.code.localeCompare(b.code)),
    [property.units],
  );
  return (
    <div className="form-shell property-manage-hub pmh" ref={rootRef}>
      <nav className="pmh-actionbar" aria-label={ar ? 'إجراءات هذا العقار' : 'Property actions'}>
        <Link
          className="pmh-actionbar__back"
          href={`${base}/properties?mode=manage`}
          prefetch
          scroll={false}
          aria-label={ar ? 'العودة لإدارة العقارات' : 'Back to manage properties'}
          title={ar ? 'العودة لإدارة العقارات' : 'Back to manage properties'}
        >
          <Icon name="back" />
        </Link>
        <Link
          className="pmh-actionbar__title"
          href={pageHref}
          scroll={false}
          aria-current={activeSection ? undefined : 'page'}
          title={ar ? 'نظرة عامة على العقار' : 'Property overview'}
          onClick={(event) => openSection(event, null)}
        >
          <small>{ar ? 'إجراءات هذا العقار' : 'Property actions'}</small>
          <strong>{name}</strong>
        </Link>
        <div className="pmh-actionbar__list">
          {visibleActions.map((action) =>
            action.section ? (
              <Link
                key={action.href}
                className={
                  action.section === activeSection ? 'pmh-action pmh-action--active' : 'pmh-action'
                }
                href={action.href}
                scroll={false}
                aria-current={action.section === activeSection ? 'page' : undefined}
                onClick={(event) => openSection(event, action.section ?? null)}
              >
                <Icon name={action.icon} />
                <span>{action.label}</span>
              </Link>
            ) : action.external ? (
              <a
                key={action.href}
                className="pmh-action"
                href={action.href}
                target="_blank"
                rel="noreferrer"
              >
                <Icon name={action.icon} />
                <span>{action.label}</span>
              </a>
            ) : (
              <Link
                key={action.href}
                className={action.primary ? 'pmh-action pmh-action--primary' : 'pmh-action'}
                href={action.href}
                prefetch
                scroll={false}
              >
                <Icon name={action.icon} />
                <span>{action.label}</span>
              </Link>
            ),
          )}
        </div>
      </nav>

      {error ? (
        <div className="notice notice--error" role="alert">
          {error}
        </div>
      ) : null}

      {activeSection ? (
        <PropertySectionRecords
          key={activeSection}
          portal={portal}
          propertyId={property.id}
          section={activeSection}
          locale={locale}
        />
      ) : (
        <>
          <PropertyViewingContactCard propertyId={property.id} locale={locale} />
          <section className="pmh-hero">
            <div className="pmh-hero__media">
              {cover ? (
                <img src={cover} alt="" decoding="async" fetchPriority="high" />
              ) : (
                <Link className="pmh-hero__media-empty" href={editHref} prefetch>
                  <Icon name="image" />
                  <span>{ar ? 'أضف صور العقار' : 'Add property photos'}</span>
                </Link>
              )}
            </div>
            <div className="pmh-hero__body">
              <div className="pmh-hero__chips">
                <span className={`pmh-badge pmh-badge--${status.tone}`}>{status.text}</span>
                <span className="pmh-chip">{kindLabel}</span>
                {property.serialNumber ? (
                  <span className="pmh-chip pmh-chip--mono" dir="ltr">
                    {property.serialNumber}
                  </span>
                ) : null}
              </div>
              {offeringSummary.channels.length ? (
                <div
                  className="ops-channel-badges pmh-offering-badges"
                  aria-label={ar ? 'نوع العرض' : 'Offering'}
                >
                  {offeringSummary.channels.map((channel) => (
                    <span
                      key={channel}
                      className={`status-pill status-pill--${offeringChannelTone(channel)}`}
                      title={
                        showOfferingCounts
                          ? ar
                            ? `${offeringChannelLabel(channel, locale)} — ${offeringSummary.counts[channel] ?? 0} من ${property.units.length} وحدات`
                            : `${offeringChannelLabel(channel, locale)} — ${offeringSummary.counts[channel] ?? 0} of ${property.units.length} units`
                          : undefined
                      }
                    >
                      {offeringChannelBadgeLabel(
                        channel,
                        locale,
                        showOfferingCounts ? offeringSummary.counts[channel] : undefined,
                      )}
                    </span>
                  ))}
                </div>
              ) : null}
              <h1>{name}</h1>
              <BadgeChips
                badges={badges}
                locale={locale}
                labelled
                size={22}
                max={4}
                className="property-360__badges"
              />
              {addressLine ? (
                <p className="pmh-hero__address">
                  <Icon name="pin" />
                  <span>{addressLine}</span>
                </p>
              ) : null}
              <dl className="pmh-hero__facts">
                <div>
                  <dt>{ar ? 'المالك' : 'Owner'}</dt>
                  <dd>{currentOwner ?? '—'}</dd>
                </div>
                {depositFacts.map((fact) => (
                  <div key={fact.mode}>
                    <dt>{fact.label}</dt>
                    <dd dir={fact.value ? 'ltr' : undefined}>
                      {fact.value ?? (ar ? 'غير محدد' : 'Not set')}
                    </dd>
                  </div>
                ))}
                {property.profile?.builtUpAreaSquareMeters ? (
                  <div>
                    <dt>{ar ? 'المساحة' : 'Area'}</dt>
                    <dd>{property.profile.builtUpAreaSquareMeters} m²</dd>
                  </div>
                ) : null}
                {property.profile?.yearBuilt ? (
                  <div>
                    <dt>{ar ? 'سنة البناء' : 'Year built'}</dt>
                    <dd>{property.profile.yearBuilt}</dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </section>

          <section className="pmh-stats" aria-label={ar ? 'إحصائيات' : 'Stats'}>
            {stats.map((stat) => (
              <article key={stat.label}>
                <span className="pmh-stats__icon">
                  <Icon name={stat.icon} />
                </span>
                <div>
                  <strong>{stat.value}</strong>
                  <span>{stat.label}</span>
                  {stat.hint ? <small>{stat.hint}</small> : null}
                </div>
              </article>
            ))}
          </section>

          <div className="pmh-grid">
            <div className="pmh-grid__main">
              <Card
                title={ar ? 'الحجوزات اليومية' : 'Daily stay bookings'}
                icon="calendar"
                link={{ href: bookingsHref, label: ar ? 'عرض الكل' : 'View all' }}
              >
                {pulse?.stayBookings.length ? (
                  <ul className="pmh-list">
                    {pulse.stayBookings.slice(0, 6).map((booking) => (
                      <li key={booking.id}>
                        <Link href={`${base}/stays/bookings/${booking.id}`} prefetch>
                          <div className="pmh-list__main">
                            <strong dir="ltr">{booking.referenceCode}</strong>
                            <span>
                              {booking.guestName ?? '—'} · {booking.unitCode}
                            </span>
                          </div>
                          <div className="pmh-list__meta">
                            <span dir="ltr">
                              {booking.checkInOn} → {booking.checkOutOn}
                            </span>
                            <span className="pmh-list__amount" dir="ltr">
                              {formatMoney(booking.totalMinor, booking.currency, locale)}
                            </span>
                          </div>
                          <span className="pmh-badge">{stayStatusLabel(booking.status, ar)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="pmh-empty">
                    {ar
                      ? 'لا حجوزات إقامة يومية بعد لهذا العقار.'
                      : 'No daily stay bookings for this property yet.'}
                  </p>
                )}
              </Card>

              <Card
                title={ar ? 'العقود والإيجارات' : 'Contracts & leases'}
                icon="file"
                link={{ href: contractsHref, label: ar ? 'كل العقود' : 'All contracts' }}
              >
                {pulse?.contracts.length || pulse?.leases.length ? (
                  <ul className="pmh-list">
                    {(pulse?.contracts ?? []).slice(0, 5).map((contract) => (
                      <li key={`c-${contract.id}`}>
                        <Link href={`${base}/contracts/${contract.id}`} prefetch>
                          <div className="pmh-list__main">
                            <strong dir="ltr">
                              {contract.reference ?? contract.id.slice(0, 8)}
                            </strong>
                            <span>{contract.unitCode}</span>
                          </div>
                          <span className="pmh-badge">
                            {contractStatusLabel(contract.status, ar)}
                          </span>
                        </Link>
                      </li>
                    ))}
                    {(pulse?.leases ?? []).slice(0, 5).map((lease) => (
                      <li key={`l-${lease.id}`}>
                        <div className="pmh-list__row">
                          <div className="pmh-list__main">
                            <strong>{lease.unitCode}</strong>
                            <span dir="ltr">
                              {lease.startsOn} → {lease.endsOn}
                            </span>
                          </div>
                          <span className="pmh-list__amount" dir="ltr">
                            {formatMoney(lease.rentMinor, lease.currency, locale)}
                          </span>
                          <span className="pmh-badge">{contractStatusLabel(lease.status, ar)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="pmh-empty">
                    {ar ? 'لا عقود تأجير طويلة مرتبطة بعد.' : 'No long-term lease contracts yet.'}
                  </p>
                )}
              </Card>

              <PropertyUtilityAlert locale={locale} portal={portal} propertyId={property.id} />
              <Card
                title={
                  ar ? `الوحدات (${property.units.length})` : `Units (${property.units.length})`
                }
                icon="home"
                link={
                  archived
                    ? undefined
                    : { href: editHref, label: ar ? 'إدارة الوحدات' : 'Manage units' }
                }
              >
                {sortedUnits.length ? (
                  <div className="pmh-units">
                    {sortedUnits.map((unit) => {
                      const title =
                        property.kind === 'multi_unit'
                          ? `${unitKindLabel(inferUnitKind(unit), locale)} ${unit.code}`.trim()
                          : (ar ? unit.nameAr : unit.nameEn) || unit.code;
                      const price =
                        unit.listingPurpose === 'sale' && unit.salePriceMinor
                          ? formatMoney(unit.salePriceMinor, unit.currency, locale)
                          : formatMoney(unit.rentMinor, unit.currency, locale);
                      return (
                        <article key={unit.id} className="pmh-unit">
                          <div className="pmh-unit__main">
                            <strong>{title}</strong>
                            <span dir="ltr">{unit.code}</span>
                          </div>
                          <div className="pmh-unit__specs">
                            <span>
                              {unit.bedrooms} {ar ? 'غرف' : 'bd'}
                            </span>
                            <span>
                              {unit.bathrooms} {ar ? 'حمامات' : 'ba'}
                            </span>
                            {unit.areaSquareMeters ? <span>{unit.areaSquareMeters} m²</span> : null}
                          </div>
                          <div className="pmh-unit__price">
                            <strong dir="ltr">{price}</strong>
                            <span>{listingPurposeCaption(unit.listingPurpose, locale)}</span>
                          </div>
                          <div className="pmh-unit__badges">
                            <Link
                              className="pmh-badge"
                              href={`/${portal}/property-utilities?propertyId=${encodeURIComponent(property.id)}&unitId=${encodeURIComponent(unit.id)}`}
                            >
                              {ar ? 'حسابات الخدمة' : 'Service accounts'}
                            </Link>
                            {unit.occupancy ? (
                              <span className="pmh-badge">
                                {occupancyLabel(unit.occupancy, locale)}
                              </span>
                            ) : null}
                            <span
                              className={`pmh-badge pmh-badge--${unit.listingEnabled ? 'ready' : 'muted'}`}
                            >
                              {unit.listingEnabled
                                ? ar
                                  ? 'منشورة'
                                  : 'Published'
                                : ar
                                  ? 'غير منشورة'
                                  : 'Unpublished'}
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <p className="pmh-empty">{ar ? 'لا وحدات بعد.' : 'No units yet.'}</p>
                )}
              </Card>
              <PropertyUtilityPanel
                locale={locale}
                portal={portal}
                propertyId={property.id}
                title={ar ? 'حسابات الخدمة والمدفوعات للوحدات' : 'Unit service accounts and payments'}
              />
            </div>

            <aside className="pmh-grid__side">
              <Card
                title={ar ? 'يحتاج انتباهك' : 'Needs attention'}
                icon="alert"
                className={alerts.length ? 'pmh-card--alerts' : 'pmh-card--ok'}
              >
                {alerts.length ? (
                  <ul className="pmh-alerts">
                    {alerts.map((item) => (
                      <li key={item.text}>
                        {item.href ? (
                          <Link href={item.href} prefetch>
                            {item.text}
                          </Link>
                        ) : (
                          <span>{item.text}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="pmh-ok">
                    <Icon name="check" />
                    {ar ? 'كل شيء جاهز — لا تنبيهات حالياً.' : 'All set — no alerts right now.'}
                  </p>
                )}
              </Card>

              {access.finance ? (
                <Card
                  title={ar ? 'المالية' : 'Finance'}
                  icon="chart"
                  link={
                    access.sections.includes('accounting')
                      ? { href: sectionHref('accounting'), label: ar ? 'الحسابات' : 'Accounting' }
                      : undefined
                  }
                >
                  <dl className="pmh-finance">
                    {financeRows.map((row) => (
                      <div key={row.label}>
                        <dt>{row.label}</dt>
                        <dd>
                          {row.rows.length
                            ? row.rows.map((amount) => (
                                <span key={amount.currency} dir="ltr">
                                  {formatMoney(amount.amountMinor, amount.currency, locale)}
                                </span>
                              ))
                            : '—'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {succeededPayments.length ? (
                    <>
                      <h3 className="pmh-subhead">{ar ? 'آخر المدفوعات' : 'Latest payments'}</h3>
                      <ul className="pmh-list pmh-list--compact">
                        {succeededPayments.map((payment) => (
                          <li key={payment.id}>
                            <Link href={`${base}/stays/bookings/${payment.bookingId}`} prefetch>
                              <strong dir="ltr">{payment.referenceCode}</strong>
                              <span className="pmh-list__amount" dir="ltr">
                                {formatMoney(payment.amountMinor, payment.currency, locale)}
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </Card>
              ) : null}
            </aside>
          </div>

          {access.archive ? (
            <section className="pmh-danger" aria-label={ar ? 'إجراءات حساسة' : 'Sensitive actions'}>
              <div className="pmh-danger__row">
                <div>
                  <h2>
                    {archived
                      ? ar
                        ? 'استعادة العقار'
                        : 'Restore property'
                      : ar
                        ? 'أرشفة العقار'
                        : 'Archive property'}
                  </h2>
                  <p>
                    {archived
                      ? ar
                        ? 'تعيد الأصل دون إعادة نشر أي وحدة تلقائياً.'
                        : 'Restores the asset without automatically republishing units.'
                      : ar
                        ? 'يتوقف نشر جميع الوحدات، ولا تُحذف السجلات أو الوثائق.'
                        : 'All listings are unpublished; records and documents remain retained.'}
                  </p>
                </div>
                <button
                  className={`button ${archived ? 'button--primary' : 'button--danger'}`}
                  type="button"
                  disabled={busy}
                  onClick={() => void archiveOrRestore()}
                >
                  {archived ? (ar ? 'استعادة' : 'Restore') : ar ? 'أرشفة' : 'Archive'}
                </button>
              </div>
              {archived ? (
                <div className="pmh-danger__row">
                  <div>
                    <h2>{ar ? 'حذف نهائي' : 'Permanent delete'}</h2>
                    <p>
                      {ar
                        ? 'يزيل العقار ووحداته من النظام. غير متاح إن وُجدت عقود أو ملف إقامة يومية.'
                        : 'Removes the property and its units. Blocked when lease history or a stay profile exists.'}
                    </p>
                  </div>
                  <button
                    className="button button--danger"
                    type="button"
                    disabled={busy}
                    onClick={() => void purgePermanently()}
                  >
                    {ar ? 'حذف نهائي' : 'Delete permanently'}
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
