// The finished site calculates in the browser, and nothing goes wrong without a word.

import { expect, type Page, test } from '@playwright/test';

const frozenThrone = '#v=2017-08-10&sets=ICECROWN';

const side = (page: Page, name: 'Then' | 'Now' | 'Today' | 'Then and now') => page.getByRole('region', { name, exact: true });
const version = (page: Page) => page.getByLabel('Game version');
const retry = (page: Page) => page.getByRole('button', { name: 'Try again' });

/** The numbers after all trials. The first 1000 trials can give others. */
async function expectAnswers(page: Page, then: string, now: string) {
  await expect(page.getByRole('status')).toHaveText(/^The answer is ready\./);
  await expect(side(page, 'Then')).toContainText(then);
  await expect(side(page, 'Now')).toContainText(now);
  for (const name of ['Then', 'Now'] as const) await expect(side(page, name)).toContainText('10,000 trials');
}

/**
 * Chooses one version after another, `step` milliseconds apart. Gives a function that tells every number of the side
 * `Then` that the page has shown since the first change without the mark that it is out of date.
 */
async function changeVersions(page: Page, ids: string[], step: number): Promise<() => Promise<string[]>> {
  const shown = await version(page).evaluateHandle(async (select: HTMLSelectElement, [ids, step]) => {
    const shown = new Set<string>();
    new MutationObserver(() => {
      const answer = document.querySelector('section:not([aria-busy="true"]) strong')?.textContent;
      if (answer) shown.add(answer);
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    for (const id of ids) {
      select.value = id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, step));
    }
    return shown;
  }, [ids, step] as const);
  return () => shown.evaluate((answers) => [...answers]);
}

test('answers_match_the_command_line', async ({ page }) => {
  // node tools/calc.ts --version 2017-08-10 --sets ICECROWN
  await page.goto(frozenThrone);
  await expectAnswers(page, '342 packs', '323 packs');
});

test('newest_version_has_one_answer', async ({ page }) => {
  await page.goto('');
  // Every new set changes the number.
  await expect(side(page, 'Today')).toContainText(/\d+,\d{3} packs/);
  await expect(page.getByRole('region')).toHaveCount(1);
});

// All cards of a new version take long, and the ones of the first version do not. An older calculation that nobody
// stopped would show its answer last.

test('fast_changes_show_the_last_answer', async ({ page }) => {
  await page.goto('#v=2024-07-23');
  await expect(side(page, 'Then')).toContainText('packs');
  const versions = ['2024-03-19', '2023-04-11', '2021-03-30', '2018-04-12', '2014-03-11'];
  const answers = await changeVersions(page, versions, 60);
  // node tools/calc.ts --version 2014-03-11, for the first answer with --trials 1000
  await expectAnswers(page, '539 packs', '439 packs');
  expect(await answers()).toEqual(['535 packs', '539 packs']);
  await expect(version(page)).toHaveValue('2014-03-11');
  await expect(page).toHaveURL(/#v=2014-03-11$/);
});

test('older_calculation_never_covers_a_newer_one', async ({ page }) => {
  await page.goto('#v=2024-07-23');
  await expect(side(page, 'Then')).toContainText('packs');
  // Each calculation has enough time to start, but not to finish.
  await changeVersions(page, ['2024-03-19', '2023-04-11'], 300);
  const answers = await changeVersions(page, ['2014-03-11'], 0);
  await expectAnswers(page, '539 packs', '439 packs');
  await page.waitForTimeout(1000);
  await expectAnswers(page, '539 packs', '439 packs');
  expect(await answers()).toEqual(['535 packs', '539 packs']);
});

test('broken_engine_shows_retry', async ({ page }) => {
  await page.route('**/*.wasm', (route) => route.abort());
  await page.goto(frozenThrone);
  await expect(page.getByRole('alert')).toContainText('The calculation did not work');

  // A hotel network can answer everything with a page of its own.
  await page.unroute('**/*.wasm');
  await page.route('**/*.wasm', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Welcome</h1>' }));
  const answer = page.waitForResponse('**/*.wasm');
  await retry(page).click();
  await answer;
  await expect(page.getByRole('alert')).toContainText('The calculation did not work');

  await page.unroute('**/*.wasm');
  await retry(page).click();
  await expectAnswers(page, '342 packs', '323 packs');
  await expect(page.getByRole('alert')).toHaveCount(0);
  // The same button brought the advice too.
  await expect(page.locator('.advice-pack')).toHaveText('Knights of the Frozen Throne');
});

test('broken_thread_shows_retry', async ({ page }) => {
  // The file of the threads comes without its content.
  let isBroken = true;
  await page.route('**/engine.worker-*.js', async (route) => {
    if (isBroken) await route.fulfill({ contentType: 'text/javascript', body: 'throw new Error("broken")' });
    else await route.continue();
  });
  await page.goto(frozenThrone);
  await expect(page.getByRole('alert')).toContainText('The calculation did not work');
  isBroken = false;
  await retry(page).click();
  await expectAnswers(page, '342 packs', '323 packs');
});

test('browser_without_threads_shows_retry', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { RealWorker: Worker });
    Reflect.deleteProperty(window, 'Worker');
  });
  await page.goto(frozenThrone);
  await expect(page.getByRole('alert')).toContainText('The calculation did not work');
  await expect(version(page)).toHaveValue('2017-08-10');
  await page.evaluate(() => Object.assign(window, { Worker: (window as unknown as { RealWorker: unknown }).RealWorker }));
  await retry(page).click();
  await expectAnswers(page, '342 packs', '323 packs');
});

