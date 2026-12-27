// The course of a calculation: what the page learns, in which order, and what never comes.

import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { type Calculation, calculate, type SideState } from '../src/app/calc/calculation.ts';
import { defaultSettings } from '../src/app/state/link.ts';
import type { Settings } from '../src/model/buildRequest.ts';
import type { Batch, EngineError, EngineRequest, Journal } from '../src/model/engine.ts';
import type { EngineRunner } from '../src/model/runner.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
// The daily check for new cards proposes the newest version as an estimate. Then no two dates have the same answer.
data.versions[data.versions.length - 1] = { ...data.versions.at(-1)!, estimate: false };
const newest = defaultSettings(data);
const frozenThrone: Settings = { ...newest, version: '2017-08-10', goal: { ...newest.goal, sets: ['ICECROWN'] } };
/** One set and one adventure, both on sale in December 2014. */
const withAdventure: Settings = { ...newest, version: '2014-12-08', goal: { ...newest.goal, sets: ['NAXX', 'GVG'] } };

const unreachable: EngineError = { kind: 'unreachable', details: { missingCopies: 4 } };

type Answer = Batch[] | EngineError;
type Call = { request: EngineRequest; trials: number; seed: bigint; signal?: AbortSignal };

/** In place of the number of packs each trial gives its seed. */
function seeds({ request, trials, seed }: Call): Batch[] {
  const packs = Array.from({ length: trials }, (_, i) => Number(seed) + i);
  return [{ packs, byKind: request.packs.map(() => 0), costs: request.prices.map(() => packs) }];
}

function fakeRunner(answer: (call: Call, index: number) => Answer | Promise<Answer> = seeds) {
  const calls: Call[] = [];
  /** The seeds of the trials that the page wants an account of. */
  const accounts: bigint[] = [];
  const runner: EngineRunner = {
    run: async (request, trials, seed, signal) => {
      const call = { request, trials, seed, signal };
      return answer(call, calls.push(call) - 1);
    },
    explain: async (_, seed) => {
      accounts.push(seed);
      return { bought: [Number(seed)] } as Journal;
    },
    advise: () => assert.fail('the calculation needs no advice'),
  };
  return { runner, calls, accounts };
}

/** All updates until the end of the calculation. */
function updatesOf(settings: Settings, runner: EngineRunner): Promise<Calculation[]> {
  const updates: Calculation[] = [];
  return new Promise((resolve) => {
    calculate(data, runner, settings, (calculation) => {
      updates.push(calculation);
      if (calculation.status !== 'running') resolve(updates);
    });
  });
}

function answerOf(side: SideState) {
  assert.equal(side.kind, 'answer');
  return side as Extract<SideState, { kind: 'answer' }>;
}

const trialsOf = (side: SideState) => (side.kind === 'answer' ? side.trials : side.kind);
const packsIn = (batches: Batch[]) => batches.flatMap(({ packs }) => packs);
const seedsUpTo = (last: number) => Array.from({ length: last }, (_, i) => i + 1);

/** Long enough for everything that does not wait for the engine. */
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 50));

/** A failure goes to the console too, where these tests expect it. */
function silenceErrors(t: TestContext) {
  return t.mock.method(console, 'error', () => {}).mock;
}

test('first_answer_then_refined', async () => {
  const { runner, calls, accounts } = fakeRunner();
  const updates = await updatesOf(frozenThrone, runner);
  const hasJournal = (side: SideState) => side.kind === 'answer' && side.journal !== null;
  const progress = updates.map(({ status, then, now }) =>
    [status, trialsOf(then), trialsOf(now), hasJournal(then), hasJournal(now)]);
  assert.deepEqual(progress, [
    ['running', 1000, 'waiting', false, false],
    ['running', 1000, 1000, false, false],
    ['running', 10_000, 1000, false, false],
    // The account of a trial comes after the exact numbers of both sides, so nobody waits for it.
    ['running', 10_000, 10_000, false, false],
    ['running', 10_000, 10_000, true, false],
    ['running', 10_000, 10_000, true, true],
    ['done', 10_000, 10_000, true, true],
  ]);
  // Here the packs of a trial are its seed, so this is the median.
  assert.deepEqual(accounts, [5000n, 5000n]);
  assert.deepEqual(calls.map(({ trials, seed }) => [trials, seed]), [[1000, 1n], [1000, 1n], [9000, 1001n], [9000, 1001n]]);

  const { same, emptyGoal, then, now } = updates.at(-1)!;
  assert.equal(same, false);
  assert.equal(emptyGoal, false);
  for (const side of [then, now]) assert.deepEqual(packsIn(answerOf(side).batches), seedsUpTo(10_000));
  assert.equal(answerOf(then).built.request, calls[0].request);
  assert.equal(answerOf(now).built.request, calls[1].request);
  assert.notDeepEqual(calls[0].request, calls[1].request);
  // An update that the page has already drawn does not change afterwards.
  assert.deepEqual(packsIn(answerOf(updates[1].then).batches), seedsUpTo(1000));
});

