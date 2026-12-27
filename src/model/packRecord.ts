// What the player recorded about opened packs: the cards go to the collection, and the pity timers move on. The packs
// are those of today, because nobody can open any others.

import { type Collection, type PackRecord, setsOf, timerKey } from './buildRequest.ts';
import { withCount } from './collection.ts';
import { cardsAt, type Moment, momentOf, packsAt, rulesAt } from './data.ts';
import type { Waited } from './engine.ts';
import type { CardSpan, Data, EngineDrop, Pack, Quality } from './types.ts';

/** One card from a pack. */
export interface Drawn {
  id: number;
  quality: Quality;
}

export function today(data: Data): Moment {
  return momentOf(data, data.versions.at(-1)!.id, 'now')!;
}

/** So many cards a player can write down for one pack. Nobody knows how many a Catch-Up pack has before it is open. */
export function mostCards({ type }: Pack): number {
  return type === 'catch-up' ? 50 : 5;
}

/** The cards that a pack of today can have. */
export function cardsOfPack(data: Data, pack: Pack): CardSpan[] {
  const { version, date } = today(data);
  const sets = new Set(setsOf(data, pack, date));
  // Caverns of Time packs have signature copies of cards from other sets.
  const guests = new Set(Array.isArray(pack.sets)
    ? data.signature.filter(({ packSet }) => packSet !== undefined && sets.has(packSet)).map(({ id }) => id) : []);
  return cardsAt(data, version).filter((card) =>
    ((sets.has(card.set) && !card.noPack) || guests.has(card.id)) && (pack.class === null || card.classes.includes(pack.class))
    && qualitiesIn(data, pack, card).length > 0);
}

/** Which copies of a card a pack of today can have. */
export function qualitiesIn(data: Data, pack: Pack, { id, gift, noPack }: CardSpan): Quality[] {
  const { date } = today(data);
  const signature = data.signature.find((card) => card.id === id && card.from <= date);
  const isGuest = noPack || (signature?.packSet !== undefined && Array.isArray(pack.sets) && pack.sets.includes(signature.packSet));
  const isPlain = pack.drops === 'normal' || pack.drops === 'catch-up';
  return [
    ...(isPlain && !isGuest && gift !== 'normal' && gift !== 'both' ? ['normal' as const] : []),
    ...(pack.drops !== 'catch-up' && !isGuest && gift !== 'golden' && gift !== 'both' ? ['golden' as const] : []),
    ...(pack.drops !== 'catch-up' && signature ? ['signature' as const] : []),
  ];
}

function dropsOf(data: Data, pack: Pack): EngineDrop[] {
  return rulesAt(data, today(data).date).drops[pack.drops]?.drops ?? [];
}

/** The legendary cards of a pack: the usual ones first. */
function legendaryRows(data: Data, pack: Pack): EngineDrop[] {
  return dropsOf(data, pack).filter(({ rarity }) => rarity === 'legendary').sort((a, b) => b.average - a.average);
}

/** The pack, counted from now, that has a legendary card in any case. Null if the limits of the pack count cards. */
export function packsToLegendary(data: Data, collection: Collection | null, pack: Pack): number | null {
  if (pack.type === 'catch-up') return null;
  const record = collection?.packs?.[pack.id] ?? { isNew: isNew(data, collection, pack), waited: {} };
  return Math.min(...legendaryRows(data, pack).map((row) => {
    const limit = record.isNew && row.firstWithin !== null ? row.firstWithin : row.maxGap;
    return Math.max(limit - (record.waited[timerKey(row)]?.count ?? 0), 1);
  }));
}

/** Whether such a pack still has to give the legendary card of the first ten. */
function isNew(data: Data, collection: Collection | null, pack: Pack): boolean {
  const record = collection?.packs?.[pack.id];
  if (record) return record.isNew;
  const sets = new Set(setsOf(data, pack, today(data).date));
  // The same question as `isOpened` in `buildRequest.ts`: did a card come from such a pack?
  return !cardsAt(data, today(data).version).some(({ id, set, classes, noPack, gift }) => {
    if (!sets.has(set) || noPack || (pack.class !== null && !classes.includes(pack.class))) return false;
    const [normal, golden, diamond, signature] = collection?.cards[id] ?? [0, 0, 0, 0];
    const bought = (gift === 'normal' || gift === 'both' ? 0 : normal) + (gift === 'golden' || gift === 'both' ? 0 : golden);
    return bought + diamond + signature > 0;
  });
}

