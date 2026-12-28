import 'server-only';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import type { FinancialDocument } from '@/lib/financial-documents-neon';
import { buildPdfFromJpegs } from '@/lib/leasing-report-pdf';
import { serverBrandedQrSvg } from '@/lib/qr-branded';
import { publicWebOrigin } from '@/lib/seo';

const W = 794;
const H = 1123;
const SCALE = 1.6;

function xml(value: string): string {
  return Array.from(value)
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code >= 32 || code === 9 || code === 10 || code === 13;
    })
    .join('')
    .replace(/[<>&"']/g, (c) => {
      return ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!;
    });
}

function locate(relative: string[]): string | null {
  for (const base of [process.cwd(), path.join(process.cwd(), 'apps/web')]) {
    for (const item of relative) {
      const full = path.join(base, item);
      if (existsSync(full)) return full;
    }
  }
  return null;
}

function wrap(value: string, max: number): string[] {
  const words = value.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';
  for (let word of words) {
    while (word.length > max) {
      if (current) {
        lines.push(current);
        current = '';
      }
      lines.push(word.slice(0, max));
      word = word.slice(max);
    }
    if (!current) current = word;
    else if (current.length + 1 + word.length <= max) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : ['—'];
}

function right(value: string, x: number, y: number, size = 14, bold = false, color = '#1f2a24') {
  const arabic = /[\u0600-\u06FF]/.test(value);
  if (!arabic) {
    return `<text x="${x}" y="${y}" text-anchor="end" direction="ltr" font-family="Noto Sans, sans-serif" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="${color}">${xml(value)}</text>`;
  }
  return `<text x="${x}" y="${y}" text-anchor="end" direction="rtl" font-family="Noto Naskh Arabic, Noto Sans, sans-serif" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="${color}">${xml(value)}</text>`;
}

function center(value: string, x: number, y: number, size = 14, bold = false, color = '#1f2a24') {
  const arabic = /[\u0600-\u06FF]/.test(value);
  return `<text x="${x}" y="${y}" text-anchor="middle" direction="${arabic ? 'rtl' : 'ltr'}" font-family="${arabic ? 'Noto Naskh Arabic, Noto Sans' : 'Noto Sans'}, sans-serif" font-size="${size}" font-weight="${bold ? 700 : 400}" fill="${color}">${xml(value)}</text>`;
}

export async function renderFinancialDocumentPdf(
  doc: FinancialDocument,
): Promise<{ bytes: Uint8Array; filename: string }> {
  const fontFiles = [
    'NotoNaskhArabic-Bold.ttf',
    'NotoNaskhArabic-Regular.ttf',
    'NotoSans-Bold.ttf',
    'NotoSans-Regular.ttf',
  ]
    .map((name) => locate([`assets/fonts/${name}`, `public/fonts/${name}`]))
    .filter((file): file is string => Boolean(file));
  if (!fontFiles.length) throw new Error('report_fonts_missing');
  const symbolFile = locate(['public/brand/bhd-official-symbol.svg']);
  const symbol = symbolFile
    ? `data:image/svg+xml;base64,${readFileSync(symbolFile).toString('base64')}`
    : null;
  const qr = await serverBrandedQrSvg(`${publicWebOrigin()}/ar/portal`, {
    width: 180,
    dark: '#10372a',
    light: '#fffdf7',
  });
  const qrUri = `data:image/svg+xml;base64,${Buffer.from(qr).toString('base64')}`;
  const titleAr = doc.kind === 'receipt' ? 'إيصال قبض' : 'فاتورة';
  const titleEn = doc.kind === 'receipt' ? 'Payment receipt' : 'Invoice';

  type Block = { svg: (y: number) => string; height: number };
  const blocks: Block[] = [];
  const makeRow = (
    row: { ar: string; en: string; value: string },
    index: number,
    total = false,
  ): Block => {
    const lines = wrap(row.value, 58);
    const height = Math.max(48, lines.length * 21 + 18);
    return {
      height,
      svg: (y) => `
        <rect x="48" y="${y}" width="698" height="${height}" fill="${total ? '#f3efe3' : index % 2 ? '#fffdf7' : '#f7f5ed'}" stroke="#d9c59c" stroke-width="0.7"/>
        <line x1="526" y1="${y}" x2="526" y2="${y + height}" stroke="#d9c59c" stroke-width="0.7"/>
        ${right(row.ar, 732, y + 21, 13, true, '#10372a')}
        ${right(row.en, 732, y + 38, 10, false, '#5f6b64')}
        ${lines.map((line, i) => right(line, 510, y + 27 + i * 21, 14, total)).join('')}
      `,
    };
  };
  doc.rows.forEach((row, index) => blocks.push(makeRow(row, index)));
  blocks.push({ height: 18, svg: () => '' });
  doc.totals.forEach((row, index) => blocks.push(makeRow(row, index, true)));
  if (doc.note) {
    const note = doc.note;
    blocks.push({
      height: 64,
      svg: (y) =>
        note
          .split(' / ')
          .map((part, i) => right(part, 746, y + 28 + i * 21, 12, false, '#a12a2a'))
          .join(''),
    });
  }

  const pages: Block[][] = [[]];
  let used = 0;
  const capacity = 700;
  for (const block of blocks) {
    if (used + block.height > capacity && pages.at(-1)!.length) {
      pages.push([]);
      used = 0;
    }
    pages.at(-1)!.push(block);
    used += block.height;
  }

  const sealColor = doc.cancelled ? '#a12a2a' : '#0b623c';
  const images: Array<{ jpeg: Buffer; widthPx: number; heightPx: number }> = [];
  for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
    let y = 245;
    const body = pages[pageIndex]!
      .map((block) => {
        const svg = block.svg(y);
        y += block.height;
        return svg;
      })
      .join('');
    const last = pageIndex === pages.length - 1;
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="#fffdf7"/>
<rect x="22" y="22" width="${W - 44}" height="${H - 44}" fill="none" stroke="#a8834a" stroke-width="1.5"/>
<rect x="27" y="27" width="${W - 54}" height="${H - 54}" fill="none" stroke="#d9c59c" stroke-width="0.7"/>
${symbol ? `<image href="${symbol}" x="${W / 2 - 130}" y="${H / 2 - 130}" width="260" height="260" opacity="0.035"/>` : ''}
${symbol ? `<image href="${symbol}" x="680" y="43" width="64" height="64" preserveAspectRatio="xMidYMid meet"/>` : ''}
${right(doc.issuer, 666, 70, 20, true, '#10372a')}
${right('شركة بن حمود للتطوير — BHD R', 666, 96, 12, false, '#5f6b64')}
<text x="48" y="70" text-anchor="start" font-family="Noto Sans, sans-serif" font-size="13" fill="#10372a">Bin Hamood Development</text>
<line x1="48" y1="120" x2="746" y2="120" stroke="#a8834a"/>
${center(titleAr, W / 2, 151, 25, true, '#10372a')}
${center(titleEn, W / 2, 173, 12, false, '#5f6b64')}
<rect x="48" y="188" width="698" height="43" fill="#10372a"/>
${right('رقم المستند:', 736, 214, 12, true, '#fffdf7')}
<text x="662" y="214" text-anchor="end" direction="ltr" font-family="Noto Sans, sans-serif" font-size="${doc.number.length > 24 ? 9 : 11}" font-weight="700" fill="#fffdf7">${xml(doc.number)}</text>
${right('التاريخ:', 490, 214, 12, false, '#fffdf7')}
<text x="440" y="214" text-anchor="end" direction="ltr" font-family="Noto Sans, sans-serif" font-size="12" fill="#fffdf7">${xml(doc.date)}</text>
${center(`الحالة: ${doc.statusAr}`, 164, 214, 12, false, '#fffdf7')}
${body}
${
  last
    ? `<image href="${qrUri}" x="48" y="958" width="88" height="88"/>
       <g transform="rotate(-12 650 1000)">
         <circle cx="650" cy="1000" r="43" fill="none" stroke="${sealColor}" stroke-width="1.5"/>
         <circle cx="650" cy="1000" r="38" fill="none" stroke="${sealColor}" stroke-width="0.7"/>
         ${center('BHD R', 650, 989, 13, true, sealColor)}
         ${center(doc.statusAr, 650, 1007, 11, true, sealColor)}
         ${center('مستند إلكتروني', 650, 1022, 9, false, sealColor)}
       </g>`
    : ''
}
<line x1="48" y1="1060" x2="746" y2="1060" stroke="#a8834a"/>
${center(`${titleAr} / ${titleEn} — ${doc.number}`, W / 2, 1079, 11, false, '#5f6b64')}
${center(`BHD R — r.bhd-om.com — ${pageIndex + 1} / ${pages.length}`, W / 2, 1095, 10, false, '#5f6b64')}
</svg>`;
    const widthPx = Math.round(W * SCALE);
    const heightPx = Math.round(H * SCALE);
    const png = new Resvg(svg, {
      fitTo: { mode: 'width', value: widthPx },
      font: {
        fontFiles,
        loadSystemFonts: false,
        defaultFontFamily: 'Noto Naskh Arabic',
      },
    })
      .render()
      .asPng();
    const jpeg = await sharp(png).jpeg({ quality: 88 }).toBuffer();
    images.push({ jpeg, widthPx, heightPx });
  }
  const filename = `${doc.kind}-${doc.number.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
  return {
    bytes: buildPdfFromJpegs(images, { w: 595.28, h: 841.89 }),
    filename,
  };
}
