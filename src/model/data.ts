// Questions about the game data. The website uses this file too, so it reads no files.

import type { CardSpan, Data, Pack, Price, PriceItem, RuleSet, SetInfo } from './types.ts';

/** A list of cards and a day for all other questions. */
export interface Moment {
  /** Position in `data.versions`. */
  version: number;
  /** YYYY-MM-DD. */
  date: string;
}

/** Later than every day in the data, so that only records without an end last until then. */
const NO_END = '9999-12-31';

/**
 * The first day of a version (`then`), or today (`now`): the newest version, the current rules and what is
 * still on sale. Null if there is no such version.
 */
export function momentOf(data: Pick<Data, 'versions'>, version: string, when: 'then' | 'now'): Moment | null {
  const position = data.versions.findIndex(({ id }) => id === version);
  if (position < 0) return null;
  return when === 'then'
    ? { version: position, date: data.versions[position].date }
    : { version: data.versions.length - 1, date: NO_END };
}

/** True if the cards of a set were legal in Standard on a day. */
export function isInStandard({ released, standardUntil }: SetInfo, date: string): boolean {
  return released <= date && (standardUntil === null || date < standardUntil);
}

/** Cards that the player could see in a version. `version` is a position in `data.versions`. */
export function cardsAt(data: Pick<Data, 'cards'>, version: number): CardSpan[] {
  return data.cards.filter((card) => isThere(card, version));
}

/** Numbers of the original cards that every player could replace by a free Core copy in a version. */
export function coreCopiesAt(data: Pick<Data, 'core'>, version: number): Set<number> {
  return new Set(data.core.filter((copy) => isThere(copy, version)).map((copy) => copy.id));
}

/** The rules and the odds on a day, YYYY-MM-DD. */
export function rulesAt(data: Pick<Data, 'rules'>, date: string): RuleSet {
  const rules = data.rules.findLast(({ from }) => from <= date);
  if (!rules) throw new RangeError(`no rules on ${date}`);
  return rules;
}

/** Packs that a player could open on a day. Many of them were not on sale, see `isSold`. */
export function packsAt(data: Pick<Data, 'packs'>, date: string): Pack[] {
  return data.packs.filter((pack) => includes(pack, date));
}

/**
 * True if the shop sold the pack on its own on a day, in any currency or in the given one. The price
 * can still be missing: golden packs, for example, had none in gold before April 2023.
 */
export function isSold(pack: Pick<Pack, 'sold'>, date: string, currency?: string): boolean {
  const ofTheGame = currency === 'gold' || currency === 'runestones';
  return pack.sold.some((sale) => includes(sale, date) && !(sale.realMoneyOnly && ofTheGame));
}

/**
 * What an item cost on a day. Null if it was not on sale in this currency. If it was, but the price
 * is not known, `bundles` is null.
 *
 * The price of a pack type does not say that every pack of the type was on sale, see `isSold`.
 */
export function priceAt(data: Pick<Data, 'prices'>, item: PriceItem, currency: string, date: string): Price | null {
  return data.prices.find((price) =>
    price.currency === currency && isSame(price.item, item) && includes(price, date)) ?? null;
}

/** True if an item was on sale on a day in any currency, even if the price is not known. */
export function isOnSale(data: Pick<Data, 'prices'>, item: PriceItem, date: string): boolean {
  return data.prices.some((price) => isSame(price.item, item) && includes(price, date));
}

function isSame(a: PriceItem, b: PriceItem): boolean {
  if ('packType' in a) return 'packType' in b && a.packType === b.packType;
  return 'set' in b && a.set === b.set && a.what === b.what;
}

/** True if the day is in a range of days. The last day belongs to the range. */
function includes({ from, to }: { from: string; to: string | null }, date: string): boolean {
  return from <= date && (to === null || date <= to);
}

function isThere({ from, to }: { from: number; to: number | null }, version: number): boolean {
  return from <= version && (to === null || version <= to);
}
