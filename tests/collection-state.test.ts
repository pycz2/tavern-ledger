// How the page keeps the collection. A few lines stand for the browser.

import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  address, before, clear, edit, editMany, isKept, loadFile, news, openCollection, receive, takeBack,
} from '../src/app/state/collection.ts';
import { settings, start } from '../src/app/state/settings.ts';
import { NO_COLLECTION, withCount, writeCollection } from '../src/model/collection.ts';
import { loadData } from '../tools/data/load.ts';

const KEY = 'tavern-ledger.collection';
const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const page = new EventTarget();
const stored = new Map<string, string>();
let isFull = false;
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, text: string) => {
      if (isFull) throw new Error('full');
      stored.set(key, text);
    },
    removeItem: (key: string) => stored.delete(key),
  },
});
Object.assign(globalThis, {
  location: { origin: '', pathname: '/', search: '', hash: '' },
  addEventListener: page.addEventListener.bind(page),
  history: { replaceState() {} },
});
mock.timers.enable({ apis: ['setTimeout'] });

const one = withCount(NO_COLLECTION, 138, 'normal', 1);
const two = withCount(one, 9, 'golden', 1);
const shown = () => settings.value.collection;
/** Another tab writes, and this one hears of it at once or not yet. */
function writeElsewhere(text: string | null, isHeard: boolean) {
  if (text === null) stored.delete(KEY);
  else stored.set(KEY, text);
  if (isHeard) page.dispatchEvent(Object.assign(new Event('storage'), { key: KEY }));
}

stored.set(KEY, writeCollection(one));
const never = () => new Promise<never>(() => {});
start(data, { run: never, explain: never, advise: never }, openCollection());

beforeEach(() => {
  isFull = false;
  edit(() => one);
});

test('the_last_visit_comes_back', () => {
  assert.deepEqual(openCollection(), one);
  assert.deepEqual(shown(), one);
});

test('every_change_is_kept_at_once', () => {
  edit((collection) => withCount(collection, 9, 'golden', 1));
  assert.deepEqual(shown(), two);
  assert.equal(stored.get(KEY), writeCollection(two));
  edit(() => NO_COLLECTION);
  assert.equal(shown(), null);
  assert.equal(stored.has(KEY), false);
});

test('large_changes_can_be_taken_back', () => {
  editMany(() => NO_COLLECTION, { kind: 'cleared' });
  assert.equal(shown(), null);
  takeBack();
  assert.deepEqual([shown(), before.value, news.value?.kind], [one, undefined, 'back']);
  assert.equal(stored.get(KEY), writeCollection(one));
  // After a later change the old collection would take that one away too.
  editMany(() => NO_COLLECTION, { kind: 'cleared' });
  edit(() => two);
  assert.deepEqual([before.value, news.value], [undefined, null]);
});

test('a_bad_file_changes_nothing', async () => {
  for (const [text, kind] of [['{', 'unreadable'], ['', 'unreadable'], ['{"collection":{}}', 'nothing-inside'], ['{"collection":{"9":"x"}}', 'nothing-inside']]) {
    await loadFile(new Blob([text]));
    assert.deepEqual([shown(), news.value?.kind, before.value], [one, kind, undefined], text);
  }
  await loadFile(new Blob(['{"collection":{"9":[0,1],"138":[1,0],"7":"x"}}']));
  assert.deepEqual([shown(), news.value, before.value], [two, { kind: 'loaded', ignored: 1 }, one]);
});

test('the_link_is_remembered_until_all_is_cleared', () => {
  const link = { region: 2, account: '12345678' };
  assert.equal(receive('hsreplay.net/collection/2/12345678'), 'link');
  assert.deepEqual([address.value, shown()], [link, one]);
  address.value = null;
  openCollection();
  assert.deepEqual(address.value, link);
  clear();
  assert.deepEqual([address.value, shown(), stored.size], [null, null, 0]);
  takeBack();
  assert.deepEqual([address.value, shown()], [link, one]);
  // An update of the cards has nothing to do with the link.
  receive('{"collection":{"9":[0,1]}}');
  takeBack();
  assert.deepEqual([address.value, shown()], [link, one]);
  clear();
});

test('a_newer_link_stays', () => {
  receive('hsreplay.net/collection/2/12345678');
  clear();
  receive('hsreplay.net/collection/1/87654321');
  takeBack();
  assert.deepEqual([address.value, shown()], [{ region: 1, account: '87654321' }, one]);
  clear();
});

test('another_tab_is_followed', () => {
  writeElsewhere(writeCollection(two), true);
  assert.deepEqual([shown(), news.value?.kind], [two, 'other-tab']);
  writeElsewhere(null, true);
  assert.equal(shown(), null);
  // The change comes on top of what the other tab did.
  writeElsewhere(writeCollection(one), false);
  edit((collection) => withCount(collection, 9, 'golden', 1));
  assert.deepEqual([shown(), news.value?.kind], [two, 'other-tab']);
});

test('without_storage_the_page_still_works', () => {
  isFull = true;
  edit(() => two);
  assert.equal(isKept.value, false);
  edit((collection) => withCount(collection, 9, 'golden', 0));
  assert.deepEqual(shown(), one);
  isFull = false;
  edit(() => two);
  assert.deepEqual([isKept.value, stored.get(KEY)], [true, writeCollection(two)]);
});
