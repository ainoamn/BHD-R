/** Client-safe helpers for official ops finance vouchers (letterhead print). */

export type OpsFinancePrintSection = 'invoices' | 'payments' | 'accounting' | 'expenses';

export function isOpsFinancePrintSection(value: string): value is OpsFinancePrintSection {
  return (
    value === 'invoices' ||
    value === 'payments' ||
    value === 'accounting' ||
    value === 'expenses'
  );
}

export function opsFinancePrintPath(
  locale: 'ar' | 'en',
  section: OpsFinancePrintSection,
  id: string,
): string {
  return `/${locale}/owner/ops/print?section=${encodeURIComponent(section)}&id=${encodeURIComponent(id)}`;
}

export function opsFinancePrintBackHref(section: OpsFinancePrintSection): string {
  return `/owner/${section}`;
}
