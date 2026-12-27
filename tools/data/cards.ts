// Turns the card data of all builds into the history of each card.

import type { CardSpan, Copies, Rarity, SetInfo, Version } from '../../src/model/types.ts';
import { MINI_SET_CORRECTIONS, MISSING_IDS, NO_PACK_CORRECTIONS } from './corrections.ts';
import type { Patch, RawCard } from './fetch.ts';
import { type BuildChanges, type Change, versionOf, versionOn } from './timeline.ts';

/**
 * Sets with no card of a goal: free Core cards (see `core.ts`), copies for the Classic format and
 * hero skins. WILD_EVENT had free copies of 23 old cards from 8 October to 5 December 2019. They changed
 * nothing in the packs, and the originals are in the data.
 */
const LEFT_OUT = new Set(['CORE', 'CORE_HIDDEN', 'VANILLA', 'HERO_SKINS', 'WILD_EVENT']);

/** PLACEHOLDER_202204 is the former name of CORE_HIDDEN, so another set with such a name is no expansion either. */
export function isLeftOut(set: string): boolean {
  return LEFT_OUT.has(set) || set.startsWith('PLACEHOLDER_');
}

/** A card in one set, as the newest build with it says. */
export interface CardFacts {
  name: string;
  rarity: string | undefined;
  classes: string[];
  mini: boolean;
}

export interface History {
  builds: BuildChanges[];
  /** By `factsKey`. */
  facts: Map<string, CardFacts>;
}

export function factsKey(card: number, set: string | null): string {
  return `${card} ${set}`;
}

/** Compares each build with the one before. `cards` has the card data of each patch. */
export function readHistory(patches: Patch[], cards: RawCard[][]): History {
  const idOf = numbersOfCodes(cards);
  const facts = new Map<string, CardFacts>();
  const sets = cards.map((build) => {
    const setOf = new Map<number, string>();
    for (const card of build) {
      if (card.set === undefined || isLeftOut(card.set)) continue;
      const id = card.id ?? idOf(card.code);
      setOf.set(id, card.set);
      facts.set(factsKey(id, card.set), { name: card.name, rarity: card.rarity, classes: card.classes, mini: card.mini });
    }
    return setOf;
  });
  for (const { id, mini } of MINI_SET_CORRECTIONS) {
    for (const [key, card] of facts) if (key.startsWith(`${id} `)) card.mini = mini;
  }

  let before = new Map<number, string>();
  const builds = patches.map((patch, index): BuildChanges => {
    // The rarity FREE marks cards that every player owns and nobody can craft:
    // the Basic cards, in the set LEGACY since 2021. See https://hearthstone.wiki.gg/wiki/Crafting
    const now = new Map([...sets[index]].filter(([id, set]) => facts.get(factsKey(id, set))!.rarity !== 'FREE'));
    const added = [...now].filter(([id, set]) => before.get(id) !== set);
    const removed = [...before].filter(([id, set]) => now.get(id) !== set);
    before = now;
    return { ...patch, added: bySet(added), removed: bySet(removed) };
  });
  return { builds, facts };
}

/** Finds the dbfId of a text id: builds from before December 2016 have only text ids. */
function numbersOfCodes(cards: RawCard[][]): (code: string) => number {
  const numbers = new Map(MISSING_IDS.map(({ code, id }) => [code, id]));
  for (const build of cards) for (const { id, code } of build) if (id !== null) numbers.set(code, id);
  return (code) => {
    const id = numbers.get(code);
    if (id === undefined) throw new Error(`card ${code} has no dbfId in any build`);
    return id;
  };
}

function bySet(cards: [id: number, set: string][]): Record<string, number[]> {
  const result: Record<string, number[]> = {};
  for (const [id, set] of cards.sort(([a, setA], [b, setB]) => (setA < setB ? -1 : setA > setB ? 1 : a - b))) {
    (result[set] ??= []).push(id);
  }
  return result;
}

/**
 * The spans of all cards, by card number and then by time. A change without a version goes to
 * the version in force, and `unexplainedChanges` reports it.
 */
export function cardSpans(
  changes: Change[], facts: History['facts'], versions: Version[], sets: SetInfo[],
  gifts: Map<number, Copies>, noPack: Set<number>,
): CardSpan[] {
  const unpacked = new Set([...noPack, ...NO_PACK_CORRECTIONS.map(({ id }) => id)]);
  const spans: CardSpan[] = [];
  const open = new Map<number, CardSpan>();
  for (const { build, card, from, to } of changes) {
    const at = (set: string, mini: boolean): number =>
      versionOf({ date: build.date, card, set, mini }, versions, sets) ?? versionOn(versions, build.date);
    const span = open.get(card);
    if (span) {
      span.to = at(span.set, span.mini) - 1;
      open.delete(card);
    }
    if (to !== null) {
      const { name, rarity, classes, mini } = facts.get(factsKey(card, to))!;
      const gift = gifts.get(card);
      const next: CardSpan = {
        id: card, set: to, rarity: rarityOf(rarity, name), classes, mini,
        ...(gift && { gift }),
        ...(unpacked.has(card) && { noPack: true as const }),
        from: at(to, mini), to: null,
      };
      open.set(card, next);
      spans.push(next);
    }
  }
  return spans
    .filter((span) => span.to === null || span.from <= span.to)
    .sort((a, b) => a.id - b.id || a.from - b.from);
}

function rarityOf(text: string | undefined, card: string): Rarity {
  const rarity = text?.toLowerCase();
  if (rarity === 'common' || rarity === 'rare' || rarity === 'epic' || rarity === 'legendary') return rarity;
  throw new Error(`${card} has the unknown rarity ${text}`);
}
