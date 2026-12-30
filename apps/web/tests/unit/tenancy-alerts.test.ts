import { describe, expect, it } from 'vitest';
import {
  buildTenancyAlerts,
  EMPTY_TENANCY,
  invoiceOutstandingMinor,
  tenancyContractGroups,
  type TenancyContract,
  type TenancyInvoice,
  type TenancyLease,
  type TenancyReservation,
  type TenancyStay,
  type TenancyUtilityBill,
} from '@/lib/tenancy-shared';

const landlord = { organizationId: 'org-1', ar: 'المالك', en: 'Landlord' };

function reservation(patch: Partial<TenancyReservation>): TenancyReservation {
  return {
    id: 'r1',
    landlord,
    referenceCode: 'RSV-TEST',
    mode: 'rent',
    status: 'confirmed',
    expiresAt: '2026-12-02T00:00:00.000Z',
    awaitingPayment: false,
    awaitingSignature: false,
    depositMinor: '300000',
    currency: 'OMR',
    unitCode: 'S-01',
    unitAr: null,
    unitEn: null,
    ...patch,
  };
}

function contract(patch: Partial<TenancyContract>): TenancyContract {
  return {
    id: 'c1',
    landlord,
    reference: 'CTR-1',
    kind: 'initial',
    parentContractId: null,
    status: 'sent',
    tenantSigned: false,
    startsOn: '2026-11-01',
    endsOn: '2027-10-31',
    unitCode: 'A-01',
    unitAr: null,
    unitEn: null,
    amountMinor: '180000',
    currency: 'OMR',
    stayReference: null,
    stayType: null,
    checkInTime: null,
    checkOutTime: null,
    stayBookingStatus: null,
    createdAt: '2026-10-10T00:00:00.000Z',
    ...patch,
  };
}

function utilityBill(patch: Partial<TenancyUtilityBill>): TenancyUtilityBill {
  return {
    id: 'u1',
    landlord,
    serviceCode: 'electricity',
    serviceAr: 'كهرباء',
    serviceEn: 'Electricity',
    accountNumber: 'ACC-1',
    unitCode: 'A-01',
    unitAr: 'مبنى النور — شقة A-01',
    propertyNameAr: 'مبنى النور',
    periodYear: 2026,
    periodMonth: 10,
    dueOn: '2026-10-20',
    amountMinor: '25000',
    paidMinor: '0',
    currency: 'OMR',
    status: 'due',
    ...patch,
  };
}

function invoice(patch: Partial<TenancyInvoice>): TenancyInvoice {
  return {
    id: 'i1',
    landlord,
    number: 'INV-1',
    status: 'issued',
    issuedOn: '2026-10-01',
    dueOn: '2026-10-20',
    totalMinor: '180000',
    paidMinor: '30000',
    currency: 'OMR',
    ...patch,
  };
}

function lease(patch: Partial<TenancyLease>): TenancyLease {
  return {
    id: 'l1',
    contractId: 'c1',
    landlord,
    status: 'active',
    startsOn: '2026-01-01',
    endsOn: '2026-11-30',
    rentMinor: '180000',
    currency: 'OMR',
    unitCode: 'A-01',
    unitAr: null,
    unitEn: null,
    fromStay: false,
    renewalPendingContractId: null,
    renewalPendingEndsOn: null,
    ...patch,
  };
}

function stay(patch: Partial<TenancyStay>): TenancyStay {
  return {
    id: 's1',
    referenceCode: 'ST-1',
    status: 'confirmed',
    checkInOn: '2026-10-20',
    checkOutOn: '2026-10-22',
    stayType: null,
    totalMinor: '40000',
    currency: 'OMR',
    titleAr: null,
    titleEn: null,
    canRequestDepositRefund: false,
    ...patch,
  };
}

const today = '2026-10-12';

