// The pool of web workers. Node has no such workers, so these tests answer in their place.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

import { WorkerPool } from '../src/app/calc/pool.ts';
import type { Task } from '../src/app/calc/engine.worker.ts';
import type { Batch, EngineRequest } from '../src/model/engine.ts';

const request = { cards: [] } as unknown as EngineRequest;

class FakeWorker {
  static all: FakeWorker[] = [];
  static get alive() {
    return FakeWorker.all.filter(({ isTerminated }) => !isTerminated);
  }

  onmessage?: (event: { data: string }) => void;
  onerror?: (event: { message: string }) => void;
  isTerminated = false;
  tasks: Task[] = [];

  constructor() {
    FakeWorker.all.push(this);
  }

  postMessage(task: Task) {
    this.tasks.push(task);
  }

  terminate() {
    this.isTerminated = true;
  }

  /** Finishes the last task. The answer tells which part it is for. */
  answer() {
    const { trials, seed } = this.tasks.at(-1)!;
    const batch: Batch = { packs: [Number(seed), trials!], byKind: [], costs: [] };
    this.onmessage!({ data: JSON.stringify(batch) });
  }
}

/** What the next downloads of the engine give. Without anything in the list they work. */
let downloads: (() => Promise<Response>)[];
/** How each download so far has treated the store of the browser. */
let caches: (RequestCache | undefined)[];
const download = (_url: URL, init?: RequestInit) => {
  caches.push(init?.cache);
  return downloads.shift()?.() ?? Promise.resolve(new Response('the engine'));
};
const real = { Worker: globalThis.Worker, fetch: globalThis.fetch };

beforeEach(() => {
  FakeWorker.all = [];
  downloads = [];
  caches = [];
  Object.assign(globalThis, { Worker: FakeWorker, fetch: download });
});

afterEach(() => {
  Object.assign(globalThis, real);
});

/** Long enough to load the engine and to give out the jobs. */
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 10));
const seedsOf = ({ tasks }: FakeWorker) => tasks.map(({ seed }) => Number(seed));

test('parts_come_back_in_order', async () => {
  const pool = new WorkerPool(2);
  assert.equal(FakeWorker.all.length, 2);
  const run = pool.run(request, 150, 1n);
  await aMoment();
  const [first, second] = FakeWorker.all;
  assert.deepEqual([first, second].map(seedsOf), [[1], [51]]);
  assert.equal(first.tasks[0].request, JSON.stringify(request));

  second.answer();
  await aMoment();
  assert.deepEqual([first, second].map(seedsOf), [[1], [51, 101]]);
  // Each thread gets the engine once.
  assert.deepEqual(second.tasks.map(({ engine }) => engine?.byteLength), ['the engine'.length, undefined]);
  second.answer();
  first.answer();
  assert.deepEqual(await run, [1, 51, 101].map((seed) => ({ packs: [seed, 50], byKind: [], costs: [] })));
  assert.equal(FakeWorker.all.length, 2);
});

test('error_of_the_engine_is_an_answer', async () => {
  const pool = new WorkerPool(1);
  const run = pool.run(request, 1, 1n);
  await aMoment();
  const error = { kind: 'unreachable', details: { missingCopies: 2 } };
  FakeWorker.all[0].onmessage!({ data: JSON.stringify({ error }) });
  assert.deepEqual(await run, error);
});

test('account_of_one_trial_is_one_task', async () => {
  const pool = new WorkerPool(2);
  const account = pool.explain(request, 77n);
  await aMoment();
  const [thread, other] = FakeWorker.all;
  assert.deepEqual([thread.tasks[0].what, thread.tasks[0].seed, other.tasks.length], ['explain', 77n, 0]);
  thread.onmessage!({ data: JSON.stringify({ bought: [5] }) });
  assert.deepEqual(await account, { bought: [5] });

  const failed = pool.explain(request, 78n);
  await aMoment();
  thread.onmessage!({ data: JSON.stringify({ error: { kind: 'unreachable', details: { missingCopies: 2 } } }) });
  await assert.rejects(failed, /unreachable/);
});

test('cancelled_run_leaves_the_queue', async () => {
  const pool = new WorkerPool(1);
  const [thread] = FakeWorker.all;
  await assert.rejects(pool.run(request, 50, 1n, AbortSignal.abort()), { name: 'AbortError' });

  const controller = new AbortController();
  const cancelled = pool.run(request, 500, 1n, controller.signal);
  await aMoment();
  controller.abort();
  const next = pool.run(request, 50, 7000n);
  await assert.rejects(cancelled, { name: 'AbortError' });
  // The thread is still busy with the first part. Nobody takes this answer.
  assert.deepEqual(seedsOf(thread), [1]);
  thread.answer();
  await aMoment();
  assert.deepEqual(seedsOf(thread), [1, 7000]);
  thread.answer();
  assert.deepEqual(await next, [{ packs: [7000, 50], byKind: [], costs: [] }]);
});

