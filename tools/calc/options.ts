// The options of `node tools/calc.ts`: what they mean, what they may be, and the help.

import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';

import { fromLink } from '../../src/app/state/link.ts';
import { type Collection, MOST_EXTRA_PACKS, playset, type Settings } from '../../src/model/buildRequest.ts';
import { readCollection } from '../../src/model/collection.ts';
import { withWanted } from '../../src/model/goal.ts';
import type { Data, PackType } from '../../src/model/types.ts';
import {
  classNames, currencyNames, dustNames, packName, packTypeNames, qualityNames, rarityNames, setNames,
} from './names.ts';

export interface Options {
  settings: Settings;
  /** From 1 to 99. */
  confidence: number;
  trials: number;
  seed: bigint;
  threads: number;
}

/** A mistake in the options. The message is for the person who typed them. */
export class OptionError extends Error {
  override name = 'OptionError';
}

/** The engine takes no more trials at once. */
const MOST_TRIALS = 1_000_000n;
const MOST_THREADS = 256n;
const MOST_SEED = 2n ** 64n - 1n;

const FLAGS = ['no-adventures', 'no-mini-sets', 'core', 'help'] as const;
const WITH_VALUE = [
  'version', 'sets', 'cards', 'rarities', 'classes', 'quality', 'percent', 'packs', 'class', 'extra', 'dust', 'collection',
  'currencies', 'confidence', 'trials', 'seed', 'threads', 'link',
] as const;

/** A link says nothing about these, so they can stand beside it. The confidence of the link gives way to the option. */
const BESIDE_LINK = ['link', 'collection', 'confidence', 'trials', 'seed', 'threads'];

type Values = Partial<Record<(typeof WITH_VALUE)[number], string> & Record<(typeof FLAGS)[number], true>>;

/** Null if the person asks for help. */
export function parseOptions(args: string[], data: Data): Options | null {
  const values = read(args);
  if (values.help) return null;

  const text = (name: (typeof WITH_VALUE)[number], byDefault: string) => values[name] ?? byDefault;
  const whole = (name: (typeof WITH_VALUE)[number], byDefault: string, least: bigint, most: bigint) =>
    wholeNumber(`--${name}`, text(name, byDefault), least, most);

  const run = (confidence: number) => ({
    confidence: Number(whole('confidence', String(confidence), 1n, 99n)),
    trials: Number(whole('trials', '10000', 1n, MOST_TRIALS)),
    seed: whole('seed', '1', 0n, MOST_SEED),
    threads: Number(whole('threads', String(availableParallelism()), 1n, MOST_THREADS)),
  });
  const ownCards = values.collection === undefined ? null : collection(values.collection);
  if (values.link !== undefined) {
    const other = Object.keys(values).find((name) => !BESIDE_LINK.includes(name));
    if (other) throw new OptionError(`--${other}: в ссылке уже есть все настройки, вместе с --link этот параметр не работает.`);
    const { settings, confidence } = readLink(values.link, data);
    return { settings: { ...settings, collection: ownCards }, ...run(confidence) };
  }

  const mainPack = oneOf('--packs', text('packs', 'expansion'), packTypeNames) as PackType;
  if (values.class !== undefined && mainPack !== 'class') {
    throw new OptionError('--class: работает только вместе с --packs class.');
  }
  const { NEUTRAL: _, ...playable } = classNames;

  const chosen = {
    version: version(text('version', data.versions.at(-1)!.id), data),
    goal: {
      sets: sets(text('sets', 'all'), data),
      rarities: listOf('--rarities', text('rarities', Object.keys(rarityNames).join()), rarityNames),
      classes: text('classes', 'all').toLowerCase() === 'all' ? 'all' as const : listOf('--classes', values.classes!, classNames),
      quality: oneOf('--quality', text('quality', 'any'), qualityNames),
      percent: Number(whole('percent', '100', 1n, 100n)),
      cards: {},
    },
  };

  return {
    settings: {
      ...chosen,
      goal: values.cards === undefined ? chosen.goal : withWanted(data, chosen, singleCards(values.cards, data)),
      mainPack,
      packClass: values.class === undefined ? null : oneOf('--class', values.class, playable),
      extraPacks: values.extra === undefined ? [] : extraPacks(values.extra, data),
      dust: oneOf('--dust', text('dust', 'extras'), dustNames),
      buyAdventures: !values['no-adventures'],
      buyMiniSets: !values['no-mini-sets'],
      countCore: values.core ?? false,
      collection: ownCards,
      currencies: listOf('--currencies', text('currencies', 'gold,USD,runestones'), currencyNames),
    },
    ...run(90),
  };
}

