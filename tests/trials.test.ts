// The split of a series of trials into parts.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { Batch } from '../src/model/engine.ts';
import { summarize } from '../src/model/summary.ts';
import { splitTrials } from '../src/model/trials.ts';

test('parts_cover_all_trials', () => {
  for (const [trials, mostParts] of [[1000, 1], [1000, 10], [1001, 10], [401, 12], [10_000, 40], [49, 8], [1, 1]]) {
    const parts = splitTrials(trials, 7n, mostParts);
    const name = `${trials} trials, up to ${mostParts} parts`;
    assert.ok(parts.length >= 1 && parts.length <= mostParts, `${name}: ${parts.length}`);
    // Trial `i` of a part takes the seed of the part plus `i`. Together they are the seeds of one long series.
    const seeds = parts.flatMap(({ trials, seed }) => Array.from({ length: trials }, (_, i) => seed + BigInt(i)));
    assert.deepEqual(seeds, Array.from({ length: trials }, (_, i) => 7n + BigInt(i)), name);
  }
});

test('parts_are_not_too_small', () => {
  assert.equal(splitTrials(1000, 1n, 10).length, 10);
  assert.deepEqual(splitTrials(120, 1n, 40).map(({ trials }) => trials), [50, 50, 20]);
});

test('seeds_start_again_after_the_last_one', () => {
  const last = 2n ** 64n - 1n;
  assert.deepEqual(splitTrials(100, last, 2), [{ trials: 50, seed: last }, { trials: 50, seed: 49n }]);
});

test('number_of_parts_does_not_change_the_answer', async () => {
  const engine = await import('../crates/engine-wasm/pkg/engine_wasm.js');
  engine.initSync({ module: readFileSync(new URL('../crates/engine-wasm/pkg/engine_wasm_bg.wasm', import.meta.url)) });
  const request = readFileSync(new URL('./fixtures/request-small.json', import.meta.url), 'utf8');
  const run = (parts: number) => splitTrials(1000, 3n, parts).map(({ trials, seed }): Batch => {
    const answer = JSON.parse(engine.run(request, trials, seed));
    assert.equal(answer.error, undefined, JSON.stringify(answer.error));
    return answer;
  });
  const [one, ten] = [run(1), run(10)];
  assert.deepEqual([one.length, ten.length], [1, 10]);
  assert.deepEqual(ten.flatMap(({ packs }) => packs), one[0].packs);
  assert.deepEqual(summarize(ten, 0.9), summarize(one, 0.9));
});
