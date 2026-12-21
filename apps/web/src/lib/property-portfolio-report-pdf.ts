import 'server-only';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import type { LeasingReportSheet } from '@/lib/leasing-report-files';

export type PropertyPdfOrientation = 'portrait' | 'landscape';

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

function logoDataUri(): string | null {
  const candidates = [
    path.join(process.cwd(), 'public/brand/bhd-email-logo.png'),
    path.join(process.cwd(), 'apps/web/public/brand/bhd-email-logo.png'),
    path.join(MODULE_DIR, '../../public/brand/bhd-email-logo.png'),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    return `data:image/png;base64,${readFileSync(file).toString('base64')}`;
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

function columnWeights(count: number): number[] {
  if (count <= 0) return [];
  const even = 1 / count;
  return Array.from({ length: count }, () => even);
}

function buildPageSvg(input: {
  ar: boolean;
  orientation: PropertyPdfOrientation;
  pageIndex: number;
  pageCount: number;
  title: string;
  issuedAt: string;
  rowCount: number;
  columns: string[];
  rows: string[][];
  widthPx: number;
  heightPx: number;
  fontCss: string;
  logoUri: string | null;
}): string {
  const {
    ar,
    orientation,
    pageIndex,
    pageCount,
    title,
    issuedAt,
    rowCount,
    columns,
    rows,
    widthPx,
    heightPx,
    fontCss,
    logoUri,
  } = input;
  const margin = orientation === 'landscape' ? 28 : 32;
  const contentW = widthPx - margin * 2;
  const headerH = orientation === 'landscape' ? 118 : 132;
  const footerH = 52;
  const tableTop = margin + headerH;
  const weights = columnWeights(columns.length);
  const fontSize = orientation === 'landscape' ? 11 : 10;
  const headerFont = orientation === 'landscape' ? 11 : 10;
  const rowH = orientation === 'landscape' ? 24 : 26;
  const maxChars = orientation === 'landscape' ? 16 : 12;

  let x = margin;
  const colX: number[] = [];
  const colW: number[] = [];
  for (let i = 0; i < weights.length; i += 1) {
    const w = contentW * weights[i]!;
    colX.push(x);
    colW.push(w);
    x += w;
  }

  const dir = ar ? 'rtl' : 'ltr';
  const headerCells = columns
    .map((label, i) => {
      const cx = colX[i]! + colW[i]! / 2;
      return `<rect x="${colX[i]}" y="${tableTop}" width="${colW[i]}" height="${rowH}" fill="#07543E"/><text x="${cx}" y="${tableTop + rowH * 0.68}" text-anchor="middle" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="${headerFont}" font-weight="700" fill="#ffffff">${escapeXml(label)}</text>`;
    })
    .join('');

  const bodyRows = rows
    .map((row, rowIndex) => {
      const y = tableTop + rowH * (rowIndex + 1);
      const bg = rowIndex % 2 === 0 ? '#f4faf6' : '#ffffff';
      return (
        `<rect x="${margin}" y="${y}" width="${contentW}" height="${rowH}" fill="${bg}"/>` +
        columns
          .map((_, i) => {
            const cx = colX[i]! + colW[i]! / 2;
            const text = truncate(String(row[i] ?? ''), maxChars);
            return `<text x="${cx}" y="${y + rowH * 0.68}" text-anchor="middle" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="${fontSize}" font-weight="400" fill="#1f2924">${escapeXml(text)}</text>`;
          })
          .join('')
      );
    })
    .join('');

  const gridLines = Array.from({ length: rows.length + 2 }, (_, i) => {
    const y = tableTop + rowH * i;
    return `<line x1="${margin}" y1="${y}" x2="${margin + contentW}" y2="${y}" stroke="#c5d5cc" stroke-width="1"/>`;
  }).join('');

  const logo = logoUri
    ? `<image href="${logoUri}" x="${ar ? widthPx - margin - 150 : margin}" y="${margin}" width="140" height="42" preserveAspectRatio="xMidYMid meet"/>`
    : '';
  const titleX = ar ? widthPx - margin - 164 : margin + 156;
  const titleAnchor = ar ? 'end' : 'start';
  const meta = `${ar ? 'تاريخ الإصدار' : 'Issued'} · ${stamp(issuedAt, ar)} · ${rowCount} ${ar ? 'سجل' : 'rows'} · ${ar ? 'صفحة' : 'Page'} ${pageIndex + 1} / ${pageCount}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">
  <defs><style><![CDATA[
    ${fontCss}
    text { font-family: ${REPORT_FONT_STACK}; }
  ]]></style></defs>
  <rect width="100%" height="100%" fill="#ffffff"/>
  <rect x="0" y="0" width="${widthPx}" height="8" fill="#07543E"/>
  ${logo}
  <text x="${titleX}" y="${margin + 24}" text-anchor="${titleAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="13" font-weight="700" fill="#0b7a74">BHD R · ${ar ? 'تقرير رسمي' : 'Official report'}</text>
  <text x="${titleX}" y="${margin + 50}" text-anchor="${titleAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="${orientation === 'landscape' ? 22 : 18}" font-weight="700" fill="#12201a">${escapeXml(title)}</text>
  <text x="${titleX}" y="${margin + 74}" text-anchor="${titleAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="12" font-weight="400" fill="#4b5d55">${escapeXml(meta)}</text>
  ${headerCells}
  ${bodyRows}
  ${gridLines}
  <line x1="${margin}" y1="${heightPx - margin - footerH + 8}" x2="${margin + contentW}" y2="${heightPx - margin - footerH + 8}" stroke="#d5e0da" stroke-width="1"/>
  <text x="${ar ? widthPx - margin : margin}" y="${heightPx - margin - 16}" text-anchor="${ar ? 'end' : 'start'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" font-weight="400" fill="#6a7771">${ar ? 'صدر إلكترونياً من منصة BHD R — بن حمود للتطوير.' : 'Issued electronically by BHD R — Bin Hamood Development.'}</text>
</svg>`;
}

export async function renderPropertyPortfolioPdf(
  sheet: LeasingReportSheet,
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
  const logoUri = logoDataUri();
  const issuedAt = new Date().toISOString();
  const margin = orientation === 'landscape' ? 28 : 32;
  const headerH = orientation === 'landscape' ? 118 : 132;
  const footerH = 52;
  const rowH = orientation === 'landscape' ? 24 : 26;
  const usable = heightPx - margin * 2 - headerH - footerH - rowH;
  const rowsPerPage = Math.max(4, Math.floor(usable / rowH));
  const allRows = sheet.rows.map((row) => row.map((cell) => (cell == null ? '' : String(cell))));
  const pageCount = Math.max(1, Math.ceil(allRows.length / rowsPerPage));

  const jpegPages: Array<{ jpeg: Buffer; widthPx: number; heightPx: number }> = [];
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const slice = allRows.slice(pageIndex * rowsPerPage, (pageIndex + 1) * rowsPerPage);
    const svg = buildPageSvg({
      ar,
      orientation,
      pageIndex,
      pageCount,
      title: sheet.title,
      issuedAt,
      rowCount: allRows.length,
      columns: sheet.columns,
      rows: slice,
      widthPx,
      heightPx,
      fontCss,
      logoUri,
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
    const jpeg = await sharp(png).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
    jpegPages.push({ jpeg, widthPx, heightPx });
  }

  const bytes = buildPdfFromJpegs(jpegPages, pagePt);
  const stampDay = issuedAt.slice(0, 10);
  return {
    bytes,
    filename: `bhd-r-properties-${stampDay}-${orientation}.pdf`,
    mime: 'application/pdf',
  };
}
