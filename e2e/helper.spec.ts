// The helper: which pack to open next, and how the advice follows the packs that the player records.

import { readFileSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import type { CardSpan } from '../src/model/types.ts';
import { textsOffTheLines } from './layout.ts';

const cards: CardSpan[] = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const frozenThrone = '#v=2017-08-10&sets=ICECROWN';
const KEY = 'tavern-ledger.collection';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const section = (page: Page) => page.locator('.helper-section');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'What to open next' });
const field = (page: Page) => dialog(page).getByRole('searchbox', { name: 'Card from the pack' });
const missing = (page: Page) => dialog(page).getByRole('row', { name: 'Copies left to find' }).locator('td');
const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), KEY);

async function openHelper(page: Page, address: string) {
  await page.goto(address);
  await button(page, 'Record an opened pack').click();
}

async function load(page: Page, collection: object) {
  await page.locator('.collection input[type=file]').setInputFiles({
    name: 'collection.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(collection)),
  });
}

test('advice_follows_the_recorded_packs', async ({ page }) => {
  await openHelper(page, frozenThrone);
  await expect(dialog(page).locator('.advice-pack')).toHaveText('Knights of the Frozen Throne');
  await expect(dialog(page).locator('.advice')).toContainText('A legendary card is at most 10 packs away.');
  await expect(missing(page)).toHaveText('247');

  await field(page).fill('lich king');
  await field(page).press('Enter');
  await expect(field(page)).toHaveValue('');
  await field(page).fill('frost lich');
  await button(page, 'Add: Frost Lich Jaina, golden').click();
  await expect(field(page)).toBeFocused();
  await expect(dialog(page).locator('.drawn li')).toHaveCount(2);
  await expect(dialog(page).locator('.drawn-needed')).toHaveCount(2);
  // The same card again is not needed any more, and a mistake can be mended.
  await field(page).fill('the lich king');
  await field(page).press('Enter');
  await expect(dialog(page).locator('.drawn li')).toHaveCount(3);
  await expect(dialog(page).locator('.drawn-needed')).toHaveCount(2);
  await button(page, 'Remove: The Lich King').last().click();
  await expect(dialog(page).locator('.drawn li')).toHaveCount(2);

  await button(page, 'Add to the collection').click();
  await expect(dialog(page).locator('.news')).toContainText('Recorded: Knights of the Frozen Throne. 2 copies for the goal.');
  await expect(missing(page)).toHaveText('245');
  await expect(dialog(page).locator('.advice')).toContainText('A legendary card is at most 40 packs away.');
  await expect(dialog(page).getByRole('spinbutton', { name: 'Packs since the last legendary card' })).toHaveValue('0');
  await expect(field(page)).toBeFocused();
  const { collection, openedPacks } = await stored(page);
  expect(collection[42818]).toEqual([1, 0, 0, 0]);
  expect(Object.keys(openedPacks)).toContain('icecrown');

  await dialog(page).getByRole('button', { name: 'Take it back' }).click();
  await expect(missing(page)).toHaveText('247');
  expect(await stored(page)).toBeNull();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Record an opened pack')).toBeFocused();
});

test('five_cards_fill_a_pack', async ({ page }) => {
  await openHelper(page, frozenThrone);
  for (const name of ['acherus', 'bone drake', 'bonemare', 'chillblade', 'cobalt']) {
    await field(page).fill(name);
    await field(page).press('Enter');
  }
  await expect(dialog(page).locator('.drawn li')).toHaveCount(5);
  await expect(field(page)).toHaveCount(0);
  await expect(button(page, 'Add to the collection')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('.drawn li')).toHaveCount(0);
  await expect(field(page)).toBeFocused();
  await expect(missing(page)).toHaveText('242');
  // The pack without a legendary card counts for the timer.
  await expect(dialog(page).locator('.advice')).toContainText('A legendary card is at most 9 packs away.');
  await field(page).fill('fireball');
  await expect(dialog(page)).toContainText('This pack has no such card.');
});

test('form_stays_at_the_pack_of_the_player', async ({ page }) => {
  await openHelper(page, '#v=2017-08-10&sets=ICECROWN,UNGORO');
  const pack = dialog(page).getByRole('combobox', { name: 'Pack', exact: true });
  await expect(dialog(page).locator('.advice-pack')).toHaveText('Journey to Un\'Goro');
  await expect(pack).toHaveValue('ungoro');
  // After the certain legendary card the other set is better. The form must not change under the hands of the player.
  await field(page).fill('elise');
  await field(page).press('Enter');
  await button(page, 'Add to the collection').click();
  await field(page).fill('dino');
  await expect(dialog(page).locator('.advice-pack')).toHaveText('Knights of the Frozen Throne');
  await expect(pack).toHaveValue('ungoro');
  await expect(field(page)).toHaveValue('dino');
  await expect(field(page)).toBeFocused();
  await button(page, 'Switch to: Knights of the Frozen Throne').click();
  await expect(pack).toHaveValue('icecrown');
  await expect(field(page)).toBeFocused();
  await expect(dialog(page).locator('.record-switch')).toHaveCount(0);
});

