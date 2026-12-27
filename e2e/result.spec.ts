// The right page: numbers, prices, and what helps when there is no number.

import { expect, type Page, test } from '@playwright/test';

const naxxramas = '#v=2014-12-08';

const side = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const ready = (page: Page) => expect(page.getByRole('status')).toHaveText(/The answer is ready\.|Ответ готов\./);

/** Only the part after # changes, so the page does not load again. */
const openLink = (page: Page, hash: string) => page.evaluate((hash) => {
  location.hash = hash;
}, hash);

/** The rows of the prices as they are read, for example `Gold | 89,100 | 73,300`. */
async function prices(page: Page): Promise<string[]> {
  const rows = await page.locator('.prices tr').evaluateAll((rows) => rows.map((row) =>
    [...row.children].map((cell) => cell.textContent.trim()).join(' | ')));
  return rows.map((row) => row.replaceAll(/\s+/g, ' '));
}

/** Counts what the page sends to the threads. */
async function countRuns(page: Page) {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Object.assign(window, { sent: 0 });
    Worker.prototype.postMessage = function (message: unknown, transfer?: unknown) {
      (window as unknown as { sent: number }).sent++;
      send.call(this, message, transfer as StructuredSerializeOptions);
    };
  });
  return () => page.evaluate(() => (window as unknown as { sent: number }).sent);
}

// The numbers are those of node tools/calc.ts with the same settings.

test('prices_of_naxxramas', async ({ page }) => {
  await page.goto(naxxramas);
  await ready(page);
  await expect(side(page, 'Then')).toContainText('856 packs');
  await expect(side(page, 'Then')).toContainText('808.8 on average');
  await expect(side(page, 'Then')).toContainText('margin of error: 855 to 857');
  await expect(side(page, 'Now')).toContainText('705 packs');
  expect(await prices(page)).toEqual([
    ' | Then | Now',
    'Gold | 89,100 | 73,300', 'packs | 85,600 | 70,500', 'whole sets | 3,500 | 2,800',
    'US dollars | $1,033.79 | not for sale', 'packs | $1,008.80 | $831.84', 'whole sets | $24.99 | not for sale',
    'Runestones | not in use | 85,700', 'packs | 83,200', 'whole sets | 2,500',
  ]);
});

test('unknown_price_is_not_missing', async ({ page }) => {
  await page.goto('#v=2022-12-06&sets=RETURN_OF_THE_LICH_KING&packs=signature&cur=GBP,runestones');
  await ready(page);
  expect(await prices(page)).toContain('Pounds | no data | no data');
});

test('latest_version_has_one_answer', async ({ page }) => {
  await page.goto('');
  await ready(page);
  await expect(page.getByRole('region')).toHaveCount(1);
  // Every new set changes the numbers.
  await expect(side(page, 'Today')).toContainText(/\d+,\d{3} packs/);
  expect(await prices(page)).toContainEqual(expect.stringMatching(/^Gold \| \d,\d{3},\d{3}$/));
});

test('unreachable_offers_dust', async ({ page }) => {
  await page.goto('#v=2018-12-04&sets=HOF&dust=off');
  const then = side(page, 'Then');
  await expect(then).toContainText('The chosen packs cannot complete this goal: 21 copies are missing. These packs do not have them, and you chose to disenchant nothing.');
  await expect(then.getByRole('listitem').filter({ visible: true })).toHaveCount(8);
  await then.getByText('5 more cards').click();
  await expect(then.getByRole('listitem').filter({ visible: true })).toHaveCount(13);
  await expect(then.getByText('Azure Drake')).toBeVisible();
  await expect(side(page, 'Now')).toContainText('5 copies are missing');
  await expect(side(page, 'Now').getByRole('button', { name: 'Open Wild packs' })).toBeVisible();

  await then.getByRole('button', { name: 'Disenchant extra copies' }).click();
  await expect(page).not.toHaveURL(/dust/);
  await expect(page.locator('#answer')).toBeFocused();
  await ready(page);
  for (const name of ['Then', 'Now']) await expect(side(page, name)).toContainText(/\d packs/);
});

