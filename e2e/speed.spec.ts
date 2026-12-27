// How much the page weighs, how soon the first answer comes, and that nothing jumps.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

import { expect, test } from '@playwright/test';

test('sizes', () => {
  const dir = new URL('../dist/assets/', import.meta.url);
  const sizeOf = (pattern: RegExp, isPacked = false) => readdirSync(dir)
    .filter((name) => pattern.test(name))
    .map((name) => new URL(name, dir))
    // GitHub compresses everything but fonts and pictures.
    .reduce((sum, file) => sum + (isPacked ? statSync(file).size : gzipSync(readFileSync(file)).length), 0) / 1024;

  expect(sizeOf(/\.js$/)).toBeLessThan(70);
  // The names of the cards and the codes of their pictures are loaded only if the page has to name one.
  expect(sizeOf(/^(?!cards-(en|ru)-|codes-).*\.json$/)).toBeLessThan(80);
  expect(sizeOf(/\.woff2$/, true)).toBeLessThan(220);
  expect(sizeOf(/\.webp$/, true)).toBeLessThan(450);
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