test('broken_thread_is_replaced', async () => {
  downloads = [async () => new Response('damaged')];
  const pool = new WorkerPool(1);
  const [broken] = FakeWorker.all;
  const run = pool.run(request, 500, 1n);
  const other = pool.run(request, 50, 7000n);
  await aMoment();
  broken.onerror!({ message: 'out of memory' });
  await assert.rejects(run, /out of memory/);
  await aMoment();
  // The other parts of the failed run do not start. The run after it goes on in a new thread.
  assert.ok(broken.isTerminated);
  assert.equal(FakeWorker.all.length, 2);
  assert.deepEqual(seedsOf(FakeWorker.all[1]), [7000]);
  // The file could be the reason, so it is downloaded again.
  const engines = [broken, FakeWorker.all[1]].map(({ tasks }) => new TextDecoder().decode(tasks[0].engine));
  assert.deepEqual(engines, ['damaged', 'the engine']);
  // The browser can have kept the damaged file, so the second one comes from the site itself.
  assert.deepEqual(caches, ['default', 'reload']);
  FakeWorker.all[1].answer();
  assert.equal((await other as Batch[]).length, 1);
});

test('threads_that_never_start_fail_each_run_once', async () => {
  const pool = new WorkerPool(3);
  // Without the file of the thread the browser reports an error without a message.
  for (const thread of FakeWorker.all) thread.onerror!({ message: '' });
  await aMoment();
  assert.equal(FakeWorker.alive.length, 0);

  const run = pool.run(request, 500, 1n);
  await aMoment();
  assert.equal(FakeWorker.alive.length, 3);
  for (const thread of FakeWorker.alive) thread.onerror!({ message: '' });
  await assert.rejects(run, /did not start/);
  await aMoment();
  assert.equal(FakeWorker.all.length, 6);
  // The threads that broke first never got the engine, so it is not to blame.
  assert.equal(caches.length, 1);
});

test('threads_that_break_together_share_one_download', async () => {
  const pool = new WorkerPool(3);
  const run = assert.rejects(pool.run(request, 500, 1n), /damaged/);
  const other = pool.run(request, 300, 7000n);
  await aMoment();
  for (const thread of [...FakeWorker.all]) {
    thread.onerror!({ message: 'damaged' });
    await aMoment();
  }
  await run;
  assert.deepEqual(caches, ['default', 'reload']);
  for (let round = 0; round < 2; round++) {
    for (const thread of FakeWorker.alive) thread.answer();
    await aMoment();
  }
  assert.equal((await other as Batch[]).length, 6);
});

test('browser_without_threads_fails_the_run', async () => {
  // Without this class the page must still open, or nobody can say what is wrong.
  Object.assign(globalThis, { Worker: undefined });
  const pool = new WorkerPool(2);
  await assert.rejects(pool.run(request, 50, 1n), TypeError);
  Object.assign(globalThis, { Worker: FakeWorker });
  const run = pool.run(request, 50, 1n);
  await aMoment();
  FakeWorker.all[0].answer();
  assert.equal((await run as Batch[]).length, 1);
});

test('engine_that_did_not_load_is_loaded_again', async () => {
  const offline = () => Promise.reject(new TypeError('no network'));
  downloads = [offline, offline, async () => new Response('', { status: 404 })];
  const pool = new WorkerPool(1);
  await aMoment();
  await assert.rejects(pool.run(request, 50, 1n), /no network/);
  await assert.rejects(pool.run(request, 50, 1n), /404/);
  assert.equal(FakeWorker.all[0].tasks.length, 0);
  const run = pool.run(request, 50, 1n);
  await aMoment();
  FakeWorker.all[0].answer();
  assert.equal((await run as Batch[]).length, 1);
  assert.deepEqual(caches, ['default', 'reload', 'reload', 'reload']);
});

test('closed_pool_leaves_nobody_waiting', async () => {
  const pool = new WorkerPool(2);
  const run = pool.run(request, 500, 1n);
  await aMoment();
  pool.close();
  await assert.rejects(run, /closed/);
  assert.equal(FakeWorker.alive.length, 0);
});
