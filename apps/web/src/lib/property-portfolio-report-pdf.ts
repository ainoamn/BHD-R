import 'server-only';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { serverBrandedQrSvg } from '@/lib/qr-branded';
import sharp from 'sharp';
import {
  propertyReportDataColor,
  propertyReportZebra,
  type PropertyReportKpis,
} from '@/lib/property-portfolio-report';
import {
  listReportCleanCell,
  listReportColumnWeights,
  listReportDataColor,
  listReportKeepHeader,
  listReportKeepTogether,
  listReportLooksLikeMoney,
} from '@/lib/list-report';

export type PropertyPdfOrientation = 'portrait' | 'landscape';

export type PropertyPdfDocument = {
  title: string;
  subtitle: string;
  columns: string[];
  rows: string[][];
  rowKinds: Array<'building' | 'unit'>;
  issuedAt: string;
  printedBy: string;
  kpis: PropertyReportKpis;
  toneColumns?: number[];
  kpiItems?: Array<[string, string, string?]>;
  filenamePrefix?: string;
  verifyUrl?: string;
};

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const A4_PT = { w: 595.28, h: 841.89 };
const DPI_SCALE = 2;

function fontCandidates(): string[] {
  const names = [
    'NotoNaskhArabic-Bold.ttf',
    'NotoNaskhArabic-Regular.ttf',
    'NotoSans-Bold.ttf',
    'NotoSans-Regular.ttf',
  ];
  const dirs = [
    path.join(MODULE_DIR, '../../assets/fonts'),
    path.join(MODULE_DIR, '../../../assets/fonts'),
    path.join(process.cwd(), 'assets/fonts'),
    path.join(process.cwd(), 'apps/web/assets/fonts'),
    path.join(process.cwd(), 'public/fonts'),
  ];
  const found: string[] = [];
  for (const dir of dirs) {
    for (const name of names) {
      const full = path.join(dir, name);
      if (existsSync(full)) found.push(full);
    }
  }
  return [...new Set(found)];
}

function fontFaceFamily(file: string): 'NotoNaskhReport' | 'NotoSansReport' {
  return /NotoSans/i.test(path.basename(file)) ? 'NotoSansReport' : 'NotoNaskhReport';
}

function loadFonts(): { css: string; files: string[] } {
  const files = fontCandidates();
  const css = files
    .map((file) => {
      const bold = /Bold/i.test(path.basename(file));
      const family = fontFaceFamily(file);
      const b64 = readFileSync(file).toString('base64');
      return `@font-face{font-family:'${family}';font-weight:${bold ? 700 : 400};font-style:normal;src:url('data:font/ttf;base64,${b64}') format('truetype');}`;
    })
    .join('');
  return { css, files };
}

const REPORT_FONT_STACK = `'NotoNaskhReport', 'NotoSansReport', sans-serif`;

async function logoPngDataUri(): Promise<string | null> {
  const svgCandidates = [
    path.join(process.cwd(), 'public/brand/bhd-official-symbol.svg'),
    path.join(process.cwd(), 'apps/web/public/brand/bhd-official-symbol.svg'),
    path.join(MODULE_DIR, '../../public/brand/bhd-official-symbol.svg'),
  ];
  for (const file of svgCandidates) {
    if (!existsSync(file)) continue;
    try {
      const png = await sharp(readFileSync(file))
        .resize({ width: 320, height: 100, fit: 'inside' })
        .png()
        .toBuffer();
      return `data:image/png;base64,${png.toString('base64')}`;
    } catch {
      // Fall through to a text wordmark if SVG rasterization is unavailable.
    }
  }
  return null;
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => {
    const map: Record<string, string> = {
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      '"': '&quot;',
      "'": '&apos;',
    };
    return map[character] ?? character;
  });
}

