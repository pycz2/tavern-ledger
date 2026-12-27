// Runs the engine in several web workers. Their number does not change the answer.

import type { Advice, Batch, EngineError, EngineRequest, Journal } from '../../model/engine.ts';
import type { EngineRunner } from '../../model/runner.ts';
import { joinAdvice, joinParts, readJournal, splitTrials } from '../../model/trials.ts';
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
  /** The download from which each thread has got the engine with its first job. */
  readonly #equipment = new WeakMap<Worker, Promise<ArrayBuffer>>();
  #waiting: Job[] = [];
  #engine: Promise<ArrayBuffer> | null = null;
  #cache: RequestCache = 'default';

  constructor(count: number) {
    this.#count = count;
    // The engine and the threads get ready while the page downloads the data. The first run reports what fails here.
    this.#loadEngine().catch(() => {});
    try {
      while (this.#threads.size < count) this.#open();
    } catch {
      // This browser has no threads. The page opens all the same.
    }
  }

  async run(
    request: EngineRequest, trials: number, seed: bigint, signal?: AbortSignal,
  ): Promise<Batch[] | EngineError> {
    signal?.throwIfAborted();
    const text = JSON.stringify(request);
    // A thread cannot stop in the middle of a part, so the parts are as small as they may be. After a cancelled run
    // the threads are soon free for the next one.
    const parts = splitTrials(trials, seed, Infinity).map((part): Task => ({ what: 'run', request: text, ...part }));
    return joinParts(await this.#do(parts, signal));
  }

  async explain(request: EngineRequest, seed: bigint, signal?: AbortSignal): Promise<Journal> {
    signal?.throwIfAborted();
    const task: Task = { what: 'explain', request: JSON.stringify(request), trials: 1, seed };
    const [answer] = await this.#do([task], signal);
    return readJournal(answer);
  }

  /** The player waits for it with a pack in the hand, so it goes before the parts of a longer calculation. */
  async advise(request: EngineRequest, trials: number, seed: bigint, signal?: AbortSignal): Promise<Advice> {
    signal?.throwIfAborted();
    const text = JSON.stringify(request);
    const parts = splitTrials(trials, seed, 2 * this.#count).map((part): Task => ({ what: 'advise', request: text, ...part }));
    return joinAdvice(await this.#do(parts, signal, true));
  }

  close(): void {
    for (const thread of this.#threads.keys()) thread.terminate();
    const jobs = [...this.#threads.values(), ...this.#waiting];
    this.#threads.clear();
    for (const job of jobs) job?.fail(new Error('the pool is closed'));
  }

  async #do(tasks: Task[], signal?: AbortSignal, isUrgent = false): Promise<string[]> {
    const answers = tasks.map(() => Promise.withResolvers<string>());
    const fail = (error: unknown) => {
      this.#waiting = this.#waiting.filter((job) => !jobs.includes(job));
      for (const { reject } of answers) reject(error);
    };
    const jobs = tasks.map((task, i): Job => ({ task, resolve: answers[i].resolve, fail }));
    const cancel = () => fail(signal!.reason);
    signal?.addEventListener('abort', cancel);
    if (isUrgent) this.#waiting.unshift(...jobs);
    else this.#waiting.push(...jobs);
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
      const download = this.#loadEngine();
      const engine = await download;
      while (this.#waiting.length > 0) {
        const thread = this.#freeThread();
        if (!thread) return;
        const [job] = this.#waiting;
        if (this.#equipment.has(thread)) {
          thread.postMessage(job.task);
        } else {
          thread.postMessage({ ...job.task, engine });
          this.#equipment.set(thread, download);
        }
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
      // Perhaps the engine itself came damaged. The other threads with the same copy can break after this one, when a
      // new copy is already on its way.
      if (this.#equipment.get(thread) === this.#engine) this.#engine = null;
      job?.fail(new Error(message || 'a thread of the engine did not start'));
      this.#start();
    };
    return thread;
  }

  /** The next run tries again after a failure. */
  #loadEngine(): Promise<ArrayBuffer> {
    this.#engine ??= loadEngine(this.#cache).catch((error) => {
      this.#engine = null;
      throw error;
    });
    // Every later download comes after a failure, and the browser could have kept the file that caused it.
    this.#cache = 'reload';
    return this.#engine;
  }
}

async function loadEngine(cache: RequestCache): Promise<ArrayBuffer> {
  const response = await fetch(new URL('../../../crates/engine-wasm/pkg/engine_wasm_bg.wasm', import.meta.url), { cache });
  if (!response.ok) throw new Error(`the engine is not there: ${response.status}`);
  return response.arrayBuffer();
}
