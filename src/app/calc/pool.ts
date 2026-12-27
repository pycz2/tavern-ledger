// Runs the engine in several web workers. Their number does not change the answer.

import type { Batch, EngineError, EngineRequest } from '../../model/engine.ts';
import type { EngineRunner } from '../../model/runner.ts';
import { joinParts, splitTrials } from '../../model/trials.ts';
import type { Task } from './engine.worker.ts';

interface Job {
  task: Task;
  resolve(answer: string): void;
  /** Ends the whole run of the job. */
  fail(error: unknown): void;
}

export class WorkerPool implements EngineRunner {
  readonly #count: number;
  /** Each thread with its job, null if it has none. */
  readonly #threads = new Map<Worker, Job | null>();
  /** Threads that have got the engine with their first job. */
  readonly #equipped = new WeakSet<Worker>();
  #waiting: Job[] = [];
  #engine: Promise<ArrayBuffer> | null = null;

  constructor(count: number) {
    this.#count = count;
    // The engine and the threads get ready while the page downloads the data. The first run reports what fails here.
    this.#loadEngine().catch(() => {});
    while (this.#threads.size < count) this.#open();
  }

  async run(
    request: EngineRequest, trials: number, seed: bigint, signal?: AbortSignal,
  ): Promise<Batch[] | EngineError> {
    signal?.throwIfAborted();
    const text = JSON.stringify(request);
    // A thread cannot stop in the middle of a part, so the parts are as small as they may be. After a cancelled run
    // the threads are soon free for the next one.
    const parts = splitTrials(trials, seed, Infinity).map((part) => ({ request: text, ...part }));
    return joinParts(await this.#do(parts, signal));
  }

  close(): void {
    for (const thread of this.#threads.keys()) thread.terminate();
    const jobs = [...this.#threads.values(), ...this.#waiting];
    this.#threads.clear();
    for (const job of jobs) job?.fail(new Error('the pool is closed'));
  }

  async #do(tasks: Task[], signal?: AbortSignal): Promise<string[]> {
    const answers = tasks.map(() => Promise.withResolvers<string>());
    const fail = (error: unknown) => {
      this.#waiting = this.#waiting.filter((job) => !jobs.includes(job));
      for (const { reject } of answers) reject(error);
    };
    const jobs = tasks.map((task, i): Job => ({ task, resolve: answers[i].resolve, fail }));
    const cancel = () => fail(signal!.reason);
    signal?.addEventListener('abort', cancel);
    this.#waiting.push(...jobs);
    this.#start();
    try {
      return await Promise.all(answers.map(({ promise }) => promise));
    } finally {
      signal?.removeEventListener('abort', cancel);
    }
  }

  /** Gives the jobs that wait to the threads that are free. */
  async #start() {
    if (this.#waiting.length === 0) return;
    try {
      const engine = await this.#loadEngine();
      while (this.#waiting.length > 0) {
        const thread = this.#freeThread();
        if (!thread) return;
        const [job] = this.#waiting;
        thread.postMessage(this.#equipped.has(thread) ? job.task : { ...job.task, engine });
        this.#equipped.add(thread);
        this.#threads.set(thread, job);
        this.#waiting.shift();
      }
    } catch (error) {
      for (const job of [...this.#waiting]) job.fail(error);
    }
  }

  #freeThread(): Worker | null {
    for (const [thread, job] of this.#threads) if (!job) return thread;
    return this.#threads.size < this.#count ? this.#open() : null;
  }

  #open(): Worker {
    const thread = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
    this.#threads.set(thread, null);
    thread.onmessage = ({ data: answer }: MessageEvent<string>) => {
      this.#threads.get(thread)?.resolve(answer);
      this.#threads.set(thread, null);
      this.#start();
    };
    // The next job that finds no free thread opens a new one. If a file is missing, this happens once for each run and
    // not without an end.
    thread.onerror = ({ message }) => {
      const job = this.#threads.get(thread);
      thread.terminate();
      this.#threads.delete(thread);
      // Perhaps the engine itself came damaged.
      this.#engine = null;
      job?.fail(new Error(message || 'a thread of the engine did not start'));
      this.#start();
    };
    return thread;
  }

  /** The next run tries again after a failure. */
  #loadEngine(): Promise<ArrayBuffer> {
    this.#engine ??= loadEngine().catch((error) => {
      this.#engine = null;
      throw error;
    });
    return this.#engine;
  }
}

async function loadEngine(): Promise<ArrayBuffer> {
  const response = await fetch(new URL('../../../crates/engine-wasm/pkg/engine_wasm_bg.wasm', import.meta.url));
  if (!response.ok) throw new Error(`the engine is not there: ${response.status}`);
  return response.arrayBuffer();
}
