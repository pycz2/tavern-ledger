// How much the page weighs, how soon the first answer comes, and that nothing jumps.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

import { expect, test } from '@playwright/test';

import { LANGUAGES, LOCALE_CODES, LOCALES } from '../src/i18n/locales.ts';

test('sizes', () => {
  const dir = new URL('../dist/assets/', import.meta.url);
  const files = readdirSync(dir).map((name) => {
    const file = new URL(name, dir);
    // GitHub compresses everything but fonts and pictures.
    const size = (/\.(woff2|webp)$/.test(name) ? statSync(file).size : gzipSync(readFileSync(file)).length) / 1024;
    // Vite adds eight letters to the name of a file.
    return { name: name.replace(/-[\w-]{8}(\.\w+)$/, '$1'), size };
  });
  const sizeOf = (isWanted: (name: string) => boolean) =>
    files.filter(({ name }) => isWanted(name)).reduce((sum, { size }) => sum + size, 0);

  // A page takes the program with the texts and names of one language. The names of the cards and the codes of their
  // pictures come only if it has to name one.
  const codes = Object.keys(LANGUAGES);
  const isExtra = (name: string) => codes.some((code) => [`${code}.js`, `${code}.json`, `cards-${code}.json`].includes(name))
    || name === 'codes.json';
  for (const code of LOCALE_CODES) {
    expect(files.map(({ name }) => name)).toContain(`${code}.js`);
    const names = LOCALES[code].game === null ? 'en.json' : `${code}.json`;
    expect(files.map(({ name }) => name)).toContain(names);
    expect(sizeOf((name) => name.endsWith('.js') && (name === `${code}.js` || !isExtra(name))), code).toBeLessThan(80);
    expect(sizeOf((name) => name.endsWith('.json') && (name === names || !isExtra(name))), code).toBeLessThan(80);
  }
  // No language needs both the Cyrillic letters and the ones of Polish.
  for (const other of [/-cyrillic-/, /-latin-ext-/]) {
    expect(sizeOf((name) => name.endsWith('.woff2') && !other.test(name))).toBeLessThan(220);
  }
  expect(sizeOf((name) => name.endsWith('.webp'))).toBeLessThan(450);
  expect(files.filter(({ name }) => /pseudo|gallery/i.test(name))).toEqual([]);
});

test('first_answer_is_fast', async ({ page }) => {
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      if (document.querySelector('.page-goal input')) performance.mark('ready');
      if (document.querySelector('.number-figure')?.textContent?.match(/\d/)) {
        performance.measure('first answer', 'ready');
        observer.disconnect();
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.goto('#v=2017-08-10&sets=ICECROWN');
  await expect(page.locator('.number-figure').first()).toHaveText(/\d/);
  const duration = await page.evaluate(() => performance.getEntriesByName('first answer')[0].duration);
  test.info().annotations.push({ type: 'first answer', description: `${Math.round(duration)} ms` });
  // A computer that tests something else at the same time is slower.
  expect(duration).toBeLessThan(process.env.CI ? 4500 : 1500);
});

test('prices_keep_their_place', async ({ page }) => {
  // A part of the goal has a second answer without whole sets, and it takes longer.
  await page.goto('#v=2020-08-06&p=60');
  await expect(page.getByRole('status')).toHaveText(/The answer is ready\./);
  await page.evaluate(() => {
    const prices = document.querySelector('.prices')!;
    const seen = { heights: new Set<number>(), waited: false };
    Object.assign(window, { seen });
    new ResizeObserver(([{ contentRect }]) => seen.heights.add(Math.round(contentRect.height))).observe(prices);
    new MutationObserver(() => {
      seen.waited ||= prices.textContent!.includes('…');
    }).observe(prices, { subtree: true, childList: true, characterData: true });
  });
  await page.getByRole('switch', { name: 'Count copies from the Core set' }).click();
  await expect(page.getByRole('status')).toHaveText(/The answer is ready\./);
  await expect(page.locator('.prices-other')).not.toContainText('…');
  const seen = await page.evaluate(() => {
    const { heights, waited } = (window as unknown as { seen: { heights: Set<number>; waited: boolean } }).seen;
    return { heights: heights.size, waited };
  });
  expect(seen).toEqual({ heights: 1, waited: true });
});

test('nothing_jumps', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium measures it');
  await page.addInitScript(() => {
    const shifts: number[] = [];
    Object.assign(window, { shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) shifts.push(entry.value);
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('#v=2017-08-10&sets=ICECROWN');
  await expect(page.getByRole('status')).toHaveText(/The answer is ready\./);
  const total = await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts.reduce((a, b) => a + b, 0));
  expect(total).toBeLessThan(0.05);
});
