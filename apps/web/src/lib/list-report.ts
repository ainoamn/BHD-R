/** Client-safe mapping, status colors, and print HTML for owner list reports. */

import {
  PROPERTY_REPORT_TONE_COLORS,
  propertyReportStamp,
  propertyReportTone,
  propertyReportZebra,
  type PropertyReportTone,
} from '@/lib/property-portfolio-report';
import type { LeasingReportSheet } from '@/lib/leasing-report-files';

export type ListReportKpi = { label: string; value: string; tone?: PropertyReportTone };

export type ListReportInput = {
  locale: string;
  title: string;
  subtitle: string;
  columns: string[];
  rows: string[][];
  issuedAt?: string;
  printedBy?: string;
  kpis?: ListReportKpi[];
  orientation?: 'portrait' | 'landscape';
};

const STATUS_HEADERS = new Set([
  'الحالة',
  'النشاط',
  'المرحلة',
  'القرار',
  'الأولوية',
  'حالة العقد',
  'النشر',
  'Status',
  'Activity',
  'Stage',
  'Decision',
  'Priority',
  'Contract status',
  'Publish',
]);

function localeOf(locale: string): 'ar' | 'en' {
  return locale === 'ar' ? 'ar' : 'en';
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

export function isListReportStatusHeader(header: string): boolean {
  return STATUS_HEADERS.has(header.trim());
}

export function listReportToneColumns(columns: string[]): number[] {
  return columns.flatMap((header, index) => (isListReportStatusHeader(header) ? [index] : []));
}

/** Occupancy colors first, then the rest of the operational statuses. */
export function listReportTone(value: string): PropertyReportTone | null {
  const occupancy = propertyReportTone(value);
  if (occupancy && occupancy !== 'active') return occupancy;
  const text = value.toLowerCase();
  if (/متأخر|فاشل|ملغ|مرفوض|معكوس|overdue|failed|cancel|reject|revers|bounced|urgent|عاجل|عال/.test(text)) {
    return 'ended';
  }
  if (/معلق|بانتظار|قيد|pending|await|hold|progress|مجدول|scheduled|issued|صادر/.test(text)) {
    return 'reserved';
  }
  if (/مدفوع|محصّل|محصل|مكتمل|معتمد|ناجح|منشور|جاهز|paid|cleared|complete|approv|succeed|publish|ready|resolved|closed_won/.test(text)) {
    return 'vacant';
  }
  if (/ساري|مؤكد|in force|confirm|posted|مرحّل|مرحل/.test(text)) return 'rented';
  if (/مسودة|draft|unpublished|غير منشور/.test(text)) return 'draft';
  if (/متوقف|موقوف|inactive/.test(text)) return 'inactive';
  if (/مؤرشف|archived/.test(text)) return 'archived';
  if (/متوسط|normal|medium/.test(text)) return 'reserved';
  if (/منخفض|low/.test(text)) return 'vacant';
  return occupancy;
}

export function listReportDataColor(value: string): string | null {
  const tone = listReportTone(value);
  return tone ? PROPERTY_REPORT_TONE_COLORS[tone] : null;
}

export function listReportSheet(
  locale: string,
  title: string,
  columns: string[],
  rows: string[][],
): LeasingReportSheet {
  const ar = localeOf(locale) === 'ar';
  return {
    title,
    columns: [ar ? 'م' : '#', ...columns],
    rows: rows.map((row, index) => [String(index + 1), ...row]),
  };
}

export function listReportKpis(locale: string, columns: string[], rows: string[][]): ListReportKpi[] {
  const ar = localeOf(locale) === 'ar';
  const toneCols = listReportToneColumns(columns);
  const counts = { vacant: 0, rented: 0, ended: 0 };
  if (toneCols.length) {
    for (const row of rows) {
      const tone = listReportTone(row[toneCols[0]!] ?? '');
      if (tone === 'vacant') counts.vacant += 1;
      else if (tone === 'rented') counts.rented += 1;
      else if (tone === 'ended') counts.ended += 1;
    }
  }
  return [
    { label: ar ? 'السجلات' : 'Rows', value: String(rows.length) },
    { label: ar ? 'إيجابي / متاح' : 'Ready / available', value: String(counts.vacant), tone: 'vacant' },
    { label: ar ? 'جارٍ / ساري' : 'Active / in force', value: String(counts.rented), tone: 'rented' },
    { label: ar ? 'منتهٍ / متعثر' : 'Ended / blocked', value: String(counts.ended), tone: 'ended' },
  ];
}

export function listReportPrintHtml(input: ListReportInput): string {
  const ar = localeOf(input.locale) === 'ar';
  const columns = [ar ? 'م' : '#', ...input.columns];
  const toneCols = new Set(listReportToneColumns(columns));
  const issued = propertyReportStamp(input.issuedAt || new Date().toISOString(), input.locale);
  const printedBy = (input.printedBy || '').trim() || (ar ? 'مستخدم المنصة' : 'Platform user');
  const landscape = input.orientation !== 'portrait';
  const kpis = input.kpis ?? listReportKpis(input.locale, input.columns, input.rows);
  const body = input.rows
    .map((row, index) => {
      const cells = [String(index + 1), ...row];
      const cls = `is-building is-${propertyReportZebra(index)}`;
      return `<tr class="${cls}">${cells
        .map((cell, column) => {
          const tone = toneCols.has(column) ? listReportTone(cell) : null;
          return `<td${tone ? ` class="tone-${tone}"` : ''}>${escapeHtml(cell)}</td>`;
        })
        .join('')}</tr>`;
    })
    .join('');
  const kpiHtml = `<div class="kpis">${kpis
    .map((item) => {
      const cls = item.tone === 'rented' ? 'kpi-rented' : item.tone === 'vacant' ? 'kpi-vacant' : item.tone === 'ended' ? 'kpi-ended' : '';
      return `<div><span>${escapeHtml(item.label)}</span><strong${cls ? ` class="${cls}"` : ''}>${escapeHtml(item.value)}</strong></div>`;
    })
    .join('')}</div>`;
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
    .kicker { margin: 0; color: #0b7a74; font-size: 11px; font-weight: 700; letter-spacing: .04em; }
    h1 { margin: 4px 0 0; font-size: 22px; line-height: 1.25; }
    .subtitle { margin: 4px 0 0; color: #4b5d55; font-size: 13px; }
    .meta { background: #f4faf6; border: 1px solid #d5e0da; border-radius: 10px; padding: 10px 12px; font-size: 12px; }
    .meta p { margin: 0 0 4px; color: #33443c; }
    .meta p:last-child { margin: 0; }
    .meta strong { color: #12201a; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0; }
    .kpis div { background: #f7fbf9; border: 1px solid #dce8e2; border-radius: 10px; padding: 8px 10px; }
    .kpis span { display: block; color: #5b6b64; font-size: 11px; }
    .kpis strong { font-size: 18px; color: #07543e; }
    .kpis strong.kpi-rented { color: #1d4ed8; }
    .kpis strong.kpi-vacant { color: #15803d; }
    .kpis strong.kpi-ended { color: #dc2626; }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; table-layout: auto; }
    th { background: #07543e; color: #fff; padding: 10px 8px; text-align: start; font-weight: 700; }
    td { border-bottom: 1px solid #c5d8cc; padding: 10px 8px; vertical-align: middle; line-height: 1.35; word-break: break-word; }
    tr.is-building td { font-weight: 700; }
    tr.is-light td { background: #f3faf6; }
    tr.is-dark td { background: #d5eadc; }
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
        <p>${input.rows.length} ${ar ? 'سجل' : 'rows'} · ${ar ? 'مسقط' : 'Muscat'}</p>
      </div>
    </header>
    ${kpiHtml}
    <div class="table-wrap">
      <table>
        <thead><tr>${columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead>
        <tbody>${body || `<tr><td colspan="${columns.length}">${ar ? 'لا توجد نتائج.' : 'No rows.'}</td></tr>`}</tbody>
      </table>
    </div>
    <footer>
      <span>${ar ? 'صدر إلكترونياً من منصة BHD R — بن حمود للتطوير.' : 'Issued electronically by BHD R — Bin Hamood Development.'}</span>
      <span>${ar ? 'مسقط · سلطنة عُمان' : 'Muscat · Sultanate of Oman'}</span>
    </footer>
  </div>
</body>
</html>`;
}
