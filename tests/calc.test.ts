// The command `node tools/calc.ts` and its threads.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildRequest } from '../src/model/buildRequest.ts';
import type { EngineRequest } from '../src/model/engine.ts';
import { classNames, packTypeNames, setNames } from '../tools/calc/names.ts';
import { parseOptions } from '../tools/calc/options.ts';
import { describeSettings } from '../tools/calc/report.ts';
import { EngineThreads } from '../tools/calc/threads.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const calc = fileURLToPath(new URL('../tools/calc.ts', import.meta.url));

/** Runs the command. Spaces inside numbers become usual ones. */
function run(args: string): Promise<{ code: number; out: string; errors: string }> {
  const words = args.split(' ').filter((word) => word !== '');
  return new Promise((resolve) => {
    execFile(process.execPath, [calc, ...words], (error, out, errors) => {
      resolve({ code: error ? Number(error.code) : 0, out: out.replaceAll(/[\u00a0\u202f]/g, ' '), errors });
    });
  });
}

async function answer(args: string): Promise<string> {
  const { code, out, errors } = await run(args);
  assert.equal(errors, '');
  assert.equal(code, 0);
  return out;
}

/** The text between two headings. */
function part(out: string, from: string, to?: string): string {
  const start = out.indexOf(from);
  assert.ok(start >= 0, `no «${from}» in:\n${out}`);
  const end = to === undefined ? out.length : out.indexOf(to, start);
  assert.ok(end >= 0, `no «${to}» in:\n${out}`);
  return out.slice(start, end);
}

test('threads_do_not_change_the_answer', async () => {
  const built = buildRequest(data, parseOptions(['--version', '2017-08-10', '--sets', 'ICECROWN'], data)!.settings, 'then');
  assert.ok(!('kind' in built));
  const answers = await Promise.all([1, 3].map(async (count) => {
    const threads = new EngineThreads(count);
    try {
      const batches = await threads.run(built.request, 401, 7n);
      assert.ok(!('kind' in batches));
      return {
        packs: batches.flatMap(({ packs }) => packs),
        costs: batches.flatMap(({ costs }) => costs[0]),
        byKind: batches.reduce((sum, { byKind }) => sum + byKind[0], 0),
      };
    } finally {
      await threads.close();
    }
  }));
  assert.equal(answers[0].packs.length, 401);
  assert.deepEqual(answers[1], answers[0]);
});

test('threads_report_what_the_engine_rejects', async () => {
  const threads = new EngineThreads(2);
  try {
    const answer = await threads.run({} as EngineRequest, 200, 1n);
    assert.ok('kind' in answer && answer.kind === 'invalid-request', JSON.stringify(answer));
  } finally {
    await threads.close();
  }
});

