import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, eq, gt, inArray, sql } from 'drizzle-orm';
import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import {
  addresses,
  holds,
  listings,
  outboxEvents,
  parties,
  properties,
  propertyProfiles,
  reservations,
  salesDeals,
  units,
  users,
  workflowEvents,
} from '@bhd-r/db';
import {
  applyOrgScope,
  assertUnitBookable,
  ensureProspectParty,
  getDatabase,
  PUBLIC_LEASE_DEPOSIT_FLOW,
  withElevatedRead,
  type Tx,
} from '@/lib/public-booking-neon';
import { appLink, notifyByEmail } from '@/lib/email-notify';
import { sendQueuedEmailsSoon } from '@/lib/email-outbox';
import { ensureAccountCodeMap, postSourceDocumentInTx } from '@/lib/accounting-gl-neon';
import { postingDepositHeld } from '@/lib/accounting-posting';
import { resolveApprovalPolicy } from '@/lib/approval-policy-neon';
import type { TermsBlock } from '@/lib/booking-terms';
import { depositForMode } from '@/lib/booking-deposit';
import { readTermsLetterhead, resolveBookingTerms } from '@/lib/booking-terms-neon';
import { reservationSignatureSerial } from '@/lib/contract-verify';
import { leaseSignPath } from '@/lib/lease-booking-paths';
import {
  approvedElectronically,
  BOOKING_ESIGN_DOC_CODES,
  leaseJourneyPhase,
  lifecycleOf,
  type BookingEsignDocCode,
  type ReservationLifecycle,
} from '@/lib/lease-reservation-lifecycle';
import { effectiveMinLeaseMonths } from '@/lib/lease-min-term-neon';
import { assertMayBookAsGuest } from '@/lib/own-property-booking';
import { ownerPartyScope } from '@/lib/portal-ops-data';
import { loadPropertyLocation } from '@/lib/property-location-neon';
import {
  parseReservationParty,
  partyWithoutEmbeddedFiles,
  reservationPartyError,
  type ReservationParty,
} from '@/lib/reservation-party';
import { readUnitSaleDeposits } from '@/lib/unit-sale-deposit-neon';
import { loadBookingActivityRows } from '@/lib/workflow-activity-neon';
import { loadUnitMeterFacts } from '@/lib/unit-meter-facts-neon';

export const LEASE_BOOKING_FLOW = PUBLIC_LEASE_DEPOSIT_FLOW;
export const LEASE_BOOKING_TERMS_VERSION = '2026-10';

/** How long an unpaid checkout session stays recoverable for the same booker. */
const CHECKOUT_TTL_MS = 30 * 60 * 1000;
/** A paid deposit keeps the unit reserved while the owner prepares the final contract. */
const PAID_RESERVATION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type LeaseBookingMode = 'rent' | 'sale';

export type LeaseBookingSnapshot = {
  flow: typeof LEASE_BOOKING_FLOW;
  mode: LeaseBookingMode;
  referenceCode: string;
  checkoutSessionReference: string;
  locale: 'ar' | 'en';
  listingPurpose: string;
  depositMinor: string;
  currency: string;
  rentMinor: string | null;
  salePriceMinor: string | null;
  contact: { fullName: string; phone: string; email: string | null };
  /** Tenant or buyer details the customer filled in; prefills the final contract. */
  party?: ReservationParty;
  /** `other` when the account holder books on behalf of the person in `contact`. */
  bookingFor?: 'self' | 'other';
  /** Account that completed (or will complete) the booking as the guest/tenant. */
  bookedBy?: { userId: string; displayName: string; email: string | null };
  /** Landlord who created an owner invite — never used for tenant-portal matching. */
  invitedBy?: { userId: string; displayName: string; email: string | null };
  termsVersion: string;
  termsAcceptedAt: string;
  /** Owner-written terms the customer accepted; null means platform defaults were shown. */
  ownerTerms?: {
    version: number;
    bodyAr: string | null;
    bodyEn: string | null;
    source?: 'property' | 'organization';
    blocks?: TermsBlock[];
  } | null;
  awaitingPublicDepositPayment: boolean;
  capturedAt: string;
  /** Landlord-created invite (holds the unit until tenant pays or invite expires). */
  source?: 'owner_invite' | 'public';
  /** Chosen when the landlord created the invite; overrides org policy for contract auto. */
  contractPreference?: 'electronic' | 'manual';
  /** Owner-invite commercial terms (ISO dates); used when drafting the lease. */
  leaseStartsOn?: string | null;
  handoverOn?: string | null;
  tenantTermsAcceptedAt?: string | null;
  depositPaidAt?: string;
  publicDepositPaidAt?: string;
  payment?: {
    provider: 'bhd_pay_sandbox';
    amountMinor: string;
    currency: string;
    paidAt: string;
    cardLast4?: string;
    cardBrand?: string;
  };
  salesDealId?: string;
  esign?: { signedAt: string; completed: true; evidenceEventId: string };
  lifecycle?: ReservationLifecycle;
  cancelledAt?: string;
  cancelReason?: 'guest_abandoned_checkout';
};

export class LeaseBookingError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    public readonly messageAr: string,
    message: string,
  ) {
    super(message);
    this.name = 'LeaseBookingError';
  }
}

