// Every language of the site on every width, the change from one to another, and a page from right to left. A new
// language needs no change here.

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import { pseudo } from '../playwright.config.ts';
import { LANGUAGES, type Locale, LOCALE_CODES, LOCALES } from '../src/i18n/locales.ts';
import { cutTexts, textsOffTheLines, tornWords } from './layout.ts';

const WIDTHS = [320, 768, 1100, 1440];

/** Together they have most of the texts: the numbers and prices, the forms with everything open, and a goal out of reach. */
const PAGES = [
  '#v=2017-08-10&sets=ICECROWN',
  '#v=2020-04-07&sets=EXPERT1,ULDUM,STORMWIND&cls=DEATHKNIGHT,MAGE&packs=class:DRUID&extra=dalaran:10,golden-be:5',
  '#v=2018-12-04&sets=HOF&dust=off&cur=gold,USD,EUR,GBP',
];

const languageList = (page: Page) => page.locator('.language-choice select');
const ofLanguage = (code: string) => new RegExp(`/(cards-)?${code}-[\\w-]{8}\\.js(on)?$`);

async function speak(page: Page, code: Locale) {
  await page.addInitScript((code) => {
    // Only at the first visit: the page keeps the later choices itself. An empty page has no such place.
    if (location.protocol !== 'about:' && localStorage.getItem('tavern-ledger.locale') === null) localStorage.setItem('tavern-ledger.locale', code);
  }, code);
}

/** Works in every language. */
async function waitForAnswer(page: Page) {
  await expect(page.locator('.answer-status [role=status]')).not.toBeEmpty();
}

async function expectGoodLayout(page: Page, address: (hash: string) => string) {
  for (const [i, hash] of PAGES.entries()) {
    // Another hash alone does not load the page again.
    await page.goto('about:blank');
    await page.goto(address(hash));
    await waitForAnswer(page);
    await page.evaluate(() => document.fonts.ready);
    await page.locator('details').evaluateAll((all: HTMLDetailsElement[]) => {
      for (const details of all) details.open = true;
    });
    await expectGoodWidths(page, hash);
    if (i < 2) await expectNoBarriers(page, hash);
  }
  // With a collection there are other texts beside the answer and under it.
  await page.goto('about:blank');
  await page.goto(address(PAGES[0]));
  await waitForAnswer(page);
  await page.locator('.collection input[type=file]').setInputFiles({
    name: 'collection.json', mimeType: 'application/json',
    buffer: Buffer.from('{"collection":{"42338":[2,1,0,0],"999999":[1,0,0,0]},"dust":5000}'),
  });
  await expect(page.locator('.collection-note')).toBeVisible();
  await expect(page.locator('.method')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.method')).not.toContainText('…');
  await expectGoodWidths(page, 'with a collection');

  await page.locator('.collection [data-home]').click();
  await page.locator('dialog .set-row [aria-expanded]').first().click();
  // The names of the cards come after the rows.
  await expect(page.locator('dialog .card-name').first()).not.toHaveText('…');
  await expectGoodWidths(page, 'collection');
  await expectNoBarriers(page, 'collection');
  await page.locator('dialog .page-head .button').click();

  await page.locator('.single-cards [data-home]').click();
  await page.locator('dialog .set-name').first().click();
  await page.locator('dialog .set-rarity .many').first().click();
  await expect(page.locator('dialog .card-name').first()).not.toHaveText('…');
  await expectGoodWidths(page, 'cards of the goal');
  await page.locator('dialog .page-head .button').click();

  await page.locator('.helper-section [data-home]').click();
  await page.locator('dialog .comparison select').selectOption('gold');
  await expect(page.locator('dialog .plan-row').nth(3)).toBeAttached();
  const field = page.locator('dialog .record-search input');
  await field.fill('a');
  await field.press('Enter');
  // Not every alphabet has this letter.
  await expect(page.locator('dialog .record .hint').first()).toBeVisible();
  await page.locator('dialog details').evaluateAll((all: HTMLDetailsElement[]) => {
    for (const details of all) details.open = true;
  });
  await expectGoodWidths(page, 'helper');
  await page.locator('dialog .record-save .button').click();
  await expect(page.locator('dialog .news')).not.toBeEmpty();
  // The advice is another pack now, and the form offers it.
  await page.locator('dialog .record select').first().selectOption({ index: 2 });
  await expect(page.locator('dialog .record-switch')).toBeVisible();
  await expectGoodWidths(page, 'helper after a pack');
}

async function expectGoodWidths(page: Page, what: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    // The chart draws itself again for its new width.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect.soft(await page.evaluate(cutTexts), `${what}, ${width}`).toEqual([]);
    expect.soft(await page.evaluate(textsOffTheLines), `${what}, ${width}`).toEqual([]);
    // The invented words are longer than any real ones, so the narrowest columns have to tear them.
    if (!page.url().includes('?pseudo=')) expect.soft(await page.evaluate(tornWords), `${what}, ${width}`).toEqual([]);
  }
}