test('calc_shows_both_results', async () => {
  const command = '--version 2017-08-10 --sets ICECROWN --percent 100 --dust extras --confidence 90 --trials 400';
  const out = await answer(command);
  const [then, now] = [part(out, 'Тогда:', 'Сейчас:'), part(out, 'Сейчас:', 'Оценки')];
  assert.match(out, /Knights of the Frozen Throne/);
  assert.match(then, /10 августа 2017 года/);
  for (const side of [then, now]) {
    assert.match(side, /Хватит с вероятностью 90%: \d+ пак/);
    assert.match(side, /Погрешность расчёта: от \d+ до \d+/);
    assert.match(side, /В среднем: \d+,\d/);
    assert.match(side, /Золото +\d/);
    assert.match(side, /Доллары США +\d+,\d\d/);
    assert.match(side, /План/);
  }
  // Runestones came in 2022.
  assert.match(then, /Руны +тогда за них ничего не продавали/);
  assert.match(now, /Руны +\d/);
  assert.match(part(out, 'Оценки'), /https:\/\//);

  // The same trials in another number of threads.
  const results = (text: string) => part(text, 'Тогда:', 'Расчёт:');
  for (const threads of [1, 12]) assert.equal(results(await answer(`${command} --threads ${threads}`)), results(out));
  assert.notEqual(results(await answer(`${command} --seed 2`)), results(out));

  // The same trials again, but it is enough to be lucky in every second one.
  const packs = (text: string) => Number(/Хватит с вероятностью \d+%: (\d+)/.exec(text)![1]);
  const half = await answer(command.replace('--confidence 90', '--confidence 50'));
  assert.match(half, /Хватит с вероятностью 50%/);
  assert.ok(packs(half) < packs(out), `${packs(half)} packs for 50%, ${packs(out)} for 90%`);
});

test('calc_adds_up_the_price', async () => {
  // Naxxramas is bought whole, but not for pounds. The current price of the packs in pounds is not known.
  const out = await answer('--version 2016-04-26 --sets GVG,NAXX --trials 50 --currencies gold,GBP');
  const now = part(out, 'Сейчас:', 'Оценки');
  assert.match(now, /Curse of Naxxramas/);
  const [packs, whole, sum] = /Золото +(\d[\d ]*\d) {2,}(\d[\d ]*\d) {2,}(\d[\d ]*\d)\n/.exec(now)!.slice(1)
    .map((number) => Number(number.replaceAll(' ', '')));
  assert.ok(whole > 1000);
  assert.equal(sum, packs + whole);
  assert.match(now, /Фунты +нет данных +не продаётся +не продаётся\n/);
});

test('calc_tells_apart_not_sold_and_unknown', async () => {
  const [mixed, year, old] = (await Promise.all([
    '--sets NAXX,ESCAPEFROM_VIOLET_HOLD --percent 99 --currencies USD,GBP,runestones',
    '--packs year --sets UNGORO --currencies gold',
    '--version 2014-12-08 --sets NAXX,GVG',
  ].map((args) => answer(`${args} --trials 50`)))).map((out) => ({
    then: part(out, 'Тогда:', 'Сейчас:'), now: part(out, 'Сейчас:', 'Оценки'),
  }));
  // The adventure is not sold for dollars, the prices of the packs in pounds and of the mini-set are not known.
  assert.match(mixed.now, /Доллары США +\d+,\d\d +не продаётся +не продаётся\n/);
  assert.match(mixed.now, /Фунты +нет данных +не продаётся +не продаётся\n/);
  assert.match(mixed.now, /Руны +\d[\d ]* {2,}нет данных +нет данных\n/);
  assert.match(mixed.now, /Curse of Naxxramas, приключение: доллары США не продаётся, фунты не продаётся, руны 2 500\n/);
  assert.match(mixed.now, /Escape from Violet Hold, мини-набор: доллары США 19,99, фунты нет данных, руны нет данных\n/);
  assert.match(mixed.then, /Доллары США +\d+,\d\d +не продавали +не продавали\n/);
  assert.match(year.now, /Золото +не продаётся +0 +не продаётся\n/);
  assert.match(year.then, /Золото +не продавали +0 +не продавали\n/);

  // There were no runestones, so the list of whole sets does not speak about them.
  assert.match(old.then, /Руны +тогда за них ничего не продавали\n/);
  assert.match(old.then, /Curse of Naxxramas, приключение: золото 3 500, доллары США 24,99\n/);
  assert.match(old.now, /Curse of Naxxramas, приключение: золото 2 800, доллары США не продаётся, руны 2 500\n/);
});

test('calc_names_the_estimates', async () => {
  const [troll, classic, badlands, naxxramas, titans] = (await Promise.all([
    '--sets TROLL --currencies runestones', '--version 2014-12-08', '--version 2023-11-14',
    '--version 2014-07-22 --sets NAXX', '--sets TITANS',
  ].map((args) => answer(`${args} --trials 50`)))).map((out) =>
    part(out, 'Оценки', 'Расчёт').split('\n').slice(1).filter((line) => line !== ''));
  // The odds, the days and the prices are known here, but not how the chance grows.
  assert.equal(troll.length, 1);
  assert.match(troll[0], /^ +тогда и сейчас +как от пака к паку растёт шанс получить ценную карту: https:/);

  // One line with the number of the signature cards, not a line for each of them.
  const signatures = (lines: string[]) =>
    lines.filter((line) => line.includes('именные копии')).map((line) => line.trim().replaceAll(/ {2,}/g, ' '));
  const line = (when: string, cards: string) =>
    `${when} именные копии из паков, ${cards}: ссылка для каждой карты есть в data/signature.json`;
  assert.deepEqual(signatures(classic), [line('сейчас', '4 карты')]);
  assert.deepEqual(signatures(badlands), [line('тогда', '16 карт'), line('сейчас', '24 карты')]);

  // Whole sets are named by what the shop sells.
  assert.ok(naxxramas.some((line) => line.includes('цена, приключение Curse of Naxxramas, золото: https:')));
  assert.ok(titans.some((line) => line.includes('цена, мини-набор TITANS, золото: https:')));
});

test('calc_explains_special_answers', async () => {
  const [unreachable, onlyDust, noPacks, free] = await Promise.all([
    '--quality signature --trials 50',
    '--version 2021-08-03 --sets standard --packs standard --classes MAGE --percent 80 --trials 50',
    '--version 2014-12-08 --packs standard --sets GVG --trials 50',
    '--sets BE --packs golden --extra golden-be=5,be=20 --quality golden --percent 50 --trials 50',
  ].map(answer));
  assert.match(part(unreachable, 'Тогда:', 'Сейчас:'), /Цели не достичь: 1 копию/);
  const note = /нет ни одной карты/;
  assert.doesNotMatch(part(onlyDust, 'Тогда:', 'Сейчас:'), note);
  assert.match(part(onlyDust, 'Сейчас:'), note);
  assert.match(part(noPacks, 'Тогда:', 'Сейчас:'), /таких паков не было/);
  assert.match(part(noPacks, 'Сейчас:'), /Хватит с вероятностью/);
  assert.match(free, /из них бесплатных 5\n/);
  assert.match(free, /из них бесплатных 20\n/);
});

test('calc_rejects_wrong_options', async () => {
  const cases: [args: string[], message: RegExp][] = [
    [['--trails', '10'], /--trails/],
    [['ICECROWN'], /ICECROWN/],
    [['--percent'], /--percent/],
    [['--core=yes'], /--core/],
    [['--trials', '1.5'], /--trials.*от 1 до 1 000 000/],
    [['--trials', '0'], /--trials/],
    [['--trials', '4294967297'], /--trials/],
    [['--trials', '-5'], /--trials/],
    [['--trials', '1e3'], /--trials/],
    [['--confidence', '0.9'], /--confidence.*от 1 до 99/],
    [['--confidence', '100'], /--confidence/],
    [['--percent', '0'], /--percent.*от 1 до 100/],
    [['--threads', '0'], /--threads/],
    [['--seed', '18446744073709551616'], /--seed/],
    [['--version', '2017-08-15'], /2017-08-15.*2017-08-10/s],
    [['--version', '2010-01-01'], /2010-01-01/],
    [['--sets', 'ICECROWN,FROZEN'], /FROZEN.*ICECROWN/s],
    [['--sets', ''], /--sets/],
    [['--rarities', 'common,free'], /free/],
    [['--classes', 'MONK'], /MONK/],
    [['--quality', 'diamond'], /diamond/],
    [['--dust', 'all'], /all/],
    [['--packs', 'tavern'], /tavern/],
    [['--class', 'MAGE'], /--packs class/],
    [['--packs', 'class', '--class', 'NEUTRAL'], /NEUTRAL/],
    [['--extra', 'be'], /--extra/],
    [['--extra', 'be=0'], /--extra/],
    [['--extra', 'unknown=3'], /unknown/],
    [['--currencies', 'CAD'], /CAD/],
  ];
  for (const [args, message] of cases) {
    assert.throws(() => parseOptions(args, data), (error: Error) => {
      assert.equal(error.name, 'OptionError', `${args}: ${error.stack}`);
      assert.match(error.message.replaceAll('\u00a0', ' '), message);
      return true;
    });
  }

  const { code, out, errors } = await run('--trials many');
  assert.equal(code, 1);
  assert.equal(out, '');
  assert.match(errors, /^--trials: .*many/);
  assert.doesNotMatch(errors, /\n +at /);
});

test('calc_takes_all_settings', () => {
  const words = '--version 2023-08-01 --sets titans,battle_of_the_bands --rarities epic,legendary --classes mage,neutral '
    + '--quality golden --percent 50 --packs class --class mage --extra golden-titans=5,titans=3 --dust off '
    + '--no-adventures --no-mini-sets --core --currencies eur,gold --confidence 75 --trials 2000 --seed 18446744073709551615 --threads 3';
  assert.deepEqual(parseOptions(words.split(' '), data), {
    settings: {
      version: '2023-08-01',
      goal: {
        sets: ['TITANS', 'BATTLE_OF_THE_BANDS'], rarities: ['epic', 'legendary'], classes: ['MAGE', 'NEUTRAL'],
        quality: 'golden', percent: 50,
      },
      mainPack: 'class', packClass: 'MAGE', extraPacks: [{ id: 'golden-titans', count: 5 }, { id: 'titans', count: 3 }],
      dust: 'off', buyAdventures: false, buyMiniSets: false, countCore: true, collection: null, currencies: ['EUR', 'gold'],
    },
    confidence: 75, trials: 2000, seed: 18446744073709551615n, threads: 3,
  });
  const { settings } = parseOptions([], data)!;
  assert.equal(settings.version, data.versions.at(-1)!.id);
  assert.equal(settings.dust, 'extras');
  assert.deepEqual([settings.buyAdventures, settings.buyMiniSets], [true, true]);
  // Each switch has its own option and its own line in the answer.
  const switches = (option: string) => {
    const { settings } = parseOptions([option], data)!;
    const text = describeSettings(data, settings);
    return [/Приключения: +(.*)/, /Мини-наборы: +(.*)/].map((line) => line.exec(text)![1] === 'не покупаются');
  };
  assert.deepEqual([switches('--core'), switches('--no-adventures'), switches('--no-mini-sets')],
    [[false, false], [true, false], [false, true]]);
});

test('calc_help_lists_all_options', async () => {
  const out = await answer('--help');
  for (const name of [
    'version', 'sets', 'rarities', 'classes', 'quality', 'percent', 'packs', 'class', 'extra', 'dust', 'no-adventures', 'no-mini-sets',
    'core', 'currencies', 'confidence', 'trials', 'seed', 'threads', 'help',
  ]) assert.match(out, new RegExp(`--${name}\\b`), name);
  assert.match(out, /ICECROWN +Knights of the Frozen Throne/);
  assert.match(out, /2017-08-10/);
});

test('everything_has_a_name', () => {
  assert.deepEqual(data.sets.map(({ id }) => id).filter((id) => !(id in setNames)), []);
  assert.deepEqual(data.packs.map(({ type }) => type).filter((type) => !(type in packTypeNames)), []);
  const classes = new Set(data.cards.flatMap((card) => card.classes));
  assert.deepEqual([...classes].filter((name) => !(name in classNames)), []);
});
