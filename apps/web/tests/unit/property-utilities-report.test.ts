import { describe, expect, it } from 'vitest';
import {
  maskUtilityAccount,
  maskUtilityBoard,
  utilityAccountSheet,
  utilityPdfRows,
  utilityWorkbookSheets,
} from '@/lib/property-utilities-report';
import {
  utilityReportContentKey,
  utilityReportFingerprintV1,
  utilityReportQueryKey,
} from '@/lib/property-utilities-report-seal';
import { renderPropertyPortfolioWorkbook } from '@/lib/property-portfolio-report-xlsx';
import type { UtilityBoard } from '@/lib/property-utilities-shared';

function board(): UtilityBoard {
  return {
    canWrite: true,
    catalog: { waterSewageCombined: true, enabled: ['internet'] },
    services: [],
    accounts: [
      {
        id: 'acc-1',
        propertyId: 'prop-1',
        unitId: null,
        buildingNumber: '42',
        propertyNameAr: 'مبنى الاختبار',
        propertyNameEn: 'Test building',
        unitCode: null,
        unitNameAr: null,
        unitNameEn: null,
        serviceCode: 'electricity',
        serviceAr: 'الكهرباء',
        serviceEn: 'Electricity',
        accountNumber: 'E-1001',
        meterNumber: 'M-9',
        provider: null,
        billingMode: 'postpaid',
        source: 'property',
        currency: 'OMR',
        billedMinor: '0',
        paidMinor: '0',
        arrearsMinor: '0',
        lastPaidOn: null,
        lastReading: null,
        meterPhotoAssetId: null,
        absent: false,
      },
    ],
    bills: [],
    payments: [],
    usage: [],
    summary: {
      accounts: 1,
      prepaid: 0,
      postpaid: 1,
      billedMinor: '0',
      paidMinor: '0',
      arrearsMinor: '0',
      currency: 'OMR',
    },
    contract: null,
  };
}

describe('property utilities report', () => {
  it('exports account rows when no bills have been entered', () => {
    const sheet = utilityAccountSheet(board(), 'ar');
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.rows[0]).toContain('E-1001');
    expect(sheet.rows[0]).toContain('مبنى الاختبار');
    expect(utilityWorkbookSheets(board(), 'ar')).toHaveLength(1);
  });

  it('writes an excel workbook that contains the account number', () => {
    const xml = new TextDecoder().decode(
      renderPropertyPortfolioWorkbook({
        sheets: utilityWorkbookSheets(board(), 'ar'),
        locale: 'ar',
        issuedAt: '2026-12-29T08:00:00.000Z',
        printedBy: 'مالك',
        plainRows: true,
      }),
    );
    expect(xml).toContain('E-1001');
    expect(xml).toContain('الحسابات');
    expect(xml).toContain('sheet1.xml');
  });

  it('masks account numbers on the public verification copy', () => {
    expect(maskUtilityAccount('E-1001')).toBe('••1001');
    expect(maskUtilityBoard(board()).accounts[0]?.accountNumber).toBe('••1001');
  });

  it('keeps a printable pdf row when the filtered list is empty', () => {
    const empty = utilityAccountSheet({ ...board(), accounts: [] }, 'ar');
    expect(utilityPdfRows(empty, 'ar')[0]?.[0]).toBe('لا توجد بيانات مطابقة.');
  });

  it('reuses the same content key while the filtered board is unchanged', () => {
    const first = utilityReportContentKey(board(), { service: 'electricity' }, 'ar');
    const second = utilityReportContentKey(board(), { service: 'electricity' }, 'ar');
    expect(first).toBe(second);
    expect(utilityReportQueryKey({ service: 'electricity', year: '2026' })).toBe(
      utilityReportQueryKey({ year: '2026', service: 'electricity' }),
    );
    expect(utilityReportContentKey(board(), { service: 'water' }, 'ar')).not.toBe(first);
  });

  it('keeps the content key stable after stored summary keys change order', () => {
    const original = board();
    const reordered = {
      ...original,
      summary: {
        currency: original.summary.currency,
        arrearsMinor: original.summary.arrearsMinor,
        paidMinor: original.summary.paidMinor,
        billedMinor: original.summary.billedMinor,
        postpaid: original.summary.postpaid,
        accounts: original.summary.accounts,
        prepaid: original.summary.prepaid,
      },
    };
    expect(utilityReportContentKey(reordered, { service: 'electricity' }, 'ar')).toBe(
      utilityReportContentKey(original, { service: 'electricity' }, 'ar'),
    );
  });

  it('still recognizes fingerprints issued before content reuse', () => {
    const issuedAt = '2026-12-29T08:00:00.000Z';
    expect(utilityReportFingerprintV1(board(), issuedAt)).toHaveLength(64);
    expect(utilityReportFingerprintV1(board(), issuedAt)).toBe(utilityReportFingerprintV1(board(), issuedAt));
    expect(utilityReportFingerprintV1(board(), '2026-12-29T09:00:00.000Z')).not.toBe(
      utilityReportFingerprintV1(board(), issuedAt),
    );
  });
});
