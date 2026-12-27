// Checks of the finished site in real browsers: `npm run build`, then `npm run e2e`.

import { defineConfig, devices } from '@playwright/test';

/** Another number lets two checkouts run their checks at the same time. */
const port = Number(process.env.E2E_PORT ?? 4173);
const address = `http://localhost:${port}/tavern-ledger/`;
/** The finished site has no gallery and no invented languages, so they come from the development server. */
const workshop = `http://localhost:${port + 1}/tavern-ledger/`;
export const GALLERY = `${workshop}#gallery`;
/** See `src/i18n/pseudo.ts`. */
export const pseudo = (kind: 'rtl' | 'long', hash = '') => `${workshop}?pseudo=${kind}${hash}`;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // A computer that is slow for a moment must not stop a publication. The report still names such a check.
  retries: process.env.CI ? 1 : 0,
  // Each page starts up to eight threads, so many pages at once only slow each other down.
  workers: 2,
  // All cards of the newest version take four seconds here, and much longer on a computer with two processors.
  timeout: process.env.CI ? 180_000 : 90_000,
  expect: { timeout: process.env.CI ? 60_000 : 30_000 },
  use: { baseURL: address, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
  webServer: [
    { command: `npm run preview -- --port ${port} --strictPort`, url: address },
    { command: `npm run dev -- --port ${port + 1} --strictPort`, url: workshop },
  ],
});
