import { describe, expect, it } from 'vitest';
import {
  buildPropertyReportLines,
  filterPortfolioRows,
  propertyReportKpis,
  propertyReportPrintHtml,
  propertyReportSheet,
  PROPERTY_REPORT_TONE_COLORS,
  propertyReportTone,
  propertyReportVisualColumns,
  propertyReportVisualRows,
} from '@/lib/property-portfolio-report';
import { renderPropertyPortfolioXlsx } from '@/lib/property-portfolio-report-xlsx';
import { rulesPropertyReportIntent } from '@/lib/property-portfolio-report-intent';

const buildings = [
  {
    id: 'b1',
    nameAr: 'مبنى النور',
    serialNumber: 'P-1',
    location: 'مطرح',
    kind: 'multi_unit',
    status: 'active',
    occupancy: 'rented',
    ownerName: 'أحمد',
    units: 2,
    channels: ['rent'],
    childUnits: [
      { id: 'u1', nameAr: 'U-01', serialNumber: 'U-01', occupancy: 'rented', bedrooms: 2, bathrooms: 1 },
      { id: 'u2', nameAr: 'U-02', serialNumber: 'U-02', occupancy: 'vacant', bedrooms: 1, bathrooms: 1 },
    ],
  },
  {
    id: 'b2',
    nameAr: 'بيت السيب',
    serialNumber: 'P-2',
    location: 'السيب',
    kind: 'single_unit',
    status: 'active',
    occupancy: 'vacant',
    ownerName: 'سارة',
    units: 1,
    channels: ['rent'],
    childUnits: [],
  },
];

describe('property-portfolio-report', () => {
  it('filters by building, owner, and status', () => {
    expect(
      filterPortfolioRows(buildings, {
        scope: 'property',
        propertyId: 'b2',
        ownerName: '',
        lifecycle: '',
        occupancy: '',
        unitOccupancy: '',
      }).map((row) => row.id),
    ).toEqual(['b2']);
    expect(
      filterPortfolioRows(buildings, {
        scope: 'owner',
        propertyId: '',
        ownerName: 'أحمد',
        lifecycle: '',
        occupancy: '',
        unitOccupancy: '',
      }).map((row) => row.id),
    ).toEqual(['b1']);
    expect(
      filterPortfolioRows(buildings, {
        scope: 'status',
        propertyId: '',
        ownerName: '',
        lifecycle: 'active',
        occupancy: 'vacant',
        unitOccupancy: '',
      }).map((row) => row.id),
    ).toEqual(['b2']);
  });

  it('keeps only matching units when a building occupancy chip is set', () => {
    const selected = filterPortfolioRows(buildings, {
      scope: 'property',
      propertyId: 'b1',
      ownerName: '',
      lifecycle: '',
      occupancy: '',
      unitOccupancy: 'vacant',
    });
    const lines = buildPropertyReportLines(selected, 'ar', 'vacant');
    expect(lines.map((line) => line.name)).toEqual(['مبنى النور', 'U-02']);
    expect(propertyReportKpis(selected, 'vacant')).toEqual({
      buildings: 1,
      units: 1,
      rented: 0,
      vacant: 1,
      reserved: 0,
    });
  });

  it('includes unit activity rows under each building', () => {
    const lines = buildPropertyReportLines(buildings, 'ar');
    expect(lines).toHaveLength(4);
    expect(lines[0]?.level).toBe('building');
    expect(lines[1]?.level).toBe('unit');
    expect(lines[0]?.activity).toContain('مؤجر');
    const sheet = propertyReportSheet(lines, 'ar', 'تقرير');
    expect(sheet.columns[0]).toBe('م');
    expect(sheet.columns).toContain('النشاط');
    expect(sheet.rows[0]?.[0]).toBe('1');
    expect(sheet.rows[0]?.[3]).toBe('مبنى النور');
    expect(propertyReportVisualColumns('ar')).toHaveLength(8);
    expect(propertyReportVisualRows(lines)[0]?.[0]).toBe('1');
    expect(propertyReportVisualRows(lines)[0]?.[2]).toBe('مبنى النور');
    expect(propertyReportTone('نشط - شاغر')).toBe('vacant');
    expect(propertyReportTone('مؤجر 1')).toBe('rented');
    expect(propertyReportTone('مستأجر')).toBe('rented');
    expect(propertyReportTone('منتهي العقد')).toBe('ended');
    expect(PROPERTY_REPORT_TONE_COLORS.vacant).toBe('#15803d');
    expect(PROPERTY_REPORT_TONE_COLORS.rented).toBe('#1d4ed8');
    expect(PROPERTY_REPORT_TONE_COLORS.ended).toBe('#dc2626');
    expect(propertyReportKpis(buildings)).toEqual({
      buildings: 2,
      units: 3,
      rented: 1,
      vacant: 2,
      reserved: 0,
    });
  });

  it('prints letterhead with logo, date, and printer name', () => {
    const lines = buildPropertyReportLines(buildings, 'ar');
    const html = propertyReportPrintHtml({
      locale: 'ar',
      title: 'تقرير',
      subtitle: 'المحفظة كاملة',
      lines,
      issuedAt: '2026-12-21T08:00:00.000Z',
      printedBy: 'أحمد الرواحي',
      kpis: propertyReportKpis(buildings),
    });
    expect(html).toContain('/brand/bhd-official-symbol.svg');
    expect(html).toContain('أحمد الرواحي');
    expect(html).toContain('طُبع بواسطة');
    expect(html).toContain('تاريخ الإصدار');
    expect(html).toContain('>م</th>');
    expect(html).toContain('is-light');
    expect(html).toContain('is-dark');
    expect(html).toContain('tone-rented');
    expect(html).toContain('tone-vacant');
    expect(html).toContain('#15803d');
    expect(html).toContain('#1d4ed8');
    expect(html).not.toMatch(/tone-vacant[^>]*>مبنى النور/);
    expect(html).toContain('#dc2626');
  });

  it('colors excel rows with zebra fills and numbered lines', () => {
    const lines = buildPropertyReportLines(buildings, 'ar');
    const sheet = propertyReportSheet(lines, 'ar', 'تقرير');
    const bytes = renderPropertyPortfolioXlsx({
      sheet,
      locale: 'ar',
      issuedAt: '2026-12-21T08:00:00.000Z',
      printedBy: 'أحمد الرواحي',
      subtitle: 'المحفظة كاملة',
    });
    const xml = new TextDecoder().decode(bytes);
    expect(xml).toContain('FFF3FAF6');
    expect(xml).toContain('FFD5EADC');
    expect(xml).toContain('FF15803D');
    expect(xml).toContain('FF1D4ED8');
    expect(sheet.rows[1]?.[0]).toBe('2');
  });

  it('understands a vacant-units print request for a named building', () => {
    const intent = rulesPropertyReportIntent({
      locale: 'ar',
      prompt: 'اطبع الوحدات الشاغرة في مبنى النور',
      buildings,
    });
    expect(intent.scope).toBe('property');
    expect(intent.propertyId).toBe('b1');
    expect(intent.unitOccupancy).toBe('vacant');
    expect(intent.action).toBe('print');
  });
});
