// The answer as text for people.

import { type Built, missingPrice, type NoPrice, type Settings } from '../../src/model/buildRequest.ts';
import { momentOf, packsAt, priceAt } from '../../src/model/data.ts';
import type { EngineError } from '../../src/model/engine.ts';
import { estimateSource } from '../../src/model/estimates.ts';
import type { Summary } from '../../src/model/summary.ts';
import type { Data, PackType, RuleSet } from '../../src/model/types.ts';
import {
  classNames, currencyNames, dropTableNames, dustNames, packName, packTypeNames, qualityNames, rarityNames, setNames,
} from './names.ts';

type When = 'then' | 'now';

type WholeSet = Built['fixed'][number]['what'];

const wholeSetNames: Record<WholeSet, string> = { adventure: 'приключение', 'mini-set': 'мини-набор' };

const noPriceNames: Record<When, Record<NoPrice, string>> = {
  then: { 'not-sold': 'не продавали', unknown: 'нет данных' },
  now: { 'not-sold': 'не продаётся', unknown: 'нет данных' },
};

export function describeSettings(data: Data, s: Settings): string {
  const { sets, rarities, classes, quality, percent } = s.goal;
  const names = (keys: string[], names: Record<string, string>) => keys.map((key) => names[key]).join(', ');
  const wholeSets = (isOn: boolean) => (isOn ? 'покупаются целиком, если они в продаже' : 'не покупаются');
  const packs = s.packClass ? `${packTypeNames[s.mainPack]}, ${classNames[s.packClass]}` : packTypeNames[s.mainPack];
  const lines = [
    ['Версия', longDate(s.version)],
    ['Наборы', sets === 'all' ? 'все' : sets === 'standard' ? 'Стандарт на эту дату' : names(sets, setNames)],
    ['Редкости', rarities.length === Object.keys(rarityNames).length ? 'все' : names(rarities, rarityNames)],
    ['Классы', classes === 'all' ? 'все' : names(classes, classNames)],
    ['Копии', qualityNames[quality]],
    ['Собрать', `${percent}% копий`],
    ['Паки', packs],
    ['Пыль', dustNames[s.dust]],
    ['Приключения', wholeSets(s.buyAdventures)],
    ['Мини-наборы', wholeSets(s.buyMiniSets)],
    ['Карты Core', s.countCore ? 'считаются копиями исходных карт' : 'не считаются'],
  ];
  if (s.extraPacks.length > 0) {
    const free = s.extraPacks.map(({ id, count }) => `${packName(data.packs.find((pack) => pack.id === id)!)}: ${count}`);
    lines.splice(7, 0, ['Бесплатно', free.join(', ')]);
  }
  return lines.map(([name, value]) => `${`${name}:`.padEnd(13)}${value}`).join('\n');
}

export function heading(s: Settings, when: When): string {
  return when === 'then'
    ? `Тогда: правила и цены на ${longDate(s.version)}`
    : 'Сейчас: те же карты, нынешние правила и цены';
}

/** Why the player cannot open the chosen packs. */
export function describeMissingPacks(data: Data, s: Settings, when: When): string {
  const available = packsAt(data, momentOf(data, s.version, when)!.date);
  const extra = s.extraPacks.filter(({ id }) => !available.some((pack) => pack.id === id));
  const names = extra.length > 0
    ? extra.map(({ id }) => packName(data.packs.find((pack) => pack.id === id)!)).join(', ')
    : packTypeNames[s.mainPack];
  const isThere = extra.length === 0 && available.some(({ type }) => type === s.mainPack);
  const what = isThere
    ? { then: 'Тогда такие паки не продавали', now: 'Сейчас такие паки не продаются' }
    : { then: 'Тогда таких паков не было', now: 'Сейчас таких паков нет' };
  return `  ${what[when]}: ${names}.`;
}

export function describeError(error: EngineError): string {
  if (error.kind === 'invalid-request') throw new Error(`the engine rejects the request: ${error.details}`);
  const { missingCopies } = error.details;
  return `  Цели не достичь: ${count(missingCopies, 'копию', 'копии', 'копий')} нельзя ни получить из этих паков, `
    + 'ни создать из пыли.';
}

export function describeAnswer(
  data: Data, s: Settings, when: When, built: Built, summary: Summary, confidence: number,
): string {
  const lines = [
    `Хватит с вероятностью ${confidence}%: ${count(summary.packs, 'пак', 'пака', 'паков')}`,
    `Погрешность расчёта: от ${whole(summary.low)} до ${whole(summary.high)}`,
    `В среднем: ${tenths(summary.mean)}`,
  ];
  if (built.onlyDust && summary.packs > 0) {
    lines.push('В этих паках нет ни одной карты, которой не хватает для цели. Они дают только пыль.');
  }
  lines.push('', ...prices(data, s, when, built, summary));
  if (built.fixed.length > 0) lines.push('', ...purchases(data, s, when, built));
  lines.push('', ...plan(data, built, summary));
  return lines.map((line) => (line === '' ? '' : `  ${line}`)).join('\n');
}

/** The packs and the whole sets apart, and their sum. */
function prices(data: Data, s: Settings, when: When, { fixed, unpricedPacks }: Built, { costs }: Summary): string[] {
  const rows = s.currencies.map((currency, i) => {
    const name = capitalized(currencyNames[currency]);
    if (!isUsed(data, s, when, currency)) return `${name.padEnd(14)}тогда за них ничего не продавали`;
    const whole = sum(fixed.map((purchase) => purchase.prices[currency]));
    const packs = costs[i] ?? unpricedPacks[currency]!;
    const cells = [packs, whole, sum([packs, whole])].map((price) => money(price, currency, when));
    return row(name, cells);
  });
  return [row('Цена', ['паки', 'целые наборы', 'вместе']), ...rows];
}

