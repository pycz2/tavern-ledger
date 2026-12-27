// Runs the engine in several threads. Their number does not change the answer.

import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';

import type { Batch, EngineError, EngineRequest } from '../../src/model/engine.ts';
import type { Task } from '../worker.ts';

/** So many parts for each thread, so that a slow thread does not keep the others waiting. */
const PARTS_PER_THREAD = 4;

/** Each part reads the request again, which takes as long as a few trials. */
const FEWEST_TRIALS_IN_PART = 50;

interface Job {
  task: Task;
  resolve: (answer: string) => void;
  reject: (reason: unknown) => void;
}

/** False before `npm run build:wasm`. */
export function isEngineBuilt(): boolean {
  return existsSync(new URL('../../crates/engine-wasm/pkg/engine_wasm.js', import.meta.url));
}

export class EngineThreads {
  readonly #threads: Worker[];
  readonly #idle: Worker[];
  readonly #waiting: Job[] = [];

  constructor(count: number) {
    if (!isEngineBuilt()) throw new Error('there is no WebAssembly package, run `npm run build:wasm` first');
    // The threads print nothing. Without the options the test runner of Node warns about a leak of listeners
    // when there are ten of them.
    const options = { stdout: true, stderr: true };
    this.#threads = Array.from({ length: count }, () => new Worker(new URL('../worker.ts', import.meta.url), options));
    this.#idle = [...this.#threads];
  }

  /** The batches in the order of their trials: together they are the answer of one long series. */
  async run(request: EngineRequest, trials: number, seed: bigint): Promise<Batch[] | EngineError> {
    const text = JSON.stringify(request);
    const size = Math.max(Math.ceil(trials / (this.#threads.length * PARTS_PER_THREAD)), FEWEST_TRIALS_IN_PART);
    const parts: Promise<string>[] = [];
    for (let done = 0; done < trials; done += size) {
      parts.push(this.#do({
        request: text,
        trials: Math.min(size, trials - done),
        // The engine takes 64 bits, and after the last number comes 0.
        seed: BigInt.asUintN(64, seed + BigInt(done)),
      }));
    }
    const answers: (Batch | { error: EngineError })[] = (await Promise.all(parts)).map((part) => JSON.parse(part));
    // The first failed trial decides, as in one long series.
    const batches: Batch[] = [];
    for (const answer of answers) {
      if ('error' in answer) return answer.error;
      batches.push(answer);
    }
    return batches;
  }

  async close(): Promise<void> {
    await Promise.all(this.#threads.map((thread) => thread.terminate()));
  }

  #do(task: Task): Promise<string> {
    return new Promise((resolve, reject) => {
      this.#waiting.push({ task, resolve, reject });
      this.#start();
    });
  }

  #start() {
    while (this.#idle.length > 0 && this.#waiting.length > 0) {
      const thread = this.#idle.pop()!;
      const { task, resolve, reject } = this.#waiting.shift()!;
      // A thread that failed does not come back to the list.
      thread.once('error', reject);
      thread.once('message', (answer: string) => {
        thread.off('error', reject);
        this.#idle.push(thread);
        resolve(answer);
        this.#start();
      });
      thread.postMessage(task);
    }
  }
}
