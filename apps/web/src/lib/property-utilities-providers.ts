export type UtilityProviderCode = 'electricity' | 'water';

export type UtilityProviderPublic = {
  code: UtilityProviderCode;
  nameAr: string;
  nameEn: string;
  inquiryUrl: string;
  liveEnabled: boolean;
  liveReady: boolean;
  needsMobile: boolean;
};

export type UtilityProviderAdmin = UtilityProviderPublic & {
  apiBaseUrl: string;
  hasApiKey: boolean;
};

export type UtilityProvidersAdmin = {
  inquiryEnabled: boolean;
  providers: UtilityProviderAdmin[];
};

export type UtilityProvidersPublic = {
  inquiryEnabled: boolean;
  providers: UtilityProviderPublic[];
};

export type UtilityInquiryResult = {
  accountId: string;
  accountNumber: string;
  meterNumber: string | null;
  serviceCode: string;
  providerCode: UtilityProviderCode;
  providerNameAr: string;
  providerNameEn: string;
  inquiryUrl: string;
  needsMobile: boolean;
  live: boolean;
  outstandingMinor: string | null;
  latestAmountMinor: string | null;
  currency: string;
  periodYear: number | null;
  periodMonth: number | null;
  dueOn: string | null;
  fetchedAt: string | null;
};

export const DEFAULT_UTILITY_PROVIDERS: UtilityProvidersPublic = {
  inquiryEnabled: true,
  providers: [
    {
      code: 'electricity',
      nameAr: 'نماء لتزويد الكهرباء',
      nameEn: 'Nama Electricity Supply',
      inquiryUrl: 'https://www.namaservices.om/ar/my-bill',
      liveEnabled: false,
      liveReady: false,
      needsMobile: true,
    },
    {
      code: 'water',
      nameAr: 'نماء لخدمات المياه',
      nameEn: 'Nama Water Services',
      inquiryUrl: 'https://eservices.nws.nama.om',
      liveEnabled: false,
      liveReady: false,
      needsMobile: false,
    },
  ],
};

export function utilityProviderCode(serviceCode: string): UtilityProviderCode | null {
  if (serviceCode === 'electricity') return 'electricity';
  if (serviceCode === 'water' || serviceCode === 'water_sewage' || serviceCode === 'sewage') return 'water';
  return null;
}

export function utilityProviderForService(
  serviceCode: string,
  providers: UtilityProviderPublic[] = DEFAULT_UTILITY_PROVIDERS.providers,
): UtilityProviderPublic | null {
  const code = utilityProviderCode(serviceCode);
  return code ? (providers.find((row) => row.code === code) ?? null) : null;
}

export function inquiryUrlForLocale(url: string, locale: 'ar' | 'en'): string {
  if (locale === 'en') return url.replace('://www.namaservices.om/ar/', '://www.namaservices.om/');
  if (url === 'https://www.namaservices.om/my-bill') return 'https://www.namaservices.om/ar/my-bill';
  return url;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function pick(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined && record[key] !== null && record[key] !== '') return record[key];
  }
  return undefined;
}

export function moneyToMinor(value: unknown, currency = 'OMR', alreadyMinor = false): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (alreadyMinor) return String(Math.round(value));
    const scale = currency === 'OMR' ? 3 : 2;
    return String(Math.round(value * 10 ** scale));
  }
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/,/g, '');
  if (alreadyMinor && /^-?\d+$/.test(text)) return text;
  if (!/^-?\d+(\.\d{1,3})?$/.test(text)) return null;
  const scale = currency === 'OMR' ? 3 : 2;
  const [whole, frac = ''] = text.split('.');
  const padded = `${frac}${'0'.repeat(scale)}`.slice(0, scale);
  const sign = whole?.startsWith('-') ? -1n : 1n;
  const major = BigInt((whole || '0').replace('-', '') || '0');
  return (sign * (major * 10n ** BigInt(scale) + BigInt(padded || '0'))).toString();
}

export function parseLiveBillPayload(payload: unknown, currency = 'OMR'): {
  outstandingMinor: string | null;
  latestAmountMinor: string | null;
  currency: string;
  periodYear: number | null;
  periodMonth: number | null;
  dueOn: string | null;
} | null {
  const root = asRecord(payload);
  if (!root) return null;
  const data = asRecord(root.data) ?? asRecord(root.bill) ?? root;
  const nextCurrency = typeof data.currency === 'string' && data.currency.trim() ? data.currency.trim() : currency;
  const outstandingMinor =
    moneyToMinor(pick(data, ['outstandingMinor', 'outstanding_minor']), nextCurrency, true) ??
    moneyToMinor(pick(data, ['outstanding', 'dueAmount', 'due_amount', 'balance']), nextCurrency);
  const latestAmountMinor =
    moneyToMinor(pick(data, ['latestAmountMinor', 'amountMinor', 'amount_minor']), nextCurrency, true) ??
    moneyToMinor(pick(data, ['latestAmount', 'amount', 'billAmount', 'bill_amount']), nextCurrency);
  if (!outstandingMinor && !latestAmountMinor) return null;
  const year = Number(pick(data, ['periodYear', 'year']));
  const month = Number(pick(data, ['periodMonth', 'month']));
  const due = pick(data, ['dueOn', 'due_on', 'dueDate']);
  return {
    outstandingMinor,
    latestAmountMinor,
    currency: nextCurrency,
    periodYear: Number.isInteger(year) && year >= 2000 && year <= 2040 ? year : null,
    periodMonth: Number.isInteger(month) && month >= 1 && month <= 12 ? month : null,
    dueOn: typeof due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
  };
}
