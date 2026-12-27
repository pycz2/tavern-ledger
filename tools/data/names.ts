// Takes the names of sets, classes and cards from the files of the game, for `data/names/`.

import type { CardCodes, CardNames, GameNames } from '../../src/model/names.ts';
import { fetchCardNames, type RawCard } from './fetch.ts';

/**
 * The strings of the game use their own codes for the sets. These are the codes of our `SetInfo.id`.
 * A new set needs no line here if its cards have the same code, see `cardCodes`.
 */
const SET_CODES: Record<string, string> = {
  ALTERAC_VALLEY: 'AV',
  BATTLE_OF_THE_BANDS: 'ETC',
  BE: 'BE',
  BLACK_TEMPLE: 'BT',
  BOOMSDAY: 'BOOMSDAY',
  BRM: 'BRM',
  CATACLYSM: 'CATA',
  DALARAN: 'DALARAN',
  DARKMOON_FAIRE: 'DMF',
  DEMON_HUNTER_INITIATE: 'DHI',
  DRAGONS: 'DRG',
  EMERALD_DREAM: 'EDR',
  ESCAPEFROM_VIOLET_HOLD: 'JAIL',
  EVENT: 'EVE',
  EXPERT1: 'EXPERT1',
  GANGS: 'GANGS',
  GILNEAS: 'GILNEAS',
  GVG: 'GVG',
  HOF: 'HOF',
  ICECROWN: 'ICECROWN',
  ISLAND_VACATION: 'VAC',
  KARA: 'KARA',
  LEGACY: 'LEGACY',
  LOE: 'LOE',
  LOOTAPALOOZA: 'LOOTAPALOOZA',
  NAXX: 'NAXX',
  OG: 'OG',
  PATH_OF_ARTHAS: 'PA',
  PROMO: 'PROMO',
  RETURN_OF_THE_LICH_KING: 'RLK',
  REVENDRETH: 'REV',
  SCHOLOMANCE: 'SCH',
  SPACE: 'GDB',
  STORMWIND: 'SW',
  TGT: 'TGT',
  THE_BARRENS: 'BAR',
  THE_LOST_CITY: 'TLC',
  THE_SUNKEN_CITY: 'TSC',
  TIME_TRAVEL: 'TIME',
  TITANS: 'TTN',
  TROLL: 'TROLL',
  ULDUM: 'ULDUM',
  UNGORO: 'UNGORO',
  WHIZBANGS_WORKSHOP: 'TOY',
  WILD_WEST: 'WST',
  WONDERS: 'WON',
  YEAR_OF_THE_DRAGON: 'YOD',
};

/** Sets that have no name of their own in the game, with the string that says the same. */
const OTHER_KEYS: Record<string, string> = {
  REWARD: 'GLOBAL_PROGRESSION_RANKED_REWARDS_TOOLTIP_TITLE',
};

/** Some strings have tags, the mark [x] or line breaks, which the game writes as `\n` too. */
export function cleanName(text: string): string {
  return text.replace(/<[^>]*>|\[x\]/g, '').replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The code in the text ids of most cards of each set: BE for BE_001. In new sets the strings use the same one. */
export function cardCodes(cards: RawCard[]): Record<string, string> {
  const codes: Record<string, string> = {};
  for (const [set, ofSet] of Map.groupBy(cards, (card) => card.set ?? '')) {
    const byCode = [...Map.groupBy(ofSet, ({ code }) => code.split('_')[0])];
    codes[set] = byCode.reduce((most, next) => (next[1].length > most[1].length ? next : most))[0];
  }
  return codes;
}

/** The text id of each card of `ids`, for its picture. `history` is as in `cardNames`, and the newest build is right. */
export function textIds(ids: number[], history: RawCard[][]): CardCodes {
  const found = new Map(history.flat().map(({ id, code }) => [id, code]));
  return Object.fromEntries(ids.flatMap((id) => (found.has(id) ? [[id, found.get(id)!]] : [])));
}

/** What stands in for a name that the game does not have in a language yet, and who hears of it. */
export interface Fallback<Names> {
  english: Names;
  /** Gets what has no name of its own: a set, a class or the number of a card. */
  onUse(id: string): void;
}

/**
 * Throws if the game has no name for a set or a class. `codes` are the codes of the sets that are not in `SET_CODES`.
 */
export function gameNames(
  strings: Record<string, string>, sets: string[], classes: string[], codes: Record<string, string> = {},
  fallback?: Fallback<Record<string, string>>,
): GameNames {
  const find = (key: string) => cleanName(strings[key] ?? '');
  const required = (key: string, id: string) => {
    const name = find(key);
    if (name) return name;
    const english = cleanName(fallback?.english[key] ?? '');
    if (!english) throw new Error(`The game has no name for ${id}, looked for ${key}`);
    fallback!.onUse(id);
    return english;
  };
  return {
    sets: Object.fromEntries(sets.map((id) => {
      const key = OTHER_KEYS[id] ?? `GLOBAL_CARD_SET_${SET_CODES[id] ?? codes[id]}`;
      const name = required(key, id);
      return [id, { name, short: find(`${key}_SHORT`) || name }];
    })),
    classes: Object.fromEntries(classes.map((id) => [id, required(`GLOBAL_CLASS_${id}`, id)])),
  };
}

/**
 * Names of the cards `ids`, each from the last build that had it. `history` has the cards of each build of
 * `builds`, the oldest first. Some languages came to the game later than others, so they have no files of old builds.
 */
export async function cardNames(
  locale: string,
  ids: number[],
  builds: number[],
  history: RawCard[][],
  load = fetchCardNames,
  fallback?: Fallback<CardNames>,
): Promise<CardNames> {
  const names: CardNames = {};
  const missing = new Set(ids);
  const take = (found: Map<number, string>) => {
    for (const id of missing) {
      const name = cleanName(found.get(id) ?? '');
      if (!name) continue;
      names[id] = name;
      missing.delete(id);
    }
  };
  for (let index = history.length - 1; index >= 0 && missing.size > 0; index--) {
    if (history[index].some(({ id }) => id !== null && missing.has(id))) take(await load(locale, builds[index]));
  }
  for (const id of fallback ? missing : []) {
    if (!fallback!.english[id]) continue;
    names[id] = fallback!.english[id];
    fallback!.onUse(String(id));
    missing.delete(id);
  }
  if (missing.size > 0) throw new Error(`No ${locale} name for the cards ${[...missing].join(', ')}`);
  return names;
}