/** No pack has one of these cards. */
const signatures = '#v=2024-03-19&q=signature';

test('signature_goal_names_the_card', async ({ page }) => {
  // The longest calculation of all: thousands of packs for each trial.
  test.slow();
  await page.goto(signatures);
  await expect(side(page, 'Then')).toContainText('The chosen packs cannot complete this goal: 1 copy is missing. These packs do not have it,');
  await expect(side(page, 'Then')).toContainText('Gnomelia, S.A.F.E. Pilot');
  await page.getByLabel('Language').selectOption('ru');
  await expect(side(page, 'Тогда')).toContainText('С выбранными паками цели не достичь: не хватит 1 копии. В этих паках её нет,');
  await expect(side(page, 'Тогда')).toContainText('Гномелия из СПАС');
  // Nothing gives the whole goal, so the button asks for a little less.
  await side(page, 'Тогда').getByRole('button', { name: /Собирать \d+\s%/ }).click();
  await expect(page.getByRole('status')).toHaveText(/Ответ готов\./, { timeout: 180_000 });
  await expect(side(page, 'Тогда')).toContainText(/\d пак/);
});

test('names_that_did_not_load_can_be_asked_again', async ({ page }) => {
  await page.route('**/cards-en-*.json', (route) => route.abort());
  await page.goto(signatures);
  // Each side asks for the names when it comes. The second one could bring them before the click.
  await expect(page.getByRole('status')).toHaveText(/The answer is ready\./);
  await expect(page.getByText('The names of the cards did not load.')).toHaveCount(2);
  await page.unroute('**/cards-en-*.json');
  await side(page, 'Then').getByRole('button', { name: 'Try again' }).click();
  await expect(side(page, 'Then')).toContainText('Gnomelia');
});

test('empty_goal_offers_a_fix', async ({ page }) => {
  await page.goto(`${naxxramas}&cls=DEATHKNIGHT`);
  await expect(page.getByText('This version has no cards that fit your goal.')).toBeVisible();
  await expect(page.getByText('The goal only has cards of these classes: Death Knight.')).toBeVisible();
  await button(page, 'All classes').click();
  await expect(side(page, 'Then')).toContainText('856 packs');
  await expect(page).toHaveURL(new RegExp(`${naxxramas}$`));
});

test('empty_goal_with_two_causes', async ({ page }) => {
  await page.goto(`${naxxramas}&sets=ICECROWN&cls=DEATHKNIGHT&rar=epic`);
  await expect(page.getByText('The goal only has cards of these sets: Knights of the Frozen Throne.')).toBeVisible();
  await expect(page.getByText('The goal only has cards of these classes: Death Knight.')).toBeVisible();
  await button(page, 'All sets and all classes').click();
  await expect(side(page, 'Then')).toContainText(/\d packs/);
  // The rarity was not to blame.
  await expect(page).toHaveURL(new RegExp(`${naxxramas}&rar=epic$`));
});

test('missing_packs_offer_others', async ({ page }) => {
  await page.goto(`${naxxramas}&packs=standard&extra=be:5`);
  await expect(side(page, 'Then')).toContainText('These packs did not exist yet: Standard packs.');
  await expect(side(page, 'Then')).toContainText('You added packs that did not exist yet: Reign of the Black Empire.');
  await button(page, 'Remove these packs').click();
  await expect(page).toHaveURL(new RegExp(`${naxxramas}&packs=standard$`));
  await button(page, 'Open expansion packs').click();
  await expect(side(page, 'Then')).toContainText('856 packs');
});

