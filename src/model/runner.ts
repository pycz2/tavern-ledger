// Who runs the engine: threads of Node for the command line, web workers for the site.

import type { Advice, Batch, EngineError, EngineRequest, Journal } from './engine.ts';

export interface EngineRunner {
  /**
   * The batches in the order of their trials: together they are the answer of one long series from `seed`.
   *
   * When `signal` is aborted, the promise is rejected at once with the reason of the signal, an `AbortError` if
   * nobody gave another one. The parts that wait for a thread never start, and the runner stays ready for more runs.
   */
  run(request: EngineRequest, trials: number, seed: bigint, signal?: AbortSignal): Promise<Batch[] | EngineError>;

  /** The account of the trial with this seed. It is rejected if the trial does not reach the goal. */
  explain(request: EngineRequest, seed: bigint, signal?: AbortSignal): Promise<Journal>;

  /** What the next pack should be, from trials that go before everything that still waits. */
  advise(request: EngineRequest, trials: number, seed: bigint, signal?: AbortSignal): Promise<Advice>;
}
