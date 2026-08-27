/**
 * The starter bank used to be a TypeScript module inside the app, which meant
 * its answers were downloadable by anyone who opened the bundle. It now lives
 * at `supabase/seed/huroof.csv` and is loaded into Postgres through the admin
 * importer, so nothing about it reaches a browser.
 *
 * Moving it out of `src/` would normally mean losing the checks that came
 * with it, so those checks moved here instead: the file is read from disk at
 * test time and put through the very same `answerLetter` the database's
 * generated column implements. If the two rules ever drift, the failure shows
 * up here rather than as an import that silently drops half its rows.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '@platform/lib/csv';
import { HEX_COUNT, PLAYABLE_LETTERS, answerLetter } from './letters';

const path = fileURLToPath(new URL('../../../../supabase/seed/huroof.csv', import.meta.url));

const rows = parseCsv(readFileSync(path, 'utf8'));
const header = rows[0]!;
const body = rows.slice(1).filter((r) => r.some((f) => f.trim() !== ''));

const questions = body.map((r) => ({
  textAr: r[header.indexOf('text_ar')] ?? '',
  answerAr: r[header.indexOf('answer_ar')] ?? '',
}));

describe('the starter bank on disk', () => {
  it('has the two columns the importer reads', () => {
    expect(header).toEqual(['text_ar', 'answer_ar']);
  });

  it('is not empty', () => {
    expect(questions.length).toBeGreaterThan(50);
  });

  it('never leaves a question or an answer blank', () => {
    for (const q of questions) {
      expect(q.textAr.trim()).not.toBe('');
      expect(q.answerAr.trim()).not.toBe('');
    }
  });

  it('has an answer the board can file for every single row', () => {
    const refused = questions
      .filter((q) => !answerLetter(q.answerAr).ok)
      .map((q) => q.answerAr);
    // Named, not counted: a bare "3 rows failed" sends you hunting.
    expect(refused).toEqual([]);
  });

  it('covers enough letters to build a board the moment it is imported', () => {
    const covered = new Set(
      questions.map((q) => answerLetter(q.answerAr)).flatMap((r) => (r.ok ? [r.letter] : [])),
    );
    // 25 of the 28, not all 28: the board deals 25, so the starter bank only
    // has to reach that bar. Naming the gap keeps the failure readable.
    const empty = PLAYABLE_LETTERS.filter((l) => !covered.has(l));
    expect(
      PLAYABLE_LETTERS.length - empty.length,
      `empty letters: ${empty.join('، ') || 'none'}`,
    ).toBeGreaterThanOrEqual(HEX_COUNT);
  });

  it('has no duplicate question text, which the importer would reject anyway', () => {
    const seen = new Map<string, number>();
    for (const q of questions) {
      const key = q.textAr.trim();
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect([...seen].filter(([, n]) => n > 1).map(([t]) => t)).toEqual([]);
  });
});
