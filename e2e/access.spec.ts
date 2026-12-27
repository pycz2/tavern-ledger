// The whole page for who does not see it well or does not use a mouse.

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const STATES = {
  'two answers': '#v=2017-08-10&sets=ICECROWN',
  'all cards': '',
  'packs that nobody sold': '#v=2018-12-04&sets=HOF&packs=golden&q=golden',
  'out of reach': '#v=2014-12-08&sets=NAXX&buy=none',
  'part of the goal, all currencies': '#v=2024-07-23&sets=ISLAND_VACATION&pct=60&extra=golden-whizbangs-workshop:5&cur=gold,USD,EUR,GBP,runestones',
};

async function openCalculator(page: Page, hash: string) {
  // Another hash alone does not load the page again.
  await page.goto('about:blank');
  await page.goto(hash);
  await expect(page.getByRole('status')).toHaveText(/The answer is ready\.|Ответ готов\./);
}

for (const { colorScheme, locale, width } of [
  { colorScheme: 'light', locale: 'en-US', width: 1440 }, { colorScheme: 'dark', locale: 'ru-RU', width: 390 },
] as const) {
  test.describe(`${colorScheme}, ${locale}`, () => {
    test.use({ colorScheme, locale, viewport: { width, height: 900 } });
    test('whole_page_passes_axe', async ({ page }) => {
      for (const [state, hash] of Object.entries(STATES)) {
        await openCalculator(page, hash);
        // Everything that can be opened has texts too.
        await page.evaluate(() => { for (const details of document.querySelectorAll('details')) details.open = true; });
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]), state).toEqual([]);
      }
    });
  });
}

for (const width of [1440, 390]) {
  test(`keyboard_only, ${width}`, async ({ page, browserName }) => {
    // Safari goes to links and buttons only with Option.
    const next = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await page.setViewportSize({ width, height: 844 });
    await openCalculator(page, STATES['two answers']);
    const seen: string[] = [];
    for (let i = 0; i < 200; i++) {
      await page.keyboard.press(next);
      const focused = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body) return null;
        // Some controls draw the focus around their label.
        const ring = [element, element.parentElement!, element.nextElementSibling]
          .some((part) => part && getComputedStyle(part).outlineStyle !== 'none');
        const { top, bottom } = element.getBoundingClientRect();
        const bar = document.querySelector('.phone-bar')!;
        const end = bar.contains(element) ? innerHeight : Math.min(innerHeight, bar.getBoundingClientRect().top || innerHeight);
        const text = element.closest('label')?.textContent || element.getAttribute('aria-label') || element.textContent!;
        return { text, problem: ring ? (top >= -1 && bottom <= end + 1 ? '' : `from ${top} to ${bottom} of ${end}`) : 'no ring' };
      });
      if (focused === null) break;
      expect(focused.problem, focused.text).toBe('');
      seen.push(focused.text);
    }
    for (const part of ['Skip to the answer', 'Copy link', 'Earlier', 'Frozen Throne', 'Open a pack', 'Where the data comes from']) {
      expect(seen.some((text) => text.includes(part)), part).toBe(true);
    }
  });
}
