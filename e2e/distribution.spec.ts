// The chart of the distribution and the probability of the answer.

import { expect, type Page, test } from '@playwright/test';

const frozenThrone = '#v=2017-08-10&sets=ICECROWN';

const side = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const slider = (page: Page) => page.getByRole('slider', { name: 'Probability' });
const numberOf = async (page: Page, name: string) =>
  Number((await side(page, name).locator('.number-figure').innerText()).replaceAll(/\D/g, ''));

async function open(page: Page, hash: string) {
  await page.goto(hash);
  await expect(page.getByRole('status')).toHaveText(/^The answer is ready\./);
}

/** The table under the chart, for example `90% | 342 packs | 323 packs`. */
async function table(page: Page): Promise<string[]> {
  await page.locator('.distribution').getByText('The same as a table').click();
  return page.locator('.distribution tr').evaluateAll((rows) => rows.map((row) =>
    [...row.children].map((cell) => cell.textContent.trim()).join(' | ')));
}

test('mark_can_be_dragged', async ({ page }) => {
  await open(page, frozenThrone);
  expect([await numberOf(page, 'Then'), await numberOf(page, 'Now')]).toEqual([342, 323]);
  const knob = page.locator('.chart-row.of-then .chart-knob');
  await knob.scrollIntoViewIfNeeded();
  const box = (await knob.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y + 5, { steps: 5 });
  // Both sides follow, because there is only one probability.
  await expect.poll(() => numberOf(page, 'Then')).toBeLessThan(335);
  expect(await numberOf(page, 'Now')).toBeLessThan(323);
  await page.mouse.up();

  const percent = Number(await slider(page).inputValue());
  expect(percent).toBeLessThan(90);
  await expect(side(page, 'Then')).toContainText(`enough with ${percent}% probability`);
  await expect(page).toHaveURL(new RegExp(`&c=${percent}$`));
  // Without the button the mark stays where it is.
  await page.mouse.move(x + 40, y);
  expect(await slider(page).inputValue()).toBe(String(percent));
  // The mark ends where the slider ends.
  await page.mouse.move((await knob.boundingBox())!.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(0, y, { steps: 3 });
  await page.mouse.up();
  await expect(slider(page)).toHaveValue('50');
});

test('arrows_change_the_probability', async ({ page }) => {
  await open(page, frozenThrone);
  await slider(page).focus();
  for (let step = 0; step < 5; step++) await page.keyboard.press('ArrowRight');
  await expect(side(page, 'Then')).toContainText('enough with 95% probability');
  expect(await numberOf(page, 'Then')).toBeGreaterThan(342);
  await expect(page).toHaveURL(/&c=95$/);
});

test('pointer_tells_the_share', async ({ page }) => {
  await open(page, frozenThrone);
  const text = page.locator('.chart-text');
  const explanation = await text.innerText();
  const row = page.locator('.chart-row.of-now .chart-bars');
  await row.scrollIntoViewIfNeeded();
  const { x, y, width, height } = (await row.boundingBox())!;
  await page.mouse.move(x + 1, y + height / 2);
  await expect(text).toHaveText(/With \d+ packs, the goal is complete for [01]% of players then and [01]% now\./);
  await page.mouse.move(x + width - 1, y + height / 2);
  await expect(text).toHaveText(/With \d+ packs, the goal is complete for 100% of players then and (99|100)% now\./);
  await page.mouse.move(x, y - 400);
  await expect(text).toHaveText(explanation);
});

test('table_has_the_same_answer', async ({ page }) => {
  await open(page, frozenThrone);
  const rows = await table(page);
  expect(rows).toHaveLength(6);
  expect(rows[0]).toBe('Probability | Then | Now');
  for (const row of rows.slice(1)) {
    const [percent, then, now] = row.split(' | ');
    await slider(page).fill(parseInt(percent).toString());
    expect([then, now]).toEqual([`${await numberOf(page, 'Then')} packs`, `${await numberOf(page, 'Now')} packs`]);
  }
});

test('sure_answer_has_no_chart', async ({ page }) => {
  // The adventure has all of these cards, so the probability changes nothing.
  await open(page, '#v=2014-12-08&sets=NAXX');
  await expect(side(page, 'Then')).toContainText('0 packs');
  await expect(page.locator('.prices')).toBeVisible();
  await expect(page.locator('.distribution')).toHaveCount(0);
});
