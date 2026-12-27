// The timeline of the versions: a rail of marks on a wide screen, a list on a phone.

import { expect, type Locator, type Page, test } from '@playwright/test';

import versions from '../data/timeline.json' with { type: 'json' };

const newest = versions.at(-1)!.id;
const newestMonth = new Date(newest).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

const rail = (page: Page) => page.getByRole('list', { name: 'Timeline' });
const mark = (page: Page, name: string) => rail(page).getByRole('button', { name, exact: true });
const chosen = (page: Page) => rail(page).locator('[aria-current="true"]');
const list = (page: Page) => page.getByLabel('Game version');

/** The whole mark is inside the rail, and the rail does not move any more. */
async function expectInRail(page: Page, mark: Locator) {
  await expect.poll(async () => {
    const [outer, inner] = [await rail(page).boundingBox(), await mark.boundingBox()];
    return outer && inner && inner.x >= outer.x && inner.x + inner.width <= outer.x + outer.width;
  }).toBe(true);
}

test('keys_move_the_choice', async ({ page }) => {
  await page.goto('#v=2017-08-10&sets=ICECROWN');
  await expect(chosen(page)).toHaveAccessibleName('Frozen Throne, Aug 2017');
  await expectInRail(page, chosen(page));
  // One stop for the keyboard, not one for each version.
  await expect(rail(page).locator('button:not([tabindex="-1"])')).toHaveCount(1);
  await chosen(page).focus();
  for (const [key, name, version] of [
    ['ArrowRight', 'Kobolds, Dec 2017', '2017-12-07'],
    ['ArrowLeft', 'Frozen Throne, Aug 2017', '2017-08-10'],
    ['Home', 'Classic, Mar 2014', '2014-03-11'],
    ['ArrowLeft', 'Classic, Mar 2014', '2014-03-11'],
    ['End', new RegExp(`, ${newestMonth}$`), newest],
  ] as const) {
    await page.keyboard.press(key);
    await expect(chosen(page)).toHaveCount(1);
    await expect(chosen(page)).toHaveAccessibleName(name);
    await expect(chosen(page)).toBeFocused();
    await expect(list(page)).toHaveValue(version);
    await expectInRail(page, chosen(page));
  }
});

test('choice_changes_the_link_and_the_answer', async ({ page }) => {
  await page.goto('#v=2017-08-10&sets=ICECROWN');
  await expect(page.getByRole('region', { name: 'Then' })).toContainText('342 packs');
  await mark(page, 'New rules, Mar 2020').click();
  await expect(page).toHaveURL(/#v=2020-03-26&sets=ICECROWN$/);
  await expect(page.getByRole('region', { name: 'Then' })).not.toContainText('342 packs');
  await expect(page.getByText('changes: Classic, Hall of Fame', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Later' }).click();
  await expect(page).toHaveURL(/#v=2020-04-07&/);
  await expectInRail(page, chosen(page));
  await list(page).selectOption('2014-03-11');
  await expect(chosen(page)).toHaveAccessibleName('Classic, Mar 2014');
  await expect(page.getByRole('button', { name: 'Earlier' })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: 'Earlier' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Earlier' })).toBeFocused();
  await expect(list(page)).toHaveValue('2014-03-11');
});

test('rail_can_be_dragged', async ({ page }) => {
  await page.goto('#v=2020-04-07');
  await expectInRail(page, chosen(page));
  const { x, y, width } = (await chosen(page).boundingBox())!;
  await page.mouse.move(x + width / 2, y + 10);
  await page.mouse.down();
  await page.mouse.move(x + 300, y + 10, { steps: 5 });
  await page.mouse.up();
  // The rail has moved with the hand, and nothing new is chosen.
  expect((await chosen(page).boundingBox())!.x).toBeCloseTo(x + 300 - width / 2, -1);
  await expect(list(page)).toHaveValue('2020-04-07');
  await page.mouse.move(x + 300, y + 10);
  await page.mouse.down();
  await page.mouse.up();
  await expect(list(page)).toHaveValue('2020-04-07');
});

test('timeline_keeps_its_height', async ({ page }) => {
  await page.goto('#v=2017-08-10&sets=ICECROWN');
  for (const language of ['ru', 'en']) {
    await page.getByLabel(/^(Language|Язык)$/).selectOption(language);
    for (const width of [640, 744, 1024, 1100, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const heights = await page.evaluate(async () => {
        const list = document.querySelector<HTMLSelectElement>('.timeline-window select')!;
        const heights: number[] = [];
        for (const { value } of [...list.options]) {
          list.value = value;
          list.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((resolve) => requestAnimationFrame(resolve));
          heights.push(document.querySelector('.timeline')!.getBoundingClientRect().height);
        }
        return heights;
      });
      expect(heights.length).toBeGreaterThan(60);
      // The longest names take one more line, and nothing more.
      expect(Math.max(...heights) - Math.min(...heights), `${language}, ${width}`).toBeLessThanOrEqual(28);
    }
  }
});

test('phone_has_a_list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('#v=2017-08-10&sets=ICECROWN');
  await expect(list(page)).toHaveValue('2017-08-10');
  await expect(rail(page)).toBeHidden();
  await list(page).selectOption('2017-12-07');
  await expect(page).toHaveURL(/#v=2017-12-07&sets=ICECROWN$/);
  // The rail comes when the phone is turned, and it shows the choice.
  await page.setViewportSize({ width: 800, height: 390 });
  await expectInRail(page, chosen(page));
});
