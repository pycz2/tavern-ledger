// What the engine is asked and what it answers: the JSON of `crates/engine/src/types.rs`, which explains
// every field. The parts that come from the data files, `EngineRules` and `EngineDrop`, are in `types.ts`.

import type { EngineDrop, EngineRules, Quality, Rarity } from './types.ts';

export type DustMode = 'off' | 'extras' | 'extras-and-premium' | 'outside-goal';

export interface EngineCard {
  rarity: Rarity;
  /** So many copies the goal needs, 0 for a card outside of it. At most as many as fit in a deck. */
  wanted: number;
  craftable: boolean;
  /** Whether a pack may give a normal, a golden and a signature copy. */
  packQualities: [boolean, boolean, boolean];
  /** Normal, golden and signature copies. */
  owned: [number, number, number];
  /** Copies on top of `owned` that count for a normal goal, but give no dust. */
  locked: number;
}

/** Cards are positions in `EngineRequest.cards`. */
export type PackContent =
  | { kind: 'fixed'; cards: number[]; drops: EngineDrop[]; filler: Quality; rareShare: number }
  | {
    kind: 'catch-up'; slots: number[][]; drops: EngineDrop[];
    cap: number; base: number; slope: number; rareShare: number;
  };

export interface EnginePack {
  content: PackContent;
  /** Number of packs that the player already has. They are opened first. */
  gift: number;
  /** Whether the player can buy more of them. */
  forSale: boolean;
  openedBefore: number;
  /** One for each row of `content.drops`. Without it the player begins right after such a card. */
  waited?: Waited[];
}

/** Packs since the last card of a row, or cards in a Catch-Up pack. */
export interface Waited {
  count: number;
  /** False if there can be more of them, because nobody counted the earlier ones. */
  isExact: boolean;
}

export interface Bundle {
  packs: number;
  /** In hundredths of the currency, gold and runestones in whole units. */
  price: number;
}

export interface EngineRequest {
  cards: EngineCard[];
  packs: EnginePack[];
  rules: EngineRules;
  goal: { quality: Quality; percent: number };
  dust: DustMode;
  startingDust: number;
  /** For each currency the bundles of each pack, null if there is no price or the pack is not for sale. */
  prices: { bundles: (Bundle[] | null)[] }[];
}

export interface Batch {
  /** Bought packs in each trial. */
  packs: number[];
  /** Opened packs of each kind in all trials together, gifts too. */
  byKind: number[];
  /** For each currency the price of each trial, null if a bought pack has no known price. */
  costs: (number | null)[][];
}

/** Numbers of copies: a row for each rarity from common to legendary, with normal, golden and signature copies. */
export type CopyCounts = [normal: number, golden: number, signature: number][];

/** The account of one trial. Every list by rarity goes from common to legendary. */
export interface Journal {
  /** Bought packs of each kind. The gifts are in the request. */
  bought: number[];
  /** Cards from all packs, gifts too. */
  cards: CopyCounts;
  /** Copies of the goal that the packs gave. */
  useful: number[];
  /** Copies of the goal that the packs did not give. Below 100 percent the player does not need all of them. */
  missing: number[];
  /** Dust for copies that the player had before the first pack. */
  dustFromStart: number;
  /** Copies that turned into dust after that, and the dust for them. */
  dusted: CopyCounts;
  dust: number[];
  /** Copies that the player crafted at the end. The second number counts those made from a normal copy. */
  crafted: [whole: number, upgraded: number][];
  dustSpent: number;
  dustLeft: number;
  /** Opened packs, gifts too, and the copies that the goal still needs after them. At most 60 points. */
  course: [packs: number, missing: number][];
  /** For each currency the price as in `Batch.costs`, and how many times the player buys each bundle of each pack. */
  costs: (number | null)[];
  bundles: (number[] | null)[][];
}

/** What the next pack should be. All sums are over `trials` trials. `advice.rs` tells more. */
export interface Advice {
  trials: number;
  missingCopies: number;
  /** What the player has at the start, with the dust for the copies that the mode gives up at once. */
  dust: number;
  /** What the missing copies cost. Null if the player cannot craft enough of them. */
  craftCost: number | null;
  /** Whether `gain` is dust. If dust cannot finish the goal, it is the number of copies. */
  isDust: boolean;
  /** The cards and the dust are enough. If not, it can still be that no kind of packs helps. */
  isReached: boolean;
  /** One for each kind of packs. */
  prospects: Prospect[];
}

export interface Prospect {
  /** Ways to go on with these packs. The best one has the highest gain per pack. */
  stops: { gain: number; packs: number }[];
  /**
   * The next pack alone: how many times it was opened, how many of these packs had a copy for the goal, and the copies
   * and the dust of all of them.
   */
  tries: number;
  helpful: number;
  copies: number;
  dust: number;
}

export type EngineError =
  /** Says what is wrong with the request. */
  | { kind: 'invalid-request'; details: string }
  /** Copies of the goal that the packs on sale and dust may never give. */
  | { kind: 'unreachable'; details: { missingCopies: number } };