test('cancelled_run_never_updates', async () => {
  // The answer comes after the cancel, as from an engine that knows nothing about signals.
  const { promise, resolve } = Promise.withResolvers<void>();
  const late = fakeRunner((call) => promise.then(() => seeds(call)));
  const updates: Calculation[] = [];
  const first = calculate(data, late.runner, frozenThrone, (calculation) => updates.push(calculation));
  await aMoment();
  assert.equal(late.calls.length, 1);
  first.cancel();
  assert.ok(late.calls[0].signal!.aborted);
  resolve();
  await aMoment();
  assert.equal(updates.length, 0);
  assert.equal(late.calls.length, 1);

  // Before the engine gets anything.
  const { runner, calls } = fakeRunner();
  calculate(data, runner, frozenThrone, (calculation) => updates.push(calculation)).cancel();
  await aMoment();
  assert.deepEqual([updates.length, calls.length], [0, 0]);

  // In the middle, from the update itself.
  const second = calculate(data, runner, frozenThrone, (calculation) => {
    updates.push(calculation);
    second.cancel();
  });
  await aMoment();
  assert.equal(updates.length, 1);
});

test('cancelled_run_is_no_failure', async (t) => {
  const errors = silenceErrors(t);
  const { runner } = fakeRunner(({ signal }) => new Promise((_, reject) => {
    signal!.addEventListener('abort', () => reject(signal!.reason));
  }));
  const updates: Calculation[] = [];
  const { cancel } = calculate(data, runner, frozenThrone, (calculation) => updates.push(calculation));
  await aMoment();
  cancel();
  await aMoment();
  assert.equal(updates.length, 0);
  assert.equal(errors.callCount(), 0);
});

test('same_request_runs_once', async () => {
  const { runner, calls } = fakeRunner();
  const updates = await updatesOf(newest, runner);
  assert.deepEqual(calls.map(({ trials }) => trials), [1000, 9000]);
  for (const { same, then, now } of updates) {
    assert.ok(same);
    assert.equal(now, then);
  }
  assert.deepEqual(updates.map(({ then }) => trialsOf(then)), [1000, 10_000, 10_000, 10_000]);

  // Nothing has changed for this set since May 2025.
  const older = fakeRunner();
  const lateIcecrown = { ...frozenThrone, version: '2025-05-13' };
  assert.ok((await updatesOf(lateIcecrown, older.runner)).at(-1)!.same);
  assert.equal(older.calls.length, 2);
});

test('one_side_can_fail', async () => {
  const { runner, calls } = fakeRunner();
  const updates = await updatesOf({ ...withAdventure, mainPack: 'year' }, runner);
  const { status, same, then, now } = updates.at(-1)!;
  assert.deepEqual([status, same, then, trialsOf(now)], ['done', false, { kind: 'missing-packs' }, 10_000]);
  assert.equal(calls.length, 2);
});

test('packs_can_be_missing_on_both_sides', async () => {
  const { runner, calls } = fakeRunner();
  // There is no pack of this kind.
  const updates = await updatesOf({ ...newest, mainPack: 'class', packClass: 'NEUTRAL' }, runner);
  const { status, then, now } = updates.at(-1)!;
  assert.deepEqual([status, then, now], ['done', { kind: 'missing-packs' }, { kind: 'missing-packs' }]);
  assert.equal(calls.length, 0);
});

test('empty_goal_runs_nothing', async () => {
  const { runner, calls } = fakeRunner();
  const goal: Settings['goal'] = { ...newest.goal, classes: ['DEATHKNIGHT'] };
  const updates = await updatesOf({ ...withAdventure, goal }, runner);
  assert.deepEqual(updates.map(({ status, emptyGoal }) => [status, emptyGoal]), [['done', true]]);
  assert.equal(calls.length, 0);
});

