'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  LeaseTotalsSummary,
  DEPOSIT_METHOD_LABELS,
  FREQUENCY_LABELS,
  PAYMENT_METHOD_LABELS,
  RECURRENCE_LABELS,
  SCOPE_LABELS,
  periodText,
  pick,
} from '@/components/lease-terms-view';
import { LeaseRequirementsPicker } from '@/components/lease-requirements-picker';
import { MissingFieldsBanner } from '@/components/missing-fields-banner';
import { NoteTranslateBar } from '@/components/note-translate';
import { browserGet, browserMutation, browserNextMutation } from '@/lib/api';
import type { AccountingSettings } from '@/lib/accounting-integrity';
import type { ContactSummary } from '@/lib/contacts-shared';
import { formatMoney } from '@/lib/format';
import {
  DEFAULT_LEASE_DOCUMENT_RULES,
  type DocumentRequirementPick,
  type LeaseDocumentRules,
} from '@/lib/lease-document-rules';
import { missingLeaseContractFields } from '@/lib/lease-form-missing';
import {
  meterIssueMessage,
  meterSideIssue,
  type MeterUtility,
} from '@/lib/meter-reading';
import {
  ADJUSTMENT_RECURRENCES,
  ADJUSTMENT_SCOPES,
  DEFAULT_VAT_RATE_PERCENT,
  DEPOSIT_METHODS,
  PAYMENT_FREQUENCIES,
  PAYMENT_METHODS,
  addDays,
  buildRentSchedule,
  computeLeaseTerms,
  contractPeriod,
  endDateForMonths,
  formatMinor,
  graceDaysBetween,
  isIsoDate,
  minorDigitsFor,
  nextChequeNumber,
  parseMoney,
  type LeaseAdjustmentDraft,
  type LeaseDepositItemDraft,
  type LeaseTermsDraft,
  type LeaseTermsError,
} from '@/lib/lease-terms';
import { OMAN_BANKS } from '@/lib/stay-deposit-refund';
import { isOmaniNationality } from '@/lib/lease-document-rules';
import type { PropertyRecordTenant, PropertyRecordUnit } from '@/lib/property-records-neon';

export type LeaseTenantDraft = {
  partyId: string;
  entityType: 'person' | 'company';
  nameAr: string;
  nameEn: string;
  civilId: string;
  passport: string;
  nationality: string;
  crNumber: string;
  crExpiry: string;
  signatoryName: string;
  signatoryCivilId: string;
  /** Used for smart document suggestions (Omani vs expatriate signatory). */
  signatoryNationality: string;
  phone: string;
  /** Alternate / secondary phone (رقم الهاتف البديل). */
  altPhone: string;
  email: string;
};

export type LeaseContractPayload = {
  unitId: string;
  tenant: Omit<LeaseTenantDraft, 'partyId'> & { partyId?: string };
  terms: LeaseTermsDraft;
};

const EMPTY_TENANT: LeaseTenantDraft = {
  partyId: '',
  entityType: 'person',
  nameAr: '',
  nameEn: '',
  civilId: '',
  passport: '',
  nationality: '',
  crNumber: '',
  crExpiry: '',
  signatoryName: '',
  signatoryCivilId: '',
  signatoryNationality: '',
  phone: '',
  altPhone: '',
  email: '',
};

/** Placeholder leftovers such as "0" are not a saved phone number. */
function usablePhone(value: string | undefined): string {
  const text = value?.trim() ?? '';
  const digits = text.replace(/\D/g, '');
  if (!digits || /^0+$/.test(digits) || digits.length < 8) return '';
  return text;
}

function seedTenant(initial?: Partial<LeaseTenantDraft>): LeaseTenantDraft {
  const next = { ...EMPTY_TENANT, ...initial };
  return { ...next, phone: next.phone.trim(), altPhone: usablePhone(next.altPhone) };
}

/** Directory/renewal: only lock values already on file — empty gaps stay editable. */
function tenantValueLocked(
  value: string,
  opts: { tenantFromDirectory: boolean; renewalMode: boolean },
): boolean {
  if (!(opts.tenantFromDirectory || opts.renewalMode)) return false;
  return value.trim().length > 0;
}

/** Fields the tenant may still be asked to complete on the slim renewal wizard. */
const TENANT_RENEWAL_SLIM_GAP_CODES = new Set([
  'phone',
  'monthly_rent',
  'starts',
  'ends',
  'schedule',
  'schedule_rows',
  'payment_method',
  'payment_frequency',
  'payment_day',
  // Cheque payee / bank are owner accounting data — seeded server-side, never tenant gaps.
]);

type DirectoryHit = PropertyRecordTenant & {
  civilId?: string | null;
  crNumber?: string | null;
  roles?: string[] | undefined;
};

type PartyApiRow = {
  id: string;
  type: 'person' | 'company';
  displayName: string;
  email: string | null;
  phone: string | null;
  roles?: string[];
  identityDocuments?: Array<{ documentType: string; number: string }>;
};

function contactAsTenant(row: {
  id: string;
  displayName: string;
  type: 'person' | 'company';
  email: string | null;
  phone: string | null;
  civilId?: string | null | undefined;
  crNumber?: string | null | undefined;
}): LeaseTenantDraft {
  return {
    ...EMPTY_TENANT,
    partyId: row.id,
    entityType: row.type,
    nameAr: row.displayName,
    email: row.email ?? '',
    phone: row.phone ?? '',
    civilId: row.civilId?.trim() || '',
    crNumber: row.crNumber?.trim() || '',
  };
}

function partyDocsOf(row: PartyApiRow): { civilId: string; crNumber: string } {
  const docs = row.identityDocuments ?? [];
  const civil = docs.find((doc) => doc.documentType === 'civil_id')?.number ?? '';
  const cr = docs.find((doc) => doc.documentType === 'commercial_registration')?.number ?? '';
  return {
    civilId: civil.startsWith('••••') ? '' : civil,
    crNumber: cr.startsWith('••••') ? '' : cr,
  };
}

function matchesDirectoryQuery(row: DirectoryHit, needle: string): boolean {
  const q = needle.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  const hay = [row.displayName, row.email, row.phone, row.civilId, row.crNumber]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (hay.includes(q)) return true;
  if (digits.length >= 4 && (row.phone ?? '').replace(/\D/g, '').includes(digits)) return true;
  if (digits.length >= 4 && (row.civilId ?? '').replace(/\D/g, '').includes(digits)) return true;
  if (digits.length >= 3 && (row.crNumber ?? '').replace(/\D/g, '').includes(digits)) return true;
  return false;
}

const EXTRA_SUGGESTIONS: Array<[string, string]> = [
  ['إنترنت', 'Internet'],
  ['مواقف سيارات', 'Parking'],
  ['رسوم خدمات', 'Service charges'],
  ['كهرباء', 'Electricity'],
  ['ماء', 'Water'],
  ['صيانة', 'Maintenance'],
  ['عمولة', 'Commission'],
  ['خصم ترحيبي', 'Welcome discount'],
];

const ERROR_TEXT: Record<LeaseTermsError, [string, string]> = {
  invalid_dates: [
    'تحقّق من التواريخ: النهاية بعد البداية، وتاريخ الاستلام لا يتجاوز البداية.',
    'Check the dates: end after start, handover not after start.',
  ],
  invalid_amount: ['الإيجار الشهري غير صحيح.', 'Monthly rent is invalid.'],
  invalid_schedule: [
    'جدول الدفع غير مكتمل: تحقّق من التواريخ والمبالغ.',
    'The payment schedule is incomplete: check dates and amounts.',
  ],
  invalid_terms: [
    'تحقّق من النسب والمبالغ وبنود الإضافات والتأمين.',
    'Check rates, amounts, extra items and deposit lines.',
  ],
  meters_required: [
    'قراءة عداد الكهرباء والماء إلزامية.',
    'Electricity and water meter readings are required.',
  ],
  handover_required: [
    'تاريخ استلام الوحدة إلزامي (لحساب فترة السماح).',
    'Unit handover date is required (for the grace period).',
  ],
  bank_account_required: [
    'اختر حساباً بنكياً لتُكتب الشيكات باسمه، أو أضف حساباً جديداً.',
    'Choose a bank account for the cheque payee, or add a new one.',
  ],
  duplicate_cheque_number: [
    'رقم شيك مكرر في العقد. لكل شيك رقم مختلف.',
    'A cheque number is repeated. Each cheque needs its own number.',
  ],
};

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat' }).format(new Date());
}

function decimal(minor: string | null | undefined, digits: number): string {
  if (!minor || !/^\d+$/.test(minor)) return '';
  return formatMinor(Number(minor), digits).replace(/\.?0+$/, '');
}

function initialDraft(unit: PropertyRecordUnit | undefined): LeaseTermsDraft {
  const digits = minorDigitsFor(unit?.currency ?? 'OMR');
  // Signing day = today → handover next day → lease start on handover (editable later).
  const signedOn = todayIso();
  const handoverOn = addDays(signedOn, 1);
  const startsOn = handoverOn;
  return {
    contractType: '',
    usageType: '',
    municipalFormNo: '',
    municipalContractNo: '',
    rentCalcMode: 'full',
    monthlyRent: decimal(unit?.rentMinor, digits),
    rentAreaSqm: unit?.areaSquareMeters ?? '',
    rentPerSqm: '',
    handoverOn,
    startsOn,
    endsOn: endDateForMonths(startsOn, 12),
    paymentDay: '5',
    paymentMethod: 'cheque',
    paymentFrequency: 'monthly',
    vatEnabled: false,
    vatRate: DEFAULT_VAT_RATE_PERCENT,
    vatMode: 'with_rent',
    vatChequeCount: '1',
    municipalityFeeEnabled: true,
    municipalityFeePayer: 'owner',
    registrationFee: '1',
    otherTaxName: '',
    otherTaxRate: '',
    graceAsDiscount: true,
    deposit: decimal(unit?.depositMinor ?? unit?.rentMinor, digits),
    depositItems: [],
    chequeBankName: '',
    chequeAccountName: '',
    rentBankAccountId: '',
    schedule: [],
    vatChequeNumbers: [],
    adjustments: [],
    electricityReading: '',
    waterReading: '',
    electricityAccountNumber: '',
    waterAccountNumber: '',
    electricityMeterNumber: '',
    waterMeterNumber: '',
    electricityMeterReplaced: false,
    waterMeterReplaced: false,
    notes: '',
  };
}

type SectionTone =
  | 'main'
  | 'tenant'
  | 'docs'
  | 'unit'
  | 'rent'
  | 'tax'
  | 'extra'
  | 'deposit'
  | 'schedule'
  | 'notes'
  | 'summary';

type WizardStepId =
  | 'main'
  | 'tenant'
  | 'docs'
  | 'unit'
  | 'rent'
  | 'taxes'
  | 'extras'
  | 'deposit'
  | 'schedule'
  | 'totals'
  | 'notes'
  | 'review';

const STEP_GAP_CODES: Record<WizardStepId, readonly string[]> = {
  main: ['unit', 'contract_type', 'usage_type'],
  tenant: ['tenant_name', 'civil_id', 'phone', 'cr_number', 'cr_expiry', 'signatory'],
  docs: [],
  unit: ['electricity', 'water', 'electricity_photo', 'water_photo'],
  rent: [
    'monthly_rent',
    'area',
    'rent_sqm',
    'handover',
    'starts',
    'ends',
    'payment_day',
    'payment_method',
    'payment_frequency',
  ],
  taxes: [],
  extras: [],
  deposit: ['deposit'],
  schedule: ['schedule', 'schedule_rows', 'rent_bank', 'cheque_bank', 'cheque_name'],
  totals: [],
  notes: [],
  review: [],
};

const TENANT_SLIM_STEP_GAP_CODES: Partial<Record<WizardStepId, readonly string[]>> = {
  tenant: ['phone'],
  rent: ['monthly_rent', 'starts', 'ends'],
  schedule: ['schedule', 'schedule_rows'],
};

