// The settings as the part of an address after `#`. A link comes from other people, so it can hold anything: what
// cannot be read is replaced by the usual value.
//
// | Field   | Meaning                                    | Values                                                   |
// |---------|--------------------------------------------|----------------------------------------------------------|
// | `v`     | version                                    | `Version.id`                                             |
// | `sets`  | sets of the goal                           | `all`, `standard` or a list of `SetInfo.id`              |
// | `cards` | single cards that differ from the filters  | a list of `copies:id.id.id`, `2:138.1014,-1:61,0:559`    |
// | `rar`   | rarities of the goal                       | a list                                                   |
// | `cls`   | classes of the goal                        | `all` or a list                                          |
// | `q`     | copies                                     | `any`, `golden`, `signature`                             |
// | `p`     | percent of the copies                      | a whole number from 1 to 100                             |
// | `packs` | packs to buy                               | a type of packs, `class:MAGE` for the packs of one class |
// | `extra` | packs that the player has                  | a list of `Pack.id:count`, `be:10,wild:5`                |
// | `dust`  | what turns into dust                       | `off`, `extras`, `extras-and-premium`, `outside-goal`    |
// | `adv`   | whether adventures are bought              | `1`, `0`                                                 |
// | `mini`  | whether mini-sets are bought               | `1`, `0`                                                 |
// | `core`  | whether Core copies count                  | `1`, `0`                                                 |
// | `cur`   | currencies                                 | a list                                                   |
// | `c`     | confidence in percent                      | a whole number from 50 to 99                             |
//
// Without any `=` it is no link of this kind but the name of a place on the page, like `#answer`.
//
// In `cards`, 1 and 2 are the least that the goal needs, 0 leaves the cards out, and -1 is one copy fewer than usual.
//
// A list has commas between its parts, and `none` is a list without parts. A link has only the fields that differ from
// the usual settings. Without `v` it means the newest version of the day when somebody opens it.

import { MOST_EXTRA_PACKS, playset, type Settings } from '../../model/buildRequest.ts';
import { classesOf, currenciesOf, packTypesOf, RARITIES } from '../../model/data.ts';
import type { DustMode } from '../../model/engine.ts';
import type { Data } from '../../model/types.ts';

/** In percent, all three. */
export const DEFAULT_CONFIDENCE = 90;
export const LEAST_CONFIDENCE = 50;
export const MOST_CONFIDENCE = 99;

const QUALITIES: Settings['goal']['quality'][] = ['any', 'golden', 'signature'];
const DUST_MODES: DustMode[] = ['off', 'extras', 'extras-and-premium', 'outside-goal'];

const EMPTY_LIST = 'none';

type MainPack = Pick<Settings, 'mainPack' | 'packClass'>;

export function defaultSettings(data: Data): Settings {
  return {
    version: data.versions.at(-1)!.id,
    goal: { sets: 'all', rarities: [...RARITIES], classes: 'all', quality: 'any', percent: 100, cards: {} },
    mainPack: 'expansion',
    packClass: null,
    extraPacks: [],
    dust: 'extras',
    buyAdventures: true,
    buyMiniSets: true,
    countCore: false,
    collection: null,
    currencies: ['gold', 'USD', 'runestones'],
  };
}

/**
 * Starts with `#`, or is empty for the usual settings. The same settings always give the same link, because its lists
 * have the order of the data. The collection is not in the link.
 */
export function toLink(data: Data, settings: Settings, confidence: number): string {
  const usual = new Map(fieldsOf(data, defaultSettings(data), DEFAULT_CONFIDENCE));
  const changed = fieldsOf(data, settings, confidence).filter(([name, value]) => value !== usual.get(name));
  return changed.length === 0 ? '' : `#${changed.map((field) => field.join('=')).join('&')}`;
}

/** Whether `hash` leads to a place on the page and says nothing about the settings. */
export function isPlace(hash: string): boolean {
  return hash.length > 1 && !hash.includes('=');
}

