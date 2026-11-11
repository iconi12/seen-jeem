/**
 * Writes each public page as its own HTML file, already drawn.
 *
 * Runs at the end of `npm run build`, after the normal client build (dist/)
 * and the server build of src/entry-prerender.tsx (dist-ssr/, not deployed).
 *
 * Why: without this, every address on the site sends the same empty
 * index.html and JavaScript draws the page afterwards. Google waits for that;
 * most AI search tools (ChatGPT, Perplexity, Claude…) and link previews do
 * not, so to them every page was one title and no text.
 *
 * For each page in src/platform/seo/pages.ts this writes, e.g. dist/games.html:
 *   - its own <title>, description, canonical link and share tags
 *   - its structured data (prices on the home page, the games on theirs)
 *   - the page as React draws it, inside #root
 *   - the catalog and prices it was drawn with (lib/seed.ts), so the browser
 *     starts from the same data and the page does not change under the reader
 * Cloudflare serves dist/games.html for /games on its own; the app still
 * takes over in the browser exactly as before.
 *
 * The catalog and prices are fetched live from Supabase here. If that fails
 * the build goes on with the built-in copy and says so — a deploy should not
 * stop because the database was slow — but a page that fails to DRAW stops
 * the build, because that is a bug that would also break in the browser.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEnv } from 'vite';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');

// React warns once per page that layout effects do not run on the server.
// That is the point here (they run in the browser), so the warning is noise.
const consoleError = console.error;
console.error = (...args) => {
  if (String(args[0]).includes('useLayoutEffect does nothing on the server')) return;
  consoleError(...args);
};

const { render, PUBLIC_PAGES, SITE_URL } = await import(
  pathToFileURL(join(ROOT, 'dist-ssr', 'entry-prerender.js')).href
);

/* ── Live data ─────────────────────────────────────────── */

// Cloudflare's build passes these as build variables; locally they come
// from .env. Same names the app itself is built with.
const env = { ...loadEnv('production', ROOT, 'VITE_'), ...process.env };
const SUPABASE_URL = env.VITE_SUPABASE_URL;
const SUPABASE_KEY = env.VITE_SUPABASE_ANON_KEY;

async function rpc(name) {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('no Supabase credentials');
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error(`${name}: not a list`);
  return rows;
}

async function tryRpc(name) {
  try {
    return await rpc(name);
  } catch (err) {
    console.warn(`prerender: ${name} failed (${err.message}); using the built-in copy`);
    return undefined;
  }
}

const [catalog, packages] = await Promise.all([
  tryRpc('list_game_catalog'),
  tryRpc('list_packages'),
]);
const seed = {
  ...(catalog?.length ? { catalog } : {}),
  ...(packages?.length ? { packages } : {}),
};

/* ── Structured data ───────────────────────────────────── */

const ORG = { '@id': `${SITE_URL}/#organization` };
const SITE = { '@id': `${SITE_URL}/#website` };

function packageName(n) {
  if (n === 1) return 'باقة لعبة وحدة';
  if (n === 2) return 'باقة لعبتين';
  if (n <= 10) return `باقة ${n} ألعاب`;
  return `باقة ${n} لعبة`;
}

function productsLd(rows) {
  return rows.map((p) => {
    const price = Number(p.price);
    return {
      '@type': 'Product',
      '@id': `${SITE_URL}/#package-${p.games}`,
      name: `${packageName(p.games)} من فطنة`,
      description:
        'رصيد ألعاب يضاف لحسابكم في فطنة ويصلح لأي لعبة. دفعة وحدة بلا اشتراك ولا تجديد تلقائي.',
      image: `${SITE_URL}/og.png`,
      brand: { '@type': 'Brand', name: 'فطنة' },
      offers: {
        '@type': 'Offer',
        url: `${SITE_URL}/#packages`,
        price,
        priceCurrency: 'SAR',
        availability: 'https://schema.org/InStock',
        priceSpecification: {
          '@type': 'PriceSpecification',
          price,
          priceCurrency: 'SAR',
          valueAddedTaxIncluded: true,
        },
        seller: ORG,
      },
    };
  });
}

function breadcrumb(name, path) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'الألعاب', item: `${SITE_URL}/games` },
      ...(path ? [{ '@type': 'ListItem', position: 3, name, item: SITE_URL + path }] : []),
    ],
  };
}

function gameLd({ path, name, description, genre }) {
  return [
    {
      '@type': 'VideoGame',
      '@id': `${SITE_URL}${path}#game`,
      name,
      description,
      url: SITE_URL + path,
      inLanguage: 'ar',
      gamePlatform: 'متصفح الويب',
      applicationCategory: 'GameApplication',
      operatingSystem: 'Any',
      playMode: 'MultiPlayer',
      genre,
      publisher: ORG,
      isPartOf: SITE,
    },
    breadcrumb(name, path),
  ];
}

function nameOf(id, fallback) {
  return catalog?.find((g) => g.id === id)?.name_ar || fallback;
}