test('broken_data_shows_retry', async ({ page }) => {
  await page.route('**/prices-*.json', (route) => route.fulfill({ status: 503 }));
  await page.goto(frozenThrone);
  await expect(page.getByRole('alert')).toContainText('The game data did not load');
  await page.unroute('**/prices-*.json');
  await retry(page).click();
  await expectAnswers(page, '342 packs', '323 packs');
});

test('no_foreign_requests', async ({ page, baseURL }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  page.on('console', (message) => {
    // On a slow computer WebKit finds that the fonts take too long.
    if (message.text().includes('was preloaded')) return;
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(frozenThrone);
  await expectAnswers(page, '342 packs', '323 packs');

  expect(requests.length).toBeGreaterThan(10);
  expect(requests.filter((url) => !url.startsWith(baseURL!))).toEqual([]);
  // The names of the cards wait until somebody needs them.
  expect(requests.filter((url) => url.includes('cards-en') || url.includes('cards-ru'))).toEqual([]);
  expect(errors).toEqual([]);

  // The policy of the page forbids the rest.
  const foreign = page.evaluate(() => fetch('https://example.com/').then(() => 'loaded', () => 'refused'));
  expect(await foreign).toBe('refused');
  expect(errors.join()).toContain('Content Security Policy');
});

test('link_restores_settings', async ({ page, context }) => {
  await page.goto('#v=2024-03-19&sets=GVG,NAXX&p=50&dust=off&mini=0&c=75');
  await version(page).selectOption('2014-12-08');
  await expect(page).toHaveURL(/#v=2014-12-08&sets=NAXX,GVG&p=50&dust=off&mini=0&c=75$/);
  await expect(page.getByRole('status')).toHaveText(/^The answer is ready\./);
  const texts = await page.getByRole('region').allInnerTexts();
  expect(texts.join()).toContain('75%');

  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByRole('status')).toHaveText(/^The answer is ready\./);
  await expect(version(other)).toHaveValue('2014-12-08');
  expect(await other.getByRole('region').allInnerTexts()).toEqual(texts);
  expect(other.url()).toBe(page.url());
});

test('pasted_link_is_applied', async ({ page }) => {
  await page.goto('#v=2014-03-11');
  await expectAnswers(page, '539 packs', '439 packs');
  // Only the part after # changes, so the page does not load again.
  await page.evaluate((link) => {
    location.hash = link;
  }, frozenThrone);
  await expectAnswers(page, '342 packs', '323 packs');
  await expect(version(page)).toHaveValue('2017-08-10');
});

test('flawed_link_is_explained', async ({ page }) => {
  const flaws = page.getByText('Some settings in this link could not be read');
  await page.goto(`${frozenThrone}&p=500&<b>visit-example</b>=1`);
  await expectAnswers(page, '342 packs', '323 packs');
  await expect(flaws).toBeVisible();
  await expect(page.locator('body')).not.toContainText('visit-example');
  await version(page).selectOption('2018-04-12');
  await expect(flaws).toHaveCount(0);
  await expect(page).toHaveURL(/#v=2018-04-12&sets=ICECROWN$/);
});

test('missing_answers_are_explained', async ({ page }) => {
  await page.goto('#v=2014-12-08&packs=standard&c=75&p=50');
  await expect(side(page, 'Then')).toContainText('These packs did not exist yet: Standard packs.');
  await expect(side(page, 'Now')).toContainText('758 packs');
  await page.goto('#v=2018-12-04&sets=HOF&dust=off');
  await expect(side(page, 'Then')).toContainText('21 copies are missing');
  await expect(side(page, 'Now')).toContainText('5 copies are missing');
  await page.goto('#v=2014-12-08&cls=DEATHKNIGHT');
  await expect(page.getByText('This version has no cards that fit your goal.')).toBeVisible();
  await expect(page.getByRole('status')).toHaveText(/^The answer is ready\./);
});

test.describe('in Russian', () => {
  test.use({ locale: 'ru-RU' });

  test('language_follows_the_browser', async ({ page }) => {
    await page.goto(frozenThrone);
    await expect(page.getByRole('region', { name: 'Тогда' })).toContainText('342 пака');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page).toHaveTitle(/паков/);
    await expect(page.getByLabel('Версия игры')).toContainText('10 августа 2017 г.');
  });
});
