// The collection of the player: the file of HSReplay, how full each set is, and quick changes of many cards.

import { type Collection, type PackRecord, playset } from './buildRequest.ts';
import { cardsAt, type Moment } from './data.ts';
import type { CardSpan, Data, Rarity } from './types.ts';

/** In the order of the numbers in `Collection.cards`. */
const KINDS = ['normal', 'golden', 'diamond', 'signature'] as const;
export type Kind = (typeof KINDS)[number];

type Counts = Collection['cards'][number];

/** The engine counts copies in one byte. More of them change nothing for a goal. */
const MOST_COPIES = 255;
export const MOST_DUST = 9_999_999;

export const NO_COLLECTION: Collection = { cards: {}, dust: 0 };

export function isEmpty(collection: Collection | null): boolean {
  const { dust, cards, packs = {} } = collection ?? NO_COLLECTION;
  return dust === 0 && Object.keys(cards).length === 0 && Object.keys(packs).length === 0;
}

/**
 * Reads what `https://hsreplay.net/api/v1/collection/` gives. `ignored` is the number of cards that make no sense, and
 * of the dust if it makes none. Old files have only normal and golden copies. A file of this site can have the pity
 * timers of the packs too, see `writeCollection`.
 */
export function readCollection(text: string): { collection: Collection; ignored: number } | 'not-a-collection' {
  const file = parse(text);
  if (!isObject(file) || !isObject(file.collection)) return 'not-a-collection';
  const cards: Collection['cards'] = {};
  let ignored = 0;
  for (const [id, copies] of Object.entries(file.collection)) {
    const isGood = /^[1-9]\d{0,8}$/.test(id) && Array.isArray(copies) && copies.length > 0
      && copies.every(isWhole);
    if (!isGood) ignored++;
    else setCounts(cards, Number(id), KINDS.map((_, i) => Math.min(copies[i] ?? 0, MOST_COPIES)) as Counts);
  }
  const { dust = 0 } = file;
  const isDust = isWhole(dust);
  const packs = readPacks(file[PACKS]);
  return {
    collection: { cards, dust: isDust ? Math.min(dust, MOST_DUST) : 0, ...(packs && { packs }) },
    ignored: ignored + (isDust ? 0 : 1),
  };
}

/** HSReplay knows nothing of this part of a file. */
const PACKS = 'openedPacks';
const MOST_WAITED = 1000;

/** What makes no sense here only makes the advice a little less exact, so nobody has to hear of it. */
function readPacks(packs: unknown): Record<string, PackRecord> | undefined {
  if (!isObject(packs)) return undefined;
  const records = Object.entries(packs).flatMap(([id, record]): [string, PackRecord][] => {
    if (!/^[a-z\d-]{1,60}$/.test(id) || !isObject(record) || !isObject(record.waited)) return [];
    const waited = Object.entries(record.waited).flatMap(([key, timer]) => {
      const isGood = /^[a-z]+-[a-z]+$/.test(key) && isObject(timer) && isWhole(timer.count);
      return isGood ? [[key, { count: Math.min(Number(timer.count), MOST_WAITED), isExact: timer.isExact === true }]] : [];
    });
    return [[id, { isNew: record.isNew === true, waited: Object.fromEntries(waited) }]];
  });
  return records.length > 0 ? Object.fromEntries(records) : undefined;
}

/** Where HSReplay keeps the collection of one account. The number stays text: it can be too long for a number. */
export type Address = { region: number; account: string };

/** Reads a link to the page of a collection or to its data, as players copy it, with other words around it too. */
export function collectionAddress(text: string): Address | null {
  const link = hsreplayLink(text);
  if (!link) return null;
  const { pathname, searchParams } = link;
  const [, region, account] = pathname.match(/^\/collection\/([^/]+)\/([^/]+)\/?$/)
    ?? (/^\/api\/v1\/collection\/?$/.test(pathname) ? ['', searchParams.get('region'), searchParams.get('account_lo')] : []);
  if (!region || !account || !/^[1-5]$/.test(region) || !/^[1-9]\d{0,19}$/.test(account)) return null;
  return { region: Number(region), account };
}

