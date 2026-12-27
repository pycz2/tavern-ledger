// The look: both themes, both languages, every width, and controls that work without a mouse.

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import { GALLERY } from '../playwright.config.ts';

const frozenThrone = '#v=2017-08-10&sets=ICECROWN';

const SCHEMES = ['light', 'dark'] as const;
/** `--page` of both themes. */
const PAGE_COLOURS = { light: 'rgb(232, 239, 223)', dark: 'rgb(28, 40, 36)' };

const theme = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const pageColour = (page: Page) => page.locator('.page').first().evaluate((el) => getComputedStyle(el).backgroundColor);

async function openCalculator(page: Page, hash = frozenThrone) {
  await page.goto(hash);
  await expect(page.getByRole('status')).toHaveText(/The answer is ready\.|Ответ готов\./);
}

/** The forms with everything open, and with choices that this version does not have. */
async function openForms(page: Page) {
  const choices = 'sets=EXPERT1,ULDUM,STORMWIND&cls=DEATHKNIGHT,MAGE&packs=class:DRUID&extra=dalaran:10,golden-be:5';
  // Another hash alone does not load the page again.
  await page.goto('about:blank');
  await openCalculator(page, `#v=2020-04-07&${choices}`);
  await expect(page.getByRole('button', { name: /^(Add packs|Добавить паки)$/ })).toBeVisible();
}

/** The window over the page, with a file loaded and the cards of a set open. */
async function openCollection(page: Page) {
  await page.goto('about:blank');
  await openCalculator(page);
  const cards = { 42338: [1, 0, 0, 0], 42394: [5, 1, 1, 0], 43419: [0, 0, 0, 1] };
  await page.locator('.collection input[type=file]').setInputFiles({
    name: 'collection.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ collection: cards, dust: 100 })),
  });
  await page.getByRole('button', { name: /^(Open the collection|Открыть коллекцию)$/ }).click();
  await page.getByRole('switch', { name: /^(Only sets of the goal|Только наборы из цели)$/ }).click();
  await page.getByRole('button', { name: /^(Knights of the Frozen Throne|Рыцари Ледяного Трона)/, expanded: false }).click();
  await expect(page.locator('.card-row')).toHaveCount(135);
  await expect(page.locator('.card-row').first()).not.toContainText('…');
}

async function openGallery(page: Page) {
  await page.goto(GALLERY);
  await expect(page.locator('.gallery')).toBeVisible();
}

