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
  /** What is doubtful or where a number comes from, if the source alone does not tell it. */
  note?: string;
}

/**
 * A date on which something changed that matters for opening packs. It lasts until the next version.
 *
 * The source states the date and the reasons. If a set came on the same day as a rotation or new
 * rules, its page is the source in `SetInfo`. The builds have their own sources in `data/builds.json`,
 * and `sets` comes from the card data of these builds.
 */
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

/**
 * The source states the day of the release. The other two dates are days of a version, and the
 * source of that version states them. Only the sets of kind `reward` can leave Standard on another
 * day, and then their own source states it.
 */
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
  /**
   * Present if no copy of the card drops from packs, neither normal nor golden, but some copy can
   * be crafted: the cards of the adventures, the five Galakronds and a few others.
   */
  noPack?: true;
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

export type Quality = 'normal' | 'golden' | 'signature';

/** The type `Rules` of the engine. */
export interface EngineRules {
  /** Rarities of which a pack gives no extra copies while a card of the rarity is not complete. */
  protection: 'none' | 'legendary' | 'all';
  /** No more copies of a card in one pack than fit in a deck. */
  playsetCapInPack: boolean;
  /** An extra copy of lower quality turns into another card. */
  reroll: boolean;
  /** A normal copy pays its craft cost towards the golden one. */
  goldenUpgrade: boolean;
  /** Signature copies give as much dust as golden ones. Before, they gave none. */
  signatureDust: boolean;
}

/** The type `Drop` of the engine: one line of the odds of a pack. It gives at most one card per pack. */
export interface EngineDrop {
  rarity: Rarity;
  quality: Quality;
  /** Such cards per pack in the long run. */
  average: number;
  /** The pack, counted from the last such card, that always has one. */
  maxGap: number;
  /** The same limit for the very first such card of a set, null if there is none. */
  firstWithin: number | null;
}

/**
 * The odds of a pack of five cards. The other cards are normal in the table `normal` and golden in
 * the tables `golden`, `golden-expansion` and `signature`. The first of them is rare, unless a card
 * from `drops` is rare or better.
 */
export interface DropTable extends Sourced {
  /** From the most valuable to the simplest. */
  drops: EngineDrop[];
  /** Chance that one of the remaining cards is rare and not common. */
  rareShare: number;
}

/**
 * The odds of a Catch-Up pack. All its cards are normal, and every number in `drops` counts cards
 * and not packs.
 */
export interface CatchUpTable extends DropTable {
  /**
   * Cards from each set, by the number of sets in the pack: `cap` while the player has at most 25%
   * of the set, `base - slope * share` between 25% and 75%, one card from 75% on.
   */
  slotSizes: { sets: number; cap: number; base: number; slope: number }[];
}

/** The rules and the odds from a date to the next `RuleSet`. The source states the rules. */
export interface RuleSet extends Sourced {
  /** YYYY-MM-DD. Most of these days are versions, but not all. */
  from: string;
  rules: EngineRules;
  /** Null while there were no such packs. `golden-expansion` is for golden packs since April 2023. */
  drops: Record<'normal' | 'golden' | 'golden-expansion' | 'signature', DropTable | null>
    & { 'catch-up': CatchUpTable | null };
}

export type PackType =
  | 'expansion' | 'standard' | 'wild' | 'class' | 'year'
  | 'golden' | 'golden-standard' | 'golden-wild' | 'signature' | 'catch-up';

/** The source states `from`. `estimate` is true if `from` or a date in `sold` is inferred. */
export interface Pack extends Sourced {
  id: string;
  type: PackType;
  drops: keyof RuleSet['drops'];
  /**
   * Sets that the pack holds, or the format whose sets it holds at the time of the opening. A format
   * means its sets of kind `pack`. Other sets of the format are in the pack only if `joined` has them.
   */
  sets: string[] | 'standard' | 'wild';
  /**
   * Only the Wild packs have it, for LEGACY: they give the craftable cards of this set since patch 23.4.
   * No other pack does. The Classic pack gives the cards of EXPERT1 only, although the game shows both
   * sets as Legacy.
   */
  joined?: JoinedSet[];
  /** The only class in the pack, null for all cards. */
  class: string | null;
  /** First and last day on which players could open the pack. `to` is null if they still can. */
  from: string;
  to: string | null;
  /** When the shop sold the pack on its own. Empty if it was only a gift or a part of an offer. */
  sold: Sale[];
}

/** A set that has no pack of its own and that another pack holds since `from`. */
export interface JoinedSet extends Sourced {
  set: string;
  from: string;
}

export interface Sale {
  from: string;
  to: string | null;
  /** Present if the pack was sold for real money only, and neither for gold nor for runestones. */
  realMoneyOnly?: true;
}

/**
 * A card whose signature copy drops from packs. All of them are legendary.
 *
 * For some of these cards packs give nothing but the signature copy: `CardSpan.gift` is `both`, or
 * the card has `CardSpan.noPack` and its signature copy comes from Caverns of Time packs.
 */
export interface SignatureCard extends Sourced {
  id: number;
  /** First day on which the copy could drop. */
  from: string;
  /**
   * Another set whose packs give the copy, and no other copy of the card. The packs of Caverns of Time do it
   * for 15 old cards. By Blizzard's words the packs with the card itself give the signature copy too.
   */
  packSet?: string;
}

export type PriceItem = { packType: PackType } | { set: string; what: 'adventure' | 'mini-set' };

/**
 * What an item cost from one day to another. No record means that it was not on sale in this currency.
 */
export interface Price extends Sourced {
  /** The price of a pack type is for all packs of the type that were on sale, see `Pack.sold`. */
  item: PriceItem;
  /** `gold`, `runestones`, `USD`, `EUR` or `GBP`. */
  currency: string;
  from: string;
  to: string | null;
  /**
   * In hundredths of the currency, gold and runestones in whole units. A whole set is one `pack`.
   * Null if the item was on sale and no source with the price was found.
   */
  bundles: { packs: number; price: number }[] | null;
}

export interface Data {
  versions: Version[];
  sets: SetInfo[];
  cards: CardSpan[];
  core: CoreSpan[];
  rules: RuleSet[];
  packs: Pack[];
  signature: SignatureCard[];
  prices: Price[];
}
