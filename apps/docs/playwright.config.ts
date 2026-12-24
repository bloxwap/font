import { defineConfig, devices } from '@playwright/test';
// Verifies a served site (DOCS_URL, e.g. `npm run preview` or the deployed docs) in Chromium and WebKit.
const configuredWorkers = Number(process.env.PLAYWRIGHT_WORKERS);
const workers = Number.isInteger(configuredWorkers) && configuredWorkers > 0 ? configuredWorkers : 1;

export default defineConfig({
  testDir: './test',
  fullyParallel: true,
  workers,
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { reducedMotion: 'reduce', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {}) } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
