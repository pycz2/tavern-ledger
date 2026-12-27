// One thread of a calculation. It loads the engine once and then answers one task after another.

import { readFileSync } from 'node:fs';
import { parentPort } from 'node:worker_threads';

import { explain, initSync, run } from '../crates/engine-wasm/pkg/engine_wasm.js';

export interface Task {
  /** An `EngineRequest` as JSON. */
  request: string;
  /** Null asks for the account of the one trial with this seed. */
  trials: number | null;
  seed: bigint;
}

const wasm = new URL('../crates/engine-wasm/pkg/engine_wasm_bg.wasm', import.meta.url);
initSync({ module: readFileSync(wasm) });

parentPort!.on('message', ({ request, trials, seed }: Task) => {
  parentPort!.postMessage(trials === null ? explain(request, seed) : run(request, trials, seed));
});
