/**
 * Zero-dependency OOXML (.xlsx) workbook builder.
 *
 * Produces a standards-compliant ZIP archive (STORE method 0, CRC-32, UTF-8
 * flag bit 11) containing SpreadsheetML parts compatible with Microsoft Excel,
 * WPS Office, LibreOffice Calc, and Apple Numbers, running identically in
 * Cloudflare Workers and Node.js/Vitest.
 */

export type XlsxCellValue = string | number | boolean | null | undefined;

export interface XlsxSheetInput {
  sheetName: string;
  headers: string[];
  rows: XlsxCellValue[][];
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const TEXT_ENCODER = new TextEncoder();

const MIN_COL_WIDTH = 10;
const MAX_COL_WIDTH = 60;
const EXCEL_MAX_CELL_CHARS = 32767;
const ZIP_UTF8_FLAG = 0x0800;
const ZIP_VERSION = 20;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** Standard IEEE 802.3 CRC-32 checksum (unsigned 32-bit integer). */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Converts a 0-based column index to an Excel column letter (0 -> A, 25 -> Z, 26 -> AA). */
export function columnIndexToLetter(index: number): string {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`Column index must be a non-negative integer, received ${index}`);
  }
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

/**
 * Normalizes line endings and strips characters illegal in XML 1.0
 * (C0 control chars except TAB/LF, U+FFFE/U+FFFF, and unpaired UTF-16 surrogates).
 */
export function sanitizeXmlText(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, '\n');
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);

    // Preserve valid surrogate pairs; drop unpaired surrogates.
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < normalized.length) {
        const next = normalized.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          out += normalized[i] + normalized[i + 1];
          i++;
        }
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) {
      continue;
    }

    // Disallow XML 1.0 illegal control characters and non-characters.
    if (
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0xfffe ||
      code === 0xffff
    ) {
      continue;
    }

    out += normalized[i];
  }

  return out.length > EXCEL_MAX_CELL_CHARS ? out.slice(0, EXCEL_MAX_CELL_CHARS) : out;
}

/** Escapes text for safe inclusion in XML text nodes and attributes. */
export function escapeXml(raw: string): string {
  const clean = sanitizeXmlText(raw);
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Sanitizes an Excel worksheet name per OOXML rules (<=31 chars, no []:*?/\\). */
export function sanitizeSheetName(name: string): string {
  const cleaned = sanitizeXmlText(name)
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^'+|'+$/g, '')
    .slice(0, 31)
    .trim();
  return cleaned || 'Sheet1';
}

function cellToString(value: XlsxCellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

/** Estimates visual display width of a single line (counting wide CJK/fullwidth chars as 2). */
function estimateLineDisplayWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    const cp = ch.codePointAt(0) ?? 0;
    const isWide =
      (cp >= 0x1100 && cp <= 0x115f) ||
      (cp >= 0x2e80 && cp <= 0xa4cf) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x20000 && cp <= 0x3fffd);
    width += isWide ? 2 : 1;
  }
  return width;
}

function computeColumnWidths(headers: string[], rows: string[][]): number[] {
  const colCount = Math.max(
    headers.length,
    rows.reduce((max, row) => Math.max(max, row.length), 0)
  );
  const widths: number[] = [];

  for (let c = 0; c < colCount; c++) {
    let maxLineWidth = 0;
    const consider = (text: string) => {
      if (!text) return;
      for (const line of text.split('\n')) {
        const w = estimateLineDisplayWidth(line);
        if (w > maxLineWidth) maxLineWidth = w;
      }
    };

    consider(headers[c] ?? '');
    for (let r = 0; r < rows.length; r++) {
      consider(rows[r]?.[c] ?? '');
    }

    const padded = maxLineWidth + 3;
    const clamped = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, padded));
    widths.push(clamped);
  }

  return widths;
}

function buildContentTypesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    '</Types>',
  ].join('');
}

function buildRootRelsXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '</Relationships>',
  ].join('');
}

