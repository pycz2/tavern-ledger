// Questions about the game data. The website uses this file too, so it reads no files.

import type { CardSpan, Data } from './types.ts';

/** Cards that the player could see in a version. `version` is a position in `data.versions`. */
export function cardsAt(data: Pick<Data, 'cards'>, version: number): CardSpan[] {
  return data.cards.filter((card) => isThere(card, version));
}

/** Numbers of the original cards that every player could replace by a free Core copy in a version. */
export function coreCopiesAt(data: Pick<Data, 'core'>, version: number): Set<number> {
  return new Set(data.core.filter((copy) => isThere(copy, version)).map((copy) => copy.id));
}

function isThere({ from, to }: { from: number; to: number | null }, version: number): boolean {
  return from <= version && (to === null || version <= to);
}
