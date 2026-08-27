/// <reference types="vite/client" />

/**
 * The variables the browser bundle is allowed to read.
 *
 * Every VITE_ variable is inlined into the JavaScript that ships to every
 * visitor. That is why only the PUBLISHABLE Moyasar key appears here — the
 * secret key lives in a Supabase Edge Function secret and nowhere else.
 */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_MOYASAR_PUBLISHABLE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
