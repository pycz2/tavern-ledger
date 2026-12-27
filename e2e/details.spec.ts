// The sheet under the pages: the packs to buy, the whole sets and the sources of the numbers.

import { expect, type Page, test } from '@playwright/test';

const section = (page: Page, title: string) =>
  page.locator('.section', { has: page.getByRole('heading', { name: title, exact: true }) });

async function open(page: Page, hash: string) {
  await page.goto(hash);
  await expect(page.getByRole('status')).toHaveText(/^The answer is ready\./);
}

/** The rows of the plan: the name of the pack and its number for each side. */
function plan(page: Page): Promise<{ name: string; counts: number[] }[]> {
  return section(page, 'Plan').locator('.plan-row').evaluateAll((rows) => rows.map((row) => ({
    name: row.querySelector('.plan-name')!.textContent.trim(),
    counts: [...row.querySelectorAll('.plan-count')].map(({ textContent }) =>
      (textContent.startsWith('less') ? 0 : parseFloat(textContent.replaceAll(',', '')))),
  })));
}

const sum = (numbers: number[]) => numbers.reduce((sum, number) => sum + number, 0);

/** The numbers on the right page, `808.8 on average`. */
async function averages(page: Page): Promise<number[]> {
  const texts = await page.getByText(/^[\d,.]+ on average$/).allInnerTexts();
  return texts.map((text) => parseFloat(text.replaceAll(',', '')));
}

test('plan_adds_up_to_the_average', async ({ page }) => {
  // The player opens the ten free packs too, but does not buy them.
  for (const hash of ['#v=2014-12-08', '#v=2014-12-08&extra=expert1:10', '#v=2026-10-20']) {
    await page.goto('about:blank');
    await open(page, hash);
    const [rows, means] = [await plan(page), await averages(page)];
    expect(means.length).toBe(rows[0].counts.length);
    means.forEach((mean, side) => {
      expect(Math.abs(sum(rows.map(({ counts }) => counts[side])) - mean)).toBeLessThanOrEqual(1);
    });
    const needed = rows.map(({ counts }) => sum(counts));
    expect(needed).toEqual(needed.toSorted((a, b) => b - a));
  }
});

test('long_plan_is_folded', async ({ page }) => {
  await open(page, '');
  const rows = section(page, 'Plan').locator('.plan-row');
  await expect(rows.filter({ visible: true })).toHaveCount(10);
  await section(page, 'Plan').getByText(/\d+ more kinds of packs/).click();
  await expect(rows.filter({ visible: true })).toHaveCount(await rows.count());
  expect(await rows.count()).toBeGreaterThan(30);
});

test('whole_sets_have_prices', async ({ page }) => {
  await open(page, '#v=2014-12-08');
  const rows = await section(page, 'Whole sets').locator('tr').evaluateAll((rows) => rows.map((row) =>
    [...row.children].map((cell) => cell.textContent.trim()).join(' | ')));
  expect(rows).toEqual([
    'Set | Gold | US dollars | Runestones',
    'Adventures', 'Naxxramas', 'Then | 3,500 | $24.99 | not sold', 'Now | 2,800 | not for sale | 2,500',
  ]);
  await open(page, '#v=2014-12-08&adv=0');
  await expect(section(page, 'Whole sets')).toHaveCount(0);
});

test('sources_are_safe_links', async ({ page }) => {
  await open(page, '#v=2014-12-08');
  const sources = section(page, 'Where these numbers come from');
  await expect(sources.getByRole('link', { name: 'reddit.com' })).toBeVisible();
  // What is the same for several sets stands there once.
  await expect(sources.getByText('Price in gold: adventures')).toHaveCount(1);
  // The rules of the day and the current ones.
  await expect(sources.getByText('Pack rules since March 11, 2014')).toBeVisible();
  await expect(sources.getByText('Pack rules since November 14, 2023')).toBeVisible();

  const links = await page.locator('a[href]:not([href^="#"])').evaluateAll((links) =>
    links.map((link) => [link.getAttribute('href')!, link.getAttribute('rel')]));
  expect(links.length).toBeGreaterThan(10);
  for (const [address, rel] of links) {
    expect(address).toMatch(/^https:\/\//);
    // The links to HSReplay hide this page too.
    expect(rel, address!).toMatch(/^noopener( noreferrer)?$/);
  }
});

test('a_goal_out_of_reach_has_sources_too', async ({ page }) => {
  await open(page, '#v=2018-12-04&sets=HOF&dust=off');
  await expect(section(page, 'Plan')).toHaveCount(0);
  await expect(section(page, 'Where these numbers come from').getByRole('link').first()).toBeVisible();
});
