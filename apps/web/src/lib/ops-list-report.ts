/** Turn an operations-console row into printable list-report cells. */

import {
  CONTRACT_STATE_LABELS,
  CONTRACT_TERM_LABELS,
  PROPERTY_USAGE_LABELS,
} from '@/lib/contract-list-facets';
import { formatMoney } from '@/lib/format';
import { listReportCleanCell } from '@/lib/list-report';
import { formatPropertyOpsStatus } from '@/lib/property-ops-status';
import { offeringChannelLabel, type PropertyOfferingChannel } from '@/lib/property-offering-channels';
import { domainStatusLabel } from '@/lib/ui-labels';
import { opsLocalizedCell, opsStatusLabel, opsValueLabel } from '@/lib/ops-localized-values';
import { leasingRowProperty, leasingRowUnit } from '@/lib/leasing-ops-table';

type DataRow = Record<string, unknown>;

export type OpsListReportColumn = {
  key: string;
  ar: string;
  en: string;
  format?: string;
  fallbackKeys?: string[];
};

type OptionRow = { id: string; name?: string; nameAr?: string; nameEn?: string; code?: string };

export type OpsListReportContext = {
  properties?: OptionRow[];
  units?: OptionRow[];
  parties?: OptionRow[];
  users?: OptionRow[];
  vendors?: OptionRow[];
  maintenanceTickets?: OptionRow[];
  leases?: OptionRow[];
};

const KIND_LABELS: Record<string, { ar: string; en: string }> = {
  unit: { ar: 'وحدة', en: 'Unit' },
  multi_unit: { ar: 'مبنى متعدد', en: 'Multi-unit' },
  single_unit: { ar: 'عقار واحد', en: 'Single unit' },
  stay_booking: { ar: 'إقامة يومية', en: 'Daily stay' },
  reservation: { ar: 'حجز إيجار', en: 'Lease reservation' },
  viewing: { ar: 'معاينة', en: 'Viewing' },
  hold: { ar: 'حجز مؤقت', en: 'Hold' },
  daily: { ar: 'يومي', en: 'Daily' },
  monthly: { ar: 'شهري', en: 'Monthly' },
  yearly: { ar: 'سنوي', en: 'Yearly' },
  sale: { ar: 'بيع', en: 'Sale' },
  payment: { ar: 'دفعة', en: 'Payment' },
  receipt: { ar: 'إيصال', en: 'Receipt' },
  cheque: { ar: 'شيك', en: 'Cheque' },
};

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return '';
}

function scalar(row: DataRow, column: OpsListReportColumn): unknown {
  const keys = [column.key, ...(column.fallbackKeys ?? [])];
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}

function optionLabel(option: OptionRow, locale: 'ar' | 'en'): string {
  return (
    (locale === 'ar' ? option.nameAr : option.nameEn) ||
    option.nameAr ||
    option.nameEn ||
    option.name ||
    option.code ||
    option.id.slice(0, 8)
  );
}

function moneyFromRecord(row: DataRow, key: string, locale: 'ar' | 'en'): string {
  const value = row[key];
  if (value === undefined || value === null || value === '') {
    if (Array.isArray(row.amounts)) {
      const rendered = row.amounts.flatMap((amount) => {
        if (!amount || typeof amount !== 'object') return [];
        const item = amount as DataRow;
        const currency = text(item.currency);
        const minor = text(item[key]);
        return currency && minor ? [formatMoney(minor, currency, locale)] : [];
      });
      if (rendered.length) return rendered.join(' · ');
    }
    return '—';
  }
  if (typeof row.currency !== 'string') return '—';
  return formatMoney(text(value), row.currency, locale);
}

export function opsListReportColumns(columns: OpsListReportColumn[], locale: 'ar' | 'en'): string[] {
  return columns.filter((column) => column.format !== 'thumb').map((column) => (locale === 'ar' ? column.ar : column.en));
}

