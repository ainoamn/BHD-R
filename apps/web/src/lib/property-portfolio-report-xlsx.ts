/** Excel workbook for the owner property portfolio report, with letterhead rows. */

import { propertyReportZebra } from '@/lib/property-portfolio-report';
import { isListReportStatusHeader, listReportColumnWeights, listReportTone } from '@/lib/list-report';
import type { LeasingReportCell, LeasingReportSheet } from '@/lib/leasing-report-files';

function xml(value: LeasingReportCell): string {
  return (value == null ? '' : String(value)).replace(/[<>&"']/g, (character) => {
    const map: Record<string, string> = {
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      '"': '&quot;',
      "'": '&apos;',
    };
    return map[character]!;
  });
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(files: Array<{ name: string; body: Uint8Array }>): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  const enc = new TextEncoder();
  for (const file of files) {
    const name = enc.encode(file.name);
    const body = file.body;
    const checksum = crc32(body);
    const local = new Uint8Array(30);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, body.length, true);
    localView.setUint32(22, body.length, true);
    localView.setUint16(26, name.length, true);
    localParts.push(local, name, body);
    const central = new Uint8Array(46);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, body.length, true);
    centralView.setUint32(24, body.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    centralParts.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const total =
    localParts.reduce((sum, part) => sum + part.length, 0) +
    centralParts.reduce((sum, part) => sum + part.length, 0) +
    end.length;
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of [...localParts, ...centralParts, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function colLetter(index: number): string {
  return String.fromCharCode(65 + (index % 26));
}

function excelBodyStyle(input: {
  stripe: 'light' | 'dark';
  building: boolean;
  tone: ReturnType<typeof listReportTone>;
}): number {
  const toneOffset: Record<NonNullable<ReturnType<typeof listReportTone>>, number> = {
    rented: 0,
    vacant: 1,
    reserved: 2,
    ended: 3,
    sold: 4,
    active: 5,
    draft: 6,
    inactive: 7,
    archived: 8,
  };
  if (input.tone) {
    const base = input.stripe === 'dark' ? 14 : 5;
    return base + toneOffset[input.tone];
  }
  if (input.building) return input.stripe === 'dark' ? 24 : 23;
  return input.stripe === 'dark' ? 26 : 25;
}

function cell(row: number, column: number, value: LeasingReportCell, style?: number): string {
  const styleAttr = style != null ? ` s="${style}"` : '';
  return `<c r="${colLetter(column)}${row}" t="inlineStr"${styleAttr}><is><t>${xml(value)}</t></is></c>`;
}

export function renderPropertyPortfolioXlsx(input: {
  sheet: LeasingReportSheet;
  locale: 'ar' | 'en';
  issuedAt: string;
  printedBy: string;
  subtitle?: string;
  plainRows?: boolean;
}): Uint8Array {
  const ar = input.locale === 'ar';
  const issued = new Date(input.issuedAt).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const printedBy = input.printedBy.trim() || (ar ? 'مستخدم المنصة' : 'Platform user');
  const preamble: Array<{ values: string[]; style?: number }> = [
    { values: [ar ? 'BHD R · بن حمود للتطوير' : 'BHD R · Bin Hamood Development'], style: 2 },
    { values: [input.sheet.title], style: 2 },
    { values: [input.subtitle?.trim() || ''] },
    {
      values: [
        `${ar ? 'تاريخ الإصدار' : 'Issued'}: ${issued}`,
        `${ar ? 'طُبع بواسطة' : 'Printed by'}: ${printedBy}`,
      ],
      style: 3,
    },
    { values: [''] },
  ];
  const headerRow = preamble.length + 1;
  const rowsXml: string[] = [];
  preamble.forEach((row, index) => {
    const r = index + 1;
    rowsXml.push(
      `<row r="${r}">${row.values.map((value, column) => cell(r, column, value, row.style)).join('')}</row>`,
    );
  });
  rowsXml.push(
    `<row r="${headerRow}">${input.sheet.columns
      .map((value, column) => cell(headerRow, column, value, 1))
      .join('')}</row>`,
  );
  input.sheet.rows.forEach((row, index) => {
    const r = headerRow + 1 + index;
    const isBuilding =
      !input.plainRows &&
      (String(row[1] ?? row[0] ?? '') === 'مبنى' || String(row[1] ?? row[0] ?? '') === 'Building');
    const stripe = propertyReportZebra(index);
    rowsXml.push(
      `<row r="${r}">${row
        .map((value, column) => {
          const header = String(input.sheet.columns[column] ?? '');
          const tone = isListReportStatusHeader(header) ? listReportTone(String(value ?? '')) : null;
          const style = excelBodyStyle({ stripe, building: isBuilding, tone });
          return cell(r, column, value, style);
        })
        .join('')}</row>`,
    );
  });

  const rtl = ar ? ' rightToLeft="1"' : '';
  const colWeights = listReportColumnWeights(input.sheet.columns);
  const colsXml = `<cols>${colWeights
    .map((weight, index) => {
      const width = Math.max(10, Math.min(42, Math.round(weight * 140)));
      return `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`;
    })
    .join('')}</cols>`;
  const files: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="BHD R" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="13"><font/><font><b/><color rgb="FFFFFFFF"/></font><font><b/><sz val="14"/><color rgb="FF07543E"/></font><font><b/></font><font><b/><color rgb="FF1D4ED8"/></font><font><b/><color rgb="FF15803D"/></font><font><b/><color rgb="FFC2410C"/></font><font><b/><color rgb="FFDC2626"/></font><font><b/><color rgb="FF6D28D9"/></font><font><b/><color rgb="FF07543E"/></font><font><b/><color rgb="FF5B6B64"/></font><font><b/><color rgb="FF9A3412"/></font><font><b/><color rgb="FF6A7771"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF07543E"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF6F1"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3FAF6"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD5EADC"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="27"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fontId="2" applyFont="1"/><xf fontId="0" applyFont="1"/><xf fontId="3" fillId="3" applyFont="1" applyFill="1"/><xf fontId="4" fillId="4" applyFont="1" applyFill="1"/><xf fontId="5" fillId="4" applyFont="1" applyFill="1"/><xf fontId="6" fillId="4" applyFont="1" applyFill="1"/><xf fontId="7" fillId="4" applyFont="1" applyFill="1"/><xf fontId="8" fillId="4" applyFont="1" applyFill="1"/><xf fontId="9" fillId="4" applyFont="1" applyFill="1"/><xf fontId="10" fillId="4" applyFont="1" applyFill="1"/><xf fontId="11" fillId="4" applyFont="1" applyFill="1"/><xf fontId="12" fillId="4" applyFont="1" applyFill="1"/><xf fontId="4" fillId="5" applyFont="1" applyFill="1"/><xf fontId="5" fillId="5" applyFont="1" applyFill="1"/><xf fontId="6" fillId="5" applyFont="1" applyFill="1"/><xf fontId="7" fillId="5" applyFont="1" applyFill="1"/><xf fontId="8" fillId="5" applyFont="1" applyFill="1"/><xf fontId="9" fillId="5" applyFont="1" applyFill="1"/><xf fontId="10" fillId="5" applyFont="1" applyFill="1"/><xf fontId="11" fillId="5" applyFont="1" applyFill="1"/><xf fontId="12" fillId="5" applyFont="1" applyFill="1"/><xf fontId="3" fillId="4" applyFont="1" applyFill="1"/><xf fontId="3" fillId="5" applyFont="1" applyFill="1"/><xf fontId="0" fillId="4" applyFill="1"/><xf fontId="0" fillId="5" applyFill="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${rtl}/></sheetViews>${colsXml}<sheetData>${rowsXml.join('')}</sheetData></worksheet>`,
  };
  const enc = new TextEncoder();
  return zip(Object.entries(files).map(([name, body]) => ({ name, body: enc.encode(body) })));
}
