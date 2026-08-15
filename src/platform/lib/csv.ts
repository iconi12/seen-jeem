/**
 * Minimal RFC 4180 CSV parser for the browser.
 *
 * Deliberately a separate implementation from `scripts/lib/csv.mjs`: the
 * CLI needs plain ESM that Node can run without a build step, and the app
 * needs typed TypeScript. The two are small, identical in behaviour, and
 * both covered by tests — if you change one, change the other.
 *
 * Handles what actually turns up when someone exports Arabic questions
 * from Excel or Google Sheets: quoted fields containing commas and
 * newlines, escaped double quotes, CRLF, and a UTF-8 BOM.
 */

export function parseCsv(input: string): string[][] {
  let text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  text = text.replace(/\r\n?/g, '\n');

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let fieldWasQuoted = false;

  const pushRow = () => {
    row.push(field);
    if (row.length > 1 || row[0] !== '' || fieldWasQuoted) rows.push(row);
    row = [];
    field = '';
    fieldWasQuoted = false;
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field === '') {
      quoted = true;
      fieldWasQuoted = true;
      continue;
    }

    if (ch === ',') {
      row.push(field);
      field = '';
      fieldWasQuoted = false;
      continue;
    }

    if (ch === '\n') {
      pushRow();
      continue;
    }

    field += ch;
  }

  if (field !== '' || row.length > 0 || fieldWasQuoted) pushRow();

  return rows;
}

export interface CsvRecords {
  headers: string[];
  records: Record<string, string>[];
}

/** Parses into objects keyed by a trimmed, lowercased header row. */
export function parseCsvRecords(input: string): CsvRecords {
  const rows = parseCsv(input);
  if (rows.length === 0) return { headers: [], records: [] };

  const headers = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const records = rows.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((h, i) => {
      record[h] = (cells[i] ?? '').trim();
    });
    return record;
  });

  return { headers, records };
}
