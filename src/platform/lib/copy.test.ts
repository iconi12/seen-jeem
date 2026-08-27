import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DOT_NEAR_DIGIT } from './arabic';

/**
 * A source scan, not a render test.
 *
 * The bug this guards has now shipped twice: a «·» used as a separator in
 * Arabic copy, next to a number. The Arabic-Indic zero ٠ is the same glyph
 * as the middle dot, so «٣٠ يوماً · ١٣ مباراة» is read as «٣٠ يوماً ١٣٠ مباراة» —
 * a figure nobody typed, in a place where being wrong about a number is the
 * whole problem.
 *
 * The first version of the guard only checked the game registry, so it did
 * not catch the second occurrence, which was in a template literal where the
 * number came from a variable. This one scans every source file for a dot
 * beside either an Arabic-Indic digit OR a `${…}` interpolation, which is
 * what a number usually is in this codebase.
 *
 * A dot between words — «فطنة · الشروط» — is fine and stays allowed.
 */

const HERE = fileURLToPath(new URL('.', import.meta.url));
const SRC = join(HERE, '..', '..');

/** A dot separator touching an interpolation, which is usually a number. */
const DOT_NEAR_INTERPOLATION = /\$\{[^}]*\}[\s]*[·•‧∙]|[·•‧∙][\s]*\$\{/u;

/** The JSX form of the same thing: `{ar(x)} · {ar(y)}`. */
const DOT_NEAR_JSX = /\}[\s]*[·•‧∙]|[·•‧∙][\s]*\{/u;

/**
 * Blanks comments while keeping every newline, so reported line numbers
 * still point at the real line.
 *
 * A per-line strip was not enough: this codebase DESCRIBES the hazard inside
 * block comments, quoting the bad string, and a continuation line of a block
 * comment carries no marker of its own to match on.
 */
function withoutComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Arabic copy in the source', () => {
  const files = sourceFiles(SRC);

  it('finds source files to scan', () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it('never puts a dot separator next to an Arabic-Indic digit', () => {
    const bad: string[] = [];
    for (const file of files) {
      withoutComments(readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          if (DOT_NEAR_DIGIT.test(line)) {
            bad.push(`${file.slice(SRC.length + 1)}:${i + 1} — ${line.trim()}`);
          }
        });
    }
    expect(bad, `the dot will be read as ٠:\n${bad.join('\n')}`).toEqual([]);
  });

  it('never puts a dot separator next to an interpolated value', () => {
    const bad: string[] = [];
    for (const file of files) {
      withoutComments(readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => {
          // No "is this line Arabic?" filter. The first version had one and
          // it made this test useless: the line that actually shipped the
          // bug was `${recent(n, 30)} · ${recent(n, 7)}`, which contains no
          // Arabic at all — the Arabic is inside the function. A middle dot
          // is never punctuation in code (object spread uses U+002E), so a
          // match here is always copy.
          if (DOT_NEAR_INTERPOLATION.test(line) || DOT_NEAR_JSX.test(line)) {
            bad.push(`${file.slice(SRC.length + 1)}:${i + 1} — ${line.trim()}`);
          }
        });
    }
    expect(bad, `the dot may be read as ٠:\n${bad.join('\n')}`).toEqual([]);
  });
});
