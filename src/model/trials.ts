// Splits a series of trials into parts that several threads can run.

export interface TrialPart {
  trials: number;
  /** The seed of its first trial. */
  seed: bigint;
}

/** Each part reads the request again, which takes as long as a few trials. */
const FEWEST_TRIALS_IN_PART = 50;

/**
 * At most `mostParts` parts, in the order of their trials. Trial `i` of the engine depends only on `seed + i`, so
 * the parts together give the same answer as one series from `seed`, however many there are.
 */
export function splitTrials(trials: number, seed: bigint, mostParts: number): TrialPart[] {
  const size = Math.max(Math.ceil(trials / mostParts), FEWEST_TRIALS_IN_PART);
  return Array.from({ length: Math.ceil(trials / size) }, (_, i) => ({
    trials: Math.min(size, trials - i * size),
    // The engine takes 64 bits, and after the last number comes 0.
    seed: BigInt.asUintN(64, seed + BigInt(i * size)),
  }));
}
