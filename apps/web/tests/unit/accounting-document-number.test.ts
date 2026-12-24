import { describe, expect, it } from 'vitest';
import {
  extractDocumentNumber,
  journalDocumentNumber,
  normalizeDocumentNumber,
} from '@/lib/accounting-document-number';

describe('accounting document numbers', () => {
  it('normalizes a manual invoice, quote, or receipt number', () => {
    expect(normalizeDocumentNumber('  INV-2026-000003  ')).toBe('INV-2026-000003');
    expect(normalizeDocumentNumber('   ')).toBeNull();
    expect(normalizeDocumentNumber(12)).toBeNull();
  });

  it('recovers a known source number from the journal description', () => {
    expect(extractDocumentNumber('قبض إيجار INV-2026-000003')).toBe('INV-2026-000003');
    expect(extractDocumentNumber('استلام شيك SCH-F334099A-DEP-1')).toBe('SCH-F334099A-DEP-1');
    expect(extractDocumentNumber('عربون حجز محتجز RSV-ZT32WR95')).toBe('RSV-ZT32WR95');
    expect(extractDocumentNumber('قيد يدوي')).toBeNull();
  });

  it('prefers the stored manual number over the description', () => {
    expect(journalDocumentNumber('QT-88', 'قبض إيجار INV-2026-000003')).toBe('QT-88');
    expect(journalDocumentNumber(null, 'قبض إيجار INV-2026-000003')).toBe('INV-2026-000003');
  });
});
