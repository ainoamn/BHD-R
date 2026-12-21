/** Client-safe mapping and sheets for the owner property portfolio report. */

import {
  offeringChannelLabel,
  type PropertyOfferingChannel,
} from '@/lib/property-offering-channels';
import {
  formatPropertyOpsStatus,
  occupancyLabel,
  type PropertyOpsOccupancy,
} from '@/lib/property-ops-status';
import type { LeasingReportSheet } from '@/lib/leasing-report-files';

export type PropertyReportScope = 'all' | 'property' | 'owner' | 'status';

export type PropertyReportFilters = {
  scope: PropertyReportScope;
  propertyId: string;
  ownerName: string;
  lifecycle: string;
  occupancy: string;
};

export type PropertyReportLine = {
  level: 'building' | 'unit';
  serial: string;
  name: string;
  location: string;
  kind: string;
  offering: string;
  owner: string;
  units: string;
  status: string;
  activity: string;
  detail: string;
};

export type PropertyReportSourceRow = Record<string, unknown>;

const LIFECYCLE_LABELS: Record<string, { ar: string; en: string }> = {
  draft: { ar: 'مسودة', en: 'Draft' },
  active: { ar: 'نشط', en: 'Active' },
  inactive: { ar: 'متوقف', en: 'Inactive' },
  archived: { ar: 'مؤرشف', en: 'Archived' },
};

const KIND_LABELS: Record<string, { ar: string; en: string }> = {
  unit: { ar: 'وحدة', en: 'Unit' },
  multi_unit: { ar: 'مبنى متعدد', en: 'Multi-unit' },
  single_unit: { ar: 'عقار واحد', en: 'Single unit' },
};

const OCCUPANCY_CODES: PropertyOpsOccupancy[] = [
  'rented',
  'reserved',
  'vacant',
  'contract_ended',
  'sold',
];

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function asOccupancy(value: unknown): PropertyOpsOccupancy | null {
  const code = text(value);
  return OCCUPANCY_CODES.includes(code as PropertyOpsOccupancy)
    ? (code as PropertyOpsOccupancy)
    : null;
}

function localeOf(locale: string): 'ar' | 'en' {
  return locale === 'ar' ? 'ar' : 'en';
}

function lifecycleLabel(status: string, locale: 'ar' | 'en'): string {
  const hit = LIFECYCLE_LABELS[status];
  if (!hit) return status || '—';
  return locale === 'ar' ? hit.ar : hit.en;
}

function kindLabel(kind: string, locale: 'ar' | 'en'): string {
  const hit = KIND_LABELS[kind];
  if (!hit) return kind || '—';
  return locale === 'ar' ? hit.ar : hit.en;
}

function offeringLabel(channels: unknown, locale: 'ar' | 'en'): string {
  if (!Array.isArray(channels) || !channels.length) return '—';
  return channels
    .map((item) => offeringChannelLabel(String(item) as PropertyOfferingChannel, locale))
    .join(' · ');
}

function childUnitsOf(row: PropertyReportSourceRow): PropertyReportSourceRow[] {
  return Array.isArray(row.childUnits)
    ? (row.childUnits as PropertyReportSourceRow[])
    : [];
}

function occupancyBreakdown(row: PropertyReportSourceRow, locale: 'ar' | 'en'): string {
  const children = childUnitsOf(row);
  const values = children.length
    ? children.map((unit) => asOccupancy(unit.occupancy) ?? 'vacant')
    : [asOccupancy(row.occupancy) ?? 'vacant'];
  const counts: Partial<Record<PropertyOpsOccupancy, number>> = {};
  for (const code of values) counts[code] = (counts[code] ?? 0) + 1;
  const parts = OCCUPANCY_CODES.filter((code) => (counts[code] ?? 0) > 0).map((code) => {
    const n = counts[code] ?? 0;
    return `${occupancyLabel(code, locale)} ${n}`;
  });
  return parts.join(' · ') || occupancyLabel('vacant', locale);
}

