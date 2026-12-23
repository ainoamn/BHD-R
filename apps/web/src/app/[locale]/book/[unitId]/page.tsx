import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { isPaymentSandboxPilotEnabled } from '@bhd-r/config';
import { Link } from '@/i18n/navigation';
import { LeaseDepositCheckout } from '@/components/lease-deposit-checkout';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { loadBookingContacts, type BookingContactsForViewer } from '@/lib/booking-contacts-neon';
import { depositForMode } from '@/lib/booking-deposit';
import type { BookingPartySeed } from '@/lib/booking-party-draft';
import { loadBookingPartySeed } from '@/lib/booking-party-draft-neon';
import { loadBookingTermsForUnit } from '@/lib/booking-terms-neon';
import { localizedName } from '@/lib/format';
import { loadMinLeaseMonthsForUnit } from '@/lib/lease-min-term-neon';
import { DEFAULT_MIN_LEASE_MONTHS } from '@/lib/reservation-party';
import { loadPublicPropertyShowcaseFromNeon } from '@/lib/load-public-property-neon';
import { loadPublicUnitFromNeon } from '@/lib/load-public-unit-neon';
import { toPublicMediaSrc } from '@/lib/public-media-url';
import { getViewer } from '@/lib/viewer';
import { withTimedResult } from '@/lib/with-timeout';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

type Mode = 'rent' | 'sale';

export const metadata: Metadata = {
  title: 'Book | حجز',
  robots: { index: false, follow: false },
};

function allowedModesFor(listingPurpose: string): Mode[] {
  if (listingPurpose === 'both') return ['rent', 'sale'];
  return listingPurpose === 'sale' ? ['sale'] : ['rent'];
}

