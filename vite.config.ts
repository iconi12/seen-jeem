import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