function buildWorkbookXml(sheetName: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets>',
    `<sheet name="${escapeXml(sanitizeSheetName(sheetName))}" sheetId="1" r:id="rId1"/>`,
    '</sheets>',
    '</workbook>',
  ].join('');
}

function buildWorkbookRelsXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '</Relationships>',
  ].join('');
}

function buildStylesXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    '<fonts count="2">',
    '<font><sz val="11"/><color theme="1"/><name val="Calibri"/></font>',
    '<font><b/><sz val="11"/><color rgb="FF1F2937"/><name val="Calibri"/></font>',
    '</fonts>',
    '<fills count="3">',
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    '<fill><patternFill patternType="solid"><fgColor rgb="FFEFF3F8"/><bgColor indexed="64"/></patternFill></fill>',
    '</fills>',
    '<borders count="2">',
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>',
    '</borders>',
    '<cellStyleXfs count="1">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>',
    '</cellStyleXfs>',
    '<cellXfs count="3">',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>',
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
    '</cellXfs>',
    '<cellStyles count="1">',
    '<cellStyle name="Normal" xfId="0" builtinId="0"/>',
    '</cellStyles>',
    '</styleSheet>',
  ].join('');
}

function buildInlineCellXml(colIdx: number, rowNum: number, value: string, styleIdx: number): string {
  const ref = `${columnIndexToLetter(colIdx)}${rowNum}`;
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function buildWorksheetXml(headers: string[], rows: string[][]): string {
  const colWidths = computeColumnWidths(headers, rows);
  const colCount = colWidths.length;
  const totalRows = 1 + rows.length;

  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  ];

  if (colCount > 0) {
    const lastCol = columnIndexToLetter(colCount - 1);
    parts.push(`<dimension ref="A1:${lastCol}${totalRows}"/>`);
  }

  parts.push(
    '<sheetViews>',
    '<sheetView workbookViewId="0">',
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
    '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>',
    '</sheetView>',
    '</sheetViews>',
    '<sheetFormatPr defaultRowHeight="15"/>'
  );

  if (colCount > 0) {
    parts.push('<cols>');
    for (let c = 0; c < colCount; c++) {
      parts.push(`<col min="${c + 1}" max="${c + 1}" width="${colWidths[c]}" customWidth="1"/>`);
    }
    parts.push('</cols>');
  }

  parts.push('<sheetData>');

  // Row 1: Header row (style 1 = bold + light fill + subtle bottom border)
  parts.push('<row r="1" ht="24" customHeight="1">');
  for (let c = 0; c < colCount; c++) {
    parts.push(buildInlineCellXml(c, 1, headers[c] ?? '', 1));
  }
  parts.push('</row>');

  // Rows 2..N+1: Data rows (style 2 = wrapText + vertical top)
  for (let r = 0; r < rows.length; r++) {
    const rowNum = r + 2;
    const row = rows[r] ?? [];
    parts.push(`<row r="${rowNum}">`);
    for (let c = 0; c < colCount; c++) {
      parts.push(buildInlineCellXml(c, rowNum, row[c] ?? '', 2));
    }
    parts.push('</row>');
  }

  parts.push('</sheetData>', '</worksheet>');
  return parts.join('');
}