function stamp(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function pageSizePt(orientation: PropertyPdfOrientation): { w: number; h: number } {
  return orientation === 'landscape' ? { w: A4_PT.h, h: A4_PT.w } : { w: A4_PT.w, h: A4_PT.h };
}

function truncate(value: string, max: number): string {
  const text = value.trim() || '—';
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1))}…`;
}

function charFactor(sample: string): number {
  const arabic = /[\u0600-\u06FF]/.test(sample);
  const digits = (sample.match(/[\d\u0660-\u0669\u06F0-\u06F9]/g) ?? []).length;
  if (arabic && digits < sample.length / 2) return 1.02;
  if (arabic) return 0.78;
  return 0.58;
}

function charsThatFit(sample: string, colW: number, fontSize: number): number {
  return Math.max(3, Math.floor((colW - 22) / (fontSize * charFactor(sample))));
}

function estimateWidth(sample: string, fontSize: number, pad = 20): number {
  const text = sample.trim() || '—';
  return Math.ceil(text.length * fontSize * charFactor(text) + pad);
}

function moneyParts(value: string): string[] | null {
  if (!listReportLooksLikeMoney(value)) return null;
  const parts = value.split(/[\s\u00a0]+/).filter(Boolean);
  return parts.length >= 2 ? parts : null;
}

function wrapBreak(rest: string, max: number): number {
  const window = rest.slice(0, Math.max(1, max + 1));
  const marks = [' ', '\u00a0', '·', '—'];
  let cut = -1;
  for (const mark of marks) {
    cut = Math.max(cut, window.lastIndexOf(mark));
  }
  if (cut > 0) return cut;
  const next = rest.search(/[ \u00a0·—]/);
  if (next > 0) return next;
  return rest.length;
}

function wrapLines(value: string, max: number): string[] {
  const text = listReportCleanCell(value) || value.trim() || '—';
  if (listReportKeepTogether(text)) {
    if (text.length <= max) return [text];
    const parts = moneyParts(text);
    if (parts?.every((part) => part.length <= Math.max(max, 4))) return parts;
    return [text];
  }
  if (text.length <= max) return [text];
  const lines: string[] = [];
  let rest = text;
  while (rest) {
    if (rest.length <= max) {
      lines.push(rest);
      break;
    }
    const cut = wrapBreak(rest, max);
    const piece = rest.slice(0, cut).replace(/[\s\u00a0]+$/g, '').trim();
    lines.push(piece || rest.slice(0, max));
    rest = rest.slice(Math.max(cut, 1)).replace(/^[\s\u00a0]+/g, '').trim();
  }
  return lines.length ? lines : ['—'];
}

function longestWord(value: string): string {
  return value.split(/[\s\u00a0·]+/).filter(Boolean).sort((a, b) => b.length - a.length)[0] ?? value;
}

function fitColumnWidths(
  columns: string[],
  rows: string[][],
  contentW: number,
  fontSize: number,
  headerFont: number,
  orientation: PropertyPdfOrientation,
  listLayout: boolean,
): number[] {
  const weights = columnWeights(columns, orientation, listLayout);
  const mins = columns.map((header, index) => {
    const headerMin = estimateWidth(longestWord(header), headerFont, 18);
    let min = Math.max(header.trim() === 'م' || header.trim() === '#' ? 34 : 48, headerMin);
    for (const row of rows) {
      const value = listReportCleanCell(String(row[index] ?? '')) || '—';
      if (listReportKeepTogether(value) || listReportKeepHeader(header)) {
        const parts = moneyParts(value);
        const token = parts?.[0] && estimateWidth(value, fontSize) > contentW * 0.28 ? parts[0] : value;
        min = Math.max(min, estimateWidth(token, fontSize, 22));
      } else {
        min = Math.max(min, Math.min(estimateWidth(longestWord(value), fontSize, 20), contentW * 0.24));
      }
    }
    return min;
  });
  const minSum = mins.reduce((sum, value) => sum + value, 0);
  if (minSum <= contentW) {
    const extra = contentW - minSum;
    const weightSum = weights.reduce((sum, value) => sum + value, 0) || 1;
    return mins.map((min, index) => min + extra * ((weights[index] ?? 0) / weightSum));
  }
  const scale = contentW / minSum;
  return mins.map((min) => min * scale);
}

function buildPdfFromJpegs(
  pages: Array<{ jpeg: Buffer; widthPx: number; heightPx: number }>,
  pagePt: { w: number; h: number },
): Uint8Array {
  const parts: Buffer[] = [];
  let size = 0;
  const enc = (text: string) => Buffer.from(text, 'utf8');
  const objectOffsets: number[] = [];

  const addObject = (text: string, binary?: Buffer) => {
    objectOffsets.push(size);
    if (binary) {
      const head = enc(text);
      parts.push(head);
      size += head.length;
      parts.push(binary);
      size += binary.length;
      const tail = enc('\nendstream\nendobj\n');
      parts.push(tail);
      size += tail.length;
      return;
    }
    const buf = enc(text);
    parts.push(buf);
    size += buf.length;
  };

  const pageCount = pages.length;
  const kids = pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ');

  parts.push(enc('%PDF-1.4\n'));
  size += parts[0]!.length;

  addObject(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  addObject(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>\nendobj\n`);

  for (let i = 0; i < pageCount; i += 1) {
    const pageObj = 3 + i * 3;
    const contentObj = pageObj + 1;
    const imageObj = pageObj + 2;
    const page = pages[i]!;
    const content = `q ${pagePt.w.toFixed(2)} 0 0 ${pagePt.h.toFixed(2)} 0 0 cm /Im${i} Do Q`;
    addObject(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagePt.w.toFixed(2)} ${pagePt.h.toFixed(2)}] /Contents ${contentObj} 0 R /Resources << /XObject << /Im${i} ${imageObj} 0 R >> >> >>\nendobj\n`,
    );
    addObject(
      `${contentObj} 0 obj\n<< /Length ${Buffer.byteLength(content, 'utf8')} >>\nstream\n${content}\nendstream\nendobj\n`,
    );
    addObject(
      `${imageObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      page.jpeg,
    );
  }

  const xrefStart = size;
  const totalObjects = 2 + pageCount * 3;
  let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let i = 0; i < totalObjects; i += 1) {
    xref += `${String(objectOffsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  parts.push(enc(xref));
  return Buffer.concat(parts);
}

function columnWeights(
  columns: string[],
  orientation: PropertyPdfOrientation,
  listLayout = false,
): number[] {
  const count = columns.length;
  if (listLayout) return listReportColumnWeights(columns);
  if (count === 8) {
    return orientation === 'landscape'
      ? [0.05, 0.16, 0.15, 0.14, 0.12, 0.12, 0.1, 0.16]
      : [0.06, 0.18, 0.16, 0.14, 0.13, 0.12, 0.09, 0.12];
  }
  if (count === 7) {
    return orientation === 'landscape'
      ? [0.18, 0.16, 0.15, 0.13, 0.12, 0.1, 0.16]
      : [0.2, 0.18, 0.15, 0.14, 0.12, 0.09, 0.12];
  }
  if (count <= 0) return [];
  return listReportColumnWeights(columns);
}

type LaidRow = {
  cells: string[][];
  values: string[];
  kind: 'building' | 'unit';
  stripe: 'light' | 'dark';
  height: number;
};

function layoutRows(
  rows: string[][],
  rowKinds: Array<'building' | 'unit'>,
  colW: number[],
  fontSize: number,
  lineH: number,
  padY: number,
): LaidRow[] {
  return rows.map((row, index) => {
    const cells = row.map((value, col) => {
      const text = listReportCleanCell(String(value ?? '')) || String(value ?? '');
      const max = charsThatFit(text, colW[col] ?? 80, fontSize);
      return wrapLines(text, max);
    });
    const lines = Math.max(1, ...cells.map((item) => item.length));
    return {
      cells,
      values: row.map((value) => String(value ?? '')),
      kind: rowKinds[index] ?? 'building',
      stripe: propertyReportZebra(index),
      height: padY * 2 + lines * lineH,
    };
  });
}

function unifyRowHeights(rows: LaidRow[]): LaidRow[] {
  if (!rows.length) return rows;
  const height = Math.max(...rows.map((row) => row.height));
  return rows.map((row) => ({ ...row, height }));
}

function paginate(rows: LaidRow[], firstUsable: number, nextUsable: number): LaidRow[][] {
  if (!rows.length) return [[]];
  const pages: LaidRow[][] = [];
  let current: LaidRow[] = [];
  let used = 0;
  let limit = firstUsable;
  for (const row of rows) {
    if (current.length && used + row.height > limit) {
      pages.push(current);
      current = [];
      used = 0;
      limit = nextUsable;
    }
    current.push(row);
    used += row.height;
  }
  if (current.length) pages.push(current);
  return pages;
}

function footerVerify(
  verifyUrl: string | undefined,
  ar: boolean,
  dir: string,
  margin: number,
  widthPx: number,
  heightPx: number,
): string {
  const y = heightPx - margin - 10;
  if (!verifyUrl) {
    const note = ar
      ? 'صدر إلكترونياً من منصة BHD R — بن حمود للتطوير.'
      : 'Issued electronically by BHD R — Bin Hamood Development.';
    return `<text x="${ar ? widthPx - margin : margin}" y="${y}" text-anchor="${ar ? 'end' : 'start'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" font-weight="400" fill="#6a7771">${note}</text>`;
  }
  const label = ar ? 'التحقق والتحميل' : 'Verify and download';
  const url = escapeXml(verifyUrl);
  if (ar) {
    return `<text x="${widthPx - margin}" y="${y}" text-anchor="end" direction="rtl" font-family="${REPORT_FONT_STACK}" font-size="11" font-weight="400" fill="#6a7771">${label}:</text>
  <text class="latin-url" x="${widthPx - margin - 108}" y="${y}" text-anchor="end" direction="ltr" font-family="'NotoSansReport', sans-serif" font-size="10" font-weight="400" fill="#6a7771">${url}</text>`;
  }
  return `<text x="${margin}" y="${y}" text-anchor="start" direction="ltr" font-family="${REPORT_FONT_STACK}" font-size="11" font-weight="400" fill="#6a7771">${label}:</text>
  <text class="latin-url" x="${margin + 118}" y="${y}" text-anchor="start" direction="ltr" font-family="'NotoSansReport', sans-serif" font-size="10" font-weight="400" fill="#6a7771">${url}</text>`;
}

function buildPageSvg(input: {
  ar: boolean;
  orientation: PropertyPdfOrientation;
  pageIndex: number;
  pageCount: number;
  doc: PropertyPdfDocument;
  rows: LaidRow[];
  widthPx: number;
  heightPx: number;
  fontCss: string;
  logoUri: string | null;
  qrDataUri: string | null;
  colX: number[];
  colW: number[];
  tableTop: number;
  margin: number;
  fontSize: number;
  headerFont: number;
  headerH: number;
  lineH: number;
}): string {
  const {
    ar,
    orientation,
    pageIndex,
    pageCount,
    doc,
    rows,
    widthPx,
    heightPx,
    fontCss,
    logoUri,
    qrDataUri,
    colX,
    colW,
    tableTop,
    margin,
    fontSize,
    headerFont,
    headerH,
    lineH,
  } = input;
  const contentW = widthPx - margin * 2;
  const dir = ar ? 'rtl' : 'ltr';
  const rowH = headerH;
  const firstPage = pageIndex === 0;
  const printedBy = doc.printedBy.trim() || (ar ? 'مستخدم المنصة' : 'Platform user');
  const qrSize = 64;
  const qrX = ar ? margin : widthPx - margin - qrSize;
  const metaShift = qrDataUri ? qrSize + 10 : 0;

  const clipDefs = doc.columns
    .map((_, i) => `<clipPath id="h${pageIndex}-${i}"><rect x="${colX[i]}" y="${tableTop}" width="${colW[i]}" height="${rowH}"/></clipPath>`)
    .join('');
  const headerCells = doc.columns
    .map((label, i) => {
      const pad = 8;
      const x = ar ? colX[i]! + colW[i]! - pad : colX[i]! + pad;
      const headerLines = wrapLines(label, charsThatFit(label, colW[i] ?? 80, headerFont));
      const startY = tableTop + (headerLines.length > 1 ? rowH * 0.42 : rowH * 0.68);
      const texts = headerLines
        .map(
          (line, lineIndex) =>
            `<text clip-path="url(#h${pageIndex}-${i})" x="${x}" y="${startY + lineIndex * (headerFont + 2)}" text-anchor="${ar ? 'end' : 'start'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="${headerFont}" font-weight="700" fill="#ffffff">${escapeXml(line)}</text>`,
        )
        .join('');
      return `<rect x="${colX[i]}" y="${tableTop}" width="${colW[i]}" height="${rowH}" fill="#07543E"/>${texts}`;
    })
    .join('');

  let y = tableTop + rowH;
  const bodyClip: string[] = [];
  const bodyRows = rows
    .map((row, rowIndex) => {
      const bg = row.stripe === 'dark' ? '#d5eadc' : '#f3faf6';
      const weight = row.kind === 'building' ? 700 : 400;
      const fill = row.kind === 'building' ? '#12201a' : '#33443c';
      const nameCol = doc.columns.length === 8 ? 2 : 1;
      const block =
        `<rect x="${margin}" y="${y}" width="${contentW}" height="${row.height}" fill="${bg}"/>` +
        doc.columns
          .map((_, i) => {
            bodyClip.push(
              `<clipPath id="b${pageIndex}-${rowIndex}-${i}"><rect x="${colX[i]}" y="${y}" width="${colW[i]}" height="${row.height}"/></clipPath>`,
            );
            const pad = i === nameCol && row.kind === 'unit' ? 20 : 10;
            const x = ar ? colX[i]! + colW[i]! - pad : colX[i]! + pad;
            const blockH = row.cells[i]!.length * lineH;
            const startY = y + (row.height - blockH) / 2 + fontSize * 0.82;
            const statusCol = doc.columns.length === 8 ? 5 : 4;
            const activityCol = doc.columns.length === 8 ? 6 : 5;
            const toneCol = doc.toneColumns
              ? doc.toneColumns.includes(i)
              : i === statusCol || i === activityCol;
            const tone = toneCol
              ? (doc.toneColumns ? listReportDataColor : propertyReportDataColor)(row.values[i] ?? '')
              : null;
            const cellFill =
              i === 0 && (doc.columns.length === 8 || Boolean(doc.toneColumns)) ? '#07543e' : tone ?? fill;
            const cellWeight = tone || i === 0 ? 700 : weight;
            return row.cells[i]!
              .map((line, lineIndex) => {
                const ty = startY + lineIndex * lineH;
                return `<text clip-path="url(#b${pageIndex}-${rowIndex}-${i})" x="${x}" y="${ty}" text-anchor="${ar ? 'end' : 'start'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="${fontSize}" font-weight="${cellWeight}" fill="${cellFill}">${escapeXml(line)}</text>`;
              })
              .join('');
          })
          .join('');
      y += row.height;
      return block;
    })
    .join('');

  const tableBottom = y;
  const gridLines = `<line x1="${margin}" y1="${tableTop}" x2="${margin + contentW}" y2="${tableTop}" stroke="#c5d5cc" stroke-width="1"/>
    <line x1="${margin}" y1="${tableTop + rowH}" x2="${margin + contentW}" y2="${tableTop + rowH}" stroke="#c5d5cc" stroke-width="1"/>
    <line x1="${margin}" y1="${tableBottom}" x2="${margin + contentW}" y2="${tableBottom}" stroke="#c5d5cc" stroke-width="1"/>`;

  const logoX = ar ? widthPx - margin - 132 : margin;
  const logo = logoUri
    ? `<image href="${logoUri}" x="${logoX}" y="${margin + (firstPage ? 6 : 2)}" width="124" height="40" preserveAspectRatio="xMidYMid meet"/>`
    : `<text x="${ar ? widthPx - margin : margin}" y="${margin + 28}" text-anchor="${ar ? 'end' : 'start'}" font-family="${REPORT_FONT_STACK}" font-size="22" font-weight="700" fill="#08a39f">BHD</text>`;
  const titleX = ar ? widthPx - margin - 146 : margin + 140;
  const titleAnchor = ar ? 'end' : 'start';
  const metaX = ar ? margin : widthPx - margin;
  const metaAnchor = ar ? 'start' : 'end';

  const letterhead = firstPage
    ? `${logo}
  <text x="${titleX}" y="${margin + 22}" text-anchor="${titleAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="12" font-weight="700" fill="#0b7a74">BHD R · ${ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'}</text>
  <text x="${titleX}" y="${margin + 48}" text-anchor="${titleAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="${orientation === 'landscape' ? 22 : 18}" font-weight="700" fill="#12201a">${escapeXml(truncate(doc.title, orientation === 'landscape' ? 48 : 32))}</text>
  <text x="${titleX}" y="${margin + 70}" text-anchor="${titleAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="12" font-weight="400" fill="#4b5d55">${escapeXml(truncate(doc.subtitle, orientation === 'landscape' ? 70 : 42))}</text>
  ${qrDataUri ? `<image href="${qrDataUri}" x="${qrX}" y="${margin + 6}" width="${qrSize}" height="${qrSize}" preserveAspectRatio="xMidYMid meet"/>` : ''}
  <rect x="${ar ? margin + metaShift : widthPx - margin - 250 - metaShift}" y="${margin + 4}" width="250" height="70" rx="8" fill="#f4faf6" stroke="#d5e0da"/>
  <text x="${ar ? margin + 12 + metaShift : widthPx - margin - 12 - metaShift}" y="${margin + 24}" text-anchor="${ar ? 'start' : 'end'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="13" fill="#33443c">${ar ? 'تاريخ الإصدار' : 'Issued'}: ${escapeXml(stamp(doc.issuedAt, ar))}</text>
  <text x="${ar ? margin + 12 + metaShift : widthPx - margin - 12 - metaShift}" y="${margin + 44}" text-anchor="${ar ? 'start' : 'end'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="13" fill="#33443c">${ar ? 'طُبع بواسطة' : 'Printed by'}: ${escapeXml(truncate(printedBy, 28))}</text>
  <text x="${ar ? margin + 12 + metaShift : widthPx - margin - 12 - metaShift}" y="${margin + 64}" text-anchor="${ar ? 'start' : 'end'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="13" fill="#33443c">${doc.rows.length} ${ar ? 'سجل' : 'rows'} · ${ar ? 'مسقط' : 'Muscat'}</text>
  <rect x="${margin}" y="${margin + 86}" width="${contentW}" height="40" rx="8" fill="#f7fbf9" stroke="#dce8e2"/>
  ${kpiText(doc.kpis, ar, margin, contentW, margin + 86, dir, doc.kpiItems)}`
    : `${logo}
  <text x="${titleX}" y="${margin + 26}" text-anchor="${titleAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="16" font-weight="700" fill="#12201a">${escapeXml(truncate(doc.title, 42))}</text>
  <text x="${metaX}" y="${margin + 26}" text-anchor="${metaAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" fill="#4b5d55">${escapeXml(stamp(doc.issuedAt, ar))} · ${escapeXml(truncate(printedBy, 22))}</text>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">
  <defs>
    <style><![CDATA[
    ${fontCss}
    text { font-family: ${REPORT_FONT_STACK}; }
    text.latin-url { font-family: 'NotoSansReport', sans-serif; direction: ltr; unicode-bidi: isolate; }
  ]]></style>
    ${clipDefs}
    ${bodyClip.join('')}
  </defs>
  <rect width="100%" height="100%" fill="#ffffff"/>
  <rect x="0" y="0" width="${widthPx}" height="8" fill="#07543E"/>
  ${letterhead}
  ${headerCells}
  ${bodyRows}
  ${gridLines}
  <line x1="${margin}" y1="${heightPx - margin - 28}" x2="${margin + contentW}" y2="${heightPx - margin - 28}" stroke="#d5e0da" stroke-width="1"/>
  ${footerVerify(doc.verifyUrl, ar, dir, margin, widthPx, heightPx)}
  <text x="${ar ? margin : widthPx - margin}" y="${heightPx - margin - 10}" text-anchor="${ar ? 'start' : 'end'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" fill="#6a7771">${ar ? 'صفحة' : 'Page'} ${pageIndex + 1} / ${pageCount}</text>
</svg>`;
}

