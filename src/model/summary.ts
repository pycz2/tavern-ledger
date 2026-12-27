// Turns the engine's answer into the numbers that the player sees.

import type { Batch } from './engine.ts';

export interface Summary {
  /** So many packs are enough with the given confidence. */
  packs: number;
  /** The 95% interval of `packs`: how far it may be off because the number of trials is limited. */
  low: number;
  high: number;
  mean: number;
  /**
   * For each currency the price that is enough with the same confidence, as in `Bundle.price`. Null if
   * some trial has no price.
   */
  costs: (number | null)[];
  /** Mean number of packs of each kind in one trial, gifts too. */
  byKind: number[];
  /** Bins of equal width without gaps, `to` not included. The shares add up to 1. */
  histogram: { from: number; to: number; share: number }[];
}

/** Half of the width of a 95% interval, in standard deviations. */
const Z = 1.96;

/** With the steps of `sharedBins` this gives from 20 to 50 bins, or fewer if the values are few. */
const MOST_BINS = 50;

/** What the trials say apart from any confidence. */
interface Sample {
  /** The packs of every trial, sorted. */
  packs: number[];
  /** The same for each currency, null if some trial has no price. */
  costs: (number[] | null)[];
  rest: Pick<Summary, 'mean' | 'byKind' | 'histogram'>;
}

/** Sorting takes most of the time, and the page asks again for every step of the probability. */
const samples = new WeakMap<Batch[], Sample>();

function sampleOf(batches: Batch[]): Sample {
  const known = samples.get(batches);
  if (known) return known;
  const packs = batches.flatMap((batch) => batch.packs).sort((a, b) => a - b);
  const trials = packs.length;
  if (trials === 0) throw new RangeError('no trials to summarize');
  const sample: Sample = {
    packs,
    costs: batches[0].costs.map((_, currency) => {
      const costs = batches.flatMap((batch) => batch.costs[currency]).filter((cost) => cost !== null);
      return costs.length < trials ? null : costs.sort((a, b) => a - b);
    }),
    rest: {
      mean: packs.reduce((sum, count) => sum + count, 0) / trials,
      byKind: batches[0].byKind.map((_, kind) =>
        batches.reduce((sum, batch) => sum + batch.byKind[kind], 0) / trials),
      histogram: histogram(packs),
    },
  };
  samples.set(batches, sample);
  return sample;
}

/** The packs of every trial, from the fewest to the most. Do not change the list: others get the same one. */
export function sortedPacks(batches: Batch[]): number[] {
  return sampleOf(batches).packs;
}

/** The value in a sorted sample, counted from 1. A position outside the sample gives its nearest end. */
function at(sorted: number[], position: number): number {
  return sorted[Math.min(Math.max(position, 1), sorted.length) - 1];
}

/** The least value that is enough in the given share of a sorted sample. `confidence` is from 0 to 1. */
export function quantile(sorted: number[], confidence: number): number {
  // Without the small number, 7% of 100 would be the position 8, because 100 * 0.07 is not exactly 7.
  return at(sorted, Math.ceil(sorted.length * confidence - 1e-9));
}

/** Takes the batches of one request, which can have different numbers of trials. `confidence` is from 0 to 1. */
export function summarize(batches: Batch[], confidence: number): Summary {
  const { packs, costs, rest } = sampleOf(batches);
  const expected = packs.length * confidence;
  const spread = Z * Math.sqrt(expected * (1 - confidence));
  return {
    packs: quantile(packs, confidence),
    low: at(packs, Math.floor(expected - spread)),
    high: at(packs, Math.ceil(expected + spread)),
    costs: costs.map((sorted) => sorted && quantile(sorted, confidence)),
    ...rest,
  };
}

function histogram(packs: number[]): Summary['histogram'] {
  const { from, step, rows: [shares] } = sharedBins([packs]);
  return shares.map((share, i) => ({ from: from + i * step, to: from + (i + 1) * step, share }));
}

/**
 * Puts several samples in the same bins, so that a chart can show them one under another. Bin `i` starts at
 * `from + i * step`. The step is 1, 2, 5, 10 and so on: the smallest one that gives at most `mostBins` bins. Each row
 * has a share of its sample for every bin, and the shares of a row add up to 1.
 */
export function sharedBins(
  series: number[][], mostBins = MOST_BINS,
): { from: number; step: number; rows: number[][] } {
  if (series.length === 0 || series.some((values) => values.length === 0)) throw new RangeError('no trials to show');
  let [least, most] = [Infinity, -Infinity];
  for (const values of series) {
    for (const value of values) {
      least = Math.min(least, value);
      most = Math.max(most, value);
    }
  }

  // A chart that has no width yet asks for 0 bins, and there is no such step.
  const limit = Math.max(mostBins, 1);
  const bins = (step: number) => Math.floor(most / step) - Math.floor(least / step) + 1;
  let step = 1;
  for (let power = 1; bins(step) > limit; power *= 10) {
    step = [2 * power, 5 * power, 10 * power].find((step) => bins(step) <= limit) ?? 10 * power;
  }

  const first = Math.floor(least / step);
  const rows = series.map((values) => {
    const counts: number[] = new Array(bins(step)).fill(0);
    for (const value of values) counts[Math.floor(value / step) - first]++;
    return counts.map((count) => count / values.length);
  });
  return { from: first * step, step, rows };
}
