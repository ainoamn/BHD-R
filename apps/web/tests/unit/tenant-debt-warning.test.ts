import { describe, expect, it } from 'vitest';
import {
  invoiceDebtWarnings,
  mergeRequestDebtWarnings,
  utilityBillDebtWarnings,
} from '@/lib/tenant-debt-warning';
import {
  buildLeaseStatement,
  ledgerTermsOf,
  withAlignedScheduleCheques,
} from '@/lib/tenant-ledger';
import { statementDebtWarnings } from '@/lib/tenant-debt-warning';

describe('tenant request debt warnings', () => {
  it('flags an unpaid overdue rent invoice even when the cheque is still held', () => {
    const leaseId = 'f334099a-f872-437d-a07c-aa277e6f644c';
    const terms = withAlignedScheduleCheques(
      ledgerTermsOf({
        leaseTerms: {
          startsOn: '2026-11-12',
          paymentMethod: 'bank_transfer',
          totals: { grandTotalMinor: 120000 },
          schedule: [
            {
              dueOn: '2026-12-05',
              index: 1,
              periodFrom: '2026-11-12',
              totalMinor: 120000,
              chequeNumber: null,
            },
          ],
          vatCheques: [],
          depositItems: [],
        },
      })!,
      leaseId,
    );
    const statement = buildLeaseStatement({
      terms,
      contractAmountMinor: null,
      today: '2026-12-31',
      cheques: [
        {
          id: 'rent',
          chequeNumber: 'SCH-F334099A-RENT-1',
          bankName: null,
          amountMinor: '120000',
          dueOn: '2026-12-05',
          reviewStatus: 'in_hand',
        },
      ],
      invoices: [
        {
          id: 'inv1',
          number: 'INV-2026-000001',
          status: 'issued',
          issuedOn: '2026-11-12',
          dueOn: '2026-12-25',
          totalMinor: '120000',
          paidMinor: '0',
          billingPeriodStart: '2026-11-12',
        },
      ],
    });
    const warnings = mergeRequestDebtWarnings(
      statementDebtWarnings(statement, 'OMR'),
      invoiceDebtWarnings(
        [
          {
            number: 'INV-2026-000001',
            status: 'issued',
            dueOn: '2026-12-25',
            totalMinor: '120000',
            paidMinor: '0',
            currency: 'OMR',
          },
        ],
        '2026-12-31',
      ),
      [],
    );
    expect(warnings).toMatchObject([
      { category: 'rent', amountMinor: '120000', currency: 'OMR', overdue: true },
    ]);
    expect(warnings[0]?.lines?.[0]).toMatchObject({
      kind: 'invoice',
      invoiceNumber: 'INV-2026-000001',
      amountMinor: '120000',
    });
  });

  it('shows unpaid invoices and utility bills when the statement has no arrears', () => {
    const warnings = mergeRequestDebtWarnings(
      [],
      invoiceDebtWarnings(
        [
          {
            number: 'INV-2026-000001',
            status: 'issued',
            dueOn: '2026-12-25',
            totalMinor: '120000',
            paidMinor: '0',
            currency: 'OMR',
          },
        ],
        '2026-12-31',
      ),
      utilityBillDebtWarnings(
        [
          {
            serviceCode: 'electricity',
            dueOn: '2026-11-30',
            amountMinor: '25000',
            paidMinor: '0',
            currency: 'OMR',
            periodYear: 2026,
            periodMonth: 11,
            propertyId: 'property-1',
          },
        ],
        '2026-12-31',
      ),
    );
    expect(warnings).toMatchObject([
      { category: 'rent', amountMinor: '120000', currency: 'OMR', overdue: true },
      { category: 'electricity', amountMinor: '25000', currency: 'OMR', overdue: true },
    ]);
    expect(warnings[1]?.lines?.[0]).toMatchObject({
      kind: 'utility',
      periodYear: 2026,
      periodMonth: 11,
    });
  });
});
