import { describe, expect, it } from 'vitest';
import { utilityAccountIncomplete, utilityRemainingMinor } from '@/lib/property-utilities-shared';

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

  it('adds unpaid bills into the remaining balance', () => {
    expect(utilityRemainingMinor('30000', '0')).toBe('30000');
    expect((BigInt(utilityRemainingMinor('30000', '0')) + BigInt(utilityRemainingMinor('20000', '0'))).toString()).toBe(
      '50000',
    );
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
