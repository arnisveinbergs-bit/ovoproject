// @vitest-environment node
import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildCsv, buildXlsx } from './xlsx';

describe('xlsx writer', () => {
  it('produces a well-formed workbook with typed cells', () => {
    const bytes = buildXlsx(
      [
        {
          name: 'Tasks',
          columns: [{ header: 'Name' }, { header: 'Start' }, { header: '% done' }, { header: 'Cost' }, { header: 'Flag' }],
          rows: [
            { cells: [{ v: 'Design & build <1>' }, { v: new Date(2026, 0, 5, 8, 0, 0), kind: 'date' }, { v: 50, kind: 'percent' }, { v: 1234.5, kind: 'currency' }, { v: true }], bold: true },
            { cells: [{ v: 'Child' }, { v: null }, { v: 0, kind: 'percent' }, { v: null }, { v: false }], outline: 1 },
          ],
        },
        { name: 'Res/ources?', columns: [{ header: 'Name' }], rows: [{ cells: [{ v: 'Anna' }] }] },
      ],
      '#,##0.00 "€"',
    );
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('Design &amp; build &lt;1&gt;');
    expect(sheet).toMatch(/<c r="B2" s="5"><v>46027\.33\d*<\/v><\/c>/); // 2026-01-05 08:00 as a bold date
    expect(sheet).toContain('<c r="C2" s="6"><v>0.5</v></c>');
    expect(sheet).toContain('<c r="E2" s="1" t="b"><v>1</v></c>');
    expect(sheet).toContain('<row r="3" outlineLevel="1">');
    const wb = strFromU8(files['xl/workbook.xml']!);
    expect(wb).toContain('name="Res ources"');
  });

  it('quotes CSV cells that contain the separator, quotes or newlines', () => {
    expect(buildCsv(['a', 'b'], [['x;y', 'say "hi"'], ['line\nbreak', '']], ';')).toBe('﻿a;b\r\n"x;y";"say ""hi"""\r\n"line\nbreak";\r\n');
  });
});
