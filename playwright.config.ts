import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 120_000,
  workers: 3, fullyParallel: true,
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1000, height: 640 },
    launchOptions: {
      executablePath: process.env.CHROME_PATH,
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: [
    { command: 'npm run build && npm run preview -- --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 180_000 },
    { command: 'node e2e/relay.mjs 7447', port: 7447, reuseExistingServer: true },
  ],
});
