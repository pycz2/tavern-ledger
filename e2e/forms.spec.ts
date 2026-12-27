// The forms on the left page: what to collect, which packs to open, dust and purchases.

import { expect, type Page, test } from '@playwright/test';

const box = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const list = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const version = (page: Page) => list(page, 'Game version');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The settings in the address, for example `p=50&dust=off`. */
const expectLink = (page: Page, link: string) =>
  expect.poll(() => decodeURIComponent(new URL(page.url()).hash)).toBe(link === '' ? '' : `#${link}`);

// These checks are about the settings. Without the engine nothing keeps the processor busy.
test.beforeEach(({ page }) => page.route('**/*.wasm', (route) => route.abort()));

test('every_control_changes_the_link', async ({ page }) => {
  test.slow();
  await page.goto('#v=2017-08-10');
  const v = 'v=2017-08-10';
  /** Does something and takes it back. */
  const change = async (there: () => Promise<unknown>, link: string, back: () => Promise<unknown>) => {
    await there();
    await expectLink(page, `${v}&${link}`);
    await back();
    await expectLink(page, v);
  };

  await change(() => radio(page, 'Standard').check(), 'sets=standard', () => radio(page, 'All').check());
  // Only the newest set is chosen at first, and the page keeps the choice while another one is tried.
  await radio(page, 'Choose').check();
  await expectLink(page, `${v}&sets=ICECROWN`);
  await box(page, "Un'Goro").check();
  await box(page, 'All of 2014').check();
  await expectLink(page, `${v}&sets=EXPERT1,NAXX,GVG,UNGORO,ICECROWN`);
  await box(page, 'All of 2014').uncheck();
  await radio(page, 'All').check();
  await expectLink(page, v);
  await expect(box(page, "Un'Goro")).toHaveCount(0);
  await change(() => radio(page, 'Choose').check(), 'sets=UNGORO,ICECROWN', () => radio(page, 'All').check());

  await change(() => box(page, 'Common').uncheck(), 'rar=rare,epic,legendary', () => box(page, 'Common').check());
  await change(() => box(page, 'Mage').check(), 'cls=MAGE', () => box(page, 'All classes').check());
  await change(() => radio(page, 'Golden').check(), 'q=golden', () => radio(page, 'Any').check());
  const share = page.getByRole('spinbutton', { name: 'What share' });
  await change(() => share.fill('80'), 'p=80', () => share.fill('100'));

  await change(() => list(page, 'Main kind').selectOption('golden'), 'packs=golden',
    () => list(page, 'Main kind').selectOption('expansion'));
  await list(page, 'Main kind').selectOption('class');
  await expectLink(page, `${v}&packs=class`);
  await change(() => list(page, 'Class').selectOption('MAGE'), 'packs=class:MAGE',
    () => list(page, 'Main kind').selectOption('expansion'));
  await expect(list(page, 'Class')).toHaveCount(0);

  for (const [name, link] of [
    ['Nothing', 'off'], ['Extra, golden and signature copies', 'extras-and-premium'], ['Everything outside the goal', 'outside-goal'],
  ]) {
    await change(() => radio(page, name).check(), `dust=${link}`, () => radio(page, 'Extra copies').check());
  }
  const toggle = (name: string) => () => page.getByRole('switch', { name }).click();
  await change(toggle('Buy adventures'), 'adv=0', toggle('Buy adventures'));
  await change(toggle('Count copies from the Core set'), 'core=1', toggle('Count copies from the Core set'));
  await change(() => box(page, 'Gold').uncheck(), 'cur=USD,runestones', () => box(page, 'Gold').check());
  // No set of this version had a mini-set.
  await expect(page.getByRole('switch', { name: 'Buy mini-sets' })).toHaveCount(0);
  await version(page).selectOption('2021-11-02');
  await page.getByRole('switch', { name: 'Buy mini-sets' }).click();
  await expectLink(page, 'v=2021-11-02&mini=0');
});

test('selection_survives_version_change', async ({ page }) => {
  await page.goto('#v=2017-08-10&sets=ICECROWN');
  await expect(box(page, 'Frozen Throne')).toBeChecked();
  await version(page).selectOption('2014-12-08');
  await expect(page.getByText('Frozen Throne: not in this version yet')).toBeVisible();
  await expect(box(page, 'Frozen Throne')).toBeChecked();
  await version(page).selectOption('2017-08-10');
  await expect(box(page, 'Frozen Throne')).toBeChecked();
  await expect(page.getByText('not in this version yet')).toHaveCount(0);
  await expectLink(page, 'v=2017-08-10&sets=ICECROWN');

  // The cards of this set went back into others, so "yet" would be wrong.
  await page.goto('#v=2021-08-03&sets=HOF,STORMWIND&cls=DEATHKNIGHT,MAGE&q=signature');
  await expect(page.getByText('Hall of Fame: nothing to collect in this version')).toBeVisible();
  await expect(page.getByText('Death Knight: not in this version yet')).toBeVisible();
  await expect(radio(page, 'Signature')).toBeChecked();
  await expect(page.getByText('They came on December 6, 2022')).toBeVisible();
});