/** Nothing here needs an escape: the codes of the data have only letters, digits, `-` and `_`. */
function fieldsOf(data: Data, s: Settings, confidence: number): [name: string, value: string][] {
  const { sets, rarities, classes, quality, percent, cards } = s.goal;
  const list = (parts: string[]) => (parts.length === 0 ? EMPTY_LIST : parts.join(','));
  const inOrder = (all: string[], chosen: string[]) => list(all.filter((name) => chosen.includes(name)));
  const flag = (isOn: boolean) => (isOn ? '1' : '0');
  return [
    ['v', s.version],
    ['sets', typeof sets === 'string' ? sets : inOrder(data.sets.map(({ id }) => id), sets)],
    ['cards', list(cardGroups(cards))],
    ['rar', inOrder(RARITIES, rarities)],
    ['cls', classes === 'all' ? classes : inOrder(classesOf(data), classes)],
    ['q', quality],
    ['p', String(percent)],
    ['packs', mainPackText(s)],
    ['extra', list(extraPacksInOrder(data, s.extraPacks).map(({ id, count }) => `${id}:${count}`))],
    ['dust', s.dust],
    ['adv', flag(s.buyAdventures)],
    ['mini', flag(s.buyMiniSets)],
    ['core', flag(s.countCore)],
    ['cur', inOrder(currenciesOf(data), s.currencies)],
    ['c', String(confidence)],
  ];
}

/**
 * Takes a link with or without `#`. `ignored` has the names of the fields that could not be read, or not in full. Some
 * of them come from the link itself, so they can be any text of any length.
 *
 * A set, class or pack stays in the settings even if it did not exist on the day of the version.
 */
