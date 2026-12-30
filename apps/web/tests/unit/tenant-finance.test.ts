import { describe, expect, it } from 'vitest';
import { EMPTY_TENANCY, type TenancyInvoice, type TenancyUtilityBill } from '@/lib/tenancy-shared';
import {
  isoDay,
  tenantContractStats,
  tenantRentFinance,
  tenantUtilityFinance,
} from '@/lib/tenant-finance';

const landlord = { organizationId: 'org-1', ar: 'المالك', en: 'Landlord' };

function invoice(patch: Partial<TenancyInvoice>): TenancyInvoice {
  return {
    id: 'i1',
    landlord,
    number: 'INV-1',
    status: 'issued',
    issuedOn: '2026-12-01',
    dueOn: '2026-12-10',
    totalMinor: '130000',
    paidMinor: '0',
    currency: 'OMR',
    ...patch,
  };
}

function bill(patch: Partial<TenancyUtilityBill>): TenancyUtilityBill {
  return {
    id: 'u1',
    landlord,
    serviceCode: 'electricity',
    serviceAr: 'كهرباء',
    serviceEn: 'Electricity',
    accountNumber: 'A-1',
    unitCode: 'A-01',
    periodYear: 2026,
    periodMonth: 11,
    dueOn: '2026-11-30',
    amountMinor: '35000',
    paidMinor: '10000',
    currency: 'OMR',
    status: 'due',
    ...patch,
  };
}

describe('tenant finance', () => {
  it('normalizes Date strings before comparing due days', () => {
    expect(isoDay('Tue Dec 01 2026 00:00:00 GMT+0400')).toBe('2026-12-01');
    expect(isoDay('2026-12-01T00:00:00.000Z')).toBe('2026-12-01');
  });

  it('counts issued rent invoices past due as overdue', () => {
    const stats = tenantRentFinance(
      { ...EMPTY_TENANCY, invoices: [invoice({ dueOn: 'Tue Dec 10 2026 00:00:00 GMT+0400' })] },
      'en',
      '2026-12-30',
    );
    expect(stats.hasOverdue).toBe(true);
    expect(stats.overdueTotal).toBe(130000n);
    expect(stats.remainingTotal).toBe(130000n);
  });

  it('counts utility remainders past due as overdue even if status is still due', () => {
    const stats = tenantUtilityFinance(
      { ...EMPTY_TENANCY, utilityBills: [bill({ status: 'due' })] },
      'en',
      '2026-12-30',
    );
    expect(stats.overdueTotal).toBe(25000n);
    expect(stats.remainingTotal).toBe(25000n);
  });

  it('counts active, expired, and renewal leases', () => {
    const stats = tenantContractStats(
      {
        ...EMPTY_TENANCY,
        leases: [
          {
            id: 'live',
            contractId: 'c1',
            landlord,
            status: 'active',
            startsOn: '2026-01-01',
            endsOn: '2027-10-31',
            rentMinor: '100000',
            currency: 'OMR',
            unitCode: 'A-01',
            unitAr: null,
            unitEn: null,
            fromStay: false,
            renewalPendingContractId: null,
            renewalPendingEndsOn: null,
          },
          {
            id: 'old',
            contractId: 'c2',
            landlord,
            status: 'ended',
            startsOn: '2025-01-01',
            endsOn: '2025-12-31',
            rentMinor: '100000',
            currency: 'OMR',
            unitCode: 'A-02',
            unitAr: null,
            unitEn: null,
            fromStay: false,
            renewalPendingContractId: null,
            renewalPendingEndsOn: null,
          },
        ],
      },
      'en',
      '2026-12-30',
    );
    expect(stats.active).toBe(1);
    expect(stats.expired).toBe(1);
  });
});
