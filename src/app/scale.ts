// The numbers behind the chart of the distribution. All packs here are whole numbers.

import { sharedBins } from '../model/summary.ts';

/** The least number of packs that is enough in the given share of the trials. `confidence` is from 0 to 1. */
export { quantile as packsFor } from '../model/summary.ts';

/** Round numbers from `from` to `to`, at most `most` of them. Their step is 1, 2, 5, 10 and so on. */
export function ticks(from: number, to: number, most: number): number[] {
  const limit = Math.max(most, 1);
  for (let power = 1; ; power *= 10) {
    for (const step of [power, 2 * power, 5 * power]) {
      const [first, last] = [Math.ceil(from / step), Math.floor(to / step)];
      if (last - first + 1 <= limit) {
        return Array.from({ length: Math.max(last - first + 1, 0) }, (_, i) => (first + i) * step);
      }
    }
  }
}

/** The share of the trials that needed so many packs or fewer. */
export function shareWithin(sorted: number[], packs: number): number {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] <= packs) low = middle + 1;
    else high = middle;
  }
  return low / sorted.length;
}

/**
 * As `sharedBins`, but with at least `leastBins` bins. The empty ones stand on both sides, so that a few columns do not
 * fill the whole chart. Nobody needs fewer than 0 packs, so none of them is below 0.
 */
export function chartBins(series: number[][], leastBins: number, mostBins: number): ReturnType<typeof sharedBins> {
  const { from, step, rows } = sharedBins(series, mostBins);
  const missing = Math.max(leastBins - rows[0].length, 0);
  const before = Math.min(Math.floor(missing / 2), from / step);
  const empty = (count: number) => new Array<number>(count).fill(0);
  return {
    from: from - before * step,
    step,
    rows: rows.map((shares) => [...empty(before), ...shares, ...empty(missing - before)]),
  };
}
