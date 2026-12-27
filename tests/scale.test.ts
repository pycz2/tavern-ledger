// The numbers behind the chart of the distribution.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chartBins, packsFor, shareWithin, ticks } from '../src/app/scale.ts';
import { summarize } from '../src/model/summary.ts';

test('ticks_are_round', () => {
  assert.deepEqual(ticks(0, 913, 6), [0, 200, 400, 600, 800]);
  assert.deepEqual(ticks(10_420, 11_280, 3), [10_500, 11_000]);
  assert.deepEqual(ticks(10_420, 11_280, 6), [10_600, 10_800, 11_000, 11_200]);
  // There are no half packs.
  assert.deepEqual(ticks(3, 5, 10), [3, 4, 5]);
  assert.deepEqual(ticks(0, 0, 6), [0]);
  // A chart without width asks for none.
  assert.deepEqual(ticks(0, 913, 0), [0]);
});

test('share_within', () => {
  assert.equal(shareWithin([1, 2, 3, 4], 2), 0.5);
  assert.equal(shareWithin([1, 2, 2, 2], 2), 1);
  assert.equal(shareWithin([1, 2, 3, 4], 0), 0);
  assert.equal(shareWithin([1, 2, 3, 4], 9), 1);
});

test('packs_for_a_confidence_are_the_answer', () => {
  let seed = 7;
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  for (let series = 0; series < 1000; series++) {
    const packs = Array.from({ length: 1 + random(300) }, () => random(1 + series));
    const confidence = (50 + random(50)) / 100;
    const sorted = packs.toSorted((a, b) => a - b);
    const answer = packsFor(sorted, confidence);
    assert.equal(answer, summarize([{ packs, byKind: [], costs: [] }], confidence).packs);
    // So many packs are enough for the share of the players, and one pack less is not.
    assert.ok(shareWithin(sorted, answer) >= confidence - 1e-9);
    assert.ok(shareWithin(sorted, answer - 1) < confidence);
  }
});

test('few_bins_stand_in_the_middle', () => {
  const wide = chartBins([[10, 11, 12], [11, 12, 13]], 9, 50);
  assert.deepEqual([wide.from, wide.step, wide.rows[0].length], [8, 1, 9]);
  assert.deepEqual(wide.rows.map((row) => row.map((share) => Math.round(share * 3))), [
    [0, 0, 1, 1, 1, 0, 0, 0, 0],
    [0, 0, 0, 1, 1, 1, 0, 0, 0],
  ]);
  // A goal that is complete needs 0 packs, and there is nothing below it.
  const complete = chartBins([[0, 0, 0]], 9, 50);
  assert.deepEqual([complete.from, complete.step, complete.rows], [0, 1, [[1, 0, 0, 0, 0, 0, 0, 0, 0]]]);
  // Many bins stay as they are.
  const many = chartBins([Array.from({ length: 1000 }, (_, i) => i)], 9, 50);
  assert.deepEqual([many.from, many.step, many.rows[0].length], [0, 20, 50]);
});