/** The address of a page of the site, or only the part after `#`. */
function readLink(link: string, data: Data): Pick<Options, 'settings' | 'confidence'> {
  const start = link.indexOf('#');
  // The page with the usual settings has nothing after its address.
  if (start < 0 && !URL.canParse(link)) throw new OptionError(`--link: нужен адрес страницы сайта, а не «${link}».`);
  const { ignored, ...found } = fromLink(data, start < 0 ? '' : link.slice(start));
  // The site would take the usual values here. A person who repeats a calculation has to know it.
  if (ignored.length > 0) throw new OptionError(`--link: в ссылке не удалось прочитать: ${ignored.join(', ')}.`);
  return found;
}

function read(args: string[]): Values {
  const options = Object.fromEntries([
    ...FLAGS.map((name) => [name, { type: 'boolean' as const }]),
    ...WITH_VALUE.map((name) => [name, { type: 'string' as const }]),
  ]);
  // In the strict mode the messages are in English and for programmers.
  const { tokens } = parseArgs({ args, options, strict: false, tokens: true });
  const values: Record<string, string | true> = {};
  for (const token of tokens) {
    if (token.kind === 'positional') throw new OptionError(`Непонятное слово «${token.value}». Все параметры покажет --help.`);
    if (token.kind === 'option-terminator') continue;
    const { name, rawName, value } = token;
    if (!(name in options)) throw new OptionError(`Нет такого параметра: ${rawName}. Все параметры покажет --help.`);
    const isFlag = options[name].type === 'boolean';
    if (isFlag && value !== undefined) throw new OptionError(`${rawName}: этому параметру не нужно значение.`);
    if (!isFlag && value === undefined) throw new OptionError(`${rawName}: после параметра нужно значение.`);
    values[name] = value ?? true;
  }
  return values;
}

function wholeNumber(name: string, text: string, least: bigint, most: bigint): bigint {
  const number = /^\d+$/.test(text) ? BigInt(text) : null;
  if (number === null || number < least || number > most) {
    const [from, to] = [least, most].map((limit) => limit.toLocaleString('ru-RU'));
    throw new OptionError(`${name}: нужно целое число от ${from} до ${to}, а не «${text}».`);
  }
  return number;
}

/** A key of `names`. Capital and small letters are the same. */
function oneOf<Key extends string>(name: string, text: string, names: Record<Key, string>): Key {
  const keys = Object.keys(names) as Key[];
  const key = keys.find((key) => key.toLowerCase() === text.trim().toLowerCase());
  if (key === undefined) throw new OptionError(`${name}: не бывает «${text}». Можно выбрать:\n${table(names)}`);
  return key;
}

function listOf<Key extends string>(name: string, text: string, names: Record<Key, string>): Key[] {
  return [...new Set(text.split(',').map((part) => oneOf(name, part, names)))];
}

function version(text: string, { versions }: Data): string {
  if (versions.some(({ id }) => id === text)) return text;
  const before = /^\d{4}-\d\d-\d\d$/.test(text) && versions.findLast(({ id }) => id < text);
  const hint = before
    ? `Для этой даты подходит предыдущая версия: ${before.id}.`
    : `Нужна дата от ${versions[0].id} до ${versions.at(-1)!.id}. Список версий покажет --help.`;
  throw new OptionError(`--version: нет версии «${text}». ${hint}`);
}

function sets(text: string, data: Data): Settings['goal']['sets'] {
  const format = text.trim().toLowerCase();
  if (format === 'none') return [];
  return format === 'all' || format === 'standard' ? format : listOf('--sets', text, goalSets(data));
}

/** The sets that a goal can have. Every player has the cards of the others. */
function goalSets({ sets }: Data): Record<string, string> {
  return Object.fromEntries(sets
    .filter(({ kind }) => kind !== 'free' && kind !== 'reward')
    .map(({ id }) => [id, setNames[id]]));
}

function singleCards(text: string, { cards }: Data): [number, number][] {
  return text.split(',').map((part) => {
    const [id, copies, ...rest] = part.trim().split('=');
    const card = cards.find((card) => String(card.id) === id);
    if (copies === undefined || rest.length > 0) {
      throw new OptionError(`--cards: нужно писать «номер карты=копии», например 1014=2, а не «${part}».`);
    }
    if (!card) throw new OptionError(`--cards: нет карты с номером «${id}». Подходит dbfId, он есть на странице карты в HSReplay.`);
    return [card.id, Number(wholeNumber('--cards', copies, 0n, BigInt(playset(card))))];
  });
}