const ERRORS = {
  unit_unavailable: [
    409,
    'الوحدة محجوزة أو غير متاحة حالياً.',
    'This unit is reserved or unavailable right now.',
  ],
  mode_unavailable: [
    409,
    'هذا الخيار غير متاح لهذه الوحدة.',
    'This option is not offered for this unit.',
  ],
  deposit_not_set: [
    409,
    'لم يحدد مالك العقار مبلغ الضمان بعد.',
    'The owner has not set a booking deposit yet.',
  ],
  not_found: [404, 'لم يتم العثور على الحجز.', 'Booking not found.'],
  forbidden: [403, 'هذا الحجز مرتبط بحساب آخر.', 'This booking belongs to another account.'],
  booking_expired: [
    409,
    'انتهت مهلة الدفع لهذا الحجز — ابدأ الحجز من جديد.',
    'The payment window for this booking expired — please start again.',
  ],
  payment_required: [
    409,
    'أكمل دفع مبلغ الضمان قبل توقيع العقد.',
    'Pay the booking deposit before signing the contract.',
  ],
  terms_changed: [
    409,
    'حدّث المالك الشروط والأحكام — راجعها ووافق عليها مجدداً.',
    'The owner updated the terms — please review and accept them again.',
  ],
  not_ready: [
    409,
    'هذه الخطوة غير متاحة الآن — حدّث الصفحة لترى أين وصل حجزك.',
    'This step is not open right now — refresh to see where your booking stands.',
  ],
  attestation_required: [
    409,
    'أكّد أولاً صحة بياناتك ومستنداتك وتحمّل المسؤولية قبل المتابعة.',
    'First confirm your details and documents are accurate and accept responsibility.',
  ],
  documents_package_incomplete: [
    409,
    'ارفع كل المستندات والشيكات المطلوبة أولاً ثم اضغط تأكيد وإرسال.',
    'Upload every required document and cheque first, then confirm and send.',
  ],
  requirement_not_found: [
    404,
    'لم يعد هذا المستند مطلوباً.',
    'This document is no longer required.',
  ],
  invalid_file: [
    400,
    'الملف غير مدعوم أو كبير جداً — أرسل صورة أو PDF بحجم أصغر.',
    'Unsupported or too large — send an image or a PDF under the size limit.',
  ],
  duplicate_file_name: [
    409,
    'اسم هذا الملف مستخدم في حقل آخر — اختر ملفاً مختلفاً لكل مستند أو شيك حتى لا يُرفع نفس الملف مرتين.',
    'This file name is already used on another field — pick a different file for each document or cheque.',
  ],
  duplicate_cheque_number: [
    409,
    'رقم الشيك مكرر في حجزك — استبدله برقم مختلف لكل شيك.',
    'This cheque number is already used on this booking — replace it with a different number for each cheque.',
  ],
  tenant_details_invalid: [
    400,
    'أكمل بيانات المستأجر أو المشتري بشكل صحيح.',
    'Complete the tenant or buyer details correctly.',
  ],
  email_unverified: [
    400,
    'أكّد البريد الإلكتروني برمز التحقق المرسل إلى بريدك.',
    'Verify the email with the OTP sent to your inbox.',
  ],
  account_mismatch: [
    409,
    'الحجز يُنشأ بحساب آخر مفتوح في المتصفح — بدّل إلى الحساب الصحيح من قائمة الحسابات ثم أكّد مجدداً.',
    'This booking would be created under another signed-in account — switch to the correct account, then confirm again.',
  ],
  own_property: [
    409,
    'لا يمكن حجز وحدتك أو تأجيرها أو شراؤها من نفس حساب المالك — استخدم حساب مستأجر أو ضيف منفصل.',
    'You cannot book, rent, or buy your own unit from the same owner account — use a separate tenant or guest account.',
  ],
  documents_incomplete: [
    400,
    'أكمل الحقول والمستندات الناقصة (نسخ البطاقات/الجواز وتواريخ الانتهاء).',
    'Complete the missing fields and documents (ID/passport copies and expiry dates).',
  ],
  passport_required: [
    400,
    'رقم الجواز إلزامي لغير العمانيين.',
    'A passport number is required for non-Omanis.',
  ],
  civil_id_expiring_soon: [
    400,
    'مدة انتهاء البطاقة أقل من شهر — جدّد بطاقتك أولاً ثم واصل تسجيل عقد الإيجار.',
    'Your ID card expires in less than a month — renew it first, then continue with the lease.',
  ],
  cr_expired: [
    400,
    'السجل التجاري منتهٍ — يجب تجديده أولاً.',
    'The commercial registration has expired — renew it first.',
  ],
  cr_expiring_soon: [
    400,
    'السجل التجاري ينتهي خلال أقل من شهرين — يجب تجديده أولاً.',
    'The commercial registration expires in under two months — renew it first.',
  ],
  term_too_short: [
    400,
    'مدة العقد أقل من الحد الأدنى الذي حدده المالك.',
    'The contract term is shorter than the owner’s minimum.',
  ],
  handover_pass_invalid: [
    400,
    'رمز التسليم غير صالح أو انتهت صلاحيته — اطلب من المستأجر تحديث صفحة حجزه وأعد المسح.',
    'The handover code is invalid or expired — ask the tenant to refresh their booking page and scan again.',
  ],
  handover_invalid: [
    400,
    'أكمل بيانات التسليم: اسم المستلم والصور بالعدد المسموح.',
    'Complete the handover details: the recipient’s name and photos within the limit.',
  ],
  handover_selfie_required: [
    409,
    'التقط صورة سيلفي لنفسك أولاً، ثم أكّد استلام العقار.',
    'Take a selfie first, then confirm you received the premises.',
  ],
  handover_handler_selfie_required: [
    409,
    'التقط صورة سيلفي لنفسك من جهازك أولاً — يُوثَّق التسليم بوجه المستلم والمسلِّم معاً.',
    'Take a selfie of yourself on your device first — the handover records both the recipient’s and the handler’s faces.',
  ],
  handover_selfie_closed: [
    409,
    'لا يُطلب منك سيلفي الآن — اطلب من ممثل المالك مسح رمزك مرة أخرى.',
    'No selfie is being asked for now — ask the owner’s representative to scan your code again.',
  ],
  handover_defects_closed: [
    409,
    'انتهت مهلة الساعات الثلاث لإرفاق ملاحظات الاستلام، واعتُبر العقار مستلماً بحالته.',
    'The three-hour window to report defects has ended; the premises count as accepted as they are.',
  ],
} as const satisfies Record<string, readonly [number, string, string]>;

export type LeaseBookingErrorCode = keyof typeof ERRORS;

export function leaseBookingFail(code: LeaseBookingErrorCode): never {
  return fail(code);
}

function fail(code: keyof typeof ERRORS): never {
  const [status, messageAr, message] = ERRORS[code];
  throw new LeaseBookingError(code, status, messageAr, message);
}

const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newReferenceCode(): string {
  return `RSV-${Array.from(randomBytes(8), (byte) => REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length]).join('')}`;
}

function newSessionReference(): string {
  return `ls_${randomBytes(18).toString('base64url')}`;
}

export function normalizeLeaseReference(value: string): string | null {
  const normalized = value.trim().toUpperCase();
  return /^RSV-[A-Z0-9]{8}$/.test(normalized) ? normalized : null;
}

export function modeAllowed(listingPurpose: string, mode: LeaseBookingMode): boolean {
  if (listingPurpose === 'both') return true;
  return listingPurpose === mode;
}

export function leasePaymentPath(
  locale: 'ar' | 'en',
  sessionReference: string,
  referenceCode: string,
) {
  const qs = new URLSearchParams({ kind: 'lease', return: leaseSignPath(locale, referenceCode) });
  return `/${locale}/payments/sandbox/${encodeURIComponent(sessionReference)}?${qs.toString()}`;
}

