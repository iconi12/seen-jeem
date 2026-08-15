#!/usr/bin/env node
/**
 * Screenshots every screen in the app, without needing a Supabase project.
 *
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/ui-preview.mjs
 *
 * A real backend is not required to review layout, so this fakes one:
 * a session is injected into localStorage and the PostgREST endpoints are
 * intercepted with fixture data. That keeps design review a one-command
 * loop instead of a round trip through a live database.
 *
 * Output: ui/*.png
 *
 * Playwright is not a project dependency (it pulls ~150MB of browsers).
 * Install it only when you want screenshots:  npm i -D --no-save playwright
 */

import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.PREVIEW_URL ?? 'http://localhost:4173';
const OUT = 'ui';
const PROJECT_REF = 'demo'; // must match the host in .env used for the build

mkdirSync(OUT, { recursive: true });

// ── fixtures ────────────────────────────────────────────────

const USER_ID = '11111111-1111-1111-1111-111111111111';

const SESSION = {
  access_token: 'preview-access-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: 'preview-refresh-token',
  user: {
    id: USER_ID,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'musaad@example.com',
    app_metadata: {},
    user_metadata: { display_name: 'مساعد' },
    created_at: '2026-01-01T00:00:00Z',
  },
};

const CATEGORIES = [
  ['his', 'تاريخ', 'ت', 'general', 'معلومات عامة'],
  ['geo', 'جغرافيا', 'ج', 'general', 'معلومات عامة'],
  ['sci', 'علوم', 'ع', 'general', 'معلومات عامة'],
  ['art', 'فنون', 'ف', 'arts', 'فنون وأدب'],
  ['lit', 'أدب', 'أ', 'arts', 'فنون وأدب'],
  ['spo', 'رياضة', 'ر', 'fun', 'رياضة وترفيه'],
  ['tec', 'تقنية', 'ق', 'fun', 'رياضة وترفيه'],
  ['rid', 'ألغاز', 'ل', 'fun', 'رياضة وترفيه'],
].map(([slug, name, letter, sectionId, sectionTitle], i) => ({
  id: `cat-${slug}`,
  slug,
  name_ar: name,
  letter_ar: letter,
  section_id: sectionId,
  section_title: sectionTitle,
  sort_order: i,
  total_count: 48,
  // Deliberately leave one category low so the warning state is visible.
  unseen_count: slug === 'rid' ? 4 : 42,
  is_playable: true,
}));

const SAMPLE_QUESTIONS = {
  his: ['من هو أول خليفة في الإسلام؟', 'أبو بكر الصديق'],
  geo: ['ما أطول نهر في العالم؟', 'نهر النيل'],
  sci: ['ما أقرب كوكب إلى الشمس؟', 'عطارد'],
  art: ['من رسم لوحة الموناليزا؟', 'ليوناردو دافنشي'],
  spo: ['كم لاعباً لكل فريق داخل ملعب كرة القدم؟', '١١ لاعباً'],
  rid: ['ما الشيء الذي يمشي ويقف وليست له أرجل؟', 'الساعة'],
};

const BOARD_SLUGS = ['his', 'geo', 'sci', 'spo', 'art', 'rid'];

function buildBoardFixture() {
  const rows = [];
  BOARD_SLUGS.forEach((slug, col) => {
    [1, 2, 3].forEach((level) => {
      for (let n = 0; n < 2; n++) {
        const [q, a] = SAMPLE_QUESTIONS[slug];
        rows.push({
          question_id: `${slug}-${level}-${n}`,
          category_id: `cat-${slug}`,
          category_slug: slug,
          category_name_ar: CATEGORIES.find((c) => c.slug === slug).name_ar,
          level,
          points: level === 1 ? 100 : level === 2 ? 300 : 500,
          text_ar: q,
          answer_ar: a,
          column_index: col,
          row_index: (level - 1) * 2 + n,
          is_repeat: false,
        });
      }
    });
  });
  return rows;
}