function kpiText(
  kpis: PropertyReportKpis,
  ar: boolean,
  margin: number,
  contentW: number,
  top: number,
  dir: string,
  kpiItems?: Array<[string, string, string?]>,
): string {
  const items = kpiItems?.length
    ? kpiItems
    : [
        [ar ? 'المباني' : 'Buildings', String(kpis.buildings)],
        [ar ? 'الوحدات' : 'Units', String(kpis.units)],
        [ar ? 'مؤجر' : 'Rented', String(kpis.rented), '#1d4ed8'],
        [ar ? 'شاغر' : 'Vacant', String(kpis.vacant), '#15803d'],
      ];
  const slot = contentW / items.length;
  return items
    .map((item, index) => {
      const cx = margin + slot * index + slot / 2;
      const fill = item[2] || (index === 2 ? '#1d4ed8' : index === 3 ? '#15803d' : '#07543e');
      return `<text x="${cx}" y="${top + 16}" text-anchor="middle" font-family="${REPORT_FONT_STACK}" font-size="11" fill="#5b6b64">${escapeXml(item[0]!)}</text>
      <text x="${cx}" y="${top + 33}" text-anchor="middle" font-family="${REPORT_FONT_STACK}" font-size="14" font-weight="700" fill="${fill}">${escapeXml(item[1]!)}</text>`;
    })
    .join('');
}

