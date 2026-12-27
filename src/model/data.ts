// Questions about the game data. The website uses this file too, so it reads no files.

import type { CardSpan, Data, Pack, Price, PriceItem, RuleSet } from './types.ts';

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
