// How the answer came about: the steps have the numbers of the goal on the page, and only what matters for it.

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const method = (page: Page) => page.locator('.method');
const step = (page: Page, title: string | RegExp) =>
  method(page).locator('.step', { has: page.getByRole('heading', { name: title }) });
const titles = (page: Page) => method(page).getByRole('heading', { level: 4 });

async function open(page: Page, hash: string, collection?: object) {
  await page.goto('about:blank');
  await page.goto(hash);
  if (collection) {
    await page.locator('.collection input[type=file]').setInputFiles({
      name: 'collection.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(collection)),
    });
    await expect(page.locator('.collection-note').first()).toBeVisible();
    await expect(page.locator('.method')).toHaveAttribute('aria-busy', 'false');
  }
  await expect(page.getByRole('status')).toHaveText(/^The answer is ready\./);
  // The account of one player comes a moment after the answers.
  await expect(method(page).getByText('…')).toHaveCount(0);
}

/** The numbers of the rows that are in sight, one for each side. A name can come twice, and then the first one counts. */
async function numbers(page: Page, title: string | RegExp): Promise<Map<string, number[]>> {
  const rows = await step(page, title).locator('.step-numbers > .ledger tbody tr').evaluateAll((rows) => rows.map((row) =>
    [row.querySelector('th')!.textContent, [...row.querySelectorAll('td')].map(({ textContent }) => textContent)] as const));
  return new Map(rows.map(([name, cells]) => [name, cells.map((text) => parseFloat(text.replaceAll(/[,$]/g, '')))]));
}

const sum = (a: number[], ...others: number[][]) => a.map((number, i) => others.reduce((sum, other) => sum + other[i], number));

test('one_player_stands_for_the_middle', async ({ page }) => {
  // A usual goal, whole sets and packs from before, and a goal without dust.
  for (const hash of ['#v=2017-08-10&sets=ICECROWN', '#v=2014-12-08&extra=expert1:10', '#v=2014-12-08&dust=off&p=60']) {
    await open(page, hash);
    const [goal, trial, players] = [
      await numbers(page, 'What is left to find'), await numbers(page, 'One player opens packs'),
      await numbers(page, 'The same for 10,000 players'),
    ];
    expect(trial.get('Packs bought')).toEqual(players.get('The player from the middle'));
    expect(trial.get('Cards from packs')).toEqual(sum(trial.get('the goal needed')!, trial.get('did not count for the goal')!));

    const crafted = trial.get('crafted') ?? [0, 0];
    expect(trial.get('Copies for the goal')).toEqual(sum(trial.get('found in packs')!, crafted));
    const enough = goal.get('Enough for 60% of the goal') ?? goal.get('Left to find')!;
    trial.get('Copies for the goal')!.forEach((copies, side) => expect(copies).toBeGreaterThanOrEqual(enough[side]));
    expect(goal.get('Copies in the goal'))
      .toEqual(sum(goal.get('Left to find')!, goal.get('come with whole sets') ?? [0, 0]));
    if (!hash.includes('dust=off')) {
      expect(trial.get('Dust')).toEqual(sum(trial.get('spent on crafting')!, trial.get('left over')!));
    }
  }
});

test('dust_from_before_is_spent_even_if_nothing_gives_dust', async ({ page }) => {
  await open(page, '#v=2017-08-10&sets=ICECROWN&dust=off', { collection: {}, dust: 20000 });
  const rules = step(page, 'Which rules apply');
  await expect(rules).toContainText('Nothing is disenchanted. Cards are crafted only with dust that you already have.');
  await expect(rules).toContainText('the player crafts it and stops buying packs');
  const trial = await numbers(page, 'One player opens packs');
  expect(trial.get('Dust')).toEqual([20000, 20000]);
  for (const crafted of trial.get('crafted')!) expect(crafted).toBeGreaterThan(0);
});

test('every_source_of_dust_is_shown', async ({ page }) => {
  // Copies from the Core set make some copies of the bought adventures extra.
  await open(page, '#core=1');
  const trial = await numbers(page, 'One player opens packs');
  expect(trial.get('from before the first pack')![0]).toBeGreaterThan(0);
  expect(trial.get('Dust')).toEqual(sum(trial.get('from before the first pack')!, trial.get('for cards from packs')!));
});