test('last_chip_stays', async ({ page }) => {
  await page.goto('#v=2014-12-08&rar=epic&cur=gold&cls=MAGE&sets=GVG,ICECROWN');
  // The set that is not there yet does not count: without the other one the goal would be empty.
  const reason = page.getByText('At least one has to stay chosen.');
  for (const [i, name] of ['Epic', 'Gold', 'Mage', 'Goblins vs Gnomes'].entries()) {
    await box(page, name).click();
    await expect(box(page, name)).toBeChecked();
    await expect(reason).toHaveCount(i + 1);
  }
  await box(page, 'Rare').check();
  await expect(reason).toHaveCount(3);
  await box(page, 'Epic').uncheck();
  await expectLink(page, 'v=2014-12-08&sets=GVG,ICECROWN&rar=rare&cls=MAGE&cur=gold');
});

test('usual_settings_come_back', async ({ page }) => {
  const link = 'v=2014-12-08&rar=epic&p=60&dust=off&c=75';
  await page.goto('');
  await expect(radio(page, 'All')).toBeChecked();
  await expect(button(page, 'Back to the usual settings')).toHaveCount(0);
  await page.goto(`#${link}`);
  // The format began in 2016.
  await expect(page.getByText('It came on April 26, 2016')).toBeVisible();
  await button(page, 'Back to the usual settings').click();
  await expectLink(page, '');
  await expect(button(page, 'Back to the usual settings')).toHaveCount(0);
  await expect(box(page, 'Common')).toBeChecked();
  await expect(page.locator('#goal')).toBeFocused();
  // Nothing is lost by a wrong click.
  await page.goBack();
  await expectLink(page, link);
  await expect(box(page, 'Common')).not.toBeChecked();
  await expect(radio(page, 'Nothing')).toBeChecked();
});

test('extra_packs', async ({ page }) => {
  await page.goto('#v=2017-08-10&sets=ICECROWN');
  await page.getByText('Packs you already have').click();
  const count = page.getByRole('spinbutton', { name: 'Knights of the Frozen Throne' });
  await expect(list(page, 'Pack')).toHaveValue('icecrown');
  await list(page, 'How many').fill('10');
  await button(page, 'Add packs').click();
  await expectLink(page, 'v=2017-08-10&sets=ICECROWN&extra=icecrown:10');
  // The same pack again makes one row, and no more packs than the engine takes.
  await button(page, 'Add packs').click();
  await expect(count).toHaveValue('20');
  await list(page, 'How many').fill('100000');
  await button(page, 'Add packs').click();
  await expect(count).toHaveValue('100000');
  await count.fill('5');
  await expectLink(page, 'v=2017-08-10&sets=ICECROWN&extra=icecrown:5');

  await version(page).selectOption('2017-04-06');
  await expect(page.getByText('not in this version yet').first()).toBeVisible();
  await expect(list(page, 'Pack')).toHaveValue('ungoro');
  await button(page, 'Remove: Knights of the Frozen Throne').click();
  await expect(count).toHaveCount(0);
  await expect(button(page, 'Add packs')).toBeFocused();
  await expectLink(page, 'v=2017-04-06&sets=ICECROWN');
});

test('future_packs_can_be_chosen', async ({ page }) => {
  await page.goto('#v=2020-04-07&packs=golden');
  await expect(page.getByText('These packs are available from September 27, 2022 on.')).toBeVisible();
  await expect(list(page, 'Main kind').locator('option:checked')).toHaveText('Golden packs (from September 27, 2022)');
  await expect(list(page, 'Main kind').locator('option').first()).toHaveText('Expansion packs');
  await list(page, 'Main kind').selectOption('class');
  await list(page, 'Class').selectOption('MAGE');
  await expect(page.getByText('These packs are available from September 15, 2020 on.')).toBeVisible();
  await version(page).selectOption('2022-12-06');
  await expect(page.getByText('These packs are available')).toHaveCount(0);
});

test('first_screen_shows_the_goal', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('');
  await expect(box(page, 'Neutral')).toBeInViewport({ ratio: 1 });
  await page.getByLabel('Language').selectOption('ru');
  await expect(box(page, 'Общие')).toBeInViewport({ ratio: 1 });
});