export function propertyDisplayName(row: PropertyReportSourceRow, locale: string): string {
  const loc = localeOf(locale);
  return (
    (loc === 'ar' ? text(row.nameAr) : text(row.nameEn)) ||
    text(row.nameAr) ||
    text(row.nameEn) ||
    text(row.name) ||
    '—'
  );
}

export function propertyOwnerName(row: PropertyReportSourceRow): string {
  return text(row.ownerName) || text(row.owner) || '—';
}

export function isBuildingRow(row: PropertyReportSourceRow): boolean {
  return !text(row.parentPropertyId) && text(row.rowKind) !== 'unit' && text(row.kind) !== 'unit';
}

export function uniqueOwners(rows: PropertyReportSourceRow[]): string[] {
  const names = new Set<string>();
  for (const row of rows) {
    if (!isBuildingRow(row)) continue;
    const name = propertyOwnerName(row);
    if (name && name !== '—') names.add(name);
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'ar'));
}

export function filterPortfolioRows(
  rows: PropertyReportSourceRow[],
  filters: PropertyReportFilters,
): PropertyReportSourceRow[] {
  return rows.filter((row) => {
    if (!isBuildingRow(row)) return false;
    if (filters.scope === 'property' && filters.propertyId) {
      return text(row.id) === filters.propertyId;
    }
    if (filters.scope === 'owner' && filters.ownerName) {
      return propertyOwnerName(row) === filters.ownerName;
    }
    if (filters.scope === 'status') {
      if (filters.lifecycle && text(row.status) !== filters.lifecycle) return false;
      if (filters.occupancy && text(row.occupancy) !== filters.occupancy) return false;
    }
    return true;
  });
}

function buildingLine(row: PropertyReportSourceRow, locale: 'ar' | 'en'): PropertyReportLine {
  const status = text(row.status);
  const occupancy = text(row.occupancy);
  const life = lifecycleLabel(status, locale);
  return {
    level: 'building',
    serial: text(row.serialNumber) || '—',
    name: propertyDisplayName(row, locale),
    location: text(row.location) || [text(row.city), text(row.governorate)].filter(Boolean).join(' · ') || '—',
    kind: kindLabel(text(row.kind), locale),
    offering: offeringLabel(row.channels, locale),
    owner: propertyOwnerName(row),
    units: String(row.units ?? childUnitsOf(row).length ?? 0),
    status: formatPropertyOpsStatus(status, occupancy, locale, life),
    activity: occupancyBreakdown(row, locale),
    detail:
      locale === 'ar'
        ? `${kindLabel(text(row.kind), locale)} · ${offeringLabel(row.channels, locale)}`
        : `${kindLabel(text(row.kind), locale)} · ${offeringLabel(row.channels, locale)}`,
  };
}

function unitLine(
  unit: PropertyReportSourceRow,
  parent: PropertyReportSourceRow,
  locale: 'ar' | 'en',
): PropertyReportLine {
  const occupancy = asOccupancy(unit.occupancy);
  const beds = text(unit.bedrooms);
  const baths = text(unit.bathrooms);
  const extras = [
    beds ? (locale === 'ar' ? `${beds} غرف` : `${beds} bed`) : '',
    baths ? (locale === 'ar' ? `${baths} حمّام` : `${baths} bath`) : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    level: 'unit',
    serial: text(unit.serialNumber) || text(unit.code) || '—',
    name: propertyDisplayName(unit, locale),
    location: text(unit.location) || text(parent.location) || '—',
    kind: kindLabel('unit', locale),
    offering: offeringLabel(unit.channels ?? parent.channels, locale),
    owner: propertyOwnerName(parent),
    units: '—',
    status: occupancy ? occupancyLabel(occupancy, locale) : lifecycleLabel(text(unit.status), locale),
    activity: occupancy ? occupancyLabel(occupancy, locale) : '—',
    detail: extras || '—',
  };
}

