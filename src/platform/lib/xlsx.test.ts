import { describe, expect, it } from 'vitest';
import { buildXlsx, columnName, crc32, escapeXml, sheetName } from './xlsx';

/** Reads a stored (uncompressed) zip back into name → text. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder();
  // End of central directory is the last 22 bytes (no comment).
  const end = bytes.length - 22;
  expect(dv.getUint32(end, true)).toBe(0x06054b50);
  const count = dv.getUint16(end + 10, true);
  let p = dv.getUint32(end + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(dv.getUint32(p, true)).toBe(0x02014b50);
    const crc = dv.getUint32(p + 16, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    expect(dv.getUint32(local, true)).toBe(0x04034b50);
    const localName = dv.getUint16(local + 26, true);
    const data = bytes.subarray(local + 30 + localName, local + 30 + localName + size);
    expect(crc32(data), `crc of ${name}`).toBe(crc);
    out.set(name, dec.decode(data));
    p += 46 + nameLen;
  }
  return out;
}

describe('xlsx', () => {
  it('names columns the way Excel does', () => {
    expect(columnName(0)).toBe('A');
    expect(columnName(25)).toBe('Z');
    expect(columnName(26)).toBe('AA');
    expect(columnName(27)).toBe('AB');
    expect(columnName(701)).toBe('ZZ');
    expect(columnName(702)).toBe('AAA');
  });

  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('escapes XML and drops characters XML cannot hold', () => {
    expect(escapeXml('a & b < c > "d"')).toBe('a &amp; b &lt; c &gt; &quot;d&quot;');
    // A stray control character from a pasted email would make Excel refuse
    // the whole file.
    expect(escapeXml('x\u0001y\u000Bz')).toBe('xyz');
    expect(escapeXml('سطر\nثاني')).toBe('سطر\nثاني');
  });

  it('cleans and de-duplicates sheet names', () => {
    const taken = new Set<string>();
    expect(sheetName('الطلبات', taken)).toBe('الطلبات');
    expect(sheetName('الطلبات', taken)).toBe('الطلبات (2)');
    expect(sheetName('a/b:c', taken)).toBe('a b c');
    expect(sheetName('x'.repeat(40), taken)).toHaveLength(31);
  });

  it('writes a zip with every part a workbook needs', () => {
    const files = unzip(
      buildXlsx([
        { name: 'الملخص', rows: [['الدخل', 100]] },
        { name: 'الطلبات', rows: [['a']] },
      ]),
    );
    expect([...files.keys()].sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/workbook.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
    expect(files.get('xl/workbook.xml')).toContain('name="الملخص"');
    expect(files.get('xl/workbook.xml')).toContain('name="الطلبات"');
  });

  it('stores numbers as numbers, so Excel can add them up', () => {
    const sheet = unzip(buildXlsx([{ name: 's', rows: [['الدخل', 12.5, { v: 3, s: 'int' }]] }]))
      .get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('<c r="B1"><v>12.5</v></c>');
    expect(sheet).toContain('<c r="C1" s="4"><v>3</v></c>');
    expect(sheet).toMatch(/<c r="A1" t="inlineStr"><is><t xml:space="preserve">الدخل<\/t><\/is><\/c>/);
  });

  it('lays every sheet out right to left, with widths and a frozen header', () => {
    const sheet = unzip(
      buildXlsx([{ name: 's', rows: [['h'], ['x']], widths: [20, 10], freezeRows: 1 }]),
    ).get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('rightToLeft="1"');
    expect(sheet).toContain('<col min="1" max="1" width="20" customWidth="1"/>');
    expect(sheet).toContain('ySplit="1"');
  });

  it('writes nothing for empty cells and blank rows, but keeps row numbers', () => {
    const sheet = unzip(buildXlsx([{ name: 's', rows: [['a'], [], [null, 'b']] }])).get(
      'xl/worksheets/sheet1.xml',
    )!;
    expect(sheet).not.toContain('r="2"');
    expect(sheet).toContain('<row r="3"><c r="B3"');
  });

  it('never writes NaN or Infinity into a cell', () => {
    const sheet = unzip(buildXlsx([{ name: 's', rows: [[NaN, Infinity]] }])).get(
      'xl/worksheets/sheet1.xml',
    )!;
    expect(sheet).not.toMatch(/NaN|Infinity/);
  });
});
