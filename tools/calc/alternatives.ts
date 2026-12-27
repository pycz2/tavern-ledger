// The same goal with other settings: what the player could do instead.

import { type Built, buildRequest, type Settings } from '../../src/model/buildRequest.ts';
import type { Batch, EngineError } from '../../src/model/engine.ts';
import { summarize, type Summary } from '../../src/model/summary.ts';
import type { Data, PackType } from '../../src/model/types.ts';
import { cardsOutOfReach } from '../../src/model/unreachable.ts';
import type { Options } from './options.ts';
import type { EngineThreads } from './threads.ts';

type When = 'then' | 'now';

/** So many trials are enough to see whether a goal can be reached. */
const FEW_TRIALS = 20;

/** A goal that can be reached. */
export interface Answer {
  built: Built;
  summary: Summary;
}

/** What helps with a goal that cannot be reached. */
export interface WaysOut {
  /** Whether the goal can be reached with dust. Null if dust is on. */
  dustHelps: boolean | null;
  /** Other types of packs that reach the goal. */
  packsForGoal: PackType[];
  /** Other types of packs that give every card which the chosen ones lack, but still do not reach the goal. */
  packsForMissing: PackType[];
}

/** Runs a goal. The options are checked before, so a request that the engine rejects is a mistake in the program. */
export async function runGoal(
  engine: EngineThreads, { request }: Built, trials: number, seed: bigint,
): Promise<Batch[] | Extract<EngineError, { kind: 'unreachable' }>> {
  const answer = await engine.run(request, trials, seed);
  if ('kind' in answer && answer.kind === 'invalid-request') {
    throw new Error(`the engine rejects the request: ${answer.details}`);
  }
  return answer;
}

/** The goal with packs and dust only. Null if it cannot be reached. */
export async function withoutWholeSets(
  data: Data, engine: EngineThreads, { settings, trials, seed, confidence }: Options, when: When,
): Promise<Answer | null> {
  const built = buildRequest(data, { ...settings, buyAdventures: false, buyMiniSets: false }, when);
  if ('kind' in built) return null;
  const answer = await runGoal(engine, built, trials, seed);
  return 'kind' in answer ? null : { built, summary: summarize(answer, confidence / 100) };
}

/** `missing` are the cards that the player cannot get with these settings, see `cardsOutOfReach`. */
export async function waysOut(
  data: Data, engine: EngineThreads, settings: Settings, when: When, missing: number[],
): Promise<WaysOut> {
  const attempt = async (changes: Partial<Settings>) => {
    const built = buildRequest(data, { ...settings, ...changes }, when);
    if ('kind' in built) return null;
    const isReached = !('kind' in await runGoal(engine, built, FEW_TRIALS, 1n));
    return { isReached, outOfReach: new Set(cardsOutOfReach(built)) };
  };
  const otherTypes = [...new Set(data.packs.map(({ type }) => type))].filter((type) => type !== settings.mainPack);
  const [withDust, ...others] = await Promise.all([
    settings.dust === 'off' ? attempt({ dust: 'extras' }) : null,
    ...otherTypes.map((mainPack) => attempt({ mainPack, packClass: null })),
  ]);
  return {
    dustHelps: withDust && withDust.isReached,
    packsForGoal: otherTypes.filter((_, i) => others[i]?.isReached),
    packsForMissing: otherTypes.filter((_, i) =>
      others[i] && !others[i].isReached && missing.length > 0 && missing.every((id) => !others[i]!.outOfReach.has(id))),
  };
}
