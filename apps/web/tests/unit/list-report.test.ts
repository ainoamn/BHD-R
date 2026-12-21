import { describe, expect, it } from 'vitest';
import {
  listReportCleanCell,
  listReportColumnWeights,
  listReportPrintHtml,
  listReportSheet,
  listReportTone,
} from '@/lib/list-report';
import { renderPropertyPortfolioXlsx } from '@/lib/property-portfolio-report-xlsx';

describe('list-report', () => {
  it('colors occupancy and operational statuses', () => {
    expect(listReportTone('شاغر')).toBe('vacant');
    expect(listReportTone('مؤجر')).toBe('rented');
    expect(listReportTone('منتهي العقد')).toBe('ended');
    expect(listReportTone('متأخرة')).toBe('ended');
    expect(listReportTone('مدفوعة')).toBe('vacant');
    expect(listReportTone('ساري')).toBe('rented');
  });

  it('prints numbered zebra rows and colors only the status column', () => {
    const html = listReportPrintHtml({
      locale: 'ar',
      title: 'تقرير الفواتير',
      subtitle: 'القائمة الحالية',
      columns: ['الفاتورة', 'الحالة', 'المبلغ'],
      rows: [
        ['INV-1', 'مدفوعة', '120'],
        ['INV-2', 'متأخرة', '80'],
        ['شقة منتهية', 'شاغر', '—'],
      ],
      issuedAt: '2026-12-21T08:00:00.000Z',
      printedBy: 'أحمد الرواحي',
    });
    expect(html).toContain('>م</th>');
    expect(html).toContain('is-light');
    expect(html).toContain('is-dark');
    expect(html).toContain('tone-vacant');
    expect(html).toContain('tone-ended');
    expect(html).toContain('#15803d');
    expect(html).toContain('#dc2626');
    expect(html).toContain('td.keep');
    expect(html).not.toContain('overflow-wrap: anywhere');
    expect(html).not.toMatch(/tone-ended[^>]*>شقة منتهية/);
  });

  it('keeps Arabic money intact for reports', () => {
    const cleaned = listReportCleanCell('\u200f١٠٠٫٠٠٠ ر.ع.\u200f');
    expect(cleaned).toBe('١٠٠٫٠٠٠\u00a0ر.ع.');
    expect(cleaned.includes('\u200f')).toBe(false);
  });

  it('writes excel with letterhead and status colors', () => {
    const sheet = listReportSheet('ar', 'تقرير', ['المرجع', 'الحالة'], [
      ['A-1', 'مؤجر'],
      ['A-2', 'شاغر'],
    ]);
    const xml = new TextDecoder().decode(
      renderPropertyPortfolioXlsx({
        sheet,
        locale: 'ar',
        issuedAt: '2026-12-21T08:00:00.000Z',
        printedBy: 'أحمد الرواحي',
        plainRows: true,
      }),
    );
    expect(xml).toContain('FF15803D');
    expect(xml).toContain('FF1D4ED8');
    expect(xml).toContain('<cols>');
  });

  it('gives serial and date columns more width than the row number', () => {
    const weights = listReportColumnWeights(['م', 'العقد', 'المبنى', 'الوحدة', 'الحالة', 'البداية', 'الإيجار']);
    expect(weights[0]!).toBeLessThan(weights[1]!);
    expect(weights[1]!).toBeGreaterThan(weights[3]!);
    expect(weights.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 5);
  });
});