const GAMES_HISTORY = [
  {
    id: 'g1', created_at: '2026-08-14T19:20:00Z', finished_at: '2026-08-14T20:05:00Z',
    status: 'finished', team_a_name: 'فريق الصقور', team_b_name: 'فريق النسور',
    team_a_score: 3400, team_b_score: 2700,
    category_names: ['تاريخ', 'جغرافيا', 'علوم', 'رياضة', 'فنون', 'ألغاز'],
    is_replayable: true,
  },
  {
    id: 'g2', created_at: '2026-08-11T21:00:00Z', finished_at: null,
    status: 'active', team_a_name: 'الأصدقاء', team_b_name: 'العائلة',
    team_a_score: 900, team_b_score: 1500,
    category_names: ['أدب', 'تقنية', 'علوم', 'تاريخ', 'فنون', 'رياضة'],
    is_replayable: true,
  },
  {
    id: 'g3', created_at: '2026-08-02T18:30:00Z', finished_at: '2026-08-02T19:10:00Z',
    status: 'abandoned', team_a_name: 'الفريق الأول', team_b_name: 'الفريق الثاني',
    team_a_score: 600, team_b_score: 600,
    category_names: ['جغرافيا', 'ألغاز', 'تقنية', 'أدب', 'علوم', 'فنون'],
    is_replayable: false,
  },
];

const PROFILE = {
  id: USER_ID,
  display_name: 'مساعد العيبان',
  locale: 'ar',
  is_admin: true,
};

const ADMIN_CONTENT = [
  {
    id: 'general', title_ar: 'معلومات عامة', is_published: true, sort_order: 1,
    categories: [
      { id: 'cat-his', slug: 'his', name_ar: 'تاريخ', letter_ar: 'ت', is_active: true,
        total: 48, level_1: 16, level_2: 16, level_3: 16, games: 8 },
      { id: 'cat-geo', slug: 'geo', name_ar: 'جغرافيا', letter_ar: 'ج', is_active: true,
        total: 18, level_1: 10, level_2: 6, level_3: 2, games: 1 },
    ],
  },
  {
    id: 'fun', title_ar: 'رياضة وترفيه', is_published: false, sort_order: 2,
    categories: [
      { id: 'cat-spo', slug: 'spo', name_ar: 'رياضة', letter_ar: 'ر', is_active: true,
        total: 6, level_1: 2, level_2: 2, level_3: 2, games: 1 },
      { id: 'cat-new', slug: 'new', name_ar: 'فئة جديدة', letter_ar: 'ف', is_active: true,
        total: 3, level_1: 3, level_2: 0, level_3: 0, games: 0 },
    ],
  },
];

const ENTITLEMENT = {
  user_id: USER_ID,
  plan: 'credits',
  status: 'inactive',
  current_period_end: null,
  // 0 is the default for a new account and the state most people will
  // first see, so preview it rather than a happy-path number.
  games_remaining: 0,
};

// ── harness ─────────────────────────────────────────────────

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });

async function newPage(viewport, { authed = true } = {}) {
  const context = await browser.newContext({ viewport });

  const json = (body) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });

  await context.route('**/rest/v1/rpc/list_categories*', (r) => r.fulfill(json(CATEGORIES)));
  await context.route('**/rest/v1/rpc/build_board*', (r) => r.fulfill(json(buildBoardFixture())));
  const board = () => ({ game_id: 'preview-game-id', cells: buildBoardFixture() });
  await context.route('**/rest/v1/rpc/create_game*', (r) => r.fulfill(json(board())));
  await context.route('**/rest/v1/rpc/replay_game*', (r) => r.fulfill(json(board())));
  await context.route('**/rest/v1/rpc/list_games*', (r) => r.fulfill(json(GAMES_HISTORY)));
  await context.route('**/rest/v1/rpc/mark_question_seen*', (r) => r.fulfill(json(null)));
  await context.route('**/rest/v1/rpc/finish_game*', (r) => r.fulfill(json(null)));
  // maybeSingle() asks for a single object, not an array.
  await context.route('**/rest/v1/entitlements*', (r) => r.fulfill(json(ENTITLEMENT)));
  await context.route('**/rest/v1/profiles*', (r) => r.fulfill(json(PROFILE)));
  await context.route('**/rest/v1/rpc/admin_list_content*', (r) => r.fulfill(json(ADMIN_CONTENT)));
  await context.route('**/auth/v1/**', (r) => r.fulfill(json({ ...SESSION, ...SESSION.user })));

  if (authed) {
    await context.addInitScript(
      ([key, session]) => window.localStorage.setItem(key, session),
      [`sb-${PROJECT_REF}-auth-token`, JSON.stringify(SESSION)],
    );
  }

  return context.newPage();
}

async function shot(page, name, wait = 800) {
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`  ✓ ${name}`);
}

const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };

console.log('\nrendering screens…\n');

