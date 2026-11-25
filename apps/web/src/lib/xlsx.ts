import { strToU8, zipSync } from 'fflate';

/**
 * Minimal `.xlsx` writer (SpreadsheetML, inline strings): enough for exporting tables with
 * text, numbers, dates, percentages and currency without pulling in a spreadsheet library.
 */

export type XlsxKind = 'text' | 'number' | 'date' | 'percent' | 'currency' | 'flag';

export interface XlsxCell {
  v: string | number | boolean | Date | null;
  kind?: XlsxKind;
  /** Outline level for row grouping in the sheet (0 = top level). */
}

export interface XlsxSheet {
  name: string;
  columns: { header: string; width?: number }[];
  rows: { cells: XlsxCell[]; bold?: boolean; outline?: number }[];
  /** Freeze the header row. */
  freezeHeader?: boolean;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Characters Excel rejects in XML.
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const colName = (i: number): string => {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
};

/** Excel serial date (1900 system) from a local wall-clock Date. */
const serial = (d: Date): number => {
  const utc = Date.UTC(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
  );
  return utc / 86_400_000 + 25_569;
};

// Style ids: 0 default, 1 bold header, 2 date, 3 percent, 4 currency, 5 bold date, 6 bold percent, 7 bold currency
const STYLE: Record<XlsxKind, [number, number]> = {
  text: [0, 1],
  number: [0, 1],
  flag: [0, 1],
  date: [2, 5],
  percent: [3, 6],
  currency: [4, 7],
};

const styles = (currencyFormat: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="${esc(currencyFormat)}"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="9" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const sheetXml = (sheet: XlsxSheet): string => {
  const cols = sheet.columns
    .map(
      (c, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${Math.max(4, Math.min(120, c.width ?? 14))}" customWidth="1"/>`,
    )
    .join('');
  const cell = (ref: string, c: XlsxCell, bold: boolean): string => {
    const kind =
      c.kind ??
      (c.v instanceof Date
        ? 'date'
        : typeof c.v === 'number'
          ? 'number'
          : typeof c.v === 'boolean'
            ? 'flag'
            : 'text');
    const s = STYLE[kind][bold ? 1 : 0];
    if (c.v === null || c.v === undefined || c.v === '') return s ? `<c r="${ref}" s="${s}"/>` : '';
    if (c.v instanceof Date) return `<c r="${ref}" s="${s}"><v>${serial(c.v)}</v></c>`;
    if (typeof c.v === 'number')
      return `<c r="${ref}" s="${s}"><v>${kind === 'percent' ? c.v / 100 : c.v}</v></c>`;
    if (typeof c.v === 'boolean') return `<c r="${ref}" s="${s}" t="b"><v>${c.v ? 1 : 0}</v></c>`;
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(clean(c.v))}</t></is></c>`;
  };
  const header = `<row r="1">${sheet.columns.map((c, i) => `<c r="${colName(i)}1" s="1" t="inlineStr"><is><t>${esc(clean(c.header))}</t></is></c>`).join('')}</row>`;
  const body = sheet.rows
    .map((r, ri) => {
      const n = ri + 2;
      const outline = r.outline ? ` outlineLevel="${Math.min(7, r.outline)}"` : '';
      return `<row r="${n}"${outline}>${r.cells.map((c, ci) => cell(`${colName(ci)}${n}`, c, !!r.bold)).join('')}</row>`;
    })
    .join('');
  const freeze =
    sheet.freezeHeader === false
      ? ''
      : `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`;
  const outlinePr = sheet.rows.some((r) => r.outline)
    ? `<sheetPr><outlinePr summaryBelow="0"/></sheetPr>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${outlinePr}${freeze}<cols>${cols}</cols><sheetData>${header}${body}</sheetData></worksheet>`;
};

/** Build a workbook. `currencyFormat` is an Excel format code, e.g. `#,##0.00 "€"`. */
export const buildXlsx = (sheets: XlsxSheet[], currencyFormat = '#,##0.00'): Uint8Array => {
  const safeName = (n: string, i: number) =>
    n
      .replace(/[\\/?*[\]:]/g, ' ')
      .trim()
      .slice(0, 31) || `Sheet${i + 1}`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(safeName(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(styles(currencyFormat)),
  };
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s));
  });
  return zipSync(files, { level: 6 });
};

/** CSV text (RFC 4180 quoting) with a BOM so Excel detects UTF-8. */
export const buildCsv = (header: string[], rows: string[][], separator = ','): string => {
  const q = (s: string) =>
    new RegExp(`[${separator}"\\r\\n]`).test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  return (
    '﻿' +
    [header, ...rows].map((r) => r.map((c) => q(c ?? '')).join(separator)).join('\r\n') +
    '\r\n'
  );
};