/** The collection after one more pack. `drawn` can leave out cards that the player does not care about. */
export function withPack(data: Data, collection: Collection, pack: Pack, drawn: Drawn[]): Collection {
  const packs = { ...collection.packs };
  // The new cards would look as if the player had opened the other packs with them. These still have their first ten.
  const sets = new Set(cardsAt(data, today(data).version).filter(({ id }) => drawn.some((card) => card.id === id)).map(({ set }) => set));
  for (const other of packsAt(data, today(data).date)) {
    if (packs[other.id] || other === pack || !setsOf(data, other, today(data).date).some((set) => sets.has(set))) continue;
    if (isNew(data, collection, other)) packs[other.id] = { isNew: true, waited: {} };
  }
  packs[pack.id] = nextRecord(data, collection, pack, drawn);
  return drawn.reduce<Collection>((next, { id, quality }) => {
    const kind = { normal: 0, golden: 1, signature: 3 }[quality];
    return withCount(next, id, quality, (next.cards[id]?.[kind] ?? 0) + 1);
  }, { ...collection, packs });
}

function nextRecord(data: Data, collection: Collection, pack: Pack, drawn: Drawn[]): PackRecord {
  const rarities = new Map(cardsOfPack(data, pack).map(({ id, rarity }) => [id, rarity]));
  const before = collection.packs?.[pack.id] ?? { isNew: isNew(data, collection, pack), waited: {} };
  // In a Catch-Up pack every card counts, and nobody knows which one came last.
  const isCatchUp = pack.type === 'catch-up';
  const step = isCatchUp ? drawn.length : 1;
  let isStillNew = before.isNew;
  const waited = dropsOf(data, pack).map((drop): [string, Waited] => {
    const key = timerKey(drop);
    const isHere = drawn.some(({ id, quality }) => quality === drop.quality && rarities.get(id) === drop.rarity);
    if (isHere) {
      if (drop.firstWithin !== null) isStillNew = false;
      return [key, { count: 0, isExact: !isCatchUp }];
    }
    const { count, isExact } = before.waited[key] ?? { count: 0, isExact: before.isNew };
    const limit = before.isNew && drop.firstWithin !== null ? drop.firstWithin : drop.maxGap;
    // The pack at the limit always has the card. If nobody recorded it, nobody knows how long ago it came.
    if (count + step >= limit) {
      if (drop.firstWithin !== null) isStillNew = false;
      return [key, { count: 0, isExact: false }];
    }
    return [key, { count: count + step, isExact }];
  });
  return { isNew: isStillNew, waited: Object.fromEntries(waited) };
}

/**
 * How many packs without a legendary card have gone by, null if nobody knows, and the most that there can be. Null for
 * the packs whose limits count cards.
 */
export function sinceLegendary(data: Data, collection: Collection | null, pack: Pack): { count: number | null; most: number } | null {
  if (pack.type === 'catch-up') return null;
  const [row] = legendaryRows(data, pack);
  const { count, isExact } = collection?.packs?.[pack.id]?.waited[timerKey(row)] ?? { count: 0, isExact: false };
  return { count: isExact ? count : null, most: row.maxGap - 1 };
}

/** The collection of a player who knows how many packs have gone by since the last legendary card. */
export function withLegendaryTimer(data: Data, collection: Collection, pack: Pack, count: number): Collection {
  const { waited } = collection.packs?.[pack.id] ?? { waited: {} };
  // The last one was most likely a usual one. The others came even earlier.
  const timers = legendaryRows(data, pack).map((row, i): [string, Waited] =>
    [timerKey(row), { count: Math.min(count, row.maxGap - 1), isExact: i === 0 }]);
  const record: PackRecord = { isNew: false, waited: { ...waited, ...Object.fromEntries(timers) } };
  return { ...collection, packs: { ...collection.packs, [pack.id]: record } };
}
