import { describe, expect, it } from 'vitest';
import { utilityAccountIncomplete } from '@/lib/property-utilities-shared';

describe('utility account completeness', () => {
  it('marks a metered service incomplete without an account or meter', () => {
    expect(
      utilityAccountIncomplete({ serviceCode: 'electricity', accountNumber: null, meterNumber: '4165' }),
    ).toBe(true);
    expect(
      utilityAccountIncomplete({ serviceCode: 'electricity', accountNumber: 'E-1', meterNumber: null }),
    ).toBe(true);
    expect(
      utilityAccountIncomplete({ serviceCode: 'electricity', accountNumber: 'E-1', meterNumber: '4165' }),
    ).toBe(false);
  });

  it('treats internet as complete once the account number is present', () => {
    expect(
      utilityAccountIncomplete({ serviceCode: 'internet', accountNumber: null, meterNumber: null }),
    ).toBe(true);
    expect(
      utilityAccountIncomplete({ serviceCode: 'internet', accountNumber: 'NET-1', meterNumber: null }),
    ).toBe(false);
  });
});