test('failed_run_is_reported', async (t) => {
  const errors = silenceErrors(t);
  const broken = new Error('a thread broke');
  const atOnce = await updatesOf(frozenThrone, fakeRunner(() => Promise.reject(broken)).runner);
  assert.deepEqual(atOnce.map(({ status, then, now }) => [status, then.kind, now.kind]), [['failed', 'waiting', 'waiting']]);
  assert.equal(errors.calls[0].arguments[0], broken);

  // The first answers are right, so they stay.
  const later = await updatesOf(frozenThrone, fakeRunner((call, index) => (index < 2 ? seeds(call) : Promise.reject(broken))).runner);
  const { status, then, now } = later.at(-1)!;
  assert.deepEqual([status, trialsOf(then), trialsOf(now)], ['failed', 1000, 1000]);

  const rejected = fakeRunner(() => ({ kind: 'invalid-request', details: 'no cards' }));
  assert.equal((await updatesOf(frozenThrone, rejected.runner)).at(-1)!.status, 'failed');
  assert.equal((await updatesOf({ ...newest, version: '2013-01-01' }, fakeRunner().runner)).at(-1)!.status, 'failed');
});

test('alternative_only_below_100', async () => {
  const half = { ...withAdventure, goal: { ...withAdventure.goal, percent: 50 } };
  const { runner, calls } = fakeRunner();
  const updates = await updatesOf(half, runner);
  const then = answerOf(updates.at(-1)!.then);
  assert.equal(then.built.fixed.length, 1);
  assert.ok(then.alternative && then.alternative !== 'unreachable');
  assert.equal(then.alternative.built.fixed.length, 0);
  assert.deepEqual(packsIn(then.alternative.batches), seedsUpTo(10_000));
  // It is the last step: all other answers are already there.
  const before = updates.findLast(({ then }) => answerOf(then).alternative === null)!;
  assert.deepEqual([trialsOf(before.then), trialsOf(before.now)], [10_000, 10_000]);
  assert.equal(calls.at(-1)!.seed, 1n);

  const all = await updatesOf(withAdventure, fakeRunner().runner);
  assert.equal(answerOf(all.at(-1)!.then).built.fixed.length, 1);
  assert.equal(answerOf(all.at(-1)!.then).alternative, null);

  // Half of a set without anything to buy whole has no other way.
  const packsOnly = fakeRunner();
  const plain = await updatesOf({ ...frozenThrone, goal: { ...frozenThrone.goal, percent: 50 } }, packsOnly.runner);
  assert.equal(answerOf(plain.at(-1)!.then).alternative, null);
  assert.equal(packsOnly.calls.length, 4);
});

test('goal_that_needs_whole_sets_says_so', async () => {
  const half = { ...withAdventure, goal: { ...withAdventure.goal, percent: 50 } };
  // The adventure is bought before the engine starts, so the goal without it is another request.
  const { runner } = fakeRunner((call) => (call.trials === 10_000 ? unreachable : seeds(call)));
  const { status, then, now } = (await updatesOf(half, runner)).at(-1)!;
  assert.equal(status, 'done');
  assert.deepEqual([answerOf(then).alternative, answerOf(now).alternative], ['unreachable', 'unreachable']);
});

test('unreachable_goal_gets_ways_out', async () => {
  // Only the goal of the settings is out of reach, and only on the day of the version.
  let goal: EngineRequest | undefined;
  const { runner } = fakeRunner((call) => {
    goal ??= call.request;
    return call.request === goal ? unreachable : seeds(call);
  });
  const updates = await updatesOf({ ...frozenThrone, dust: 'off' }, runner);
  const states = updates.map(({ then }) => then).filter((side) => side.kind === 'unreachable');
  assert.equal(states[0].ways, null);
  assert.equal(states[0].missingCopies, 4);
  assert.deepEqual(states[0].cards, []);
  assert.equal(states.at(-1)!.ways!.dustHelps, true);
  assert.equal(trialsOf(updates.at(-1)!.now), 10_000);
});

test('goal_can_turn_out_unreachable_later', async () => {
  // Free packs may hold what is missing. The first trials were lucky, a later one was not.
  const { runner } = fakeRunner((call) => (call.seed === 1001n ? unreachable : seeds(call)));
  const { status, then } = (await updatesOf(frozenThrone, runner)).at(-1)!;
  assert.equal(status, 'done');
  assert.ok(then.kind === 'unreachable' && then.ways);
});

test('hidden_page_waits_after_the_first_answers', async (t) => {
  const page = Object.assign(new EventTarget(), { hidden: true });
  t.after(() => Reflect.deleteProperty(globalThis, 'document'));
  Object.assign(globalThis, { document: page });

  const { runner, calls } = fakeRunner();
  const finished = updatesOf(frozenThrone, runner);
  await aMoment();
  assert.deepEqual(calls.map(({ trials }) => trials), [1000, 1000]);
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual((await finished).at(-1)!.status, 'done');
  assert.equal(calls.length, 4);
});