test('confidence_does_not_run_again', async ({ page }) => {
  const runs = await countRuns(page);
  await page.goto(`${naxxramas}&p=50`);
  await ready(page);
  const before = await runs();
  expect(before).toBeGreaterThan(0);
  await page.getByRole('slider', { name: 'Probability' }).fill('99');
  await expect(side(page, 'Then')).toContainText('enough with 99% probability');
  await expect(side(page, 'Then')).not.toContainText('79 packs');
  await expect(page).toHaveURL(/c=99$/);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  expect(await runs()).toBe(before);
});

test('partial_goal_shows_the_other_way', async ({ page }) => {
  await page.goto(`${naxxramas}&p=50`);
  await ready(page);
  const rows = await prices(page);
  expect(rows.slice(rows.indexOf('Without whole sets'))).toEqual([
    'Without whole sets', 'Packs | 99 | 76', 'Gold | 9,900 | 7,600', 'US dollars | $124.91 | $99.95',
    'Runestones | not sold | 10,000',
  ]);
  await button(page, 'Do not buy whole sets').click();
  await expect(page).toHaveURL(/&adv=0&mini=0$/);
  await expect(side(page, 'Then')).toContainText('99 packs');
  await expect(side(page, 'Now')).toContainText('76 packs');
  await expect(button(page, 'Do not buy whole sets')).toHaveCount(0);
});

test('goal_that_needs_whole_sets_says_so', async ({ page }) => {
  // In 2014 nobody could craft these cards, and no pack has them.
  await page.goto(`${naxxramas}&sets=NAXX&p=50`);
  await ready(page);
  await expect(side(page, 'Then')).toContainText('0 packs');
  await expect(side(page, 'Then')).toContainText('The whole sets already have all the cards.');
  const rows = await prices(page);
  expect(rows.slice(rows.indexOf('Without whole sets')).join()).toContain('Packs | out of reach');
});

/** The threads get nothing, so the page has nothing new either. The result lets them go on. */
async function holdThreads(page: Page) {
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    const held: (() => void)[] = [];
    Worker.prototype.postMessage = function (message: unknown, transfer?: unknown) {
      held.push(() => send.call(this, message, transfer as StructuredSerializeOptions));
    };
    Object.assign(window, {
      release: () => {
        Worker.prototype.postMessage = send;
        for (const go of held) go();
      },
    });
  });
  return () => page.evaluate(() => (window as unknown as { release(): void }).release());
}

test('old_numbers_keep_their_title', async ({ page }) => {
  await page.goto('');
  await ready(page);
  const release = await holdThreads(page);
  await openLink(page, '#v=2017-08-10');
  await expect(page.getByText('Recalculating…')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(side(page, 'Today')).toContainText(/\d+,\d{3} packs/);
  await expect(side(page, 'Today')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('region')).toHaveCount(1);
  await expect(page.locator('.prices table')).toHaveCSS('opacity', '0.5');
  await release();
  await ready(page);
  await expect(page.getByRole('region')).toHaveCount(2);

  // A line about an empty goal gets the same mark.
  await page.goto(`${naxxramas}&cls=DEATHKNIGHT`);
  await ready(page);
  await holdThreads(page);
  await button(page, 'All classes').click();
  await expect(page.locator('[aria-busy="true"] .trouble')).toHaveCSS('opacity', '0.5');
});

test('answer_is_read_aloud_once', async ({ page }) => {
  await page.goto(naxxramas);
  await ready(page);
  const status = page.getByRole('status');
  await expect(status).toHaveText('The answer is ready. Then: 856 packs, Now: 705 packs');
  const heard = await status.evaluateHandle((status) => {
    const heard: string[] = [];
    new MutationObserver(() => heard.push(status.textContent)).observe(status, { subtree: true, childList: true, characterData: true });
    return heard;
  });
  await page.getByRole('slider', { name: 'Probability' }).fill('75');
  await openLink(page, '#v=2014-03-11&c=75');
  await expect(status).toHaveText(/Then: \d+ packs, Now: \d+ packs$/);
  await page.waitForTimeout(300);
  expect((await heard.jsonValue()).filter(Boolean)).toHaveLength(1);
});
