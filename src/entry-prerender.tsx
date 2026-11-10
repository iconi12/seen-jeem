/**
 * The build-time entry: draws one public page to an HTML string.
 *
 * Built by `vite build --ssr` into dist-ssr/ (never deployed) and called by
 * scripts/prerender.mjs once per page in PUBLIC_PAGES. Nothing here runs in
 * the browser; src/main.tsx is still the real entry.
 *
 * Only the first render happens here — effects never run on the server — so
 * no Supabase call, timer or storage write is made. What depends on fetched
 * data is drawn from the seed the script passes in.
 */
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { App } from './App';
import { setSeed, type Seed } from '@platform/lib/seed';

export { PUBLIC_PAGES, SITE_URL } from '@platform/seo/pages';

export function render(url: string, seed: Seed): string {
  setSeed(seed);
  return renderToString(
    <StaticRouter location={url}>
      <App />
    </StaticRouter>,
  );
}
