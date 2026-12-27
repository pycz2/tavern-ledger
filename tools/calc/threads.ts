// Runs the engine in several threads. Their number does not change the answer.

import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';

import type { Advice, Batch, EngineError, EngineRequest, Journal } from '../../src/model/engine.ts';
import type { EngineRunner } from '../../src/model/runner.ts';
import { joinAdvice, joinParts, readJournal, splitTrials } from '../../src/model/trials.ts';
import type { Task } from '../worker.ts';

/** So many parts for each thread, so that a slow thread does not keep the others waiting. */
const PARTS_PER_THREAD = 4;

interface Job extends PromiseWithResolvers<string> {
  task: Task;
}

/** False before `npm run build:wasm`. */
export function isEngineBuilt(): boolean {
  return existsSync(new URL('../../crates/engine-wasm/pkg/engine_wasm.js', import.meta.url));
}

export class EngineThreads implements EngineRunner {
  readonly #threads: Worker[];
  readonly #idle: Worker[];
  #waiting: Job[] = [];

  constructor(count: number) {
    if (!isEngineBuilt()) throw new Error('there is no WebAssembly package, run `npm run build:wasm` first');
    // The threads print nothing. Without the options the test runner of Node warns about a leak of listeners
    // when there are ten of them.
    const options = { stdout: true, stderr: true };
    this.#threads = Array.from({ length: count }, () => new Worker(new URL('../worker.ts', import.meta.url), options));
    this.#idle = [...this.#threads];
  }

  async run(
    request: EngineRequest, trials: number, seed: bigint, signal?: AbortSignal,
  ): Promise<Batch[] | EngineError> {
    signal?.throwIfAborted();
    return joinParts(await this.#do(this.#parts('run', request, trials, seed), signal));
  }

  async advise(request: EngineRequest, trials: number, seed: bigint, signal?: AbortSignal): Promise<Advice> {
    signal?.throwIfAborted();
    return joinAdvice(await this.#do(this.#parts('advise', request, trials, seed), signal));
  }

  async explain(request: EngineRequest, seed: bigint, signal?: AbortSignal): Promise<Journal> {
    signal?.throwIfAborted();
    const task: Task = { what: 'explain', request: JSON.stringify(request), trials: 1, seed };
    const [answer] = await this.#do([{ task, ...Promise.withResolvers<string>() }], signal);
    return readJournal(answer);
  }

  async close(): Promise<void> {
    await Promise.all(this.#threads.map((thread) => thread.terminate()));
  }

  #parts(what: Task['what'], request: EngineRequest, trials: number, seed: bigint): Job[] {
    const text = JSON.stringify(request);
    return splitTrials(trials, seed, this.#threads.length * PARTS_PER_THREAD)
      .map((part) => ({ task: { what, request: text, ...part }, ...Promise.withResolvers<string>() }));
  }

  async #do(jobs: Job[], signal?: AbortSignal): Promise<string[]> {
    // A thread cannot stop in the middle of a part. It finishes the part, and nobody takes the answer.
    const cancel = () => {
      this.#waiting = this.#waiting.filter((job) => !jobs.includes(job));
      for (const { reject } of jobs) reject(signal!.reason);
    };
    signal?.addEventListener('abort', cancel);
    this.#waiting.push(...jobs);
    this.#start();
    try {
      return await Promise.all(jobs.map(({ promise }) => promise));
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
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
