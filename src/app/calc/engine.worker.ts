// One thread of a calculation: it answers one task after another. An error here ends the thread for the pool.

import { advise, explain, initSync, run } from '../../../crates/engine-wasm/pkg/engine_wasm.js';

export interface Task {
  /**
   * The WebAssembly file, only in the first task of a thread. The page downloads it once for all threads, but each of
   * them compiles it: WebKit 27 often crashes when threads share a compiled `WebAssembly.Module`.
   */
  engine?: ArrayBuffer;
  /** `explain` is about the one trial with this seed. */
  what: 'run' | 'explain' | 'advise';
  /** An `EngineRequest` as JSON. */
  request: string;
  trials: number;
  seed: bigint;
}

self.onmessage = ({ data: { engine, what, request, trials, seed } }: MessageEvent<Task>) => {
  if (engine) initSync({ module: engine });
  self.postMessage(what === 'explain' ? explain(request, seed) : { run, advise }[what](request, trials, seed));
};

self.onmessageerror = () => {
  throw new Error('the thread could not read its task');
};
