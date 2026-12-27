// The shape of the names in `data/names/`. The game has them in each language.

export interface GameNames {
  /** By `SetInfo.id`. `short` is the full name if the game has no short one. */
  sets: Record<string, { name: string; short: string }>;
  /** By the class in `CardSpan.classes`, `NEUTRAL` too. */
  classes: Record<string, string>;
}

/** Names of the cards by their number (dbfId). */
export type CardNames = Record<number, string>;

/** Text ids of the cards by their number, for example EX1_279. The pictures of the cards have these names. */
export type CardCodes = Record<number, string>;