/** Whether the shop sold anything at all for a currency. */
function isUsed(data: Data, s: Settings, when: When, currency: string): boolean {
  const { date } = momentOf(data, s.version, when)!;
  return data.prices.some(({ item }) => priceAt(data, item, currency, date) !== null);
}

function purchases(data: Data, s: Settings, when: When, { fixed }: Built): string[] {
  const currencies = s.currencies.filter((currency) => isUsed(data, s, when, currency));
  return [
    'Целые наборы:',
    ...fixed.map(({ set, what, prices }) => {
      const each = currencies.map((currency) => `${currencyNames[currency]} ${money(prices[currency], currency, when)}`);
      return `  ${setNames[set]}, ${wholeSetNames[what]}: ${each.join(', ')}`;
    }),
  ];
}

/** Mean number of packs of each kind, the most needed ones first. */
function plan(data: Data, { packIds, request }: Built, { byKind }: Summary): string[] {
  const kinds = packIds.map((id, i) => ({ id, count: byKind[i], gift: request.packs[i].gift }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
  if (kinds.length === 0) return ['План: паки не нужны'];
  return [
    'План, сколько паков открыть в среднем:',
    ...kinds.map(({ id, count, gift }) => {
      const number = count < 0.05 ? 'до 0,1' : tenths(count);
      const free = gift > 0 ? `, из них бесплатных ${whole(gift)}` : '';
      return `${number.padStart(10)}  ${packName(data.packs.find((pack) => pack.id === id)!)}${free}`;
    }),
  ];
}

/** `estimates` are the keys from `Built` for each of the two results. */
export function describeEstimates(data: Data, s: Settings, estimates: { when: When; keys: string[] }[]): string {
  const lines = new Map<string, When[]>();
  for (const { when, keys } of estimates) {
    const isSignature = (key: string) => key.startsWith('signature:');
    const texts = keys.filter((key) => !isSignature(key))
      .map((key) => `${estimateName(data, key)}: ${estimateSource(data, key, s.version, when)}`);
    const signatures = keys.filter(isSignature).length;
    if (signatures > 0) {
      texts.push(`именные копии из паков, ${count(signatures, 'карта', 'карты', 'карт')}: `
        + 'ссылка для каждой карты есть в data/signature.json');
    }
    for (const text of texts) lines.set(text, [...(lines.get(text) ?? []), when]);
  }
  const names = { then: 'тогда', now: 'сейчас' };
  const width = 'тогда и сейчас'.length;
  return [
    'Оценки: эти числа и даты не подтверждены официально, они взяты из подсчётов игроков или выведены из других фактов',
    ...[...lines].map(([line, whens]) => `  ${whens.map((when) => names[when]).join(' и ').padEnd(width)}  ${line}`),
  ].join('\n');
}

/** What a key from `src/model/estimates.ts` means. */
function estimateName(data: Data, key: string): string {
  const [kind, name, ...rest] = key.split(':');
  switch (kind) {
    case 'version': return `версия ${longDate(name)}`;
    case 'rules': return `правила с ${longDate(name)}`;
    case 'drops': return `шансы с ${longDate(rest[0])}, ${dropTableNames[name as keyof RuleSet['drops']]}`;
    case 'pack': return `когда был доступен пак «${packName(data.packs.find(({ id }) => id === name)!)}»`;
    case 'model': return 'как от пака к паку растёт шанс получить ценную карту';
    case 'price': {
      const item = rest.length === 1
        ? packTypeNames[name as PackType]
        : `${wholeSetNames[rest[0] as WholeSet]} ${setNames[name]}`;
      return `цена, ${item}, ${currencyNames[rest.at(-1)!]}`;
    }
  }
  throw new RangeError(`unknown estimate ${key}`);
}

function row(name: string, cells: string[]): string {
  return name.padEnd(14) + cells.map((cell) => cell.padStart(15)).join('');
}

/** The parts have no sum if one of them has no price. */
function sum(prices: (number | NoPrice)[]): number | NoPrice {
  return missingPrice(prices) ?? prices.reduce<number>((sum, price) => sum + Number(price), 0);
}

/** `price` is in hundredths, but gold and runestones are in whole units. */
function money(price: number | NoPrice, currency: string, when: When): string {
  if (typeof price === 'string') return noPriceNames[when][price];
  return currency === 'gold' || currency === 'runestones'
    ? whole(price)
    : (price / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function whole(number: number): string {
  return number.toLocaleString('ru-RU');
}

function tenths(number: number): string {
  return number.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

const pluralRules = new Intl.PluralRules('ru-RU');

/** A number with the right form of a word: 1 пак, 2 пака, 5 паков. */
export function count(number: number, one: string, few: string, many: string): string {
  const form = pluralRules.select(number);
  return `${whole(number)} ${form === 'one' ? one : form === 'few' ? few : many}`;
}

function longDate(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  return date.toLocaleDateString('ru-RU', { dateStyle: 'long', timeZone: 'UTC' }).replace(/ г\.$/, ' года');
}

function capitalized(text: string): string {
  return text[0].toUpperCase() + text.slice(1);
}
