// The answer as text for people.

import type { Advised } from '../../src/model/advice.ts';
import { NEARLY } from '../../src/model/advice.ts';
import type { WaysOut } from '../../src/model/alternatives.ts';
import { type Built, missingPrice, type NoPrice, type Settings } from '../../src/model/buildRequest.ts';
import { cardsAt, isCurrencyUsed, momentOf, packsAt } from '../../src/model/data.ts';
import { estimateSource } from '../../src/model/estimates.ts';
import { summaryOfGoal } from '../../src/model/goal.ts';
import type { Summary } from '../../src/model/summary.ts';
import type { Data, PackType, RuleSet } from '../../src/model/types.ts';
import {
  classNames, currencyNames, dropTableNames, dustNames, packName, packTypeNames, qualityNames, rarityNames, setNames,
} from './names.ts';

type When = 'then' | 'now';

type WholeSet = Built['fixed'][number]['what'];

const wholeSetNames: Record<WholeSet, string> = { adventure: 'приключение', 'mini-set': 'мини-набор' };

/** A goal that can be reached. */
interface Answer {
  built: Built;
  summary: Summary;
}

type Reasons = Record<NoPrice, string>;

const noPriceNames: Record<When, Reasons> = {
  then: { 'not-sold': 'не продавали', unknown: 'нет данных' },
  now: { 'not-sold': 'не продаётся', unknown: 'нет данных' },
};

/** The same about several packs. */
const noPackPriceNames: Record<When, Reasons> = {
  then: noPriceNames.then,
  now: { ...noPriceNames.now, 'not-sold': 'не продаются' },
};

