// One thread of a calculation. It loads the engine once and then answers one task after another.

import { readFileSync } from 'node:fs';
import { parentPort } from 'node:worker_threads';

import { advise, explain, initSync, run } from '../crates/engine-wasm/pkg/engine_wasm.js';

export interface Task {
  /** `explain` is about the one trial with this seed. */
  what: 'run' | 'explain' | 'advise';
  /** An `EngineRequest` as JSON. */
  request: string;
  trials: number;
  seed: bigint;
}

const wasm = new URL('../crates/engine-wasm/pkg/engine_wasm_bg.wasm', import.meta.url);
initSync({ module: readFileSync(wasm) });

parentPort!.on('message', ({ what, request, trials, seed }: Task) => {
  parentPort!.postMessage(what === 'explain' ? explain(request, seed) : { run, advise }[what](request, trials, seed));
});
