// How the answer came about: the numbers behind the explanation on the page.

import { type Built, countedCopies, playset } from './buildRequest.ts';
import { RARITIES } from './data.ts';
import type { Batch, Bundle, Journal, PackContent } from './engine.ts';
import { quantile, sortedPacks } from './summary.ts';
import type { Data, Quality, Rarity, RuleSet } from './types.ts';

/** Dust from a normal and a golden copy. A signature one gives as much as a golden one. As in `collection.rs`. */
export const DUST: Record<Rarity, [normal: number, golden: number]> = {
  common: [5, 50], rare: [20, 100], epic: [100, 400], legendary: [400, 1600],
};
/** What it costs to craft a normal and a golden copy. */
export const CRAFT: Record<Rarity, [normal: number, golden: number]> = {
  common: [40, 400], rare: [100, 800], epic: [400, 1600], legendary: [1600, 3200],
};

/**
 * The seed of a trial that needs a median number of packs: half of the trials need no more. Trial `i` of a series has
 * the seed `firstSeed + i`, and `batches` have the trials in their order.
 */
export function typicalSeed(batches: Batch[], firstSeed: bigint): bigint {
  const median = quantile(sortedPacks(batches), 0.5);
  let before = 0;
  for (const { packs } of batches) {
    const position = packs.indexOf(median);
    if (position >= 0) return BigInt.asUintN(64, firstSeed + BigInt(before + position));
    before += packs.length;
  }
  throw new RangeError('no trial has the median');
}

/** The lists go from common to legendary. All numbers but `cards` are copies. */
export interface GoalTable {
  cards: number;
  copies: number;
  /** What the player has before all purchases, no more of a card than the goal needs. */
  owned: number;
  /** What the whole sets add to that. */
  fromSets: number;
  /** What is left. `owned`, `fromSets` and these add up to `copies`. */
  toFind: number[];
  /** How many of `toFind` are enough for the percent of the goal. */
  enough: number;
}

export function goalTable({ request, boughtCopies }: Built): GoalTable {
  const { cards, goal, dust, rules } = request;
  const table: GoalTable = { cards: 0, copies: 0, owned: 0, fromSets: 0, toFind: RARITIES.map(() => 0), enough: 0 };
  cards.forEach((card, i) => {
    if (!card.inGoal) return;
    const most = playset(card);
    const counted = (bought: number) => {
      const [normal, golden, signature] = card.owned;
      const owned: typeof card.owned = [normal - bought, golden, signature];
      return Math.min(countedCopies({ owned, locked: card.locked }, goal.quality, dust, rules), most);
    };
    const [before, after] = [counted(boughtCopies[i]), counted(0)];
    table.cards += 1;
    table.copies += most;
    table.owned += before;
    table.fromSets += after - before;
    table.toFind[RARITIES.indexOf(card.rarity)] += most - after;
  });
  // The engine rounds in the same way.
  const needed = Math.max(1, Math.ceil(table.copies * goal.percent / 100));
  table.enough = Math.max(needed - table.owned - table.fromSets, 0);
  return table;
}

export interface Odds {
  rarity: Rarity;
  quality: Quality;
  /** Such cards per pack in the long run, or per card of a Catch-Up pack. */
  average: number;
  /** The pack, counted from the last such card, that always has one. Null if there is no such limit. */
  limit: number | null;
}

export interface OddsTable {
  /** Which table of the rules it is. */
  drops: keyof RuleSet['drops'];
  /** From the most valuable card to the simplest one. */
  rows: Odds[];
}

/** The odds of the packs of a request. The packs that the player buys come first. */
export function oddsOf(data: Pick<Data, 'packs'>, { request, packIds }: Built): OddsTable[] {
  const tables = new Map<OddsTable['drops'], PackContent>();
  const byPurchase = request.packs.map((pack, i) => ({ ...pack, id: packIds[i] }))
    .sort((a, b) => Number(b.forSale) - Number(a.forSale));
  for (const { id, content } of byPurchase) {
    const { drops } = data.packs.find((pack) => pack.id === id)!;
    const known = tables.get(drops);
    // Not every set has signature cards. Those that do show all rows.
    if (!known || known.drops.length < content.drops.length) tables.set(drops, content);
  }
  return [...tables].map(([drops, content]) => ({ drops, rows: rowsOf(content) }));
}