export async function renderPropertyPortfolioPdf(
  doc: PropertyPdfDocument,
  locale: 'ar' | 'en',
  orientation: PropertyPdfOrientation = 'landscape',
): Promise<{ bytes: Uint8Array; filename: string; mime: string }> {
  const ar = locale === 'ar';
  const pagePt = pageSizePt(orientation);
  const widthPx = Math.round(pagePt.w * DPI_SCALE);
  const heightPx = Math.round(pagePt.h * DPI_SCALE);
  const { css: fontCss, files: fontFiles } = loadFonts();
  if (!fontFiles.some((file) => /NotoNaskhArabic/i.test(file))) {
    throw new Error('report_fonts_missing');
  }
  const logoUri = await logoPngDataUri();
  const qrDataUri = doc.verifyUrl
    ? `data:image/svg+xml;base64,${Buffer.from(await serverBrandedQrSvg(doc.verifyUrl, { dark: '#0b3d2a', light: '#ffffff' }), 'utf8').toString('base64')}`
    : null;
  const margin = orientation === 'landscape' ? 28 : 32;
  const firstHeaderH = (orientation === 'landscape' ? 150 : 162) + (qrDataUri ? 12 : 0);
  const nextHeaderH = 56;
  const footerH = 44;
  const lineH = orientation === 'landscape' ? 22 : 20;
  const padY = 10;
  const contentW = widthPx - margin * 2;
  const cleanedRows = doc.rows.map((row) => row.map((cell) => listReportCleanCell(cell == null ? '' : String(cell))));
  const listLayout = Boolean(doc.toneColumns) || (doc.columns.length !== 7 && doc.columns.length !== 8);
  let fontSize = orientation === 'landscape' ? 18 : 16;
  let headerFont = orientation === 'landscape' ? 16 : 15;
  let colW = fitColumnWidths(doc.columns, cleanedRows, contentW, fontSize, headerFont, orientation, listLayout);
  const keepFits = (value: string, width: number, size: number) => {
    if (estimateWidth(value, size) <= width - 8) return true;
    const parts = moneyParts(value);
    return Boolean(parts?.every((part) => estimateWidth(part, size) <= width - 8));
  };
  for (let step = 0; step < 5; step += 1) {
    const overflow = doc.columns.some((header, index) => {
      const width = colW[index] ?? 0;
      if (estimateWidth(longestWord(header), headerFont, 18) > width - 6) return true;
      return cleanedRows.some((row) => {
        const value = row[index] ?? '';
        if (listReportKeepTogether(value)) return !keepFits(value, width, fontSize);
        return estimateWidth(longestWord(value), fontSize, 20) > width - 6;
      });
    });
    if (!overflow || fontSize <= 13) break;
    fontSize -= 1;
    headerFont = Math.max(13, headerFont - 1);
    colW = fitColumnWidths(doc.columns, cleanedRows, contentW, fontSize, headerFont, orientation, listLayout);
  }
  const colX: number[] = [];
  if (ar) {
    let cursor = widthPx - margin;
    for (let i = 0; i < colW.length; i += 1) {
      cursor -= colW[i]!;
      colX.push(cursor);
    }
  } else {
    let x = margin;
    for (let i = 0; i < colW.length; i += 1) {
      colX.push(x);
      x += colW[i]!;
    }
  }
  const headerH = Math.max(
    orientation === 'landscape' ? 40 : 38,
    ...doc.columns.map((label, i) => {
      const lines = wrapLines(label, charsThatFit(label, colW[i] ?? 80, headerFont)).length;
      return 16 + lines * (headerFont + 6);
    }),
  );
  const laid = layoutRows(cleanedRows, doc.rowKinds, colW, fontSize, lineH, padY);
  const firstUsable = heightPx - margin * 2 - firstHeaderH - footerH - headerH;
  const nextUsable = heightPx - margin * 2 - nextHeaderH - footerH - headerH;
  const pages = paginate(laid, firstUsable, nextUsable).map((page) =>
    doc.toneColumns ? page : unifyRowHeights(page),
  );

  const jpegPages: Array<{ jpeg: Buffer; widthPx: number; heightPx: number }> = [];
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    const tableTop = margin + (pageIndex === 0 ? firstHeaderH : nextHeaderH);
    const svg = buildPageSvg({
      ar,
      orientation,
      pageIndex,
      pageCount: pages.length,
      doc,
      rows: pages[pageIndex] ?? [],
      widthPx,
      heightPx,
      fontCss,
      logoUri,
      qrDataUri,
      colX,
      colW,
      tableTop,
      margin,
      fontSize,
      headerFont,
      headerH,
      lineH,
    });
    const png = new Resvg(svg, {
      fitTo: { mode: 'width', value: widthPx },
      font: {
        fontFiles,
        loadSystemFonts: true,
        defaultFontFamily: 'NotoNaskhReport',
      },
    })
      .render()
      .asPng();
    const jpeg = await sharp(png).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
    jpegPages.push({ jpeg, widthPx, heightPx });
  }

  const bytes = buildPdfFromJpegs(jpegPages, pagePt);
  const stampDay = doc.issuedAt.slice(0, 10);
  return {
    bytes,
    filename: `${doc.filenamePrefix || 'bhd-r-properties'}-${stampDay}-${orientation}.pdf`,
    mime: 'application/pdf',
  };
}
