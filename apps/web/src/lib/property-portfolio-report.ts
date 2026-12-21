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
  unitOccupancy: string;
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

export type PropertyReportKpis = {
  buildings: number;
  units: number;
  rented: number;
  vacant: number;
  reserved: number;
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

export function unitOccupancyCode(row: PropertyReportSourceRow): PropertyOpsOccupancy {
  return asOccupancy(row.occupancy) ?? 'vacant';
}

export function buildingHasUnitOccupancy(
  row: PropertyReportSourceRow,
  occupancy: string,
): boolean {
  if (!occupancy) return true;
  const children = childUnitsOf(row);
  if (!children.length) return unitOccupancyCode(row) === occupancy;
  return children.some((unit) => unitOccupancyCode(unit) === occupancy);
}

function matchingChildUnits(
  row: PropertyReportSourceRow,
  unitOccupancy: string,
): PropertyReportSourceRow[] {
  const children = childUnitsOf(row);
  if (!unitOccupancy) return children;
  return children.filter((unit) => unitOccupancyCode(unit) === unitOccupancy);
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
    if (filters.unitOccupancy && !buildingHasUnitOccupancy(row, filters.unitOccupancy)) {
      return false;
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
  unitOccupancy = '',
): PropertyReportLine[] {
  const loc = localeOf(locale);
  const lines: PropertyReportLine[] = [];
  for (const building of buildings) {
    const units = matchingChildUnits(building, unitOccupancy);
    if (unitOccupancy && childUnitsOf(building).length && !units.length) continue;
    lines.push(buildingLine(building, loc));
    for (const unit of units) {
      lines.push(unitLine(unit, building, loc));
    }
  }
  return lines;
}

export function propertyReportKpis(
  buildings: PropertyReportSourceRow[],
  unitOccupancy = '',
): PropertyReportKpis {
  let units = 0;
  let rented = 0;
  let vacant = 0;
  let reserved = 0;
  let keptBuildings = 0;
  for (const building of buildings) {
    const children = childUnitsOf(building);
    const codes = children.length
      ? matchingChildUnits(building, unitOccupancy).map((unit) => unitOccupancyCode(unit))
      : [unitOccupancyCode(building)].filter((code) => !unitOccupancy || code === unitOccupancy);
    if (!codes.length) continue;
    keptBuildings += 1;
    units += codes.length;
    for (const code of codes) {
      if (code === 'rented') rented += 1;
      else if (code === 'reserved') reserved += 1;
      else if (code === 'vacant') vacant += 1;
    }
  }
  return { buildings: keptBuildings, units, rented, vacant, reserved };
}

export function propertyReportColumns(locale: string): string[] {
  return localeOf(locale) === 'ar'
    ? [
        'م',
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
        '#',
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

export type PropertyReportTone =
  | 'rented'
  | 'vacant'
  | 'reserved'
  | 'ended'
  | 'sold'
  | 'active'
  | 'draft'
  | 'inactive'
  | 'archived';

export const PROPERTY_REPORT_TONE_COLORS: Record<PropertyReportTone, string> = {
  rented: '#1d4ed8',
  vacant: '#15803d',
  reserved: '#c2410c',
  ended: '#dc2626',
  sold: '#6d28d9',
  active: '#07543e',
  draft: '#5b6b64',
  inactive: '#9a3412',
  archived: '#6a7771',
};

export function propertyReportTone(value: string): PropertyReportTone | null {
  const textValue = value.toLowerCase();
  if (/مؤجر|مستأجر|مستاجر|rented|leased|tenant/.test(textValue)) return 'rented';
  if (/شاغر|vacant/.test(textValue)) return 'vacant';
  if (/محجوز|reserved/.test(textValue)) return 'reserved';
  if (/منته|ended|expired/.test(textValue)) return 'ended';
  if (/مباع|sold/.test(textValue)) return 'sold';
  if (/نشط|active/.test(textValue)) return 'active';
  if (/مسودة|draft/.test(textValue)) return 'draft';
  if (/متوقف|inactive/.test(textValue)) return 'inactive';
  if (/مؤرشف|archived/.test(textValue)) return 'archived';
  return null;
}

export function propertyReportDataColor(value: string): string | null {
  const tone = propertyReportTone(value);
  return tone ? PROPERTY_REPORT_TONE_COLORS[tone] : null;
}

export function propertyReportZebra(index: number): 'light' | 'dark' {
  return index % 2 === 0 ? 'light' : 'dark';
}

/** Readable columns for print and PDF — building vs unit is shown by row style. */
export function propertyReportVisualColumns(locale: string): string[] {
  return localeOf(locale) === 'ar'
    ? ['م', 'الرقم', 'المبنى / الوحدة', 'الموقع', 'المالك', 'الحالة', 'النشاط', 'التفاصيل']
    : ['#', 'No.', 'Building / unit', 'Location', 'Owner', 'Status', 'Activity', 'Details'];
}

export function propertyReportVisualRows(lines: PropertyReportLine[]): string[][] {
  return lines.map((line, index) => [
    String(index + 1),
    line.serial,
    line.name,
    line.location,
    line.owner,
    line.status,
    line.activity,
    line.detail,
  ]);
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
    rows: lines.map((line, index) => [
      String(index + 1),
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

export function propertyReportStamp(iso: string, locale: string): string {
  return new Date(iso).toLocaleString(localeOf(locale) === 'ar' ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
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
  issuedAt?: string;
  printedBy?: string;
  kpis?: PropertyReportKpis;
  orientation?: 'portrait' | 'landscape';
}): string {
  const ar = localeOf(input.locale) === 'ar';
  const columns = propertyReportVisualColumns(input.locale);
  const issued = propertyReportStamp(input.issuedAt || new Date().toISOString(), input.locale);
  const printedBy = (input.printedBy || '').trim() || (ar ? 'مستخدم المنصة' : 'Platform user');
  const kpis = input.kpis;
  const landscape = input.orientation !== 'portrait';
  const body = input.lines
    .map((line, index) => {
      const cells = [
        String(index + 1),
        line.serial,
        `${line.level === 'unit' ? (ar ? '↳ ' : '↳ ') : ''}${line.name}`,
        line.location,
        line.owner,
        line.status,
        line.activity,
        line.detail,
      ];
      const cls = `${line.level === 'unit' ? 'is-unit' : 'is-building'} is-${propertyReportZebra(index)}`;
      return `<tr class="${cls}">${cells
        .map((cell, column) => {
          const tone = column === 5 || column === 6 ? propertyReportTone(cell) : null;
          return `<td${tone ? ` class="tone-${tone}"` : ''}>${escapeHtml(cell)}</td>`;
        })
        .join('')}</tr>`;
    })
    .join('');
  const kpiHtml = kpis
    ? `<div class="kpis">
        <div><span>${ar ? 'المباني' : 'Buildings'}</span><strong>${kpis.buildings}</strong></div>
        <div><span>${ar ? 'الوحدات' : 'Units'}</span><strong>${kpis.units}</strong></div>
        <div><span>${ar ? 'مؤجر' : 'Rented'}</span><strong class="kpi-rented">${kpis.rented}</strong></div>
        <div><span>${ar ? 'شاغر' : 'Vacant'}</span><strong class="kpi-vacant">${kpis.vacant}</strong></div>
      </div>`
    : '';
  return `<!doctype html>
<html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}">
<head>
  <meta charset="utf-8"/>
  <title>${escapeHtml(input.title)}</title>
  <style>
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: "Segoe UI", Tahoma, sans-serif; color: #12201a; margin: 0; background: #fff; }
    .sheet { padding: 8px 4px 16px; }
    .brandbar { height: 6px; background: #07543e; margin: 0 0 14px; }
    header.letterhead { display: grid; grid-template-columns: minmax(0, 1fr) 240px; gap: 18px; align-items: start; padding-bottom: 12px; border-bottom: 1px solid #d5e0da; }
    .brand { display: flex; gap: 12px; align-items: center; min-width: 0; }
    .brand img { width: 118px; height: 38px; object-fit: contain; flex: 0 0 auto; }
    .brand > div { min-width: 0; }
    .kicker { margin: 0; color: #0b7a74; font-size: 11px; font-weight: 700; letter-spacing: .04em; }
    h1 { margin: 4px 0 0; font-size: 22px; line-height: 1.25; }
    .subtitle { margin: 4px 0 0; color: #4b5d55; font-size: 13px; }
    .meta { background: #f4faf6; border: 1px solid #d5e0da; border-radius: 10px; padding: 10px 12px; font-size: 12px; }
    .table-wrap { overflow-x: auto; }
    .meta p { margin: 0 0 4px; color: #33443c; }
    .meta p:last-child { margin: 0; }
    .meta strong { color: #12201a; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0; }
    .kpis div { background: #f7fbf9; border: 1px solid #dce8e2; border-radius: 10px; padding: 8px 10px; }
    .kpis span { display: block; color: #5b6b64; font-size: 11px; }
    .kpis strong { font-size: 18px; color: #07543e; }
    .kpis strong.kpi-rented { color: #1d4ed8; }
    .kpis strong.kpi-vacant { color: #15803d; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; table-layout: fixed; }
    th { background: #07543e; color: #fff; padding: 10px 8px; text-align: start; font-weight: 700; }
    td { border-bottom: 1px solid #c5d8cc; padding: 10px 8px; vertical-align: top; line-height: 1.45; overflow-wrap: break-word; word-break: normal; }
    td:nth-child(1), td:nth-child(2) { font-variant-numeric: tabular-nums; white-space: nowrap; word-break: keep-all; }
    td:nth-child(2) { font-size: 13px; }
    tr.is-building td { font-weight: 700; }
    tr.is-unit td { color: #33443c; font-weight: 400; }
    tr.is-light td { background: #f3faf6; }
    tr.is-dark td { background: #d5eadc; }
    tr.is-unit td:nth-child(3) { padding-inline-start: 18px; }
    tr td.tone-rented { color: #1d4ed8; font-weight: 700; }
    tr td.tone-vacant { color: #15803d; font-weight: 700; }
    tr td.tone-reserved { color: #c2410c; font-weight: 700; }
    tr td.tone-ended { color: #dc2626; font-weight: 700; }
    tr td.tone-sold { color: #6d28d9; font-weight: 700; }
    tr td.tone-active { color: #07543e; font-weight: 700; }
    tr td.tone-draft { color: #5b6b64; font-weight: 700; }
    tr td.tone-inactive { color: #9a3412; font-weight: 700; }
    tr td.tone-archived { color: #6a7771; font-weight: 700; }
    td:first-child { text-align: center; font-weight: 700; color: #07543e; }
    col.c-num { width: 5%; }
    col.c-serial { width: 16%; }
    col.c-name { width: 15%; }
    col.c-loc { width: 14%; }
    col.c-owner { width: 13%; }
    col.c-status { width: 12%; }
    col.c-activity { width: 10%; }
    col.c-detail { width: 15%; }
    footer { margin-top: 14px; padding-top: 8px; border-top: 1px solid #d5e0da; color: #6a7771; font-size: 11px; display: flex; justify-content: space-between; gap: 12px; }
    @media (max-width: 820px) {
      header.letterhead, .kpis { grid-template-columns: 1fr; }
    }
    @media print { .sheet { padding: 0; } header.letterhead { grid-template-columns: minmax(0, 1fr) 240px; } .kpis { grid-template-columns: repeat(4, 1fr); } }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="brandbar"></div>
    <header class="letterhead">
      <div class="brand">
        <img src="/brand/bhd-official-symbol.svg" alt="BHD"/>
        <div>
          <p class="kicker">BHD R · ${ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'}</p>
          <h1>${escapeHtml(input.title)}</h1>
          <p class="subtitle">${escapeHtml(input.subtitle)}</p>
        </div>
      </div>
      <div class="meta">
        <p>${ar ? 'تاريخ الإصدار' : 'Issued'}: <strong>${escapeHtml(issued)}</strong></p>
        <p>${ar ? 'طُبع بواسطة' : 'Printed by'}: <strong>${escapeHtml(printedBy)}</strong></p>
        <p>${input.lines.length} ${ar ? 'سطراً' : 'rows'} · ${ar ? 'مسقط' : 'Muscat'}</p>
      </div>
    </header>
    ${kpiHtml}
    <div class="table-wrap">
    <table>
      <colgroup>
        <col class="c-num"/><col class="c-serial"/><col class="c-name"/><col class="c-loc"/><col class="c-owner"/><col class="c-status"/><col class="c-activity"/><col class="c-detail"/>
      </colgroup>
      <thead><tr>${columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead>
      <tbody>${body || `<tr><td colspan="${columns.length}">${ar ? 'لا توجد سجلات.' : 'No records.'}</td></tr>`}</tbody>
    </table>
    </div>
    <footer>
      <span>${ar ? 'صدر إلكترونياً من منصة BHD R.' : 'Issued electronically by BHD R.'}</span>
      <span>${escapeHtml(issued)}</span>
    </footer>
  </div>
</body>
</html>`;
}
