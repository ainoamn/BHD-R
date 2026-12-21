import 'server-only';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import type { PropertyReportKpis } from '@/lib/property-portfolio-report';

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

function wrapLines(value: string, max: number, maxLines: number): string[] {
  const text = value.trim() || '—';
  if (text.length <= max) return [text];
  const lines: string[] = [];
  let rest = text;
  while (rest && lines.length < maxLines) {
    if (rest.length <= max || lines.length === maxLines - 1) {
      lines.push(lines.length === maxLines - 1 ? truncate(rest, max) : rest);
      break;
    }
    let cut = rest.lastIndexOf(' ', max);
    if (cut < Math.floor(max * 0.45)) cut = max;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return lines.length ? lines : ['—'];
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

function columnWeights(count: number, orientation: PropertyPdfOrientation): number[] {
  if (count === 7) {
    return orientation === 'landscape'
      ? [0.08, 0.2, 0.13, 0.15, 0.13, 0.16, 0.15]
      : [0.1, 0.22, 0.13, 0.15, 0.13, 0.14, 0.13];
  }
  if (count <= 0) return [];
  const even = 1 / count;
  return Array.from({ length: count }, () => even);
}

type LaidRow = {
  cells: string[][];
  kind: 'building' | 'unit';
  height: number;
};

function layoutRows(
  rows: string[][],
  rowKinds: Array<'building' | 'unit'>,
  colW: number[],
  fontSize: number,
  baseH: number,
): LaidRow[] {
  return rows.map((row, index) => {
    const cells = row.map((value, col) => {
      const max = Math.max(8, Math.floor((colW[col] ?? 80) / (fontSize * 0.62)));
      const wrap = col === 1 || col === 2 || col === 3 || col === 5 || col === 6;
      return wrap ? wrapLines(String(value ?? ''), max, 2) : [truncate(String(value ?? ''), max)];
    });
    const lines = Math.max(1, ...cells.map((item) => item.length));
    return {
      cells,
      kind: rowKinds[index] ?? 'building',
      height: lines > 1 ? baseH + 14 : baseH,
    };
  });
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
  colX: number[];
  colW: number[];
  tableTop: number;
  margin: number;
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
    colX,
    colW,
    tableTop,
    margin,
  } = input;
  const contentW = widthPx - margin * 2;
  const dir = ar ? 'rtl' : 'ltr';
  const fontSize = orientation === 'landscape' ? 12 : 11;
  const headerFont = orientation === 'landscape' ? 12 : 11;
  const rowH = orientation === 'landscape' ? 28 : 30;
  const firstPage = pageIndex === 0;
  const printedBy = doc.printedBy.trim() || (ar ? 'مستخدم المنصة' : 'Platform user');

  const clipDefs = doc.columns
    .map((_, i) => `<clipPath id="h${pageIndex}-${i}"><rect x="${colX[i]}" y="${tableTop}" width="${colW[i]}" height="${rowH}"/></clipPath>`)
    .join('');
  const headerCells = doc.columns
    .map((label, i) => {
      const pad = 8;
      const x = ar ? colX[i]! + colW[i]! - pad : colX[i]! + pad;
      return `<rect x="${colX[i]}" y="${tableTop}" width="${colW[i]}" height="${rowH}" fill="#07543E"/><text clip-path="url(#h${pageIndex}-${i})" x="${x}" y="${tableTop + rowH * 0.68}" text-anchor="${ar ? 'end' : 'start'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="${headerFont}" font-weight="700" fill="#ffffff">${escapeXml(label)}</text>`;
    })
    .join('');

  let y = tableTop + rowH;
  const bodyClip: string[] = [];
  const bodyRows = rows
    .map((row, rowIndex) => {
      const bg = row.kind === 'building' ? '#e7f3ec' : '#ffffff';
      const weight = row.kind === 'building' ? 700 : 400;
      const fill = row.kind === 'building' ? '#12201a' : '#33443c';
      const block =
        `<rect x="${margin}" y="${y}" width="${contentW}" height="${row.height}" fill="${bg}"/>` +
        doc.columns
          .map((_, i) => {
            bodyClip.push(
              `<clipPath id="b${pageIndex}-${rowIndex}-${i}"><rect x="${colX[i]}" y="${y}" width="${colW[i]}" height="${row.height}"/></clipPath>`,
            );
            const pad = i === 1 && row.kind === 'unit' ? 18 : 8;
            const x = ar ? colX[i]! + colW[i]! - pad : colX[i]! + pad;
            return row.cells[i]!
              .map((line, lineIndex) => {
                const ty = y + 18 + lineIndex * 14;
                return `<text clip-path="url(#b${pageIndex}-${rowIndex}-${i})" x="${x}" y="${ty}" text-anchor="${ar ? 'end' : 'start'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${escapeXml(line)}</text>`;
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
  <rect x="${ar ? margin : widthPx - margin - 250}" y="${margin + 4}" width="250" height="70" rx="8" fill="#f4faf6" stroke="#d5e0da"/>
  <text x="${ar ? margin + 12 : widthPx - margin - 12}" y="${margin + 24}" text-anchor="${ar ? 'start' : 'end'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" fill="#33443c">${ar ? 'تاريخ الإصدار' : 'Issued'}: ${escapeXml(stamp(doc.issuedAt, ar))}</text>
  <text x="${ar ? margin + 12 : widthPx - margin - 12}" y="${margin + 44}" text-anchor="${ar ? 'start' : 'end'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" fill="#33443c">${ar ? 'طُبع بواسطة' : 'Printed by'}: ${escapeXml(truncate(printedBy, 28))}</text>
  <text x="${ar ? margin + 12 : widthPx - margin - 12}" y="${margin + 64}" text-anchor="${ar ? 'start' : 'end'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" fill="#33443c">${doc.rows.length} ${ar ? 'سجل' : 'rows'} · ${ar ? 'مسقط' : 'Muscat'}</text>
  <rect x="${margin}" y="${margin + 86}" width="${contentW}" height="40" rx="8" fill="#f7fbf9" stroke="#dce8e2"/>
  ${kpiText(doc.kpis, ar, margin, contentW, margin + 86, dir)}`
    : `${logo}
  <text x="${titleX}" y="${margin + 26}" text-anchor="${titleAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="16" font-weight="700" fill="#12201a">${escapeXml(truncate(doc.title, 42))}</text>
  <text x="${metaX}" y="${margin + 26}" text-anchor="${metaAnchor}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" fill="#4b5d55">${escapeXml(stamp(doc.issuedAt, ar))} · ${escapeXml(truncate(printedBy, 22))}</text>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">
  <defs>
    <style><![CDATA[
    ${fontCss}
    text { font-family: ${REPORT_FONT_STACK}; }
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
  <text x="${ar ? widthPx - margin : margin}" y="${heightPx - margin - 10}" text-anchor="${ar ? 'end' : 'start'}" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="11" font-weight="400" fill="#6a7771">${ar ? 'صدر إلكترونياً من منصة BHD R — بن حمود للتطوير.' : 'Issued electronically by BHD R — Bin Hamood Development.'}</text>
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
): string {
  const items = [
    [ar ? 'المباني' : 'Buildings', String(kpis.buildings)],
    [ar ? 'الوحدات' : 'Units', String(kpis.units)],
    [ar ? 'مؤجر' : 'Rented', String(kpis.rented)],
    [ar ? 'شاغر' : 'Vacant', String(kpis.vacant)],
  ];
  const slot = contentW / items.length;
  return items
    .map((item, index) => {
      const cx = margin + slot * index + slot / 2;
      return `<text x="${cx}" y="${top + 16}" text-anchor="middle" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="10" fill="#5b6b64">${escapeXml(item[0]!)}</text>
      <text x="${cx}" y="${top + 33}" text-anchor="middle" direction="${dir}" font-family="${REPORT_FONT_STACK}" font-size="14" font-weight="700" fill="#07543e">${escapeXml(item[1]!)}</text>`;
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
  const margin = orientation === 'landscape' ? 28 : 32;
  const firstHeaderH = orientation === 'landscape' ? 146 : 158;
  const nextHeaderH = 52;
  const footerH = 44;
  const rowH = orientation === 'landscape' ? 28 : 30;
  const contentW = widthPx - margin * 2;
  const weights = columnWeights(doc.columns.length, orientation);
  const colX: number[] = [];
  const colW: number[] = [];
  if (ar) {
    let cursor = widthPx - margin;
    for (let i = 0; i < weights.length; i += 1) {
      const w = contentW * weights[i]!;
      cursor -= w;
      colX.push(cursor);
      colW.push(w);
    }
  } else {
    let x = margin;
    for (let i = 0; i < weights.length; i += 1) {
      const w = contentW * weights[i]!;
      colX.push(x);
      colW.push(w);
      x += w;
    }
  }
  const fontSize = orientation === 'landscape' ? 12 : 11;
  const laid = layoutRows(
    doc.rows.map((row) => row.map((cell) => (cell == null ? '' : String(cell)))),
    doc.rowKinds,
    colW,
    fontSize,
    rowH,
  );
  const firstUsable = heightPx - margin * 2 - firstHeaderH - footerH - rowH;
  const nextUsable = heightPx - margin * 2 - nextHeaderH - footerH - rowH;
  const pages = paginate(laid, firstUsable, nextUsable);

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
      colX,
      colW,
      tableTop,
      margin,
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
    filename: `bhd-r-properties-${stampDay}-${orientation}.pdf`,
    mime: 'application/pdf',
  };
}
