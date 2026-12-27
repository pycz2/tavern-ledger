// The shape of the game data in `data/`.

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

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
   * Present if the normal copy is a gift: it cannot be crafted and does not drop from packs.
   * An expansion has a few such cards, for example a legendary card for the first login.
   */
  reward?: true;
  /** First version with the card, a position in `Data.versions`. */
  from: number;
  /** Last version with the card, null if it is still there. */
  to: number | null;
}

export interface Data {
  versions: Version[];
  sets: SetInfo[];
  cards: CardSpan[];
}
