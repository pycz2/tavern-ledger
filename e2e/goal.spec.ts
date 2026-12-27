// The goal card by card: the window with all cards, the code of a deck, and what the link keeps of it.

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import { textsOffTheLines } from './layout.ts';

const frozenThrone = '#v=2017-08-10&sets=ICECROWN';
/** Thirty cards of a Hunter, some of them from the free sets. */
const DECK = '### Hunter\n# Class: Hunter\n#\nAAECAf0EAA+KAckDqwTLBKsFtAWWBuwFwQjmDZYNwxbSF9gXlxkA\n#\n# To use this deck, copy it to your clipboard';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Cards of the goal' });
const block = (page: Page) => page.locator('.single-cards');
const expectReady = (page: Page) => expect(page.getByRole('status')).toHaveText(/^The answer is ready\./);
const hash = (page: Page) => decodeURIComponent(new URL(page.url()).hash);

async function paste(page: Page, text: string) {
  await page.evaluate((text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);
}

test('goal_of_a_few_cards', async ({ page }) => {
  await page.goto('');
  await page.getByRole('radio', { name: 'Single cards' }).check();
  // There is nothing to collect yet, and the page says so.
  await expect(page.locator('.page-goal').getByRole('group', { name: 'Rarities' })).toHaveCount(0);
  await expect(page.getByText('The goal has no sets and no single cards.')).toBeVisible();
  await expect(page.locator('.helper-section')).toHaveCount(0);

  await button(page, 'Choose the cards').click();
  await dialog(page).getByRole('searchbox').fill('the lich king');
  const mark = dialog(page).getByRole('button', { name: /^The Lich King: 0 of 1$/ });
  await mark.click();
  await expect(dialog(page).getByRole('button', { name: /^The Lich King: 1 of 1$/ })).toBeVisible();
  await expect(dialog(page).getByText('1 card, 1 copy')).toBeVisible();
  await button(page, 'Close').click();
  await expect(button(page, 'Choose the cards')).toBeFocused();
  await expect(block(page)).toContainText('1 card, 1 copy');
  await expectReady(page);
  await expect(page.locator('.helper-section .advice-pack')).toHaveText('Knights of the Frozen Throne');
  await expect.poll(() => hash(page)).toBe('#sets=none&cards=1:42818');

  await page.reload();
  await expect(block(page)).toContainText('1 card, 1 copy');
  await button(page, 'Clear').click();
  await expect(block(page)).toContainText('Choose the cards one by one or paste the code of a deck.');
  await button(page, 'Take it back').click();
  await expect(block(page)).toContainText('1 card, 1 copy');
});

test('cards_of_a_deck', async ({ page }) => {
  await page.goto('#sets=none');
  const field = page.getByRole('textbox', { name: 'Deck code' });
  await field.fill('my deck');
  await field.press('Enter');
  await expect(block(page)).toContainText('There is no deck code in it.');
  // Anywhere on the page it means the same.
  await page.getByRole('radio', { name: 'Single cards' }).focus();
  await paste(page, DECK);
  await expect(block(page).locator('.news')).toHaveText(/^Cards of the deck that are in the goal now: \d+ cards\..*Take it back$/);
  await expect(field).toHaveValue('');
  await expect(page.locator('.collection .news')).toHaveText('');
  await expectReady(page);
  await button(page, 'Take it back').click();
  await expect(page.getByText('The goal has no sets and no single cards.')).toBeVisible();
});

test('cards_can_come_later_than_the_version', async ({ page }) => {
  // The Lich King came three years after the game.
  await page.goto('#v=2014-07-22&sets=none&cards=1:42818');
  await expect(block(page)).toContainText('The cards that you chose are not in this version');
  await expect(page.locator('.trouble')).toContainText('The cards that you chose are not in this version');
});

test('cards_are_left_out_of_a_set', async ({ page }) => {
  await page.goto(frozenThrone);
  await expectReady(page);
  await expect(page.locator('.number-figure').first()).toHaveText('342');
  await button(page, 'Add or leave out single cards').click();
  await dialog(page).getByRole('switch', { name: 'Only cards of the goal' }).check({ force: true });
  await expect(dialog(page).locator('.set-name')).toHaveCount(1);
  await dialog(page).locator('.set-name').click();
  await dialog(page).getByRole('button', { name: 'None: Legendary' }).click();
  await expect(dialog(page).locator('.news')).toContainText('Left out of the goal: Legendary.');
  await expect(dialog(page).locator('.set-name')).toContainText('112 of 135 cards');
  // The digits and the arrows are enough for a whole list.
  const commons = dialog(page).getByRole('list', { name: 'Common' });
  await commons.locator('.copy-mark').first().focus();
  await page.keyboard.press('1');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('0');
  await expect(commons.locator('.copy-mark[aria-label$=": 1 of 2"]')).toHaveCount(1);
  await expect(commons.locator('.copy-mark[aria-label$=": 0 of 2"]')).toHaveCount(1);
  // What leaves the goal stays in sight, or nobody could take it back.
  await expect(dialog(page).locator('.set-name')).toContainText('111 of 135 cards');
  await page.keyboard.press('Escape');

  await expect(block(page)).toContainText('24 cards left out one by one. Fewer copies of 1 card.');
  await expectReady(page);
  await expect(page.locator('.number-figure').first()).not.toHaveText('342');
  // The goal differs from full playsets, and the explanation says so.
  await expect(page.locator('.method')).toContainText('With the number of copies that you chose');
  await button(page, 'Undo these changes').click();
  await expectReady(page);
  await expect(page.locator('.number-figure').first()).toHaveText('342');
  await expect.poll(() => hash(page)).toBe(frozenThrone);
});

for (const [width, colorScheme] of [[320, 'dark'], [1440, 'light']] as const) {
  test(`window_of_the_goal_passes_axe, ${width}, ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await page.goto(frozenThrone);
    await button(page, 'Add or leave out single cards').click();
    await dialog(page).getByRole('switch', { name: 'Only cards of the goal' }).check({ force: true });
    await dialog(page).locator('.set-name').first().click();
    await expect(dialog(page).locator('.card-name').first()).not.toHaveText('…');
    expect(await page.evaluate(textsOffTheLines)).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).include('dialog').analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  });
}
