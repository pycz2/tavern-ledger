// Checks of the finished site in real browsers: `npm run build`, then `npm run e2e`.

import { defineConfig, devices } from '@playwright/test';

const address = 'http://localhost:4173/tavern-ledger/';
/** The finished site has no gallery, so it comes from the development server. */
const workshop = 'http://localhost:4174/tavern-ledger/';
export const GALLERY = `${workshop}#gallery`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Each page starts up to eight threads, so many pages at once only slow each other down.
  workers: 2,
  // All cards of the newest version take four seconds here, and much longer on a computer with two processors.
  timeout: 90_000,
  expect: { timeout: 30_000 },
  use: { baseURL: address, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  webServer: [
    { command: 'npm run preview -- --port 4173 --strictPort', url: address },
    { command: 'npm run dev -- --port 4174 --strictPort', url: workshop },
  ],
});