// Each part alone: together they need longer than one test may take.
for (const colorScheme of SCHEMES) {
  for (const open of [openCalculator, openForms, openCollection, openGallery]) {
    test(`both_themes_pass_axe, ${colorScheme}, ${open.name}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await open(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)])).toEqual([]);
    });
  }
}

test('theme_choice_is_kept', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openCalculator(page);
  expect(await pageColour(page)).toBe(PAGE_COLOURS.light);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await pageColour(page)).toBe(PAGE_COLOURS.dark);

  await theme(page, 'Day').check();
  expect(await pageColour(page)).toBe(PAGE_COLOURS.light);
  await page.reload();
  await expect(theme(page, 'Day')).toBeChecked();
  expect(await pageColour(page)).toBe(PAGE_COLOURS.light);

  await theme(page, 'As in your system').check();
  await page.reload();
  await expect(theme(page, 'As in your system')).toBeChecked();
  expect(await pageColour(page)).toBe(PAGE_COLOURS.dark);
});

test('theme_is_there_before_the_program', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await openCalculator(page);
  await theme(page, 'Evening').check();
  // Without the program nothing but the page itself can choose the theme.
  await page.route('**/index-*.js', (route) => route.abort());
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('language_switch_changes_everything', async ({ page }) => {
  await openCalculator(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('region', { name: 'Then' })).toContainText('10,000 trials');
  await page.getByLabel('Language').selectOption('ru');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page).toHaveTitle(/паков/);
  await expect(page.getByRole('heading', { name: 'Что собрать' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Тогда' })).toContainText(/342 пака.*10\s000 попыток/s);
  await expect(page.locator('body')).not.toContainText(/packs|trials|Report/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
});

test('keyboard_works', async ({ page, browserName }) => {
  await openGallery(page);
  // Safari goes to buttons and boxes only with Option.
  const next = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const focused = page.locator(':focus');
  const controls = page.locator('.gallery main');

  /** What the player could change, as one text. */
  const state = () => controls.evaluate((root) => JSON.stringify([
    ...[...root.querySelectorAll<HTMLInputElement>('input, select')].map(({ type, checked, value }) =>
      (type === 'checkbox' || type === 'radio' ? checked : value)),
    ...[...root.querySelectorAll('details')].map(({ open }) => open),
    ...[...root.querySelectorAll('output')].map(({ textContent }) => textContent),
  ]));

  // A group of radio buttons is one stop.
  const stops = await controls.evaluate((root) => {
    const groups = new Set<string>();
    return [...root.querySelectorAll<HTMLInputElement>('input, select, button, summary')].filter((el) => {
      if (el.matches(':disabled') || !el.checkVisibility()) return false;
      if (el.type !== 'radio') return true;
      const isNew = !groups.has(el.name);
      groups.add(el.name);
      return isNew;
    }).length;
  });
  expect(stops).toBeGreaterThan(15);

  await controls.evaluate((root) => {
    root.tabIndex = -1;
    root.focus();
  });
  for (let stop = 0; stop < stops; stop++) {
    await page.keyboard.press(next);
    const kind = await focused.evaluate((el: HTMLInputElement) => {
      if (!el.closest('main')) return 'outside';
      if (el.getAttribute('aria-disabled') === 'true') return 'disabled';
      if (el.matches('.pack')) return 'pack';
      return el.tagName === 'INPUT' ? el.type : el.tagName.toLowerCase();
    });
    const isRing = await focused.evaluate((el) => {
      // Some controls draw the ring on what stands for them.
      const shown = [el, ...(el.parentElement?.querySelectorAll('*') ?? []), el.parentElement!];
      return shown.some((el) => getComputedStyle(el).outlineStyle === 'solid');
    });
    expect(isRing, `the ring of stop ${stop}, ${kind}`).toBe(true);

    const before = await state();
    switch (kind) {
      case 'checkbox': case 'button': case 'summary': case 'disabled': case 'pack': await page.keyboard.press('Space'); break;
      case 'radio': case 'range': await page.keyboard.press('ArrowRight'); break;
      case 'number': await page.keyboard.press('ArrowUp'); break;
      // Safari opens the list with an arrow, and a letter chooses at once.
      case 'select': await focused.evaluate((el: HTMLSelectElement) => el.focus()); await page.keyboard.type('g'); break;
      default: throw new Error(`no such control: ${kind}`);
    }
    if (kind === 'disabled') expect(await state()).toBe(before);
    else if (kind === 'pack') await expect(focused).toHaveClass(/pack-opening/);
    else await expect.poll(state, `stop ${stop}, ${kind}`).not.toBe(before);
  }
});

for (const width of [320, 768, 1440]) {
  test(`no_sideways_scroll, ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const open of [openCalculator, openForms, openCollection, openGallery]) {
      await open(page);
      for (const language of ['ru', 'en']) {
        await page.getByLabel(/^(Language|Язык)$/).selectOption(language);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    }
  });
}

test('large_letters_fit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const open of [openCalculator, openForms, openCollection, openGallery]) {
    await open(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important }' });
    await page.getByLabel(/^(Language|Язык)$/).selectOption('ru');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    // No box is narrower than its words.
    const cut = await page.evaluate(() => [...document.querySelectorAll('h1, h2, h3, p, .chip, .choice, .button')]
      .filter((el) => el.checkVisibility() && !el.matches('.visually-hidden, .copy-link') && el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.textContent));
    expect(cut).toEqual([]);
  }
});

/**
 * The page is ruled, and the lines must run under the letters and never through them. Gives the texts that stand
 * wrong, with the distance from the baseline down to the next line. A text with its own ground covers the lines.
 */