test('timer_can_be_corrected', async ({ page }) => {
  await openHelper(page, frozenThrone);
  for (let i = 0; i < 3; i++) await button(page, 'Record without cards').click();
  await expect(dialog(page).locator('.advice')).toContainText('A legendary card is at most 7 packs away.');
  await dialog(page).getByRole('spinbutton', { name: 'Packs since the last legendary card' }).fill('4');
  await expect(dialog(page).locator('.advice')).toContainText('A legendary card is at most 6 packs away.');
});

test('advice_agrees_with_the_answer', async ({ page }) => {
  // The packs give only dust, and only after many of them.
  await page.goto(`${frozenThrone}&packs=standard`);
  await expect(section(page)).toContainText('They only give dust.');
  // Prices in pounds are not known, so there is nothing to compare.
  await button(page, 'Record an opened pack').click();
  const currencies = dialog(page).getByRole('combobox', { name: 'Which packs to compare' }).locator('option');
  await expect(currencies.filter({ hasText: 'in US dollars' })).toHaveCount(1);
  await expect(currencies.filter({ hasText: 'in pounds' })).toHaveCount(0);
});

test('packs_of_the_player_are_used_up', async ({ page }) => {
  await openHelper(page, `${frozenThrone}&extra=icecrown:2`);
  await expect(dialog(page).locator('.advice')).toContainText('You already have 2 such packs.');
  await button(page, 'Record without cards').click();
  await expect(dialog(page).locator('.advice')).toContainText('You already have 1 such pack.');
  await expect.poll(() => decodeURIComponent(new URL(page.url()).hash)).toBe(`${frozenThrone}&extra=icecrown:1`);
  await dialog(page).getByRole('button', { name: 'Take it back' }).click();
  await expect(dialog(page).locator('.advice')).toContainText('You already have 2 such packs.');
});

test('packs_of_the_shop_are_compared', async ({ page }) => {
  // Standard packs have none of these cards, and without dust they are of no use.
  await page.goto(`${frozenThrone}&packs=standard&dust=off`);
  await expect(section(page)).toContainText('None of these packs brings the goal closer.');
  await button(page, 'All in the shop, by price in gold').click();
  await expect(section(page).locator('.advice-pack')).toHaveText('Knights of the Frozen Throne');
  await button(page, 'Record an opened pack').click();
  await expect(dialog(page).getByRole('combobox', { name: 'Which packs to compare' })).toHaveValue('gold');
  const first = dialog(page).locator('.plan-row').first();
  await expect(first).toContainText('Knights of the Frozen Throne');
  await expect(first).toContainText('100 per pack');
  await expect(first).toContainText('100%');
  await dialog(page).getByRole('combobox', { name: 'Which packs to compare' }).selectOption('USD');
  await expect(first).toContainText('$1.17 per pack');
});

test('dust_can_be_enough', async ({ page }) => {
  await page.goto(frozenThrone);
  const ofSet = cards.filter(({ set, to }) => set === 'ICECROWN' && to === null);
  const collection = Object.fromEntries(ofSet.map(({ id, rarity }) => [id, [rarity === 'legendary' ? 1 : 2, 0, 0, 0]]));
  delete collection[42818];
  await load(page, { collection, dust: 1000 });
  await expect(section(page).locator('.advice-pack')).toHaveText('Knights of the Frozen Throne');
  await load(page, { collection, dust: 1600 });
  await expect(section(page)).toContainText('You need no more packs');
  await expect(section(page).locator('.card-names')).toHaveText('The Lich King');
});

test('whole_sets_can_be_all_that_is_left', async ({ page }) => {
  await page.goto('#sets=NAXX');
  await expect(section(page)).toContainText('You need no more packs. Buy these whole sets:');
  await expect(section(page).locator('.card-names')).toHaveText('Naxxramas');
});

for (const [width, colorScheme] of [[320, 'dark'], [1440, 'light']] as const) {
  test(`helper_passes_axe, ${width}, ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await openHelper(page, '#v=2020-04-07&packs=standard&extra=be:3');
    await field(page).fill('dr');
    await expect(dialog(page).locator('.record-search .card-row').first()).toBeVisible();
    await field(page).press('Enter');
    await field(page).fill('ma');
    await dialog(page).getByRole('combobox', { name: 'Which packs to compare' }).selectOption('gold');
    await expect(dialog(page).locator('.plan-row').nth(5)).toBeVisible();
    await page.locator('dialog details').evaluateAll((all: HTMLDetailsElement[]) => {
      for (const details of all) details.open = true;
    });
    expect(await page.evaluate(textsOffTheLines)).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).include('dialog').analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
  });
}
