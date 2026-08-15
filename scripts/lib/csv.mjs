/**
 * Minimal RFC 4180 CSV parser.
 *
 * Written rather than pulled in as a dependency because the requirements
 * are narrow and exact: quoted fields containing commas and newlines,
 * escaped double quotes, a UTF-8 BOM from Excel, and CRLF line endings —
 * all of which appear the moment someone authors Arabic questions in
 * Excel or Google Sheets and exports.
 */

/**
 * @param {string} input raw CSV text
 * @returns {string[][]} rows of raw string fields
 */
export function parseCsv(input) {
  // Excel writes a BOM; left in place it corrupts the first header name.
  let text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  text = text.replace(/\r\n?/g, '\n');

  /** @type {string[][]} */
  const rows = [];
  /** @type {string[]} */
  let row = [];
  let field = '';
  let quoted = false;
  let fieldWasQuoted = false;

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
      row.push(field);
      // A blank line is not a record.
      if (row.length > 1 || row[0] !== '' || fieldWasQuoted) rows.push(row);
      row = [];
      field = '';
      fieldWasQuoted = false;
      continue;
    }

    field += ch;
  }

  // Final field, if the file does not end with a newline.
  if (field !== '' || row.length > 0 || fieldWasQuoted) {
    row.push(field);
    if (row.length > 1 || row[0] !== '' || fieldWasQuoted) rows.push(row);
  }

  return rows;
}

/**
 * Parses CSV into objects keyed by the header row.
 * Header names are trimmed and lowercased so `Category_Slug` works.
 *
 * @param {string} input
 * @returns {{ headers: string[], records: Record<string, string>[] }}
 */
export function parseCsvRecords(input) {
  const rows = parseCsv(input);
  if (rows.length === 0) return { headers: [], records: [] };

  const headers = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const records = rows.slice(1).map((cells) => {
    /** @type {Record<string, string>} */
    const record = {};
    headers.forEach((h, i) => {
      record[h] = (cells[i] ?? '').trim();
    });
    return record;
  });

  return { headers, records };
}
