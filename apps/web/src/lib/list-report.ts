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

const DIGIT = /[\d\u0660-\u0669\u06F0-\u06F9]/;

export function listReportLooksLikeMoney(value: string): boolean {
  const text = value.replace(/[\u200e\u200f]/g, '').trim();
  return DIGIT.test(text) && /(ر\.ع|OMR|USD|EUR|٫|\.\d)/.test(text);
}

export function listReportLooksLikeSerial(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._\-\/]{3,}$/.test(value.trim());
}

export function listReportLooksLikeDate(value: string): boolean {
  return /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(value.trim());
}

export function listReportKeepTogether(value: string): boolean {
  const text = value.trim();
  return listReportLooksLikeMoney(text) || listReportLooksLikeSerial(text) || listReportLooksLikeDate(text);
}

/** Strip bidi marks and keep currency amounts as one readable token. */
export function listReportCleanCell(value: string): string {
  const stripped = String(value ?? '')
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .trim();
  if (!stripped) return '';
  if (listReportLooksLikeMoney(stripped)) return stripped.replace(/[\u00a0\u202f\s]+/g, '\u00a0');
  return stripped;
}

export function listReportKeepHeader(header: string): boolean {
  const text = header.trim();
  return (
    text === 'م' ||
    text === '#' ||
    /عقد|مرجع|رقم|فاتورة|شيك|صفقة|بداية|نهاية|تاريخ|استحقاق|إيجار|مبلغ|سعر|إجمالي|مدفوع|مدين|دائن|تقدير|فعلي|مطالبة|Reference|Date|Amount|Rent|Price|Total|Paid|Debit|Credit|Cheque|Invoice|Deal/i.test(
      text,
    )
  );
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
    { label: ar ? 'متاح' : 'Ready', value: String(counts.vacant), tone: 'vacant' },
    { label: ar ? 'ساري' : 'Active', value: String(counts.rented), tone: 'rented' },
    { label: ar ? 'منتهٍ' : 'Ended', value: String(counts.ended), tone: 'ended' },
  ];
}

/** Wider columns for serials, dates, and money so values stay on one readable line. */
export function listReportColumnWeights(columns: string[]): number[] {
  const raw = columns.map((header) => {
    const text = header.trim();
    if (text === 'م' || text === '#') return 0.42;
    if (/عقد|مرجع|رقم|فاتورة|شيك|صفقة|Cheque|Reference|Invoice|^No\.$|Contract|Deal/i.test(text)) return 1.55;
    if (/بداية|نهاية|تاريخ|استحقاق|Date|Starts|Ends|Due|Received|Signed/i.test(text)) return 1.08;
    if (/إيجار|مبلغ|سعر|إجمالي|مدفوع|مدين|دائن|تقدير|فعلي|مطالبة|Rent|Amount|Price|Total|Paid|Debit|Credit|Estimate|Claim/i.test(text))
      return 1.5;
    if (/حالة|Status|Stage|Decision|Priority|النشاط|Activity/i.test(text)) return 0.82;
    if (/وحدة|Unit/i.test(text)) return 0.72;
    return 1.32;
  });
  const sum = raw.reduce((total, value) => total + value, 0) || 1;
  return raw.map((value) => value / sum);
}

export function listReportPrintColumns(locale: string, columns: string[]): string[] {
  return [localeOf(locale) === 'ar' ? 'م' : '#', ...columns];
}

export function listReportPrintHtml(input: ListReportInput): string {
  const ar = localeOf(input.locale) === 'ar';
  const columns = listReportPrintColumns(input.locale, input.columns);
  const weights = listReportColumnWeights(columns);
  const toneCols = new Set(listReportToneColumns(columns));
  const issued = propertyReportStamp(input.issuedAt || new Date().toISOString(), input.locale);
  const printedBy = (input.printedBy || '').trim() || (ar ? 'مستخدم المنصة' : 'Platform user');
  const landscape = input.orientation !== 'portrait';
  const kpis = input.kpis ?? listReportKpis(input.locale, input.columns, input.rows);
  const body = input.rows
    .map((row, index) => {
      const cells = [String(index + 1), ...row.map((cell) => listReportCleanCell(cell))];
      const cls = `is-building is-${propertyReportZebra(index)}`;
      return `<tr class="${cls}">${cells
        .map((cell, column) => {
          const tone = toneCols.has(column) ? listReportTone(cell) : null;
          const keep = listReportKeepHeader(columns[column] ?? '') || listReportKeepTogether(cell);
          const clsName = [tone ? `tone-${tone}` : '', keep ? 'keep' : ''].filter(Boolean).join(' ');
          return `<td${clsName ? ` class="${clsName}"` : ''}>${escapeHtml(cell)}</td>`;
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
    table { width: 100%; border-collapse: collapse; font-size: ${columns.length > 8 ? 12 : 13}px; table-layout: fixed; }
    th { background: #07543e; color: #fff; padding: 10px 8px; text-align: start; font-weight: 700; white-space: normal; overflow-wrap: break-word; word-break: normal; }
    td { border-bottom: 1px solid #c5d8cc; padding: 10px 8px; vertical-align: top; line-height: 1.45; overflow-wrap: break-word; word-break: normal; white-space: normal; }
    td.keep { overflow-wrap: normal; word-break: keep-all; white-space: normal; }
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
        <colgroup>${weights.map((weight) => `<col style="width:${(weight * 100).toFixed(2)}%"/>`).join('')}</colgroup>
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
