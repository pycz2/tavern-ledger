// Runs of a goal and of its alternatives, and how they are cancelled.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

import { runGoal, waysOut, withoutWholeSets } from '../src/model/alternatives.ts';
import { type Built, buildRequest, type Settings } from '../src/model/buildRequest.ts';
import type { Batch, EngineError } from '../src/model/engine.ts';
import type { EngineRunner } from '../src/model/runner.ts';
import { EngineThreads } from '../tools/calc/threads.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));

/** Half of the cards of one set and one adventure, both on sale. */
const settings: Settings = {
  version: '2014-12-08',
  goal: {
    sets: ['NAXX', 'GVG'], rarities: ['common', 'rare', 'epic', 'legendary'], classes: 'all', quality: 'any', percent: 50,
  },
  mainPack: 'expansion', packClass: null, extraPacks: [], dust: 'extras', buyAdventures: true, buyMiniSets: true,
  countCore: false, collection: null, currencies: ['gold'],
};

function build(changes: Partial<Settings> = {}): Built {
  const built = buildRequest(data, { ...settings, ...changes }, 'then');
  assert.ok(!('kind' in built));
  return built;
}

/** Gives the same answer to every request and remembers what it was asked. */
function fakeRunner(answer: Batch[] | EngineError) {
  const calls: Parameters<EngineRunner['run']>[] = [];
  const runner: EngineRunner = {
    run: async (...args) => {
      calls.push(args);
      return answer;
    },
  };
  return { runner, calls };
}

const batches: Batch[] = [{ packs: [3, 5], byKind: [8], costs: [[300, 500]] }];
const unreachable: EngineError = { kind: 'unreachable', details: { missingCopies: 4 } };

test('goal_without_whole_sets', async () => {
  const { signal } = new AbortController();
  const { runner, calls } = fakeRunner(batches);
  const result = await withoutWholeSets(data, runner, settings, 'then', 700, 5n, signal);
  assert.equal(result!.batches, batches);
  assert.deepEqual(result!.built, build({ buyAdventures: false, buyMiniSets: false }));
  assert.equal(result!.built.fixed.length, 0);
  assert.equal(build().fixed.length, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], [result!.built.request, 700, 5n, signal]);
});

test('no_answer_without_whole_sets', async () => {
  assert.equal(await withoutWholeSets(data, fakeRunner(unreachable).runner, settings, 'then', 50, 1n), null);
  const { runner, calls } = fakeRunner(batches);
  assert.equal(await withoutWholeSets(data, runner, { ...settings, mainPack: 'year' }, 'then', 50, 1n), null);
  assert.equal(calls.length, 0);
});

test('rejected_request_is_a_mistake_in_the_program', async () => {
  const { runner } = fakeRunner({ kind: 'invalid-request', details: 'no cards' });
  await assert.rejects(runGoal(runner, build(), 50, 1n), /no cards/);
  assert.equal(await runGoal(fakeRunner(unreachable).runner, build(), 50, 1n), unreachable);
});

test('ways_out_can_be_cancelled', async () => {
  const { signal } = new AbortController();
  const { runner, calls } = fakeRunner(batches);
  const ways = await waysOut(data, runner, { ...settings, dust: 'off' }, 'now', [], signal);
  assert.equal(ways.dustHelps, true);
  assert.equal(ways.packsForGoal.length, 9);
  // Dust and the nine other types of packs.
  assert.equal(calls.length, 10);
  assert.ok(calls.every(([, , , passed]) => passed === signal));
});

test('cancelled_ways_out_ask_no_more', async () => {
  const controller = new AbortController();
  const { runner, calls } = fakeRunner(batches);
  // The requests are built one after another with pauses, so that the page can answer in between.
  const run: EngineRunner['run'] = (...args) => {
    controller.abort();
    return runner.run(...args);
  };
  await assert.rejects(waysOut(data, { run }, settings, 'now', [], controller.signal), { name: 'AbortError' });
  assert.equal(calls.length, 1);
});

test('aborted_run_rejects', async (t) => {
  const { request } = build();
  const threads = new EngineThreads(1);
  try {
    const expected = await threads.run(request, 100, 7n);
    const sent = t.mock.method(Worker.prototype, 'postMessage');

    await assert.rejects(threads.run(request, 100, 7n, AbortSignal.abort()), { name: 'AbortError' });
    assert.equal(sent.mock.callCount(), 0);

    // The only thread is busy with the first part when the run is cancelled. The other parts never start.
    const controller = new AbortController();
    const cancelled = threads.run(request, 4000, 1n, controller.signal);
    const other = threads.run(request, 100, 7n, new AbortController().signal);
    controller.abort();
    await assert.rejects(cancelled, { name: 'AbortError' });
    assert.deepEqual(await other, expected);
    assert.deepEqual(await threads.run(request, 100, 7n), expected);
    // One part of the cancelled run and two parts of each of the others.
    assert.equal(sent.mock.callCount(), 5);

    // Too late: the answer is already there.
    const late = new AbortController();
    assert.deepEqual(await threads.run(request, 100, 7n, late.signal), expected);
    late.abort();
    assert.deepEqual(await threads.run(request, 100, 7n), expected);
  } finally {
    await threads.close();
  }
});