export default async function BookUnitPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; unitId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale, unitId } = await params;
  const locale = rawLocale === 'en' ? 'en' : 'ar';
  setRequestLocale(locale);
  const ar = locale === 'ar';
  const query = await searchParams;
  const requestedMode: Mode | null =
    query.mode === 'sale' ? 'sale' : query.mode === 'rent' ? 'rent' : null;

  const viewer = await getViewer();
  if (!viewer) {
    const next = `/${locale}/book/${unitId}${requestedMode ? `?mode=${requestedMode}` : ''}`;
    redirect(`/${locale}/login?next=${encodeURIComponent(next)}`);
  }
  const { tenantCorrectionScreen } = await import('@/lib/tenant-correction-page');
  const locked = await tenantCorrectionScreen(locale, viewer.id);
  if (locked) return locked;
  if (!hasDatabaseUrl()) redirect(`/${locale}/units/${unitId}`);

  const unitResult = await withTimedResult(loadPublicUnitFromNeon(unitId), 8_000, 'book-unit');
  if (unitResult.status === 'ok' && !unitResult.value) notFound();
  const unit = unitResult.status === 'ok' ? unitResult.value : null;

  const depositByMode: Partial<Record<Mode, string>> = {};
  for (const option of unit ? allowedModesFor(unit.listingPurpose) : []) {
    const amount = depositForMode(
      option,
      unit?.deposit?.amountMinor,
      unit?.saleDeposit?.amountMinor,
    );
    if (amount) depositByMode[option] = amount;
  }
  const listedModes = unit ? allowedModesFor(unit.listingPurpose) : (['rent'] as Mode[]);
  const bookableModes = listedModes.filter((option) => depositByMode[option]);
  const allowedModes = bookableModes.length ? bookableModes : listedModes;
  const mode: Mode =
    requestedMode && allowedModes.includes(requestedMode) ? requestedMode : allowedModes[0]!;

  let cover: string | null = null;
  if (unit) {
    cover = toPublicMediaSrc(unit.images[0]?.url) ?? unit.images[0]?.url ?? null;
    if (!cover) {
      const showcase = await withTimedResult(
        loadPublicPropertyShowcaseFromNeon(unit.propertyId),
        3_000,
        'book-cover',
      );
      const first = showcase.status === 'ok' ? showcase.value?.gallery?.[0]?.url : undefined;
      cover = toPublicMediaSrc(first) ?? first ?? null;
    }
  }

  const title = unit
    ? `${localizedName(locale, unit.propertyNameAr, unit.propertyNameEn)} — ${localizedName(locale, unit.unitNameAr, unit.unitNameEn)}`
    : '';
  const hasDeposit = Boolean(depositByMode[mode]);
  const paymentEnabled = isPaymentSandboxPilotEnabled();

  const termsResult =
    unit && hasDeposit && paymentEnabled
      ? await withTimedResult(loadBookingTermsForUnit(unitId, allowedModes), 5_000, 'book-terms')
      : null;
  const termsByMode = termsResult?.status === 'ok' ? termsResult.value : {};

  const contactsFallback: BookingContactsForViewer = {
    self: {
      fullName: viewer?.displayName?.trim() ?? '',
      phone: null,
      email: viewer?.email?.trim() || null,
    },
    saved: [],
    canSave: false,
  };
  const contactsResult =
    unit && hasDeposit && paymentEnabled && viewer
      ? await withTimedResult(
          loadBookingContacts({
            userId: viewer.id,
            organizationId: viewer.organizationId ?? null,
            partyId: viewer.partyId ?? null,
            roles: viewer.roles,
            permissions: viewer.permissions,
            email: viewer.email ?? null,
            displayName: viewer.displayName,
          }),
          4_000,
          'book-contacts',
        )
      : null;
  const contacts = contactsResult?.status === 'ok' ? contactsResult.value : contactsFallback;
  const partySeedFallback: BookingPartySeed = {
    identity: null,
    bookingParty: null,
    serverDraft: null,
    bookingFor: 'self',
  };
  const partySeedResult =
    unit && hasDeposit && paymentEnabled && viewer
      ? await withTimedResult(
          loadBookingPartySeed({
            organizationId: unit.organizationId,
            claims: {
              sub: viewer.id,
              sid: viewer.id,
              organizationId: viewer.organizationId,
              partyId: viewer.partyId,
              roles: viewer.roles as never,
              permissions: viewer.permissions as never,
              locale: viewer.locale,
              sessionVersion: 0,
            },
          }),
          5_000,
          'book-party-seed',
        )
      : null;
  const partySeed =
    partySeedResult?.status === 'ok' ? partySeedResult.value : partySeedFallback;
  const minTermResult =
    unit && hasDeposit && paymentEnabled
      ? await withTimedResult(loadMinLeaseMonthsForUnit(unitId), 3_000, 'book-min-term')
      : null;
  const minLeaseMonths =
    minTermResult?.status === 'ok' ? minTermResult.value : DEFAULT_MIN_LEASE_MONTHS;

  return (
    <section
      className="stays-book-shell stays-book-shell--wide-form"
      data-stay-book-immersive="true"
    >
      <aside className="stays-book-shell__aside">
        <div className="stays-book-shell__aside-inner">
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="stays-book-shell__aside-bg" src={cover} alt="" />
          ) : (
            <div className="stays-book-shell__aside-bg stays-book-shell__aside-bg--fallback" />
          )}
          <div className="stays-book-shell__aside-scrim" />
          <div className="stays-book-shell__aside-content">
            <div className="stays-book-shell__topbar">
              <Link className="stays-book-shell__back" href={`/units/${unitId}`}>
                {ar ? '← العودة للعقار' : '← Back to property'}
              </Link>
              <Link
                className="stays-book-shell__lang"
                href={`/book/${unitId}?mode=${mode}`}
                locale={ar ? 'en' : 'ar'}
                hrefLang={ar ? 'en' : 'ar'}
                lang={ar ? 'en' : 'ar'}
                aria-label={ar ? 'Switch to English' : 'التبديل إلى العربية'}
              >
                <span aria-hidden="true">🌐</span>
                {ar ? 'English' : 'العربية'}
              </Link>
            </div>
            <div className="stays-book-shell__intro">
              <span
                className="stays-book-shell__brand logo__product logo__product--on-dark"
                aria-label="BHD R"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/bhd-official-symbol.svg" alt="" width="156" height="52" />
                <i>R</i>
              </span>
              <p className="stays-book-shell__headline">
                {ar ? (
                  <>
                    {mode === 'sale' ? 'عقارك القادم' : 'بيتك القادم'} على بُعد أربع خطوات
                    <span>بمبلغ ضمان آمن عبر BHD R</span>
                  </>
                ) : (
                  <>
                    {mode === 'sale' ? 'Your next property' : 'Your next home'} is four steps away
                    <span>with a secure deposit through BHD R</span>
                  </>
                )}
              </p>
              {title ? <p className="stays-book-shell__place">{title}</p> : null}
              <p className="stays-book-shell__lede">
                {ar
                  ? 'خطوات بسيطة وواضحة، ونحن معك في كل واحدة منها:'
                  : 'Simple, clear steps, and we are with you through each one:'}
              </p>
              <ol className="stays-book-shell__steps">
                {(ar
                  ? [
                      'تقرأ الشروط والأحكام وتوافق عليها.',
                      'تعرّفنا بنفسك.',
                      'تدفع مبلغ الضمان بأمان.',
                      'توقّع العقد وترفق مستنداتك إلكترونياً، ثم تستلم المفاتيح.',
                    ]
                  : [
                      'Read and accept the terms and conditions.',
                      'Tell us about yourself.',
                      'Pay the deposit securely.',
                      'Sign the contract and attach your documents online, then get the keys.',
                    ]
                ).map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="stays-book-shell__cta">
                {ar ? 'ابدأ إجراءات الحجز الآن' : 'Start your booking now'}
                <span
                  className="stays-book-shell__cta-arrow stays-book-shell__cta-arrow--down"
                  aria-hidden="true"
                >
                  ↓
                </span>
                <span
                  className="stays-book-shell__cta-arrow stays-book-shell__cta-arrow--side"
                  aria-hidden="true"
                >
                  {ar ? '←' : '→'}
                </span>
              </p>
            </div>
          </div>
        </div>
      </aside>

      <div className="stays-book-shell__panel">
        {!unit ? (
          <section className="stays-checkout stays-checkout--wizard stays-checkout--page">
            <h2>{ar ? 'تعذّر تحميل العقار مؤقتاً' : 'Property temporarily unavailable'}</h2>
            <p className="notice" role="status">
              {ar
                ? 'استغرق الاتصال بقاعدة البيانات وقتاً أطول من المعتاد — أعد المحاولة خلال لحظات.'
                : 'The database took longer than usual — please retry in a moment.'}
            </p>
            <a className="button button--primary" href={`/${locale}/book/${unitId}?mode=${mode}`}>
              {ar ? 'إعادة المحاولة' : 'Retry'}
            </a>
          </section>
        ) : !hasDeposit || !paymentEnabled ? (
          <section className="stays-checkout stays-checkout--wizard stays-checkout--page">
            <h2>{ar ? 'الحجز الإلكتروني غير متاح بعد' : 'Online booking is not available yet'}</h2>
            <p className="stays-checkout__property muted">{title}</p>
            <p className="notice" role="status">
              {!hasDeposit
                ? ar
                  ? 'لم يحدد مالك العقار مبلغ الضمان (العربون) لهذه الوحدة بعد. يمكنك طلب معاينة وسيتواصل معك المالك.'
                  : 'The owner has not set a booking deposit for this unit yet. You can request a viewing and the owner will contact you.'
                : ar
                  ? 'دفع مبلغ الضمان إلكترونياً غير مفعّل حالياً. يمكنك طلب معاينة وسيتواصل معك المالك.'
                  : 'Online deposit payment is not enabled right now. You can request a viewing and the owner will contact you.'}
            </p>
            <Link className="button button--primary" href={`/units/${unitId}`}>
              {ar ? 'العودة وطلب معاينة' : 'Back to request a viewing'}
            </Link>
          </section>
        ) : (
          <LeaseDepositCheckout
            locale={locale}
            unitId={unitId}
            organizationId={unit.organizationId}
            draftOwnerId={viewer.id}
            title={title}
            initialMode={mode}
            allowedModes={allowedModes}
            depositByMode={depositByMode}
            currency={unit.deposit?.currency ?? unit.rent.currency}
            rentMinor={unit.rent.amountMinor}
            salePriceMinor={unit.salePrice?.amountMinor ?? null}
            termsByMode={termsByMode}
            contacts={contacts}
            partySeed={partySeed}
            minLeaseMonths={minLeaseMonths}
            property={{
              category: unit.category,
              areaSquareMeters: unit.areaSquareMeters,
              bedrooms: unit.bedrooms,
              bathrooms: unit.bathrooms,
              governorate: unit.governorate,
              wilayat: unit.wilayat,
            }}
          />
        )}
      </div>
    </section>
  );
}