test('only_rules_that_work_are_told', async ({ page }) => {
  const core = 'Free copies from the Core set';
  const reroll = 'the simplest copy turns into another card';
  await open(page, '#core=1&sets=ICECROWN');
  await expect(method(page)).toContainText(core);
  await expect(method(page)).toContainText(reroll);
  await open(page, '#core=1&sets=ICECROWN&q=golden&dust=outside-goal');
  await expect(method(page)).not.toContainText(core);
  await expect(method(page)).toContainText(reroll);
  await open(page, '#sets=ICECROWN&dust=extras-and-premium');
  await expect(method(page)).not.toContainText(reroll);
});

test('the_answer_of_the_steps_is_the_answer', async ({ page }) => {
  await open(page, '#v=2017-08-10&sets=ICECROWN');
  const answer = async () => (await numbers(page, 'The same for 10,000 players')).get('Enough for 90%');
  expect(await answer()).toEqual([342, 323]);
  await expect(method(page)).toContainText('The goal has 135 cards.');
  // The cost of the bundles is the cost in the table above them.
  const bundles = step(page, 'What the packs cost').locator('.disclosure');
  await bundles.locator('summary').click();
  await expect(bundles.locator('.is-main').first()).toContainText('Gold');
});

test('steps_without_a_word_to_say_are_left_out', async ({ page }) => {
  // Out of reach: what the goal needs, the odds and the rules, and no players.
  await open(page, '#v=2018-12-04&sets=HOF&dust=off');
  await expect(titles(page)).toHaveText([
    'What is left to find', 'What is in a pack', 'Which rules apply', 'How the chance grows', 'What is simpler than in the game',
  ]);
  // Whole sets have all of it, and nobody buys a pack.
  await open(page, '#v=2014-12-08&sets=NAXX');
  await expect(titles(page)).toHaveText(['What is left to find', 'Check it yourself']);
  await expect(method(page)).toContainText('Nothing is left to find');
  await open(page, '#v=2017-08-10&sets=ICECROWN&cur=none');
  await expect(step(page, 'What the packs cost')).toHaveCount(0);
});

test('charts_have_words_and_a_table', async ({ page }) => {
  await open(page, '#v=2017-08-10&sets=ICECROWN');
  const pity = step(page, 'How the chance grows');
  await pity.locator('.chart').scrollIntoViewIfNeeded();
  const box = (await pity.locator('.chart-bars').boundingBox())!;
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2);
  await expect(pity.locator('.line-chart-text')).toHaveText('Pack 40: the chance is 100%.');
  await page.mouse.move(0, 0);
  await expect(pity.locator('.line-chart-text')).toHaveText('Legendary: the chance on each pack since the last one.');
  await pity.getByText('The same as a table').click();
  await expect(pity.locator('.line-chart tbody tr').last()).toHaveText('40100%');

  const course = step(page, 'One player opens packs').locator('.line-chart');
  await course.locator('summary').click();
  await expect(course.locator('tbody tr').first()).toHaveText('0247247');
});

test('commands_repeat_the_page', async ({ page }) => {
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.assign(window, { copied });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { copied.push(text); } } });
  });
  await open(page, '#v=2017-08-10&sets=ICECROWN');
  await method(page).getByRole('button', { name: 'Copy the commands' }).click();
  await expect(method(page).getByRole('button', { name: 'Commands copied' })).toBeVisible();
  const [commands] = await page.evaluate(() => (window as unknown as { copied: string[] }).copied);
  expect(commands.split('\n').at(-1)).toBe(`node tools/calc.ts --link '${page.url()}'`);
});

test('earlier_steps_are_pale', async ({ page }) => {
  await open(page, '#v=2017-08-10&sets=ICECROWN');
  // The next calculation gets no answer from the threads.
  await page.evaluate(() => { Worker.prototype.postMessage = () => {}; });
  await page.getByLabel('Game version').selectOption('2018-04-12');
  await expect(method(page)).toHaveAttribute('aria-busy', 'true');
  await expect(method(page).locator('.steps')).toHaveCSS('opacity', '0.5');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`open_steps_pass_axe, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, '#v=2014-12-08&extra=expert1:10');
      await method(page).locator('details').evaluateAll((all) => all.forEach((el) => { (el as HTMLDetailsElement).open = true; }));
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const { violations } = await new AxeBuilder({ page }).include('.method').analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
    }
  });
}
