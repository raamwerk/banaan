import { defineConfig, devices } from '@playwright/test';

const PORT = 8799;
// Locally we use the installed Microsoft Edge / Chrome to avoid downloading browsers;
// CI installs Playwright's Chromium (see .github/workflows/ci.yml).
const channel = process.env['PLAYWRIGHT_CHANNEL'] ?? (process.env['CI'] ? undefined : 'msedge');

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1, // one shared local instance; tests create their own users
  retries: process.env['CI'] ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env['CI'] ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    ...(channel ? { channel } : {}),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...(channel ? { channel } : {}) } },
    { name: 'mobile', use: { ...devices['Pixel 7'], ...(channel ? { channel } : {}) }, testMatch: /layout\.spec\.ts/ },
  ],
  webServer: {
    command: 'node server.mjs',
    url: `http://localhost:${PORT}/api/instance`,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'pipe',
  },
});