function getDosTimestamp(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(date.getUTCFullYear(), 1980);
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();

  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | ((seconds >> 1) & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/** Builds a valid STORE-mode ZIP archive with CRC-32 checksums and UTF-8 bit 11 set. */
function buildZip(entries: ZipEntry[], now = new Date()): Uint8Array<ArrayBuffer> {
  const { dosTime, dosDate } = getDosTimestamp(now);

  const prepared = entries.map((entry) => {
    const nameBytes = TEXT_ENCODER.encode(entry.name);
    const checksum = crc32(entry.data);
    return {
      nameBytes,
      data: entry.data,
      crc: checksum,
      localHeaderOffset: 0,
    };
  });

  let localSectionSize = 0;
  let centralDirSize = 0;
  for (const item of prepared) {
    item.localHeaderOffset = localSectionSize;
    localSectionSize += 30 + item.nameBytes.length + item.data.length;
    centralDirSize += 46 + item.nameBytes.length;
  }

  const totalSize = localSectionSize + centralDirSize + 22;
  const buffer = new ArrayBuffer(totalSize);
  const out = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // 1. Local file headers + payloads
  let offset = 0;
  for (const item of prepared) {
    view.setUint32(offset, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, ZIP_VERSION, true); // Version needed to extract (2.0)
    view.setUint16(offset + 6, ZIP_UTF8_FLAG, true); // General purpose bit flag (UTF-8)
    view.setUint16(offset + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(offset + 10, dosTime, true);
    view.setUint16(offset + 12, dosDate, true);
    view.setUint32(offset + 14, item.crc, true);
    view.setUint32(offset + 18, item.data.length, true); // Compressed size
    view.setUint32(offset + 22, item.data.length, true); // Uncompressed size
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true); // Extra field length
    offset += 30;

    out.set(item.nameBytes, offset);
    offset += item.nameBytes.length;

    out.set(item.data, offset);
    offset += item.data.length;
  }

  // 2. Central directory headers
  const centralDirOffset = offset;
  for (const item of prepared) {
    view.setUint32(offset, 0x02014b50, true); // Central directory signature
    view.setUint16(offset + 4, ZIP_VERSION, true); // Version made by
    view.setUint16(offset + 6, ZIP_VERSION, true); // Version needed to extract
    view.setUint16(offset + 8, ZIP_UTF8_FLAG, true); // General purpose bit flag (UTF-8)
    view.setUint16(offset + 10, 0, true); // Compression method: 0 (STORE)
    view.setUint16(offset + 12, dosTime, true);
    view.setUint16(offset + 14, dosDate, true);
    view.setUint32(offset + 16, item.crc, true);
    view.setUint32(offset + 20, item.data.length, true); // Compressed size
    view.setUint32(offset + 24, item.data.length, true); // Uncompressed size
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true); // Extra field length
    view.setUint16(offset + 32, 0, true); // File comment length
    view.setUint16(offset + 34, 0, true); // Disk number start
    view.setUint16(offset + 36, 0, true); // Internal file attributes
    view.setUint32(offset + 38, 0, true); // External file attributes
    view.setUint32(offset + 42, item.localHeaderOffset, true);
    offset += 46;

    out.set(item.nameBytes, offset);
    offset += item.nameBytes.length;
  }

  // 3. End of Central Directory (EOCD)
  view.setUint32(offset, 0x06054b50, true); // EOCD signature
  view.setUint16(offset + 4, 0, true); // Number of this disk
  view.setUint16(offset + 6, 0, true); // Disk with start of central directory
  view.setUint16(offset + 8, prepared.length, true); // Entries on this disk
  view.setUint16(offset + 10, prepared.length, true); // Total entries
  view.setUint32(offset + 12, centralDirSize, true);
  view.setUint32(offset + 16, centralDirOffset, true);
  view.setUint16(offset + 20, 0, true); // Comment length

  return out;
}

/** Builds a single-sheet OOXML .xlsx workbook as a Uint8Array. */
export function buildXlsx(input: XlsxSheetInput): Uint8Array<ArrayBuffer> {
  const normalizedHeaders = input.headers.map((h) => cellToString(h));
  const normalizedRows = input.rows.map((row) => row.map((cell) => cellToString(cell)));

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: TEXT_ENCODER.encode(buildContentTypesXml()) },
    { name: '_rels/.rels', data: TEXT_ENCODER.encode(buildRootRelsXml()) },
    { name: 'xl/workbook.xml', data: TEXT_ENCODER.encode(buildWorkbookXml(input.sheetName)) },
    { name: 'xl/_rels/workbook.xml.rels', data: TEXT_ENCODER.encode(buildWorkbookRelsXml()) },
    { name: 'xl/styles.xml', data: TEXT_ENCODER.encode(buildStylesXml()) },
    {
      name: 'xl/worksheets/sheet1.xml',
      data: TEXT_ENCODER.encode(buildWorksheetXml(normalizedHeaders, normalizedRows)),
    },
  ];

  return buildZip(entries);
}
