// The collection of the player: its file, the window with all sets, and what it does to the answer.

import { readFileSync } from 'node:fs';

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import type { CardSpan } from '../src/model/types.ts';

const cards: CardSpan[] = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const frozenThrone = '#v=2017-08-10&sets=ICECROWN';
const KEY = 'tavern-ledger.collection';

/** Both copies of every card of the set, one of a legendary. */
const wholeSet = Object.fromEntries(cards.filter(({ set, to }) => set === 'ICECROWN' && to === null)
  .map(({ id, rarity }) => [id, [rarity === 'legendary' ? 1 : 2, 0, 0, 0]]));

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true });
const summary = (page: Page) => page.locator('.collection > p strong');
const field = (page: Page, rarity: string, set = 'Knights of the Frozen Throne') => page.getByRole('spinbutton', { name: `${set}, ${rarity}` });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Your collection' });

async function load(page: Page, content: object | string) {
  await page.locator('.collection input[type=file]').setInputFiles({
    name: 'collection.json', mimeType: 'application/json',
    buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)),
  });
}

const expectReady = (page: Page) => expect(page.getByRole('status')).toHaveText(/^The answer is ready\./);
const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY);

/** A picture of one point. The checks need nothing from the other site. */
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test.beforeEach(({ page }) => page.route('https://art.hearthstonejson.com/**', (route) => route.fulfill({ contentType: 'image/png', body: PICTURE })));

test('file_changes_the_answer_and_stays', async ({ page }) => {
  await page.goto(frozenThrone);
  await expectReady(page);
  await expect(page.locator('.number-figure').first()).toHaveText('342');
  await expect(page.locator('.collection-note')).toHaveCount(0);

  const file = { collection: { ...wholeSet, 999999: [1, 0, 0, 0] }, dust: 4321, gold: 5, lastModified: '2026-12-01' };
  delete (file.collection as Record<string, unknown>)[Object.keys(wholeSet)[0]];
  await load(page, file);
  await expect(page.getByText('The collection is loaded.')).toBeVisible();
  await expect(page.locator('.collection-note')).toHaveText(/^Your collection is counted\..* does not know 1 card /);
  await expectReady(page);
  await expect(page.locator('.number-figure').first()).not.toHaveText('342');
  await expect(summary(page)).toHaveText(/ copies, 4,321 dust$/);
  // Nothing about it is in the link.
  expect(decodeURIComponent(new URL(page.url()).hash)).toBe(frozenThrone);

  const text = await summary(page).textContent();
  await page.reload();
  await expect(summary(page)).toHaveText(text!);
  await expect(page.locator('.collection-note')).toBeVisible();

  const download = page.waitForEvent('download');
  await button(page, 'Save to a file').click();
  const saved = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  expect(saved).toEqual({ collection: file.collection, dust: 4321 });

  await button(page, 'Clear').click();
  await expect(summary(page)).toHaveCount(0);
  expect(await stored(page)).toBeNull();
  await button(page, 'Take it back').click();
  await expect(summary(page)).toHaveText(text!);
  await expect(button(page, 'Open the collection')).toBeFocused();
});

test('whole_goal_needs_no_packs', async ({ page }) => {
  await page.goto(frozenThrone);
  await load(page, { collection: wholeSet });
  await expectReady(page);
  for (const name of ['Then', 'Now']) {
    const side = page.getByRole('region', { name, exact: true });
    await expect(side).toContainText('0 packs');
    await expect(side).toContainText('you do not need to buy packs');
    await expect(side).toContainText('Your collection and dust are enough.');
  }
});

test('bad_file_keeps_the_collection', async ({ page }) => {
  await page.goto(frozenThrone);
  await load(page, { collection: { 42338: [2, 0] }, dust: 10 });
  const before = await stored(page);
  for (const [content, message] of [
    ['not a file of cards', 'There is no collection in it.'], ['', 'There is no collection in it.'],
    [{ collection: { 42338: [-1, 0] } }, 'There are no cards in it.'],
  ] as const) {
    await load(page, content);
    await expect(page.getByText(message)).toBeVisible();
    expect(await stored(page)).toBe(before);
  }
  await load(page, { collection: { 42338: [1, 0], 42394: [1.5, 0] } });
  await expect(page.getByText('1 entry made no sense and is left out.')).toBeVisible();
});

/** What the player does with Ctrl+V. The clipboard of the computer stays as it is. */
const paste = (page: Page, text: string) => page.evaluate((text) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', text);
  (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
}, text);
const linkField = (page: Page) => page.getByLabel('Paste the link to your HSReplay collection');
const dataLink = (page: Page) => page.getByRole('link', { name: 'Open the collection data' });
const LINK = 'https://hsreplay.net/collection/2/12345678/';
const DATA = 'https://hsreplay.net/api/v1/collection/?region=2&account_lo=12345678&format=json';