const STRUCTURED = {
  '/': () => (packages?.length ? productsLd(packages) : []),
  '/about': () => [
    {
      '@type': 'AboutPage',
      '@id': `${SITE_URL}/about#page`,
      url: `${SITE_URL}/about`,
      name: 'من نحن',
      inLanguage: 'ar',
      about: ORG,
      isPartOf: SITE,
    },
  ],
  '/games': () => [breadcrumb()],
  '/qa/setup': () =>
    gameLd({
      path: '/qa/setup',
      name: nameOf('seen-jeem', 'السوال و جوابة'),
      description:
        'لعبة أسئلة جماعية بين فريقين على شاشة وحدة: ست فئات من اختياركم و36 سؤالاً بنقاط 100 و300 و500، ولكل فريق ثلاث وسائل مساعدة.',
      genre: ['أسئلة', 'معلومات عامة'],
    }),
  '/huroof/setup': () =>
    gameLd({
      path: '/huroof/setup',
      name: nameOf('huroof', 'حروف'),
      description:
        'لوحة فيها 25 حرفاً على الشاشة، وكل لاعب يضغط الجرس من جواله. فريق يوصل أعلى بأسفل والثاني يمين بيسار.',
      genre: ['حروف', 'أسئلة'],
    }),
  '/mafia/setup': () =>
    gameLd({
      path: '/mafia/setup',
      name: nameOf('mafia', 'مافيا'),
      description:
        'لعبة مافيا جماعية من 4 إلى 20 لاعب: كل واحد يعرف دوره من جواله (مافيا، طبيب، محقق، مواطن)، والشاشة هي الراوي.',
      genre: ['مافيا', 'ألعاب أدوار', 'ألعاب جماعية'],
    }),
};

/* ── Writing the pages ─────────────────────────────────── */

const attr = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Inside <script>, only a closing tag can break out; escaping < covers it.
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');

const template = readFileSync(join(DIST, 'index.html'), 'utf8');
for (const marker of ['<!--page-meta-->', '<div id="root"></div>', '<title>']) {
  if (!template.includes(marker)) throw new Error(`prerender: index.html has no ${marker}`);
}

/*
 * dist/index.html is the home page, and ALSO what Cloudflare sends for every
 * address that is not a file — a game room, the basket, /mafia/join/ABC.
 * Those must not flash the home page while the app loads, so on any other
 * address this empties #root before anything is drawn.
 */
const FALLBACK_GUARD =
  "<script>if(location.pathname!=='/'){var r=document.getElementById('root');if(r)r.textContent='';}</script>";

const report = [];
for (const page of PUBLIC_PAGES) {
  const url = SITE_URL + page.path;
  const ld = STRUCTURED[page.path]?.() ?? [];
  const head = [
    `<link rel="canonical" href="${attr(url)}" />`,
    `<meta property="og:title" content="${attr(page.title)}" />`,
    `<meta property="og:description" content="${attr(page.description)}" />`,
    `<meta property="og:url" content="${attr(url)}" />`,
    `<meta name="twitter:title" content="${attr(page.title)}" />`,
    `<meta name="twitter:description" content="${attr(page.description)}" />`,
    ...(ld.length
      ? [`<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@graph': ld })}</script>`]
      : []),
    ...(Object.keys(seed).length
      ? [`<script id="ftnah-seed" type="application/json">${json(seed)}</script>`]
      : []),
  ].join('\n    ');

  const body = render(page.path, seed);

  // Function replacers throughout: a «$» in the page would otherwise be read
  // as a replacement pattern.
  const html = template
    .replace(/<title>[^<]*<\/title>/, () => `<title>${attr(page.title)}</title>`)
    .replace(
      /(<meta\s+name="description"\s+content=")[^"]*(")/,
      (_, a, b) => a + attr(page.description) + b,
    )
    .replace('<!--page-meta-->', () => head)
    .replace(
      '<div id="root"></div>',
      () => `<div id="root">${body}</div>${page.path === '/' ? FALLBACK_GUARD : ''}`,
    );

  const out = join(DIST, page.file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);

  const words = body.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
  report.push(`${page.path.padEnd(15)} → dist/${page.file.padEnd(18)} ${words} words`);
}

/* ── Inline scripts vs the security policy ─────────────────
   public/_headers lists the sha256 of each small inline script the pages
   run (the theme script, FALLBACK_GUARD). If one changes and the list does
   not, the policy would flag it — so stop here and say what to put there. */
{
  const headers = readFileSync(join(DIST, '_headers'), 'utf8');
  const missing = new Set();
  for (const page of PUBLIC_PAGES) {
    const html = readFileSync(join(DIST, page.file), 'utf8');
    for (const m of html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/application\/(ld\+)?json/.test(m[1])) continue; // data, never run
      const hash = `sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}`;
      if (!headers.includes(`'${hash}'`)) missing.add(hash);
    }
  }
  if (missing.size) {
    throw new Error(
      `prerender: an inline script changed. Put these in script-src in public/_headers ` +
        `(and drop the old ones): ${[...missing].map((h) => `'${h}'`).join(' ')}`,
    );
  }
}

console.log(
  `prerender: ${PUBLIC_PAGES.length} pages` +
    ` (catalog: ${catalog ? 'live' : 'built-in'}, prices: ${packages ? 'live' : 'built-in'})\n  ` +
    report.join('\n  '),
);
