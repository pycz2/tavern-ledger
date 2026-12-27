// A goal of single cards: what the player changes card by card, and the decks whose codes the player pastes.

import { cardsForGoals, goalCards, playset, type Settings } from './buildRequest.ts';
import { momentOf } from './data.ts';
import type { Data } from './types.ts';

type Goal = Settings['goal'];

/** The goal with other numbers of copies of some cards. What the filters say anyway is not kept. */
export function withWanted(data: Data, { version, goal }: Pick<Settings, 'version' | 'goal'>, wanted: Iterable<[number, number]>): Goal {
  const usual = goalCards(data, { ...goal, cards: {} }, momentOf(data, version, 'then')!);
  const cards = { ...goal.cards };
  for (const [id, copies] of wanted) {
    const most = usual.get(id) ?? 0;
    if (copies === most) delete cards[id];
    else cards[id] = copies === 0 || copies > most ? copies : copies - most;
  }
  return { ...goal, cards };
}

export interface GoalSummary {
  cards: number;
  copies: number;
  /** Cards that the goal has only because the player chose them one by one. */
  added: number;
  /** Cards that the player left out in the same way. */
  leftOut: number;
  /** Cards that are still in the goal, but with fewer copies. */
  fewer: number;
}

export function summaryOfGoal(data: Data, { version, goal }: Pick<Settings, 'version' | 'goal'>): GoalSummary {
  const moment = momentOf(data, version, 'then')!;
  const [now, usual] = [goal, { ...goal, cards: {} }].map((goal) => goalCards(data, goal, moment));
  const changed = Object.keys(goal.cards).map(Number);
  return {
    cards: now.size,
    copies: [...now.values()].reduce((sum, copies) => sum + copies, 0),
    added: changed.filter((id) => now.has(id) && !usual.has(id)).length,
    leftOut: changed.filter((id) => !now.has(id) && usual.has(id)).length,
    fewer: changed.filter((id) => now.has(id) && now.get(id)! < (usual.get(id) ?? 0)).length,
  };
}

/** Numbers of cards with how many copies a deck has of them. */
export type Deck = Map<number, number>;

/**
 * Reads the code of a deck, with the words that the game copies along with it, or a link that has the code in it. Null
 * if there is none.
 */
export function readDeck(text: string): Deck | null {
  if (text.length > 20_000) return null;
  const plain = text.replace(/%(2b|2f|3d)/gi, (escape) => decodeURIComponent(escape));
  // Every code begins with the bytes 0 and 1.
  const [code] = plain.match(/(?<![\w+/])AAE[\w+/]{8,}={0,2}/) ?? [];
  if (code === undefined) return null;
  try {
    return decode(Uint8Array.from(atob(code), (letter) => letter.charCodeAt(0)));
  } catch {
    // Half of a code, or something else that only looks like one.
    return null;
  }
}

function decode(bytes: Uint8Array): Deck {
  let at = 0;
  const next = () => {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      if (at >= bytes.length) throw new RangeError('the code ends too early');
      const byte = bytes[at++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new RangeError('no number of the code is so long');
  };
  const deck: Deck = new Map();
  const add = (id: number, copies: number) => deck.set(id, (deck.get(id) ?? 0) + copies);
  /** The cards with one copy, with two, and the others with their number. */
  const groups = (isSideboard: boolean) => {
    for (const copies of [1, 2, null]) {
      for (let left = next(); left > 0; left--) {
        const id = next();
        add(id, copies ?? next());
        // The card that the player builds the sideboard for is in the deck already.
        if (isSideboard) next();
      }
    }
  };
  // The first two bytes, and the format.
  for (let i = 0; i < 3; i++) next();
  for (let heroes = next(); heroes > 0; heroes--) next();
  groups(false);
  if (at < bytes.length && next() === 1) groups(true);
  if (deck.size === 0) throw new RangeError('a deck without cards');
  return deck;
}

export interface AddedDeck {
  goal: Goal;
  /** Cards of the deck that are in the goal now. */
  cards: number;
  /** Cards that every player has. */
  free: number;
  /** Cards that this goal cannot ask for: they are not in the version, or do not come as such copies. */
  others: number;
}

/** The goal with the cards of a deck. Two decks can share a copy, so the goal never needs more of it than one deck does. */
export function withDeck(data: Data, settings: Pick<Settings, 'version' | 'goal'>, deck: Deck): AddedDeck {
  const { version, goal } = settings;
  const moment = momentOf(data, version, 'then')!;
  const known = new Map(cardsForGoals(data, goal.quality, moment).map((card) => [card.id, card]));
  const now = goalCards(data, goal, moment);
  const wanted = [...deck].filter(([id]) => known.has(id)).map(([id, copies]): [number, number] =>
    [id, Math.max(now.get(id) ?? 0, Math.min(copies, playset(known.get(id)!)))]);
  const others = [...deck.keys()].filter((id) => !known.has(id));
  const freeSets = new Set(data.sets.filter(({ kind }) => kind === 'free' || kind === 'reward').map(({ id }) => id));
  const free = new Set([
    ...data.core.map(({ core }) => core),
    ...data.cards.filter(({ set, gift }) => freeSets.has(set) || gift === 'both').map(({ id }) => id),
  ]);
  const freeOnes = others.filter((id) => free.has(id)).length;
  return { goal: withWanted(data, settings, wanted), cards: wanted.length, free: freeOnes, others: others.length - freeOnes };
}
