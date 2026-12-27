// Questions about the game data. The website uses this file too, so it reads no files.

import type { CardSpan, Data } from './types.ts';

/** Cards that the player could see in a version. `version` is a position in `data.versions`. */
export function cardsAt(data: Data, version: number): CardSpan[] {
  return data.cards.filter((card) => card.from <= version && (card.to === null || version <= card.to));
}
