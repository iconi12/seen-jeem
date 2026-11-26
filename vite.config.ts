import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// https://vite.dev/config/
/**
 * The libraries in files of their own. They change far less often than the
 * site, so after a deploy a returning visitor's browser still has them and
 * only downloads what changed. Client build only: the build-time render
 * (scripts/prerender.mjs) loads them from node_modules.
 */
function vendorChunk(id: string): string | undefined {
  if (!id.includes('node_modules')) return undefined;
  if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run)[\\/]/.test(id)) {
    return 'react';
  }
  if (/[\\/]node_modules[\\/]@supabase[\\/]/.test(id)) return 'supabase';
  return undefined;
}

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react()],
  build: {
    // Small files are normally written INTO the script. The country flags
    // (PhoneField.tsx) are 250 small files: inlined, they would all be
    // downloaded to show one. Kept as files, only the flags on screen are.
    assetsInlineLimit: (file: string) => (file.includes('country-flag-icons') ? false : undefined),
    ...(isSsrBuild ? {} : { rollupOptions: { output: { manualChunks: vendorChunk } } }),
  },
  // Files are written into this folder from outside the editor (by Claude,
  // through the desktop app). Native file events on Windows can miss those
  // writes, and then the page never updates until the dev server is
  // restarted. Polling catches every write, so a change shows up in the
  // browser on its own.
  server: {
    watch: { usePolling: true, interval: 300 },
  },
  // Set to '/<repo-name>/' when deploying to GitHub Pages from a project repo.
  base: process.env.VITE_BASE ?? '/',
  resolve: {
    alias: {
      '@platform': fileURLToPath(new URL('./src/platform', import.meta.url)),
      '@games': fileURLToPath(new URL('./src/games', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
}));