test('collection_comes_from_hsreplay', async ({ page }) => {
  // The page itself asks nothing there: it is not allowed to.
  const asked: string[] = [];
  page.on('request', (request) => { if (request.url().includes('hsreplay')) asked.push(request.url()); });
  await page.goto(frozenThrone);
  await expect(dataLink(page)).toHaveCount(0);
  await linkField(page).focus();
  await paste(page, 'hsreplay.net/ru/collection/2/12345678/?hl=ru');
  await expect(dataLink(page)).toBeFocused();
  await expect(dataLink(page)).toHaveAttribute('href', DATA);
  await expect(dataLink(page)).toHaveAttribute('target', '_blank');
  await expect(dataLink(page)).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(linkField(page)).toHaveValue(LINK);

  // The field does not need the focus.
  await paste(page, '{"collection":{"42338":[2,0,0,0]},"dust":77}');
  await expect(summary(page)).toHaveText(/^2 of .*, 77 dust$/);
  expect(decodeURIComponent(new URL(page.url()).hash)).toBe(frozenThrone);

  // The next time only the data is needed, and the window can stay open.
  await page.reload();
  await expect(dataLink(page)).toHaveAttribute('href', DATA);
  await button(page, 'Open the collection').click();
  await paste(page, '{"collection":{"42338":[1,0,0,0]},"dust":78}');
  await expect(dialog(page).getByText('The collection is loaded.')).toBeVisible();
  // A field of the window keeps what is pasted into it.
  await page.getByRole('searchbox').focus();
  await paste(page, '{"collection":{"42338":[2,0,0,0]},"dust":79}');
  await page.keyboard.press('Escape');
  await expect(summary(page)).toHaveText(/^1 of .*, 78 dust$/);

  await button(page, 'Clear').click();
  await expect(dataLink(page)).toHaveCount(0);
  await button(page, 'Take it back').click();
  await expect(dataLink(page)).toBeVisible();
  await button(page, 'Clear').click();
  await page.reload();
  await expect(linkField(page)).toHaveValue('');
  expect(asked).toEqual([]);
});

test('link_can_be_typed', async ({ page }) => {
  await page.goto(frozenThrone);
  await linkField(page).pressSequentially('hsreplay.net/collection/2/12345678');
  await expect(dataLink(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(dataLink(page)).toHaveAttribute('href', DATA);
  // The keyboard of a phone puts a paste in as one long word.
  await linkField(page).focus();
  await page.keyboard.insertText('https://hsreplay.net/collection/1/87654321/');
  await expect(dataLink(page)).toHaveAttribute('href', DATA.replace('2&', '1&').replace('12345678', '87654321'));
  await linkField(page).fill('');
  await linkField(page).blur();
  await expect(dataLink(page)).toHaveCount(0);
});

test('wrong_pastes_are_explained', async ({ page }) => {
  await page.goto(frozenThrone);
  await load(page, { collection: { 42338: [2, 0] }, dust: 10 });
  const before = await stored(page);
  for (const [text, message] of [
    ['https://hsreplay.net/collection/mine/', 'This link has no account number.'],
    ['<!DOCTYPE html><html><title>Just a moment...</title></html>', 'HSReplay did not show the collection.'],
    ['{"detail":"Not found."}', 'HSReplay did not show the collection.'],
    ['Fireball', 'There is no collection in it.'],
  ]) {
    await paste(page, text);
    await expect(page.locator('.collection .news')).toContainText(message);
    expect(await stored(page)).toBe(before);
  }
});

test('button_pastes', async ({ page }) => {
  await page.addInitScript((link) => {
    let isAllowed = false;
    Object.defineProperty(navigator, 'clipboard', { value: { readText: async () => {
      if (isAllowed) return link;
      isAllowed = true;
      throw new Error('refused');
    } } });
  }, LINK);
  await page.goto(frozenThrone);
  await button(page, 'Paste').click();
  await expect(page.getByText('The browser did not allow it.')).toBeVisible();
  await expect(linkField(page)).toBeFocused();
  await button(page, 'Paste').click();
  await expect(dataLink(page)).toBeFocused();
});

test('file_can_be_dropped', async ({ page }) => {
  await page.goto(frozenThrone);
  await expect(button(page, 'Open the collection')).toBeVisible();
  const transfer = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['{"collection":{"42338":[2,0]},"dust":77}'], 'collection.json'));
    return transfer;
  });
  // Far away from the section: the browser must not open the file.
  await page.locator('.header').dispatchEvent('dragover', { dataTransfer: transfer });
  await expect(page.getByText('Drop the file here')).toBeVisible();
  await page.locator('.header').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(summary(page)).toHaveText(/^2 of .*, 77 dust$/);
});