function extraPacks(text: string, data: Data): Settings['extraPacks'] {
  const names = packNames(data);
  const packs = text.split(',').map((part) => {
    const [id, count, ...rest] = part.split('=');
    if (count === undefined || rest.length > 0) {
      throw new OptionError(`--extra: нужно писать «пак=число», например be=10, а не «${part}».`);
    }
    return { id: oneOf('--extra', id, names), count: Number(wholeNumber('--extra', count, 1n, BigInt(MOST_EXTRA_PACKS))) };
  });
  // The list can name a pack several times, and the engine takes them together.
  for (const [id, same] of Map.groupBy(packs, ({ id }) => id)) {
    const sum = same.reduce((sum, { count }) => sum + count, 0);
    if (sum > MOST_EXTRA_PACKS) {
      const [total, most] = [sum, MOST_EXTRA_PACKS].map((number) => number.toLocaleString('ru-RU'));
      throw new OptionError(`--extra: паков ${id} в сумме ${total}, а можно не больше ${most}.`);
    }
  }
  return packs;
}

function collection(path: string): Collection {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new OptionError(`--collection: файл «${path}» прочитать не получилось.`);
  }
  const file = readCollection(text);
  if (file === 'not-a-collection') {
    throw new OptionError(`--collection: в файле «${path}» нет коллекции. Нужен файл в формате HSReplay, его сохраняет и сайт.`);
  }
  if (file.ignored > 0) {
    console.warn(`--collection: часть файла «${path}» непонятна и не учтена. Таких записей: ${file.ignored}.`);
  }
  return file.collection;
}

function packNames({ packs }: Data): Record<string, string> {
  return Object.fromEntries(packs.map((pack) => [pack.id, packName(pack)]));
}

/** The keys and their names in two columns. */
function table(names: Record<string, string>): string {
  const width = Math.max(...Object.keys(names).map(({ length }) => length));
  return Object.entries(names).map(([key, name]) => `  ${key.padEnd(width)}  ${name}`).join('\n');
}

export function help(data: Data): string {
  const versions = data.versions.map(({ id }) => id);
  const rows = Array.from({ length: Math.ceil(versions.length / 7) }, (_, row) => versions.slice(row * 7, row * 7 + 7));
  return `Сколько паков Hearthstone нужно, чтобы собрать выбранные карты.

Пример: node tools/calc.ts --version 2017-08-10 --sets ICECROWN --percent 100 --dust extras

То же, что на странице сайта: node tools/calc.ts --link 'АДРЕС СТРАНИЦЫ'

Цель
  --version ДАТА       версия игры, список ниже. Без параметра последняя
  --sets НАБОРЫ        all - все, standard - Стандарт на эту дату, none - ни одного, или коды через запятую. Без параметра all
  --cards КАРТЫ        сколько копий отдельных карт нужно, например 1014=2,559=0. Число до знака - dbfId карты
  --rarities СПИСОК    редкости через запятую. Без параметра все
  --classes СПИСОК     классы через запятую, NEUTRAL - нейтральные карты. Без параметра all, то есть все
  --quality КОПИИ      какие копии нужны. Без параметра any
  --percent ЧИСЛО      сколько процентов копий собрать, от 1 до 100. Без параметра 100

Покупки
  --packs ВИД          какие паки покупать. Без параметра expansion
  --class КЛАСС        класс, если выбраны паки классов. Без параметра подходят паки всех классов
  --extra ПАКИ         бесплатные паки, например be=10,golden-be=2. Их открывают первыми и не считают
  --no-adventures      не покупать приключения. Пока приключение в Стандарте, без покупки его карты не создать
  --no-mini-sets       не покупать мини-наборы целиком
  --core               считать карты бесплатного набора Core копиями исходных карт
  --dust РЕЖИМ         что распылять. Без параметра extras
  --collection ФАЙЛ    карты и пыль, которые у вас уже есть, в формате HSReplay. Такой файл сохраняет и сайт
  --currencies СПИСОК  валюты через запятую. Без параметра gold,USD,runestones

Расчёт
  --link АДРЕС         взять все настройки из ссылки на страницу сайта. Адрес нужно взять в кавычки
  --confidence ЧИСЛО   вероятность в процентах, от 1 до 99. Без параметра 90
  --trials ЧИСЛО       сколько раз повторить открытие паков, до 1 000 000. Без параметра 10 000
  --seed ЧИСЛО         начальное число для случайных чисел. С одним и тем же числом ответ не меняется. Без параметра 1
  --threads ЧИСЛО      сколько потоков занять. На ответ не влияет. Без параметра все
  --help               эта справка

Редкости
${table(rarityNames)}

Классы
${table(classNames)}

Копии
${table(qualityNames)}

Виды паков
${table(packTypeNames)}

Режимы пыли
${table(dustNames)}

Валюты
${table(currencyNames)}

Версии
${rows.map((row) => `  ${row.join('  ')}`).join('\n')}

Наборы
${table(goalSets(data))}

Паки для --extra
${table(packNames(data))}`;
}