export async function lockKey(transaction: Tx, key: string) {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 43))`);
}

export async function findLeaseReservation(
  transaction: Tx,
  key: 'id' | 'referenceCode' | 'checkoutSessionReference',
  value: string,
) {
  const match =
    key === 'id'
      ? eq(reservations.id, value)
      : sql`${reservations.termsSnapshot}->>${sql.raw(`'${key}'`)} = ${value}`;
  return withElevatedRead(transaction, async () => {
    const rows = await transaction
      .select({
        id: reservations.id,
        organizationId: reservations.organizationId,
        unitId: reservations.unitId,
        tenantPartyId: reservations.tenantPartyId,
        status: reservations.status,
        expiresAt: reservations.expiresAt,
        convertedLeaseId: reservations.convertedLeaseId,
        termsSnapshot: reservations.termsSnapshot,
        unitCode: units.code,
        unitNameAr: units.nameAr,
        unitNameEn: units.nameEn,
        unitRentMinor: units.rentMinor,
        unitSalePriceMinor: units.salePriceMinor,
        unitCurrency: units.currency,
        unitMinorUnit: units.minorUnit,
        unitDepositMinor: units.depositMinor,
        unitFloor: units.floor,
        unitAreaSquareMeters: units.areaSquareMeters,
        propertyId: properties.id,
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        ownerPartyId: properties.ownerPartyId,
        partyEmail: parties.email,
        partyName: parties.displayName,
        partyType: parties.type,
        partyPhone: parties.phone,
      })
      .from(reservations)
      .innerJoin(units, eq(units.id, reservations.unitId))
      .innerJoin(properties, eq(properties.id, units.propertyId))
      .innerJoin(parties, eq(parties.id, reservations.tenantPartyId))
      .where(and(sql`${reservations.termsSnapshot}->>'flow' = ${LEASE_BOOKING_FLOW}`, match))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return { ...row, snapshot: row.termsSnapshot as unknown as LeaseBookingSnapshot };
  });
}

export async function assertBookingOwner(
  transaction: Tx,
  userId: string,
  partyEmail: string | null,
  bookedByUserId?: string | null,
) {
  if (bookedByUserId && bookedByUserId === userId) return;
  const user = await withElevatedRead(transaction, () =>
    transaction.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { email: true },
    }),
  );
  const userEmail = user?.email?.trim().toLowerCase();
  if (!userEmail || !partyEmail || userEmail !== partyEmail.trim().toLowerCase()) fail('forbidden');
}

/**
 * Owner invites must be paid/signed by the invitee email — never by the landlord
 * `bookedBy` session that created the invite (common when opening the email link
 * while still signed in as owner/admin).
 */
export function leaseInviteeEmail(snapshot: LeaseBookingSnapshot, partyEmail?: string | null): string {
  return (
    snapshot.contact?.email?.trim().toLowerCase() ||
    partyEmail?.trim().toLowerCase() ||
    ''
  );
}

/** Identity ?au= for the user who paid / must sign an owner invite. */
export async function leaseInviteeIdentitySubject(
  bookedByUserId: string | null | undefined,
): Promise<string | null> {
  const id = bookedByUserId?.trim() || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { db } = getDatabase();
  const row = await db.query.users.findFirst({
    where: eq(users.id, id),
    columns: { identitySubject: true },
  });
  const subject = row?.identitySubject?.trim() || '';
  return subject || null;
}

export async function assertLeaseSessionActor(
  transaction: Tx,
  userId: string,
  match: { partyEmail: string | null; snapshot: LeaseBookingSnapshot },
) {
  const invitee = leaseInviteeEmail(match.snapshot, match.partyEmail);
  if (match.snapshot.source === 'owner_invite') {
    // Before pay: invitee email only (never the landlord who created the invite).
    // After pay: also accept the userId that completed deposit (bookedBy).
    const payerId = match.snapshot.depositPaidAt
      ? match.snapshot.bookedBy?.userId ?? null
      : null;
    await assertBookingOwner(transaction, userId, invitee || null, payerId);
    return;
  }
  await assertBookingOwner(
    transaction,
    userId,
    match.partyEmail,
    match.snapshot.bookedBy?.userId,
  );
}

export type LeaseCheckoutInput = {
  unitId: string;
  mode: LeaseBookingMode;
  fullName: string;
  phone: string;
  email: string | null;
  locale: 'ar' | 'en';
  /** Reference of the terms shown to the customer (`property:n`, `organization:n`, or `default`). */
  termsRef: string;
  bookingFor: 'self' | 'other';
  party: ReservationParty;
};

export async function createLeaseBookingCheckout(claims: SessionClaims, input: LeaseCheckoutInput) {
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const preview = await withElevatedRead(transaction, async () => {
      const rows = await transaction
        .select({
          organizationId: units.organizationId,
          propertyId: units.propertyId,
          listingPurpose: units.listingPurpose,
          depositMinor: units.depositMinor,
          salePriceMinor: units.salePriceMinor,
          ownerPartyId: properties.ownerPartyId,
        })
        .from(units)
        .innerJoin(listings, eq(listings.unitId, units.id))
        .innerJoin(properties, eq(properties.id, units.propertyId))
        .where(and(eq(units.id, input.unitId), eq(listings.enabled, true)))
        .limit(1);
      const row = rows[0];
      if (!row) return undefined;
      const saleDeposits = await readUnitSaleDeposits(transaction, row.organizationId, [
        input.unitId,
      ]);
      return { ...row, saleDepositMinor: saleDeposits.get(input.unitId)?.amountMinor ?? null };
    });
    if (!preview) fail('unit_unavailable');
    if (!modeAllowed(preview.listingPurpose, input.mode)) fail('mode_unavailable');
    const depositMinor = depositForMode(
      input.mode,
      preview.depositMinor?.toString(),
      preview.saleDepositMinor,
    );
    if (!depositMinor) fail('deposit_not_set');

    await applyOrgScope(transaction, {
      organizationId: preview.organizationId,
      userId: claims.sub,
    });
    try {
      await assertMayBookAsGuest(transaction, {
        userId: claims.sub,
        organizationId: preview.organizationId,
        sessionOrganizationId: claims.organizationId,
        roles: claims.roles,
        partyId: claims.partyId,
        email: input.email,
        ownerPartyId: preview.ownerPartyId,
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'own_property') fail('own_property');
      throw error;
    }
    await lockKey(transaction, input.unitId);
    const bookerParty = await ensureProspectParty(transaction, preview.organizationId, claims);
    // Multi-tab cookie leak guard: self-booking must use the signed-in account's email.
    if (input.bookingFor === 'self') {
      const sessionEmail = (bookerParty.email ?? '').trim().toLowerCase();
      const formEmail = (
        input.email ||
        input.party.person?.email ||
        input.party.company?.email ||
        ''
      )
        .trim()
        .toLowerCase();
      if (sessionEmail && formEmail && sessionEmail !== formEmail) fail('account_mismatch');
    }
    const { upsertOwnerPartyFromReservation } = await import('@/lib/reservation-party-persist');
    const party = await upsertOwnerPartyFromReservation(transaction, {
      organizationId: preview.organizationId,
      party: input.party,
      bookingFor: input.bookingFor,
      bookerPartyId: bookerParty.id,
      bookerUserId: claims.sub,
    });
    const resolvedTerms = await resolveBookingTerms(
      transaction,
      preview.organizationId,
      preview.propertyId,
      input.mode,
    );
    const ownerTerms =
      resolvedTerms.terms && resolvedTerms.source !== 'default'
        ? {
            version: resolvedTerms.terms.version,
            bodyAr: resolvedTerms.terms.bodyAr,
            bodyEn: resolvedTerms.terms.bodyEn,
            source: resolvedTerms.source,
            blocks: resolvedTerms.terms.blocks,
          }
        : null;
    const assertTermsCurrent = () => {
      if (resolvedTerms.ref !== input.termsRef) fail('terms_changed');
    };
    const partyError = reservationPartyError(input.party, {
      mode: input.mode,
      minMonths: await effectiveMinLeaseMonths(
        transaction,
        preview.organizationId,
        preview.propertyId,
      ),
      today: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat' }).format(new Date()),
    });
    if (partyError) fail(partyError);
    const bookingParty: ReservationParty =
      input.mode === 'sale'
        ? { ...input.party, contractType: null, termMonths: null }
        : input.party;

    const now = new Date();
    const contact = {
      fullName: input.fullName.trim(),
      phone: input.phone.trim(),
      email: input.email?.trim() || null,
    };
    const booker = {
      bookingFor: input.bookingFor,
      bookedBy: {
        userId: claims.sub,
        displayName: bookerParty.displayName,
        email: bookerParty.email,
      },
    };

    const findOwnCheckout = async () => {
      const ownRows = await transaction
        .select({
          id: reservations.id,
          status: reservations.status,
          expiresAt: reservations.expiresAt,
          termsSnapshot: reservations.termsSnapshot,
        })
        .from(reservations)
        .where(
          and(
            eq(reservations.unitId, input.unitId),
            inArray(reservations.status, ['pending', 'confirmed']),
            gt(reservations.expiresAt, now),
            sql`${reservations.termsSnapshot}->>'flow' = ${LEASE_BOOKING_FLOW}`,
            sql`(
              ${reservations.tenantPartyId} in (${bookerParty.id}::uuid, ${party.id}::uuid)
              or (
                ${reservations.termsSnapshot}->'bookedBy'->>'userId' = ${claims.sub}
                and coalesce(${reservations.termsSnapshot}->>'source', '') <> 'owner_invite'
              )
            )`,
          ),
        )
        .limit(1);
      return ownRows[0];
    };

    const reuseOwnCheckout = async (
      own: NonNullable<Awaited<ReturnType<typeof findOwnCheckout>>>,
    ) => {
      const snapshot = own.termsSnapshot as unknown as LeaseBookingSnapshot;
      if (snapshot.depositPaidAt) {
        return {
          referenceCode: snapshot.referenceCode,
          sessionReference: snapshot.checkoutSessionReference,
          amountMinor: snapshot.depositMinor,
          currency: snapshot.currency,
          expiresAt: own.expiresAt.toISOString(),
          alreadyPaid: true as const,
          nextPath: leaseSignPath(input.locale, snapshot.referenceCode),
        };
      }
      assertTermsCurrent();
      const nextSnapshot: LeaseBookingSnapshot = {
        ...snapshot,
        mode: input.mode,
        depositMinor,
        locale: input.locale,
        contact,
        party: bookingParty,
        ...booker,
        termsVersion: LEASE_BOOKING_TERMS_VERSION,
        termsAcceptedAt: now.toISOString(),
        ownerTerms,
        awaitingPublicDepositPayment: true,
      };
      await transaction
        .update(reservations)
        .set({
          tenantPartyId: party.id,
          termsSnapshot: nextSnapshot,
          updatedAt: now,
        })
        .where(eq(reservations.id, own.id));
      return {
        referenceCode: snapshot.referenceCode,
        sessionReference: snapshot.checkoutSessionReference,
        amountMinor: depositMinor,
        currency: snapshot.currency,
        expiresAt: own.expiresAt.toISOString(),
        alreadyPaid: false as const,
        nextPath: leasePaymentPath(
          input.locale,
          snapshot.checkoutSessionReference,
          snapshot.referenceCode,
        ),
      };
    };

    const own = await findOwnCheckout();
    if (own) return reuseOwnCheckout(own);

    assertTermsCurrent();
    // Availability is checked again at payment; unpaid drafts must not hold the unit.
    const unit = await assertUnitBookable(transaction, input.unitId, input.mode).catch(
      (error: unknown) => {
        if (error instanceof Error && error.message === 'unit_unavailable')
          fail('unit_unavailable');
        throw error;
      },
    );
    const expiresAt = new Date(now.getTime() + CHECKOUT_TTL_MS);
    const referenceCode = newReferenceCode();
    const sessionReference = newSessionReference();

    const snapshot: LeaseBookingSnapshot = {
      flow: LEASE_BOOKING_FLOW,
      mode: input.mode,
      referenceCode,
      checkoutSessionReference: sessionReference,
      locale: input.locale,
      listingPurpose: unit.listingPurpose,
      depositMinor,
      currency: unit.currency,
      rentMinor: unit.rentMinor?.toString() ?? null,
      salePriceMinor: preview.salePriceMinor?.toString() ?? null,
      contact,
      party: bookingParty,
      ...booker,
      termsVersion: LEASE_BOOKING_TERMS_VERSION,
      termsAcceptedAt: now.toISOString(),
      ownerTerms,
      awaitingPublicDepositPayment: true,
      capturedAt: now.toISOString(),
    };

    try {
      const inserted = await transaction
        .insert(reservations)
        .values({
          organizationId: unit.organizationId,
          unitId: input.unitId,
          tenantPartyId: party.id,
          status: 'pending',
          expiresAt,
          rentMinor: unit.rentMinor,
          currency: unit.currency,
          termsSnapshot: snapshot,
        })
        .returning({ id: reservations.id });

      await transaction.insert(workflowEvents).values({
        organizationId: unit.organizationId,
        actorUserId: claims.sub,
        resourceType: 'reservation',
        resourceId: inserted[0]!.id,
        eventType: 'reservation.public_checkout_started',
        toStatus: 'pending',
        metadata: {
          referenceCode,
          mode: input.mode,
          termsVersion: LEASE_BOOKING_TERMS_VERSION,
          termsAcceptedAt: snapshot.termsAcceptedAt,
        },
      });
    } catch (error: unknown) {
      // Parallel confirm / leftover unpaid draft: reuse our row instead of a false "taken" error.
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code)
          : error &&
              typeof error === 'object' &&
              'cause' in error &&
              (error as { cause?: { code?: unknown } }).cause &&
              typeof (error as { cause: { code?: unknown } }).cause === 'object'
            ? String((error as { cause: { code?: unknown } }).cause.code ?? '')
            : '';
      if (code !== '23505') throw error;
      const raced = await findOwnCheckout();
      if (raced) return reuseOwnCheckout(raced);
      fail('unit_unavailable');
    }

    return {
      referenceCode,
      sessionReference,
      amountMinor: snapshot.depositMinor,
      currency: unit.currency,
      expiresAt: expiresAt.toISOString(),
      alreadyPaid: false as const,
      nextPath: leasePaymentPath(input.locale, sessionReference, referenceCode),
    };
  });
}

/** Payment page summary — keyed by the unguessable session reference. */
export async function lookupLeasePaymentSession(sessionReference: string) {
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const match = await findLeaseReservation(
      transaction,
      'checkoutSessionReference',
      sessionReference,
    );
    if (!match) return null;
    const inviteSource = match.snapshot.source === 'owner_invite' ? ('owner_invite' as const) : null;
    // Invite links need the invitee email so the payment page can force the correct account.
    const inviteeEmail = inviteSource
      ? leaseInviteeEmail(match.snapshot, match.partyEmail) || null
      : null;
    return {
      referenceCode: match.snapshot.referenceCode,
      mode: match.snapshot.mode,
      amountMinor: match.snapshot.depositMinor,
      currency: match.snapshot.currency,
      unitId: match.unitId,
      unitNameAr: match.unitNameAr,
      unitNameEn: match.unitNameEn,
      propertyNameAr: match.propertyNameAr,
      propertyNameEn: match.propertyNameEn,
      paid: Boolean(match.snapshot.depositPaidAt),
      expiresAt: match.expiresAt.toISOString(),
      status: match.status,
      inviteSource,
      inviteeEmail,
      inviteeName: inviteSource ? match.snapshot.contact?.fullName?.trim() || null : null,
    };
  });
}

/** Guest cancels an unpaid lease checkout — frees the draft before deposit payment. */
export async function cancelLeaseSandboxCheckout(
  claims: SessionClaims,
  sessionReference: string,
) {
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const match = await findLeaseReservation(
      transaction,
      'checkoutSessionReference',
      sessionReference,
    );
    if (!match) fail('not_found');
    await assertLeaseSessionActor(transaction, claims.sub, match);
    await applyOrgScope(transaction, { organizationId: match.organizationId, userId: claims.sub });
    await lockKey(transaction, match.id);

    const freshRows = await transaction
      .select({
        status: reservations.status,
        termsSnapshot: reservations.termsSnapshot,
      })
      .from(reservations)
      .where(eq(reservations.id, match.id))
      .limit(1);
    const fresh = freshRows[0];
    if (!fresh) fail('not_found');
    const snapshot = fresh.termsSnapshot as unknown as LeaseBookingSnapshot;
    if (snapshot.depositPaidAt) fail('not_ready');
    if (fresh.status === 'cancelled' || fresh.status === 'expired') {
      return {
        cancelled: true as const,
        referenceCode: snapshot.referenceCode,
        homePath: `/${snapshot.locale || 'ar'}`,
        unitPath: `/${snapshot.locale || 'ar'}/book/${match.unitId}?mode=${snapshot.mode}`,
      };
    }
    if (fresh.status !== 'pending') fail('not_ready');

    const now = new Date();
    await transaction
      .update(reservations)
      .set({
        status: 'cancelled',
        updatedAt: now,
        termsSnapshot: {
          ...snapshot,
          cancelledAt: now.toISOString(),
          cancelReason: 'guest_abandoned_checkout',
        },
      })
      .where(eq(reservations.id, match.id));

    await transaction.insert(workflowEvents).values({
      organizationId: match.organizationId,
      actorUserId: claims.sub,
      resourceType: 'reservation',
      resourceId: match.id,
      eventType: 'reservation.checkout_cancelled',
      fromStatus: 'pending',
      toStatus: 'cancelled',
      metadata: {
        referenceCode: snapshot.referenceCode,
        mode: snapshot.mode,
        reason: 'guest_abandoned_checkout',
      },
    });

    return {
      cancelled: true as const,
      referenceCode: snapshot.referenceCode,
      homePath: `/${snapshot.locale || 'ar'}`,
      unitPath: `/${snapshot.locale || 'ar'}/book/${match.unitId}?mode=${snapshot.mode}`,
    };
  });
}

export async function completeLeaseSandboxPayment(
  claims: SessionClaims,
  sessionReference: string,
  card: { cardLast4?: string; cardBrand?: string },
) {
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const match = await findLeaseReservation(
      transaction,
      'checkoutSessionReference',
      sessionReference,
    );
    if (!match) fail('not_found');
    await assertLeaseSessionActor(transaction, claims.sub, match);
    await applyOrgScope(transaction, { organizationId: match.organizationId, userId: claims.sub });
    await lockKey(transaction, match.id);
    await lockKey(transaction, match.unitId);

    const freshRows = await transaction
      .select({
        status: reservations.status,
        expiresAt: reservations.expiresAt,
        termsSnapshot: reservations.termsSnapshot,
      })
      .from(reservations)
      .where(eq(reservations.id, match.id))
      .limit(1);
    const fresh = freshRows[0];
    if (!fresh) fail('not_found');
    const snapshot = fresh.termsSnapshot as unknown as LeaseBookingSnapshot;
    const payerIdentity = await withElevatedRead(transaction, () =>
      transaction.query.users.findFirst({
        where: eq(users.id, claims.sub),
        columns: { identitySubject: true },
      }),
    );
    const signBase = leaseSignPath(snapshot.locale, snapshot.referenceCode);
    const payerAu = payerIdentity?.identitySubject?.trim() || '';
    const returnPath = payerAu
      ? `${signBase}${signBase.includes('?') ? '&' : '?'}au=${encodeURIComponent(payerAu)}`
      : signBase;
    if (snapshot.depositPaidAt) {
      return {
        completed: true as const,
        kind: 'lease_reservation' as const,
        referenceCode: snapshot.referenceCode,
        returnPath,
      };
    }
    const now = new Date();
    if (fresh.status !== 'pending' || fresh.expiresAt <= now) fail('booking_expired');

    // Reserve the unit only now — unpaid OTP / checkout drafts never held it.
    // Ignore this reservation: owner_invite rows intentionally block others, but
    // must not block the invitee completing their own deposit payment.
    await assertUnitBookable(transaction, match.unitId, snapshot.mode, {
      ignoreReservationId: match.id,
    }).catch((error: unknown) => {
      if (error instanceof Error && error.message === 'unit_unavailable') {
        fail('unit_unavailable');
      }
      throw error;
    });

    let salesDealId: string | undefined;
    if (snapshot.mode === 'sale') {
      const asking = match.unitSalePriceMinor ?? match.unitRentMinor;
      const deal = await transaction
        .insert(salesDeals)
        .values({
          organizationId: match.organizationId,
          reference: `SAL-${snapshot.referenceCode}`,
          propertyId: match.propertyId,
          unitId: match.unitId,
          sellerPartyId: match.ownerPartyId,
          buyerPartyId: match.tenantPartyId,
          status: 'reserved',
          askingPriceMinor: asking,
          currency: match.unitCurrency,
          minorUnit: match.unitMinorUnit,
          notes:
            snapshot.locale === 'ar'
              ? `حجز شراء من الموقع — عربون مدفوع (${snapshot.referenceCode})`
              : `Website purchase reservation — deposit paid (${snapshot.referenceCode})`,
        })
        .returning({ id: salesDeals.id });
      salesDealId = deal[0]!.id;
    }

    const paidAt = now.toISOString();
    const { policy } = await resolveApprovalPolicy(
      transaction,
      match.organizationId,
      match.propertyId,
      snapshot.mode === 'sale' ? 'sale' : 'rent',
    );
    const lifecycle = lifecycleOf(snapshot);
    const inviteeAttribution =
      snapshot.source === 'owner_invite'
        ? await withElevatedRead(transaction, () =>
            transaction.query.users.findFirst({
              where: eq(users.id, claims.sub),
              columns: { id: true, displayName: true, email: true },
            }),
          )
        : null;
    const nextSnapshot: LeaseBookingSnapshot = {
      ...snapshot,
      ...(policy.payment === 'manual'
        ? { lifecycle: { ...lifecycle, paymentReview: { status: 'pending', reportedAt: paidAt } } }
        : {}),
      awaitingPublicDepositPayment: false,
      depositPaidAt: paidAt,
      publicDepositPaidAt: paidAt,
      payment: {
        provider: 'bhd_pay_sandbox',
        amountMinor: snapshot.depositMinor,
        currency: snapshot.currency,
        paidAt,
        ...(card.cardLast4 ? { cardLast4: card.cardLast4 } : {}),
        ...(card.cardBrand ? { cardBrand: card.cardBrand } : {}),
      },
      ...(salesDealId ? { salesDealId } : {}),
      ...(inviteeAttribution
        ? {
            bookingFor: 'self' as const,
            bookedBy: {
              userId: inviteeAttribution.id,
              displayName: inviteeAttribution.displayName || 'Tenant',
              email: inviteeAttribution.email,
            },
            ...(snapshot.invitedBy
              ? { invitedBy: snapshot.invitedBy }
              : snapshot.bookedBy && snapshot.bookedBy.userId !== claims.sub
                ? { invitedBy: snapshot.bookedBy }
                : {}),
          }
        : {}),
    };

    if (inviteeAttribution && match.tenantPartyId) {
      const tenantParty = await transaction.query.parties.findFirst({
        where: eq(parties.id, match.tenantPartyId),
        columns: { id: true, metadata: true },
      });
      if (tenantParty) {
        const meta =
          tenantParty.metadata &&
          typeof tenantParty.metadata === 'object' &&
          !Array.isArray(tenantParty.metadata)
            ? { ...(tenantParty.metadata as Record<string, unknown>) }
            : {};
        await transaction
          .update(parties)
          .set({
            metadata: {
              ...meta,
              userId: inviteeAttribution.id,
              bookedByUserId: inviteeAttribution.id,
              holder: 'self',
            },
            updatedAt: now,
          })
          .where(eq(parties.id, tenantParty.id));
      }
    }

    await transaction
      .update(reservations)
      .set({
        status: 'confirmed',
        expiresAt: new Date(now.getTime() + PAID_RESERVATION_TTL_MS),
        termsSnapshot: nextSnapshot,
        updatedAt: now,
      })
      .where(eq(reservations.id, match.id));

    await transaction
      .update(holds)
      .set({ status: 'converted', updatedAt: now })
      .where(
        and(
          eq(holds.unitId, match.unitId),
          eq(holds.status, 'active'),
          eq(holds.prospectPartyId, match.tenantPartyId),
        ),
      );

    await transaction.insert(workflowEvents).values({
      organizationId: match.organizationId,
      actorUserId: claims.sub,
      resourceType: 'reservation',
      resourceId: match.id,
      eventType: 'reservation.deposit_paid',
      fromStatus: 'pending',
      toStatus: 'confirmed',
      metadata: {
        referenceCode: snapshot.referenceCode,
        mode: snapshot.mode,
        amountMinor: snapshot.depositMinor,
        currency: snapshot.currency,
        provider: 'bhd_pay_sandbox',
        ...(salesDealId ? { salesDealId } : {}),
      },
    });

    await transaction.insert(outboxEvents).values({
      organizationId: match.organizationId,
      topic: 'reservation.deposit_paid',
      aggregateType: 'reservation',
      aggregateId: match.id,
      payload: {
        referenceCode: snapshot.referenceCode,
        mode: snapshot.mode,
        unitId: match.unitId,
        amountMinor: snapshot.depositMinor,
        currency: snapshot.currency,
      },
    });

    // Booking deposit held in trust (Dr bank, Cr 2100) — linked to unit/property/tenant.
    if (snapshot.depositMinor && /^[1-9]\d*$/.test(String(snapshot.depositMinor))) {
      const map = await ensureAccountCodeMap(transaction, match.organizationId);
      await postSourceDocumentInTx(transaction, {
        organizationId: match.organizationId,
        actorUserId: claims.sub,
        occurredOn: paidAt.slice(0, 10),
        description: `عربون حجز محتجز ${snapshot.referenceCode}`.slice(0, 500),
        sourceType: 'reservation_deposit',
        sourceId: match.id,
        lines: postingDepositHeld(
          map,
          String(snapshot.depositMinor),
          {
            currency: snapshot.currency,
            propertyId: match.propertyId,
            unitId: match.unitId,
            partyId: match.tenantPartyId,
          },
          'bank',
          `عربون ${snapshot.referenceCode}`,
        ),
      });
    }

    return {
      completed: true as const,
      kind: 'lease_reservation' as const,
      referenceCode: snapshot.referenceCode,
      returnPath,
      notifyOwner: {
        organizationId: match.organizationId,
        propertyId: match.propertyId,
        reservationId: match.id,
        referenceCode: snapshot.referenceCode,
        mode: snapshot.mode,
        contactName: snapshot.contact.fullName,
      },
    };
  }).then(async (result) => {
    if (!('notifyOwner' in result) || !result.notifyOwner) return result;
    const notice = result.notifyOwner;
    const modeLabel = notice.mode === 'sale' ? 'شراء' : 'إيجار';
    await notifyByEmail({
      orgId: notice.organizationId,
      aggregateType: 'reservation',
      aggregateId: notice.reservationId,
      audience: {
        managersOf: { orgId: notice.organizationId, propertyId: notice.propertyId },
      },
      content: () => ({templateId: 'public-lease-booking-neon-1',
        tone: 'booking',
        subject: `عربون مدفوع — حجز ${modeLabel} ${notice.referenceCode}`,
        title: 'تم دفع عربون الحجز',
        intro: `دفع ${notice.contactName || 'العميل'} عربون حجز ${modeLabel} برقم ${notice.referenceCode}. العقار محجوز الآن — راجع الحجز وأكمل الخطوات التالية.`,
        details: [
          { label: 'رقم الحجز', value: notice.referenceCode },
          { label: 'النوع', value: modeLabel },
        ],
        cta: {
          label: 'فتح الحجز',
          url: appLink(`/ar/owner/bookings/${notice.reservationId}`),
        },
      }),
    });
    sendQueuedEmailsSoon();
    const { notifyOwner: _drop, ...publicResult } = result;
    return publicResult;
  });
}

type LeaseReservationMatch = NonNullable<Awaited<ReturnType<typeof findLeaseReservation>>>;

const SIGNATURE_IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** The lifecycle without the owner's working draft and stored file ids. */
function visibleLifecycle(lifecycle: ReservationLifecycle) {
  return {
    paymentUnderReview: lifecycle.paymentReview?.status === 'pending',
    approvedAt: lifecycle.approval?.at ?? null,
    approvedAutomatically: Boolean(lifecycle.approval?.automatic),
    electronic: approvedElectronically(lifecycle),
    contractPreparedAt: lifecycle.contractDraft?.savedAt ?? null,
    requirements: (lifecycle.requirements ?? []).map((item) => ({
      code: item.code,
      labelAr: item.labelAr,
      labelEn: item.labelEn,
      status: item.status,
      note: item.note ?? null,
      fileName: item.file?.name ?? null,
      submittedAt: item.file?.submittedAt ?? null,
      autoApproved: Boolean(item.autoApproved),
      verified: Boolean(item.verifiedAt) && item.status === 'approved',
    })),
    chequePayableTo: lifecycle.chequePayableTo ?? null,
    chequeBankName: lifecycle.chequeBankName ?? null,
    rentBankAccountId: lifecycle.rentBankAccountId ?? null,
    requireTenantAttestation: Boolean(lifecycle.autoFlow?.requireTenantAttestation),
    tenantAttestedAt: lifecycle.tenantAttestation?.at ?? null,
    customerDocumentsSentAt: lifecycle.customerDocumentsSentAt ?? null,
    deferUntilHandover: lifecycle.autoFlow?.deferUntilHandover ?? [],
    contractAuto: Boolean(lifecycle.autoFlow?.contractAuto || lifecycle.contract?.automatic),
    cheques: (lifecycle.chequeInstructions ?? []).map((item) => {
      const submitted = (lifecycle.chequeSubmissions ?? []).find((row) => row.key === item.key);
      return {
        key: item.key,
        kind: item.kind,
        labelAr: item.labelAr,
        labelEn: item.labelEn,
        dueOn: item.dueOn,
        amountMinor: item.amountMinor,
        currency: item.currency,
        suggestedChequeNumber: item.suggestedChequeNumber ?? null,
        status: submitted?.status ?? ('pending' as const),
        note: submitted?.note ?? null,
        bankName: submitted?.bankName ?? null,
        accountHolderName: submitted?.accountHolderName ?? null,
        accountNumber: submitted?.accountNumber ?? null,
        chequeNumber: submitted?.chequeNumber ?? null,
        fileName: submitted?.file?.name ?? null,
        submittedAt: submitted?.file?.submittedAt ?? null,
        autoApproved: Boolean(submitted?.autoApproved),
        verified: Boolean(submitted?.verifiedAt) && submitted?.status === 'approved',
      };
    }),
    contract: lifecycle.contract
      ? {
          id: lifecycle.contract.id,
          reference: lifecycle.contract.reference,
          issuedAt: lifecycle.contract.issuedAt,
          automatic: Boolean(lifecycle.contract.automatic),
        }
      : null,
    cancellation: lifecycle.cancellation
      ? {
          at: lifecycle.cancellation.at,
          reason: lifecycle.cancellation.reason,
          note: lifecycle.cancellation.note,
        }
      : null,
    bookingDocsReturn:
      lifecycle.bookingDocsReturn && !lifecycle.bookingDocsReturn.resolvedAt
        ? {
            at: lifecycle.bookingDocsReturn.at,
            note: lifecycle.bookingDocsReturn.note,
            byName: lifecycle.bookingDocsReturn.byName,
            rejected: lifecycle.bookingDocsReturn.rejected ?? [],
            replaced: lifecycle.bookingDocsReturn.replaced ?? [],
            locked: lifecycle.bookingDocsReturn.locked ?? [],
            stagedEsign: (['id-front', 'id-back', 'selfie'] as const).filter((code) =>
              Boolean(lifecycle.bookingDocsReturn?.fixFiles?.[code]),
            ),
          }
        : null,
    tenantSignedAt: lifecycle.tenantSignature?.signedAt ?? null,
    handover: lifecycle.handover
      ? {
          on: lifecycle.handover.on,
          at: lifecycle.handover.at,
          recipientName: lifecycle.handover.recipientName,
          keys: lifecycle.handover.keys,
          notes: lifecycle.handover.notes,
          byName: lifecycle.handover.byName,
          electricityReading: lifecycle.handover.electricityReading,
          waterReading: lifecycle.handover.waterReading,
          status: lifecycle.handover.status ?? ('accepted' as const),
          scanned: lifecycle.handover.method === 'scan',
          hasRecipientPhoto: Boolean(lifecycle.handover.recipientPhoto),
          hasHandlerPhoto: Boolean(lifecycle.handover.handlerPhoto),
          photos: (lifecycle.handover.photos ?? []).map((photo) => photo.index),
          acceptedAt: lifecycle.handover.acceptedAt ?? null,
          defectsUntil: lifecycle.handover.defectsUntil ?? null,
          defects: lifecycle.handover.defects
            ? {
                at: lifecycle.handover.defects.at,
                note: lifecycle.handover.defects.note,
                photos: lifecycle.handover.defects.photos.map((photo) => photo.index),
              }
            : null,
        }
      : null,
  };
}

export type LeaseLifecycleView = ReturnType<typeof visibleLifecycle>;

function leaseBookingView(match: LeaseReservationMatch) {
  const snapshot = match.snapshot;
  const lifecycle = lifecycleOf(snapshot);
  return {
    phase: leaseJourneyPhase({
      status: match.status,
      depositPaidAt: snapshot.depositPaidAt ?? null,
      esignSignedAt: snapshot.esign?.signedAt ?? null,
      lifecycle,
    }),
    lifecycle: visibleLifecycle(lifecycle),
    organizationId: match.organizationId,
    reservationId: match.id,
    referenceCode: snapshot.referenceCode,
    status: match.status,
    mode: snapshot.mode,
    unitId: match.unitId,
    unitCode: match.unitCode,
    unitNameAr: match.unitNameAr,
    unitNameEn: match.unitNameEn,
    propertyNameAr: match.propertyNameAr,
    propertyNameEn: match.propertyNameEn,
    // Prefer the captured payment amount so the paid figure never drifts if unit deposit changes later.
    depositMinor:
      snapshot.payment?.amountMinor && /^[1-9]\d*$/.test(snapshot.payment.amountMinor)
        ? snapshot.payment.amountMinor
        : snapshot.depositMinor,
    currency: snapshot.currency,
    rentMinor: snapshot.rentMinor,
    salePriceMinor: snapshot.salePriceMinor,
    contact: snapshot.contact,
    party: partyWithoutEmbeddedFiles(parseReservationParty(snapshot.party)),
    bookingFor: snapshot.bookingFor ?? 'self',
    bookedByName: snapshot.bookedBy?.displayName ?? null,
    bookedByUserId: snapshot.bookedBy?.userId ?? null,
    bookedByEmail: snapshot.bookedBy?.email ?? null,
    termsAcceptedAt: snapshot.termsAcceptedAt,
    ownerTerms: snapshot.ownerTerms ?? null,
    depositPaidAt: snapshot.depositPaidAt ?? null,
    cardLast4: snapshot.payment?.cardLast4 ?? null,
    esignSignedAt: snapshot.esign?.signedAt ?? null,
    reservedUntil: match.expiresAt.toISOString(),
    sessionReference: snapshot.checkoutSessionReference,
    inviteSource: snapshot.source === 'owner_invite' ? ('owner_invite' as const) : null,
    leaseStartsOn: snapshot.leaseStartsOn ?? null,
    handoverOn: snapshot.handoverOn ?? null,
  };
}

export async function loadLeaseBookingForViewer(userId: string, referenceCode: string) {
  const normalized = normalizeLeaseReference(referenceCode);
  if (!normalized) return null;
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const match = await findLeaseReservation(transaction, 'referenceCode', normalized);
    if (!match) return null;
    await assertLeaseSessionActor(transaction, userId, match);
    const location = await withElevatedRead(transaction, () =>
      loadPropertyLocation(transaction, match.organizationId, match.propertyId),
    ).catch(() => null);
    return { ...leaseBookingView(match), location };
  });
}

/**
 * The reservation with everything its agreement prints: landlord, premises, letterhead,
 * and once signed, the customer's signature image and its e-signature serial.
 */
export async function loadLeaseBookingAgreement(userId: string, referenceCode: string) {
  const normalized = normalizeLeaseReference(referenceCode);
  if (!normalized) return null;
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const match = await findLeaseReservation(transaction, 'referenceCode', normalized);
    if (!match) return null;
    await assertLeaseSessionActor(transaction, userId, match);
    return leaseBookingAgreementData(transaction, match);
  });
}

/**
 * The same agreement for the property side: staff of the reservation's organization with
 * `reservation.read`, and for an individual owner only on their own property. Null when the
 * reservation is not a website rent or purchase booking or the viewer may not see it.
 */
export async function loadLeaseBookingForStaff(claims: SessionClaims, reservationId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(reservationId)) return null;
  if (!claims.organizationId || !hasPermission(claims, 'reservation.read')) return null;
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const match = await findLeaseReservation(transaction, 'id', reservationId);
    if (!match || match.organizationId !== claims.organizationId) return null;
    const ownerPartyId = ownerPartyScope(claims);
    if (ownerPartyId && match.ownerPartyId !== ownerPartyId) return null;
    const agreement = await leaseBookingAgreementData(transaction, match);
    const lifecycle = lifecycleOf(match.snapshot);
    const activityLog = await loadBookingActivityRows(transaction, match.organizationId, {
      reservationId: match.id,
      contractId: lifecycle.contract?.id ?? null,
    });
    const meterFacts = await loadUnitMeterFacts(
      transaction,
      match.organizationId,
      match.propertyId,
      match.unitId,
      { excludeContractId: lifecycle.contract?.id ?? null },
    );
    return {
      ...agreement,
      propertyId: match.propertyId,
      bookedByEmail: match.snapshot.bookedBy?.email ?? null,
      paymentProvider: match.snapshot.payment?.provider ?? null,
      cardBrand: match.snapshot.payment?.cardBrand ?? null,
      salesDealId: match.snapshot.salesDealId ?? null,
      convertedLeaseId: match.convertedLeaseId,
      ownerLifecycle: lifecycle,
      activityLog,
      formUnit: {
        id: match.unitId,
        code: match.unitCode,
        // Prefer booking snapshot amounts so the contract draft follows invite overrides.
        rentMinor: match.snapshot.rentMinor ?? match.unitRentMinor?.toString() ?? null,
        salePriceMinor: match.snapshot.salePriceMinor ?? match.unitSalePriceMinor?.toString() ?? null,
        depositMinor: match.snapshot.depositMinor ?? match.unitDepositMinor?.toString() ?? null,
        currency: match.unitCurrency,
        floor: match.unitFloor,
        areaSquareMeters: match.unitAreaSquareMeters,
        electricityMeter: meterFacts.electricity.meterNumber,
        waterMeter: meterFacts.water.meterNumber,
        electricityAccount: meterFacts.electricity.accountNumber,
        waterAccount: meterFacts.water.accountNumber,
        previousElectricityReading: meterFacts.electricity.previousReading,
        previousWaterReading: meterFacts.water.previousReading,
      },
      leaseStartsOn: match.snapshot.leaseStartsOn ?? null,
      handoverOn: match.snapshot.handoverOn ?? null,
      formTenant: {
        id: match.tenantPartyId,
        displayName: match.partyName,
        type: match.partyType === 'company' ? ('company' as const) : ('person' as const),
        email: match.partyEmail,
        phone: match.partyPhone,
      },
    };
  });
}

/** The reservation behind a booking reference, for staff of its organization who may read it. */
export async function leaseReservationIdForStaff(claims: SessionClaims, referenceCode: string) {
  const normalized = normalizeLeaseReference(referenceCode);
  if (!normalized || !claims.organizationId || !hasPermission(claims, 'reservation.read')) {
    return null;
  }
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const match = await findLeaseReservation(transaction, 'referenceCode', normalized);
    if (!match || match.organizationId !== claims.organizationId) return null;
    const ownerPartyId = ownerPartyScope(claims);
    if (ownerPartyId && match.ownerPartyId !== ownerPartyId) return null;
    return match.id;
  });
}

/** The booking agreement inside an open transaction of its organization (contract pages). */
export async function loadLeaseBookingAgreementInTx(
  transaction: Tx,
  orgId: string,
  reservationId: string,
) {
  if (!/^[0-9a-f-]{36}$/i.test(reservationId)) return null;
  const match = await findLeaseReservation(transaction, 'id', reservationId);
  if (!match || match.organizationId !== orgId) return null;
  return leaseBookingAgreementData(transaction, match);
}

async function leaseBookingAgreementData(transaction: Tx, match: LeaseReservationMatch) {
  const orgId = match.organizationId;
  const esign = match.snapshot.esign ?? null;
  // Keep queries sequential on this transaction: set_config / elevated reads must not
  // race inside Promise.all (that previously surfaced as a blank 404 on /book/sign).
  return withElevatedRead(transaction, async () => {
    const [owner] = await transaction
      .select({
        displayName: parties.displayName,
        type: parties.type,
        email: parties.email,
        phone: parties.phone,
      })
      .from(parties)
      .where(and(eq(parties.organizationId, orgId), eq(parties.id, match.ownerPartyId)))
      .limit(1);

    const [premises] = await transaction
      .select({
        propertyNameAr: properties.nameAr,
        propertyNameEn: properties.nameEn,
        kind: properties.kind,
        category: properties.category,
        serialNumber: properties.serialNumber,
        governorate: addresses.governorate,
        wilayat: addresses.wilayat,
        city: addresses.city,
        area: addresses.area,
        street: addresses.street,
        buildingNumber: addresses.buildingNumber,
        postalCode: addresses.postalCode,
        deedNumber: propertyProfiles.deedNumber,
        plotNumber: propertyProfiles.plotNumber,
        furnishing: propertyProfiles.furnishing,
        parkingSpaces: propertyProfiles.parkingSpaces,
        builtUpArea: propertyProfiles.builtUpAreaSquareMeters,
        floorsCount: propertyProfiles.floorsCount,
        yearBuilt: propertyProfiles.yearBuilt,
        unitFloor: units.floor,
        unitBedrooms: units.bedrooms,
        unitBathrooms: units.bathrooms,
        unitMajlis: units.majlis,
        unitHalls: units.halls,
        unitKitchens: units.kitchens,
        unitHasPool: units.hasPool,
        unitAreaSquareMeters: units.areaSquareMeters,
      })
      .from(units)
      .innerJoin(
        properties,
        and(eq(properties.id, units.propertyId), eq(properties.organizationId, orgId)),
      )
      .innerJoin(
        addresses,
        and(eq(addresses.id, properties.addressId), eq(addresses.organizationId, orgId)),
      )
      .leftJoin(
        propertyProfiles,
        and(
          eq(propertyProfiles.propertyId, properties.id),
          eq(propertyProfiles.organizationId, orgId),
        ),
      )
      .where(and(eq(units.organizationId, orgId), eq(units.id, match.unitId)))
      .limit(1);

    const letterhead = await readTermsLetterhead(transaction, orgId).catch(() => null);
    const signaturePng = esign
      ? await transaction
          .select({
            png: sql<string | null>`${workflowEvents.metadata}->'esign'->>'signaturePng'`,
          })
          .from(workflowEvents)
          .where(
            and(
              eq(workflowEvents.organizationId, orgId),
              eq(workflowEvents.id, esign.evidenceEventId),
            ),
          )
          .limit(1)
          .then((rows) => rows[0]?.png ?? null)
      : null;
    const location = await loadPropertyLocation(transaction, orgId, match.propertyId).catch(
      () => null,
    );
    const serial = esign
      ? await reservationSignatureSerial(transaction, orgId, match.id).catch(() => null)
      : null;
    const png = signaturePng && SIGNATURE_IMAGE.test(signaturePng) ? signaturePng : null;
    return {
      ...leaseBookingView(match),
      capturedAt: match.snapshot.capturedAt,
      owner: owner ?? null,
      premises: premises ?? null,
      location,
      letterhead,
      signature: esign ? { signedAt: esign.signedAt, png, serial } : null,
    };
  });
}

const ESIGN_PNG_FIELD: Record<
  BookingEsignDocCode,
  'signaturePng' | 'idFrontPng' | 'idBackPng' | 'selfiePng'
> = {
  signature: 'signaturePng',
  'id-front': 'idFrontPng',
  'id-back': 'idBackPng',
  selfie: 'selfiePng',
};

export async function completeLeaseEsign(
  claims: SessionClaims,
  referenceCode: string,
  input: {
    signaturePng?: string | undefined;
    idFrontPng?: string | undefined;
    idBackPng?: string | undefined;
    selfiePng?: string | undefined;
  },
) {
  const normalized = normalizeLeaseReference(referenceCode);
  if (!normalized) fail('not_found');
  const { db } = getDatabase();
  return db.transaction(async (transaction) => {
    const match = await findLeaseReservation(transaction, 'referenceCode', normalized);
    if (!match) fail('not_found');
    await assertLeaseSessionActor(transaction, claims.sub, match);
    await applyOrgScope(transaction, { organizationId: match.organizationId, userId: claims.sub });
    await lockKey(transaction, match.id);

    const freshRows = await transaction
      .select({ status: reservations.status, termsSnapshot: reservations.termsSnapshot })
      .from(reservations)
      .where(eq(reservations.id, match.id))
      .limit(1);
    const fresh = freshRows[0];
    if (!fresh) fail('not_found');
    const snapshot = fresh.termsSnapshot as unknown as LeaseBookingSnapshot;
    if (!snapshot.depositPaidAt) fail('payment_required');
    if (snapshot.esign?.completed) {
      return {
        completed: true as const,
        referenceCode: normalized,
        signedAt: snapshot.esign.signedAt,
        reservationId: match.id,
      };
    }
    if (fresh.status !== 'confirmed' && fresh.status !== 'converted') fail('booking_expired');

    const lifecycle = lifecycleOf(snapshot);
    const docsReturn =
      lifecycle.bookingDocsReturn && !lifecycle.bookingDocsReturn.resolvedAt
        ? lifecycle.bookingDocsReturn
        : null;
    if (docsReturn) {
      const replaced = new Set(docsReturn.replaced ?? []);
      const partyStillOpen = (docsReturn.rejected ?? []).filter(
        (code) =>
          (code === 'civil_id_copy' || code === 'passport_copy' || code === 'cr_copy') &&
          !replaced.has(code),
      );
      if (partyStillOpen.length) fail('not_ready');
    }
    const lockedEsign = new Set<BookingEsignDocCode>(
      (docsReturn?.locked ?? []).filter((code): code is BookingEsignDocCode =>
        (BOOKING_ESIGN_DOC_CODES as readonly string[]).includes(code),
      ),
    );
    const priorEvidenceId = docsReturn?.evidenceEventId ?? null;
    const prior: Partial<
      Record<'signaturePng' | 'idFrontPng' | 'idBackPng' | 'selfiePng', string>
    > = {};
    if (lockedEsign.size && priorEvidenceId) {
      const [row] = await withElevatedRead(transaction, async () =>
        transaction
          .select({ metadata: workflowEvents.metadata })
          .from(workflowEvents)
          .where(
            and(
              eq(workflowEvents.id, priorEvidenceId),
              eq(workflowEvents.organizationId, match.organizationId),
            ),
          )
          .limit(1),
      );
      const esignMeta =
        row?.metadata && typeof row.metadata === 'object'
          ? (row.metadata as { esign?: Record<string, unknown> }).esign
          : null;
      if (esignMeta) {
        for (const field of ['signaturePng', 'idFrontPng', 'idBackPng', 'selfiePng'] as const) {
          const value = esignMeta[field];
          if (typeof value === 'string' && SIGNATURE_IMAGE.test(value)) prior[field] = value;
        }
      }
    }

    const stagedFix = async (
      code: 'id-front' | 'id-back' | 'selfie',
    ): Promise<string | undefined> => {
      const staged = docsReturn?.fixFiles?.[code];
      if (!staged?.eventId) return undefined;
      const [row] = await withElevatedRead(transaction, async () =>
        transaction
          .select({ metadata: workflowEvents.metadata })
          .from(workflowEvents)
          .where(
            and(
              eq(workflowEvents.id, staged.eventId),
              eq(workflowEvents.organizationId, match.organizationId),
            ),
          )
          .limit(1),
      );
      const value =
        row?.metadata && typeof row.metadata === 'object'
          ? (row.metadata as { dataUrl?: unknown }).dataUrl
          : null;
      return typeof value === 'string' && SIGNATURE_IMAGE.test(value) ? value : undefined;
    };

    const pick = async (
      code: BookingEsignDocCode,
      fromInput: string | undefined,
    ): Promise<string> => {
      const field = ESIGN_PNG_FIELD[code];
      if (lockedEsign.has(code)) {
        const kept = prior[field];
        if (!kept) fail('not_ready');
        return kept;
      }
      if (fromInput && SIGNATURE_IMAGE.test(fromInput)) return fromInput;
      if (code === 'id-front' || code === 'id-back' || code === 'selfie') {
        const staged = await stagedFix(code);
        if (staged) return staged;
      }
      fail('not_ready');
    };

    const signaturePng = await pick('signature', input.signaturePng);
    const idFrontPng = await pick('id-front', input.idFrontPng);
    const idBackPng = await pick('id-back', input.idBackPng);
    const selfiePng = await pick('selfie', input.selfiePng);

    const signedAt = new Date().toISOString();
    // Evidence images live on their own resource type so reservation timelines stay light.
    const evidence = await transaction
      .insert(workflowEvents)
      .values({
        organizationId: match.organizationId,
        actorUserId: claims.sub,
        resourceType: 'reservation_esign_evidence',
        resourceId: match.id,
        eventType: 'reservation.esign_evidence',
        metadata: {
          referenceCode: normalized,
          esign: {
            signedAt,
            signaturePng,
            idFrontPng,
            idBackPng,
            selfiePng,
            reusedLocked: [...lockedEsign],
          },
        },
      })
      .returning({ id: workflowEvents.id });
    const evidenceEventId = evidence[0]!.id;

    await transaction.insert(workflowEvents).values({
      organizationId: match.organizationId,
      actorUserId: claims.sub,
      resourceType: 'reservation',
      resourceId: match.id,
      eventType: 'reservation.esign_completed',
      fromStatus: fresh.status,
      toStatus: fresh.status,
      metadata: {
        referenceCode: normalized,
        signedAt,
        evidenceEventId,
        hasSignature: true,
        hasIdFront: true,
        hasIdBack: true,
        hasSelfie: true,
        reusedLocked: [...lockedEsign],
      },
    });

    await transaction.insert(outboxEvents).values({
      organizationId: match.organizationId,
      topic: 'reservation.esign_completed',
      aggregateType: 'reservation',
      aggregateId: match.id,
      payload: { referenceCode: normalized, signedAt, mode: snapshot.mode },
    });

    await transaction
      .update(reservations)
      .set({
        termsSnapshot: { ...snapshot, esign: { signedAt, completed: true, evidenceEventId } },
        updatedAt: new Date(),
      })
      .where(eq(reservations.id, match.id));

    return {
      completed: true as const,
      referenceCode: normalized,
      signedAt,
      reservationId: match.id,
    };
  });
}
