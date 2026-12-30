import { describe, expect, it } from 'vitest';
import { utilityAccountIncomplete, utilityRemainingMinor, utilityStatementLines } from '@/lib/property-utilities-shared';
import type { UtilityStatement } from '@/lib/property-utilities-shared';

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

  it('builds a ledger with one row per bill and a running balance', () => {
    const statement = {
      bills: [
        {
          id: 'b1',
          accountId: 'a1',
          periodYear: 2026,
          periodMonth: 11,
          dueOn: '2026-11-30',
          amountMinor: '25000',
        },
        {
          id: 'b2',
          accountId: 'a1',
          periodYear: 2026,
          periodMonth: 12,
          dueOn: '2026-12-31',
          amountMinor: '20000',
        },
      ],
      payments: [],
    } as unknown as UtilityStatement;
    const lines = utilityStatementLines(statement);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.balanceMinor).toBe('25000');
    expect(lines[1]?.balanceMinor).toBe('45000');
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
