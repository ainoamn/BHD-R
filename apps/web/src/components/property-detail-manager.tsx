'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { SubjectTasks } from '@/components/subject-tasks';
import type { CurrencyCode } from '@bhd-r/contracts';
import { BrandMark } from '@bhd-r/ui';
import { browserMutation, fetchBrowserCsrfToken } from '@/lib/api';
import { depositForMode } from '@/lib/booking-deposit';
import { formatMoney } from '@/lib/format';
import { formatListingLocation } from '@/lib/listing-card-copy';
import { formatPropertyListingLabel } from '@/lib/property-listing-label';
import { PropertyQrCard } from '@/components/property-qr-card';
import { ListingEngagementBar } from '@/components/listing-engagement-bar';
import { PublicListingActions } from '@/components/public-listing-actions';
import { PublicViewingForm } from '@/components/public-viewing-form';
import { PropertyManageHub, type PropertyHubAccess } from '@/components/property-manage-hub';
import { PropertyReviewScore } from '@/components/property-review-score';
import { ReputationView } from '@/components/reviews/reputation-view';
import { StayGuestInfoSection } from '@/components/stays/stay-guest-info-section';
import { StayPhotoRating } from '@/components/stays/stay-photo-rating';
import { HostCard } from '@/components/host-card';
import { BadgeChips } from '@/components/badges/badge-chips';
import type { BadgeChip } from '@/lib/badges-shared';
import type { HostSummary } from '@/lib/booking-reviews-neon';
import type { StayPublicDetail } from '@bhd-r/contracts';
import {
  StayAvailabilityCalendar,
  type HalfDayStayType,
} from '@/components/stays/stay-availability-calendar';
import { googleMapsEmbedSrc } from '@/lib/parse-google-maps-url';
import { listingPurposeCaption, occupancyLabel } from '@/lib/listing-purpose-display';
import { resolvePublicGallery } from '@/lib/gallery-scope';
import type { PropertyOpsPulse } from '@/lib/property-ops-pulse-neon';
import { generateUnitListingDescriptions } from '@/lib/property-listing-copy';
import {
  assignUnitSerials,
  inferUnitKind,
  summarizeUnitKinds,
  unitKindLabel,
} from '@/lib/unit-identity';
import type { OfferingMode } from '@/lib/unit-offering-modes';

function ownPropertyMessage(ar: boolean): string {
  return ar
    ? 'أنت المالك — لا يمكن حجز الوحدة أو تأجيرها أو شراؤها لنفسك من هذا الحساب. استخدم حساب مستأجر أو ضيف منفصل.'
    : 'You are the owner — you cannot book, rent, or buy this unit for yourself from this account. Use a separate tenant or guest account.';
}