async function expectNoBarriers(page: Page, what: string) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect.soft(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]), what).toEqual([]);
}

for (const code of LOCALE_CODES) {
  test(`every_width_fits, ${code}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', ({ message }) => errors.push(message));
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
    await speak(page, code);
    const loaded: string[] = [];
    page.on('request', (request) => loaded.push(request.url()));
    await expectGoodLayout(page, (hash) => hash);
    expect(errors).toEqual([]);
    await expect(page.locator('html')).toHaveAttribute('lang', code);
    await expect(page.locator('html')).toHaveAttribute('dir', LOCALES[code].dir);
    // Nothing of the other languages came with it. The names of some languages are the English ones.
    const own = LOCALES[code].game === null ? [code, 'en'] : [code];
    const others = Object.keys(LANGUAGES).filter((other) => !own.includes(other)).map(ofLanguage);
    expect(loaded.filter((url) => others.some((other) => other.test(url)))).toEqual([]);
    expect(loaded.filter((url) => ofLanguage(code).test(url)).length).toBeGreaterThan(0);
    expect(loaded.filter((url) => LOCALES[code].game === null && /\/en-[\w-]{8}\.js$/.test(url))).toEqual([]);

    const report = page.locator('.footer a').nth(1);
    const title = new URL((await report.getAttribute('href'))!).searchParams.get('title');
    expect(title).toContain(`${LOCALES[code].name}, ${code}`);
  });
}

for (const kind of ['rtl', 'long'] as const) {
  test(`every_width_fits, invented, ${kind}`, async ({ page }) => {
    await expectGoodLayout(page, (hash) => pseudo(kind, hash));
    await expect(page.locator('html')).toHaveAttribute('dir', kind === 'rtl' ? 'rtl' : 'ltr');
  });
}

test('right_to_left', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(pseudo('rtl', '#v=2017-08-10&sets=ICECROWN'));
  await waitForAnswer(page);
  const leftOf = async (selector: string) => (await page.locator(selector).first().boundingBox())!.x;

  // The page begins on the right, and so does the time.
  expect(await leftOf('.page-goal')).toBeGreaterThan(await leftOf('.page-answer'));
  expect(await leftOf('.timeline-step.is-earlier')).toBeGreaterThan(await leftOf('.timeline-step.is-later'));
  expect(await leftOf('.rail-year:nth-child(1)')).toBeGreaterThan(await leftOf('.rail-year:nth-child(2)'));
  const mark = page.locator('.mark[aria-current]');
  await expect(mark).toBeInViewport();
  const version = page.locator('.timeline-choice select');
  await mark.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(version).not.toHaveValue('2017-08-10');
  expect(await version.inputValue() > '2017-08-10').toBe(true);
  await page.keyboard.press('ArrowRight');
  await expect(version).toHaveValue('2017-08-10');
  await waitForAnswer(page);

  // The least number of a slider is on the right, for the pointer too.
  const slider = page.locator('.distribution .slider-input');
  await slider.scrollIntoViewIfNeeded();
  const track = (await slider.boundingBox())!;
  await page.mouse.click(track.x + track.width - 4, track.y + track.height / 2);
  await expect(slider).toHaveValue('50');
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveValue('51');

  // Numbers grow to the right in every chart, as in every language.
  const axes = await page.locator('.chart-axis').evaluateAll((axes) => axes.map((axis) =>
    [...axis.children].map((label) => ({ at: label.getBoundingClientRect().left, number: Number(label.textContent) }))));
  expect(axes.length).toBeGreaterThan(1);
  for (const labels of axes) {
    expect(labels.length).toBeGreaterThan(1);
    expect(labels).toEqual(labels.toSorted((a, b) => a.at - b.at));
    expect(labels).toEqual(labels.toSorted((a, b) => a.number - b.number));
  }
  const pin = page.locator('.chart-mark').first();
  const before = (await pin.boundingBox())!.x;
  await slider.fill('95');
  await expect.poll(async () => (await pin.boundingBox())!.x).toBeGreaterThan(before);
});

test('names_and_numbers_keep_their_order', async ({ page }) => {
  await page.goto(pseudo('rtl', PAGES[1]));
  await waitForAnswer(page);
  /** Where the parts of a text stand, from the left to the right. */
  const order = (selector: string, parts: string[]) => page.locator(selector).first().evaluate((element, parts) => {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const places: [string, number][] = [];
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      for (const part of parts) {
        const at = text.data.indexOf(part);
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + part.length);
        places.push([part, range.getBoundingClientRect().left]);
      }
    }
    return places.sort((a, b) => a[1] - b[1]).map(([part]) => part);
  }, parts);
  // "Reign of the Black Empire, golden": the name reads from the left, and the word after it stands on its left.
  expect(await order('.pack-row:nth-child(2) label', ['Reign', 'Empire', '،'])).toEqual(['،', 'Reign', 'Empire']);
  await expect(page.locator('.pack-row')).toHaveCount(2);
});

test('language_is_found', async ({ page }) => {
  await page.goto('');
  await expect(languageList(page)).toBeVisible();
  const names = await languageList(page).locator('option').allTextContents();
  expect(names).toHaveLength(LOCALE_CODES.length);
  expect(names).toEqual(LOCALE_CODES.map((code) => LOCALES[code].name).sort((a, b) => a.localeCompare(b, 'en')));
});

test('language_that_does_not_load', async ({ page }) => {
  await page.goto(PAGES[0]);
  await waitForAnswer(page);
  for (const pattern of ['**/ru-*.js', '**/ru-*.json']) {
    await page.route(pattern, (route) => route.abort());
    await languageList(page).selectOption('ru');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('This language did not load: Русский.');
    // Everything is still in the old language, the list too.
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(languageList(page)).toHaveValue('en');
    await expect(page.getByRole('heading', { name: 'What to collect' })).toBeVisible();

    await page.unroute(pattern);
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page.getByRole('heading', { name: 'Что собрать' })).toBeVisible();
    await expect(alert).toHaveCount(0);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await waitForAnswer(page);
  }
});

test('page_waits_in_the_old_language', async ({ page }) => {
  let release = () => {};
  const isReleased = new Promise<void>((resolve) => { release = resolve; });
  await page.route('**/ru-*.json', async (route) => {
    await isReleased;
    await route.continue();
  });
  await page.goto(PAGES[0]);
  await waitForAnswer(page);
  await languageList(page).selectOption('ru');
  await expect(page.locator('.language-choice')).toHaveAttribute('aria-busy', 'true');
  await expect(languageList(page)).toHaveValue('ru');
  await expect(page.getByRole('heading', { name: 'What to collect' })).toBeVisible();
  release();
  await expect(page.getByRole('heading', { name: 'Что собрать' })).toBeVisible();
  await expect(page.locator('.language-choice')).toHaveAttribute('aria-busy', 'false');
});

test.describe('first visit', () => {
  test.use({ locale: 'ru-RU' });

  test('english_helps_out', async ({ page }) => {
    await page.route('**/ru-*.js', (route) => route.abort());
    await page.goto(PAGES[0]);
    await waitForAnswer(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('alert')).toContainText('Русский');
    // It was no choice of the player, so the next visit tries again.
    await page.unroute('**/ru-*.js');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  });

  test('page_without_any_texts', async ({ page }) => {
    await page.route(/\/(ru|en)-[\w-]{8}\.js$/, (route) => route.abort());
    await page.goto(PAGES[0]);
    await expect(page.getByText('Страница не загрузилась.')).toBeVisible();
    await page.unroute(/\/(ru|en)-[\w-]{8}\.js$/);
    await page.getByRole('button', { name: 'Повторить' }).click();
    await waitForAnswer(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  });
});

test('invented_languages_stay_at_home', async ({ page }) => {
  await page.goto('?pseudo=rtl');
  await waitForAnswer(page);
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('heading', { name: 'What to collect' })).toBeVisible();
});