/** The first link to HSReplay in a text, without the language that can stand before the path. */
function hsreplayLink(text: string): { pathname: string; searchParams: URLSearchParams } | null {
  // A whole collection is no link.
  if (text.length > 2000) return null;
  // Not a part of another address. A quote, a bracket or a full stop after the link belongs to the text around it.
  const [, path] = text.match(/(?<![\w./@-])(?:https?:\/\/)?(?:www\.)?hsreplay\.net(\/[^\s"'<>()[\]«»“”„]*)/i) ?? [];
  if (path === undefined) return null;
  const { pathname, searchParams } = new URL(path.replace(/[.,;:!?]+$/, ''), 'https://hsreplay.net');
  return { pathname: pathname.replace(/^\/[a-z]{2}(-[a-z]{2,4})?(?=\/)/i, ''), searchParams };
}

export function pageAddress({ region, account }: Address): string {
  return `https://hsreplay.net/collection/${region}/${account}/`;
}

/** The page can only offer this link: HSReplay gives its data to no other site. */
export function dataAddress({ region, account }: Address): string {
  return `https://hsreplay.net/api/v1/collection/?region=${region}&account_lo=${account}&format=json`;
}

/**
 * What a player pasted, or what is in a file. `no-number` is the link that every player has for the own collection, and
 * `closed` is what HSReplay says in place of the data: a check of the browser, or that it does not show the collection.
 */
export function understand(text: string):
  | { kind: 'link'; address: Address }
  | { kind: 'collection'; collection: Collection; ignored: number }
  | { kind: 'no-number' | 'closed' | 'unreadable' } {
  const address = collectionAddress(text);
  if (address) return { kind: 'link', address };
  if (/^\/collection\/mine\/?$/.test(hsreplayLink(text)?.pathname ?? '')) return { kind: 'no-number' };
  // Some browsers put words of their own around the data.
  const inside = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  const file = readCollection(inside);
  if (file !== 'not-a-collection') return { kind: 'collection', ...file };
  const isClosed = /^\s*<(!doctype|html)|cloudflare|just a moment/i.test(text) || isObject(parse(text));
  return { kind: isClosed ? 'closed' : 'unreadable' };
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWhole(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0;
}

/** The same format, so other programs can read the file too. */
export function writeCollection({ cards, dust, packs }: Collection): string {
  return JSON.stringify({ collection: cards, dust, [PACKS]: packs });
}

/** The cards that the player can mark. What every player has for free in every kind says nothing. */
export function cardsToMark(data: Data, { version }: Moment): CardSpan[] {
  const free = new Set(data.sets.filter(({ kind }) => kind === 'free' || kind === 'reward').map(({ id }) => id));
  return cardsAt(data, version).filter(({ set, gift }) => !free.has(set) && gift !== 'both');
}

/** Whether a usual goal can ask for the card. The normal copies of a few cards are gifts. */
export function isCounted({ gift }: Pick<CardSpan, 'gift'>): boolean {
  return gift !== 'normal' && gift !== 'both';
}

/** Copies of every kind together. */
export function copiesOf({ cards }: Collection, id: number): number {
  return cards[id]?.reduce((sum, count) => sum + count, 0) ?? 0;
}

export interface Total {
  /** What counts for a goal: no more copies of a card than fit in a deck. */
  copies: number;
  most: number;
}

/** How full each set with cards for a goal is, in the order of the data. */
export function totals(data: Data, collection: Collection | null, moment: Moment): Map<string, Record<Rarity, Total>> {
  const cards = cardsToMark(data, moment).filter(isCounted);
  const inSets = new Set(cards.map(({ set }) => set));
  const bySet = new Map(data.sets.filter(({ id }) => inSets.has(id)).map(({ id }) => {
    const none = (): Total => ({ copies: 0, most: 0 });
    return [id, { common: none(), rare: none(), epic: none(), legendary: none() }];
  }));
  for (const card of cards) {
    const total = bySet.get(card.set)![card.rarity];
    total.copies += countedCopies(collection ?? NO_COLLECTION, card);
    total.most += playset(card);
  }
  return bySet;
}

function countedCopies(collection: Collection, card: Pick<CardSpan, 'id' | 'rarity'>): number {
  return Math.min(copiesOf(collection, card.id), playset(card));
}

/**
 * So many copies of the cards together, when the player does not know which ones. Only normal copies come and go: the
 * other ones are marked on purpose. New copies go to the cards that have the fewest, and are taken from the ones that
 * have the most, always in the same order. So 60 after 40 and 40 again is the same as 40 at once.
 */
export function withCopies(collection: Collection, cards: CardSpan[], copies: number): Collection {
  const order = cards.toSorted((a, b) => mixed(a.id) - mixed(b.id));
  const counted = new Map(order.map((card) => [card, countedCopies(collection, card)]));
  let missing = copies - [...counted.values()].reduce((sum, count) => sum + count, 0);
  if (missing === 0) return collection;
  const next = { ...collection.cards };
  const change = (card: CardSpan, normal: number) => {
    const [, ...others] = next[card.id] ?? [0, 0, 0, 0];
    setCounts(next, card.id, [normal, ...others]);
  };
  for (const level of [0, 1]) {
    for (const card of order) {
      if (missing <= 0) break;
      if (counted.get(card) !== level || playset(card) === level) continue;
      change(card, (next[card.id]?.[0] ?? 0) + 1);
      counted.set(card, level + 1);
      missing--;
    }
  }
  for (const level of [2, 1]) {
    for (const card of order.toReversed()) {
      if (missing >= 0) break;
      const [normal, ...others] = next[card.id] ?? [0, 0, 0, 0];
      const left = level - 1 - others.reduce((sum, count) => sum + count, 0);
      if (counted.get(card) !== level || normal === 0 || left < 0) continue;
      change(card, left);
      counted.set(card, level - 1);
      missing++;
    }
  }
  return { ...collection, cards: next };
}

/** The fewest copies that `withCopies` can leave: golden, diamond and signature ones stay. */
export function leastCopies({ cards }: Collection, ofCards: CardSpan[]): number {
  return ofCards.reduce((sum, card) => {
    const [, ...others] = cards[card.id] ?? [0, 0, 0, 0];
    return sum + Math.min(others.reduce((sum, count) => sum + count, 0), playset(card));
  }, 0);
}

/** The numbers of the cards go class by class. This order looks like chance, but never changes. */
function mixed(id: number): number {
  return Math.imul(id, 2654435761) >>> 0;
}

/** The collection with another number of copies of one kind. */
export function withCount(collection: Collection, id: number, kind: Kind, count: number): Collection {
  const cards = { ...collection.cards };
  const before = cards[id] ?? [0, 0, 0, 0];
  setCounts(cards, id, KINDS.map((name, i) => (name === kind ? count : before[i])) as Counts);
  return { ...collection, cards };
}

/** The collection without any copy of the cards. */
export function without(collection: Collection, cards: Pick<CardSpan, 'id'>[]): Collection {
  const next = { ...collection.cards };
  for (const { id } of cards) delete next[id];
  return { ...collection, cards: next };
}

/** A card without copies is not in the collection. */
function setCounts(cards: Collection['cards'], id: number, counts: Counts) {
  if (counts.some((count) => count > 0)) cards[id] = counts;
  else delete cards[id];
}