function defaultStayCheckIn(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function defaultStayCheckOut(checkIn: string): string {
  const d = new Date(`${checkIn}T12:00:00`);
  d.setDate(d.getDate() + 2);
  return d.toISOString().slice(0, 10);
}

interface ManagedUnit {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  floor: string | null;
  bedrooms: number;
  bathrooms: number;
  majlis: number;
  halls: number;
  kitchens: number;
  hasPool: boolean;
  areaSquareMeters: string | null;
  rentMinor: string;
  salePriceMinor: string | null;
  depositMinor: string | null;
  /** Purchase booking deposit; when null, purchase bookings use `depositMinor`. */
  saleDepositMinor?: string | null;
  offeringModes?: OfferingMode[];
  currency: CurrencyCode;
  listingPurpose: 'rent' | 'sale' | 'both';
  publishWhenAvailable: boolean;
  listingEnabled: boolean | null;
  listingSlug: string | null;
  status: string;
  /** Public occupancy for multi-unit building boards */
  occupancy?: 'available' | 'reserved' | 'leased' | 'sold';
}

export interface ManagedProperty {
  id: string;
  kind: 'single_unit' | 'multi_unit';
  category: string;
  nameAr: string;
  nameEn: string;
  /** Owner-facing property number (not the system BHD serial). */
  displayNumber?: string | null;
  /** Public listing label: title | number | both */
  listingLabelMode?: 'title' | 'number' | 'both' | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  defaultCurrency: CurrencyCode;
  status: string;
  serialNumber?: string | null;
  organizationId?: string;
  ownerPartyId?: string | null;
  ownerPartyName?: string | null;
  /** Public listing may show owner name only when the owner opts in. */
  showOwnerNameOnListing?: boolean;
  mapsUrl?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  profile?: {
    deedNumber?: string | null;
    plotNumber?: string | null;
    municipalityNumber?: string | null;
    electricityAccountNumber?: string | null;
    waterAccountNumber?: string | null;
    landAreaSquareMeters?: string | null;
    builtUpAreaSquareMeters?: string | null;
    yearBuilt?: number | null;
    parkingSpaces?: number | null;
    furnishing?: 'unfurnished' | 'semi_furnished' | 'furnished';
    managementStartedOn?: string | null;
    managementFeeMinor?: string | null;
    showOwnerNameOnListing?: boolean;
    notes?: string | null;
  } | null;
  address: {
    countryCode: string;
    governorate: string;
    wilayat: string;
    city: string;
    area: string | null;
    street: string | null;
  } | null;
  gallery?: Array<{
    id: string;
    url: string | null;
    position: number;
    unitId?: string;
    galleryScope?: 'building' | 'unit' | null;
  }>;
  units: ManagedUnit[];
  amenities: Array<{ id: string; code: string; labelAr: string | null; labelEn: string | null }>;
  documents: Array<{
    id: string;
    documentType: string;
    documentNumber: string | null;
    verificationStatus: string;
    expiresOn: string | null;
    mediaAssetId?: string | null;
    notes?: string | null;
  }>;
  meters: Array<{
    id: string;
    utilityType: string;
    meterNumber: string;
    accountNumber?: string | null;
    unitId?: string | null;
  }>;
  ownership: Array<{
    id: string;
    partyId: string;
    role: string;
    shareBasisPoints: number;
    startsOn?: string | null;
    endsOn?: string | null;
    partyName?: string | null;
  }>;
}

const AMENITY_ICONS: Record<string, string> = {
  parking: '🅿',
  elevator: '🛗',
  security: '🛡',
  cctv: '📹',
  pool: '🏊',
  gym: '🏋',
  garden: '🌳',
  central_ac: '❄',
  accessible: '♿',
  fire_system: '🔥',
  balcony: '🏙',
  maid_room: '🚪',
  storage: '📦',
  laundry: '🧺',
  wifi: '📶',
  kids_area: '🧒',
  mosque_nearby: '🕌',
  school_nearby: '🏫',
  sea_view: '🌊',
  mountain_view: '⛰',
  furnished_kit: '🍳',
  smart_home: '🏠',
};

function mapsUrlFromNotes(notes?: string | null): string | null {
  if (!notes) return null;
  const match = notes.match(/Google Maps:\s*(https?:\/\/\S+)/i);
  return match?.[1]?.replace(/[.,;]+$/, '') ?? null;
}

export function PropertyDetailManager({
  property,
  locale,
  portal,
  variant = 'manage',
  focusUnitId,
  signedIn = false,
  staysEnabled = false,
  opsPulse = null,
  hubAccess,
  stayBooking,
  stayDetail = null,
  stayRating = null,
  hostSummary = null,
  badges,
  ownProperty = false,
}: {
  property: ManagedProperty;
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  /** manage = owner console; public = marketing read-only (QR / عرض العقار) */
  variant?: 'manage' | 'public';
  /** When opening from a catalogue unit URL, prefer that unit for price and viewing. */
  focusUnitId?: string;
  /** Whether the visitor has a BHD R session (public CTAs). */
  signedIn?: boolean;
  /** Signed-in visitor operates this listing's organization. */
  ownProperty?: boolean;
  /** Platform stays flag — quiet setup link only. */
  staysEnabled?: boolean;
  /** Live bookings/contracts/finance for owner/developer manage hub. */
  opsPulse?: PropertyOpsPulse | null;
  /** What the viewer's team role opens in the manage hub (everything when omitted). */
  hubAccess?: PropertyHubAccess;
  /** Daily-stay booking replaces rent/sale CTAs in the public sidebar. */
  stayBooking?: {
    slug: string;
    title?: string;
    unitId?: string;
    nightlyMinor?: string | null;
    currency?: CurrencyCode | string | null;
    maxGuests?: number | null;
    checkInOn?: string;
    checkOutOn?: string;
    adults?: string;
    children?: string;
    allowViewingRequests?: boolean;
  };
  stayDetail?: StayPublicDetail | null;
  /** Daily stay: the unit's guest score, shown on the main photo. */
  stayRating?: { unitId: string; rating: { score: number; count: number } | null } | null;
  /** Public pages: the account that owns or manages the property. */
  hostSummary?: HostSummary | null;
  /** The building's current awards, shown under its name. */
  badges?: readonly BadgeChip[];
}) {
  const router = useRouter();
  const ar = locale === 'ar';
  const isPublic = variant === 'public';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockedAsOwner, setBlockedAsOwner] = useState(ownProperty);
  const [stayViewingMessage, setStayViewingMessage] = useState<string | null>(null);
  const [stayViewingError, setStayViewingError] = useState<string | null>(null);
  const [activeImage, setActiveImage] = useState(0);
  const ownerBlocked = blockedAsOwner || ownProperty;
  const initialStayIn = stayBooking?.checkInOn ?? defaultStayCheckIn();
  const [stayCheckInOn, setStayCheckInOn] = useState(initialStayIn);
  const [stayCheckOutOn, setStayCheckOutOn] = useState(
    stayBooking?.checkOutOn ?? defaultStayCheckOut(initialStayIn),
  );
  const [stayHalfDay, setStayHalfDay] = useState<HalfDayStayType | null>(null);
  const editHref = `/${locale}/${portal}/properties/${property.id}/edit`;
  const stayBookHref = stayBooking
    ? `/${locale}/stays/${encodeURIComponent(stayBooking.slug)}/book?${new URLSearchParams({
        checkInOn: stayCheckInOn,
        checkOutOn: stayCheckOutOn,
        ...(stayBooking.unitId ? { unit: stayBooking.unitId } : {}),
        ...(stayBooking.adults ? { adults: stayBooking.adults } : {}),
        ...(stayBooking.children ? { children: stayBooking.children } : {}),
        ...(stayHalfDay ? { stayType: stayHalfDay } : {}),
      }).toString()}`
    : null;
  const stayNightlyLabel =
    stayBooking?.nightlyMinor && stayBooking.currency
      ? formatMoney(stayBooking.nightlyMinor, stayBooking.currency, locale)
      : null;

  const currentOwner =
    [...property.ownership]
      .sort((a, b) => {
        if (!a.endsOn && b.endsOn) return -1;
        if (a.endsOn && !b.endsOn) return 1;
        return 0;
      })
      .find((row) => !row.endsOn) ?? property.ownership[0];

  const addressLine = property.address
    ? formatListingLocation({
        governorate: property.address.governorate,
        wilayat: property.address.wilayat,
        city: property.address.city,
        area: property.address.area,
        street: property.address.street,
      }) || '—'
    : '—';

  const publicPath = `/${locale}/properties/${property.id}`;
  /** QR and «عرض العقار» always open the public listing URL. */
  const propertyPath = focusUnitId ? `/${locale}/units/${focusUnitId}` : publicPath;
  /** A unit page of a building rates only that unit; the building page totals all its units. */
  const reviewedUnitId = property.kind === 'multi_unit' && focusUnitId ? focusUnitId : undefined;
  const gallery = useMemo(() => {
    const unitIdsOrdered = [...property.units]
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((unit) => unit.id);
    return resolvePublicGallery(property.gallery ?? [], {
      ...(focusUnitId ? { focusUnitId } : {}),
      propertyKind: property.kind,
      unitIdsOrdered,
    });
  }, [property.gallery, property.kind, property.units, focusUnitId]);
  const primaryUnit =
    (focusUnitId ? property.units.find((unit) => unit.id === focusUnitId) : undefined) ??
    (property.kind === 'multi_unit' && !focusUnitId ? undefined : property.units[0]);
  const stayOffersSale =
    Boolean(stayBooking) &&
    Boolean(primaryUnit?.salePriceMinor) &&
    primaryUnit!.salePriceMinor !== '0' &&
    (primaryUnit!.listingPurpose === 'sale' || primaryUnit!.listingPurpose === 'both');
  const staySalePriceLabel =
    stayOffersSale && primaryUnit?.salePriceMinor
      ? formatMoney(primaryUnit.salePriceMinor, primaryUnit.currency, locale)
      : null;
  const staySaleDeposit =
    stayOffersSale && primaryUnit
      ? depositForMode('sale', primaryUnit.depositMinor, primaryUnit.saleDepositMinor ?? null)
      : null;
  const staySaleBookHref =
    stayOffersSale && primaryUnit ? `/${locale}/book/${primaryUnit.id}?mode=sale` : null;
  const listingTaken =
    primaryUnit?.occupancy === 'sold' ||
    (primaryUnit?.occupancy === 'leased' && primaryUnit.listingPurpose === 'rent');
  const listingPurposeForCta =
    primaryUnit?.occupancy === 'leased' && primaryUnit.listingPurpose === 'both'
      ? 'sale'
      : (primaryUnit?.listingPurpose ?? 'rent');
  const listingShowRent =
    Boolean(primaryUnit) &&
    !listingTaken &&
    primaryUnit!.listingEnabled !== false &&
    (listingPurposeForCta === 'rent' || listingPurposeForCta === 'both');
  const listingShowSale =
    Boolean(primaryUnit) &&
    !listingTaken &&
    primaryUnit!.listingEnabled !== false &&
    (listingPurposeForCta === 'sale' || listingPurposeForCta === 'both') &&
    Boolean(primaryUnit!.salePriceMinor) &&
    primaryUnit!.salePriceMinor !== '0';
  const listingRentLabel =
    listingShowRent && primaryUnit && primaryUnit.rentMinor !== '0'
      ? formatMoney(primaryUnit.rentMinor, primaryUnit.currency, locale)
      : null;
  const listingSaleLabel =
    listingShowSale && primaryUnit?.salePriceMinor
      ? formatMoney(primaryUnit.salePriceMinor, primaryUnit.currency, locale)
      : null;
  const listingRentHref =
    listingShowRent && primaryUnit ? `/${locale}/book/${primaryUnit.id}?mode=rent` : null;
  const listingSaleHref =
    listingShowSale && primaryUnit ? `/${locale}/book/${primaryUnit.id}?mode=sale` : null;
  const showListingSticky =
    isPublic && !stayBooking && Boolean(primaryUnit) && (listingShowRent || listingShowSale);
  const unitSerials = useMemo(
    () =>
      assignUnitSerials(
        property.serialNumber,
        [...property.units].sort((a, b) => a.code.localeCompare(b.code)),
      ),
    [property.serialNumber, property.units],
  );
  const unitKindCounts = useMemo(() => summarizeUnitKinds(property.units), [property.units]);
  const focusedSerial = primaryUnit ? (unitSerials.get(primaryUnit.id) ?? null) : null;
  const displaySerial =
    focusUnitId && focusedSerial ? focusedSerial : (property.serialNumber ?? null);
  const focusedUnitKind = primaryUnit ? inferUnitKind(primaryUnit) : null;
  const focusedUnitHeadline =
    focusUnitId && primaryUnit && focusedUnitKind
      ? `${unitKindLabel(focusedUnitKind, locale)} ${primaryUnit.code}`.trim()
      : null;
  const buildingNameLine = formatPropertyListingLabel(locale, {
    nameAr: property.nameAr,
    nameEn: property.nameEn,
    displayNumber: property.displayNumber,
    listingLabelMode: property.listingLabelMode,
    serialFallback: property.serialNumber,
  });
  const showPublicOwnerName =
    Boolean(property.showOwnerNameOnListing ?? property.profile?.showOwnerNameOnListing) &&
    Boolean(property.ownerPartyName);
  const composedUnitDescription = useMemo(() => {
    if (!focusUnitId || !primaryUnit || property.kind !== 'multi_unit') return null;
    return generateUnitListingDescriptions({
      unitNameAr: primaryUnit.nameAr,
      unitNameEn: primaryUnit.nameEn,
      unitCode: primaryUnit.code,
      unitKind: inferUnitKind(primaryUnit),
      floor: primaryUnit.floor ?? undefined,
      bedrooms: primaryUnit.bedrooms,
      bathrooms: primaryUnit.bathrooms,
      majlis: primaryUnit.majlis,
      halls: primaryUnit.halls,
      kitchens: primaryUnit.kitchens,
      hasPool: primaryUnit.hasPool,
      area: primaryUnit.areaSquareMeters ?? undefined,
      listingPurpose: primaryUnit.listingPurpose,
      rentLabel:
        primaryUnit.listingPurpose !== 'sale'
          ? formatMoney(primaryUnit.rentMinor, primaryUnit.currency, locale)
          : undefined,
      saleLabel: primaryUnit.salePriceMinor
        ? formatMoney(primaryUnit.salePriceMinor, primaryUnit.currency, locale)
        : undefined,
      buildingNameAr: property.nameAr,
      buildingNameEn: property.nameEn,
      buildingSerial: property.serialNumber,
      buildingDescriptionAr: property.descriptionAr,
      buildingDescriptionEn: property.descriptionEn,
      buildingYearBuilt: property.profile?.yearBuilt ?? undefined,
      buildingTotalArea: property.profile?.builtUpAreaSquareMeters ?? undefined,
      governorate: property.address?.governorate,
      wilayat: property.address?.wilayat,
      village: property.address?.city ?? property.address?.area ?? undefined,
    });
  }, [focusUnitId, primaryUnit, property, locale]);
  const buildingAgeYears =
    property.profile?.yearBuilt && Number.isFinite(property.profile.yearBuilt)
      ? Math.max(0, new Date().getFullYear() - property.profile.yearBuilt)
      : null;
  const totalArea = property.profile?.builtUpAreaSquareMeters ?? null;
  const headline = stayBooking?.title
    ? stayBooking.title
    : focusedUnitHeadline
      ? focusedUnitHeadline
      : buildingNameLine;
  const mapsUrl = property.mapsUrl || mapsUrlFromNotes(property.profile?.notes) || null;
  const latitude =
    typeof property.latitude === 'number' && Number.isFinite(property.latitude)
      ? property.latitude
      : null;
  const longitude =
    typeof property.longitude === 'number' && Number.isFinite(property.longitude)
      ? property.longitude
      : null;
  const mapEmbed =
    latitude !== null && longitude !== null ? googleMapsEmbedSrc(latitude, longitude) : null;

  const priceLabel = (() => {
    if (primaryUnit) {
      return primaryUnit.listingPurpose === 'sale' && primaryUnit.salePriceMinor
        ? formatMoney(primaryUnit.salePriceMinor, primaryUnit.currency, locale)
        : formatMoney(primaryUnit.rentMinor, primaryUnit.currency, locale);
    }
    if (property.kind === 'multi_unit' && property.units.length) {
      const priced = property.units
        .map((unit) => {
          const minor =
            unit.listingPurpose === 'sale' && unit.salePriceMinor
              ? BigInt(unit.salePriceMinor)
              : BigInt(unit.rentMinor);
          return { unit, minor };
        })
        .sort((a, b) => (a.minor < b.minor ? -1 : a.minor > b.minor ? 1 : 0));
      const cheapest = priced[0];
      if (!cheapest) return '—';
      return cheapest.unit.listingPurpose === 'sale' && cheapest.unit.salePriceMinor
        ? formatMoney(cheapest.unit.salePriceMinor, cheapest.unit.currency, locale)
        : formatMoney(cheapest.unit.rentMinor, cheapest.unit.currency, locale);
    }
    return '—';
  })();
  const priceSuffix =
    primaryUnit?.listingPurpose === 'sale' ||
    (!primaryUnit &&
      property.units.some((unit) => unit.listingPurpose === 'sale' && unit.salePriceMinor))
      ? ar
        ? 'سعر البيع'
        : 'Sale price'
      : ar
        ? 'شهرياً'
        : '/ month';

  if (!isPublic) {
    return (
      <PropertyManageHub
        property={property}
        locale={locale}
        portal={portal}
        staysEnabled={staysEnabled}
        opsPulse={opsPulse}
        badges={badges}
        {...(hubAccess ? { access: hubAccess } : {})}
      />
    );
  }

  async function ensureGuestMayBook(unitId: string | null | undefined): Promise<boolean> {
    if (ownerBlocked) {
      setBlockedAsOwner(true);
      setStayViewingError(ownPropertyMessage(ar));
      setStayViewingMessage(null);
      return false;
    }
    if (!signedIn || !unitId) return true;
    try {
      const response = await fetch(
        `/api/public/units/${encodeURIComponent(unitId)}/guest-booking-gate`,
        { credentials: 'same-origin', headers: { accept: 'application/json' } },
      );
      const payload = (await response.json().catch(() => null)) as {
        ownProperty?: boolean;
      } | null;
      if (payload?.ownProperty) {
        setBlockedAsOwner(true);
        setStayViewingError(ownPropertyMessage(ar));
        setStayViewingMessage(null);
        return false;
      }
    } catch {
      /* checkout still enforces the lock */
    }
    return true;
  }

  async function continueToBook(href: string, unitId: string | null | undefined) {
    if (!signedIn) {
      router.push(`/${locale}/login?next=${encodeURIComponent(href)}`);
      return;
    }
    setBusy(true);
    try {
      if (!(await ensureGuestMayBook(unitId))) return;
      router.push(href);
    } finally {
      setBusy(false);
    }
  }

  async function requestStayViewing() {
    const unitId = stayBooking?.unitId ?? primaryUnit?.id;
    if (!unitId) return;
    if (!signedIn) {
      router.push(
        `/${locale}/login?next=${encodeURIComponent(
          `/${locale}/stays/${encodeURIComponent(stayBooking?.slug ?? '')}${
            unitId ? `?unit=${encodeURIComponent(unitId)}` : ''
          }`,
        )}`,
      );
      return;
    }
    setBusy(true);
    setStayViewingError(null);
    setStayViewingMessage(null);
    try {
      if (!(await ensureGuestMayBook(unitId))) return;
      const response = await fetch('/api/public/viewing-requests', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'x-csrf-token': await fetchBrowserCsrfToken(),
          'idempotency-key': crypto.randomUUID(),
        },
        body: JSON.stringify({ unitId, locale, interest: 'rent' }),
      });
      const payload = (await response.json().catch(() => null)) as {
        reference?: string;
        error?: { message?: string; messageAr?: string; code?: string };
      } | null;
      if (!response.ok) {
        if (payload?.error?.code === 'own_property') {
          setBlockedAsOwner(true);
          setStayViewingError(payload.error.messageAr ?? ownPropertyMessage(ar));
          return;
        }
        throw new Error(payload?.error?.message ?? payload?.error?.code ?? 'request_failed');
      }
      setStayViewingMessage(
        ar
          ? `تم إرسال طلب المعاينة${payload?.reference ? ` · المرجع ${payload.reference}` : ''}.`
          : `Viewing request sent${payload?.reference ? ` · ref ${payload.reference}` : ''}.`,
      );
    } catch (caught) {
      setStayViewingError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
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
      await browserMutation(
        `/v1/portfolio/properties/${property.id}/${restoring ? 'restore' : 'archive'}`,
        { method: 'PATCH', body: '{}' },
      );
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'request_failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`form-shell property-manager property-manager--readonly property-360${
        stayBooking ? ' property-360--stay' : showListingSticky ? ' property-360--listing' : ''
      }`}
    >
      {isPublic && stayBooking && stayBookHref ? (
        <div
          className="stays-book-sticky"
          role="region"
          aria-label={ar ? 'متابعة الحجز' : 'Continue booking'}
        >
          <div className="stays-book-sticky__inner">
            <div className="stays-book-sticky__meta">
              <div className="stays-book-sticky__prices">
                {stayNightlyLabel ? (
                  <strong dir="ltr">
                    {stayNightlyLabel}
                    <em>{ar ? ' لليلة' : '/night'}</em>
                  </strong>
                ) : (
                  <strong>{ar ? 'إقامة يومية' : 'Daily stay'}</strong>
                )}
                {staySalePriceLabel ? (
                  <strong dir="ltr" className="stays-book-sticky__sale">
                    {staySalePriceLabel}
                    <em>{ar ? ' للبيع' : ' sale'}</em>
                  </strong>
                ) : null}
              </div>
              <span dir="ltr">
                {stayCheckInOn} → {stayCheckOutOn}
              </span>
            </div>
            <div className="stays-book-sticky__actions">
              <button
                type="button"
                className="button button--primary stays-book-sticky__cta"
                disabled={busy || ownerBlocked}
                onClick={() =>
                  void continueToBook(stayBookHref, stayBooking?.unitId ?? primaryUnit?.id)
                }
              >
                {ar ? 'متابعة الحجز' : 'Continue to book'}
              </button>
              {staySaleBookHref ? (
                <button
                  type="button"
                  className="button button--gold stays-book-sticky__cta"
                  disabled={busy || ownerBlocked}
                  onClick={() =>
                    void continueToBook(staySaleBookHref, primaryUnit?.id ?? stayBooking?.unitId)
                  }
                >
                  {ar ? 'شراء الوحدة' : 'Buy unit'}
                </button>
              ) : null}
            </div>
            {ownerBlocked ? (
              <p className="notice notice--error stays-book-sticky__owner-alert" role="alert">
                {ownPropertyMessage(ar)}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      {showListingSticky ? (
        <div
          className="stays-book-sticky listing-cta-sticky"
          role="region"
          aria-label={ar ? 'التأجير أو الشراء' : 'Rent or buy'}
        >
          <div className="stays-book-sticky__inner">
            <div className="stays-book-sticky__meta">
              <div className="stays-book-sticky__prices">
                {listingRentLabel ? (
                  <strong dir="ltr">
                    {listingRentLabel}
                    <em>{ar ? ' شهرياً' : '/mo'}</em>
                  </strong>
                ) : null}
                {listingSaleLabel ? (
                  <strong dir="ltr" className="stays-book-sticky__sale">
                    {listingSaleLabel}
                    <em>{ar ? ' للبيع' : ' sale'}</em>
                  </strong>
                ) : null}
                {!listingRentLabel && !listingSaleLabel ? (
                  <strong>{ar ? 'العقار متاح' : 'Available'}</strong>
                ) : null}
              </div>
              <span>{headline}</span>
            </div>
            <div className="stays-book-sticky__actions">
              {listingRentHref ? (
                <button
                  type="button"
                  className="button button--primary stays-book-sticky__cta"
                  disabled={busy || ownerBlocked}
                  onClick={() => void continueToBook(listingRentHref, primaryUnit?.id)}
                >
                  {ar ? 'أريد التأجير' : 'I want to rent'}
                </button>
              ) : null}
              {listingSaleHref ? (
                <button
                  type="button"
                  className="button button--gold stays-book-sticky__cta"
                  disabled={busy || ownerBlocked}
                  onClick={() => void continueToBook(listingSaleHref, primaryUnit?.id)}
                >
                  {ar ? 'أريد الشراء' : 'I want to buy'}
                </button>
              ) : null}
            </div>
            {ownerBlocked ? (
              <p className="notice notice--error stays-book-sticky__owner-alert" role="alert">
                {ownPropertyMessage(ar)}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="property-360__layout">
        <div className="property-360__main">
          <section
            className="property-360__gallery"
            aria-label={ar ? 'معرض الصور' : 'Photo gallery'}
          >
            {gallery.length ? (
              <>
                <div className="property-360__hero-shot">
                  <img
                    src={gallery[Math.min(activeImage, gallery.length - 1)]!.url!}
                    alt=""
                    fetchPriority="high"
                    decoding="async"
                  />
                  <span className="media-watermark" aria-hidden="true">
                    <BrandMark tone="onDark" />
                  </span>
                  {isPublic && stayRating ? (
                    <StayPhotoRating
                      unitId={stayRating.unitId}
                      rating={stayRating.rating}
                      locale={locale}
                      hostKey={property.organizationId ?? null}
                    />
                  ) : null}
                </div>
                {displaySerial ? (
                  <p className="property-360__serial property-360__serial--gallery" dir="ltr">
                    <span>{ar ? 'الرقم المتسلسل' : 'Serial'}</span>
                    <strong>{displaySerial}</strong>
                  </p>
                ) : null}
                {gallery.length > 1 ? (
                  <ul className="property-360__thumbs">
                    {gallery.slice(0, 8).map((item, index) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={
                            index === activeImage
                              ? 'property-360__thumb is-active'
                              : 'property-360__thumb'
                          }
                          onClick={() => setActiveImage(index)}
                        >
                          <img
                            src={item.url!}
                            alt=""
                            loading={index === 0 ? 'eager' : 'lazy'}
                            decoding="async"
                            fetchPriority={index === 0 ? 'high' : 'low'}
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <div className="property-360__gallery-empty">
                <strong>{ar ? 'لا صور بعد' : 'No photos yet'}</strong>
                <p>
                  {ar
                    ? 'أضف صوراً من تعديل العقار لعرضها هنا كمعرض حجز.'
                    : 'Add photos from Edit property to show a booking-style gallery here.'}
                </p>
                {displaySerial ? (
                  <p className="property-360__serial property-360__serial--gallery" dir="ltr">
                    <span>{ar ? 'الرقم المتسلسل' : 'Serial'}</span>
                    <strong>{displaySerial}</strong>
                  </p>
                ) : null}
                {property.status !== 'archived' && !isPublic ? (
                  <Link className="button button--primary" href={editHref}>
                    {ar ? 'إضافة صور' : 'Add photos'}
                  </Link>
                ) : null}
              </div>
            )}
          </section>

          <header className="property-360__titlebar">
            <div>
              <span className="ops-kicker">
                {stayBooking
                  ? ar
                    ? 'BHD R · إقامة يومية'
                    : 'BHD R · DAILY STAY'
                  : isPublic
                    ? 'BHD R · LISTING'
                    : 'BHD R · PROPERTY 360'}
              </span>
              <div className="property-360__title-row">
                <h1>{headline}</h1>
                {isPublic && !stayRating ? (
                  <PropertyReviewScore
                    propertyId={property.id}
                    unitId={reviewedUnitId}
                    locale={locale}
                    variant="chip"
                  />
                ) : null}
              </div>
              <BadgeChips
                badges={badges}
                locale={locale}
                labelled
                size={22}
                max={4}
                className="property-360__badges"
              />
              {focusedUnitHeadline ? (
                <p className="property-360__building-name">{buildingNameLine}</p>
              ) : null}
              <p className="property-360__location">{addressLine}</p>
              {displaySerial ? (
                <p className="property-360__serial" dir="ltr">
                  {displaySerial}
                </p>
              ) : null}
              {property.kind === 'multi_unit' && focusUnitId ? (
                <div className="listing-card__building-cta property-360__building-cta">
                  <p className="listing-card__building-cta-label">
                    {ar ? 'وحدة مرتبطة بالمبنى' : 'Unit linked to the building'}
                  </p>
                  <Link
                    href={publicPath}
                    className="button button--quiet listing-card__building-cta-btn"
                    prefetch
                  >
                    {ar
                      ? `عرض «${buildingNameLine}» وكل وحداته`
                      : `View “${buildingNameLine}” and all units`}
                  </Link>
                </div>
              ) : null}
            </div>
            <div className="property-360__titlebar-actions">
              {!isPublic ? (
                <>
                  <a
                    className="button button--quiet"
                    href={publicPath}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {ar ? 'عرض العقار' : 'View listing'}
                  </a>
                  {property.status !== 'archived' ? (
                    <Link className="button button--primary" href={editHref}>
                      {ar ? 'تعديل العقار' : 'Edit property'}
                    </Link>
                  ) : null}
                  <Link className="button button--quiet" href={`/${locale}/${portal}/properties`}>
                    {ar ? 'العودة للمحفظة' : 'Back to portfolio'}
                  </Link>
                </>
              ) : stayBooking ? (
                <Link
                  className="button button--quiet"
                  href={`/${locale}/stays${(() => {
                    const qs = new URLSearchParams();
                    if (stayBooking.checkInOn) qs.set('checkInOn', stayBooking.checkInOn);
                    if (stayBooking.checkOutOn) qs.set('checkOutOn', stayBooking.checkOutOn);
                    if (stayBooking.adults) qs.set('adults', stayBooking.adults);
                    if (stayBooking.children) qs.set('children', stayBooking.children);
                    const s = qs.toString();
                    return s ? `?${s}` : '';
                  })()}`}
                >
                  {ar ? 'كل الإقامات' : 'All stays'}
                </Link>
              ) : (
                <Link className="button button--quiet" href={`/${locale}/properties`}>
                  {ar ? 'كل العقارات' : 'All listings'}
                </Link>
              )}
            </div>
          </header>

          {isPublic && hostSummary ? (
            <HostCard
              host={hostSummary}
              locale={locale}
              ownerName={showPublicOwnerName ? (property.ownerPartyName ?? null) : null}
            />
          ) : null}

          {error ? (
            <div className="notice notice--error" role="alert">
              {error}
            </div>
          ) : null}

          {(composedUnitDescription || property.descriptionAr || property.descriptionEn) && (
            <section className="property-360__section">
              <h2>{ar ? 'الوصف' : 'Description'}</h2>
              {composedUnitDescription ? (
                <div className="property-360__description property-360__description--composed">
                  {(ar
                    ? composedUnitDescription.descriptionAr
                    : composedUnitDescription.descriptionEn
                  )
                    .split(/\n\n+/)
                    .map((block, index) => (
                      <p key={index}>{block}</p>
                    ))}
                </div>
              ) : (
                <>
                  <p className="property-360__description">
                    {ar
                      ? property.descriptionAr || property.descriptionEn
                      : property.descriptionEn || property.descriptionAr}
                  </p>
                </>
              )}
            </section>
          )}

          {stayBooking ? (
            <section className="property-360__section property-360__stay-calendar">
              <h2>{ar ? 'التوفر — اختر تواريخ إقامتك' : 'Availability — choose your dates'}</h2>
              <p className="muted property-360__stay-calendar-hint">
                {ar
                  ? 'الأيام الخضراء متاحة للحجز. اختر تاريخ الوصول ثم المغادرة.'
                  : 'Green days are available. Pick check-in, then check-out.'}
              </p>
              <StayAvailabilityCalendar
                locale={locale}
                mode="public"
                slug={stayBooking.slug}
                {...(stayBooking.unitId ? { unitId: stayBooking.unitId } : {})}
                size="compact"
                monthCount={2}
                selectedCheckIn={stayCheckInOn}
                selectedCheckOut={stayCheckOutOn}
                onRangeChange={(nextIn, nextOut, halfDay) => {
                  setStayCheckInOn(nextIn);
                  setStayCheckOutOn(nextOut);
                  setStayHalfDay(halfDay ?? null);
                }}
              />
            </section>
          ) : null}

          {property.kind === 'multi_unit' ? (
            <section className="property-360__section">
              <h2>{ar ? 'تفاصيل المبنى' : 'Building details'}</h2>
              <dl className="property-360__building-facts">
                <div>
                  <dt>{ar ? 'اسم المبنى' : 'Building name'}</dt>
                  <dd>{buildingNameLine}</dd>
                </div>
                {property.serialNumber ? (
                  <div>
                    <dt>{ar ? 'سيريال المبنى' : 'Building serial'}</dt>
                    <dd dir="ltr">{property.serialNumber}</dd>
                  </div>
                ) : null}
                {property.profile?.yearBuilt ? (
                  <div>
                    <dt>{ar ? 'سنة البناء / العمر' : 'Year built / age'}</dt>
                    <dd>
                      {property.profile.yearBuilt}
                      {buildingAgeYears !== null
                        ? ar
                          ? ` · ${buildingAgeYears} سنة`
                          : ` · ${buildingAgeYears} yr`
                        : ''}
                    </dd>
                  </div>
                ) : null}
                {totalArea ? (
                  <div>
                    <dt>{ar ? 'المساحة الإجمالية' : 'Total area'}</dt>
                    <dd>{totalArea} m²</dd>
                  </div>
                ) : null}
                <div>
                  <dt>{ar ? 'إجمالي الوحدات' : 'Total units'}</dt>
                  <dd>{property.units.length}</dd>
                </div>
                {unitKindCounts.shop > 0 ? (
                  <div>
                    <dt>{ar ? 'محلات' : 'Shops'}</dt>
                    <dd>{unitKindCounts.shop}</dd>
                  </div>
                ) : null}
                {unitKindCounts.showroom > 0 ? (
                  <div>
                    <dt>{ar ? 'معارض' : 'Showrooms'}</dt>
                    <dd>{unitKindCounts.showroom}</dd>
                  </div>
                ) : null}
                {unitKindCounts.apartment > 0 ? (
                  <div>
                    <dt>{ar ? 'شقق' : 'Apartments'}</dt>
                    <dd>{unitKindCounts.apartment}</dd>
                  </div>
                ) : null}
              </dl>
            </section>
          ) : null}

          {property.amenities.length > 0 ? (
            <section className="property-360__section">
              <h2>{ar ? 'المرافق' : 'Amenities'}</h2>
              <ul className="property-360__amenities">
                {property.amenities.map((item) => (
                  <li key={item.id}>
                    <span aria-hidden="true">{AMENITY_ICONS[item.code] ?? '✦'}</span>
                    <em>{(ar ? item.labelAr : item.labelEn) || item.code}</em>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {mapEmbed ? (
            <section className="property-360__section">
              <h2>{ar ? 'الموقع على الخريطة' : 'Location on map'}</h2>
              <div className="property-360__map">
                <iframe
                  title={ar ? 'خريطة العقار' : 'Property map'}
                  src={mapEmbed}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </div>
              {mapsUrl ? (
                <p>
                  <a href={mapsUrl} target="_blank" rel="noreferrer" dir="ltr">
                    {ar ? 'فتح في خرائط Google' : 'Open in Google Maps'}
                  </a>
                </p>
              ) : null}
            </section>
          ) : mapsUrl ? (
            <section className="property-360__section">
              <h2>{ar ? 'الموقع' : 'Location'}</h2>
              <p>
                <a href={mapsUrl} target="_blank" rel="noreferrer" dir="ltr">
                  {mapsUrl}
                </a>
              </p>
            </section>
          ) : null}

          {!stayBooking ? (
            <section className="property-360__section">
              <h2>
                {property.kind === 'multi_unit'
                  ? ar
                    ? 'الوحدات داخل المبنى'
                    : 'Units in this building'
                  : ar
                    ? 'الوحدات'
                    : 'Units'}
              </h2>
              {property.kind === 'multi_unit' ? (
                <p className="muted property-360__units-intro">
                  {ar
                    ? 'اضغط على أي وحدة لعرض التفاصيل — القائمة مطوية افتراضياً لتبقى الصفحة منظمة.'
                    : 'Tap a unit to expand details — collapsed by default for a cleaner page.'}
                </p>
              ) : null}
              <div
                className={
                  property.kind === 'multi_unit' && isPublic
                    ? 'property-360__units property-360__units--accordion'
                    : 'property-360__units'
                }
              >
                {property.units.map((unit) => {
                  const kind = inferUnitKind(unit);
                  const serial = unitSerials.get(unit.id);
                  const occupancy = unit.occupancy ?? 'available';
                  const unitTitle =
                    property.kind === 'multi_unit'
                      ? `${unitKindLabel(kind, locale)} ${unit.code}`.trim()
                      : ar
                        ? unit.nameAr
                        : unit.nameEn;

                  const unitBody = (
                    <>
                      <header>
                        <div>
                          <strong>{unitTitle}</strong>
                          {property.kind === 'multi_unit' ? (
                            <small>{buildingNameLine}</small>
                          ) : (
                            <small dir="ltr">{unit.code}</small>
                          )}
                          {serial ? (
                            <small className="property-360__unit-serial" dir="ltr">
                              {serial}
                            </small>
                          ) : null}
                        </div>
                        <div className="property-360__unit-badges">
                          <span
                            className={`status-pill status-pill--${
                              occupancy === 'available'
                                ? 'ready'
                                : occupancy === 'reserved'
                                  ? 'warn'
                                  : 'muted'
                            }`}
                          >
                            {occupancyLabel(occupancy, locale)}
                          </span>
                          <span
                            className={`status-pill status-pill--${unit.listingEnabled ? 'ready' : 'muted'}`}
                          >
                            {listingPurposeCaption(unit.listingPurpose, locale)}
                          </span>
                        </div>
                      </header>
                      <dl>
                        <div>
                          <dt>
                            <span aria-hidden="true">🛏</span>
                            {ar ? 'غرف' : 'Beds'}
                          </dt>
                          <dd>{unit.bedrooms}</dd>
                        </div>
                        <div>
                          <dt>
                            <span aria-hidden="true">🛁</span>
                            {ar ? 'حمامات' : 'Baths'}
                          </dt>
                          <dd>{unit.bathrooms}</dd>
                        </div>
                        <div>
                          <dt>
                            <span aria-hidden="true">🪑</span>
                            {ar ? 'مجالس' : 'Majlis'}
                          </dt>
                          <dd>{unit.majlis}</dd>
                        </div>
                        <div>
                          <dt>
                            <span aria-hidden="true">🛋</span>
                            {ar ? 'صالات' : 'Halls'}
                          </dt>
                          <dd>{unit.halls}</dd>
                        </div>
                        <div>
                          <dt>
                            <span aria-hidden="true">🍳</span>
                            {ar ? 'مطابخ' : 'Kitchens'}
                          </dt>
                          <dd>{unit.kitchens}</dd>
                        </div>
                        <div>
                          <dt>
                            <span aria-hidden="true">🏊</span>
                            {ar ? 'مسبح' : 'Pool'}
                          </dt>
                          <dd>{unit.hasPool ? (ar ? 'متوفر' : 'Yes') : ar ? 'غير متوفر' : 'No'}</dd>
                        </div>
                        <div>
                          <dt>
                            <span aria-hidden="true">📐</span>
                            {ar ? 'المساحة' : 'Area'}
                          </dt>
                          <dd>{unit.areaSquareMeters ? `${unit.areaSquareMeters} m²` : '—'}</dd>
                        </div>
                        <div>
                          <dt>
                            <span aria-hidden="true">💰</span>
                            {ar ? 'السعر' : 'Price'}
                          </dt>
                          <dd dir="ltr">
                            {unit.listingPurpose === 'both' ? (
                              <>
                                {formatMoney(unit.rentMinor, unit.currency, locale)}
                                <small> {ar ? 'شهري' : 'mo'}</small>
                                {unit.salePriceMinor ? (
                                  <>
                                    {' · '}
                                    {formatMoney(unit.salePriceMinor, unit.currency, locale)}
                                    <small> {ar ? 'بيع' : 'sale'}</small>
                                  </>
                                ) : null}
                              </>
                            ) : unit.listingPurpose === 'sale' && unit.salePriceMinor ? (
                              formatMoney(unit.salePriceMinor, unit.currency, locale)
                            ) : (
                              formatMoney(unit.rentMinor, unit.currency, locale)
                            )}
                          </dd>
                        </div>
                      </dl>
                      {isPublic ? (
                        <p className="property-360__unit-actions">
                          <Link
                            className="button button--quiet"
                            href={`/${locale}/units/${unit.id}`}
                          >
                            {ar ? 'عرض هذه الوحدة' : 'View this unit'}
                          </Link>
                        </p>
                      ) : null}
                    </>
                  );

                  if (property.kind === 'multi_unit' && isPublic) {
                    return (
                      <details
                        key={unit.id}
                        className={
                          focusUnitId && unit.id === focusUnitId
                            ? 'property-360__unit-details property-360__unit-details--focus'
                            : 'property-360__unit-details'
                        }
                      >
                        <summary className="property-360__unit-summary">
                          <span className="property-360__unit-summary-title">{unitTitle}</span>
                          <span className="property-360__unit-summary-meta">
                            {occupancyLabel(occupancy, locale)} ·{' '}
                            {listingPurposeCaption(unit.listingPurpose, locale)}
                          </span>
                        </summary>
                        <article className="property-360__unit">{unitBody}</article>
                      </details>
                    );
                  }

                  return (
                    <article
                      className={
                        focusUnitId && unit.id === focusUnitId
                          ? 'property-360__unit property-360__unit--focus'
                          : 'property-360__unit'
                      }
                      key={unit.id}
                    >
                      {unitBody}
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {isPublic && stayDetail ? (
            <StayGuestInfoSection detail={stayDetail} locale={locale} />
          ) : null}

          {isPublic ? (
            <ReputationView
              subject={reviewedUnitId ? 'unit' : 'property'}
              subjectKey={reviewedUnitId ?? property.id}
              locale={locale}
              hostKey={property.organizationId ?? null}
            />
          ) : null}

          {!isPublic ? (
            <SubjectTasks
              portal={portal}
              locale={locale}
              propertyId={property.id}
              unitId={focusUnitId}
            />
          ) : null}

          {!isPublic ? (
            <section className="property-360__section property-360__ops">
              <h2>{ar ? 'إدارة التشغيل' : 'Operations'}</h2>
              <p className="muted">
                {ar
                  ? 'انتقل سريعاً إلى العقود والبيع والتأجير والحجوزات والصيانة المرتبطة بهذا الأصل، أو عدّل بيانات العقار.'
                  : 'Jump to contracts, sales, leasing, bookings and maintenance for this asset, or edit property data.'}
              </p>
              <div className="property-360__ops-actions">
                {property.status !== 'archived' ? (
                  <Link className="button button--primary" href={editHref}>
                    {ar ? 'تعديل العقار' : 'Edit property'}
                  </Link>
                ) : null}
                <Link className="button button--quiet" href={`/${locale}/${portal}/leasing`}>
                  {ar ? 'التأجير' : 'Leasing'}
                </Link>
                <Link className="button button--quiet" href={`/${locale}/${portal}/sales`}>
                  {ar ? 'البيع' : 'Sales'}
                </Link>
                <Link
                  className="button button--quiet"
                  href={`/${locale}/${portal}/contracts?kind=purchase`}
                >
                  {ar ? 'عقود الشراء' : 'Purchase contracts'}
                </Link>
                <Link className="button button--quiet" href={`/${locale}/${portal}/bookings`}>
                  {ar ? 'الحجوزات' : 'Bookings'}
                </Link>
                <Link className="button button--quiet" href={`/${locale}/${portal}/maintenance`}>
                  {ar ? 'الصيانة' : 'Maintenance'}
                </Link>
                <Link className="button button--quiet" href={`/${locale}/${portal}/invoices`}>
                  {ar ? 'الفواتير' : 'Invoices'}
                </Link>
                <a
                  className="button button--quiet"
                  href={publicPath}
                  target="_blank"
                  rel="noreferrer"
                >
                  {ar ? 'عرض العقار كما يظهر للجمهور' : 'Public listing preview'}
                </a>
              </div>
            </section>
          ) : null}

          {!isPublic && (property.documents.length > 0 || property.meters.length > 0) ? (
            <section className="property-360__section">
              <h2>{ar ? 'المستندات وحسابات الخدمة' : 'Documents & service accounts'}</h2>
              {property.documents.length ? (
                <ul className="property-360__docs">
                  {property.documents.map((doc) => (
                    <li key={doc.id}>
                      <strong>{doc.documentType}</strong>
                      <span>{doc.documentNumber ?? '—'}</span>
                      <em>{doc.verificationStatus}</em>
                    </li>
                  ))}
                </ul>
              ) : null}
              {property.meters.length ? (
                <ul className="property-360__meters">
                  {property.meters.map((meter) => (
                    <li key={meter.id}>
                      <strong>
                        {meter.utilityType === 'electricity'
                          ? ar
                            ? 'الكهرباء'
                            : 'Electricity'
                          : meter.utilityType === 'water'
                            ? ar
                              ? 'الماء'
                              : 'Water'
                            : meter.utilityType === 'sewage'
                              ? ar
                                ? 'الصرف الصحي'
                                : 'Sewage'
                              : meter.utilityType === 'gas'
                                ? ar
                                  ? 'الغاز'
                                  : 'Gas'
                                : meter.utilityType === 'internet'
                                  ? ar
                                    ? 'الإنترنت'
                                    : 'Internet'
                                  : meter.utilityType === 'phone'
                                    ? ar
                                      ? 'الهاتف'
                                      : 'Phone'
                                    : meter.utilityType === 'cooling'
                                      ? ar
                                        ? 'التبريد'
                                        : 'Cooling'
                                      : meter.utilityType}
                      </strong>
                      <span dir="ltr">{meter.accountNumber || '—'}</span>
                      <span dir="ltr">{meter.meterNumber}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          {!isPublic ? (
            <section className="property-360__section">
              <h2>{ar ? 'سجل الملكية' : 'Ownership history'}</h2>
              {property.ownership.length ? (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{ar ? 'الطرف' : 'Party'}</th>
                        <th>{ar ? 'الدور' : 'Role'}</th>
                        <th>{ar ? 'من' : 'From'}</th>
                        <th>{ar ? 'إلى' : 'To'}</th>
                        <th>{ar ? 'الحالة' : 'State'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...property.ownership]
                        .sort((a, b) => {
                          if (!a.endsOn && b.endsOn) return -1;
                          if (a.endsOn && !b.endsOn) return 1;
                          return (b.startsOn ?? '').localeCompare(a.startsOn ?? '');
                        })
                        .map((row) => (
                          <tr key={row.id}>
                            <td>{row.partyName ?? row.partyId.slice(0, 8)}</td>
                            <td>{row.role}</td>
                            <td>{row.startsOn ?? '—'}</td>
                            <td>{row.endsOn ?? '—'}</td>
                            <td>
                              {row.endsOn ? (ar ? 'سابق' : 'Prior') : ar ? 'حالي' : 'Current'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted">{ar ? 'لا سجلات ملكية بعد.' : 'No ownership records yet.'}</p>
              )}
            </section>
          ) : null}

          {!isPublic ? (
            <section className="ops-panel property-danger-zone">
              <div>
                <h2>
                  {property.status === 'archived'
                    ? ar
                      ? 'استعادة العقار'
                      : 'Restore property'
                    : ar
                      ? 'أرشفة العقار'
                      : 'Archive property'}
                </h2>
                <p>
                  {property.status === 'archived'
                    ? ar
                      ? 'تعيد الأصل دون إعادة نشر أي وحدة تلقائياً.'
                      : 'Restores the asset without automatically republishing units.'
                    : ar
                      ? 'يتوقف نشر جميع الوحدات، ولا تُحذف السجلات أو الوثائق.'
                      : 'All listings are unpublished; records and documents remain retained.'}
                </p>
              </div>
              <button
                className={`button ${property.status === 'archived' ? 'button--primary' : 'button--danger'}`}
                type="button"
                disabled={busy}
                onClick={() => void archiveOrRestore()}
              >
                {property.status === 'archived'
                  ? ar
                    ? 'استعادة'
                    : 'Restore'
                  : ar
                    ? 'أرشفة'
                    : 'Archive'}
              </button>
            </section>
          ) : null}
        </div>

        <aside className="property-360__summary" aria-label={ar ? 'ملخص السعر' : 'Price summary'}>
          <div className="property-360__summary-card">
            {stayBooking && stayBookHref ? (
              <section
                className="stays-book-cta stays-book-cta--top"
                aria-labelledby="stays-book-cta-title"
              >
                <h2 id="stays-book-cta-title">{ar ? 'احجز هذه الإقامة' : 'Book this stay'}</h2>
                <dl className="stays-checkout__summary stays-checkout__summary--inline">
                  <div>
                    <dt>{ar ? 'الوصول' : 'Check-in'}</dt>
                    <dd dir="ltr">{stayCheckInOn}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'المغادرة' : 'Check-out'}</dt>
                    <dd dir="ltr">{stayCheckOutOn}</dd>
                  </div>
                  {stayHalfDay ? (
                    <div>
                      <dt>{ar ? 'الفترة' : 'Slot'}</dt>
                      <dd>
                        {stayHalfDay === 'day_use'
                          ? ar
                            ? 'الصباحية (بدون مبيت)'
                            : 'Morning (day use)'
                          : ar
                            ? 'المسائية (مبيت فقط)'
                            : 'Evening (overnight only)'}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <p className="muted stays-checkout__hint">
                  {ar
                    ? 'اختر التواريخ من التقويم ثم اضغط متابعة الحجز.'
                    : 'Pick dates on the calendar, then tap continue to book.'}
                </p>
                <div className="stays-book-cta__actions">
                  <button
                    type="button"
                    className="button button--primary property-360__summary-cta"
                    disabled={busy || ownerBlocked}
                    onClick={() =>
                      void continueToBook(stayBookHref, stayBooking?.unitId ?? primaryUnit?.id)
                    }
                  >
                    {ar ? 'متابعة الحجز' : 'Continue to book'}
                  </button>
                  {staySaleBookHref ? (
                    <button
                      type="button"
                      className="button button--gold property-360__summary-cta"
                      disabled={busy || ownerBlocked}
                      onClick={() =>
                        void continueToBook(staySaleBookHref, primaryUnit?.id ?? stayBooking?.unitId)
                      }
                    >
                      {ar ? 'شراء هذه الوحدة' : 'Buy this unit'}
                    </button>
                  ) : null}
                </div>
                {ownerBlocked ? (
                  <p className="notice notice--error" role="alert">
                    {ownPropertyMessage(ar)}
                  </p>
                ) : null}
              </section>
            ) : null}
            <div className="property-360__qr">
              <PropertyQrCard
                path={propertyPath}
                locale={locale}
                size={isPublic ? 132 : 112}
                showUrl={false}
                labelAr="امسح الرمز لفتح صفحة هذا العقار"
                labelEn="Scan to open this property page"
              />
              {displaySerial ? (
                <p className="property-360__serial property-360__serial--qr" dir="ltr">
                  <span>{ar ? 'الرقم المتسلسل' : 'Serial'}</span>
                  <strong>{displaySerial}</strong>
                </p>
              ) : null}
            </div>
            <p className="property-360__price">
              {stayBooking?.nightlyMinor && stayBooking.currency ? (
                <>
                  <span className="property-360__price-dual">
                    <strong dir="ltr">
                      {formatMoney(stayBooking.nightlyMinor, stayBooking.currency, locale)}
                    </strong>
                    <span>{ar ? 'لليلة' : 'per night'}</span>
                  </span>
                  {staySalePriceLabel ? (
                    <span className="property-360__price-dual">
                      <strong dir="ltr">{staySalePriceLabel}</strong>
                      <span>
                        {staySaleDeposit
                          ? ar
                            ? `للبيع · عربون ${formatMoney(staySaleDeposit, primaryUnit!.currency, locale)}`
                            : `for sale · deposit ${formatMoney(staySaleDeposit, primaryUnit!.currency, locale)}`
                          : ar
                            ? 'للبيع'
                            : 'for sale'}
                      </span>
                    </span>
                  ) : null}
                </>
              ) : primaryUnit?.listingPurpose === 'both' ? (
                <>
                  {primaryUnit.rentMinor && primaryUnit.rentMinor !== '0' ? (
                    <span className="property-360__price-dual">
                      <strong dir="ltr">
                        {formatMoney(primaryUnit.rentMinor, primaryUnit.currency, locale)}
                      </strong>
                      <span>{ar ? 'شهرياً' : '/ month'}</span>
                    </span>
                  ) : null}
                  {primaryUnit.salePriceMinor ? (
                    <span className="property-360__price-dual">
                      <strong dir="ltr">
                        {formatMoney(primaryUnit.salePriceMinor, primaryUnit.currency, locale)}
                      </strong>
                      <span>{ar ? 'للبيع' : 'For sale'}</span>
                    </span>
                  ) : null}
                </>
              ) : (
                <>
                  <strong dir="ltr">{priceLabel}</strong>
                  <span>
                    {property.kind === 'multi_unit' && !focusUnitId
                      ? ar
                        ? 'من أسعار الوحدات'
                        : 'from unit prices'
                      : priceSuffix}
                  </span>
                </>
              )}
            </p>
            <dl className="property-360__facts">
              {!isPublic ? (
                <div>
                  <dt>{ar ? 'الحالة' : 'Status'}</dt>
                  <dd>{property.status}</dd>
                </div>
              ) : null}
              {stayBooking ? (
                <>
                  {stayBooking.maxGuests != null ? (
                    <div>
                      <dt>{ar ? 'الضيوف' : 'Guests'}</dt>
                      <dd>{stayBooking.maxGuests}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>{ar ? 'الغرف' : 'Bedrooms'}</dt>
                    <dd>{primaryUnit?.bedrooms ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'الحمامات' : 'Bathrooms'}</dt>
                    <dd>{primaryUnit?.bathrooms ?? '—'}</dd>
                  </div>
                  {primaryUnit?.areaSquareMeters ? (
                    <div>
                      <dt>{ar ? 'المساحة' : 'Area'}</dt>
                      <dd>{primaryUnit.areaSquareMeters} m²</dd>
                    </div>
                  ) : totalArea ? (
                    <div>
                      <dt>{ar ? 'المساحة' : 'Area'}</dt>
                      <dd>{totalArea} m²</dd>
                    </div>
                  ) : null}
                </>
              ) : property.kind === 'multi_unit' && !focusUnitId ? (
                <>
                  {property.profile?.yearBuilt ? (
                    <div>
                      <dt>{ar ? 'سنة البناء' : 'Year built'}</dt>
                      <dd>{property.profile.yearBuilt}</dd>
                    </div>
                  ) : null}
                  {totalArea ? (
                    <div>
                      <dt>{ar ? 'المساحة الإجمالية' : 'Total area'}</dt>
                      <dd>{totalArea} m²</dd>
                    </div>
                  ) : null}
                  {unitKindCounts.shop > 0 ? (
                    <div>
                      <dt>{ar ? 'محلات' : 'Shops'}</dt>
                      <dd>{unitKindCounts.shop}</dd>
                    </div>
                  ) : null}
                  {unitKindCounts.showroom > 0 ? (
                    <div>
                      <dt>{ar ? 'معارض' : 'Showrooms'}</dt>
                      <dd>{unitKindCounts.showroom}</dd>
                    </div>
                  ) : null}
                  {unitKindCounts.apartment > 0 ? (
                    <div>
                      <dt>{ar ? 'شقق' : 'Apartments'}</dt>
                      <dd>{unitKindCounts.apartment}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>{ar ? 'الوحدات' : 'Units'}</dt>
                    <dd>{property.units.length}</dd>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <dt>{ar ? 'الغرف' : 'Bedrooms'}</dt>
                    <dd>{primaryUnit?.bedrooms ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'الحمامات' : 'Bathrooms'}</dt>
                    <dd>{primaryUnit?.bathrooms ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'المجالس' : 'Majlis'}</dt>
                    <dd>{primaryUnit?.majlis ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'الصالات' : 'Halls'}</dt>
                    <dd>{primaryUnit?.halls ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'المطابخ' : 'Kitchens'}</dt>
                    <dd>{primaryUnit?.kitchens ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>{ar ? 'المسبح' : 'Pool'}</dt>
                    <dd>
                      {primaryUnit
                        ? primaryUnit.hasPool
                          ? ar
                            ? 'متوفر'
                            : 'Yes'
                          : ar
                            ? 'غير متوفر'
                            : 'No'
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>{ar ? 'الوحدات' : 'Units'}</dt>
                    <dd>{property.units.length}</dd>
                  </div>
                </>
              )}
              {isPublic && !hostSummary && showPublicOwnerName && property.ownerPartyId ? (
                <div>
                  <dt>{ar ? 'المالك' : 'Owner'}</dt>
                  <dd>
                    <Link
                      href={
                        property.organizationId
                          ? `/${locale}/profiles/hosts/${property.organizationId}`
                          : `/${locale}/parties/${property.ownerPartyId}`
                      }
                    >
                      {property.ownerPartyName}
                    </Link>
                  </dd>
                </div>
              ) : !isPublic ? (
                <div>
                  <dt>{ar ? 'المالك' : 'Owner'}</dt>
                  <dd>{currentOwner?.partyName ?? '—'}</dd>
                </div>
              ) : null}
              <div>
                <dt>{ar ? 'الفئة' : 'Category'}</dt>
                <dd>
                  {property.kind === 'multi_unit' && focusUnitId && primaryUnit
                    ? unitKindLabel(inferUnitKind(primaryUnit), locale)
                    : property.kind === 'multi_unit'
                      ? ar
                        ? 'مبنى متعدد الوحدات'
                        : 'Multi-unit building'
                      : property.category}
                </dd>
              </div>
            </dl>
            {!isPublic ? (
              <>
                <a
                  className="button button--quiet property-360__summary-cta"
                  href={publicPath}
                  target="_blank"
                  rel="noreferrer"
                >
                  {ar ? 'عرض العقار' : 'View listing'}
                </a>
                {property.status !== 'archived' ? (
                  <Link
                    className="button button--primary property-360__summary-cta"
                    href={editHref}
                  >
                    {ar ? 'تعديل العقار' : 'Edit property'}
                  </Link>
                ) : null}
              </>
            ) : stayBooking ? (
              <div className="property-360__viewing property-360__viewing--stay-engage">
                <ListingEngagementBar
                  listingKey={stayBooking.unitId ?? stayBooking.slug}
                  path={`/${locale}/stays/${encodeURIComponent(stayBooking.slug)}${
                    stayBooking.unitId ? `?unit=${encodeURIComponent(stayBooking.unitId)}` : ''
                  }`}
                  title={stayBooking.title ?? headline}
                  description={
                    ar
                      ? property.descriptionAr || property.descriptionEn
                      : property.descriptionEn || property.descriptionAr
                  }
                  locale={locale}
                />
                {stayBooking.allowViewingRequests !== false && primaryUnit ? (
                  <div className="stays-viewing-cta">
                    <button
                      type="button"
                      className="button button--secondary property-360__summary-cta"
                      disabled={busy || ownerBlocked}
                      onClick={() => void requestStayViewing()}
                    >
                      {ar ? 'طلب معاينة' : 'Request a viewing'}
                    </button>
                    <p className="muted stays-viewing-cta__hint">
                      {ar
                        ? 'معاينة ميدانية للوحدة قبل الحجز — لا تلغي تواريخ التقويم.'
                        : 'An on-site visit before you book — does not lock calendar dates.'}
                    </p>
                    {stayViewingMessage ? (
                      <p className="notice" role="status">
                        {stayViewingMessage}
                      </p>
                    ) : null}
                    {stayViewingError ? (
                      <p className="notice notice--danger" role="alert">
                        {stayViewingError}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : primaryUnit ? (
              <div className="property-360__viewing">
                {isPublic && !signedIn ? (
                  <PublicViewingForm unitId={primaryUnit.id} locale={locale} />
                ) : (
                  <PublicListingActions
                    unitId={primaryUnit.id}
                    locale={locale}
                    signedIn={signedIn}
                    ownProperty={ownerBlocked}
                    depositMinor={primaryUnit.depositMinor}
                    saleDepositMinor={primaryUnit.saleDepositMinor ?? null}
                    currency={primaryUnit.currency}
                    taken={
                      primaryUnit.occupancy === 'sold'
                        ? 'sold'
                        : primaryUnit.occupancy === 'leased' &&
                            primaryUnit.listingPurpose === 'rent'
                          ? 'leased'
                          : null
                    }
                    listingPurpose={
                      primaryUnit.occupancy === 'leased' && primaryUnit.listingPurpose === 'both'
                        ? 'sale'
                        : primaryUnit.listingPurpose
                    }
                    rentMinor={primaryUnit.rentMinor}
                    salePriceMinor={primaryUnit.salePriceMinor}
                    canBook={primaryUnit.listingEnabled !== false}
                    sharePath={propertyPath}
                    shareTitle={headline}
                    shareDescription={
                      ar
                        ? property.descriptionAr || property.descriptionEn
                        : property.descriptionEn || property.descriptionAr
                    }
                  />
                )}
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