/** Buildings plus their unit activity rows for a complete portfolio printout. */
export function buildPropertyReportLines(
  buildings: PropertyReportSourceRow[],
  locale: string,
): PropertyReportLine[] {
  const loc = localeOf(locale);
  const lines: PropertyReportLine[] = [];
  for (const building of buildings) {
    lines.push(buildingLine(building, loc));
    for (const unit of childUnitsOf(building)) {
      lines.push(unitLine(unit, building, loc));
    }
  }
  return lines;
}

export function propertyReportColumns(locale: string): string[] {
  return localeOf(locale) === 'ar'
    ? [
        'المستوى',
        'الرقم',
        'المبنى / الوحدة',
        'الموقع',
        'النوع',
        'العرض',
        'المالك',
        'الوحدات',
        'الحالة',
        'النشاط',
        'التفاصيل',
      ]
    : [
        'Level',
        'No.',
        'Building / unit',
        'Location',
        'Kind',
        'Offering',
        'Owner',
        'Units',
        'Status',
        'Activity',
        'Details',
      ];
}

export function propertyReportSheet(
  lines: PropertyReportLine[],
  locale: string,
  title: string,
): LeasingReportSheet {
  const ar = localeOf(locale) === 'ar';
  return {
    title,
    columns: propertyReportColumns(locale),
    rows: lines.map((line) => [
      line.level === 'building' ? (ar ? 'مبنى' : 'Building') : ar ? 'وحدة' : 'Unit',
      line.serial,
      line.name,
      line.location,
      line.kind,
      line.offering,
      line.owner,
      line.units,
      line.status,
      line.activity,
      line.detail,
    ]),
  };
}

export function defaultPropertyReportTitle(locale: string, offeringLabelText: string): string {
  return localeOf(locale) === 'ar'
    ? `تقرير المحفظة العقارية — ${offeringLabelText}`
    : `Property portfolio report — ${offeringLabelText}`;
}

function escapeHtml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => {
    const map: Record<string, string> = {
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[character] ?? character;
  });
}

export function propertyReportPrintHtml(input: {
  locale: string;
  title: string;
  subtitle: string;
  lines: PropertyReportLine[];
}): string {
  const ar = localeOf(input.locale) === 'ar';
  const columns = propertyReportColumns(input.locale);
  const issued = new Date().toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const body = input.lines
    .map((line) => {
      const cells = [
        line.level === 'building' ? (ar ? 'مبنى' : 'Building') : ar ? 'وحدة' : 'Unit',
        line.serial,
        line.name,
        line.location,
        line.kind,
        line.offering,
        line.owner,
        line.units,
        line.status,
        line.activity,
        line.detail,
      ];
      const cls = line.level === 'unit' ? 'is-unit' : 'is-building';
      return `<tr class="${cls}">${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`;
    })
    .join('');
  return `<!doctype html>
<html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}">
<head>
  <meta charset="utf-8"/>
  <title>${escapeHtml(input.title)}</title>
  <style>
    body { font-family: "Segoe UI", Tahoma, sans-serif; color: #12201a; margin: 24px; }
    h1 { margin: 0 0 4px; font-size: 22px; }
    p { margin: 0 0 16px; color: #4b5d55; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { background: #07543e; color: #fff; padding: 8px 6px; text-align: start; }
    td { border-bottom: 1px solid #d5e0da; padding: 7px 6px; vertical-align: top; }
    tr.is-unit td { background: #f4faf6; color: #33443c; }
    .meta { font-size: 12px; margin-bottom: 12px; }
    @media print { body { margin: 12px; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(input.title)}</h1>
  <p>${escapeHtml(input.subtitle)}</p>
  <p class="meta">${ar ? 'تاريخ الإصدار' : 'Issued'}: ${escapeHtml(issued)} · ${input.lines.length} ${ar ? 'سطراً' : 'rows'}</p>
  <table>
    <thead><tr>${columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead>
    <tbody>${body || `<tr><td colspan="${columns.length}">${ar ? 'لا توجد سجلات.' : 'No records.'}</td></tr>`}</tbody>
  </table>
</body>
</html>`;
}
