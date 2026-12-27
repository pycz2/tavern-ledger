// What the forms offer for a version.

import { goalCards, type Settings } from './buildRequest.ts';
import {
  cardsAt, classesOf, coreCopiesAt, currenciesOf, firstRotation, isCurrencyUsed, isOnSale, momentOf, packsAt, packsToBuy,
  packTypesOf, RARITIES,
} from './data.ts';
import type { Data, Pack, PackType, SetInfo } from './types.ts';

type When = 'then' | 'now';

/**
 * The player sees two answers for a version: with the rules and prices of its day (`then`) and with the current
 * ones (`now`). The goal has the same cards in both. Everything stands in the order of the data.
 */
export interface Availability {
  /** Sets with cards that can be in a goal. */
  sets: SetInfo[];
  /** Classes with such cards, `NEUTRAL` too. */
  classes: string[];
  /** What the player could choose to buy on the day of the version. The other types can still be right for `now`. */
  packTypes: PackType[];
  /** What the player could open on the day of the version. The other packs can still be right for `now`. */
  extraPacks: Pack[];
  /** What the shop took for anything at all, then or now. */
  currencies: string[];
  /** Whether the game had the format Standard already. */
  hasStandard: boolean;
  /** Whether a goal of signature copies has any cards. */
  hasSignatures: boolean;
  /** Whether Core has free copies of cards that can be in a goal, then or now. */
  hasCore: boolean;
  /** Whether the shop sells an adventure with cards that can be in a goal, then or now. */
  hasAdventures: boolean;
  /** The same about mini-sets, and about Path of Arthas, which the shop sold like one. */
  hasMiniSets: boolean;
}

/** All cards that can be in a goal. */
export const WHOLE_GOAL: Settings['goal'] = { sets: 'all', rarities: RARITIES, classes: 'all', quality: 'any', percent: 100, cards: {} };

export function availabilityAt(data: Data, version: string): Availability {
  const then = momentOf(data, version, 'then');
  const now = momentOf(data, version, 'now');
  if (!then || !now) throw new RangeError(`no version ${version}`);
  const moments = [then, now];

  const goal = goalCards(data, WHOLE_GOAL, then);
  const cards = cardsAt(data, then.version).filter(({ id }) => goal.has(id));
  const inSets = new Set(cards.map(({ set }) => set));
  const inClasses = new Set(cards.flatMap(({ classes }) => classes));
  const isOnSaleWhole = (set: string, what: 'adventure' | 'mini-set') =>
    moments.some(({ date }) => isOnSale(data, { set, what }, date));

  const sets = data.sets.filter(({ id }) => inSets.has(id));
  return {
    sets,
    classes: classesOf(data).filter((name) => inClasses.has(name)),
    packTypes: packTypesOf(data).filter((type) => packsToBuy(data, type, then.date).length > 0),
    extraPacks: packsAt(data, then.date),
    currencies: currenciesOf(data).filter((currency) => moments.some(({ date }) => isCurrencyUsed(data, currency, date))),
    hasStandard: then.date >= firstRotation(data),
    hasSignatures: goalCards(data, { ...WHOLE_GOAL, quality: 'signature' }, then).size > 0,
    hasCore: moments.some((moment) => {
      const copies = coreCopiesAt(data, moment.version);
      return cards.some(({ id }) => copies.has(id));
    }),
    hasAdventures: sets.some(({ id }) => isOnSaleWhole(id, 'adventure')),
    // The shop can sell a mini-set today that did not exist in the version. Then its cards are not in the goal.
    hasMiniSets: sets.some(({ id, miniSetReleased }) =>
      (miniSetReleased === null || miniSetReleased <= then.date) && isOnSaleWhole(id, 'mini-set')),
  };
}

/** Packs of the settings that the player could not have on the day. `main` says why the packs to buy are not there. */
export interface PacksNotThere {
  /** `Pack.id` of added packs. */
  extra: string[];
  main: 'not-sold' | 'not-there' | null;
}

export function packsNotThere(data: Data, { version, mainPack, packClass, extraPacks }: Settings, when: When): PacksNotThere {
  const { date } = momentOf(data, version, when)!;
  const there = packsAt(data, date);
  const isMain = (pack: Pack) => pack.type === mainPack
    && (mainPack !== 'class' || packClass === null || pack.class === packClass);
  const reason = there.some(isMain) ? 'not-sold' : 'not-there';
  return {
    extra: extraPacks.map(({ id }) => id).filter((id) => !there.some((pack) => pack.id === id)),
    main: packsToBuy(data, mainPack, date).some(isMain) ? null : reason,
  };
}
