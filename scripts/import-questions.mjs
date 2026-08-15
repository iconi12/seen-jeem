#!/usr/bin/env node
/**
 * Bulk-import questions from a CSV into Supabase.
 *
 *   node scripts/import-questions.mjs questions.csv --dry-run
 *   node scripts/import-questions.mjs questions.csv
 *
 * Requires a service-role key, because writing questions is an admin
 * action. Put it in .env.local (which is gitignored) — NEVER in .env,
 * and never anywhere the browser bundle can reach it:
 *
 *   SUPABASE_URL=https://<ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY=<service role key>
 *
 * Nothing is written unless validation passes for the whole file, so a
 * typo on line 400 cannot leave you with a half-imported bank.
 */

import { readFileSync, existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { parseCsvRecords } from './lib/csv.mjs';
import { gamesSupported, summarise, validateHeaders, validateRows } from './lib/validate.mjs';

const BATCH_SIZE = 200;

// ── args ────────────────────────────────────────────────────
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const file = args.find((a) => !a.startsWith('-'));

if (!file) {
  console.error('usage: node scripts/import-questions.mjs <file.csv> [--dry-run]');
  process.exit(1);
}
if (!existsSync(file)) {
  console.error(`file not found: ${file}`);
  process.exit(1);
}

// ── env ─────────────────────────────────────────────────────
function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile('.env.local');
loadEnvFile('.env');

const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

// ── parse + validate ────────────────────────────────────────
const { headers, records } = parseCsvRecords(readFileSync(file, 'utf8'));

const headerProblems = validateHeaders(headers);
if (headerProblems.length) {
  console.error('✗ bad header row');
  for (const p of headerProblems) console.error(`  ${p}`);
  console.error('\n  expected: category_slug,level,question,answer');
  process.exit(1);
}

// Fetch known slugs so an unknown category is caught before any write.
let knownSlugs = [];
let supabase = null;

if (url && serviceKey) {
  supabase = createClient(url, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await supabase.from('categories').select('slug');
  if (error) {
    console.error(`✗ could not read categories: ${error.message}`);
    process.exit(1);
  }
  knownSlugs = data.map((c) => c.slug);
} else if (!dryRun) {
  console.error('✗ SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required to import.');
  console.error('  Add them to .env.local, or pass --dry-run to validate only.');
  process.exit(1);
} else {
  console.log('· no credentials found — validating structure only\n');
}

const { valid, errors, duplicates } = validateRows(records, knownSlugs);

console.log(`read ${records.length} row(s) from ${file}`);
if (duplicates) console.log(`· ${duplicates} duplicate row(s) inside the file`);

if (errors.length) {
  console.error(`\n✗ ${errors.length} problem(s) — nothing was imported:\n`);
  for (const e of errors.slice(0, 40)) console.error(`  line ${e.line}: ${e.message}`);
  if (errors.length > 40) console.error(`  … and ${errors.length - 40} more`);
  process.exit(1);
}

// ── coverage preview ────────────────────────────────────────
const summary = summarise(valid);
console.log(`\n✓ ${valid.length} row(s) valid\n`);
console.log('  category      L1    L2    L3   total   games');
console.log('  ' + '─'.repeat(46));
for (const [slug, s] of Object.entries(summary).sort()) {
  const games = gamesSupported(s);
  console.log(
    `  ${slug.padEnd(12)}${String(s[1]).padStart(4)}${String(s[2]).padStart(6)}` +
      `${String(s[3]).padStart(6)}${String(s.total).padStart(8)}${String(games).padStart(8)}`,
  );
}
console.log('\n  (games = complete matches this file alone adds, per category)');

if (dryRun) {
  console.log('\n· dry run — nothing written');
  process.exit(0);
}

// ── import ──────────────────────────────────────────────────
let inserted = 0;
let updated = 0;
let unchanged = 0;
const failed = [];

for (let i = 0; i < valid.length; i += BATCH_SIZE) {
  const batch = valid.slice(i, i + BATCH_SIZE);
  const { data, error } = await supabase.rpc('admin_import_questions', { p_rows: batch });

  if (error) {
    console.error(`\n✗ import failed on batch starting at row ${i + 1}: ${error.message}`);
    if (error.message.includes('admin_required')) {
      console.error(
        '\n  The service role should bypass this. If you are using an anon key,\n' +
          '  swap it for the service role key from Project Settings → API.',
      );
    }
    process.exit(1);
  }

  for (const r of data) {
    if (r.outcome === 'inserted') inserted++;
    else if (r.outcome === 'updated') updated++;
    else if (r.outcome === 'unchanged') unchanged++;
    else failed.push(`row ${i + r.row_index}: ${r.detail}`);
  }
  process.stdout.write(`\r  imported ${Math.min(i + BATCH_SIZE, valid.length)}/${valid.length}…`);
}

console.log(`\n\n✓ ${inserted} inserted · ${updated} updated · ${unchanged} unchanged`);
if (failed.length) {
  console.log(`\n✗ ${failed.length} row(s) rejected by the database:`);
  for (const f of failed.slice(0, 20)) console.log(`  ${f}`);
}

console.log('\nRun `node scripts/report-questions.mjs` to see total coverage.');
