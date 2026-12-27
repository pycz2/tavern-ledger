// One thread of a calculation: it answers one task after another. An error here ends the thread for the pool.

import { explain, initSync, run } from '../../../crates/engine-wasm/pkg/engine_wasm.js';

export interface Task {
  /**
   * The WebAssembly file, only in the first task of a thread. The page downloads it once for all threads, but each of
   * them compiles it: WebKit 27 often crashes when threads share a compiled `WebAssembly.Module`.
   */
  engine?: ArrayBuffer;
  /** An `EngineRequest` as JSON. */
  request: string;
  /** Null asks for the account of the one trial with this seed. */
  trials: number | null;
  seed: bigint;
}

self.onmessage = ({ data: { engine, request, trials, seed } }: MessageEvent<Task>) => {
  if (engine) initSync({ module: engine });
  self.postMessage(trials === null ? explain(request, seed) : run(request, trials, seed));
};

self.onmessageerror = () => {
  throw new Error('the thread could not read its task');
};
