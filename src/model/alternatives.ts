// The same goal with other settings: what the player could do instead.

import { WHOLE_GOAL } from './availability.ts';
import { type Built, buildRequest, goalCards, type Settings } from './buildRequest.ts';
import { momentOf, packTypesOf } from './data.ts';
import type { Batch, EngineError } from './engine.ts';
import type { EngineRunner } from './runner.ts';
import type { Data, PackType } from './types.ts';
import { cardsOutOfReach, percentInReach } from './unreachable.ts';

type When = 'then' | 'now';

/** So many trials are enough to see whether a goal can be reached. */
const FEW_TRIALS = 20;

/** Resolves when the browser had a chance to draw the page. */
const pause = () => new Promise((resolve) => setTimeout(resolve));

/** What helps with a goal that cannot be reached. */
export interface WaysOut {
  /** Whether the goal can be reached with dust. Null if dust is on. */
  dustHelps: boolean | null;
  /** Whether the goal can be reached with adventures. Null if the player buys them already. */
  adventuresHelp: boolean | null;
  /** Other types of packs that reach the goal. */
  packsForGoal: PackType[];
  /** Other types of packs that give every card which the chosen ones lack, but still do not reach the goal. */
  packsForMissing: PackType[];
  /** The largest part of the goal that can be reached, in percent. Null if one of the ways above leads to all of it. */
  percentInReach: number | null;
}

/** Runs a goal. The settings are checked before, so a request that the engine rejects is a mistake in the program. */
export async function runGoal(
  engine: Pick<EngineRunner, 'run'>, { request }: Built, trials: number, seed: bigint, signal?: AbortSignal,
): Promise<Batch[] | Extract<EngineError, { kind: 'unreachable' }>> {
  const answer = await engine.run(request, trials, seed, signal);
  if ('kind' in answer && answer.kind === 'invalid-request') {
    throw new Error(`the engine rejects the request: ${answer.details}`);
  }
  return answer;
}

/** The goal with packs and dust only. Null if it cannot be reached. */
export async function withoutWholeSets(
  data: Data, engine: Pick<EngineRunner, 'run'>, settings: Settings, when: When, trials: number, seed: bigint, signal?: AbortSignal,
): Promise<{ built: Built; batches: Batch[] } | null> {
  const built = buildRequest(data, { ...settings, buyAdventures: false, buyMiniSets: false }, when);
  if ('kind' in built) return null;
  const answer = await runGoal(engine, built, trials, seed, signal);
  return 'kind' in answer ? null : { built, batches: answer };
}

/** `missing` are the cards that the player cannot get with these settings, see `cardsOutOfReach`. */
export async function waysOut(
  data: Data, engine: Pick<EngineRunner, 'run'>, settings: Settings, when: When, missing: number[], signal?: AbortSignal,
): Promise<WaysOut> {
  const attempt = async (changes: Partial<Settings>) => {
    // It takes a while to build ten requests. Together they would hold the page for too long.
    await pause();
    signal?.throwIfAborted();
    const built = buildRequest(data, { ...settings, ...changes }, when);
    if ('kind' in built) return null;
    const isReached = !('kind' in await runGoal(engine, built, FEW_TRIALS, 1n, signal));
    return { isReached, outOfReach: new Set(cardsOutOfReach(built)) };
  };
  const otherTypes = packTypesOf(data).filter((type) => type !== settings.mainPack);
  const [withDust, withAdventures, ...others] = await Promise.all([
    settings.dust === 'off' ? attempt({ dust: 'extras' }) : null,
    settings.buyAdventures ? null : attempt({ buyAdventures: true }),
    ...otherTypes.map((mainPack) => attempt({ mainPack, packClass: null })),
  ]);
  const packsForGoal = otherTypes.filter((_, i) => others[i]?.isReached);
  const partInReach = async () => {
    if (withDust?.isReached || withAdventures?.isReached || packsForGoal.length > 0) return null;
    const built = buildRequest(data, settings, when);
    const percent = 'kind' in built ? null : percentInReach(built);
    if (percent === null || percent >= settings.goal.percent) return null;
    return (await attempt({ goal: { ...settings.goal, percent } }))?.isReached ? percent : null;
  };
  return {
    dustHelps: withDust && withDust.isReached,
    adventuresHelp: withAdventures && withAdventures.isReached,
    packsForGoal,
    packsForMissing: otherTypes.filter((_, i) =>
      others[i] && !others[i].isReached && missing.length > 0 && missing.every((id) => !others[i]!.outOfReach.has(id))),
    percentInReach: await partInReach(),
  };
}

/** What the player left out card by card comes first: to take it back changes the least. */
export const FILTERS = ['cards', 'sets', 'classes', 'rarities', 'quality'] as const;
/** A part of the goal that lets only some cards through. */
export type Filter = (typeof FILTERS)[number];

/**
 * Filters of a goal without any cards. Each of them would let some cards through if it were as wide as possible. An
 * empty list means that no single filter is to blame.
 */
export function filtersToWiden(data: Data, { version, goal }: Settings): Filter[] {
  const moment = momentOf(data, version, 'then')!;
  return FILTERS.filter((filter) => goalCards(data, { ...goal, [filter]: WHOLE_GOAL[filter] }, moment).size > 0);
}

/**
 * The same for a goal that no single filter can save: the filters that let nothing through even alone. An empty list
 * means that the goal stays empty without them.
 */
export function filtersToWidenTogether(data: Data, { version, goal }: Settings): Filter[] {
  const moment = momentOf(data, version, 'then')!;
  const filters = FILTERS.filter((filter) => goalCards(data, { ...WHOLE_GOAL, [filter]: goal[filter] }, moment).size === 0);
  const wide = Object.fromEntries(filters.map((filter) => [filter, WHOLE_GOAL[filter]]));
  return goalCards(data, { ...goal, ...wide }, moment).size > 0 ? filters : [];
}
