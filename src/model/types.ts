// The shape of the game data in `data/`.

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

/** Copies of a card: the normal ones, the golden ones or both. */
export type Copies = 'normal' | 'golden' | 'both';

export type Reason = 'set' | 'mini-set' | 'rotation' | 'rules';

export interface Sourced {
  /** Page that states the fact. */
  source: string;
  /** True if the date or the fact is inferred and no page states it. */
  estimate: boolean;
}

/** A date on which something changed that matters for opening packs. It lasts until the next version. */
export interface Version extends Sourced {
  /** Equal to `date`: two changes of one day are one version. */
  id: string;
  /** Release day in the Americas region, YYYY-MM-DD. */
  date: string;
  /** Last build with card data that was live on `date`. */
  build: number;
  patch: string;
  reasons: Reason[];
  /**
   * Sets that got or lost cards on this date. Not here: sets that only left Standard, see
   * `SetInfo.standardUntil`, and gifts that came later while the version lasted.
   */
  sets: string[];
}

export interface SetInfo extends Sourced {
  id: string;
  /**
   * `pack`: drops from the packs of the set.
   * `adventure`: was sold whole.
   * `free`: every player has the cards.
   * `reward`: given for quests and events.
   * `craft`: craftable, but drops from no pack of an expansion.
   */
  kind: 'pack' | 'adventure' | 'free' | 'reward' | 'craft';
  released: string;
  miniSetReleased: string | null;
  /**
   * First day without the set in Standard, null while it is still there.
   * A set that never was in Standard has its release day here.
   */
  standardUntil: string | null;
}

/** One card in one set. A card that moved to another set has one span for each stay. */
export interface CardSpan {
  /** Number of the card in the game (dbfId). */
  id: number;
  set: string;
  rarity: Rarity;
  /** `NEUTRAL` or one or more classes. */
  classes: string[];
  mini: boolean;
  /**
   * The copies that are only gifts: they can be neither crafted nor opened from packs.
   * Missing for a usual card. An expansion has a few gifts, for example a legendary card for
   * the first login (`both`) and common cards with a golden copy as a prize (`golden`).
   */
  gift?: Copies;
  /** First version with the card, a position in `Data.versions`. */
  from: number;
  /** Last version with the card, null if it is still there. */
  to: number | null;
}

/**
 * One stay of a card in the Core set. Every player can use the copies of this set for free, and
 * the original card still has to be crafted or opened. Cards without an original are not here.
 */
export interface CoreSpan {
  /**
   * Number of the original card, the `id` of a `CardSpan`. A few cards were printed again in the
   * set WONDERS under a new number. Only the one that Core copied is here.
   */
  id: number;
  /** Number of the free copy. */
  core: number;
  /** First and last version with the free copy, as in `CardSpan`. */
  from: number;
  to: number | null;
}

export interface Data {
  versions: Version[];
  sets: SetInfo[];
  cards: CardSpan[];
  core: CoreSpan[];
}
