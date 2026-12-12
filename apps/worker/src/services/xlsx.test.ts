import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { AppBindings } from '../env';
import { createApp } from '../index';
import { hashPassword } from './crypto';
import {
  buildXlsx,
  columnIndexToLetter,
  crc32,
  escapeXml,
  sanitizeSheetName,
  sanitizeXmlText,
} from './xlsx';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: typeof DatabaseSyncType };

const TEXT_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
const TEXT_ENCODER = new TextEncoder();

interface ParsedZipEntry {
  name: string;
  flagsLocal: number;
  flagsCentral: number;
  methodLocal: number;
  methodCentral: number;
  crcLocal: number;
  crcCentral: number;
  computedCrc: number;
  compressedSize: number;
  uncompressedSize: number;
  data: Uint8Array;
  text: string;
}

/**
 * Independent ZIP parser used to verify EOCD, Central Directory, Local File
 * Headers, STORE payloads, UTF-8 flags, and CRC-32 integrity.
 */
function parseZip(bytes: Uint8Array): Map<string, ParsedZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (EOCD)
  expect(bytes.length).toBeGreaterThanOrEqual(22);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  expect(eocdOffset).toBeGreaterThan(0);

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  expect(centralDirOffset + centralDirSize).toBe(eocdOffset);

  const entries = new Map<string, ParsedZipEntry>();
  let cdPos = centralDirOffset;

  for (let i = 0; i < totalEntries; i++) {
    expect(view.getUint32(cdPos, true)).toBe(0x02014b50);
    const flagsCentral = view.getUint16(cdPos + 8, true);
    const methodCentral = view.getUint16(cdPos + 10, true);
    const crcCentral = view.getUint32(cdPos + 16, true);
    const compSizeCentral = view.getUint32(cdPos + 20, true);
    const uncompSizeCentral = view.getUint32(cdPos + 24, true);
    const nameLenCentral = view.getUint16(cdPos + 28, true);
    const extraLenCentral = view.getUint16(cdPos + 30, true);
    const commentLenCentral = view.getUint16(cdPos + 32, true);
    const localHeaderOffset = view.getUint32(cdPos + 42, true);

    const nameCentral = TEXT_DECODER.decode(
      bytes.subarray(cdPos + 46, cdPos + 46 + nameLenCentral)
    );
    cdPos += 46 + nameLenCentral + extraLenCentral + commentLenCentral;

    // Verify corresponding Local File Header
    expect(view.getUint32(localHeaderOffset, true)).toBe(0x04034b50);
    const flagsLocal = view.getUint16(localHeaderOffset + 6, true);
    const methodLocal = view.getUint16(localHeaderOffset + 8, true);
    const crcLocal = view.getUint32(localHeaderOffset + 14, true);
    const compSizeLocal = view.getUint32(localHeaderOffset + 18, true);
    const uncompSizeLocal = view.getUint32(localHeaderOffset + 22, true);
    const nameLenLocal = view.getUint16(localHeaderOffset + 26, true);
    const extraLenLocal = view.getUint16(localHeaderOffset + 28, true);

    const nameLocal = TEXT_DECODER.decode(
      bytes.subarray(localHeaderOffset + 30, localHeaderOffset + 30 + nameLenLocal)
    );
    expect(nameLocal).toBe(nameCentral);
    expect(compSizeLocal).toBe(compSizeCentral);
    expect(uncompSizeLocal).toBe(uncompSizeCentral);

    const dataStart = localHeaderOffset + 30 + nameLenLocal + extraLenLocal;
    const data = bytes.subarray(dataStart, dataStart + compSizeLocal);
    const computedCrc = crc32(data);

    entries.set(nameCentral, {
      name: nameCentral,
      flagsLocal,
      flagsCentral,
      methodLocal,
      methodCentral,
      crcLocal,
      crcCentral,
      computedCrc,
      compressedSize: compSizeLocal,
      uncompressedSize: uncompSizeLocal,
      data,
      text: TEXT_DECODER.decode(data),
    });
  }

  expect(cdPos).toBe(centralDirOffset + centralDirSize);
  return entries;
}

