import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths, so the build works from any folder on any static host.
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'] },
});