function Section({
  title,
  tone,
  active,
  children,
}: {
  title: string;
  tone: SectionTone;
  active: boolean;
  children: ReactNode;
}) {
  if (!active) return null;
  return (
    <fieldset className={`lcf-section lcf-section--${tone}`}>
      <legend>
        <span className="lcf-section__swatch" aria-hidden="true" />
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

function Field({
  id,
  label,
  hint,
  wide,
  required,
  missing,
  children,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  wide?: boolean;
  required?: boolean | undefined;
  missing?: boolean | undefined;
  children: ReactNode;
}) {
  const classes = [
    'field',
    wide ? 'span-2' : '',
    required ? 'field--required-mark' : '',
    required && missing ? 'field--missing' : '',
    required && !missing ? 'field--ok' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const cleanLabel = label.replace(/\s*\*\s*$/, '');
  return (
    <div className={classes}>
      <label htmlFor={id}>
        {cleanLabel}
        {required ? (
          <span
            className={missing ? 'field__required' : 'field__ok-mark'}
            title={missing ? 'مطلوب' : 'مكتمل'}
          >
            {' '}
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? <p className="field__hint muted">{hint}</p> : null}
    </div>
  );
}

const MONEY_PATTERN = '\\d{1,12}(\\.\\d{1,3})?';

/**
 * Manual lease contract, modelled on the BHD-OM contract screen: main data, tenant
 * (person or company), unit and meters, rent and term, VAT and fees, deposit,
 * payment schedule with cheques, VAT cheques, extra charges / discounts and summary.
 */
export type LeaseBankAccountOption = {
  id: string;
  labelAr: string;
  labelEn: string;
  bankName: string;
  accountHolderName: string;
  accountHolderNameEn?: string;
  defaultForRent?: boolean;
  active?: boolean;
  propertyIds?: string[];
};

/** Prior contract meter snapshot shown on renewals (kept; new readings are optional). */
export type LeasePreviousMeters = {
  electricityReading?: string | undefined;
  waterReading?: string | undefined;
  electricityReadingPhoto?: string | undefined;
  waterReadingPhoto?: string | undefined;
};

export function LeaseContractForm({
  units,
  tenants,
  canSign,
  locale,
  busy,
  onSubmit,
  onCancel,
  initialTenant,
  initialTerms,
  termsSeed,
  heading,
  submitLabel,
  footnote,
  bankAccounts = [],
  propertyId = null,
  deferUntilHandover = [],
  municipalAfterHandover = false,
  lockTenantName = false,
  lockStartsOn = false,
  renewalMode = false,
  tenantRenewalSlim = false,
  previousMeters = null,
  tenantFromDirectory = false,
  paidDepositMinor = null,
  arabonReceiptHref = null,
  arabonReceiptLabel = null,
  requirements,
  onRequirementsChange,
  documentRules = DEFAULT_LEASE_DOCUMENT_RULES,
  requirementsLocked = false,
  lead = null,
  formError = null,
  tenantPhoneEditable = false,
  onTenantPhonesCommit,
  tenantPhoneNotice = null,
}: {
  units: PropertyRecordUnit[];
  tenants: PropertyRecordTenant[];
  canSign: boolean;
  locale: 'ar' | 'en';
  busy: boolean;
  onSubmit: (payload: LeaseContractPayload) => void;
  onCancel: () => void;
  /** Server / parent error shown next to the save button (e.g. renewal API failure). */
  formError?: string | null | undefined;
  /** Prefilled tenant, e.g. the customer of a website booking. */
  initialTenant?: Partial<LeaseTenantDraft> | undefined;
  /** Terms saved earlier, to edit instead of starting over. */
  initialTerms?: LeaseTermsDraft | undefined;
  /** Contract term the customer asked for, used when there is no saved draft yet. */
  termsSeed?: { months?: number } | undefined;
  heading?: string | undefined;
  submitLabel?: string | undefined;
  /** Replaces the note on who approves the contract. */
  footnote?: string | undefined;
  /** Org bank accounts from accounting settings — bind rent receipts. */
  bankAccounts?: LeaseBankAccountOption[] | undefined;
  /** Property for auto-selecting a linked rent bank account. */
  propertyId?: string | null | undefined;
  /** From approval policy: fields filled after tenant sign / at handover. */
  deferUntilHandover?: ReadonlyArray<'meters' | 'handoverOn'> | undefined;
  /**
   * Website bookings: hide municipal form/contract numbers here; they are required
   * on the booking page after premises handover.
   */
  municipalAfterHandover?: boolean | undefined;
  /** Booking flow: Arabic tenant name is read-only from the client profile. */
  lockTenantName?: boolean | undefined;
  /** Renewal: start date is fixed to the day after the previous contract ends. */
  lockStartsOn?: boolean | undefined;
  /**
   * Renewal addendum: lock main/tenant/rent; keep previous meters; only term length/end editable
   * for rent section; taxes/extras/deposit stay editable.
   */
  renewalMode?: boolean | undefined;
  /**
   * Tenant portal renewal: only contact + rent dates + schedule/summary/review.
   * Other contract sections stay filled from the previous term but hidden.
   */
  tenantRenewalSlim?: boolean | undefined;
  /** Prior meter readings/photos kept on screen while optional new ones can be added. */
  previousMeters?: LeasePreviousMeters | null | undefined;
  /**
   * Booking flow: tenant is loaded from the reservation; change only via address book
   * (or add a new contact), not by typing fields.
   */
  tenantFromDirectory?: boolean | undefined;
  /** Owner renewal: primary and alternate phones stay editable and save immediately. */
  tenantPhoneEditable?: boolean | undefined;
  onTenantPhonesCommit?:
    | ((phones: { phone: string; altPhone: string }) => void | Promise<void>)
    | undefined;
  /** Shown beside the tenant phones immediately after an owner edit. */
  tenantPhoneNotice?: string | null | undefined;
  /**
   * Website booking: paid arabon in minor units. Locks «مبلغ التأمين» to that figure so it
   * cannot drift when the unit deposit/rent later changes.
   */
  paidDepositMinor?: string | null | undefined;
  /** Official arabon receipt URL (opens in a new window / popup). */
  arabonReceiptHref?: string | null | undefined;
  arabonReceiptLabel?: string | null | undefined;
  /** When set with onRequirementsChange, shows the smart documents picker. */
  requirements?: DocumentRequirementPick[] | undefined;
  onRequirementsChange?: ((next: DocumentRequirementPick[]) => void) | undefined;
  documentRules?: LeaseDocumentRules | undefined;
  /** True when a saved requirements list should not be auto-replaced. */
  requirementsLocked?: boolean | undefined;
  /** Shown under the step progress (e.g. collapsible client request on bookings). */
  lead?: ReactNode | undefined;
}) {
  const ar = locale === 'ar';
  const t = (arText: string, enText: string) => (ar ? arText : enText);
  const [unitId, setUnitId] = useState(units[0]?.id ?? '');
  const [wizardStep, setWizardStep] = useState<WizardStepId>(
    tenantRenewalSlim ? 'tenant' : 'main',
  );
  const [showAllFields, setShowAllFields] = useState(false);
  const slim = Boolean(tenantRenewalSlim && renewalMode);
  /** Booking policy: start date tracks handover until the owner edits start explicitly. */
  const [startsFollowsHandover, setStartsFollowsHandover] = useState(true);
  /** Progressive reveal cursor for taxes / extras (booking form). */
  const [taxUnlock, setTaxUnlock] = useState(0);
  const [extrasUnlock, setExtrasUnlock] = useState(0);
  const unit = units.find((item) => item.id === unitId);
  const meterFacts = {
    electricity: {
      accountNumber: unit?.electricityAccount ?? null,
      meterNumber: unit?.electricityMeter ?? null,
      previousReading:
        (renewalMode ? previousMeters?.electricityReading : null) ??
        unit?.previousElectricityReading ??
        null,
    },
    water: {
      accountNumber: unit?.waterAccount ?? null,
      meterNumber: unit?.waterMeter ?? null,
      previousReading:
        (renewalMode ? previousMeters?.waterReading : null) ?? unit?.previousWaterReading ?? null,
    },
  };
  const currency = unit?.currency ?? 'OMR';
  const digits = minorDigitsFor(currency);
  const bookingTenantSnapshot = useRef<LeaseTenantDraft>(seedTenant(initialTenant));
  const [tenant, setTenant] = useState<LeaseTenantDraft>(() => seedTenant(initialTenant));
  const [directory, setDirectory] = useState<DirectoryHit[]>(tenants);
  const [directoryQuery, setDirectoryQuery] = useState('');
  const [directoryHits, setDirectoryHits] = useState<DirectoryHit[]>([]);
  const [directorySearching, setDirectorySearching] = useState(false);
  const [addingContact, setAddingContact] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const [newContact, setNewContact] = useState({
    type: 'person' as 'person' | 'company',
    displayName: '',
    phone: '',
    email: '',
    civilId: '',
    commercialRegistration: '',
  });
  const paidDepositMajor = paidDepositMinor ? decimal(paidDepositMinor, digits) : '';
  /** Booking arabon lock, or renewal: deposit was paid once and is returned at end of tenancy. */
  const depositLocked = Boolean(paidDepositMajor) || renewalMode;
  const [draft, setDraft] = useState<LeaseTermsDraft>(() => {
    const paid = paidDepositMinor
      ? decimal(paidDepositMinor, minorDigitsFor(units[0]?.currency ?? 'OMR'))
      : '';
    if (initialTerms) {
      return paid ? { ...initialTerms, deposit: paid } : initialTerms;
    }
    const base = initialDraft(units[0]);
    return {
      ...base,
      ...(paid ? { deposit: paid } : {}),
      ...(termsSeed?.months ? { endsOn: endDateForMonths(base.startsOn, termsSeed.months) } : {}),
    };
  });
  const [months, setMonths] = useState(() => {
    if (
      initialTerms &&
      isIsoDate(initialTerms.startsOn) &&
      isIsoDate(initialTerms.endsOn) &&
      initialTerms.endsOn > initialTerms.startsOn
    ) {
      return String(Math.max(1, contractPeriod(initialTerms.startsOn, initialTerms.endsOn).months));
    }
    if (termsSeed?.months) return String(termsSeed.months);
    return '12';
  });
  const [localError, setLocalError] = useState<string | null>(null);
  const [localBanks, setLocalBanks] = useState(bankAccounts);
  const [editingBankLink, setEditingBankLink] = useState(false);
  const [addingBank, setAddingBank] = useState(false);
  const [newBank, setNewBank] = useState({
    bankName: OMAN_BANKS[0] ?? '',
    accountHolderName: '',
    accountHolderNameEn: '',
  });
  const [savingBank, setSavingBank] = useState(false);

  const set = <K extends keyof LeaseTermsDraft>(key: K, value: LeaseTermsDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const setTenantField = <K extends keyof LeaseTenantDraft>(key: K, value: LeaseTenantDraft[K]) =>
    setTenant((current) => ({ ...current, [key]: value }));
  const money = (minor: number) => (
    <span dir="ltr">{formatMoney(String(Math.round(minor)), currency, locale)}</span>
  );

  useEffect(() => {
    setLocalBanks(bankAccounts);
  }, [bankAccounts]);

  useEffect(() => {
    setDirectory((current) => {
      const map = new Map(current.map((row) => [row.id, row]));
      for (const row of tenants) map.set(row.id, row);
      return [...map.values()];
    });
  }, [tenants]);

  useEffect(() => {
    if (!tenantFromDirectory) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/portal/contacts', {
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
          cache: 'no-store',
        });
        if (!response.ok || cancelled) return;
        const body = (await response.json()) as { contacts?: ContactSummary[] };
        const rows = (body.contacts ?? [])
          .filter(
            (row) =>
              row.status === 'active' &&
              (row.roles.includes('tenant') ||
                row.roles.includes('prospect') ||
                row.id === bookingTenantSnapshot.current.partyId),
          )
          .map((row): DirectoryHit => ({
            id: row.id,
            displayName: row.displayName,
            type: row.type,
            email: row.email,
            phone: row.phone,
            roles: row.roles,
          }));
        if (cancelled || !rows.length) return;
        setDirectory((current) => {
          const map = new Map(current.map((row) => [row.id, row]));
          for (const row of rows) map.set(row.id, row);
          return [...map.values()].sort((a, b) => a.displayName.localeCompare(b.displayName, 'ar'));
        });
      } catch {
        /* keep the booking tenant only */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantFromDirectory]);

  const directoryRef = useRef(directory);
  directoryRef.current = directory;
  const selectedPartyIdRef = useRef(tenant.partyId);
  selectedPartyIdRef.current = tenant.partyId;

  useEffect(() => {
    const needle = directoryQuery.trim();
    if (!needle) {
      setDirectoryHits([]);
      setDirectorySearching(false);
      return;
    }
    const local = directoryRef.current
      .filter((row) => matchesDirectoryQuery(row, needle))
      .slice(0, 40);
    setDirectoryHits(local);
    if (needle.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setDirectorySearching(true);
      void (async () => {
        try {
          const rows = await browserGet<PartyApiRow[]>(
            `/v1/parties?query=${encodeURIComponent(needle)}`,
          );
          if (cancelled) return;
          const mapped: DirectoryHit[] = rows
            .filter(
              (row) =>
                !row.roles?.length ||
                row.roles.includes('tenant') ||
                row.roles.includes('prospect') ||
                row.id === bookingTenantSnapshot.current.partyId ||
                row.id === selectedPartyIdRef.current,
            )
            .map((row) => {
              const docs = partyDocsOf(row);
              return {
                id: row.id,
                displayName: row.displayName,
                type: row.type,
                email: row.email,
                phone: row.phone,
                roles: row.roles,
                civilId: docs.civilId || null,
                crNumber: docs.crNumber || null,
              };
            });
          setDirectoryHits((current) => {
            const map = new Map<string, DirectoryHit>();
            for (const row of [...mapped, ...current]) {
              map.set(row.id, { ...map.get(row.id), ...row });
            }
            return [...map.values()].sort((a, b) =>
              a.displayName.localeCompare(b.displayName, 'ar'),
            );
          });
          setDirectory((current) => {
            const map = new Map(current.map((row) => [row.id, row]));
            for (const row of mapped) map.set(row.id, { ...map.get(row.id), ...row });
            return [...map.values()];
          });
        } catch {
          /* local hits already shown */
        } finally {
          if (!cancelled) setDirectorySearching(false);
        }
      })();
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [directoryQuery]);

  const activeBankAccounts = useMemo(
    () => localBanks.filter((row) => row.active !== false),
    [localBanks],
  );
  const selectedBank = activeBankAccounts.find((row) => row.id === draft.rentBankAccountId);
  const selectedPayee = selectedBank
    ? (selectedBank.accountHolderNameEn || selectedBank.accountHolderName).trim()
    : '';

  function bindBankAccount(id: string, accounts: LeaseBankAccountOption[] = activeBankAccounts) {
    const account = accounts.find((row) => row.id === id);
    const payee = account ? (account.accountHolderNameEn || account.accountHolderName).trim() : '';
    setDraft((current) => ({
      ...current,
      rentBankAccountId: id,
      ...(account
        ? {
            chequeBankName: account.bankName,
            chequeAccountName: payee,
          }
        : { chequeBankName: '', chequeAccountName: '' }),
    }));
    setEditingBankLink(false);
  }

  async function saveNewBankAccount() {
    const bankName = newBank.bankName.trim();
    const accountHolderName = newBank.accountHolderName.trim();
    const accountHolderNameEn = newBank.accountHolderNameEn.trim();
    if (bankName.length < 2 || accountHolderName.length < 2) {
      setLocalError(
        t(
          'أدخل اسم البنك واسم صاحب الحساب لإضافة الحساب.',
          'Enter the bank and account holder to add an account.',
        ),
      );
      return;
    }
    setSavingBank(true);
    setLocalError(null);
    try {
      const current = await fetch('/api/owner/accounting/settings', {
        credentials: 'same-origin',
      }).then(async (response) => {
        if (!response.ok) throw new Error(t('تعذر تحميل الحسابات.', 'Could not load accounts.'));
        return (await response.json()) as { settings: AccountingSettings };
      });
      const id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `bank-${Date.now().toString(36)}`;
      const nextSettings: AccountingSettings = {
        ...current.settings,
        bankAccounts: [
          ...current.settings.bankAccounts,
          {
            id,
            labelAr: accountHolderName.slice(0, 120),
            labelEn: (accountHolderNameEn || accountHolderName).slice(0, 120),
            bankName: bankName.slice(0, 160),
            accountHolderName: accountHolderName.slice(0, 160),
            accountHolderNameEn: accountHolderNameEn.slice(0, 160),
            iban: '',
            accountNumber: '',
            currency: current.settings.baseCurrency || currency,
            active: true,
            defaultForRent: current.settings.bankAccounts.every((row) => !row.defaultForRent),
            propertyIds: propertyId ? [propertyId] : [],
            ledgerAccountId: null,
          },
        ],
      };
      const saved = await browserNextMutation<{ settings: AccountingSettings }>(
        '/api/owner/accounting/settings',
        { method: 'PUT', body: JSON.stringify(nextSettings) },
      );
      const mapped: LeaseBankAccountOption[] = saved.settings.bankAccounts.map((row) => ({
        id: row.id,
        labelAr: row.labelAr,
        labelEn: row.labelEn,
        bankName: row.bankName,
        accountHolderName: row.accountHolderName,
        accountHolderNameEn: row.accountHolderNameEn,
        defaultForRent: row.defaultForRent,
        active: row.active,
        propertyIds: row.propertyIds,
      }));
      setLocalBanks(mapped);
      bindBankAccount(id, mapped);
      setAddingBank(false);
      setNewBank({
        bankName: OMAN_BANKS[0] ?? '',
        accountHolderName: '',
        accountHolderNameEn: '',
      });
    } catch (error) {
      setLocalError(
        error instanceof Error
          ? error.message
          : t('تعذّر حفظ الحساب البنكي.', 'Could not save the bank account.'),
      );
    } finally {
      setSavingBank(false);
    }
  }

  useEffect(() => {
    if ((draft.rentBankAccountId ?? '').trim()) return;
    if (!activeBankAccounts.length) return;
    const linked = propertyId
      ? activeBankAccounts.find((row) => row.propertyIds?.includes(propertyId))
      : undefined;
    const picked =
      linked ?? activeBankAccounts.find((row) => row.defaultForRent) ?? activeBankAccounts[0];
    if (!picked) return;
    bindBankAccount(picked.id);
    // Auto-bind once when bank accounts / property become available.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional one-shot seed
  }, [activeBankAccounts, propertyId]);

  const scheduleRentMinor = useMemo(() => {
    if (draft.rentCalcMode === 'per_meter') {
      const area = Number(draft.rentAreaSqm);
      const rate = parseMoney(draft.rentPerSqm, digits);
      return area > 0 && rate ? Math.round(area * rate) : 0;
    }
    return parseMoney(draft.monthlyRent, digits) ?? 0;
  }, [draft.rentCalcMode, draft.rentAreaSqm, draft.rentPerSqm, draft.monthlyRent, digits]);

  const paymentDay = Number(draft.paymentDay);
  const basisValid =
    scheduleRentMinor > 0 &&
    Number.isInteger(paymentDay) &&
    paymentDay >= 1 &&
    paymentDay <= 31 &&
    isIsoDate(draft.startsOn) &&
    isIsoDate(draft.endsOn) &&
    draft.endsOn > draft.startsOn;

  const defaultSchedule = useMemo(
    () =>
      basisValid
        ? buildRentSchedule({
            startsOn: draft.startsOn,
            endsOn: draft.endsOn,
            monthlyRentMinor: scheduleRentMinor,
            paymentDay,
            frequency: draft.paymentFrequency,
          })
        : [],
    [
      basisValid,
      draft.startsOn,
      draft.endsOn,
      scheduleRentMinor,
      paymentDay,
      draft.paymentFrequency,
    ],
  );

  // Base inputs changed: rebuild dates/amounts, keep cheque numbers already typed.
  useEffect(() => {
    setDraft((current) => ({
      ...current,
      schedule: defaultSchedule.map((row, index) => ({
        dueOn: row.dueOn,
        rent: formatMinor(row.rentMinor, digits),
        chequeNumber: current.schedule[index]?.chequeNumber ?? '',
        bankName: current.schedule[index]?.bankName ?? '',
      })),
    }));
  }, [defaultSchedule, digits]);

  const deferMeters = deferUntilHandover.includes('meters');
  const deferHandover = deferUntilHandover.includes('handoverOn') || renewalMode;
  const meterDetailsRequired = renewalMode || !deferMeters;

  useEffect(() => {
    setDraft((current) => {
      const next = { ...current };
      let changed = false;
      const fill = (key: keyof LeaseTermsDraft, value: string | null) => {
        if (!value || String(current[key] ?? '').trim()) return;
        (next as Record<string, unknown>)[key] = value;
        changed = true;
      };
      fill('electricityAccountNumber', meterFacts.electricity.accountNumber);
      fill('waterAccountNumber', meterFacts.water.accountNumber);
      if (!current.electricityMeterReplaced) {
        fill('electricityMeterNumber', meterFacts.electricity.meterNumber);
      }
      if (!current.waterMeterReplaced) {
        fill('waterMeterNumber', meterFacts.water.meterNumber);
      }
      return changed ? next : current;
    });
  }, [
    meterFacts.electricity.accountNumber,
    meterFacts.electricity.meterNumber,
    meterFacts.water.accountNumber,
    meterFacts.water.meterNumber,
  ]);

  const meterProblem = (utility: MeterUtility) => {
    const facts = meterFacts[utility];
    const replaced = Boolean(
      utility === 'electricity' ? draft.electricityMeterReplaced : draft.waterMeterReplaced,
    );
    const reading =
      (utility === 'electricity' ? draft.electricityReading : draft.waterReading)?.trim() || '';
    const account =
      (utility === 'electricity' ? draft.electricityAccountNumber : draft.waterAccountNumber)?.trim() ||
      facts.accountNumber;
    const meterNumber = replaced
      ? (utility === 'electricity' ? draft.electricityMeterNumber : draft.waterMeterNumber)?.trim() ||
        ''
      : (utility === 'electricity' ? draft.electricityMeterNumber : draft.waterMeterNumber)?.trim() ||
        facts.meterNumber;
    return meterSideIssue({
      previousReading: facts.previousReading,
      nextReading: reading || null,
      replaced,
      accountNumber: account || null,
      meterNumber: meterNumber || null,
      previousMeterNumber: facts.meterNumber,
      requireDetails: meterDetailsRequired && !slim,
    });
  };
  const meterProblems = (['electricity', 'water'] as const)
    .map((utility) => {
      const issue = meterProblem(utility);
      return issue ? meterIssueMessage(issue, ar, utility) : null;
    })
    .filter((message): message is string => Boolean(message));
  /** Renewal addendum: new meter readings/photos are always optional (previous kept if any). */
  const metersOptional = renewalMode;
  const draftForCompute = useMemo((): LeaseTermsDraft => {
    if (!renewalMode || !previousMeters) return draft;
    return {
      ...draft,
      electricityReading:
        draft.electricityReading?.trim() || previousMeters.electricityReading || '',
      waterReading: draft.waterReading?.trim() || previousMeters.waterReading || '',
      electricityReadingPhoto:
        draft.electricityReadingPhoto?.trim() || previousMeters.electricityReadingPhoto || '',
      waterReadingPhoto: draft.waterReadingPhoto?.trim() || previousMeters.waterReadingPhoto || '',
    };
  }, [draft, renewalMode, previousMeters]);
  const result = useMemo(
    () =>
      computeLeaseTerms(draftForCompute, currency, digits, {
        deferUntilHandover:
          metersOptional && !draft.electricityReading?.trim() && !draft.waterReading?.trim()
            ? [...deferUntilHandover, 'meters' as const]
            : deferUntilHandover,
      }),
    [
      draftForCompute,
      currency,
      digits,
      deferUntilHandover,
      metersOptional,
      draft.electricityReading,
      draft.waterReading,
    ],
  );
  const terms = result.ok ? result.terms : null;
  const missingFields = useMemo(() => {
    const all = missingLeaseContractFields({
      unitId,
      tenant,
      draft: draftForCompute,
      digits,
      deferMeters: deferMeters || metersOptional,
      deferHandover,
    });
    if (!slim) return all;
    return all.filter((field) => TENANT_RENEWAL_SLIM_GAP_CODES.has(field.code));
  }, [unitId, tenant, draftForCompute, digits, deferMeters, metersOptional, deferHandover, slim]);
  const missingCodes = useMemo(
    () => new Set(missingFields.map((field) => field.code)),
    [missingFields],
  );
  const gap = (code: string) => missingCodes.has(code);

  const wizardSteps = useMemo((): WizardStepId[] => {
    if (slim) {
      return ['tenant', 'rent', 'schedule', 'totals', 'review'];
    }
    const steps: WizardStepId[] = ['main', 'tenant'];
    if (requirements && onRequirementsChange) steps.push('docs');
    steps.push('unit', 'rent', 'taxes', 'extras', 'deposit', 'schedule', 'totals', 'review');
    return steps;
  }, [requirements, onRequirementsChange, slim]);

  useEffect(() => {
    if (!wizardSteps.includes(wizardStep)) {
      setWizardStep(wizardSteps[0] ?? 'main');
    }
  }, [wizardSteps, wizardStep]);

  const wizardScrollReady = useRef(false);
  useEffect(() => {
    if (!wizardScrollReady.current) {
      wizardScrollReady.current = true;
      return;
    }
    document.getElementById('lcf-wizard-progress')?.scrollIntoView({ block: 'start' });
  }, [wizardStep]);

  useEffect(() => {
    if (!depositLocked || !paidDepositMajor) return;
    setDraft((current) =>
      current.deposit === paidDepositMajor ? current : { ...current, deposit: paidDepositMajor },
    );
  }, [depositLocked, paidDepositMajor]);

  useEffect(() => {
    if (!municipalAfterHandover || renewalMode) return;
    setDraft((current) => {
      if (current.depositItems.length) return current;
      return {
        ...current,
        depositItems: [
          {
            method: 'cheque',
            amount: current.deposit,
            reference: '',
            bankName: '',
            dueOn: '',
          },
        ],
      };
    });
  }, [municipalAfterHandover, renewalMode]);

  const stepIndex = Math.max(0, wizardSteps.indexOf(wizardStep));
  const isFirstStep = stepIndex <= 0;
  const isLastStep = stepIndex >= wizardSteps.length - 1;
  const reviewMode = wizardStep === 'review';
  const stepActive = (id: WizardStepId) => {
    if (slim && !wizardSteps.includes(id)) return false;
    return reviewMode || wizardStep === id;
  };
  /** Essentials-only: hide optional filled chrome unless the user opts into «show all». */
  const showExtra = showAllFields || reviewMode;
  /** Website booking: only empty fields (rent & term always stay visible). */
  const bookingSparse = municipalAfterHandover && !renewalMode;
  const hideFilled = bookingSparse && !showExtra;
  const showGapField = (code: string, filled: boolean) => !hideFilled || !filled || gap(code);

  const stepTitles: Record<WizardStepId, [string, string]> = {
    main: ['📝 بيانات العقد الرئيسية', '📝 Main contract data'],
    tenant: ['👤 المستأجر', '👤 Tenant'],
    docs: ['📎 المستندات المطلوبة من العميل', '📎 Documents required from client'],
    unit: ['🏢 الوحدة والعدادات', '🏢 Unit & meters'],
    rent: ['💰 الإيجار والمدة', '💰 Rent & term'],
    taxes: ['🧾 الضرائب والرسوم', '🧾 Taxes & fees'],
    extras: ['➕ مبالغ إضافية / خصومات', '➕ Extra charges & discounts'],
    deposit: ['🛡️ التأمين (الوديعة)', '🛡️ Insurance (deposit)'],
    schedule: ['📅 جدول الدفع', '📅 Payment schedule'],
    totals: ['📊 الملخص المالي', '📊 Financial summary'],
    notes: ['🗒️ ملاحظات', '🗒️ Notes'],
    review: ['✅ مراجعة والتحقق', '✅ Review & confirm'],
  };

  async function readMeterPhoto(
    file: File | null,
    key: 'electricityReadingPhoto' | 'waterReadingPhoto',
  ) {
    if (!file) {
      set(key, '');
      return;
    }
    if (!file.type.startsWith('image/') || file.size > 1_200_000) {
      setLocalError(
        t(
          'ارفع صورة واضحة للعداد (حتى نحو 1 ميغابايت).',
          'Upload a clear meter photo (up to ~1 MB).',
        ),
      );
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('read_failed'));
      reader.readAsDataURL(file);
    });
    setLocalError(null);
    set(key, dataUrl);
  }

  const currentStepGaps = useMemo(() => {
    const codes = slim
      ? (TENANT_SLIM_STEP_GAP_CODES[wizardStep] ?? [])
      : (STEP_GAP_CODES[wizardStep] ?? []);
    return missingFields.filter((field) => codes.includes(field.code));
  }, [missingFields, wizardStep, slim]);

  async function persistTenantProfileGaps() {
    const partyId = tenant.partyId.trim();
    if (!partyId || slim) return;
    const civilId = tenant.civilId.trim();
    const passport = tenant.passport.trim();
    const nationality = tenant.nationality.trim();
    const phone = tenant.phone.trim();
    const email = tenant.email.trim();
    const nameEn = tenant.nameEn.trim();
    const crNumber = tenant.crNumber.trim();
    const crExpiry = tenant.crExpiry.trim();
    const signatoryName = tenant.signatoryName.trim();
    const signatoryCivilId = tenant.signatoryCivilId.trim();
    const signatoryNationality = tenant.signatoryNationality.trim();
    if (
      !civilId &&
      !passport &&
      !nationality &&
      !phone &&
      !email &&
      !nameEn &&
      !crNumber &&
      !crExpiry &&
      !signatoryName &&
      !signatoryCivilId &&
      !signatoryNationality
    ) {
      return;
    }
    try {
      await browserNextMutation(`/api/portal/contacts/${encodeURIComponent(partyId)}/profile-gaps`, {
        method: 'POST',
        body: JSON.stringify({
          ...(civilId ? { civilId } : {}),
          ...(passport ? { passport } : {}),
          ...(nationality ? { nationality } : {}),
          ...(phone ? { phone } : {}),
          ...(email ? { email } : {}),
          ...(nameEn ? { nameEn } : {}),
          ...(crNumber ? { crNumber } : {}),
          ...(crExpiry ? { crExpiry } : {}),
          ...(signatoryName ? { signatoryName } : {}),
          ...(signatoryCivilId ? { signatoryCivilId } : {}),
          ...(signatoryNationality ? { signatoryNationality } : {}),
        }),
      });
    } catch {
      /* Form can continue; address-book sync retries on final submit. */
    }
  }

  async function goNext() {
    if (wizardStep === 'unit' && meterProblems.length) {
      setLocalError(meterProblems[0] ?? null);
      return;
    }
    if (currentStepGaps.length) {
      setLocalError(
        t(
          `أكمل حقول هذا القسم أولاً (${currentStepGaps.length} ناقص).`,
          `Complete this section first (${currentStepGaps.length} missing).`,
        ),
      );
      return;
    }
    if (wizardStep === 'tenant') {
      await persistTenantProfileGaps();
    }
    setLocalError(null);
    const next = wizardSteps[stepIndex + 1];
    if (next) setWizardStep(next);
  }

  function goBack() {
    setLocalError(null);
    const prev = wizardSteps[stepIndex - 1];
    if (prev) setWizardStep(prev);
  }
  const period =
    isIsoDate(draft.startsOn) && isIsoDate(draft.endsOn) && draft.endsOn > draft.startsOn
      ? contractPeriod(draft.startsOn, draft.endsOn)
      : null;
  const graceDays = isIsoDate(draft.handoverOn ?? '')
    ? graceDaysBetween(draft.handoverOn ?? null, draft.startsOn)
    : 0;
  const isCheque = draft.paymentMethod === 'cheque';
  const vatWithRent = draft.vatEnabled && draft.vatMode === 'with_rent';

  function changeUnit(nextId: string) {
    const next = units.find((item) => item.id === nextId);
    setUnitId(nextId);
    if (!next) return;
    const nextDigits = minorDigitsFor(next.currency);
    setDraft((current) => ({
      ...current,
      monthlyRent: decimal(next.rentMinor, nextDigits),
      deposit: depositLocked
        ? current.deposit
        : decimal(next.depositMinor ?? next.rentMinor, nextDigits),
      rentAreaSqm: next.areaSquareMeters ?? current.rentAreaSqm,
    }));
  }

  function changeHandover(value: string) {
    const count = Number(months);
    setDraft((current) => {
      const follow = startsFollowsHandover && !lockStartsOn;
      const startsOn = follow && isIsoDate(value) ? value : current.startsOn;
      return {
        ...current,
        handoverOn: value,
        startsOn,
        endsOn:
          follow && isIsoDate(startsOn) && Number.isInteger(count) && count > 0
            ? endDateForMonths(startsOn, count)
            : current.endsOn,
      };
    });
  }

  function changeStart(value: string) {
    setStartsFollowsHandover(false);
    const count = Number(months);
    setDraft((current) => ({
      ...current,
      startsOn: value,
      endsOn:
        isIsoDate(value) && Number.isInteger(count) && count > 0
          ? endDateForMonths(value, count)
          : current.endsOn,
    }));
  }

  function changeMonths(value: string) {
    setMonths(value);
    const count = Number(value);
    if (isIsoDate(draft.startsOn) && Number.isInteger(count) && count > 0 && count <= 120) {
      set('endsOn', endDateForMonths(draft.startsOn, count));
    }
  }

  function changeEnd(value: string) {
    set('endsOn', value);
    if (isIsoDate(draft.startsOn) && isIsoDate(value) && value > draft.startsOn) {
      setMonths(String(contractPeriod(draft.startsOn, value).months));
    }
  }

  async function pickTenant(partyId: string) {
    if (!partyId) {
      if (tenantFromDirectory) {
        setTenant(bookingTenantSnapshot.current);
        setDirectoryQuery('');
        return;
      }
      setTenantField('partyId', '');
      setDirectoryQuery('');
      return;
    }
    if (
      tenantFromDirectory &&
      partyId === bookingTenantSnapshot.current.partyId &&
      bookingTenantSnapshot.current.nameAr
    ) {
      setTenant(bookingTenantSnapshot.current);
      setDirectoryQuery('');
      setDirectoryHits([]);
      return;
    }
    const party =
      directoryHits.find((item) => item.id === partyId) ??
      directory.find((item) => item.id === partyId);
    if (!party) {
      setTenantField('partyId', '');
      return;
    }
    let next = contactAsTenant(party);
    try {
      const detailed = await browserGet<PartyApiRow>(
        `/v1/parties/${encodeURIComponent(partyId)}?includeSensitive=true`,
      );
      const docs = partyDocsOf(detailed);
      next = contactAsTenant({
        id: detailed.id,
        displayName: detailed.displayName,
        type: detailed.type,
        email: detailed.email,
        phone: detailed.phone,
        civilId: docs.civilId || party.civilId,
        crNumber: docs.crNumber || party.crNumber,
      });
    } catch {
      /* keep summary fields from the hit */
    }
    setTenant(next);
    setDirectoryQuery('');
    setDirectoryHits([]);
  }

  async function createContact() {
    const name = newContact.displayName.trim();
    if (name.length < 2) {
      setLocalError(t('أدخل اسم جهة الاتصال.', 'Enter the contact name.'));
      return;
    }
    setSavingContact(true);
    setLocalError(null);
    try {
      const result = await browserMutation<{ id?: string; party?: { id?: string } }>(
        '/v1/parties',
        {
          method: 'POST',
          body: JSON.stringify({
            type: newContact.type,
            displayName: name,
            email: newContact.email.trim() || undefined,
            phone: newContact.phone.trim() || undefined,
            roles: ['tenant'],
            address: {
              countryCode: 'OM',
              governorate: 'مسقط',
              wilayat: 'مسقط',
              city: 'مسقط',
              primary: true,
            },
            identityDocuments: [
              ...(newContact.type === 'person' && newContact.civilId.trim()
                ? [
                    {
                      documentType: 'civil_id' as const,
                      number: newContact.civilId.trim(),
                      issuingCountryCode: 'OM',
                    },
                  ]
                : []),
              ...(newContact.type === 'company' && newContact.commercialRegistration.trim()
                ? [
                    {
                      documentType: 'commercial_registration' as const,
                      number: newContact.commercialRegistration.trim(),
                      issuingCountryCode: 'OM',
                    },
                  ]
                : []),
            ],
          }),
        },
      );
      const id = result.id ?? result.party?.id;
      if (!id) throw new Error('missing_id');
      const created: PropertyRecordTenant = {
        id,
        displayName: name,
        type: newContact.type,
        email: newContact.email.trim() || null,
        phone: newContact.phone.trim() || null,
      };
      const hit: DirectoryHit = {
        ...created,
        civilId: newContact.type === 'person' ? newContact.civilId.trim() : null,
        crNumber: newContact.type === 'company' ? newContact.commercialRegistration.trim() : null,
      };
      setDirectory((current) =>
        [...current.filter((row) => row.id !== id), hit].sort((a, b) =>
          a.displayName.localeCompare(b.displayName, 'ar'),
        ),
      );
      setTenant(contactAsTenant(hit));
      setDirectoryQuery('');
      setDirectoryHits([]);
      setAddingContact(false);
      setNewContact({
        type: 'person',
        displayName: '',
        phone: '',
        email: '',
        civilId: '',
        commercialRegistration: '',
      });
    } catch {
      setLocalError(
        t(
          'تعذّر إضافة جهة الاتصال. تحقّق من الصلاحيات وأعد المحاولة.',
          'Could not add the contact.',
        ),
      );
    } finally {
      setSavingContact(false);
    }
  }

  function updateScheduleRow(index: number, patch: Partial<LeaseTermsDraft['schedule'][number]>) {
    setDraft((current) => ({
      ...current,
      schedule: current.schedule.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    }));
  }

  function autoNumberCheques() {
    setDraft((current) => {
      const first = current.schedule[0]?.chequeNumber?.trim() ?? '';
      if (!first) return current;
      return {
        ...current,
        schedule: current.schedule.map((row, index) =>
          index === 0 ? row : { ...row, chequeNumber: nextChequeNumber(first, index) },
        ),
      };
    });
  }

  function updateAdjustment(index: number, patch: Partial<LeaseAdjustmentDraft>) {
    setDraft((current) => ({
      ...current,
      adjustments: current.adjustments.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    }));
  }

  function updateDepositItem(index: number, patch: Partial<LeaseDepositItemDraft>) {
    setDraft((current) => ({
      ...current,
      depositItems: current.depositItems.map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    }));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (meterProblems.length) {
      setLocalError(meterProblems[0] ?? null);
      setWizardStep('unit');
      return;
    }
    if (missingFields.length) {
      setLocalError(
        t(
          `أكمل ${missingFields.length} حقلاً إلزامياً ناقصاً قبل الحفظ.`,
          `Complete ${missingFields.length} required field${missingFields.length === 1 ? '' : 's'} before saving.`,
        ),
      );
      requestAnimationFrame(() => {
        document.getElementById('lcf-form-errors')?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      });
      return;
    }
    if (!result.ok) {
      setLocalError(pick(ERROR_TEXT[result.error], ar));
      requestAnimationFrame(() => {
        document.getElementById('lcf-form-errors')?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      });
      return;
    }
    setLocalError(null);
    const { partyId, ...rest } = tenant;
    onSubmit({
      unitId,
      tenant: partyId ? { ...rest, partyId } : rest,
      terms: draftForCompute,
    });
  }

  return (
    <form className="psr-form lcf lcf--wizard lcf--focus" onSubmit={submit} noValidate>
      {heading ? <h3 className="lcf__heading">{heading}</h3> : null}

      <nav
        id="lcf-wizard-progress"
        className="lcf-wizard-progress"
        aria-label={t('أقسام العقد', 'Contract sections')}
      >
        <div className="lcf-wizard-progress__row">
          <p className="lcf-wizard-progress__meta">
            {reviewMode
              ? t(
                  'مراجعة كل الحقول — عدّل ما يلزم ثم احفظ',
                  'Review all fields — edit if needed, then save',
                )
              : t(
                  `القسم ${stepIndex + 1} من ${wizardSteps.length}`,
                  `Step ${stepIndex + 1} of ${wizardSteps.length}`,
                )}
          </p>
          {slim ? null : (
            <label className="lcf-show-all">
              <input
                type="checkbox"
                checked={showAllFields}
                onChange={(event) => setShowAllFields(event.target.checked)}
              />
              <span>{t('إظهار كافة البيانات', 'Show all fields')}</span>
            </label>
          )}
        </div>
        <ol className="lcf-wizard-progress__list">
          {wizardSteps.map((id, index) => {
            const done = index < stepIndex;
            const current = index === stepIndex;
            const tone =
              id === 'taxes'
                ? 'tax'
                : id === 'extras'
                  ? 'extra'
                  : id === 'totals' || id === 'review'
                    ? 'summary'
                    : (id as SectionTone);
            return (
              <li key={id} className={current ? 'lcf-wizard-chip-wrap--current' : undefined}>
                <button
                  type="button"
                  className={`lcf-wizard-chip lcf-wizard-chip--${tone}${
                    current ? ' lcf-wizard-chip--current' : ''
                  }${done ? ' lcf-wizard-chip--done' : ''}`}
                  onClick={() => {
                    if (reviewMode || index <= stepIndex) {
                      setLocalError(null);
                      setWizardStep(id);
                    }
                  }}
                  disabled={!reviewMode && index > stepIndex}
                  title={pick(stepTitles[id], ar)}
                >
                  <span className="lcf-wizard-chip__dot" aria-hidden="true" />
                  <span className="lcf-wizard-chip__label">{pick(stepTitles[id], ar)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {lead}

      {reviewMode ? (
        <p className="notice notice--info lcf-review-note" role="status">
          {slim
            ? t(
                'راجع بيانات التواصل ومدة التجديد وجدول الدفع والملخص ثم أكّد الطلب.',
                'Review contact details, renewal term, payment schedule and summary, then confirm.',
              )
            : t(
                'هذه صفحة التحقق: كل الأقسام ظاهرة وقابلة للتعديل (بما فيها الضرائب والإضافات والملاحظات).',
                'Review page: every section is visible and editable (including taxes, extras, and notes).',
              )}
        </p>
      ) : null}

      {(isLastStep ? missingFields : currentStepGaps).length > 0 ? (
        <MissingFieldsBanner
          locale={locale}
          fields={isLastStep ? missingFields : currentStepGaps}
          title={t(
            `${(isLastStep ? missingFields : currentStepGaps).length} حقل إلزامي ناقص${isLastStep ? '' : ' في هذا القسم'}`,
            `${(isLastStep ? missingFields : currentStepGaps).length} required field(s) missing${isLastStep ? '' : ' in this section'}`,
          )}
        />
      ) : null}

      <Section
        tone="main"
        active={stepActive('main')}
        title={t('📝 بيانات العقد الرئيسية', '📝 Main contract data')}
      >
        {renewalMode ? (
          <p className="muted lcf-help">
            {t(
              'بيانات العقد الرئيسية من العقد السابق — للقراءة فقط.',
              'Main contract data from the previous contract — read only.',
            )}
          </p>
        ) : null}
        <div className="form-grid">
          {showGapField('unit', Boolean(unitId)) ? (
            <Field id="lcf-unit" label={t('الوحدة', 'Unit')} required missing={gap('unit')}>
              {renewalMode || (bookingSparse && units.length === 1) ? (
                <output id="lcf-unit" className="input lcf-output" dir="ltr">
                  {unit?.code || '—'}
                </output>
              ) : (
                <select
                  id="lcf-unit"
                  className="select"
                  required
                  value={unitId}
                  onChange={(event) => changeUnit(event.target.value)}
                >
                  {units.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.code}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
          {showGapField('contract_type', Boolean(draft.contractType)) ? (
            <Field
              id="lcf-type"
              label={t('نوع العقد', 'Contract type')}
              required
              missing={gap('contract_type')}
            >
              {renewalMode || (bookingSparse && Boolean(draft.contractType)) ? (
                <output id="lcf-type" className="input lcf-output">
                  {draft.contractType === 'commercial'
                    ? t('تجاري', 'Commercial')
                    : draft.contractType === 'residential'
                      ? t('سكني', 'Residential')
                      : '—'}
                </output>
              ) : (
                <select
                  id="lcf-type"
                  className="select"
                  required
                  value={draft.contractType}
                  onChange={(event) => {
                    const value = event.target.value as LeaseTermsDraft['contractType'];
                    setDraft((current) => ({
                      ...current,
                      contractType: value,
                      usageType: current.usageType || value,
                    }));
                  }}
                >
                  <option value="">{t('— اختر —', '— Choose —')}</option>
                  <option value="residential">{t('سكني', 'Residential')}</option>
                  <option value="commercial">{t('تجاري', 'Commercial')}</option>
                </select>
              )}
            </Field>
          ) : null}
          {showGapField('usage_type', Boolean(draft.usageType)) ? (
            <Field
              id="lcf-usage"
              label={t('نوع الاستعمال', 'Usage type')}
              required
              missing={gap('usage_type')}
            >
              {renewalMode || (bookingSparse && Boolean(draft.usageType)) ? (
                <output id="lcf-usage" className="input lcf-output">
                  {draft.usageType === 'commercial'
                    ? t('تجاري', 'Commercial')
                    : draft.usageType === 'residential'
                      ? t('سكني', 'Residential')
                      : '—'}
                </output>
              ) : (
                <select
                  id="lcf-usage"
                  className="select"
                  required
                  value={draft.usageType}
                  onChange={(event) =>
                    set('usageType', event.target.value as LeaseTermsDraft['usageType'])
                  }
                >
                  <option value="">{t('— اختر —', '— Choose —')}</option>
                  <option value="residential">{t('سكني', 'Residential')}</option>
                  <option value="commercial">{t('تجاري', 'Commercial')}</option>
                </select>
              )}
            </Field>
          ) : null}
          {hideFilled &&
          !gap('unit') &&
          !gap('contract_type') &&
          !gap('usage_type') &&
          !showExtra ? (
            <p className="muted span-2">
              {t(
                'نوع العقد والاستعمال جُلبا من الحجز. فعّل «إظهار كافة البيانات» للمراجعة.',
                'Contract type and usage came from the booking. Turn on “Show all fields” to review.',
              )}
            </p>
          ) : null}
          {municipalAfterHandover || renewalMode ? (
            <p className="muted span-2">
              {renewalMode
                ? t(
                    'أرقام الاستمارة والعقد البلدي تُحدَّث لاحقاً عند الحاجة بعد اعتماد التجديد.',
                    'Municipal form/contract numbers can be updated later after the renewal is approved.',
                  )
                : t(
                    'رقم استمارة العقد البلدي ورقم العقد البلدي يُدخلان بعد تسليم العقار من صفحة الحجز.',
                    'Municipal form and contract numbers are entered after handover on the booking page.',
                  )}
            </p>
          ) : (
            <>
              <Field id="lcf-mform" label={t('رقم استمارة العقد البلدي', 'Municipal form no.')}>
                <input
                  id="lcf-mform"
                  className="input"
                  dir="ltr"
                  maxLength={80}
                  value={draft.municipalFormNo ?? ''}
                  onChange={(event) => set('municipalFormNo', event.target.value)}
                />
              </Field>
              <Field id="lcf-mcontract" label={t('رقم العقد البلدي', 'Municipal contract no.')}>
                <input
                  id="lcf-mcontract"
                  className="input"
                  dir="ltr"
                  maxLength={80}
                  value={draft.municipalContractNo ?? ''}
                  onChange={(event) => set('municipalContractNo', event.target.value)}
                />
              </Field>
            </>
          )}
        </div>
      </Section>

      <Section tone="tenant" active={stepActive('tenant')} title={t('👤 المستأجر', '👤 Tenant')}>
        {slim ? (
          <p className="muted lcf-help">
            {t(
              'بيانات التواصل من حسابك — أكّدها أو حدّثها قبل المتابعة.',
              'Contact details from your account — confirm or update them before continuing.',
            )}
          </p>
        ) : renewalMode ? (
          <p className="muted lcf-help">
            {t(
              'المستأجر من العقد السابق — لا يمكن تغييره في ملحق التجديد.',
              'Tenant from the previous contract — cannot be changed on the renewal addendum.',
            )}
          </p>
        ) : null}
        <div className="form-grid">
          {slim ? (
            <>
              <Field id="lcf-phone" label={t('رقم الجوال', 'Mobile')} required missing={gap('phone')}>
                <input
                  id="lcf-phone"
                  className="input"
                  type="tel"
                  dir="ltr"
                  maxLength={40}
                  required
                  value={tenant.phone}
                  onChange={(event) => setTenantField('phone', event.target.value)}
                />
              </Field>
              <Field id="lcf-email" label={t('البريد الإلكتروني', 'Email')}>
                <input
                  id="lcf-email"
                  className="input"
                  type="email"
                  dir="ltr"
                  maxLength={320}
                  value={tenant.email}
                  onChange={(event) => setTenantField('email', event.target.value)}
                />
              </Field>
              <Field id="lcf-alt-phone" label={t('رقم الهاتف البديل', 'Alternate phone')}>
                <input
                  id="lcf-alt-phone"
                  className="input"
                  type="tel"
                  dir="ltr"
                  maxLength={40}
                  value={tenant.altPhone}
                  onChange={(event) => setTenantField('altPhone', event.target.value)}
                />
              </Field>
            </>
          ) : (
            <>
          {!renewalMode && (tenantFromDirectory || directory.length) ? (
            <Field
              id="lcf-book"
              label={
                tenantFromDirectory
                  ? t('المستأجر (من دفتر العناوين)', 'Tenant (from address book)')
                  : t('استيراد المستأجر من دفتر العناوين', 'Import tenant from address book')
              }
              wide
              required={tenantFromDirectory}
              missing={tenantFromDirectory && !tenant.partyId && !tenant.nameAr}
              hint={t(
                'اختر من القائمة المنسدلة، أو ابحث بالاسم / الهاتف / الرقم المدني / السجل التجاري.',
                'Pick from the dropdown, or search by name / phone / civil ID / CR number.',
              )}
            >
              <div className="lcf-tenant-pick">
                <select
                  id="lcf-book"
                  className="select"
                  value={tenant.partyId}
                  aria-label={t('قائمة جهات الاتصال', 'Contacts list')}
                  onChange={(event) => void pickTenant(event.target.value)}
                >
                  {tenantFromDirectory ? (
                    <option value={bookingTenantSnapshot.current.partyId || ''}>
                      {bookingTenantSnapshot.current.nameAr
                        ? `${t('مستأجر الحجز', 'Booking tenant')} · ${bookingTenantSnapshot.current.nameAr}`
                        : t('— اختر جهة اتصال —', '— Choose a contact —')}
                    </option>
                  ) : (
                    <option value="">{t('— مستأجر جديد —', '— New tenant —')}</option>
                  )}
                  {directory
                    .filter((item) => item.id !== bookingTenantSnapshot.current.partyId)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.displayName}
                        {item.phone ? ` · ${item.phone}` : item.email ? ` · ${item.email}` : ''}
                      </option>
                    ))}
                </select>
                {tenantFromDirectory ? (
                  <button
                    type="button"
                    className="button button--quiet"
                    onClick={() => setAddingContact((open) => !open)}
                  >
                    {addingContact
                      ? t('إلغاء', 'Cancel')
                      : t('＋ إضافة جهة اتصال', '＋ Add contact')}
                  </button>
                ) : null}
              </div>
              <div className="lcf-tenant-search">
                <input
                  id="lcf-book-search"
                  className="input"
                  type="search"
                  autoComplete="off"
                  placeholder={t(
                    'بحث: اسم · هاتف · رقم مدني · سجل تجاري',
                    'Search: name · phone · civil ID · CR',
                  )}
                  value={directoryQuery}
                  onChange={(event) => setDirectoryQuery(event.target.value)}
                />
                {directoryQuery.trim() ? (
                  <ul
                    className="lcf-tenant-hits"
                    role="listbox"
                    aria-label={t('نتائج البحث', 'Search results')}
                  >
                    {directorySearching ? (
                      <li className="lcf-tenant-hits__empty muted">
                        {t('جارٍ البحث…', 'Searching…')}
                      </li>
                    ) : null}
                    {!directorySearching && directoryHits.length === 0 ? (
                      <li className="lcf-tenant-hits__empty muted">
                        {t('لا توجد نتائج مطابقة.', 'No matching contacts.')}
                      </li>
                    ) : null}
                    {directoryHits.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={`lcf-tenant-hit${
                            item.id === tenant.partyId ? ' lcf-tenant-hit--active' : ''
                          }`}
                          onClick={() => void pickTenant(item.id)}
                        >
                          <strong>{item.displayName}</strong>
                          <span>
                            {[
                              item.phone,
                              item.civilId ? `${t('مدني', 'Civil')} ${item.civilId}` : null,
                              item.crNumber ? `${t('س.ت', 'CR')} ${item.crNumber}` : null,
                              item.email,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </Field>
          ) : null}
          {!renewalMode && tenantFromDirectory && addingContact ? (
            <div className="lcf-add-contact span-2">
              <p className="muted">
                {t(
                  'أضف جهة اتصال جديدة إلى دفتر العناوين ثم تُختار تلقائياً لهذا العقد.',
                  'Add a contact to the address book; it is selected for this contract.',
                )}
              </p>
              <div className="form-grid">
                <Field id="lcf-new-type" label={t('النوع', 'Type')}>
                  <select
                    id="lcf-new-type"
                    className="select"
                    value={newContact.type}
                    onChange={(event) =>
                      setNewContact((current) => ({
                        ...current,
                        type: event.target.value as 'person' | 'company',
                      }))
                    }
                  >
                    <option value="person">{t('شخص', 'Person')}</option>
                    <option value="company">{t('شركة', 'Company')}</option>
                  </select>
                </Field>
                <Field
                  id="lcf-new-name"
                  label={t('الاسم', 'Name')}
                  required
                  missing={!newContact.displayName.trim()}
                >
                  <input
                    id="lcf-new-name"
                    className="input"
                    maxLength={200}
                    value={newContact.displayName}
                    onChange={(event) =>
                      setNewContact((current) => ({
                        ...current,
                        displayName: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field id="lcf-new-phone" label={t('الهاتف', 'Phone')}>
                  <input
                    id="lcf-new-phone"
                    className="input"
                    dir="ltr"
                    maxLength={40}
                    value={newContact.phone}
                    onChange={(event) =>
                      setNewContact((current) => ({ ...current, phone: event.target.value }))
                    }
                  />
                </Field>
                <Field id="lcf-new-email" label={t('البريد', 'Email')}>
                  <input
                    id="lcf-new-email"
                    className="input"
                    dir="ltr"
                    type="email"
                    maxLength={200}
                    value={newContact.email}
                    onChange={(event) =>
                      setNewContact((current) => ({ ...current, email: event.target.value }))
                    }
                  />
                </Field>
                {newContact.type === 'person' ? (
                  <Field id="lcf-new-civil" label={t('الرقم المدني', 'Civil ID')}>
                    <input
                      id="lcf-new-civil"
                      className="input"
                      dir="ltr"
                      maxLength={40}
                      value={newContact.civilId}
                      onChange={(event) =>
                        setNewContact((current) => ({ ...current, civilId: event.target.value }))
                      }
                    />
                  </Field>
                ) : (
                  <Field id="lcf-new-cr" label={t('السجل التجاري', 'CR number')}>
                    <input
                      id="lcf-new-cr"
                      className="input"
                      dir="ltr"
                      maxLength={40}
                      value={newContact.commercialRegistration}
                      onChange={(event) =>
                        setNewContact((current) => ({
                          ...current,
                          commercialRegistration: event.target.value,
                        }))
                      }
                    />
                  </Field>
                )}
              </div>
              <button
                type="button"
                className="button button--primary"
                disabled={savingContact}
                onClick={() => void createContact()}
              >
                {savingContact
                  ? t('جارٍ الإضافة…', 'Adding…')
                  : t('حفظ جهة الاتصال واختيارها', 'Save & select contact')}
              </button>
            </div>
          ) : null}
          <Field id="lcf-entity" label={t('نوع الجهة المستأجرة', 'Lessee type')}>
            {tenantFromDirectory || renewalMode ? (
              <output id="lcf-entity" className="input lcf-output">
                {tenant.entityType === 'company' ? t('شركة', 'Company') : t('شخص', 'Person')}
              </output>
            ) : (
              <select
                id="lcf-entity"
                className="select"
                value={tenant.entityType}
                onChange={(event) =>
                  setTenantField('entityType', event.target.value as LeaseTenantDraft['entityType'])
                }
              >
                <option value="person">{t('شخص', 'Person')}</option>
                <option value="company">{t('شركة', 'Company')}</option>
              </select>
            )}
          </Field>
          <Field
            id="lcf-name-ar"
            label={t('اسم المستأجر (عربي)', 'Tenant name (Arabic)')}
            required
            missing={gap('tenant_name')}
            hint={
              tenantValueLocked(tenant.nameAr, { tenantFromDirectory, renewalMode }) ||
              lockTenantName
                ? renewalMode
                  ? t('ثابت من العقد السابق.', 'Fixed from the previous contract.')
                  : t(
                      'يُجلب من بيانات الحجز أو جهة الاتصال المختارة. للتغيير اختر من دفتر العناوين أو أضف جهة جديدة.',
                      'Taken from the booking or the chosen contact. To change, pick from the address book or add a contact.',
                    )
                : t(
                    'يُحفظ في دفتر العناوين وصفحة المستخدم عند الإكمال.',
                    'Saved to the address book and user profile when completed.',
                  )
            }
          >
            <div className="lcf-name-with-nationality">
              {tenantValueLocked(tenant.nameAr, { tenantFromDirectory, renewalMode }) ||
              lockTenantName ? (
                <output id="lcf-name-ar" className="input lcf-output" aria-live="polite">
                  {tenant.nameAr || '—'}
                </output>
              ) : (
                <input
                  id="lcf-name-ar"
                  className="input"
                  required
                  minLength={2}
                  maxLength={200}
                  value={tenant.nameAr}
                  onChange={(event) => setTenantField('nameAr', event.target.value)}
                />
              )}
              {tenant.entityType === 'person' && tenant.nationality.trim() ? (
                <span
                  className={`party-nationality${
                    isOmaniNationality(tenant.nationality)
                      ? ' party-nationality--omani'
                      : ' party-nationality--foreign'
                  }`}
                >
                  ({tenant.nationality.trim()})
                </span>
              ) : null}
            </div>
          </Field>
          {showExtra ||
          !(
            lockTenantName ||
            tenantValueLocked(tenant.nameEn, { tenantFromDirectory, renewalMode })
          ) ||
          gap('tenant_name') ? (
            <Field id="lcf-name-en" label={t('اسم المستأجر بالإنجليزية', 'Tenant name (English)')}>
              <input
                id="lcf-name-en"
                className="input"
                dir="ltr"
                maxLength={200}
                value={tenant.nameEn}
                readOnly={
                  lockTenantName ||
                  tenantValueLocked(tenant.nameEn, { tenantFromDirectory, renewalMode })
                }
                onChange={(event) => setTenantField('nameEn', event.target.value)}
              />
            </Field>
          ) : null}
          {tenant.entityType === 'person' ? (
            <>
              <Field
                id="lcf-civil"
                label={t('الرقم المدني', 'Civil ID no.')}
                required
                missing={gap('civil_id')}
                hint={
                  tenantValueLocked(tenant.civilId, { tenantFromDirectory, renewalMode })
                    ? undefined
                    : t(
                        'ناقص — اكتبه هنا ليُحفظ في دفتر العناوين وصفحة المستخدم.',
                        'Missing — enter it here to save to the address book and user profile.',
                      )
                }
              >
                <input
                  id="lcf-civil"
                  className="input"
                  dir="ltr"
                  maxLength={40}
                  value={tenant.civilId}
                  readOnly={tenantValueLocked(tenant.civilId, {
                    tenantFromDirectory,
                    renewalMode,
                  })}
                  onChange={(event) => setTenantField('civilId', event.target.value)}
                  onBlur={() => {
                    if (tenant.civilId.trim()) void persistTenantProfileGaps();
                  }}
                />
              </Field>
              <Field id="lcf-passport" label={t('رقم الجواز', 'Passport no.')}>
                <input
                  id="lcf-passport"
                  className="input"
                  dir="ltr"
                  maxLength={40}
                  value={tenant.passport}
                  readOnly={tenantValueLocked(tenant.passport, {
                    tenantFromDirectory,
                    renewalMode,
                  })}
                  onChange={(event) => setTenantField('passport', event.target.value)}
                  onBlur={() => {
                    if (tenant.passport.trim()) void persistTenantProfileGaps();
                  }}
                />
              </Field>
              <Field
                id="lcf-nationality"
                label={t('الجنسية', 'Nationality')}
                hint={
                  tenantValueLocked(tenant.nationality, { tenantFromDirectory, renewalMode })
                    ? undefined
                    : t(
                        'مواطن: البطاقة الشخصية. وافد: البطاقة والجواز. يُحفظ في دفتر العناوين.',
                        'Citizen: civil ID. Resident: ID and passport. Saved to the address book.',
                      )
                }
              >
                <input
                  id="lcf-nationality"
                  className="input"
                  maxLength={80}
                  list={
                    tenantValueLocked(tenant.nationality, { tenantFromDirectory, renewalMode })
                      ? undefined
                      : 'lcf-nationalities'
                  }
                  value={tenant.nationality}
                  readOnly={tenantValueLocked(tenant.nationality, {
                    tenantFromDirectory,
                    renewalMode,
                  })}
                  onChange={(event) => setTenantField('nationality', event.target.value)}
                  onBlur={() => {
                    if (tenant.nationality.trim()) void persistTenantProfileGaps();
                  }}
                />
                {tenantValueLocked(tenant.nationality, { tenantFromDirectory, renewalMode }) ? null : (
                  <datalist id="lcf-nationalities">
                    <option value={t('عماني', 'Omani')} />
                    <option value={t('هندي', 'Indian')} />
                    <option value={t('باكستاني', 'Pakistani')} />
                    <option value={t('بنغلاديشي', 'Bangladeshi')} />
                    <option value={t('مصري', 'Egyptian')} />
                    <option value={t('فلبيني', 'Filipino')} />
                  </datalist>
                )}
              </Field>
            </>
          ) : (
            <>
              <Field
                id="lcf-cr"
                label={t('السجل التجاري', 'Commercial registration no.')}
                required
                missing={gap('cr_number')}
              >
                <input
                  id="lcf-cr"
                  className="input"
                  dir="ltr"
                  maxLength={40}
                  value={tenant.crNumber}
                  readOnly={tenantValueLocked(tenant.crNumber, {
                    tenantFromDirectory,
                    renewalMode,
                  })}
                  onChange={(event) => setTenantField('crNumber', event.target.value)}
                  onBlur={() => {
                    if (tenant.crNumber.trim()) void persistTenantProfileGaps();
                  }}
                />
              </Field>
              <Field
                id="lcf-cr-exp"
                label={t('انتهاء السجل التجاري', 'CR expiry date')}
                required
                missing={gap('cr_expiry')}
              >
                <input
                  id="lcf-cr-exp"
                  className="input"
                  type="date"
                  value={tenant.crExpiry}
                  readOnly={tenantValueLocked(tenant.crExpiry, {
                    tenantFromDirectory,
                    renewalMode,
                  })}
                  onChange={(event) => setTenantField('crExpiry', event.target.value)}
                />
              </Field>
              <Field
                id="lcf-sign-name"
                label={t('المفوض بالتوقيع', 'Authorized signatory')}
                required
                missing={gap('signatory')}
              >
                <input
                  id="lcf-sign-name"
                  className="input"
                  maxLength={200}
                  value={tenant.signatoryName}
                  readOnly={tenantValueLocked(tenant.signatoryName, {
                    tenantFromDirectory,
                    renewalMode,
                  })}
                  onChange={(event) => setTenantField('signatoryName', event.target.value)}
                />
              </Field>
              <Field id="lcf-sign-id" label={t('الرقم المدني للمفوض', 'Signatory civil ID')}>
                <input
                  id="lcf-sign-id"
                  className="input"
                  dir="ltr"
                  maxLength={40}
                  value={tenant.signatoryCivilId}
                  readOnly={tenantValueLocked(tenant.signatoryCivilId, {
                    tenantFromDirectory,
                    renewalMode,
                  })}
                  onChange={(event) => setTenantField('signatoryCivilId', event.target.value)}
                />
              </Field>
              <Field
                id="lcf-sign-nationality"
                label={t('جنسية المفوض', 'Signatory nationality')}
                hint={
                  tenantValueLocked(tenant.signatoryNationality, {
                    tenantFromDirectory,
                    renewalMode,
                  })
                    ? undefined
                    : t(
                        'تحدد مستندات المفوض: عماني (بطاقة) أو وافد (جواز وإقامة).',
                        'Drives signatory docs: Omani (civil ID) or expatriate (passport & residence).',
                      )
                }
              >
                <input
                  id="lcf-sign-nationality"
                  className="input"
                  maxLength={80}
                  list={
                    tenantValueLocked(tenant.signatoryNationality, {
                      tenantFromDirectory,
                      renewalMode,
                    })
                      ? undefined
                      : 'lcf-sign-nationalities'
                  }
                  value={tenant.signatoryNationality}
                  readOnly={tenantValueLocked(tenant.signatoryNationality, {
                    tenantFromDirectory,
                    renewalMode,
                  })}
                  onChange={(event) => setTenantField('signatoryNationality', event.target.value)}
                />
                {tenantValueLocked(tenant.signatoryNationality, {
                  tenantFromDirectory,
                  renewalMode,
                }) ? null : (
                  <datalist id="lcf-sign-nationalities">
                    <option value={t('عماني', 'Omani')} />
                    <option value={t('هندي', 'Indian')} />
                    <option value={t('باكستاني', 'Pakistani')} />
                    <option value={t('بنغلاديشي', 'Bangladeshi')} />
                    <option value={t('مصري', 'Egyptian')} />
                    <option value={t('فلبيني', 'Filipino')} />
                  </datalist>
                )}
              </Field>
            </>
          )}
          <Field id="lcf-phone" label={t('رقم الجوال', 'Mobile')} required missing={gap('phone')}>
            <input
              id="lcf-phone"
              className="input"
              type="tel"
              dir="ltr"
              maxLength={40}
              value={tenant.phone}
              readOnly={
                tenantPhoneEditable
                  ? false
                  : tenantValueLocked(tenant.phone, { tenantFromDirectory, renewalMode })
              }
              onChange={(event) => setTenantField('phone', event.target.value)}
              onBlur={(event) => {
                if (tenantPhoneEditable) {
                  void onTenantPhonesCommit?.({
                    phone: event.currentTarget.value,
                    altPhone: usablePhone(tenant.altPhone),
                  });
                }
              }}
            />
          </Field>
          {renewalMode && !slim ? (
            <Field id="lcf-alt-phone" label={t('رقم الهاتف الإضافي', 'Additional phone')}>
              <input
                id="lcf-alt-phone"
                className="input"
                type="tel"
                dir="ltr"
                maxLength={40}
                value={tenant.altPhone}
                readOnly={false}
                disabled={!tenantPhoneEditable}
                placeholder={t('اختياري', 'Optional')}
                onChange={(event) => setTenantField('altPhone', event.target.value)}
                onBlur={(event) => {
                  if (tenantPhoneEditable) {
                    const altPhone = usablePhone(event.currentTarget.value);
                    if (altPhone !== event.currentTarget.value) setTenantField('altPhone', altPhone);
                    void onTenantPhonesCommit?.({
                      phone: tenant.phone,
                      altPhone,
                    });
                  }
                }}
              />
            </Field>
          ) : null}
          <Field id="lcf-email" label={t('البريد الإلكتروني', 'Email')}>
            <input
              id="lcf-email"
              className="input"
              type="email"
              dir="ltr"
              maxLength={320}
              value={tenant.email}
              readOnly={tenantValueLocked(tenant.email, { tenantFromDirectory, renewalMode })}
              onChange={(event) => setTenantField('email', event.target.value)}
            />
          </Field>
          {tenantPhoneEditable ? (
            <p className="muted lcf-help">
              {t(
                'تعديل رقم الهاتف يحدّث دفتر العناوين وحساب العميل فوراً، ويُحفظ في سجل تعديلات العقد. لاحقاً سيُطلب التحقق من الرقم برمز لمرة واحدة.',
                'Changing a phone number updates the address book and customer account immediately, and is kept in the contract change log. Later, the number will need a one-time code.',
              )}
            </p>
          ) : null}
          {tenantPhoneNotice ? (
            <p className="notice notice--info" role="status">
              {tenantPhoneNotice}
            </p>
          ) : null}
            </>
          )}
        </div>
      </Section>

      {requirements && onRequirementsChange ? (
        <Section
          tone="docs"
          active={stepActive('docs')}
          title={t('📎 مستندات المستأجر', '📎 Tenant documents')}
        >
          <LeaseRequirementsPicker
            ar={ar}
            sale={false}
            value={requirements}
            onChange={onRequirementsChange}
            rules={documentRules}
            lockInitial={requirementsLocked}
            context={{
              entityType: tenant.entityType,
              nationality: tenant.nationality,
              signatoryNationality: tenant.signatoryNationality,
            }}
          />
        </Section>
      ) : null}

      <Section
        tone="unit"
        active={stepActive('unit')}
        title={t('🏢 الوحدة والعدادات', '🏢 Unit & meters')}
      >
        <dl className="lcf-facts">
          <div>
            <dt>{t('الطابق', 'Floor')}</dt>
            <dd>{unit?.floor || '—'}</dd>
          </div>
          <div>
            <dt>{t('المساحة (م²)', 'Area (m²)')}</dt>
            <dd dir="ltr">{unit?.areaSquareMeters || '—'}</dd>
          </div>
        </dl>
        {renewalMode ? (
          <p className="muted lcf-help">
            {t(
              'القراءة الجديدة لا تكون أقل من القراءة السابقة إلا إذا تم تغيير العداد بعداد جديد. كل عداد يعرض رقم الحساب ورقم العداد والقراءة.',
              'A new reading cannot be lower than the previous reading unless the meter was replaced. Each meter shows the account number, meter number, and reading.',
            )}
          </p>
        ) : null}
        <div className="lcf-meter-cards">
          {(
            [
              {
                utility: 'electricity' as const,
                title: t('الكهرباء', 'Electricity'),
                readingKey: 'electricityReading' as const,
                photoKey: 'electricityReadingPhoto' as const,
                accountKey: 'electricityAccountNumber' as const,
                meterKey: 'electricityMeterNumber' as const,
                replacedKey: 'electricityMeterReplaced' as const,
                photo: previousMeters?.electricityReadingPhoto,
                readingGap: 'electricity',
                photoGap: 'electricity_photo',
              },
              {
                utility: 'water' as const,
                title: t('الماء', 'Water'),
                readingKey: 'waterReading' as const,
                photoKey: 'waterReadingPhoto' as const,
                accountKey: 'waterAccountNumber' as const,
                meterKey: 'waterMeterNumber' as const,
                replacedKey: 'waterMeterReplaced' as const,
                photo: previousMeters?.waterReadingPhoto,
                readingGap: 'water',
                photoGap: 'water_photo',
              },
            ] as const
          ).map((card) => {
            const facts = meterFacts[card.utility];
            const replaced = Boolean(draft[card.replacedKey]);
            const issue = meterProblem(card.utility);
            const accountValue = draft[card.accountKey] ?? facts.accountNumber ?? '';
            const meterValue = draft[card.meterKey] ?? (replaced ? '' : (facts.meterNumber ?? ''));
            return (
              <section key={card.utility} className="lcf-meter-card">
                <h4>{card.title}</h4>
                {renewalMode ? (
                  <p className="lcf-meter-prev">
                    <span>
                      {t('القراءة السابقة', 'Previous reading')}{' '}
                      <strong dir="ltr">{facts.previousReading || '—'}</strong>
                    </span>
                    {replaced ? (
                      <span>
                        {t('العداد السابق', 'Previous meter')}{' '}
                        <strong dir="ltr">{facts.meterNumber || '—'}</strong>
                      </span>
                    ) : null}
                  </p>
                ) : (
                  <dl className="lcf-facts">
                    <div>
                      <dt>{t('رقم الحساب', 'Account number')}</dt>
                      <dd dir="ltr">{accountValue || '—'}</dd>
                    </div>
                    <div>
                      <dt>{t('رقم العداد', 'Meter number')}</dt>
                      <dd dir="ltr">{(replaced ? facts.meterNumber : meterValue) || '—'}</dd>
                    </div>
                    <div>
                      <dt>{t('القراءة السابقة', 'Previous reading')}</dt>
                      <dd dir="ltr">{facts.previousReading || '—'}</dd>
                    </div>
                  </dl>
                )}
                {card.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={card.photo}
                    alt={t('صورة العداد السابقة', 'Previous meter photo')}
                    className="lcf-meter-thumb"
                  />
                ) : null}
                <div className="form-grid">
                  <Field
                    id={`lcf-${card.utility}-account`}
                    label={t('رقم الحساب', 'Account number')}
                    required={meterDetailsRequired}
                  >
                    <input
                      id={`lcf-${card.utility}-account`}
                      className="input"
                      dir="ltr"
                      maxLength={120}
                      value={accountValue}
                      onChange={(event) => set(card.accountKey, event.target.value)}
                    />
                  </Field>
                  <Field
                    id={`lcf-${card.utility}-meter`}
                    label={
                      replaced
                        ? t('رقم العداد الجديد', 'New meter number')
                        : t('رقم العداد', 'Meter number')
                    }
                    required={meterDetailsRequired || replaced}
                  >
                    <input
                      id={`lcf-${card.utility}-meter`}
                      className="input"
                      dir="ltr"
                      maxLength={120}
                      value={meterValue}
                      onChange={(event) => set(card.meterKey, event.target.value)}
                    />
                  </Field>
                  {facts.previousReading || facts.meterNumber ? (
                    <label className="lcf-meter-replace">
                      <input
                        type="checkbox"
                        checked={replaced}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setDraft((current) => ({
                            ...current,
                            [card.replacedKey]: checked,
                            [card.meterKey]: checked ? '' : (facts.meterNumber ?? ''),
                          }));
                        }}
                      />
                      <span>
                        {t(
                          'تم تغيير العداد السابق بعداد جديد',
                          'The previous meter was replaced with a new meter',
                        )}
                      </span>
                    </label>
                  ) : null}
                  <Field
                    id={`lcf-${card.utility}-reading`}
                    label={
                      renewalMode
                        ? t('القراءة الجديدة (اختياري)', 'New reading (optional)')
                        : deferMeters
                          ? t('القراءة (بعد التسليم — الإدارة)', 'Reading (admin after handover)')
                          : t('القراءة', 'Reading')
                    }
                    required={!deferMeters && !metersOptional}
                    missing={gap(card.readingGap)}
                  >
                    <input
                      id={`lcf-${card.utility}-reading`}
                      className="input"
                      dir="ltr"
                      inputMode="decimal"
                      required={!deferMeters && !metersOptional}
                      disabled={deferMeters}
                      maxLength={40}
                      value={draft[card.readingKey] ?? ''}
                      onChange={(event) => set(card.readingKey, event.target.value)}
                    />
                  </Field>
                  <Field
                    id={`lcf-${card.utility}-photo`}
                    label={
                      renewalMode
                        ? t('مرفق العداد الجديد (اختياري)', 'New meter photo (optional)')
                        : deferMeters
                          ? t('صورة العداد (بعد التسليم — الإدارة)', 'Meter photo (admin after handover)')
                          : t('صورة العداد', 'Meter photo')
                    }
                    required={!deferMeters && !metersOptional}
                    missing={gap(card.photoGap)}
                  >
                    <input
                      id={`lcf-${card.utility}-photo`}
                      className="input"
                      type="file"
                      accept="image/*"
                      disabled={deferMeters}
                      required={
                        !deferMeters && !metersOptional && !draft[card.photoKey]
                      }
                      onChange={(event) =>
                        void readMeterPhoto(event.target.files?.[0] ?? null, card.photoKey)
                      }
                    />
                    {draft[card.photoKey] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={draft[card.photoKey]} alt="" className="lcf-meter-thumb" />
                    ) : null}
                  </Field>
                </div>
                {issue ? (
                  <p className="notice notice--error" role="alert">
                    {meterIssueMessage(issue, ar, card.utility)}
                  </p>
                ) : null}
              </section>
            );
          })}
        </div>
        {deferMeters && !renewalMode ? (
          <p className="muted lcf-help">
            {t(
              'قراءات وصوَر العدادات وبيانات العقد البلدي يُكملها المالك/الإدارة إلزامياً من صفحة الحجز بعد التسليم — ليست من شاشة التسليم.',
              'Meter readings/photos and municipal contract details are required from the owner/admin on the booking page after handover — not on the handover desk.',
            )}
          </p>
        ) : null}
      </Section>

      <Section
        tone="rent"
        active={stepActive('rent')}
        title={t('💰 الإيجار والمدة', '💰 Rent & term')}
      >
        {slim ? (
          <p className="muted lcf-help">
            {t(
              'الإيجار وتاريخ البداية من النظام. عدّل تاريخ نهاية التجديد إن رغبت بمدة مختلفة.',
              'Rent and start date come from the system. Change the renewal end date if you want a different term.',
            )}
          </p>
        ) : renewalMode ? (
          <p className="muted lcf-help">
            {t(
              'الإيجار وطريقة احتسابه من العقد السابق (للقراءة فقط). عدّل مدة التجديد وتاريخ النهاية فقط.',
              'Rent and calculation mode come from the previous contract (read only). Only edit the renewal term length and end date.',
            )}
          </p>
        ) : null}
        <div className="form-grid">
          {slim ? (
            <>
              <Field
                id="lcf-rent"
                label={t(`الإيجار الشهري (${currency})`, `Monthly rent (${currency})`)}
                required
                missing={gap('monthly_rent')}
              >
                <output id="lcf-rent" className="input lcf-output" dir="ltr">
                  {draft.monthlyRent || '—'}
                </output>
              </Field>
              <Field
                id="lcf-start"
                label={t('تاريخ البداية', 'Start date')}
                required
                missing={gap('starts')}
                hint={t(
                  'ثابت: اليوم التالي لنهاية العقد السابق.',
                  'Fixed: the day after the previous contract ends.',
                )}
              >
                <output id="lcf-start" className="input lcf-output" dir="ltr">
                  {draft.startsOn}
                </output>
              </Field>
              <Field
                id="lcf-end"
                label={t('تاريخ نهاية التجديد', 'Renewal end date')}
                required
                missing={gap('ends')}
                hint={t(
                  'يُحسب تلقائياً من مدة التجديد ويمكن تعديله.',
                  'Computed from the renewal term; editable.',
                )}
              >
                <input
                  id="lcf-end"
                  className="input"
                  type="date"
                  required
                  min={draft.startsOn}
                  value={draft.endsOn}
                  onChange={(event) => changeEnd(event.target.value)}
                />
              </Field>
            </>
          ) : (
            <>
          <Field id="lcf-calc" label={t('طريقة احتساب الإيجار', 'Rent calculation mode')}>
            {renewalMode ? (
              <output id="lcf-calc" className="input lcf-output">
                {draft.rentCalcMode === 'per_meter'
                  ? t('إيجار بالمتر', 'Per meter')
                  : t('إيجار كامل', 'Full rent')}
              </output>
            ) : (
              <select
                id="lcf-calc"
                className="select"
                value={draft.rentCalcMode}
                onChange={(event) =>
                  set('rentCalcMode', event.target.value as LeaseTermsDraft['rentCalcMode'])
                }
              >
                <option value="full">{t('إيجار كامل', 'Full rent')}</option>
                <option value="per_meter">{t('إيجار بالمتر', 'Per meter')}</option>
              </select>
            )}
          </Field>
          {draft.rentCalcMode === 'per_meter' ? (
            <>
              <Field
                id="lcf-area"
                label={t('عدد الأمتار (م²)', 'Area (m²)')}
                required
                missing={gap('area')}
              >
                {renewalMode ? (
                  <output id="lcf-area" className="input lcf-output" dir="ltr">
                    {draft.rentAreaSqm || '—'}
                  </output>
                ) : (
                  <input
                    id="lcf-area"
                    className="input"
                    dir="ltr"
                    inputMode="decimal"
                    required
                    pattern="\d{1,7}(\.\d{1,2})?"
                    value={draft.rentAreaSqm ?? ''}
                    onChange={(event) => set('rentAreaSqm', event.target.value)}
                  />
                )}
              </Field>
              <Field
                id="lcf-rate"
                label={t(`قيمة المتر (${currency})`, `Rate per m² (${currency})`)}
                required
                missing={gap('rent_sqm')}
              >
                {renewalMode ? (
                  <output id="lcf-rate" className="input lcf-output" dir="ltr">
                    {draft.rentPerSqm || '—'}
                  </output>
                ) : (
                  <input
                    id="lcf-rate"
                    className="input"
                    dir="ltr"
                    inputMode="decimal"
                    required
                    pattern={MONEY_PATTERN}
                    value={draft.rentPerSqm ?? ''}
                    onChange={(event) => set('rentPerSqm', event.target.value)}
                  />
                )}
              </Field>
              <Field
                id="lcf-rent-calc"
                label={t('الإيجار الشهري (محسوب)', 'Monthly rent (computed)')}
              >
                <output id="lcf-rent-calc" className="input lcf-output">
                  {scheduleRentMinor ? money(scheduleRentMinor) : '—'}
                </output>
              </Field>
            </>
          ) : (
            <Field
              id="lcf-rent"
              label={t(`الإيجار الشهري (${currency})`, `Monthly rent (${currency})`)}
              required
              missing={gap('monthly_rent')}
            >
              {renewalMode ? (
                <output id="lcf-rent" className="input lcf-output" dir="ltr">
                  {draft.monthlyRent || '—'}
                </output>
              ) : (
                <input
                  id="lcf-rent"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  required
                  pattern={MONEY_PATTERN}
                  value={draft.monthlyRent}
                  onChange={(event) => set('monthlyRent', event.target.value)}
                />
              )}
            </Field>
          )}
          <Field
            id="lcf-months"
            label={
              renewalMode
                ? t('مدة التجديد (شهور)', 'Renewal term (months)')
                : t('مدة العقد (شهور)', 'Contract period (months)')
            }
          >
            <input
              id="lcf-months"
              className="input"
              type="number"
              min={1}
              max={120}
              value={months}
              onChange={(event) => changeMonths(event.target.value)}
            />
          </Field>
          <Field
            id="lcf-period"
            label={t('المدة الفعلية (شهور وأيام)', 'Actual period (months & days)')}
          >
            <output id="lcf-period" className="input lcf-output">
              {period ? periodText(period.months, period.extraDays, ar) : '—'}
            </output>
          </Field>
          <Field
            id="lcf-handover"
            label={
              renewalMode
                ? t(
                    'تاريخ استلام الوحدة (من العقد السابق)',
                    'Unit handover (from previous contract)',
                  )
                : deferHandover
                  ? t(
                      'تاريخ استلام الوحدة (مؤجّل للتسليم)',
                      'Unit handover date (deferred to handover)',
                    )
                  : t('تاريخ استلام الوحدة', 'Unit handover date')
            }
            required={!deferHandover}
            missing={gap('handover')}
            hint={
              renewalMode
                ? t(
                    'للتجديد تُعتبر بداية الفترة الجديدة يوم الاستلام (بدون فترة سماح جديدة ما لم تُضبط لاحقاً).',
                    'For renewal, the new period start is treated as handover (no new grace unless set later).',
                  )
                : deferHandover
                  ? t(
                      'حسب ضبط الاعتماد: يُستكمل عند التسليم بعد توقيع المستأجر.',
                      'Per approval settings: completed at handover after the tenant signs.',
                    )
                  : bookingSparse
                    ? t(
                        'افتراضي: يوم بعد توقيع العقد. يمكن تعديله لاحقاً.',
                        'Default: the day after contract signing. Editable later.',
                      )
                    : t(
                        'إلزامي لحساب فترة السماح من الاستلام إلى البداية.',
                        'Required to compute the grace period from handover to start.',
                      )
            }
          >
            {renewalMode ? (
              <output id="lcf-handover" className="input lcf-output" dir="ltr">
                {draft.handoverOn || draft.startsOn || '—'}
              </output>
            ) : (
              <input
                id="lcf-handover"
                className="input"
                type="date"
                required={!deferHandover}
                {...(startsFollowsHandover || bookingSparse
                  ? {}
                  : { max: draft.startsOn })}
                value={draft.handoverOn ?? ''}
                onChange={(event) => changeHandover(event.target.value)}
              />
            )}
          </Field>
          <Field
            id="lcf-start"
            label={t('تاريخ البداية', 'Start date')}
            required
            missing={gap('starts')}
            hint={
              lockStartsOn
                ? t(
                    'ثابت: اليوم التالي لنهاية العقد السابق.',
                    'Fixed: the day after the previous contract ends.',
                  )
                : startsFollowsHandover
                  ? t(
                      'افتراضياً يوم تسليم الوحدة — عدّله إن لزم فيتوقف الربط التلقائي.',
                      'Defaults to the handover day — editing it stops auto-linking.',
                    )
                  : t(
                      'تم فصله عن تاريخ الاستلام بعد تعديلك.',
                      'Unlinked from handover after your edit.',
                    )
            }
          >
            {lockStartsOn ? (
              <output id="lcf-start" className="input lcf-output" dir="ltr">
                {draft.startsOn}
              </output>
            ) : (
              <input
                id="lcf-start"
                className="input"
                type="date"
                required
                value={draft.startsOn}
                onChange={(event) => changeStart(event.target.value)}
              />
            )}
          </Field>
          <Field
            id="lcf-end"
            label={
              renewalMode
                ? t('تاريخ نهاية التجديد', 'Renewal end date')
                : t('تاريخ النهاية', 'End date')
            }
            required
            missing={gap('ends')}
            hint={t(
              'تُحسب من المدة تلقائياً ويمكن تعديلها.',
              'Computed from the period; editable.',
            )}
          >
            <input
              id="lcf-end"
              className="input"
              type="date"
              required
              min={draft.startsOn}
              value={draft.endsOn}
              onChange={(event) => changeEnd(event.target.value)}
            />
          </Field>
          <Field
            id="lcf-grace"
            label={
              deferHandover
                ? t('فترة السماح (بعد تاريخ الاستلام)', 'Grace period (after handover date)')
                : t('فترة السماح *', 'Grace period *')
            }
            hint={t(
              'أيام مجانية بين استلام المفاتيح وبداية الإيجار. المبلغ = (الإيجار الشهري ÷ 30) × عدد الأيام.',
              'Free days between key handover and rent start. Amount = (monthly rent ÷ 30) × days.',
            )}
          >
            <output id="lcf-grace" className="input lcf-output" aria-live="polite">
              {(draft.handoverOn ?? '').trim()
                ? graceDays
                  ? `${graceDays} ${t('يوم', 'days')} · ${formatMoney(
                      String(Math.round((scheduleRentMinor / 30) * graceDays)),
                      currency,
                      locale,
                    )}`
                  : t('٠ يوم (الاستلام يوم البداية)', '0 days (handover on start date)')
                : deferHandover
                  ? t(
                      'تُحسب عند إدخال تاريخ الاستلام / التسليم',
                      'Computed when handover date is entered',
                    )
                  : t('أدخل تاريخ الاستلام أولاً', 'Enter the handover date first')}
            </output>
          </Field>
          <label className="checkbox-row span-2">
            <input
              type="checkbox"
              checked={draft.graceAsDiscount}
              onChange={(event) => set('graceAsDiscount', event.target.checked)}
            />
            <span>
              {t(
                'اعتبر أيام السماح خصماً من إجمالي ما يدفعه المستأجر',
                'Treat grace days as a discount on what the tenant pays',
              )}
              <small className="field__hint" style={{ display: 'block', marginTop: '0.25rem' }}>
                {draft.graceAsDiscount
                  ? t(
                      'مفعّل: يُطرح مبلغ السماح من إجمالي العقد في الملخص المالي (أيام مجانية).',
                      'On: grace amount is subtracted from the contract total in the financial summary (free days).',
                    )
                  : t(
                      'غير مفعّل: تُعرض فترة السماح للمعلومة فقط دون خصم من الإجمالي.',
                      'Off: grace period is shown for information only and is not deducted from the total.',
                    )}
              </small>
            </span>
          </label>
          <Field
            id="lcf-day"
            label={t('يوم دفع الإيجار المتفق عليه (1–31)', 'Agreed rent payment day (1–31)')}
            required
            missing={gap('payment_day')}
            hint={t(
              'يظهر هذا اليوم كتاريخ استحقاق في جدول الدفع (مثال: 5 → كل قسط يوم 5).',
              'This day appears as the due date in the payment schedule (e.g. 5 → each instalment on the 5th).',
            )}
          >
            <input
              id="lcf-day"
              className="input"
              type="number"
              min={1}
              max={31}
              required
              value={draft.paymentDay}
              onChange={(event) => set('paymentDay', event.target.value)}
            />
          </Field>
          <Field
            id="lcf-method"
            label={t('طريقة الدفع', 'Payment method')}
            required
            missing={gap('payment_method')}
          >
            <select
              id="lcf-method"
              className="select"
              required
              value={draft.paymentMethod}
              onChange={(event) => {
                const method = event.target.value as LeaseTermsDraft['paymentMethod'];
                set('paymentMethod', method);
                if (method === 'cheque' && draft.rentBankAccountId) {
                  bindBankAccount(draft.rentBankAccountId);
                  setEditingBankLink(false);
                }
              }}
            >
              {PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {pick(PAYMENT_METHOD_LABELS[method], ar)}
                </option>
              ))}
            </select>
          </Field>
          <Field
            id="lcf-freq"
            label={t('دورية الدفع', 'Payment frequency')}
            required
            missing={gap('payment_frequency')}
          >
            <select
              id="lcf-freq"
              className="select"
              required
              value={draft.paymentFrequency}
              onChange={(event) =>
                set('paymentFrequency', event.target.value as LeaseTermsDraft['paymentFrequency'])
              }
            >
              {PAYMENT_FREQUENCIES.map((frequency) => (
                <option key={frequency} value={frequency}>
                  {pick(FREQUENCY_LABELS[frequency], ar)}
                </option>
              ))}
            </select>
          </Field>
            </>
          )}
        </div>
      </Section>

      <Section
        tone="tax"
        active={stepActive('taxes')}
        title={t('🧾 الضرائب والرسوم', '🧾 Taxes & fees')}
      >
        {renewalMode ? (
          <p className="muted lcf-help">
            {t(
              'منسوخة من العقد السابق — يمكن تعديلها أو إضافة رسوم أخرى.',
              'Copied from the previous contract — editable; you may add more fees.',
            )}
          </p>
        ) : null}
        {bookingSparse && !showExtra ? (
          <p className="muted lcf-help">
            {t(
              'حقل واحد في كل مرة — أكمل ثم يظهر التالي.',
              'One field at a time — complete it and the next appears.',
            )}
          </p>
        ) : null}
        <div className="form-grid">
          <Field
            id="lcf-vat"
            label={t('هل العقد مشمول بالضريبة المضافة؟', 'Is the contract subject to VAT?')}
          >
            <select
              id="lcf-vat"
              className="select"
              value={draft.vatEnabled ? 'yes' : 'no'}
              onChange={(event) => {
                set('vatEnabled', event.target.value === 'yes');
                setTaxUnlock((level) => Math.max(level, 1));
              }}
            >
              <option value="no">{t('لا', 'No')}</option>
              <option value="yes">{t('نعم', 'Yes')}</option>
            </select>
          </Field>
          {draft.vatEnabled && (!bookingSparse || showExtra || taxUnlock >= 1) ? (
            <>
              <Field id="lcf-vat-rate" label={t('نسبة الضريبة المضافة (%)', 'VAT rate (%)')}>
                <input
                  id="lcf-vat-rate"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  pattern="\d{1,3}(\.\d{1,2})?"
                  value={draft.vatRate}
                  onChange={(event) => {
                    set('vatRate', event.target.value);
                    setTaxUnlock((level) => Math.max(level, 1));
                  }}
                />
              </Field>
              <Field
                id="lcf-vat-mode"
                label={t(
                  'هل الضريبة مع الإيجار الشهري أم منفصلة؟',
                  'VAT with monthly rent or separate?',
                )}
              >
                <select
                  id="lcf-vat-mode"
                  className="select"
                  value={draft.vatMode}
                  onChange={(event) => {
                    set('vatMode', event.target.value as LeaseTermsDraft['vatMode']);
                    setTaxUnlock((level) => Math.max(level, 1));
                  }}
                >
                  <option value="with_rent">{t('مع الإيجار الشهري', 'With monthly rent')}</option>
                  <option value="separate">
                    {t('منفصلة (شيكات إضافية)', 'Separate (additional cheques)')}
                  </option>
                </select>
              </Field>
              {draft.vatMode === 'with_rent' ? (
                <Field
                  id="lcf-vat-monthly"
                  label={t('الإيجار الشهري شامل الضريبة', 'Monthly rent incl. VAT')}
                >
                  <output id="lcf-vat-monthly" className="input lcf-output">
                    {terms ? money(terms.totals.monthlyRentInclVatMinor) : '—'}
                  </output>
                </Field>
              ) : (
                <Field
                  id="lcf-vat-count"
                  label={t('عدد شيكات الضريبة المضافة', 'Number of VAT cheques')}
                >
                  <input
                    id="lcf-vat-count"
                    className="input"
                    type="number"
                    min={1}
                    max={24}
                    value={draft.vatChequeCount}
                    onChange={(event) => set('vatChequeCount', event.target.value)}
                  />
                </Field>
              )}
            </>
          ) : null}
          {!bookingSparse || showExtra || taxUnlock >= 1 ? (
            <label className="checkbox-row span-2">
              <input
                type="checkbox"
                checked={draft.municipalityFeeEnabled}
                onChange={(event) => {
                  set('municipalityFeeEnabled', event.target.checked);
                  setTaxUnlock((level) => Math.max(level, 2));
                }}
              />
              <span>
                {t('إظهار رسوم البلدية 3% في العقد', 'Show municipality fee 3% on the contract')}
                {terms?.totals.municipalityFeeMinor ? (
                  <> · {money(terms.totals.municipalityFeeMinor)}</>
                ) : null}
              </span>
            </label>
          ) : null}
          {draft.municipalityFeeEnabled && (!bookingSparse || showExtra || taxUnlock >= 1) ? (
            <Field
              id="lcf-muni-payer"
              label={t('من يتحمّل رسوم البلدية؟', 'Who pays the municipality fee?')}
            >
              <select
                id="lcf-muni-payer"
                className="select"
                value={draft.municipalityFeePayer ?? 'owner'}
                onChange={(event) => {
                  set(
                    'municipalityFeePayer',
                    event.target.value === 'tenant' ? 'tenant' : 'owner',
                  );
                  setTaxUnlock((level) => Math.max(level, 2));
                }}
              >
                <option value="owner">{t('المالك (افتراضي)', 'Owner (default)')}</option>
                <option value="tenant">{t('المستأجر', 'Tenant')}</option>
              </select>
            </Field>
          ) : null}
          {!bookingSparse || showExtra || taxUnlock >= 2 ? (
            <Field
              id="lcf-reg"
              label={t(
                `رسوم تسجيل العقد في البلدية (${currency})`,
                `Municipal registration fee (${currency})`,
              )}
            >
              <input
                id="lcf-reg"
                className="input"
                dir="ltr"
                inputMode="decimal"
                pattern={MONEY_PATTERN}
                value={draft.registrationFee}
                onChange={(event) => {
                  set('registrationFee', event.target.value);
                  setTaxUnlock((level) => Math.max(level, 3));
                }}
              />
            </Field>
          ) : null}
          {!bookingSparse || showExtra || taxUnlock >= 3 ? (
            <>
              <Field
                id="lcf-tax-name"
                label={t('ضريبة / رسوم أخرى (الاسم)', 'Other tax / fee (name)')}
              >
                <input
                  id="lcf-tax-name"
                  className="input"
                  maxLength={80}
                  value={draft.otherTaxName ?? ''}
                  onChange={(event) => set('otherTaxName', event.target.value)}
                />
              </Field>
              <Field
                id="lcf-tax-rate"
                label={t('نسبتها من إجمالي الإيجار (%)', 'Rate on total rent (%)')}
              >
                <input
                  id="lcf-tax-rate"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  pattern="\d{1,3}(\.\d{1,2})?"
                  value={draft.otherTaxRate ?? ''}
                  onChange={(event) => set('otherTaxRate', event.target.value)}
                />
              </Field>
            </>
          ) : null}
          {bookingSparse && !showExtra && taxUnlock < 3 ? (
            <div className="span-2">
              <button
                type="button"
                className="button button--quiet"
                onClick={() => setTaxUnlock((level) => Math.min(3, level + 1))}
              >
                {t('التالي: الرسوم التالية', 'Next: more fees')}
              </button>
            </div>
          ) : null}
        </div>
      </Section>

      <Section
        tone="extra"
        active={stepActive('extras')}
        title={t('➕ مبالغ إضافية / خصومات', '➕ Extra charges & discounts')}
      >
        {renewalMode ? (
          <p className="muted lcf-help">
            {t(
              'البنود السابقة معبأة مسبقاً — عدّل أو احذف أو أضف بنوداً جديدة للتجديد.',
              'Previous lines are prefilled — edit, remove, or add new ones for the renewal.',
            )}
          </p>
        ) : null}
        {bookingSparse && !showExtra ? (
          <p className="muted lcf-help">
            {t(
              'أضف بنداً واحداً في كل مرة عند الحاجة، أو تخطَّ هذا القسم.',
              'Add one line at a time if needed, or skip this section.',
            )}
          </p>
        ) : (
          <p className="muted lcf-help">
            {t(
              'حدّد هل المبلغ يُدفع مرة واحدة أو مع التجديد أو كل 3 أشهر أو شهرياً، وحتى نهاية العقد أو سنة أو مدة مخصصة.',
              'Choose whether the amount is paid once, with renewal, every 3 months or monthly — until contract end, one year or a custom period.',
            )}
          </p>
        )}
        <datalist id="lcf-extra-suggestions">
          {EXTRA_SUGGESTIONS.map(([arText, enText]) => (
            <option key={enText} value={ar ? arText : enText} />
          ))}
        </datalist>
        {draft.adjustments.map((item, index) => {
          if (bookingSparse && !showExtra && index > extrasUnlock) return null;
          const line = terms?.adjustments[index];
          return (
            <div key={index} className="lcf-line">
              <select
                className="select"
                aria-label={t('النوع', 'Type')}
                value={item.kind}
                onChange={(event) =>
                  updateAdjustment(index, {
                    kind: event.target.value as LeaseAdjustmentDraft['kind'],
                  })
                }
              >
                <option value="add">{t('إضافة', 'Charge')}</option>
                <option value="discount">{t('خصم', 'Discount')}</option>
              </select>
              <input
                className="input"
                required
                maxLength={120}
                list="lcf-extra-suggestions"
                aria-label={t('البند', 'Item')}
                placeholder={t('البند (مثال: إنترنت، مواقف)', 'Item (e.g. internet, parking)')}
                value={item.title}
                onChange={(event) => updateAdjustment(index, { title: event.target.value })}
              />
              <input
                className="input"
                dir="ltr"
                inputMode="decimal"
                required
                pattern={MONEY_PATTERN}
                aria-label={t('المبلغ', 'Amount')}
                placeholder={t('المبلغ', 'Amount')}
                value={item.amount}
                onChange={(event) => updateAdjustment(index, { amount: event.target.value })}
              />
              <select
                className="select"
                aria-label={t('التكرار', 'Recurrence')}
                value={item.recurrence}
                onChange={(event) =>
                  updateAdjustment(index, {
                    recurrence: event.target.value as LeaseAdjustmentDraft['recurrence'],
                  })
                }
              >
                {ADJUSTMENT_RECURRENCES.map((value) => (
                  <option key={value} value={value}>
                    {pick(RECURRENCE_LABELS[value], ar)}
                  </option>
                ))}
              </select>
              <select
                className="select"
                aria-label={t('المدة', 'Scope')}
                value={item.scope}
                onChange={(event) =>
                  updateAdjustment(index, {
                    scope: event.target.value as LeaseAdjustmentDraft['scope'],
                  })
                }
              >
                {ADJUSTMENT_SCOPES.map((value) => (
                  <option key={value} value={value}>
                    {pick(SCOPE_LABELS[value], ar)}
                  </option>
                ))}
              </select>
              {item.scope === 'custom_months' ? (
                <input
                  className="input lcf-short"
                  type="number"
                  min={1}
                  max={240}
                  required
                  aria-label={t('عدد الأشهر', 'Months')}
                  placeholder={t('أشهر', 'Months')}
                  value={item.months ?? ''}
                  onChange={(event) => updateAdjustment(index, { months: event.target.value })}
                />
              ) : null}
              <span className="lcf-line__total">
                {line
                  ? line.recurrence === 'with_renewal'
                    ? t('يُحصَّل عند التجديد', 'Charged at renewal')
                    : `${line.kind === 'discount' ? '− ' : ''}${formatMoney(
                        String(line.lineTotalMinor),
                        currency,
                        locale,
                      )}`
                  : ''}
              </span>
              <button
                type="button"
                className="button button--quiet psr-action"
                onClick={() =>
                  set(
                    'adjustments',
                    draft.adjustments.filter((_, i) => i !== index),
                  )
                }
              >
                {t('حذف', 'Remove')}
              </button>
            </div>
          );
        })}
        <button
          type="button"
          className="button button--quiet psr-action"
          onClick={() => {
            const nextIndex = draft.adjustments.length;
            set('adjustments', [
              ...draft.adjustments,
              {
                kind: 'add',
                title: '',
                amount: '',
                recurrence: 'monthly',
                scope: 'contract_end',
                months: '',
              },
            ]);
            setExtrasUnlock(nextIndex);
          }}
        >
          {t('＋ إضافة بند', '＋ Add item')}
        </button>
      </Section>

      <Section
        tone="deposit"
        active={stepActive('deposit')}
        title={t('🛡️ التأمين (الوديعة)', '🛡️ Insurance (deposit)')}
      >
        {renewalMode ? (
          <p className="muted lcf-help">
            {t(
              'التأمين وشيك الضمان دُفعا مرة واحدة عند بداية التعاقد ويُستردّان بعد انتهائه — لا يُطلبان مجدداً في التجديد. تُعرض البيانات السابقة للقراءة فقط.',
              'Deposit and guarantee cheque were paid once at the start of the tenancy and are returned when it ends — not requested again on renewal. Previous details are shown read-only.',
            )}
          </p>
        ) : null}
        <div className="form-grid">
          <Field
            id="lcf-deposit"
            label={t(`مبلغ التأمين (${currency})`, `Deposit amount (${currency})`)}
            required
            missing={gap('deposit')}
          >
            {renewalMode || depositLocked ? (
              <output id="lcf-deposit" className="input lcf-output" dir="ltr">
                {draft.deposit || '—'}
              </output>
            ) : (
              <input
                id="lcf-deposit"
                className="input"
                dir="ltr"
                inputMode="decimal"
                pattern={MONEY_PATTERN}
                value={draft.deposit}
                onChange={(event) => set('deposit', event.target.value)}
              />
            )}
            {renewalMode ? (
              <span className="field__hint">
                {t(
                  'مدفوع سابقاً — يُسترد بعد انتهاء التعاقد، ولا يُغيَّر في ملحق التجديد.',
                  'Already paid — returned after the tenancy ends; not changed on the renewal addendum.',
                )}
              </span>
            ) : depositLocked ? (
              <span className="field__hint">
                {t(
                  'مبلغ العربون المدفوع — ثابت ولا يُعدَّل بعد الدفع.',
                  'Paid arabon amount — fixed after payment and cannot be edited.',
                )}
                {arabonReceiptLabel ? ` · ${arabonReceiptLabel}` : ''}
              </span>
            ) : null}
          </Field>
          {arabonReceiptHref ? (
            <div className="field">
              <span className="field__hint">
                {t(
                  'إيصال العربون المعتمد (نفس مستند العميل)',
                  'Official arabon receipt (same as client)',
                )}
                {arabonReceiptLabel ? ` · ${arabonReceiptLabel}` : ''}
              </span>
              <button
                type="button"
                className="button button--quiet"
                onClick={() => {
                  window.open(
                    arabonReceiptHref,
                    'bhd-arabon-receipt',
                    'noopener,noreferrer,width=920,height=960',
                  );
                }}
              >
                {t('فتح إيصال العربون', 'Open arabon receipt')}
              </button>
            </div>
          ) : null}
        </div>
        {renewalMode ? (
          <>
            {draft.depositItems.length ? (
              <div className="lcf-previous-deposit">
                <p className="muted">
                  {t(
                    'شيك / سند الضمان السابق (للقراءة فقط — لا يُطلب شيك جديد عند التجديد):',
                    'Previous guarantee cheque / receipt (read-only — no new cheque on renewal):',
                  )}
                </p>
                {draft.depositItems.map((item, index) => (
                  <div key={index} className="lcf-line lcf-line--readonly">
                    <output className="input lcf-output">
                      {pick(DEPOSIT_METHOD_LABELS[item.method], ar)}
                    </output>
                    <output className="input lcf-output" dir="ltr">
                      {item.amount || '—'}
                    </output>
                    <output className="input lcf-output" dir="ltr">
                      {item.reference?.trim()
                        ? item.reference
                        : t('بدون رقم مسجّل', 'No number on file')}
                    </output>
                    <output className="input lcf-output">{item.bankName || '—'}</output>
                    <output className="input lcf-output" dir="ltr">
                      {item.dueOn || '—'}
                    </output>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">
                {t(
                  'لا يوجد شيك ضمان مسجّل في العقد السابق — لا يُطلب شيك جديد للتجديد.',
                  'No guarantee cheque was recorded on the previous contract — none is requested for renewal.',
                )}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="muted lcf-help">
              {t(
                'تفاصيل دفع التأمين: شيك أو نقداً أو تحويل. رقم شيك التأمين يعبّئه المستأجر ويرفق نسخته ضمن المستندات المطلوبة.',
                'Deposit lines: cheque, cash or transfer. The tenant enters the deposit cheque number and uploads a copy among required documents.',
              )}
            </p>
            {draft.depositItems.map((item, index) => (
              <div key={index} className="lcf-line">
                <select
                  className="select"
                  aria-label={t('طريقة دفع التأمين', 'Deposit method')}
                  value={item.method}
                  onChange={(event) =>
                    updateDepositItem(index, {
                      method: event.target.value as LeaseDepositItemDraft['method'],
                    })
                  }
                >
                  {DEPOSIT_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {pick(DEPOSIT_METHOD_LABELS[method], ar)}
                    </option>
                  ))}
                </select>
                <input
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  pattern={MONEY_PATTERN}
                  required
                  aria-label={t('المبلغ', 'Amount')}
                  placeholder={t('المبلغ', 'Amount')}
                  value={item.amount}
                  onChange={(event) => updateDepositItem(index, { amount: event.target.value })}
                />
                <input
                  className="input"
                  dir="ltr"
                  maxLength={80}
                  aria-label={t('رقم الشيك / الإيصال', 'Cheque / receipt no.')}
                  placeholder={
                    item.method === 'cheque'
                      ? t('يعبّئه المستأجر مع المرفق', 'Filled by tenant with upload')
                      : t('رقم الشيك / الإيصال', 'Cheque / receipt no.')
                  }
                  value={item.reference ?? ''}
                  readOnly={municipalAfterHandover && item.method === 'cheque'}
                  onChange={(event) => updateDepositItem(index, { reference: event.target.value })}
                />
                <input
                  className="input"
                  maxLength={160}
                  aria-label={t('البنك', 'Bank')}
                  placeholder={t('البنك', 'Bank')}
                  value={item.bankName ?? ''}
                  onChange={(event) => updateDepositItem(index, { bankName: event.target.value })}
                />
                <input
                  className="input"
                  type="date"
                  aria-label={t('التاريخ', 'Date')}
                  value={item.dueOn ?? ''}
                  onChange={(event) => updateDepositItem(index, { dueOn: event.target.value })}
                />
                <button
                  type="button"
                  className="button button--quiet psr-action"
                  onClick={() =>
                    set(
                      'depositItems',
                      draft.depositItems.filter((_, i) => i !== index),
                    )
                  }
                >
                  {t('حذف', 'Remove')}
                </button>
              </div>
            ))}
            <button
              type="button"
              className="button button--quiet psr-action"
              onClick={() =>
                set('depositItems', [
                  ...draft.depositItems,
                  {
                    method: 'cheque',
                    amount: draft.deposit,
                    reference: '',
                    bankName: '',
                    dueOn: '',
                  },
                ])
              }
            >
              {t('＋ إضافة بند', '＋ Add line')}
            </button>
          </>
        )}
      </Section>

      <Section
        tone="schedule"
        active={stepActive('schedule')}
        title={t('📅 جدول الدفع', '📅 Payment schedule')}
      >
        <p className="muted lcf-help">
          {t(
            'تُحسب التواريخ من «يوم دفع الإيجار» ودورية الدفع، والمبالغ من الإيجار الشهري. يمكن تعديل أي تاريخ أو مبلغ (إيجارات مخصصة). تغيير الإيجار أو المدة يعيد بناء الجدول مع الإبقاء على أرقام الشيكات.',
            'Dates follow the payment day and frequency; amounts follow the monthly rent. Any row can be edited (custom rent). Changing rent or term rebuilds the table but keeps cheque numbers.',
          )}
        </p>
        {slim ? (
          isCheque ? (
            (draft.chequeAccountName ?? '').trim() || (draft.chequeBankName ?? '').trim() ? (
              <div className="lcf-bank-bind">
                <Field
                  id="lcf-rent-bank-slim"
                  label={t('الشيكات تكتب باسم', 'Cheques payable to')}
                >
                  <div className="lcf-payee-locked">
                    <output id="lcf-rent-bank-slim" className="input lcf-output" aria-live="polite">
                      <strong>{(draft.chequeAccountName ?? '').trim() || '—'}</strong>
                      {(draft.chequeBankName ?? '').trim() ? (
                        <small dir="auto">{(draft.chequeBankName ?? '').trim()}</small>
                      ) : null}
                    </output>
                  </div>
                </Field>
                <p className="muted lcf-help">
                  {t(
                    'حرّر الشيكات بهذا الاسم كما يظهر أعلاه (من بيانات المالك).',
                    'Write cheques to this name exactly as shown (from landlord records).',
                  )}
                </p>
              </div>
            ) : (
              <div className="notice notice--warning" role="status">
                {t(
                  'اسم مستفيد الشيكات غير مكتمل لدى المالك. أكمل المالك الحساب البنكي للعقار من الحسابات قبل متابعة التجديد.',
                  'Cheque payee is incomplete on the landlord side. The landlord must complete the property rent bank account in Accounting before renewal can continue.',
                )}
              </div>
            )
          ) : null
        ) : (
        <div className="lcf-bank-bind">
          <Field
            id="lcf-rent-bank"
            label={
              isCheque
                ? t('الشيكات تكتب باسم من؟', 'Cheques payable to')
                : t('حساب استلام الإيجار (محاسبي)', 'Rent receipt bank account')
            }
            required={isCheque}
            missing={gap('rent_bank')}
          >
            {isCheque && selectedBank && selectedPayee && !editingBankLink && !addingBank ? (
              <div className="lcf-payee-locked">
                <output id="lcf-rent-bank" className="input lcf-output" aria-live="polite">
                  <strong>{selectedPayee}</strong>
                  <small dir="auto">{selectedBank.bankName}</small>
                </output>
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setEditingBankLink(true)}
                >
                  {t('تعديل الربط', 'Edit link')}
                </button>
              </div>
            ) : (
              <select
                id="lcf-rent-bank"
                className="select"
                required={isCheque}
                value={draft.rentBankAccountId ?? ''}
                onChange={(event) => bindBankAccount(event.target.value)}
              >
                <option value="">
                  {isCheque
                    ? t('— اختر الحساب البنكي —', '— Select bank account —')
                    : t('— بدون ربط —', '— Not linked —')}
                </option>
                {activeBankAccounts.map((account) => {
                  const payee = (account.accountHolderNameEn || account.accountHolderName).trim();
                  const forProperty =
                    propertyId && account.propertyIds?.includes(propertyId)
                      ? t(' · مرتبط بالعقار', ' · linked to property')
                      : '';
                  return (
                    <option key={account.id} value={account.id}>
                      {payee || (ar ? account.labelAr : account.labelEn || account.labelAr)}
                      {forProperty || (account.defaultForRent ? t(' · افتراضي', ' · default') : '')}
                    </option>
                  );
                })}
              </select>
            )}
          </Field>
          {isCheque ? (
            <p className="muted lcf-help">
              {t(
                'الاسم يظهر للمستأجر كما هو من الحساب البنكي — لا يُكتب يدوياً. اختر حساباً أو أضف حساباً جديداً.',
                'The tenant sees this name from the bank account — it is not typed by hand. Pick an account or add a new one.',
              )}
            </p>
          ) : null}
          <div className="lcf-bank-bind__actions">
            <button
              type="button"
              className="button button--quiet button--sm"
              onClick={() => {
                setAddingBank((open) => !open);
                setEditingBankLink(true);
              }}
            >
              {addingBank
                ? t('إلغاء إضافة حساب', 'Cancel new account')
                : t('＋ إضافة حساب بنكي جديد', '＋ Add new bank account')}
            </button>
          </div>
          {addingBank ? (
            <div className="lcf-bank-new form-grid">
              <Field id="lcf-new-bank" label={t('اسم البنك *', 'Bank name *')}>
                <select
                  id="lcf-new-bank"
                  className="select"
                  value={newBank.bankName}
                  onChange={(event) =>
                    setNewBank((current) => ({ ...current, bankName: event.target.value }))
                  }
                >
                  {OMAN_BANKS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                id="lcf-new-holder-ar"
                label={t('اسم صاحب الحساب (عربي) *', 'Account holder (Arabic) *')}
              >
                <input
                  id="lcf-new-holder-ar"
                  className="input"
                  maxLength={160}
                  value={newBank.accountHolderName}
                  onChange={(event) =>
                    setNewBank((current) => ({
                      ...current,
                      accountHolderName: event.target.value,
                    }))
                  }
                />
              </Field>
              <Field
                id="lcf-new-holder-en"
                label={t('اسم صاحب الحساب (إنجليزي)', 'Account holder (English)')}
              >
                <input
                  id="lcf-new-holder-en"
                  className="input"
                  dir="ltr"
                  maxLength={160}
                  value={newBank.accountHolderNameEn}
                  onChange={(event) =>
                    setNewBank((current) => ({
                      ...current,
                      accountHolderNameEn: event.target.value,
                    }))
                  }
                />
              </Field>
              <div className="form-actions" style={{ gridColumn: '1 / -1' }}>
                <button
                  type="button"
                  className="button button--primary"
                  disabled={savingBank}
                  onClick={() => void saveNewBankAccount()}
                >
                  {savingBank
                    ? t('جارٍ الحفظ…', 'Saving…')
                    : t('حفظ الحساب وربطه', 'Save account & link')}
                </button>
              </div>
            </div>
          ) : null}
        </div>
        )}
        {draft.schedule.length ? (
          <div className="data-table-wrap">
            <table className="data-table lcf-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('الفترة', 'Period')}</th>
                  <th>{t('تاريخ الاستحقاق', 'Due date')}</th>
                  <th>{t('الإيجار', 'Rent')}</th>
                  {vatWithRent ? <th>{t('الضريبة', 'VAT')}</th> : null}
                  {vatWithRent ? <th>{t('الإجمالي', 'Total')}</th> : null}
                  {isCheque ? <th>{t('رقم الشيك (المستأجر)', 'Cheque no. (tenant)')}</th> : null}
                </tr>
              </thead>
              <tbody>
                {draft.schedule.map((row, index) => {
                  const base =
                    defaultSchedule.length === draft.schedule.length
                      ? defaultSchedule[index]
                      : undefined;
                  const computedRow = terms?.schedule[index];
                  return (
                    <tr key={index}>
                      <td>{index + 1}</td>
                      <td dir="ltr" className="lcf-period">
                        {base ? `${base.periodFrom} → ${base.periodTo}` : '—'}
                        {base?.extraDays ? t(' (أيام إضافية)', ' (extra days)') : ''}
                      </td>
                      <td>
                        <input
                          className="input lcf-cell"
                          type="date"
                          required
                          aria-label={t('تاريخ الاستحقاق', 'Due date')}
                          value={row.dueOn}
                          onChange={(event) =>
                            updateScheduleRow(index, { dueOn: event.target.value })
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="input lcf-cell"
                          dir="ltr"
                          inputMode="decimal"
                          required
                          pattern={MONEY_PATTERN}
                          aria-label={t('الإيجار', 'Rent')}
                          value={row.rent}
                          onChange={(event) =>
                            updateScheduleRow(index, { rent: event.target.value })
                          }
                        />
                      </td>
                      {vatWithRent ? (
                        <td>{computedRow ? money(computedRow.vatMinor) : '—'}</td>
                      ) : null}
                      {vatWithRent ? (
                        <td>{computedRow ? money(computedRow.totalMinor) : '—'}</td>
                      ) : null}
                      {isCheque ? (
                        <td>
                          <input
                            className="input lcf-cell"
                            dir="ltr"
                            maxLength={80}
                            readOnly={municipalAfterHandover}
                            placeholder={t(
                              'يعبّئه المستأجر مع المرفق',
                              'Filled by tenant with upload',
                            )}
                            aria-label={t('رقم الشيك', 'Cheque no.')}
                            value={row.chequeNumber ?? ''}
                            onChange={(event) => {
                              if (municipalAfterHandover) return;
                              updateScheduleRow(index, { chequeNumber: event.target.value });
                            }}
                          />
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">
            {t(
              'أدخل الإيجار الشهري والتواريخ ويوم الدفع لبناء الجدول.',
              'Enter rent, dates and payment day to build the schedule.',
            )}
          </p>
        )}
        {isCheque ? (
          <p className="muted lcf-help">
            {t(
              'أرقام شيكات الإيجار يعبّئها المستأجر مع رفع صورة الشيك ضمن المستندات؛ المالك أو من يمثله يراجع صحتها بعد الإرسال.',
              'Rent cheque numbers are entered by the tenant with the cheque photo among documents; the owner (or their representative) reviews them after submission.',
            )}
          </p>
        ) : null}
        {isCheque && !municipalAfterHandover && draft.schedule.length > 1 ? (
          <button
            type="button"
            className="button button--quiet psr-action"
            onClick={autoNumberCheques}
            disabled={!draft.schedule[0]?.chequeNumber?.trim()}
          >
            {t('ترقيم الشيكات تلقائياً من الشيك الأول', 'Auto-number cheques from the first')}
          </button>
        ) : null}
      </Section>

      {terms?.vatCheques.length && stepActive('schedule') ? (
        <Section
          tone="schedule"
          active
          title={t('🧾 شيكات الضريبة المضافة (إضافية)', '🧾 Additional VAT cheques')}
        >
          <p className="muted lcf-help">
            {t(
              'رقم شيك الضريبة يعبّئه المستأجر مع المرفق إن لزم.',
              'VAT cheque numbers are filled by the tenant with the upload when needed.',
            )}
          </p>
          <div className="data-table-wrap">
            <table className="data-table lcf-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{t('تاريخ الاستحقاق', 'Due date')}</th>
                  <th>{t('المبلغ', 'Amount')}</th>
                  <th>{t('رقم الشيك (المستأجر)', 'Cheque no. (tenant)')}</th>
                </tr>
              </thead>
              <tbody>
                {terms.vatCheques.map((row, index) => (
                  <tr key={row.index}>
                    <td>{row.index}</td>
                    <td dir="ltr">{row.dueOn}</td>
                    <td>{money(row.amountMinor)}</td>
                    <td>
                      <input
                        className="input lcf-cell"
                        dir="ltr"
                        maxLength={80}
                        readOnly={municipalAfterHandover}
                        placeholder={t('يعبّئه المستأجر مع المرفق', 'Filled by tenant with upload')}
                        aria-label={t('رقم الشيك', 'Cheque no.')}
                        value={draft.vatChequeNumbers[index] ?? ''}
                        onChange={(event) => {
                          if (municipalAfterHandover) return;
                          const next = [...draft.vatChequeNumbers];
                          next[index] = event.target.value;
                          set('vatChequeNumbers', next);
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      ) : null}

      {showExtra || reviewMode || (draft.notes ?? '').trim() ? (
        <Section tone="notes" active={stepActive('notes')} title={t('🗒️ ملاحظات', '🗒️ Notes')}>
          <textarea
            className="textarea"
            rows={3}
            maxLength={2000}
            aria-label={t('ملاحظات', 'Notes')}
            value={draft.notes ?? ''}
            onChange={(event) => set('notes', event.target.value)}
          />
          <NoteTranslateBar
            value={draft.notes ?? ''}
            onChange={(next) => set('notes', next)}
            locale={locale}
            max={2000}
            disabled={busy}
          />
        </Section>
      ) : null}

      <Section
        tone="summary"
        active={stepActive('totals')}
        title={t('📊 الملخص المالي', '📊 Financial summary')}
      >
        {terms ? (
          <LeaseTotalsSummary terms={terms} locale={locale} />
        ) : (
          <p className="muted">
            {pick(ERROR_TEXT[result.ok ? 'invalid_terms' : result.error], ar)}
          </p>
        )}
      </Section>

      {reviewMode ? (
        <p className="muted lcf-review-footnote">
          {footnote ??
            (canSign
              ? t(
                  'سيُعتمد العقد فوراً ويوقّعه النظام باسمك نيابة عن المالك، وتُسجَّل الشيكات للمراجعة المحاسبية.',
                  'The contract is approved at once and system-signed in your name; cheques go to accounting review.',
                )
              : t(
                  'لا تملك صلاحية اعتماد العقود، لذلك سيُرسل العقد إلى المدير لاعتماده.',
                  'You cannot approve contracts, so it will be sent to the manager for approval.',
                ))}
        </p>
      ) : null}

      <div id="lcf-form-errors">
        {localError || formError ? (
          <div className="notice notice--error" role="alert">
            {localError || formError}
          </div>
        ) : null}
        {isLastStep && missingFields.length > 0 ? (
          <MissingFieldsBanner
            locale={locale}
            fields={missingFields}
            title={t(
              `${missingFields.length} حقل إلزامي ناقص — أكملها ثم احفظ`,
              `${missingFields.length} required field(s) missing — complete them, then save`,
            )}
          />
        ) : null}
      </div>

      <div className="form-actions lcf-wizard-actions">
        <button
          type="button"
          className="button button--quiet"
          disabled={busy || isFirstStep}
          onClick={goBack}
        >
          {t('← رجوع', '← Back')}
        </button>
        {!isLastStep ? (
          <button type="button" className="button button--primary" disabled={busy} onClick={goNext}>
            {t('التالي →', 'Next →')}
          </button>
        ) : (
          <button type="submit" className="button button--primary" disabled={busy || !units.length}>
            {busy
              ? t('جارٍ الحفظ…', 'Saving…')
              : (submitLabel ?? t('إنشاء عقد الإيجار', 'Create lease contract'))}
          </button>
        )}
        <button
          type="button"
          className="button button--quiet"
          onClick={() => onCancel()}
          disabled={busy}
        >
          {t('إلغاء', 'Cancel')}
        </button>
      </div>
    </form>
  );
}
