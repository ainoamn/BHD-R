import { describe, expect, it } from 'vitest';
import {
  dimensionAccountName,
  ownerAccountCode,
  propertyAccountCode,
  unitAccountCode,
} from '@/lib/accounting-dimension-accounts';

describe('accounting-dimension-accounts', () => {
  it('builds stable property and unit ledger codes', () => {
    expect(ownerAccountCode('20570b48-4636-48fc-877c-6a813f5c7969')).toBe('OWN-20570B48463648FC');
    expect(propertyAccountCode('8bf6abfc-3bf1-4e4d-a190-1d86fa50923e')).toBe('PRP-8BF6ABFC3BF14E4D');
    expect(unitAccountCode('11111111-2222-4333-8444-555555555555')).toBe('UNT-1111111122224333');
  });

  it('names the account after the building or unit', () => {
    expect(dimensionAccountName('مبنى النور', 'Al Noor Building', 'عقار')).toEqual({
      nameAr: 'مبنى النور',
      nameEn: 'Al Noor Building',
    });
  });
});