function textsOffTheLines() {
  const line = parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.75;
  const isBare = (element: Element) => {
    const { backgroundColor, backgroundImage } = getComputedStyle(element);
    return backgroundColor === 'rgba(0, 0, 0, 0)' && backgroundImage === 'none';
  };
  const wrong: string[] = [];
  for (const sheet of document.querySelectorAll('.page')) {
    const ruled = sheet.querySelector('.page-ruled')!;
    const top = ruled.getBoundingClientRect().top;
    const texts = document.createTreeWalker(ruled, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const text = texts.currentNode as Text;
      const parent = text.parentElement!;
      if (!text.data.trim() || !parent.checkVisibility() || parent.closest('.visually-hidden, option')) continue;
      let ground: Element = parent;
      while (ground !== ruled && isBare(ground)) ground = ground.parentElement!;
      if (ground !== ruled) continue;
      // An empty box stands on the baseline. It needs a common parent with the text, or a flex box parts them.
      const holder = document.createElement('span');
      const mark = document.createElement('span');
      mark.style.display = 'inline-block';
      text.replaceWith(holder);
      holder.append(mark, text);
      const baseline = mark.getBoundingClientRect().bottom - top;
      holder.replaceWith(text);
      texts.currentNode = text;
      const space = (((line * 0.8 - baseline) % line) + line) % line;
      if (space < 0.5 || space > line / 4) wrong.push(`${text.data.trim().slice(0, 40)}: ${space.toFixed(1)}`);
    }
  }
  return wrong;
}

for (const width of [390, 1440]) {
  test(`text_stands_on_the_lines, ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const open of [openCalculator, openForms, openCollection, openGallery]) {
      await open(page);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.locator('.page-ruled').count()).toBeGreaterThan(1);
      expect(await page.evaluate(textsOffTheLines)).toEqual([]);
    }
  });
}

test('targets_are_large_enough', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  for (const open of [openCalculator, openForms, openCollection, openGallery]) {
    await open(page);
    const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('input, select, button, summary, a')]
      .filter((el) => el.checkVisibility() && !el.matches('.skip-link'))
      .map((el) => {
        // A click on the words counts too.
        const { width, height } = (el.closest('label') ?? el).getBoundingClientRect();
        return { name: el.outerHTML.slice(0, 80), width: Math.round(width), height: Math.round(height) };
      })
      .filter(({ width, height }) => width < 44 || height < 44));
    expect(small).toEqual([]);
  }
});

test('link_is_copied', async ({ page }) => {
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.assign(window, { copied });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => { copied.push(text); } } });
  });
  await openCalculator(page);
  await page.getByLabel('Game version').selectOption('2018-04-12');
  // Before the address bar has the new link.
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string[] }).copied))
    .toEqual([page.url().replace(/#.*/, '#v=2018-04-12&sets=ICECROWN')]);
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
});

test('refused_copy_is_explained', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('refused')) } });
  });
  await openCalculator(page);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Copy the link from the address bar' })).toBeVisible();
});

test('skip_link_keeps_the_settings', async ({ page }) => {
  await openCalculator(page);
  await page.getByRole('link', { name: 'Skip to the answer' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#answer')).toBeFocused();
  await expect(page.getByLabel('Game version')).toHaveValue('2017-08-10');
  await expect(page).toHaveURL(new RegExp(`${frozenThrone}$`));
});

test('reports_are_prepared', async ({ page }) => {
  await openCalculator(page);
  const report = async (name: string) => new URL((await page.getByRole('link', { name }).getAttribute('href'))!);
  const wrongNumber = await report('Report a wrong number');
  expect(wrongNumber.href).toContain('https://github.com/pycz2/tavern-ledger/issues/new?');
  expect(wrongNumber.searchParams.get('body')).toContain(page.url());
  expect((await report('Report a translation mistake')).searchParams.get('title')).not.toBe('');
});

test('gallery_stays_at_home', async ({ page }) => {
  await openCalculator(page, '#gallery');
  await expect(page.locator('.gallery')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Today' })).toBeVisible();
});
