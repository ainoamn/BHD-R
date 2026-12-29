import { describe, expect, it } from 'vitest';
import {
  inquiryUrlForLocale,
  moneyToMinor,
  parseLiveBillPayload,
  utilityProviderForService,
} from '@/lib/property-utilities-providers';

describe('utility provider inquiry', () => {
  it('maps electricity and water services to the official providers', () => {
    expect(utilityProviderForService('electricity')?.inquiryUrl).toContain('namaservices.om');
    expect(utilityProviderForService('water_sewage')?.inquiryUrl).toContain('nws.nama.om');
    expect(utilityProviderForService('internet')).toBeNull();
  });

  it('opens the English Nama bill page when the portal is English', () => {
    expect(inquiryUrlForLocale('https://www.namaservices.om/ar/my-bill', 'en')).toBe(
      'https://www.namaservices.om/my-bill',
    );
  });

  it('reads outstanding and latest amounts from a live provider payload', () => {
    expect(moneyToMinor('12.5', 'OMR')).toBe('12500');
    expect(
      parseLiveBillPayload({
        data: { outstanding: '30.000', amount: '30.000', periodYear: 2026, periodMonth: 11, dueOn: '2026-12-15' },
      }),
    ).toEqual({
      outstandingMinor: '30000',
      latestAmountMinor: '30000',
      currency: 'OMR',
      periodYear: 2026,
      periodMonth: 11,
      dueOn: '2026-12-15',
    });
  });
});
