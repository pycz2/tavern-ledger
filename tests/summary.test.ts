import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Batch } from '../src/model/engine.ts';
import { summarize } from '../src/model/summary.ts';

/** One kind of packs and no currency. */
function batch(packs: number[]): Batch {
  return { packs, byKind: [packs.reduce((sum, count) => sum + count, 0)], costs: [] };
}

/** The numbers from 1 to `count` in a mixed order. */
function mixed(count: number): number[] {
  return Array.from({ length: count }, (_, i) => (i * 7919) % count + 1);
}

function near(value: number, expected: number): void {
  assert.ok(Math.abs(value - expected) < 1e-9, `${value} is not ${expected}`);
}

test('quantile_and_interval', () => {
  const { packs, low, high, mean } = summarize([batch(mixed(1000))], 0.9);
  assert.deepEqual([packs, low, high, mean], [900, 881, 919, 500.5]);
});

test('quantile_is_exact_where_the_product_is_not', () => {
  // 100 * 0.07 is a little more than 7 in floating point numbers.
  assert.equal(summarize([batch(mixed(100))], 0.07).packs, 7);
  assert.equal(summarize([batch(mixed(100))], 0.071).packs, 8);
});

test('interval_stays_in_the_sample', () => {
  const ends = (count: number, confidence: number) => {
    const { packs, low, high } = summarize([batch(mixed(count))], confidence);
    return [low, packs, high];
  };
  assert.deepEqual(ends(10, 0.99), [9, 10, 10]);
  assert.deepEqual(ends(10, 0.01), [1, 1, 1]);
  assert.deepEqual(ends(10, 1), [10, 10, 10]);
  assert.deepEqual(ends(10, 0), [1, 1, 1]);
  assert.deepEqual(ends(1, 0.9), [1, 1, 1]);
});

test('summary_merges_batches', () => {
  const packs = mixed(1000).map((count) => count + 20);
  const costs = [packs.map((count) => count * 100), packs.map((count) => (count === 500 ? null : count))];
  const part = (from: number, to: number): Batch => ({
    packs: packs.slice(from, to),
    byKind: [packs.slice(from, to).reduce((sum, count) => sum + count, 0), 3 * (to - from)],
    costs: costs.map((currency) => currency.slice(from, to)),
  });
  const whole = summarize([part(0, 1000)], 0.8);
  assert.deepEqual(summarize([part(0, 500), part(500, 1000)], 0.8), whole);
  // Batches of different length.
  assert.deepEqual(summarize([part(0, 10), part(10, 11), part(11, 1000)], 0.8), whole);
  assert.deepEqual(whole.byKind, [520.5, 3]);
});

test('costs_at_the_same_confidence', () => {
  const packs = mixed(100);
  const { costs } = summarize([{
    packs,
    byKind: [5050],
    // A trial with more packs can cost less: the price has its own order.
    costs: [packs.map((count) => 1000 - count), packs.map((count) => (count === 1 ? null : count)), packs],
  }], 0.9);
  assert.deepEqual(costs, [989, null, 90]);
});

test('histogram_has_about_40_round_bins', () => {
  for (const [first, count] of [[1, 1000], [300, 77], [0, 41], [12_345, 6789], [3, 200]]) {
    const packs = mixed(count).map((number) => number + first - 1);
    const { histogram } = summarize([batch(packs)], 0.9);
    const name = `${count} values from ${first}`;
    assert.ok(histogram.length > 20 && histogram.length <= 50, `${name}: ${histogram.length} bins`);

    const step = histogram[0].to - histogram[0].from;
    assert.match(String(step), /^[125]0*$/, name);
    histogram.forEach(({ from, to, share }, i) => {
      assert.equal(from % step, 0, name);
      assert.equal(to, from + step, name);
      if (i > 0) assert.equal(from, histogram[i - 1].to, name);
      const inside = packs.filter((number) => from <= number && number < to).length;
      near(share, inside / count);
    });
    near(histogram.reduce((sum, { share }) => sum + share, 0), 1);
    assert.ok(histogram[0].share > 0 && histogram.at(-1)!.share > 0, name);
  }
});

test('histogram_of_few_values', () => {
  assert.deepEqual(summarize([batch([57])], 0.9).histogram, [{ from: 57, to: 58, share: 1 }]);
  assert.deepEqual(summarize([batch([0, 0, 0])], 0.9).histogram, [{ from: 0, to: 1, share: 1 }]);
  assert.deepEqual(summarize([batch([3, 1, 3, 3])], 0.9).histogram, [
    { from: 1, to: 2, share: 0.25 }, { from: 2, to: 3, share: 0 }, { from: 3, to: 4, share: 0.75 },
  ]);
});

test('no_trials_are_a_mistake', () => {
  assert.throws(() => summarize([], 0.9), /no trials/);
});
