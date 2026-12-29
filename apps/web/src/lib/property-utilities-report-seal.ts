import { createHash } from 'node:crypto';
import type { UtilityBoard, UtilityQuery } from '@/lib/property-utilities-shared';

function sortedQuery(query: UtilityQuery): Record<string, string> {
  const entries = Object.entries(query)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].trim().length > 0)
    .map(([key, value]) => [key, value.trim()] as [string, string])
    .sort(([left], [right]) => left.localeCompare(right));
  return Object.fromEntries(entries);
}

function summarySeal(summary: UtilityBoard['summary']) {
  return {
    accounts: summary.accounts,
    prepaid: summary.prepaid,
    postpaid: summary.postpaid,
    billedMinor: summary.billedMinor,
    paidMinor: summary.paidMinor,
    arrearsMinor: summary.arrearsMinor,
    currency: summary.currency,
  };
}

function contractSeal(contract: UtilityBoard['contract']) {
  if (!contract) return null;
  return {
    reference: contract.reference,
    tenantName: contract.tenantName,
    startsOn: contract.startsOn,
    endsOn: contract.endsOn,
    unitCode: contract.unitCode,
    buildingNumber: contract.buildingNumber,
  };
}

function boardSeal(board: UtilityBoard) {
  return {
    summary: summarySeal(board.summary),
    contract: contractSeal(board.contract),
    accounts: board.accounts.map((row) => ({
      id: row.id,
      propertyId: row.propertyId,
      unitId: row.unitId,
      buildingNumber: row.buildingNumber,
      propertyNameAr: row.propertyNameAr,
      propertyNameEn: row.propertyNameEn,
      unitCode: row.unitCode,
      serviceCode: row.serviceCode,
      accountNumber: row.accountNumber,
      meterNumber: row.meterNumber,
      billingMode: row.billingMode,
      billedMinor: row.billedMinor,
      paidMinor: row.paidMinor,
      arrearsMinor: row.arrearsMinor,
      lastPaidOn: row.lastPaidOn,
      currency: row.currency,
    })),
    bills: board.bills.map((row) => ({
      id: row.id,
      accountId: row.accountId,
      periodYear: row.periodYear,
      periodMonth: row.periodMonth,
      amountMinor: row.amountMinor,
      paidMinor: row.paidMinor,
      arrearsMinor: row.arrearsMinor,
      consumption: row.consumption,
    })),
    payments: board.payments.map((row) => ({
      id: row.id,
      billId: row.billId,
      paidOn: row.paidOn,
      amountMinor: row.amountMinor,
      method: row.method,
      reference: row.reference,
    })),
  };
}

/** Stable content key: same filtered board reuses the same sealed verification link. */
export function utilityReportContentKey(
  board: UtilityBoard,
  query: UtilityQuery,
  locale: 'ar' | 'en',
): string {
  return createHash('sha256')
    .update(JSON.stringify({ v: 2, locale, query: sortedQuery(query), board: boardSeal(board) }))
    .digest('hex');
}

/** Reports issued before content reuse included the issue time in the fingerprint. */
export function utilityReportFingerprintV1(board: UtilityBoard, issuedAt: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        v: 1,
        issuedAt,
        accounts: board.accounts.map((row) => row.id),
        bills: board.bills.map((row) => row.id),
        payments: board.payments.map((row) => row.id),
      }),
    )
    .digest('hex');
}

export function utilityReportFingerprintV2(contentKey: string, issuedAt: string): string {
  return createHash('sha256')
    .update(JSON.stringify({ v: 2, contentKey, issuedAt }))
    .digest('hex');
}

export function utilityReportQueryKey(query: UtilityQuery): string {
  return JSON.stringify(sortedQuery(query));
}