/** Extracts inlineStr cell map (e.g. "A1" -> unescaped text) from sheet1.xml. */
function extractInlineCells(sheetXml: string): Map<string, { style: string; value: string }> {
  const map = new Map<string, { style: string; value: string }>();
  const re =
    /<c r="([A-Z]+\d+)" t="inlineStr" s="(\d+)"><is><t xml:space="preserve">([\s\S]*?)<\/t><\/is><\/c>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(sheetXml)) !== null) {
    const [, ref, style, rawVal] = m;
    const unescaped = rawVal
      .replace(/&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');
    map.set(ref, { style, value: unescaped });
  }
  return map;
}

function createSqliteD1(sqlite: DatabaseSyncType): D1Database {
  const makeStatement = (sql: string, boundParams: unknown[] = []): D1PreparedStatement => {
    const stmtObj = {
      bind(...values: unknown[]) {
        return makeStatement(sql, values);
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const prepared = sqlite.prepare(sql);
        const row = prepared.get(...(boundParams as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] ?? null) as T | null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const prepared = sqlite.prepare(sql);
        const results = prepared.all(...(boundParams as never[])) as T[];
        return {
          results,
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: results.length,
            rows_written: 0,
            last_row_id: 0,
            changed_db: false,
            changes: 0,
          },
        };
      },
      async run(): Promise<D1Result<Record<string, unknown>>> {
        const prepared = sqlite.prepare(sql);
        const info = prepared.run(...(boundParams as never[]));
        return {
          results: [],
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: 0,
            rows_written: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid),
            changed_db: Number(info.changes) > 0,
            changes: Number(info.changes),
          },
        };
      },
      async raw<T = unknown[]>(): Promise<T[]> {
        const prepared = sqlite.prepare(sql);
        const rows = prepared.all(...(boundParams as never[])) as Record<string, unknown>[];
        return rows.map((r) => Object.values(r)) as T[];
      },
      _sql: sql,
      _params: boundParams,
    };
    return stmtObj as unknown as D1PreparedStatement;
  };

  const db = {
    prepare(sql: string) {
      return makeStatement(sql, []);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      sqlite.exec('BEGIN');
      try {
        const out: D1Result<T>[] = [];
        for (const st of statements) {
          const inner = st as unknown as { _sql: string; _params: unknown[] };
          const trimmed = inner._sql.trim().toUpperCase();
          if (trimmed.startsWith('SELECT') || trimmed.startsWith('WITH')) {
            out.push((await st.all()) as unknown as D1Result<T>);
          } else {
            out.push((await st.run()) as unknown as D1Result<T>);
          }
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };

  return db as unknown as D1Database;
}

function extractCookie(res: Response, name = 'opae_session'): string {
  const setCookies =
    typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
      ? (res.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
      : [res.headers.get('set-cookie') || ''];
  for (const raw of setCookies) {
    const pair = raw.split(';')[0] || '';
    if (pair.startsWith(`${name}=`)) return pair;
  }
  return '';
}

describe('xlsx service (zero-dependency OOXML builder)', () => {
  it('computes standard IEEE 802.3 CRC-32 checksums', () => {
    expect(crc32(TEXT_ENCODER.encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0x00000000);
  });

  it('converts 0-based column indices to Excel column letters', () => {
    expect(columnIndexToLetter(0)).toBe('A');
    expect(columnIndexToLetter(1)).toBe('B');
    expect(columnIndexToLetter(25)).toBe('Z');
    expect(columnIndexToLetter(26)).toBe('AA');
    expect(columnIndexToLetter(27)).toBe('AB');
    expect(columnIndexToLetter(51)).toBe('AZ');
    expect(columnIndexToLetter(52)).toBe('BA');
    expect(columnIndexToLetter(701)).toBe('ZZ');
    expect(columnIndexToLetter(702)).toBe('AAA');
    expect(() => columnIndexToLetter(-1)).toThrow(RangeError);
  });

  it('sanitizes illegal XML 1.0 control characters and escapes special XML entities', () => {
    const dirty = 'A\u0000B\u0007C\u0008D\u000BE\u000CF\u001FG\tH\r\nI\rJ\uFFFE\uFFFF';
    expect(sanitizeXmlText(dirty)).toBe('ABCDEFG\tH\nI\nJ');

    // Strips unpaired UTF-16 surrogates while preserving valid emoji surrogate pairs
    const withSurrogates = `ok-\uD83D\uDE80-bad-\uD800-\uDC00-end`;
    expect(sanitizeXmlText(withSurrogates)).toBe('ok-🚀-bad---end');

    // Escapes all 5 XML entities
    expect(escapeXml(`5 < 6 & "quoted" 'single' > 0`)).toBe(
      '5 &lt; 6 &amp; &quot;quoted&quot; &apos;single&apos; &gt; 0'
    );
  });

  it('sanitizes worksheet names per Excel rules', () => {
    expect(sanitizeSheetName('Open Problems')).toBe('Open Problems');
    expect(sanitizeSheetName(`'Bad:[Name]/With?*\\Chars'`)).toBe('Bad Name With Chars');
    expect(sanitizeSheetName('   ')).toBe('Sheet1');
    expect(sanitizeSheetName('A'.repeat(50)).length).toBeLessThanOrEqual(31);
  });

  it('builds a valid ZIP archive with PK signature, CRC-32 integrity, UTF-8 flag, and all OOXML parts', () => {
    const bytes = buildXlsx({
      sheetName: 'Open Problems',
      headers: ['ID', 'Title', 'Notes'],
      rows: [
        ['F.1', 'Measurement & Validity <v2>', 'Line 1\nLine 2 "quoted" \'single\''],
        ['T.2', '中文标题 & 日本語 & 🚀', 'Clean\u0000Control\u000BChars'],
      ],
    });

    // Starts with ZIP local file header signature PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const entries = parseZip(bytes);
    const expectedParts = [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ];
    expect(Array.from(entries.keys())).toEqual(expectedParts);

    for (const partName of expectedParts) {
      const entry = entries.get(partName)!;
      expect(entry.methodLocal).toBe(0);
      expect(entry.methodCentral).toBe(0);
      expect(entry.flagsLocal & 0x0800).toBe(0x0800);
      expect(entry.flagsCentral & 0x0800).toBe(0x0800);
      expect(entry.crcLocal).toBe(entry.computedCrc);
      expect(entry.crcCentral).toBe(entry.computedCrc);
      expect(entry.compressedSize).toBe(entry.uncompressedSize);
      expect(entry.compressedSize).toBe(entry.data.length);
    }

    // Verify workbook & relationships reference sheet1 and styles
    expect(entries.get('[Content_Types].xml')!.text).toContain('/xl/workbook.xml');
    expect(entries.get('[Content_Types].xml')!.text).toContain('/xl/worksheets/sheet1.xml');
    expect(entries.get('[Content_Types].xml')!.text).toContain('/xl/styles.xml');
    expect(entries.get('_rels/.rels')!.text).toContain('Target="xl/workbook.xml"');
    expect(entries.get('xl/workbook.xml')!.text).toContain('name="Open Problems"');
    expect(entries.get('xl/_rels/workbook.xml.rels')!.text).toContain('Target="worksheets/sheet1.xml"');
    expect(entries.get('xl/_rels/workbook.xml.rels')!.text).toContain('Target="styles.xml"');

    // Verify styles.xml defines bold header fill + data wrapText/top alignment
    const stylesXml = entries.get('xl/styles.xml')!.text;
    expect(stylesXml).toContain('<b/>');
    expect(stylesXml).toContain('patternType="gray125"');
    expect(stylesXml).toContain('patternType="solid"');
    expect(stylesXml).toContain('vertical="top" wrapText="1"');

    // Verify sheet1.xml has frozen header row, inline strings, UTF-8, escaping, and control-char stripping
    const sheetXml = entries.get('xl/worksheets/sheet1.xml')!.text;
    expect(sheetXml).toContain('ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"');
    expect(sheetXml).toContain('<dimension ref="A1:C3"/>');
    expect(sheetXml).toContain('Measurement &amp; Validity &lt;v2&gt;');
    expect(sheetXml).toContain('Line 1\nLine 2 &quot;quoted&quot; &apos;single&apos;');
    expect(sheetXml).not.toContain('\u0000');
    expect(sheetXml).not.toContain('\u000B');

    const cells = extractInlineCells(sheetXml);
    expect(cells.get('A1')).toEqual({ style: '1', value: 'ID' });
    expect(cells.get('B1')).toEqual({ style: '1', value: 'Title' });
    expect(cells.get('C1')).toEqual({ style: '1', value: 'Notes' });
    expect(cells.get('A2')).toEqual({ style: '2', value: 'F.1' });
    expect(cells.get('B2')).toEqual({ style: '2', value: 'Measurement & Validity <v2>' });
    expect(cells.get('C2')).toEqual({ style: '2', value: 'Line 1\nLine 2 "quoted" \'single\'' });
    expect(cells.get('A3')).toEqual({ style: '2', value: 'T.2' });
    expect(cells.get('B3')).toEqual({ style: '2', value: '中文标题 & 日本語 & 🚀' });
    expect(cells.get('C3')).toEqual({ style: '2', value: 'CleanControlChars' });
  });

  it('clamps auto-calculated column widths between 10 and 60 and handles empty rows', () => {
    const bytes = buildXlsx({
      sheetName: 'Widths',
      headers: ['ID', 'Medium Column Header', 'Very Long Description'],
      rows: [['1', 'Normal text here', 'X'.repeat(250)]],
    });

    const entries = parseZip(bytes);
    const sheetXml = entries.get('xl/worksheets/sheet1.xml')!.text;

    const colWidths: number[] = [];
    const colRe = /<col min="(\d+)" max="(\d+)" width="(\d+(?:\.\d+)?)" customWidth="1"\/>/g;
    let m: RegExpExecArray | null;
    while ((m = colRe.exec(sheetXml)) !== null) {
      colWidths.push(Number(m[3]));
    }

    expect(colWidths).toHaveLength(3);
    expect(colWidths[0]).toBe(10); // Clamped to min 10
    expect(colWidths[1]).toBeGreaterThan(10);
    expect(colWidths[1]).toBeLessThan(60);
    expect(colWidths[2]).toBe(60); // Clamped to max 60

    // Empty rows still produce a valid workbook with headers
    const emptyBytes = buildXlsx({
      sheetName: 'Empty',
      headers: ['A', 'B'],
      rows: [],
    });
    const emptySheet = parseZip(emptyBytes).get('xl/worksheets/sheet1.xml')!.text;
    expect(emptySheet).toContain('<dimension ref="A1:B1"/>');
    const emptyCells = extractInlineCells(emptySheet);
    expect(emptyCells.get('A1')?.value).toBe('A');
    expect(emptyCells.get('B1')?.value).toBe('B');
    expect(emptyCells.get('A2')).toBeUndefined();
  });
});

describe('GET /api/admin/export-excel integration', () => {
  async function setupTestApp() {
    const sqlite = new DatabaseSync(':memory:');
    for (const file of [
      '0001_init.sql',
      '0003_user_auth_and_notifications.sql',
      '0004_cms_extensions.sql',
      '0005_proposal_manual_approval.sql',
    ]) {
      sqlite.exec(
        fs.readFileSync(path.resolve(process.cwd(), 'apps/worker/migrations', file), 'utf8')
      );
    }

    const db = createSqliteD1(sqlite);
    const now = '2026-12-12T00:00:00.000Z';
    const adminPw = await hashPassword('AdminPass1234!');
    const userPw = await hashPassword('UserPass1234!');

    await db.batch([
      db
        .prepare(
          `INSERT INTO users (id, email, display_name, role, password_hash, password_salt, auth_provider, is_active, must_change_password, created_at)
           VALUES ('USR-ADMIN', 'admin@test.org', 'Lead Admin', 'admin', ?, ?, 'email', 1, 0, ?)`
        )
        .bind(adminPw.hashHex, adminPw.saltHex, now),
      db
        .prepare(
          `INSERT INTO users (id, email, display_name, role, password_hash, password_salt, auth_provider, is_active, must_change_password, created_at)
           VALUES ('USR-USER', 'user@test.org', 'Community User', 'user', ?, ?, 'email', 1, 0, ?)`
        )
        .bind(userPw.hashHex, userPw.saltHex, now),
      db
        .prepare(`INSERT INTO agenda_meta (key, value_json, updated_at) VALUES ('categories', ?, ?)`)
        .bind(JSON.stringify({ F: 'Foundations Custom', T: 'Testing & Elicitation' }), now),
      // Active problem with detailed analysis + internal secret that MUST NOT leak
      db
        .prepare(
          `INSERT INTO open_problems (
             id, category, title, description, scores_json, paper_section_id,
             manuscript_alignment, status, lineage_json, provenance_json,
             governance_json, terminology_alerts_json, public_extra_json,
             internal_extra_json, sort_order, updated_at, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          'F.1',
          'F',
          'Measurement Foundations & Validity',
          'Core validity problem description.',
          JSON.stringify([4, 4, 3, 3, 4]),
          '3.1',
          'aligned',
          'active',
          JSON.stringify({ what_changed: '', why_changed: '', justification_status: 'documented' }),
          JSON.stringify({ author_type: 'human', proposer_name: 'Board', known_ai_role: 'None' }),
          JSON.stringify({ status: 'moderator_approved', moderator_signoff: {} }),
          '[]',
          JSON.stringify({
            detailed_analysis: {
              problem_landscape: 'Landscape text',
              existing_attempts: 'Attempts text',
              outlook: 'Outlook text',
            },
            research_targets: ['Target A', 'Target B'],
            stakeholders: ['Researchers', 'Evaluators'],
            reference_ids: ['REF-1'],
          }),
          JSON.stringify({
            secret_internal_note: 'TOP_SECRET_DO_NOT_EXPORT',
            title: 'INTERNAL_OVERRIDE_MUST_NOT_APPEAR',
          }),
          0,
          now,
          'USR-ADMIN'
        ),
      // Retired problem (MUST NOT appear in problems export or in sources Linked Problems)
      db
        .prepare(
          `INSERT INTO open_problems (
             id, category, title, description, scores_json, paper_section_id,
             manuscript_alignment, status, lineage_json, provenance_json,
             governance_json, terminology_alerts_json, public_extra_json,
             internal_extra_json, sort_order, updated_at, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          'F.99',
          'F',
          'Retired Problem',
          'Should not be exported.',
          JSON.stringify([1, 1, 1, 1, 1]),
          '9.9',
          'restructured',
          'retired',
          '{}',
          '{}',
          '{}',
          '[]',
          JSON.stringify({ reference_ids: ['REF-1', 'REF-2'] }),
          '{}',
          1,
          now,
          'USR-ADMIN'
        ),
      // Active challenge
      db
        .prepare(
          `INSERT INTO specific_challenges (
             id, title, kind, problem_ids_json, status, tractability,
             first_milestone, owners_json, evidence_json, extra_json,
             is_active, sort_order, updated_at, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          'CH-1',
          'Construct Validity Benchmark',
          'Benchmark Challenge',
          JSON.stringify(['F.1']),
          'open',
          'medium',
          'Publish baseline protocol',
          JSON.stringify(['Eval Working Group', 'OpenAI Safety']),
          JSON.stringify([
            {
              source_id: 'REF-1',
              location: 'Section 4.2',
              quote: 'Construct validity remains under-specified.',
              url: 'https://example.org/ref-1',
            },
            {
              source_id: 'REF-2',
              quote: 'Second evidence line.',
            },
          ]),
          '{}',
          1,
          0,
          now,
          'USR-ADMIN'
        ),
      // Inactive challenge (MUST NOT appear)
      db
        .prepare(
          `INSERT INTO specific_challenges (
             id, title, kind, problem_ids_json, status, tractability,
             first_milestone, owners_json, evidence_json, extra_json,
             is_active, sort_order, updated_at, updated_by
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          'CH-RETIRED',
          'Retired Challenge',
          'Legacy',
          JSON.stringify(['F.1']),
          'closed',
          'low',
          null,
          '[]',
          '[]',
          '{}',
          0,
          1,
          now,
          'USR-ADMIN'
        ),
      // Public references
      db
        .prepare(
          `INSERT INTO public_references (
             id, title, url, type, table2, extraction_counts_json, extra_json, sort_order, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          'REF-1',
          'Evaluation Validity Survey',
          'https://example.org/ref-1',
          'paper',
          1,
          JSON.stringify({ open_problems: 3, challenges: 1 }),
          '{}',
          0,
          now
        ),
      db
        .prepare(
          `INSERT INTO public_references (
             id, title, url, type, table2, extraction_counts_json, extra_json, sort_order, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind('REF-2', 'Secondary Report', null, 'report', 0, JSON.stringify({}), '{}', 1, now),
    ]);

    const env: AppBindings = {
      DB: db,
      ENVIRONMENT: 'test',
      TURNSTILE_SECRET_KEY: '',
    };
    const app = createApp();

    const loginAdmin = await app.request(
      'http://localhost/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
        body: JSON.stringify({ email: 'admin@test.org', password: 'AdminPass1234!' }),
      },
      env
    );
    expect(loginAdmin.status).toBe(200);
    const adminCookie = extractCookie(loginAdmin);

    const loginUser = await app.request(
      'http://localhost/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost' },
        body: JSON.stringify({ email: 'user@test.org', password: 'UserPass1234!' }),
      },
      env
    );
    expect(loginUser.status).toBe(200);
    const userCookie = extractCookie(loginUser);

    return { app, env, db, adminCookie, userCookie };
  }

  it('enforces admin auth and validates entity query parameter', async () => {
    const { app, env, adminCookie, userCookie } = await setupTestApp();

    const unauth = await app.request('http://localhost/api/admin/export-excel?entity=problems', {}, env);
    expect(unauth.status).toBe(401);

    const nonAdmin = await app.request(
      'http://localhost/api/admin/export-excel?entity=problems',
      { headers: { Cookie: userCookie } },
      env
    );
    expect(nonAdmin.status).toBe(403);

    const missing = await app.request(
      'http://localhost/api/admin/export-excel',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(missing.status).toBe(400);

    const invalid = await app.request(
      'http://localhost/api/admin/export-excel?entity=internal',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(invalid.status).toBe(400);
  });

  it('exports active open problems without leaking internal_extra_json and writes audit log', async () => {
    const { app, env, db, adminCookie } = await setupTestApp();

    const res = await app.request(
      'http://localhost/api/admin/export-excel?entity=problems',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="opae-open-problems-\d{4}-\d{2}-\d{2}\.xlsx"$/
    );

    const bytes = new Uint8Array(await res.arrayBuffer());
    const entries = parseZip(bytes);
    expect(entries.get('xl/workbook.xml')!.text).toContain('name="Open Problems"');

    const sheetXml = entries.get('xl/worksheets/sheet1.xml')!.text;
    expect(sheetXml).not.toContain('TOP_SECRET_DO_NOT_EXPORT');
    expect(sheetXml).not.toContain('INTERNAL_OVERRIDE_MUST_NOT_APPEAR');
    expect(sheetXml).not.toContain('Retired Problem');

    const cells = extractInlineCells(sheetXml);
    const expectedHeaders = [
      'ID',
      'Category',
      'Paper Section',
      'Title',
      'Description',
      'Problem Landscape',
      'Existing Attempts',
      'Outlook',
      'Alignment',
      'Scores',
      'Research Targets',
      'Stakeholders',
      'Reference IDs',
      'Updated At',
    ];
    expectedHeaders.forEach((h, idx) => {
      expect(cells.get(`${columnIndexToLetter(idx)}1`)?.value).toBe(h);
    });

    expect(cells.get('A2')?.value).toBe('F.1');
    expect(cells.get('B2')?.value).toBe('F: Foundations Custom');
    expect(cells.get('C2')?.value).toBe('3.1');
    expect(cells.get('D2')?.value).toBe('Measurement Foundations & Validity');
    expect(cells.get('E2')?.value).toBe('Core validity problem description.');
    expect(cells.get('F2')?.value).toBe('Landscape text');
    expect(cells.get('G2')?.value).toBe('Attempts text');
    expect(cells.get('H2')?.value).toBe('Outlook text');
    expect(cells.get('I2')?.value).toBe('aligned');
    expect(cells.get('J2')?.value).toBe('4, 4, 3, 3, 4');
    expect(cells.get('K2')?.value).toBe('Target A\nTarget B');
    expect(cells.get('L2')?.value).toBe('Researchers, Evaluators');
    expect(cells.get('M2')?.value).toBe('REF-1');
    expect(cells.get('N2')?.value).toBe('2026-12-12T00:00:00.000Z');
    // Only 1 active problem row
    expect(cells.get('A3')).toBeUndefined();

    const audit = await db
      .prepare("SELECT action, entity_type, entity_id, after_json FROM audit_logs WHERE action = 'excel.export'")
      .first<{ action: string; entity_type: string; entity_id: string; after_json: string }>();
    expect(audit).toEqual({
      action: 'excel.export',
      entity_type: 'problems',
      entity_id: 'LIVE',
      after_json: JSON.stringify({ entity: 'problems', row_count: 1 }),
    });
  });

  it('exports active challenges with formatted multiline evidence and writes audit log', async () => {
    const { app, env, db, adminCookie } = await setupTestApp();

    const res = await app.request(
      'http://localhost/api/admin/export-excel?entity=challenges',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="opae-challenges-\d{4}-\d{2}-\d{2}\.xlsx"$/
    );

    const entries = parseZip(new Uint8Array(await res.arrayBuffer()));
    expect(entries.get('xl/workbook.xml')!.text).toContain('name="Challenges"');

    const sheetXml = entries.get('xl/worksheets/sheet1.xml')!.text;
    expect(sheetXml).not.toContain('CH-RETIRED');

    const cells = extractInlineCells(sheetXml);
    const expectedHeaders = [
      'ID',
      'Title',
      'Kind',
      'Open Problem IDs',
      'Status',
      'Tractability',
      'First Milestone',
      'Owners',
      'Evidence',
      'Updated At',
    ];
    expectedHeaders.forEach((h, idx) => {
      expect(cells.get(`${columnIndexToLetter(idx)}1`)?.value).toBe(h);
    });

    expect(cells.get('A2')?.value).toBe('CH-1');
    expect(cells.get('B2')?.value).toBe('Construct Validity Benchmark');
    expect(cells.get('C2')?.value).toBe('Benchmark Challenge');
    expect(cells.get('D2')?.value).toBe('F.1');
    expect(cells.get('E2')?.value).toBe('open');
    expect(cells.get('F2')?.value).toBe('medium');
    expect(cells.get('G2')?.value).toBe('Publish baseline protocol');
    expect(cells.get('H2')?.value).toBe('Eval Working Group, OpenAI Safety');
    expect(cells.get('I2')?.value).toBe(
      '[REF-1] (Section 4.2) "Construct validity remains under-specified." https://example.org/ref-1\n[REF-2] "Second evidence line."'
    );
    expect(cells.get('J2')?.value).toBe('2026-12-12T00:00:00.000Z');
    expect(cells.get('A3')).toBeUndefined();

    const audit = await db
      .prepare("SELECT action, entity_type, entity_id, after_json FROM audit_logs WHERE action = 'excel.export'")
      .first<{ action: string; entity_type: string; entity_id: string; after_json: string }>();
    expect(audit).toEqual({
      action: 'excel.export',
      entity_type: 'challenges',
      entity_id: 'LIVE',
      after_json: JSON.stringify({ entity: 'challenges', row_count: 1 }),
    });
  });

  it('exports literature sources with active-only linked problems, Yes/No Table 2, and extraction counts', async () => {
    const { app, env, db, adminCookie } = await setupTestApp();

    const res = await app.request(
      'http://localhost/api/admin/export-excel?entity=sources',
      { headers: { Cookie: adminCookie } },
      env
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="opae-sources-\d{4}-\d{2}-\d{2}\.xlsx"$/
    );

    const entries = parseZip(new Uint8Array(await res.arrayBuffer()));
    expect(entries.get('xl/workbook.xml')!.text).toContain('name="Sources"');

    const sheetXml = entries.get('xl/worksheets/sheet1.xml')!.text;
    const cells = extractInlineCells(sheetXml);

    const expectedHeaders = [
      'ID',
      'Title',
      'Type',
      'URL',
      'Table 2',
      'Linked Problems',
      'Extraction Counts',
      'Updated At',
    ];
    expectedHeaders.forEach((h, idx) => {
      expect(cells.get(`${columnIndexToLetter(idx)}1`)?.value).toBe(h);
    });

    // REF-1: linked only to active F.1 (NOT retired F.99)
    expect(cells.get('A2')?.value).toBe('REF-1');
    expect(cells.get('B2')?.value).toBe('Evaluation Validity Survey');
    expect(cells.get('C2')?.value).toBe('paper');
    expect(cells.get('D2')?.value).toBe('https://example.org/ref-1');
    expect(cells.get('E2')?.value).toBe('Yes');
    expect(cells.get('F2')?.value).toBe('F.1');
    expect(cells.get('G2')?.value).toBe('open_problems: 3; challenges: 1');
    expect(cells.get('H2')?.value).toBe('2026-12-12T00:00:00.000Z');

    // REF-2: table2 = No, linked only to retired F.99 so Linked Problems must be empty
    expect(cells.get('A3')?.value).toBe('REF-2');
    expect(cells.get('B3')?.value).toBe('Secondary Report');
    expect(cells.get('C3')?.value).toBe('report');
    expect(cells.get('D3')?.value).toBe('');
    expect(cells.get('E3')?.value).toBe('No');
    expect(cells.get('F3')?.value).toBe('');
    expect(cells.get('G3')?.value).toBe('');
    expect(cells.get('H3')?.value).toBe('2026-12-12T00:00:00.000Z');

    const audit = await db
      .prepare("SELECT action, entity_type, entity_id, after_json FROM audit_logs WHERE action = 'excel.export'")
      .first<{ action: string; entity_type: string; entity_id: string; after_json: string }>();
    expect(audit).toEqual({
      action: 'excel.export',
      entity_type: 'sources',
      entity_id: 'LIVE',
      after_json: JSON.stringify({ entity: 'sources', row_count: 2 }),
    });
  });
});
