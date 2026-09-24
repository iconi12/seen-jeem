import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
});