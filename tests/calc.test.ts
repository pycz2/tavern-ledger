// The command `node tools/calc.ts` and its threads.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildRequest } from '../src/model/buildRequest.ts';
import { cardsToMark, NO_COLLECTION, withCopies, writeCollection } from '../src/model/collection.ts';
import { momentOf } from '../src/model/data.ts';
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
  assert.match(mixed.now, /Curse of Naxxramas, приключение: за доллары США не продаётся, за фунты не продаётся, 2 500 рун\n/);
  assert.match(mixed.now, /Escape from Violet Hold, мини-набор: 19,99 доллара, за фунты нет данных, за руны нет данных\n/);
  assert.match(mixed.then, /Доллары США +\d+,\d\d +не продавали +не продавали\n/);
  assert.match(year.now, /Золото +не продаётся +0 +не продаётся\n/);
  assert.match(year.then, /Золото +не продавали +0 +не продавали\n/);

  // There were no runestones, so the list of whole sets does not speak about them.
  assert.match(old.then, /Руны +тогда за них ничего не продавали\n/);
  assert.match(old.then, /Curse of Naxxramas, приключение: 3 500 золота, 24,99 доллара\n/);
  assert.match(old.now, /Curse of Naxxramas, приключение: 2 800 золота, за доллары США не продаётся, 2 500 рун\n/);
});