test('sets_are_filled_with_the_keyboard', async ({ page }) => {
  await page.goto(frozenThrone);
  await button(page, 'Open the collection').click();
  // Only the set of the goal is there at first.
  await expect(page.locator('.set-row')).toHaveCount(1);
  await field(page, 'Common').focus();
  await page.keyboard.type('40');
  await page.keyboard.press('Enter');
  await page.keyboard.type('30');
  await page.keyboard.press('Enter');
  await page.keyboard.type('7');
  await expect(field(page, 'Common')).toHaveValue('40');
  await expect(page.getByText('77 of 247 copies')).toBeVisible();
  await page.getByRole('switch', { name: 'Only sets of the goal' }).click();
  expect(await page.locator('.set-row').count()).toBeGreaterThan(40);
  await page.getByRole('spinbutton', { name: 'Dust' }).fill('500');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, 'Open the collection')).toBeFocused();
  await expect(summary(page)).toHaveText(/^77 of .*, 500 dust$/);
  await expectReady(page);
  await expect(page.locator('.collection-note')).toHaveText('Your collection is counted.');
});

test('typing_keeps_the_marks', async ({ page }) => {
  await page.goto(frozenThrone);
  await load(page, { collection: wholeSet });
  await button(page, 'Open the collection').click();
  await field(page, 'Common').fill('60');
  const sixty = await stored(page);
  await page.keyboard.press('Enter');
  await field(page, 'Common').focus();
  // The first digit alone would take most of the copies away, and others would come back.
  await page.keyboard.type('61');
  const { collection: before } = JSON.parse(sixty!);
  const { collection: after } = JSON.parse((await stored(page))!);
  const changed = Object.keys(after).filter((id) => JSON.stringify(after[id]) !== JSON.stringify(before[id]));
  expect(changed).toHaveLength(1);
});

test('typing_keeps_what_came_meanwhile', async ({ page }) => {
  await page.goto(frozenThrone);
  await button(page, 'Open the collection').click();
  await field(page, 'Common').focus();
  await page.keyboard.type('5');
  const commons = cards.filter(({ set, rarity, to }) => set === 'ICECROWN' && rarity === 'common' && to === null).slice(0, 10);
  const golden = Object.fromEntries(commons.map(({ id }) => [id, [0, 2, 0, 0]]));
  await page.evaluate(([key, text]) => {
    localStorage.setItem(key, text);
    dispatchEvent(new StorageEvent('storage', { key, newValue: text }));
  }, [KEY, JSON.stringify({ collection: golden, dust: 0 })]);
  await expect(field(page, 'Common')).toHaveAttribute('min', '20');
  await field(page, 'Common').fill('30');
  const { collection } = JSON.parse((await stored(page))!);
  expect(commons.map(({ id }) => collection[id][1])).toEqual(commons.map(() => 2));
  expect(Object.keys(collection)).toHaveLength(20);
});

test('many_copies_of_a_card_can_come_back', async ({ page }) => {
  await page.goto(frozenThrone);
  await load(page, { collection: { 42338: [5, 0, 0, 0] } });
  await button(page, 'Open the collection').click();
  await page.getByRole('button', { name: 'Knights of the Frozen Throne', expanded: false }).click();
  await page.getByRole('button', { name: /: 5 of 2$/ }).click();
  expect(await stored(page)).toBeNull();
  await dialog(page).getByRole('button', { name: 'Take it back' }).click();
  await expect(page.getByRole('button', { name: /: 5 of 2$/ })).toBeVisible();
});