describe('tenancy alerts', () => {
  it('asks the tenant to sign only contracts still waiting on them', () => {
    const alerts = buildTenancyAlerts(
      {
        ...EMPTY_TENANCY,
        contracts: [
          contract({ id: 'a' }),
          contract({ id: 'b', status: 'partially_signed', tenantSigned: true }),
          contract({ id: 'c', status: 'signed' }),
        ],
      },
      today,
    );
    expect(alerts.map((alert) => [alert.kind, alert.id])).toEqual([['contract_sign', 'a']]);
    expect(alerts[0]?.href).toBe('/tenant/contracts/a');
  });

  it('flags overdue invoices first and ignores invoices due later than two weeks', () => {
    const alerts = buildTenancyAlerts(
      {
        ...EMPTY_TENANCY,
        invoices: [
          invoice({ id: 'soon', dueOn: '2026-10-20' }),
          invoice({ id: 'late', dueOn: '2026-10-05' }),
          invoice({ id: 'far', dueOn: '2026-12-01' }),
          invoice({ id: 'paid', status: 'paid', dueOn: '2026-10-01' }),
        ],
        contracts: [contract({ id: 'sign' })],
      },
      today,
    );
    expect(alerts.map((alert) => `${alert.kind}:${alert.id}`)).toEqual([
      'invoice_overdue:late',
      'contract_sign:sign',
      'invoice_due:soon',
    ]);
    expect(alerts[0]?.amountMinor).toBe('150000');
  });

  it('keeps utility bills on their own page and flags overdue ones', () => {
    const alerts = buildTenancyAlerts(
      {
        ...EMPTY_TENANCY,
        utilityBills: [
          utilityBill({ id: 'late', dueOn: '2026-10-05', status: 'overdue' }),
          utilityBill({ id: 'soon', dueOn: '2026-10-20' }),
          utilityBill({ id: 'paid', status: 'paid', paidMinor: '25000', dueOn: '2026-10-01' }),
        ],
      },
      today,
    );
    expect(alerts.map((alert) => `${alert.kind}:${alert.id}`)).toEqual([
      'utility_overdue:late',
      'utility_due:soon',
    ]);
    expect(alerts.every((alert) => alert.href === '/tenant/utilities')).toBe(true);
  });

  it('warns about leases ending soon but not stay leases', () => {
    const alerts = buildTenancyAlerts(
      {
        ...EMPTY_TENANCY,
        leases: [
          lease({ id: 'ending' }),
          lease({ id: 'stay', fromStay: true, endsOn: '2026-10-14' }),
          lease({ id: 'later', endsOn: '2027-06-30' }),
          lease({
            id: 'already-renewed',
            endsOn: '2026-10-20',
            renewalPendingContractId: 'renew-1',
            renewalPendingEndsOn: '2027-10-20',
          }),
        ],
      },
      today,
    );
    expect(alerts.map((alert) => alert.id)).toEqual(['already-renewed', 'ending']);
    expect(alerts[0]?.action).toBe(false);
    expect(alerts[0]?.href).toBe('/tenant/contracts?focus=renewal&renewal=renew-1');
    expect(alerts[1]?.action).toBe(true);
    expect(alerts[1]?.href).toBe('/tenant/contracts?focus=renewal');
  });

  it('points ending-soon continue at an open renewal addendum when present', () => {
    const alerts = buildTenancyAlerts(
      {
        ...EMPTY_TENANCY,
        leases: [lease({ id: 'ending', contractId: 'parent' })],
        contracts: [
          contract({
            id: 'renew-open',
            kind: 'renewal',
            parentContractId: 'parent',
            status: 'sent',
            reference: 'CTR-1-02',
          }),
        ],
      },
      today,
    );
    expect(alerts.map((alert) => alert.kind)).toEqual(['contract_sign', 'lease_expiring']);
    expect(alerts.find((alert) => alert.kind === 'lease_expiring')?.href).toBe(
      '/tenant/contracts?focus=renewal&renewal=renew-open',
    );
  });

  it('turns stay states into actions with the guest booking link', () => {
    const alerts = buildTenancyAlerts(
      {
        ...EMPTY_TENANCY,
        stays: [
          stay({ id: 'pay', referenceCode: 'ST-PAY', status: 'payment_pending' }),
          stay({ id: 'refund', status: 'checked_out', canRequestDepositRefund: true }),
          stay({ id: 'ok' }),
        ],
      },
      today,
    );
    expect(alerts.map((alert) => alert.kind)).toEqual(['stay_payment', 'stay_refund']);
    expect(alerts[0]?.href).toBe('/guest/stays/pay?ref=ST-PAY');
  });

  it('asks for documents and signature before telling the tenant the owner prepares the contract', () => {
    const unsigned = buildTenancyAlerts(
      {
        ...EMPTY_TENANCY,
        reservations: [reservation({ id: 'unsigned', awaitingSignature: true })],
      },
      today,
    );
    expect(unsigned.map((alert) => alert.kind)).toEqual(['reservation_sign']);
    expect(unsigned[0]?.action).toBe(true);
    expect(unsigned[0]?.href).toBe('/book/sign?ref=RSV-TEST');

    const signed = buildTenancyAlerts(
      {
        ...EMPTY_TENANCY,
        reservations: [reservation({ id: 'signed', awaitingSignature: false })],
      },
      today,
    );
    expect(signed.map((alert) => alert.kind)).toEqual(['reservation_review']);
    expect(signed[0]?.action).toBe(false);
    expect(signed[0]?.href).toBe('/book/confirmed?ref=RSV-TEST');
  });

  it('never reports a negative outstanding amount', () => {
    expect(invoiceOutstandingMinor(invoice({ paidMinor: '200000' }))).toBe('0');
  });

  it('groups amendments under the original contract', () => {
    const root = contract({ id: 'root', reference: 'CTR-1', kind: 'initial' });
    const addendum = contract({
      id: 'add',
      reference: 'CTR-2',
      kind: 'amendment',
      parentContractId: 'root',
      createdAt: '2026-10-11T00:00:00.000Z',
    });
    const groups = tenancyContractGroups([addendum, root]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.root.id).toBe('root');
    expect(groups[0]?.attachments.map((row) => row.id)).toEqual(['add']);
  });
});
