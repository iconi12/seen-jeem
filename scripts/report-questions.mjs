#!/usr/bin/env node
/**
 * Coverage report: how many games each category can serve before it
 * starts recycling questions.
 *
 *   node scripts/report-questions.mjs
 *   node scripts/report-questions.mjs --target 20
 *
 * Reads with the anon key if that is all that is available, but an
 * inactive-question count needs the service role.
 */

import { readFileSync, existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const QUESTIONS_PER_LEVEL = 2;

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile('.env.local');
loadEnvFile('.env');

const args = process.argv.slice(2);
const targetIdx = args.indexOf('--target');
const target = targetIdx >= 0 ? Number(args[targetIdx + 1]) : 10;

const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
  console.error('✗ set SUPABASE_URL and a key in .env.local or .env');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const { data, error } = await supabase
  .from('category_coverage')
  .select('*')
  .order('slug');

if (error) {
  console.error(`✗ ${error.message}`);
  if (error.message.includes('category_coverage')) {
    console.error('  Has migration 20260815000300_authoring.sql been applied?');
  }
  process.exit(1);
}

const needPerLevel = target * QUESTIONS_PER_LEVEL;

console.log(`\nQuestion coverage — target ${target} game(s) per category\n`);
console.log('  category        L1    L2    L3   total   games   need');
console.log('  ' + '─'.repeat(54));

let playable = 0;
let atTarget = 0;
let totalNeeded = 0;

for (const c of data) {
  if (c.is_playable) playable++;
  if (c.games_supported >= target) atTarget++;

  const shortfall =
    Math.max(0, needPerLevel - c.level_1) +
    Math.max(0, needPerLevel - c.level_2) +
    Math.max(0, needPerLevel - c.level_3);
  totalNeeded += shortfall;

  const flag = !c.is_playable ? ' ✗' : c.games_supported >= target ? ' ✓' : ' ·';

  console.log(
    `  ${c.slug.padEnd(14)}${String(c.level_1).padStart(4)}${String(c.level_2).padStart(6)}` +
      `${String(c.level_3).padStart(6)}${String(c.total).padStart(8)}` +
      `${String(c.games_supported).padStart(8)}${String(shortfall).padStart(7)}${flag}`,
  );
}

console.log('\n  ' + '─'.repeat(54));
console.log(`  ${data.length} categories · ${playable} playable · ${atTarget} at target`);

if (totalNeeded > 0) {
  console.log(
    `\n  ${totalNeeded} more question(s) needed for every category to reach ${target} games.`,
  );
  console.log('  A category is bounded by its weakest level, not its total.');
} else {
  console.log(`\n  ✓ every category supports at least ${target} games.`);
}

const unplayable = data.filter((c) => !c.is_playable);
if (unplayable.length) {
  console.log(
    `\n  ✗ not selectable (need ${QUESTIONS_PER_LEVEL} per level): ` +
      unplayable.map((c) => c.slug).join(', '),
  );
}
console.log('');
