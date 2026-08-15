/**
 * Validation for imported question rows.
 *
 * Everything here is pure so it can be unit tested and so `--dry-run`
 * gives exactly the same verdict the real import would.
 */

export const REQUIRED_HEADERS = ['category_slug', 'level', 'question', 'answer'];

export const QUESTIONS_PER_LEVEL = 2;
export const LEVELS = [1, 2, 3];

/** Collapses whitespace so near-identical questions collide. */
export function normalise(text) {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * @param {string[]} headers
 * @returns {string[]} problems, empty when the header row is usable
 */
export function validateHeaders(headers) {
  const missing = REQUIRED_HEADERS.filter((h) => !headers.includes(h));
  return missing.length ? [`missing column(s): ${missing.join(', ')}`] : [];
}

/**
 * @param {Record<string,string>[]} records
 * @param {string[]} knownSlugs category slugs that exist in the database
 * @returns {{ valid: object[], errors: {line: number, message: string}[], duplicates: number }}
 */
export function validateRows(records, knownSlugs) {
  const known = new Set(knownSlugs);
  /** @type {object[]} */
  const valid = [];
  /** @type {{line: number, message: string}[]} */
  const errors = [];
  // Tracks (slug + normalised question) to catch repeats inside the file
  // itself, which the database unique index would otherwise reject one at
  // a time with a much less helpful message.
  const seen = new Map();
  let duplicates = 0;

  records.forEach((record, index) => {
    const line = index + 2; // +1 for the header, +1 for 1-based lines
    const slug = (record.category_slug ?? '').trim();
    const rawLevel = (record.level ?? '').trim();
    const question = normalise(record.question ?? '');
    const answer = normalise(record.answer ?? '');

    if (!slug && !rawLevel && !question && !answer) return; // blank row

    if (!slug) {
      errors.push({ line, message: 'category_slug is empty' });
      return;
    }
    if (known.size > 0 && !known.has(slug)) {
      errors.push({ line, message: `unknown category "${slug}"` });
      return;
    }

    const level = Number(rawLevel);
    if (!Number.isInteger(level) || !LEVELS.includes(level)) {
      errors.push({ line, message: `level must be 1, 2 or 3 (got "${rawLevel}")` });
      return;
    }

    if (!question) {
      errors.push({ line, message: 'question is empty' });
      return;
    }
    if (!answer) {
      errors.push({ line, message: 'answer is empty' });
      return;
    }

    const key = `${slug}::${question}`;
    if (seen.has(key)) {
      duplicates++;
      errors.push({
        line,
        message: `duplicate of line ${seen.get(key)} in this file`,
      });
      return;
    }
    seen.set(key, line);

    valid.push({
      category_slug: slug,
      level,
      text_ar: question,
      answer_ar: answer,
    });
  });

  return { valid, errors, duplicates };
}

/**
 * How many complete games a set of per-level counts can serve before
 * questions start repeating. A game takes 2 per level, so the weakest
 * level is the binding constraint.
 *
 * @param {{1: number, 2: number, 3: number}} perLevel
 */
export function gamesSupported(perLevel) {
  const weakest = Math.min(perLevel[1] ?? 0, perLevel[2] ?? 0, perLevel[3] ?? 0);
  return Math.floor(weakest / QUESTIONS_PER_LEVEL);
}

/**
 * Per-category level counts for a batch of valid rows, so the CLI can
 * report coverage without another round trip.
 *
 * @param {object[]} rows
 */
export function summarise(rows) {
  /** @type {Record<string, {1:number,2:number,3:number,total:number}>} */
  const out = {};
  for (const r of rows) {
    out[r.category_slug] ??= { 1: 0, 2: 0, 3: 0, total: 0 };
    out[r.category_slug][r.level]++;
    out[r.category_slug].total++;
  }
  return out;
}
