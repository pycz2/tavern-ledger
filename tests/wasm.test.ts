// The WebAssembly build of the engine, as the website and the tools load it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';

let run: (requestJson: string, trials: number, seed: bigint) => string;

before(async () => {
  try {
    const engine = await import('../crates/engine-wasm/pkg/engine_wasm.js');
    const wasm = new URL('../crates/engine-wasm/pkg/engine_wasm_bg.wasm', import.meta.url);
    engine.initSync({ module: readFileSync(wasm) });
    run = engine.run;
  } catch (cause) {
    throw new Error('cannot load the WebAssembly package, run `npm run build:wasm` first', { cause });
  }
});

function fixture(name: string): string {
  return readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
}

/** The reason of an `invalid-request` answer. */
function rejection(requestJson: string): string {
  const { error } = JSON.parse(run(requestJson, 1, 1n));
  assert.equal(error.kind, 'invalid-request');
  return error.details;
}

test('answers like the native build', () => {
  assert.equal(run(fixture('request-small.json'), 200, 42n), fixture('batch-small.json'));
});

test('rejects broken JSON', () => {
  assert.match(rejection('{"cards": ['), /EOF/);
  assert.match(rejection(''), /EOF/);
  assert.match(rejection('['.repeat(100_000)), /./);
});

test('rejects JSON of a wrong shape', () => {
  assert.match(rejection('{}'), /missing field `cards`/);
  assert.match(rejection('null'), /invalid type/);
});

test('rejects a request that the engine cannot accept', () => {
  const request = JSON.parse(fixture('request-small.json'));
  request.goal.percent = 0;
  assert.match(rejection(JSON.stringify(request)), /percent/);
});

test('rejects a negative number of trials', () => {
  // WebAssembly reads -1 as 4294967295.
  const { error } = JSON.parse(run(fixture('request-small.json'), -1, 1n));
  assert.equal(error.kind, 'invalid-request');
  assert.match(error.details, /trials/);
});

test('says how many copies are out of reach', () => {
  const request = JSON.parse(fixture('request-small.json'));
  // No pack holds this card, and it cannot be crafted.
  request.cards.push({ ...request.cards[0], craftable: false, owned: [0, 0, 0] });
  assert.deepEqual(JSON.parse(run(JSON.stringify(request), 1, 1n)), {
    error: { kind: 'unreachable', details: { missingCopies: 2 } },
  });
});
