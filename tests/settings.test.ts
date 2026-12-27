// The settings of the page, its address and the calculation that follows them. Here a few lines stand for the browser.

import assert from 'node:assert/strict';
import { before, beforeEach, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { defaultSettings } from '../src/app/state/link.ts';
import {
  calculation, confidence, hasLinkFlaws, isUsual, pageLink, reset, retry, settings, stale, start, update, updateGoal,
} from '../src/app/state/settings.ts';
import type { EngineRequest, Journal } from '../src/model/engine.ts';
import type { EngineRunner } from '../src/model/runner.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const usual = defaultSettings(data);

const page = new EventTarget();
const location = { origin: 'https://example.com', pathname: '/tavern-ledger/', search: '', hash: '' };
const addresses: string[] = [];
/** The addresses that "Back" can return to. */
const pushed: string[] = [];
Object.assign(globalThis, {
  location,
  addEventListener: page.addEventListener.bind(page),
  history: {
    replaceState: (_state: unknown, _title: string, address: string) => {
      addresses.push(address);
      location.hash = address.startsWith('#') ? address : '';
    },
    pushState: (_state: unknown, _title: string, address: string) => pushed.push(address),
  },
});

function openLink(hash: string) {
  location.hash = hash;
  page.dispatchEvent(new Event('hashchange'));
}

let isBroken = false;
let gate = Promise.resolve();
const requests: EngineRequest[] = [];
const runner: EngineRunner = {
  run: async (request, trials) => {
    requests.push(request);
    await gate;
    if (isBroken) throw new Error('broken');
    const packs = new Array<number>(trials).fill(7);
    return [{ packs, byKind: request.packs.map(() => 0), costs: request.prices.map(() => packs) }];
  },
  explain: async () => ({}) as Journal,
  advise: () => new Promise<never>(() => {}),
};

mock.timers.enable({ apis: ['setTimeout'] });
/** Lets everything happen that waits for the engine. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** The time in milliseconds after the last change. */
async function wait(time: number) {
  mock.timers.tick(time);
  await settle();
}

/** It has a flaw: no goal is 0% of the cards. */
const FIRST_LINK = '#v=2017-08-10&sets=ICECROWN&c=75&p=0';
const seenAtOnce: unknown[] = [];

before(() => {
  location.hash = FIRST_LINK;
  start(data, runner);
  seenAtOnce.push(settings.value.version, confidence.value, hasLinkFlaws.value, stale.value, calculation.value.then.kind);
});

/** Every test begins with the first link and its finished answer. */
beforeEach(async () => {
  isBroken = false;
  gate = Promise.resolve();
  update({ collection: null });
  openLink(FIRST_LINK);
  await wait(200);
  requests.length = 0;
  addresses.length = 0;
});

test('first_calculation_starts_at_once', async () => {
  assert.deepEqual(seenAtOnce, ['2017-08-10', 75, true, true, 'waiting']);
  assert.deepEqual([stale.value, calculation.value.status, hasLinkFlaws.value], [false, 'done', true]);
  // Nobody has changed anything, so the address stays, even with its flaw.
  await wait(1000);
  assert.deepEqual([addresses, location.hash], [[], FIRST_LINK]);
});

test('changes_run_once_after_a_pause', async () => {
  const before = calculation.value;
  update({ dust: 'off' });
  await wait(150);
  updateGoal({ percent: 60 });
  await wait(150);
  update({ version: '2018-04-12' });
  await wait(199);
  assert.deepEqual([requests.length, stale.value, addresses.length], [0, true, 0]);
  // The old answer is still there for the page, but only with the mark.
  assert.equal(calculation.value, before);
  assert.equal(hasLinkFlaws.value, false);

  await wait(1);
  assert.equal(stale.value, false);
  assert.deepEqual(addresses, ['#v=2018-04-12&sets=ICECROWN&p=60&dust=off&c=75']);
  assert.equal(requests.length, 4);
  assert.ok(requests.every(({ goal, dust }) => goal.percent === 60 && dust === 'off'));
});

test('retry_does_not_wait_for_the_pause', async () => {
  update({ dust: 'off' });
  await wait(100);
  retry();
  await settle();
  assert.deepEqual([stale.value, calculation.value.status], [false, 'done']);
  const { length } = requests;
  assert.ok(requests.every(({ dust }) => dust === 'off'));
  // The change that waited is in this answer already.
  await wait(200);
  assert.deepEqual([requests.length, stale.value], [length, false]);
});

test('link_pasted_in_the_pause_wins', async () => {
  update({ version: '2018-04-12', dust: 'off' });
  await wait(100);
  openLink('#v=2014-03-11&p=50');
  await wait(199);
  assert.deepEqual([requests.length, stale.value], [0, true]);
  await wait(1);
  assert.equal(stale.value, false);
  assert.ok(requests.length > 0 && requests.every(({ goal, dust }) => goal.percent === 50 && dust === 'extras'));
  // Nothing of the change before gets into the address.
  await wait(1000);
  assert.deepEqual([addresses, location.hash], [[], '#v=2014-03-11&p=50']);
});

test('answer_for_earlier_settings_never_comes', async () => {
  const before = calculation.value;
  const { promise, resolve } = Promise.withResolvers<void>();
  gate = promise;
  update({ dust: 'off' });
  await wait(200);
  assert.equal(requests.length, 1);
  // The engine answers in the pause after the next change.
  update({ dust: 'extras' });
  resolve();
  await settle();
  assert.deepEqual([calculation.value === before, stale.value], [true, true]);
  await wait(200);
  assert.deepEqual([calculation.value === before, stale.value], [false, false]);
});

test('confidence_does_not_run_again', async () => {
  confidence.value = 80;
  assert.equal(stale.value, false);
  // This is a change of the player too, so the note about the link has done its work.
  assert.equal(hasLinkFlaws.value, false);
  await wait(200);
  assert.deepEqual(addresses, ['#v=2017-08-10&sets=ICECROWN&c=80']);
  assert.equal(requests.length, 0);
  // The next link brings another probability and a flaw of its own.
  openLink('#p=0&c=60');
  assert.deepEqual([confidence.value, hasLinkFlaws.value], [60, true]);
});

test('pasted_link_keeps_the_collection', async () => {
  const collection = { cards: {}, dust: 100 };
  update({ collection });
  openLink('#v=2014-03-11&percent=5');
  assert.deepEqual(settings.value, { ...usual, version: '2014-03-11', collection });
  assert.deepEqual([confidence.value, hasLinkFlaws.value, stale.value], [90, true, true]);
  await wait(200);
  assert.deepEqual([stale.value, addresses.length], [false, 0]);

  update({ version: '2014-12-08' });
  confidence.value = 60;
  reset();
  assert.deepEqual(settings.value, { ...usual, collection });
  assert.equal(confidence.value, 90);
  await wait(200);
  // The usual settings need nothing after the path, and "Back" has the ones before.
  assert.deepEqual(addresses, ['#v=2014-12-08&c=60', '/tavern-ledger/']);
  assert.deepEqual(pushed, ['#v=2014-12-08&c=60']);
});

test('place_on_the_page_is_no_link', async () => {
  update({ version: '2018-04-12' });
  await wait(200);
  addresses.length = 0;
  requests.length = 0;
  const before = settings.value;
  openLink('#answer');
  assert.equal(settings.value, before);
  assert.deepEqual([stale.value, hasLinkFlaws.value], [false, false]);
  // The address still says what the page shows, for a reload and for everybody who copies it.
  assert.deepEqual(addresses, ['#v=2018-04-12&sets=ICECROWN&c=75']);
  await wait(200);
  assert.equal(requests.length, 0);
});

test('page_link_is_ahead_of_the_address', () => {
  updateGoal({ percent: 40 });
  assert.equal(pageLink.value, 'https://example.com/tavern-ledger/#v=2017-08-10&sets=ICECROWN&p=40&c=75');
  assert.deepEqual([addresses, isUsual.value], [[], false]);
  reset();
  assert.deepEqual([pageLink.value, isUsual.value], ['https://example.com/tavern-ledger/', true]);
});

test('failed_calculation_can_be_repeated', async (t) => {
  t.mock.method(console, 'error', () => {});
  isBroken = true;
  update({ version: '2018-04-12' });
  await wait(200);
  assert.deepEqual([calculation.value.status, calculation.value.then.kind, stale.value], ['failed', 'waiting', false]);
  isBroken = false;
  retry();
  assert.equal(stale.value, true);
  await settle();
  assert.deepEqual([calculation.value.status, stale.value], ['done', false]);
});