export function fromLink(
  data: Data, hash: string,
): { settings: Settings; confidence: number; ignored: string[] } {
  const ignored = new Set<string>();
  const fields = new Map<string, string>();
  // This class reads broken escapes too, where `decodeURIComponent` throws.
  for (const [name, value] of new URLSearchParams(hash.replace(/^#/, ''))) {
    if (fields.has(name)) ignored.add(name);
    else fields.set(name, value);
  }

  /** `parse` gives null if it can read nothing, and calls `skip` if it leaves something out. */
  const read = <T>(name: string, usual: T, parse: (text: string, skip: () => void) => T | null): T => {
    const text = fields.get(name);
    if (text === undefined) return usual;
    fields.delete(name);
    const value = parse(text, () => ignored.add(name));
    if (value === null) ignored.add(name);
    return value ?? usual;
  };

  const usual = defaultSettings(data);
  const settings: Settings = {
    version: read('v', usual.version, oneOf(data.versions.map(({ id }) => id))),
    goal: {
      sets: read('sets', usual.goal.sets, (text, skip) =>
        oneOf(['all', 'standard'])(text) ?? listOf(data.sets.map(({ id }) => id))(text, skip)),
      rarities: read('rar', usual.goal.rarities, listOf(RARITIES)),
      classes: read('cls', usual.goal.classes, (text, skip) => oneOf(['all'])(text) ?? listOf(classesOf(data))(text, skip)),
      quality: read('q', usual.goal.quality, oneOf(QUALITIES)),
      percent: read('p', usual.goal.percent, (text) => wholeNumber(text, 1, 100)),
      cards: read('cards', usual.goal.cards, (text, skip) => singleCards(data, text, skip)),
    },
    ...read<MainPack>('packs', { mainPack: usual.mainPack, packClass: usual.packClass }, (text, skip) =>
      mainPack(data, text, skip)),
    extraPacks: read('extra', usual.extraPacks, (text, skip) => extraPacks(data, text, skip)),
    dust: read('dust', usual.dust, oneOf(DUST_MODES)),
    buyAdventures: read('adv', usual.buyAdventures, flag),
    buyMiniSets: read('mini', usual.buyMiniSets, flag),
    countCore: read('core', usual.countCore, flag),
    collection: null,
    currencies: read('cur', usual.currencies, listOf(currenciesOf(data))),
  };
  const confidence = read('c', DEFAULT_CONFIDENCE, (text) => wholeNumber(text, LEAST_CONFIDENCE, MOST_CONFIDENCE));

  // The fields that are left have names that nobody knows.
  for (const name of fields.keys()) ignored.add(name);
  return { settings, confidence, ignored: [...ignored] };
}

function oneOf<Value extends string>(values: Value[]): (text: string) => Value | null {
  return (text) => values.find((value) => value === text) ?? null;
}

/** The parts in the order of `all`. */
function listOf<Value extends string>(all: Value[]): (text: string, skip: () => void) => Value[] | null {
  return (text, skip) => {
    if (text === EMPTY_LIST) return [];
    const parts = new Set(text.split(','));
    const known = all.filter((value) => parts.has(value));
    if (known.length < parts.size) skip();
    return known.length > 0 ? known : null;
  };
}

function wholeNumber(text: string, least: number, most: number): number | null {
  const number = /^\d+$/.test(text) ? Number(text) : NaN;
  return number >= least && number <= most ? number : null;
}

function flag(text: string): boolean | null {
  return text === '1' ? true : text === '0' ? false : null;
}

function mainPackText({ mainPack, packClass }: MainPack): string {
  return mainPack === 'class' && packClass !== null ? `${mainPack}:${packClass}` : mainPack;
}

function mainPack(data: Data, text: string, skip: () => void): MainPack | null {
  const [type, ofClass] = text.split(':', 2);
  const mainPack = oneOf(packTypesOf(data))(type);
  if (mainPack === null) return null;
  const isKnown = data.packs.some((pack) => pack.type === 'class' && mainPack === 'class' && pack.class === ofClass);
  const chosen = { mainPack, packClass: isKnown ? ofClass : null };
  if (mainPackText(chosen) !== text) skip();
  return chosen;
}

function extraPacks(data: Data, text: string, skip: () => void): Settings['extraPacks'] | null {
  if (text === EMPTY_LIST) return [];
  const known = new Set(data.packs.map(({ id }) => id));
  const counts = new Map<string, number>();
  for (const part of text.split(',')) {
    const [id, number = '', ...rest] = part.split(':');
    // A pack that comes twice counts twice, as for the engine.
    const before = counts.get(id) ?? 0;
    const count = wholeNumber(number, 1, MOST_EXTRA_PACKS - before);
    if (!known.has(id) || count === null || rest.length > 0) skip();
    else counts.set(id, before + count);
  }
  return counts.size > 0 ? extraPacksInOrder(data, [...counts].map(([id, count]) => ({ id, count }))) : null;
}

/** The most copies first, and the cards by their numbers. */
function cardGroups(cards: Settings['goal']['cards']): string[] {
  // The keys of an object that look like numbers are always in order.
  const ids = Object.keys(cards).map(Number);
  return [2, 1, -1, 0].map((copies) => ({ copies, group: ids.filter((id) => cards[id] === copies) }))
    .filter(({ group }) => group.length > 0)
    .map(({ copies, group }) => `${copies}:${group.join('.')}`);
}

function singleCards(data: Data, text: string, skip: () => void): Settings['goal']['cards'] | null {
  if (text === EMPTY_LIST) return {};
  const most = new Map(data.cards.map((card) => [card.id, playset(card)]));
  const cards = new Map<number, number>();
  for (const part of text.split(',')) {
    const [number, ids = '', ...rest] = part.split(':');
    const copies = number === '-1' ? -1 : wholeNumber(number, 0, 2);
    if (copies === null || rest.length > 0) {
      skip();
      continue;
    }
    for (const id of ids.split('.')) {
      const card = wholeNumber(id, 1, 1e9) ?? 0;
      // Of a legendary card there is no copy fewer than one.
      if (!most.has(card) || cards.has(card) || Math.abs(copies) > most.get(card)! || (copies < 0 && most.get(card) === 1)) skip();
      else cards.set(card, copies);
    }
  }
  return cards.size > 0 ? Object.fromEntries(cards) : null;
}

/** Each pack once, in the order of the data. */
function extraPacksInOrder(data: Data, extraPacks: Settings['extraPacks']): Settings['extraPacks'] {
  const counts = new Map<string, number>();
  for (const { id, count } of extraPacks) counts.set(id, (counts.get(id) ?? 0) + count);
  return data.packs.map(({ id }) => ({ id, count: counts.get(id) ?? 0 })).filter(({ count }) => count > 0);
}