export function opsListReportCell(
  row: DataRow,
  column: OpsListReportColumn,
  locale: 'ar' | 'en',
  context: OpsListReportContext,
  flow?: Array<{ value: string; ar: string; en: string }>,
): string {
  if (column.key === 'property') return leasingRowProperty(row, locale === 'ar') || '—';
  if (column.key === 'unit') return leasingRowUnit(row, locale === 'ar') || '—';
  const value = scalar(row, column);
  if (value === null) return '—';
  if (column.format === 'count') return Array.isArray(value) ? String(value.length) : text(value) || '—';
  if (column.format === 'money') {
    return listReportCleanCell(moneyFromRecord(row, column.key, locale)) || '—';
  }
  if (column.format === 'date') {
    const raw = text(value);
    const date = new Date(raw);
    if (Number.isNaN(date.valueOf())) return raw || '—';
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: /^\d{4}-\d{2}-\d{2}$/.test(raw) ? 'UTC' : 'Asia/Muscat',
    }).format(date);
  }
  if (column.format === 'term' || column.format === 'usage') {
    const key = text(value);
    const hit =
      column.format === 'term'
        ? CONTRACT_TERM_LABELS[key as keyof typeof CONTRACT_TERM_LABELS]
        : PROPERTY_USAGE_LABELS[key as keyof typeof PROPERTY_USAGE_LABELS];
    return hit ? (locale === 'ar' ? hit.ar : hit.en) : '—';
  }
  if (column.format === 'place') {
    const property =
      (locale === 'ar' ? text(row.propertyNameAr) : text(row.propertyNameEn)) ||
      text(row.propertyNameAr) ||
      text(row.propertyNameEn);
    const unitName =
      (locale === 'ar' ? text(row.unitNameAr) : text(row.unitNameEn)) || text(row.unitCode);
    return [property, unitName && unitName !== property ? unitName : ''].filter(Boolean).join(' · ') || '—';
  }
  if (column.format === 'contract_state') {
    const state = text(value) as keyof typeof CONTRACT_STATE_LABELS;
    const label = CONTRACT_STATE_LABELS[state];
    return label ? (locale === 'ar' ? label.ar : label.en) : domainStatusLabel(text(value), locale);
  }
  if (column.format === 'status') {
    const status = text(value);
    const lifecycleLabel =
      column.key === 'priority' && locale === 'ar'
        ? opsValueLabel(status, locale)
        : opsStatusLabel(status, locale, flow);
    return formatPropertyOpsStatus(status, text(row.occupancy) || null, locale, lifecycleLabel);
  }
  if (column.format === 'channels') {
    const channels = Array.isArray(row.channels) ? row.channels.map((item) => String(item)) : [];
    if (!channels.length) return '—';
    return channels.map((code) => offeringChannelLabel(code as PropertyOfferingChannel, locale)).join(' · ');
  }
  if (column.format === 'scopes') {
    const scopes = Array.isArray(row.scopes) ? row.scopes.map((item) => String(item)) : [];
    return scopes.length ? String(scopes.length) : '—';
  }
  const localized = opsLocalizedCell(column.key, column.format, value, locale);
  if (localized !== null) return localized;
  if (column.key === 'kind' || column.key === 'recordKind' || column.key === 'bookingPurpose' || column.format === 'kind') {
    const kind = text(value);
    const hit = KIND_LABELS[kind];
    if (hit) return locale === 'ar' ? hit.ar : hit.en;
    return domainStatusLabel(kind, locale);
  }
  if (typeof value === 'boolean') return value ? (locale === 'ar' ? 'نعم' : 'Yes') : locale === 'ar' ? 'لا' : 'No';
  if (column.key.endsWith('Id')) {
    const sources = [
      ...(context.properties ?? []),
      ...(context.units ?? []),
      ...(context.parties ?? []),
      ...(context.users ?? []),
      ...(context.vendors ?? []),
      ...(context.maintenanceTickets ?? []),
      ...(context.leases ?? []),
    ];
    const match = sources.find((option) => option.id === text(value));
    return match ? optionLabel(match, locale) : text(value).slice(0, 8) || '—';
  }
  if (typeof value === 'object') return Array.isArray(value) ? String(value.length) : '—';
  return text(value).replaceAll('_', ' ') || '—';
}

export function opsListReportRows(
  rows: DataRow[],
  columns: OpsListReportColumn[],
  locale: 'ar' | 'en',
  context: OpsListReportContext,
  flow?: Array<{ value: string; ar: string; en: string }>,
): string[][] {
  const visible = columns.filter((column) => column.format !== 'thumb');
  return rows.map((row) => visible.map((column) => opsListReportCell(row, column, locale, context, flow)));
}