test('calc_names_the_estimates', async () => {
  const [troll, classic, badlands, naxxramas, titans] = (await Promise.all([
    '--sets TROLL --currencies runestones', '--version 2014-12-08', '--version 2023-11-14',
    '--version 2014-07-22 --sets NAXX', '--sets TITANS',
  ].map((args) => answer(`${args} --trials 50`)))).map((out) =>
    part(out, 'Оценки', 'Расчёт').split('\n').slice(1).filter((line) => line !== ''))
    // The daily check for new cards proposes the newest version as an estimate, and it is part of every answer.
    .map((lines) => lines.filter((line) => !/ версия /.test(line)));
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

test('calc_compares_with_packs_alone', async () => {
  const [half, whole, dollars, standard, packsOnly] = await Promise.all([
    '--percent 50', '--percent 100 --sets TITANS', '--sets NAXX,TITANS --percent 60 --packs golden-wild --currencies GBP,USD',
    '--version 2014-07-22 --sets NAXX --percent 50', '--percent 50 --sets TITANS --no-mini-sets',
  ].map((args) => answer(`${args} --trials 50`)));
  const lines = (out: string) => out.split('\n').filter((line) => line.includes('Без целых наборов'));

  // The same numbers as in a calculation of its own.
  const own = await answer('--percent 50 --no-adventures --no-mini-sets --trials 50');
  const packs = /Хватит с вероятностью 90%: (.*)\n/.exec(own)![1];
  const [gold, usd, runestones] = [/Золото +(\S.*?) {2}/, /Доллары США +(\S.*?) {2}/, /Руны +(\S.*?) {2}/]
    .map((row) => row.exec(own)![1]);
  const line = `  Без целых наборов: ${packs}, ${gold} золота, ${usd} доллара, ${runestones} рун`;
  assert.deepEqual(lines(half), [line, line]);
  // It stands under the prices.
  assert.match(half, /Руны .*\n  Без целых наборов/);
  assert.deepEqual([lines(own), lines(whole), lines(packsOnly)], [[], [], []]);

  assert.match(lines(dollars)[1], /: \d+ пак\S*, за фунты нет данных, \d[\d ]*,\d\d доллара$/);
  // The packs of the years were never on sale.
  const year = await answer('--sets TITANS,NAXX --percent 60 --packs year --currencies gold --trials 50');
  assert.match(lines(year)[0], /: \d[\d ]* пак\S*, за золото не продавали$/);
  assert.match(lines(year)[1], /: \d[\d ]* пак\S*, за золото не продаются$/);
  // In Standard nobody could craft the cards without the adventure. Now everybody can.
  assert.equal(part(standard, 'Тогда:', 'Сейчас:').includes('  Без целых наборов цели не достичь\n'), true);
  assert.match(part(standard, 'Сейчас:'), /Без целых наборов: \d+ пак/);
});

test('calc_says_what_the_price_is_for', async () => {
  const out = await answer('--sets TROLL --confidence 75 --trials 50');
  assert.match(out, /  Цены, которых хватит с вероятностью 75%:\n +паки +целые наборы +вместе\n  Золото/);
});

test('calc_explains_a_goal_out_of_reach', async () => {
  const [hallOfFame, signature, standard, adventure, wild] = (await Promise.all([
    '--version 2018-12-04 --sets HOF --dust off', '--quality signature', '--sets OG,BE --packs standard --dust off',
    '--version 2014-07-22 --sets NAXX --no-adventures', '--quality signature --packs wild --sets OG,BE --dust off',
  ].map((args) => answer(`${args} --trials 50`)))).map((out) => part(out, 'Тогда:', 'Сейчас:'));

  // Dust is off, so the message does not say that it was tried.
  assert.match(hallOfFame, /Цели не достичь: 21 копию нельзя получить из этих паков\.\n/);
  assert.match(hallOfFame, /Недоступны карты из наборов: Hall of Fame \(\d+ карт\S*\)\.\n/);
  assert.match(hallOfFame, /Пыль выключена\. С ней цели можно достичь: --dust extras\.\n/);
  assert.doesNotMatch(hallOfFame, /других паках|другими паками/);

  // Gnomelia is a Legacy card, and only Wild packs give her. They do not have the cards of Standard.
  assert.match(signature, /Цели не достичь: 1 копию нельзя получить из этих паков, а именные копии нельзя создать из пыли\.\n/);
  assert.match(signature, /Недоступны карты из наборов: Legacy \(1 карта\)\.\n/);
  assert.match(signature, /Недостающее есть в других паках: вольные паки \(--packs wild\), золотые вольные паки \(--packs golden-wild\)\. /);
  assert.match(signature, /Но всей цели с ними не достичь\.\n/);
  assert.doesNotMatch(signature, /Пыль выключена/);

  // The packs of the sets have everything.
  assert.match(standard, /Недоступны карты из наборов: Whispers of the Old Gods \(\d+ карт\S*\)\.\n/);
  assert.match(standard, /С ней цели можно достичь: --dust extras\./);
  assert.match(standard, /Цели можно достичь с другими паками: паки дополнений \(--packs expansion\)[,.]/);

  // Neither packs nor dust give the cards of an adventure in Standard.
  assert.match(adventure, /Цели не достичь: \d+ копи\S+ нельзя ни получить из этих паков, ни создать из пыли\.\n/);
  assert.match(adventure, /Недоступны карты из наборов: Curse of Naxxramas \(30 карт\)\.\n/);

  assert.match(wild, /Недоступны карты из наборов: Reign of the Black Empire \(\d+ карт\S*\)\.\n/);
  assert.match(wild, /Пыль выключена, но и с ней цели не достичь\.\n/);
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

test('calc_counts_the_collection', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'tavern-ledger-'));
  try {
    const file = (name: string, text: string) => {
      const path = join(folder, name);
      writeFileSync(path, text);
      return path;
    };
    const set = cardsToMark(data, momentOf(data, '2017-08-10', 'now')!).filter((card) => card.set === 'ICECROWN');
    const { cards } = withCopies(NO_COLLECTION, set, 1000);
    const newest = data.cards.find((card) => card.set === 'BE')!.id;
    const whole = file('whole.json', writeCollection({ cards: { ...cards, [newest]: [1, 0, 0, 0] }, dust: 1500 }));
    const out = await answer(`--version 2017-08-10 --sets ICECROWN --trials 50 --collection ${whole}`);
    assert.match(out, /Коллекция: +248 копий карт и 1 500 пыли/);
    assert.match(part(out, 'Тогда:', 'Сейчас:'), /Хватит с вероятностью 90%: 0 паков\n(.*\n)+.*не учтены: 1\n/);
    assert.doesNotMatch(part(out, 'Сейчас:'), /не учтены/);

    const odd = await run(`--version 2017-08-10 --sets ICECROWN --trials 50 --collection ${file('odd.json', '{"collection":{"9":[2,0],"1":"?"}}')}`);
    assert.equal(odd.code, 0);
    assert.match(odd.errors, /^--collection: .*Таких записей: 1\./);
    for (const path of [join(folder, 'nothing.json'), file('empty.json', '')]) {
      assert.throws(() => parseOptions(['--collection', path], data), { name: 'OptionError', message: /^--collection/ });
    }
  } finally {
    rmSync(folder, { recursive: true });
  }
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
    // The engine counts all packs of a kind together.
    [['--extra', 'be=100000,titans=5,BE=1'], /--extra.*be.*100 001.*100 000/],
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

  const tooMany = await run('--extra be=100000,be=1 --trials 1');
  assert.equal(tooMany.code, 1);
  assert.match(tooMany.errors, /^--extra: /);
  assert.doesNotMatch(tooMany.errors, /\n +at /);
});

test('calc_takes_all_settings', () => {
  const words = '--version 2023-08-01 --sets titans,battle_of_the_bands --cards 559=1,140=0 --rarities epic,legendary --classes mage,neutral '
    + '--quality golden --percent 50 --packs class --class mage --extra golden-titans=5,titans=3 --dust off '
    + '--no-adventures --no-mini-sets --core --currencies eur,gold --confidence 75 --trials 2000 --seed 18446744073709551615 --threads 3';
  assert.deepEqual(parseOptions(words.split(' '), data), {
    settings: {
      version: '2023-08-01',
      goal: {
        sets: ['TITANS', 'BATTLE_OF_THE_BANDS'], rarities: ['epic', 'legendary'], classes: ['MAGE', 'NEUTRAL'],
        quality: 'golden', percent: 50, cards: { 559: 1 },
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
  // The number is what the goal needs, whatever its sets say.
  const cardsOf = (words: string) => parseOptions(words.split(' '), data)!.settings.goal.cards;
  assert.deepEqual(cardsOf('--sets icecrown --cards 42328=1,42338=2,42818=0,1014=1'), { 1014: 1, 42328: -1, 42818: 0 });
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
    'version', 'sets', 'rarities', 'classes', 'quality', 'percent', 'packs', 'class', 'extra', 'dust', 'collection', 'no-adventures', 'no-mini-sets',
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

test('link_gives_the_settings_of_the_page', () => {
  const page = 'https://pycz2.github.io/tavern-ledger/';
  const parse = (...args: string[]) => parseOptions(args, data)!;
  const { settings, confidence, trials, seed } = parse(
    '--link', `${page}#v=2017-08-10&sets=ICECROWN&p=50&dust=off&extra=icecrown:10&c=75`);
  assert.deepEqual([settings.version, settings.goal.sets, settings.goal.percent], ['2017-08-10', ['ICECROWN'], 50]);
  assert.deepEqual([settings.dust, settings.extraPacks], ['off', [{ id: 'icecrown', count: 10 }]]);
  // The page makes as many trials from the same seed.
  assert.deepEqual([confidence, trials, seed], [75, 10_000, 1n]);
  assert.deepEqual(parse('--link', page), parse());
  assert.deepEqual(parse('--link', '#v=2017-08-10', '--confidence', '60', '--trials', '20').confidence, 60);

  assert.throws(() => parse('--link', `${page}#p=500&x=1`), /не удалось прочитать: p, x/);
  assert.throws(() => parse('--link', 'icecrown'), /нужен адрес страницы/);
  assert.throws(() => parse('--link', page, '--sets', 'NAXX'), /--sets: в ссылке уже есть/);
});