// ── logged out ──────────────────────────────────────────────
{
  const page = await newPage(desktop, { authed: false });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await shot(page, '01-hub-logged-out');
  await page.goto(`${BASE}/signin`, { waitUntil: 'domcontentloaded' });
  await shot(page, '02-signin');
  await page.goto(`${BASE}/signup`, { waitUntil: 'domcontentloaded' });
  await shot(page, '03-signup');
  await page.close();
}

// ── logged in, full game flow ───────────────────────────────
{
  const page = await newPage(desktop);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await shot(page, '04-hub-logged-in');

  await page.goto(`${BASE}/account`, { waitUntil: 'domcontentloaded' });
  await shot(page, '04b-account', 1200);

  await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
  await shot(page, '04c-admin', 1200);

  await page.getByRole('button', { name: 'قسم جديد' }).click();
  await shot(page, '04d-admin-new-class', 400);
  await page.getByRole('button', { name: 'فئة جديدة' }).first().click();
  await page.setInputFiles('#admin-csv', {
    name: 'questions.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'question,answer,points\n' +
      'من هو أول خليفة في الإسلام؟,أبو بكر الصديق,100\n' +
      'ما أطول نهر في العالم؟,نهر النيل,100\n' +
      'في أي عام بدأت الحرب العالمية الأولى؟,عام ١٩١٤م,300\n' +
      'ما عاصمة المغرب؟,الرباط,300\n' +
      'من وضع النظرية النسبية؟,ألبرت أينشتاين,500\n' +
      'ما أعمق محيط في العالم؟,المحيط الهادئ,500\n' +
      'سؤال بنقاط خاطئة,إجابة,250\n' +
      'من هو أول خليفة في الإسلام؟,مكرر,100\n',
      'utf8',
    ),
  });
  await shot(page, '04e-admin-csv-preview', 700);

  await page.goto(`${BASE}/seen-jeem/setup`, { waitUntil: 'domcontentloaded' });
  await shot(page, '05-setup', 1200);

  // Pick six categories, then start.
  const cards = page.locator('.sj-catcard');
  for (let i = 0; i < 6; i++) await cards.nth(i).click();
  await shot(page, '06-setup-six-chosen', 400);

  await page.getByRole('button', { name: 'ابدأ اللعب' }).click();
  await page.waitForURL('**/play', { timeout: 10000 });
  await shot(page, '07-board');

  // دبل is armed from the board now, before the question is opened.
  await page.getByRole('button', { name: 'دبل' }).first().click();
  await shot(page, '07b-board-double-armed', 400);

  await page.locator('.sj-cell').first().click();
  await page.waitForURL('**/question', { timeout: 10000 });
  await shot(page, '08-question');

  await shot(page, '09-question-timer-top', 500);

  await page.getByRole('button', { name: 'عرض الإجابة' }).click();
  await page.waitForURL('**/reveal', { timeout: 10000 });
  await shot(page, '10-reveal');

  await page.locator('.sj-award').first().click();
  await page.waitForURL('**/play', { timeout: 10000 });
  await shot(page, '11-board-after-award');

  // An answered cell reopens read-only.
  await page.locator('.sj-cell--used').first().click();
  await page.waitForURL('**/reveal', { timeout: 10000 });
  await shot(page, '12-review-answered', 500);
  await page.getByRole('button', { name: 'رجوع للوحة' }).click();
  await page.waitForURL('**/play', { timeout: 10000 });

  await page.getByRole('button', { name: 'إنهاء اللعبة' }).click();
  await shot(page, '13-end-confirm', 300);
  await page.getByRole('button', { name: 'إنهاء', exact: true }).click();
  await page.waitForURL('**/result', { timeout: 10000 });
  await shot(page, '14-result');

  await page.close();
}

// ── mobile ──────────────────────────────────────────────────
{
  const page = await newPage(mobile, { authed: false });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/15-hub-mobile.png`, fullPage: true });
  console.log('  ✓ 15-hub-mobile');

  await page.goto(`${BASE}/signin`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/16-signin-mobile.png`, fullPage: true });
  console.log('  ✓ 16-signin-mobile');
  await page.close();
}

{
  const page = await newPage(mobile);
  await page.goto(`${BASE}/seen-jeem/setup`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/17-setup-mobile.png`, fullPage: true });
  console.log('  ✓ 17-setup-mobile');

  await page.goto(`${BASE}/account`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}/18-account-mobile.png`, fullPage: true });
  console.log('  ✓ 18-account-mobile');
  await page.close();
}

await browser.close();
console.log(`\ndone — ${OUT}/\n`);
