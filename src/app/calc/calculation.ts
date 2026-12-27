// The course of one calculation: a quick answer for both sides first, then the exact one, then how it came about and
// what else could be done.

import { runGoal, type WaysOut, waysOut, withoutWholeSets } from '../../model/alternatives.ts';
import { type Built, buildRequest, type Settings } from '../../model/buildRequest.ts';
import type { Batch, Journal } from '../../model/engine.ts';
import { typicalSeed } from '../../model/method.ts';
import type { EngineRunner } from '../../model/runner.ts';
import type { Data } from '../../model/types.ts';
import { cardsOutOfReach } from '../../model/unreachable.ts';

/** So many trials give the first answer. */
const FIRST_TRIALS = 1000;
/** And so many the final one. */
export const ALL_TRIALS = 10_000;
const FIRST_SEED = 1n;

export type SideState =
  | { kind: 'waiting' }
  /** On this day nobody could buy or open the packs of the settings. */
  | { kind: 'missing-packs' }
  /** `cards` are the numbers of the cards that the player cannot get. `ways` is null until it is known what helps. */
  | { kind: 'unreachable'; built: Built; missingCopies: number; cards: number[]; ways: WaysOut | null }
  /**
   * `batches` have `trials` trials together. `alternative` is the same goal without whole sets, or `unreachable` if
   * nothing else has all the cards. It is null while it is not there yet and if there is nothing to compare.
   * `journal` is the account of a trial with a median number of packs, null until all trials are there.
   */
  | {
    kind: 'answer'; built: Built; batches: Batch[]; trials: number;
    alternative: Alternative | 'unreachable' | null; journal: Journal | null;
  };

export type Alternative = { built: Built; batches: Batch[] };

type When = 'then' | 'now';

export interface Calculation {
  /** After a failure the sides keep the answers that came before it. */
  status: 'running' | 'done' | 'failed';
  /** No card fits the goal. Both sides are `waiting` then, and nothing more comes. */
  emptyGoal: boolean;
  /**
   * Both sides ask for the same, prices included: nothing has changed for the goal since the version. Then `now` is the
   * same object as `then`.
   */
  same: boolean;
  /** With the rules and prices on the day of the version. */
  then: SideState;
  /** With the current ones. */
  now: SideState;
}

/**
 * Every update is a new object. The first one comes when something is known, but never before this function returns. The
 * last one has the status `done` or `failed`. After `cancel` there are no more updates.
 */
export function calculate(
  data: Data, runner: EngineRunner, settings: Settings, onUpdate: (calculation: Calculation) => void,
): { cancel(): void } {
  const controller = new AbortController();
  const { signal } = controller;
  let calculation: Calculation = {
    status: 'running', emptyGoal: false, same: false, then: { kind: 'waiting' }, now: { kind: 'waiting' },
  };
  const update = (change: Partial<Calculation>) => {
    signal.throwIfAborted();
    calculation = { ...calculation, ...change };
    onUpdate(calculation);
  };

  Promise.resolve()
    .then(() => run(data, runner, settings, signal, update))
    .catch((error) => {
      if (signal.aborted) return;
      console.error(error);
      update({ status: 'failed' });
    });
  return { cancel: () => controller.abort() };
}

async function run(
  data: Data, runner: EngineRunner, settings: Settings, signal: AbortSignal,
  update: (change: Partial<Calculation>) => void,
) {
  signal.throwIfAborted();
  const built = { then: buildRequest(data, settings, 'then'), now: buildRequest(data, settings, 'now') };
  // The goal has the same cards on both sides.
  if ('kind' in built.then && built.then.kind === 'empty-goal') return update({ emptyGoal: true, status: 'done' });

  const same = JSON.stringify(built.then) === JSON.stringify(built.now);
  const whens: When[] = same ? ['then'] : ['then', 'now'];
  const sides: Record<When, SideState> = { then: { kind: 'waiting' }, now: { kind: 'waiting' } };
  const show = (when: When, side: SideState) => {
    sides[when] = side;
    update({ same, then: sides.then, now: same ? sides.then : sides.now });
  };

  async function firstAnswer(built: ReturnType<typeof buildRequest>): Promise<SideState> {
    if ('kind' in built) {
      if (built.kind === 'pack-not-available') return { kind: 'missing-packs' };
      throw new Error(`no request for these settings: ${built.kind}`);
    }
    return moreTrials({ kind: 'answer', built, batches: [], trials: 0, alternative: null, journal: null }, FIRST_TRIALS);
  }

  /** The next trials of the same series. Even the last of them can show that the goal is not always in reach. */
  async function moreTrials(side: Extract<SideState, { kind: 'answer' }>, trials: number): Promise<SideState> {
    const { built, batches } = side;
    const answer = await runGoal(runner, built, trials - side.trials, FIRST_SEED + BigInt(side.trials), signal);
    return 'kind' in answer
      ? { kind: 'unreachable', built, ...answer.details, cards: cardsOutOfReach(built), ways: null }
      : { ...side, batches: [...batches, ...answer], trials };
  }

  async function refine(when: When) {
    if (sides[when].kind === 'answer') show(when, await moreTrials(sides[when], ALL_TRIALS));
    const side = sides[when];
    if (side.kind !== 'unreachable') return;
    show(when, { ...side, ways: await waysOut(data, runner, settings, when, side.cards, signal) });
  }

  async function account(when: When) {
    const side = sides[when];
    if (side.kind !== 'answer') return;
    const seed = typicalSeed(side.batches, FIRST_SEED);
    show(when, { ...side, journal: await runner.explain(side.built.request, seed, signal) });
  }

  /** For a part of the cards packs alone can be cheaper than whole sets. */
  async function compare(when: When) {
    const side = sides[when];
    if (side.kind !== 'answer' || settings.goal.percent === 100 || side.built.fixed.length === 0) return;
    const alternative = await withoutWholeSets(data, runner, settings, when, ALL_TRIALS, FIRST_SEED, signal);
    show(when, { ...side, alternative: alternative ?? 'unreachable' });
  }

  for (const when of whens) show(when, await firstAnswer(built[when]));
  for (const when of whens) {
    await untilVisible(signal);
    await refine(when);
  }
  for (const when of whens) await account(when);
  for (const when of whens) {
    await untilVisible(signal);
    await compare(when);
  }
  update({ status: 'done' });
}

/** Waits while nobody sees the page, so that a tab in the background does not take the processor for long. */
async function untilVisible(signal: AbortSignal) {
  // The tests run without a page.
  while (globalThis.document?.hidden) {
    await new Promise((resolve) => {
      document.addEventListener('visibilitychange', resolve, { once: true, signal });
    });
  }
}