test('window_closes_only_by_a_click_outside', async ({ page }) => {
  await page.goto(frozenThrone);
  await button(page, 'Open the collection').click();
  await page.getByRole('searchbox').fill('no such card');
  const box = (await page.getByRole('searchbox').boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(2, box.y + box.height / 2);
  await page.mouse.up();
  await expect(dialog(page)).toBeVisible();
  await page.mouse.click(2, 300);
  await expect(dialog(page)).toHaveCount(0);
});

test('single_cards_are_marked', async ({ page }) => {
  await page.goto(frozenThrone);
  await button(page, 'Open the collection').click();
  await page.getByRole('button', { name: 'Knights of the Frozen Throne', expanded: false }).click();
  const mark = (name: string, kind: string) => page.getByRole('button', { name: new RegExp(`^${name}, ${kind}: `) });
  const regular = mark('Acherus Veteran', 'regular');
  for (const count of [1, 2, 0, 1]) {
    await regular.click();
    await expect(regular).toHaveAccessibleName(`Acherus Veteran, regular: ${count} of 2`);
  }
  await expect(field(page, 'Common')).toHaveValue('1');
  // The digits write the number, and the arrows go to the other cards and kinds.
  await regular.focus();
  await page.keyboard.press('2');
  await expect(regular).toHaveAccessibleName(/: 2 of 2$/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('1');
  await expect(mark('Acherus Veteran', 'golden')).toHaveAccessibleName(/: 1 of 2$/);
  await page.keyboard.press('ArrowDown');
  await expect(mark('Acherus Veteran', 'golden')).not.toBeFocused();
  await expect(page.locator(':focus')).toHaveAttribute('data-kind', 'golden');
  await page.keyboard.press('ArrowUp');
  await expect(mark('Acherus Veteran', 'golden')).toBeFocused();

  await button(page, 'All: Legendary').click();
  await expect(field(page, 'Legendary')).toHaveValue('23');
  await expect(page.getByText('All marked: Legendary.')).toBeVisible();
  await button(page, 'Take it back').click();
  await expect(field(page, 'Legendary')).toHaveValue('0');
  await button(page, 'All: Knights of the Frozen Throne').click();
  await expect(page.getByText('247 of 247 copies')).toBeVisible();
  await button(page, 'None: Knights of the Frozen Throne').click();
  await expect(page.getByText('0 of 247 copies')).toBeVisible();
});

test('cards_are_found_and_shown', async ({ page }) => {
  await page.goto('');
  await button(page, 'Open the collection').click();
  await page.getByLabel('Find a card or a set').fill('acherus');
  await expect(page.locator('.card-row')).toHaveCount(1);
  await expect(page.locator('.card-row')).toContainText('Frozen Throne, Neutral');
  const picture = page.locator('.card-picture img');
  await page.getByRole('button', { name: 'Acherus Veteran', exact: true }).hover();
  await expect(picture).toBeVisible();
  await expect(picture).toHaveAttribute('src', /\/enUS\/256x\/ICC_\w+\.png$/);
  const box = (await picture.boundingBox())!;
  expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1280 && box.y + box.height <= 720).toBe(true);
  // Escape takes the picture away and leaves the window.
  await page.keyboard.press('Escape');
  await expect(picture).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
  await page.getByLabel('Find a card or a set').fill('no such card');
  await expect(page.getByText('There is no such card or set.')).toBeVisible();
});

test('a_name_is_enough_without_a_picture', async ({ page }) => {
  await page.route('https://art.hearthstonejson.com/**', (route) => route.abort());
  await page.goto('');
  await button(page, 'Open the collection').click();
  await page.getByLabel('Find a card or a set').fill('acherus');
  const asked = page.waitForRequest(/art\.hearthstonejson\.com/);
  await page.getByRole('button', { name: 'Acherus Veteran', exact: true }).click();
  await asked;
  await expect(page.locator('.card-picture')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
});

test('another_tab_is_followed', async ({ page, context }) => {
  await page.goto(frozenThrone);
  const other = await context.newPage();
  await other.goto(frozenThrone);
  await load(other, { collection: { 42338: [2, 0] }, dust: 9 });
  await expect(summary(page)).toHaveText(/^2 of .*, 9 dust$/);
  await expect(page.getByText('The collection was changed in another tab.')).toBeVisible();
});

test('a_browser_that_keeps_nothing_says_so', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new Error('full'); };
  });
  await page.goto(frozenThrone);
  await expect(page.getByText('This browser does not store your changes.')).toBeVisible();
  await load(page, { collection: { 42338: [2, 0] } });
  await expect(summary(page)).toHaveText(/^2 of /);
});

for (const [width, colorScheme] of [[320, 'dark'], [1440, 'light']] as const) {
  test(`collection_passes_axe, ${width}, ${colorScheme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ colorScheme });
    await page.goto(frozenThrone);
    await load(page, { collection: wholeSet, dust: 5 });
    await button(page, 'Open the collection').click();
    await page.getByRole('button', { name: 'Knights of the Frozen Throne', expanded: false }).click();
    await expect(page.locator('.card-row').first()).not.toContainText('…');
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
    // The window of a phone is the whole page.
    const window = (await dialog(page).boundingBox())!;
    expect(window.width).toBe(width === 320 ? 320 : 1120);
    expect(await page.evaluate(() => {
      const scroll = document.querySelector('.window-scroll')!;
      return [document.documentElement.scrollWidth - innerWidth, scroll.scrollWidth - scroll.clientWidth];
    })).toEqual([0, 0]);
  });
}
