// Splits a series of trials into parts that several threads can run, and joins their answers.

import type { Batch, EngineError, Journal } from './engine.ts';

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

/** The answer of the engine about one trial. */
export function readJournal(text: string): Journal {
  const answer: Journal | { error: EngineError } = JSON.parse(text);
  if ('error' in answer) throw new Error(`no account of the trial: ${JSON.stringify(answer.error)}`);
  return answer;
}

/** `answers` are the parts as the engine wrote them, in the order of their trials. */
export function joinParts(answers: string[]): Batch[] | EngineError {
  const batches: Batch[] = [];
  for (const text of answers) {
    const answer: Batch | { error: EngineError } = JSON.parse(text);
    // The first failed trial decides, as in one long series.
    if ('error' in answer) return answer.error;
    batches.push(answer);
  }
  return batches;
}
