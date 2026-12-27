// What the engine is asked and what it answers: the JSON of `crates/engine/src/types.rs`, which explains
// every field. The parts that come from the data files, `EngineRules` and `EngineDrop`, are in `types.ts`.

import type { EngineDrop, EngineRules, Quality, Rarity } from './types.ts';

export type DustMode = 'off' | 'extras' | 'extras-and-premium' | 'outside-goal';

export interface EngineCard {
  rarity: Rarity;
  inGoal: boolean;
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

export type EngineError =
  /** Says what is wrong with the request. */
  | { kind: 'invalid-request'; details: string }
  /** Copies of the goal that the packs on sale and dust may never give. */
  | { kind: 'unreachable'; details: { missingCopies: number } };