export function describeSettings(data: Data, s: Settings): string {
  const { sets, rarities, classes, quality, percent } = s.goal;
  const { added, leftOut } = summaryOfGoal(data, s);
  const names = (keys: string[], names: Record<string, string>) => keys.map((key) => names[key]).join(', ');
  const wholeSets = (isOn: boolean) => (isOn ? 'покупаются целиком, если они в продаже' : 'не покупаются');
  const packs = s.packClass ? `${packTypeNames[s.mainPack]}, ${classNames[s.packClass]}` : packTypeNames[s.mainPack];
  const lines = [
    ['Версия', longDate(s.version)],
    ['Наборы', sets === 'all' ? 'все' : sets === 'standard' ? 'Стандарт на эту дату' : names(sets, setNames) || 'ни одного'],
    ...(added + leftOut > 0 ? [['Карты', `отдельно добавлено ${whole(added)}, убрано ${whole(leftOut)}`]] : []),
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
  if (s.collection) {
    const copies = Object.values(s.collection.cards).flat().reduce((sum, count) => sum + count, 0);
    lines.push(['Коллекция', `${count(copies, 'копия', 'копии', 'копий')} карт и ${whole(s.collection.dust)} пыли`]);
  }
  if (s.extraPacks.length > 0) {
    const free = s.extraPacks.map(({ id, count }) => `${packName(data.packs.find((pack) => pack.id === id)!)}: ${count}`);
    lines.splice(lines.findIndex(([name]) => name === 'Пыль'), 0, ['Бесплатно', free.join(', ')]);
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

/**
 * Why the player cannot reach the goal. `missingCopies` is the answer of the engine, and `cards` are the numbers of
 * all goal cards that the player cannot get.
 */
export function describeUnreachable(
  data: Data, s: Settings, when: When, missingCopies: number, cards: number[], ways: WaysOut,
): string {
  const copies = count(missingCopies, 'копию', 'копии', 'копий');
  let reason = `${copies} нельзя ни получить из этих паков, ни создать из пыли`;
  if (s.dust === 'off') reason = `${copies} нельзя получить из этих паков`;
  if (s.goal.quality === 'signature') {
    reason = `${copies} нельзя получить из этих паков, а именные копии нельзя создать из пыли`;
  }
  const lines = [`Цели не достичь: ${reason}.`];

  const setOf = new Map(cardsAt(data, momentOf(data, s.version, when)!.version).map(({ id, set }) => [id, set]));
  const sets = [...Map.groupBy(cards, (id) => setOf.get(id)!)]
    .map(([set, { length }]) => `${setNames[set]} (${count(length, 'карта', 'карты', 'карт')})`);
  if (sets.length > 0) lines.push(`Недоступны карты из наборов: ${sets.join(', ')}.`);

  if (ways.dustHelps !== null) {
    lines.push(ways.dustHelps
      ? 'Пыль выключена. С ней цели можно достичь: --dust extras.'
      : 'Пыль выключена, но и с ней цели не достичь.');
  }
  const packs = (types: PackType[]) => types.map((type) => `${packTypeNames[type]} (--packs ${type})`).join(', ');
  if (ways.packsForGoal.length > 0) {
    lines.push(`Цели можно достичь с другими паками: ${packs(ways.packsForGoal)}.`);
  } else if (ways.packsForMissing.length > 0) {
    lines.push(`Недостающее есть в других паках: ${packs(ways.packsForMissing)}. Но всей цели с ними не достичь.`);
  }
  return lines.map((line) => `  ${line}`).join('\n');
}

/**
 * `packsOnly` is the same goal without whole sets, null if it cannot be reached that way. Undefined if there is
 * nothing to compare with.
 */
export function describeAnswer(
  data: Data, s: Settings, when: When, { built, summary }: Answer, confidence: number, packsOnly?: Answer | null,
): string {
  const lines = [
    `Хватит с вероятностью ${confidence}%: ${count(summary.packs, 'пак', 'пака', 'паков')}`,
    `Погрешность расчёта: от ${whole(summary.low)} до ${whole(summary.high)}`,
    `В среднем: ${tenths(summary.mean)}`,
  ];
  if (built.onlyDust && summary.packs > 0) {
    lines.push('В этих паках нет ни одной карты, которой не хватает для цели. Они дают только пыль.');
  }
  if (built.skippedCards > 0) {
    lines.push(`Карты из коллекции, которых нет в этой версии, не учтены: ${whole(built.skippedCards)}`);
  }
  lines.push('', `Цены, которых хватит с вероятностью ${confidence}%:`, ...prices(data, s, when, built, summary));
  if (packsOnly === null) lines.push('Без целых наборов цели не достичь');
  else if (packsOnly) lines.push(`Без целых наборов: ${packsAndPrices(data, s, when, packsOnly)}`);
  if (built.fixed.length > 0) lines.push('', ...purchases(data, s, when, built));
  lines.push('', ...plan(data, built, summary));
  return lines.map((line) => (line === '' ? '' : `  ${line}`)).join('\n');
}

/** So many packs of an advice are named. */
const NAMED_OFFERS = 5;

/** Which pack to open next, with the rules of today. */
export function describeAdvice(data: Data, advised: Advised): string {
  const lines = ['Какой пак открыть следующим:'];
  if (advised.kind === 'reached') {
    const { fixed } = advised.state.built;
    lines.push(`паки больше не нужны${fixed.length > 0 ? ', осталось купить целые наборы, они перечислены выше' : ''}`);
  }
  if (advised.kind !== 'open') return lines.map((line) => `  ${line}`).join('\n');
  const { state, offers } = advised;
  if (offers.every(({ worth }) => worth === 0)) {
    lines.push(advised.onlyDust
      ? 'недостающих карт в этих паках нет, они дают только пыль, и то лишь когда накопятся лишние копии'
      : 'ни один из выбранных паков не приближает к цели');
  } else {
    const name = (id: string) => packName(data.packs.find((pack) => pack.id === id)!);
    for (const { id, own, worth, chance, copies, dust, hasCopies } of offers.slice(0, NAMED_OFFERS)) {
      const free = own > 0 ? `, у вас таких ${whole(own)}` : '';
      const useful = hasCopies
        ? `нужная карта с вероятностью ${chance < 0.005 ? 'меньше 1%' : percent(chance)}, в среднем ${tenths(copies)} нужной копии`
        : 'нужных копий в нём нет, в среднем';
      lines.push(`  ${percent(worth).padStart(5)}  ${name(id)}${free}: ${useful}${hasCopies ? ' и' : ''} ${tenths(dust)} пыли`);
    }
    if (offers.length > NAMED_OFFERS) lines.push(`  и ещё ${count(offers.length - NAMED_OFFERS, 'вид', 'вида', 'видов')} паков`);
    lines.push(`Первое число - польза пака, лучший вид паков взят за 100%. Разница до ${percent(1 - NEARLY)} ничего не значит.`);
  }
  if (state.craftCost !== null) {
    lines.push(`Создать всё недостающее стоит ${whole(state.craftCost)} пыли, есть ${whole(state.dust)}.`);
  }
  return lines.map((line) => `  ${line}`).join('\n');
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** The packs and the whole sets apart, and their sum. */
function prices(data: Data, s: Settings, when: When, { fixed, unpricedPacks }: Built, { costs }: Summary): string[] {
  const rows = s.currencies.map((currency, i) => {
    const name = capitalized(currencyNames[currency]);
    if (!isUsed(data, s, when, currency)) return `${name.padEnd(14)}тогда за них ничего не продавали`;
    const whole = sum(fixed.map((purchase) => purchase.prices[currency]));
    const packs = costs[i] ?? unpricedPacks[currency]!;
    const cell = (price: number | NoPrice) =>
      (typeof price === 'string' ? noPriceNames[when][price] : money(price, currency));
    return row(name, [packs, whole, sum([packs, whole])].map(cell));
  });
  return [row('', ['паки', 'целые наборы', 'вместе']), ...rows];
}

/** For example: 1 039 паков, 103 900 золота, 1 234,56 доллара. */
function packsAndPrices(data: Data, s: Settings, when: When, { built, summary }: Answer): string {
  const prices = s.currencies
    .map((currency, i) => ({ currency, price: summary.costs[i] ?? built.unpricedPacks[currency]! }))
    .filter(({ currency }) => isUsed(data, s, when, currency))
    .map(({ currency, price }) => priceInWords(price, currency, noPackPriceNames[when]));
  return [count(summary.packs, 'пак', 'пака', 'паков'), ...prices].join(', ');
}

/** Whether the shop sold anything at all for a currency. */
function isUsed(data: Data, s: Settings, when: When, currency: string): boolean {
  return isCurrencyUsed(data, currency, momentOf(data, s.version, when)!.date);
}

function purchases(data: Data, s: Settings, when: When, { fixed }: Built): string[] {
  const currencies = s.currencies.filter((currency) => isUsed(data, s, when, currency));
  return [
    'Целые наборы:',
    ...fixed.map(({ set, what, prices }) => {
      const each = currencies.map((currency) => priceInWords(prices[currency], currency, noPriceNames[when]));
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
function money(price: number, currency: string): string {
  return currency === 'gold' || currency === 'runestones'
    ? whole(price)
    : (price / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** For example: 1 500 рун, or: за доллары США не продаётся. */
function priceInWords(price: number | NoPrice, currency: string, reasons: Reasons): string {
  if (typeof price === 'string') return `за ${currencyNames[currency]} ${reasons[price]}`;
  if (currency === 'runestones') return count(price, 'руна', 'руны', 'рун');
  // A number with a fraction takes the same form of the word whatever it is.
  const words: Record<string, string> = { gold: 'золота', USD: 'доллара', EUR: 'евро', GBP: 'фунта' };
  return `${money(price, currency)} ${words[currency]}`;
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
