// A narrow screen, very large letters, and the pack on the corner of the page.

import { expect, type Page, test } from '@playwright/test';

const frozenThrone = '#v=2017-08-10&sets=ICECROWN';

const bar = (page: Page) => page.getByRole('navigation', { name: /^(How many packs|Сколько паков)$/ });

async function openCalculator(page: Page, hash: string) {
  await page.goto(hash);
  await expect(page.getByRole('status')).toHaveText(/The answer is ready\.|Ответ готов\./);
}

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('phone_bar_shows_both_answers', async ({ page }) => {
    await openCalculator(page, frozenThrone);
    await expect(bar(page)).toHaveText('Then 342Now 323');

    // The bar covers nothing at the end of the page.
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const lastLine = await page.getByRole('link', { name: 'Source code' }).boundingBox();
    const top = (await bar(page).boundingBox())!.y;
    expect(lastLine!.y + lastLine!.height).toBeLessThanOrEqual(top);

    await bar(page).getByRole('link').click();
    await expect(page.getByRole('heading', { name: 'How many packs' })).toBeInViewport();
    // The settings are still in the address.
    await expect(page).toHaveURL(/#v=2017-08-10&sets=ICECROWN$/);
  });

  test('pack_stays_inside_the_window', async ({ page }) => {
    await openCalculator(page, frozenThrone);
    await page.getByRole('button', { name: 'Open a pack' }).click();
    const widths = await page.evaluate(() => {
      const moving = document.getAnimations();
      return Array.from({ length: 26 }, (_, i) => {
        for (const animation of moving) {
          animation.pause();
          animation.currentTime = i * 50;
        }
        return document.documentElement.scrollWidth;
      });
    });
    expect(new Set(widths)).toEqual(new Set([390]));
  });

  test('bar_tells_about_a_failure', async ({ page }) => {
    await page.route('**/*.wasm', (route) => route.abort());
    await page.goto(frozenThrone);
    await expect(bar(page)).toHaveText('The calculation did not work');
    await page.unroute('**/*.wasm');
    await bar(page).getByRole('link').click();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(bar(page)).toHaveText('Then 342Now 323');
  });
});

test('bar_comes_when_the_numbers_leave', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openCalculator(page, '#v=2020-08-06&sets=ICECROWN');
  const number = page.getByRole('region', { name: 'Then' }).locator('.number-figure');
  await expect(bar(page)).toBeHidden();
  await page.getByRole('group', { name: 'Show prices in' }).scrollIntoViewIfNeeded();
  await expect(number).not.toBeInViewport();
  await expect(bar(page)).toHaveText(/^Then \d+Now \d+$/);
  await bar(page).getByRole('link').click();
  await expect(number).toBeInViewport({ ratio: 1 });
  await expect(bar(page)).toBeHidden();
});

test('bar_waits_for_numbers_below_the_window', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 600 });
  // The reasons of both sides need more room than the window has.
  await openCalculator(page, '#v=2018-12-04&sets=HOF&dust=off');
  await expect(page.getByRole('region', { name: 'Then' }).getByRole('listitem').first()).toBeAttached();
  await expect(bar(page)).toBeHidden();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(bar(page)).toBeVisible();
});

test('long_texts_fit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openCalculator(page, '#v=2018-12-04&sets=HOF&packs=golden&q=golden');
  await page.getByLabel('Language').selectOption('ru');
  // As if the player had chosen letters of twice the size in the browser.
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

  const cut = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((element) => {
    const { right, left, width, height } = element.getBoundingClientRect();
    // Texts only for who hears the page are one pixel wide, and the timeline scrolls on purpose.
    if (width <= 1 || height <= 1 || element.closest('.timeline, .pack, svg')) return false;
    return right > innerWidth + 1 || left < -1;
  }).map((element) => element.outerHTML.slice(0, 120)));
  expect(cut).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('pack_opens', async ({ page }) => {
  await openCalculator(page, frozenThrone);
  const pack = page.getByRole('button', { name: 'Open a pack' });
  await expect(pack).not.toHaveClass(/pack-opening/);
  await pack.click();
  await expect(pack).toHaveClass(/pack-opening/);
  const times = await page.evaluate(() => document.getAnimations().map(({ effect }) => effect!.getComputedTiming().endTime));
  expect(Math.max(...times.map(Number))).toBeLessThanOrEqual(1400);
  await expect(pack).not.toHaveClass(/pack-opening/);
});

test('reduced_motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(frozenThrone);
  await expect(page.locator('.pack-open')).toBeVisible();
  // While the calculation runs, and at its end.
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(page.getByRole('status')).toHaveText(/The answer is ready\./);
  await page.getByRole('radio', { name: 'Standard' }).check();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});