/** The rows of the rules, then the rare and common cards that fill the rest of the pack, as `averages` in the engine. */
function rowsOf(content: PackContent): Odds[] {
  const { drops, rareShare } = content;
  const rows = drops.map(({ rarity, quality, average, maxGap }): Odds => ({ rarity, quality, average, limit: maxGap }));
  const taken = drops.reduce((sum, { average }) => sum + average, 0);
  if (content.kind === 'catch-up') {
    // A fifth of the cards is rare or better. In a small pack this turns some common cards into rare ones.
    const common = (1 - taken) * (1 - rareShare);
    const replaced = common ** 5 / 5;
    return [
      ...rows,
      { rarity: 'rare', quality: 'normal', average: (1 - taken) * rareShare + replaced, limit: null },
      { rarity: 'common', quality: 'normal', average: common - replaced, limit: null },
    ];
  }
  const onlyCommons = drops.filter(({ rarity }) => rarity !== 'common')
    .reduce((chance, { average }) => chance * (1 - average), 1);
  const PACK_SIZE = 5;
  const left = PACK_SIZE - taken - onlyCommons;
  const quality = content.filler;
  return [
    ...rows,
    { rarity: 'rare', quality, average: onlyCommons + left * rareShare, limit: null },
    { rarity: 'common', quality, average: left * (1 - rareShare), limit: null },
  ];
}

/** The number `a` of the curve in `pity.rs`: with it the long-run average is `average`. */
export function pityStart(average: number, limit: number): number {
  let [low, high] = [0, 1];
  for (let step = 0; step < 100; step++) {
    const middle = (low + high) / 2;
    if (averageFor(middle, limit) < average) low = middle;
    else high = middle;
  }
  return high;
}

/** The chance of a card on each pack after the last one, from 1 to `limit`. */
export function pityCurve(average: number, limit: number): number[] {
  const start = pityStart(average, limit);
  return Array.from({ length: limit }, (_, i) => chance(start, i + 1, limit));
}

function chance(start: number, pack: number, limit: number): number {
  return start + (1 - start) / (limit + 1 - pack);
}

function averageFor(start: number, limit: number): number {
  let [survival, packs] = [1, 0];
  for (let pack = 1; pack <= limit; pack++) {
    packs += survival;
    survival *= 1 - chance(start, pack, limit);
  }
  return 1 / packs;
}

/** How the course of a trial slows down: what the first half of the packs gave and what the rest did. */
export function halvesOf({ course }: Journal): { packs: number; copies: number }[] {
  const [[, atStart], [last, atEnd]] = [course[0], course.at(-1)!];
  const [middle, atMiddle] = course.findLast(([packs]) => packs <= last / 2)!;
  return [
    { packs: middle, copies: atStart - atMiddle },
    { packs: last - middle, copies: atMiddle - atEnd },
  ];
}


/**
 * The bundles for the packs of a trial in one currency, all that the shop sells, from the largest one. Every kind of
 * packs to buy has the same bundles. Null if some pack has no price. Without a journal `times` is not known yet.
 */
export function bundleCounts({ request, unpricedPacks }: Built, currency: number, name: string, journal: Journal | null):
(Bundle & { times: number | null })[] | null {
  if (unpricedPacks[name] !== null) return null;
  const { bundles: lists } = request.prices[currency];
  const offers = lists.find((bundles) => bundles !== null) ?? [];
  return offers.map((bundle, i) => ({
    ...bundle,
    times: journal && journal.bundles[currency].reduce((sum, times) => sum + (times?.[i] ?? 0), 0),
  })).sort((a, b) => b.packs - a.packs);
}
