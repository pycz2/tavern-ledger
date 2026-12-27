// The collection of the player: its file, how full the sets are, and quick changes of many cards.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { Collection } from '../src/model/buildRequest.ts';
import {
  cardsToMark, collectionAddress, copiesOf, dataAddress, isEmpty, leastCopies, NO_COLLECTION, pageAddress, readCollection, totals,
  understand, withCopies, withCount, without, writeCollection,
} from '../src/model/collection.ts';
import { momentOf } from '../src/model/data.ts';
import type { CardSpan } from '../src/model/types.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const now = momentOf(data, data.versions.at(-1)!.id, 'now')!;
const cardsOf = (set: string, rarity: CardSpan['rarity']) =>
  cardsToMark(data, now).filter((card) => card.set === set && card.rarity === rarity);
const commons = cardsOf('ICECROWN', 'common');

function read(content: object) {
  const file = readCollection(JSON.stringify(content));
  assert.ok(file !== 'not-a-collection');
  return file;
}

/** Copies of all cards together, as they count for a goal. */
const sum = (collection: Collection, cards: CardSpan[]) =>
  cards.reduce((sum, card) => sum + Math.min(copiesOf(collection, card.id), card.rarity === 'legendary' ? 1 : 2), 0);

test('round_trip', () => {
  const collection: Collection = { cards: { 1656: [1, 0, 1, 1], 138: [5, 2, 0, 0] }, dust: 1234 };
  assert.deepEqual(readCollection(writeCollection(collection)), { collection, ignored: 0 });
  assert.deepEqual(readCollection(writeCollection(NO_COLLECTION)), { collection: NO_COLLECTION, ignored: 0 });
  // The names of HSReplay, so that other programs can read the file.
  assert.deepEqual(JSON.parse(writeCollection(collection)),
    { collection: { 138: [5, 2, 0, 0], 1656: [1, 0, 1, 1] }, dust: 1234 });
});

test('old_files_have_two_numbers', () => {
  assert.deepEqual(read({ collection: { 138: [2, 1] } }), { collection: { cards: { 138: [2, 1, 0, 0] }, dust: 0 }, ignored: 0 });
});

test('other_fields_do_no_harm', () => {
  const file = read({
    collection: { 138: [0, 0, 0, 0], 1656: [1, 0, 0, 0] }, dust: 5, gold: 10, lastModified: '2026-12-01', cardbacks: [1], favoriteHeroes: {},
  });
  // A card without copies says nothing.
  assert.deepEqual(file, { collection: { cards: { 1656: [1, 0, 0, 0] }, dust: 5 }, ignored: 0 });
});

test('bad_entries_are_ignored', () => {
  const bad = { 1: [1.5, 0], 2: [-1, 0], 4: ['1', 0], 5: 'two', 6: null, 7: [], 8: { 0: 1 }, name: [1, 0], '-9': [1, 0], 0: [1, 0] };
  assert.deepEqual(read({ collection: { ...bad, 138: [2, 0, 0, 0] }, dust: 7 }),
    { collection: { cards: { 138: [2, 0, 0, 0] }, dust: 7 }, ignored: Object.keys(bad).length });
  for (const dust of [-1, 1.5, '100', null]) {
    assert.deepEqual(read({ collection: { 138: [2, 0] }, dust }).collection.dust, 0, String(dust));
    assert.equal(read({ collection: { 138: [2, 0] }, dust }).ignored, 1, String(dust));
  }
});

test('too_many_copies_are_as_many_as_fit', () => {
  assert.deepEqual(read({ collection: { 138: [256, 0], 9: [1, 1000] }, dust: 10_000_000 }),
    { collection: { cards: { 138: [255, 0, 0, 0], 9: [1, 255, 0, 0] }, dust: 9_999_999 }, ignored: 0 });
});

test('not_a_collection', () => {
  for (const text of ['', ' ', '{', 'null', '7', '"collection"', '[]', '{}', '{"collection":[]}', '{"collection":null}', '{"collection":7}']) {
    assert.equal(readCollection(text), 'not-a-collection', text);
  }
});

test('totals_by_set', () => {
  const [first, second] = commons;
  const legendary = cardsOf('ICECROWN', 'legendary')[0];
  const collection: Collection = {
    // No more than fit in a deck, and copies of every kind count. The last card is unknown.
    cards: { [first.id]: [5, 0, 0, 0], [second.id]: [0, 1, 0, 0], [legendary.id]: [0, 0, 1, 1], 999999: [2, 0, 0, 0] }, dust: 0,
  };
  const all = totals(data, collection, now);
  assert.deepEqual(all.get('ICECROWN'), {
    common: { copies: 3, most: 98 }, rare: { copies: 0, most: 72 }, epic: { copies: 0, most: 54 }, legendary: { copies: 1, most: 23 },
  });
  assert.equal(all.get('GVG')!.common.copies, 0);
  // Nobody collects what every player gets for free.
  assert.ok(!all.has('EVENT') && !all.has('DEMON_HUNTER_INITIATE'));
  assert.deepEqual(totals(data, null, now).get('ICECROWN')!.common, { copies: 0, most: 98 });
});

test('with_copies_is_even', () => {
  const some = withCopies(NO_COLLECTION, commons, 40);
  assert.equal(sum(some, commons), 40);
  assert.equal(Object.keys(some.cards).length, 40);
  const more = withCopies(some, commons, 60);
  assert.equal(sum(more, commons), 60);
  // Every card has one copy before any has two.
  assert.deepEqual(new Set(commons.map(({ id }) => copiesOf(more, id))), new Set([1, 2]));
  assert.deepEqual(withCopies(more, commons, 40), some);
  assert.deepEqual(withCopies(more, commons, 0), NO_COLLECTION);
  assert.equal(sum(withCopies(some, commons, 1000), commons), 98);

  // A goal can have the cards of one class, so no class may get everything.
  const share = (name: string) => {
    const ofClass = commons.filter(({ classes }) => classes.includes(name));
    return sum(some, ofClass) / (2 * ofClass.length);
  };
  for (const name of ['NEUTRAL', 'MAGE', 'WARRIOR', 'DRUID']) assert.ok(share(name) >= 0.2 && share(name) <= 0.5, `${name}: ${share(name)}`);
});

test('with_copies_leaves_the_rest_alone', () => {
  const [first, second, third] = commons;
  const collection: Collection = {
    cards: { [first.id]: [5, 0, 0, 0], [second.id]: [2, 2, 0, 1], [third.id]: [0, 1, 0, 0], 999999: [1, 0, 0, 0] }, dust: 50,
  };
  const more = withCopies(collection, commons, 90);
  assert.equal(sum(more, commons), 90);
  assert.deepEqual([more.dust, more.cards[999999], more.cards[first.id], more.cards[second.id]],
    [50, [1, 0, 0, 0], [5, 0, 0, 0], [2, 2, 0, 1]]);
  // Golden and signature copies are no guess, so they stay: these are the least. Under them normal ones change nothing.
  const least = withCopies(collection, commons, 0);
  assert.equal(sum(least, commons), 3);
  assert.equal(leastCopies(collection, commons), 3);
  assert.deepEqual(least.cards, { [second.id]: [2, 2, 0, 1], [third.id]: [0, 1, 0, 0], 999999: [1, 0, 0, 0] });
  assert.equal(withCopies(collection, commons, 5), collection);
});

test('single_cards', () => {
  const one = withCount(NO_COLLECTION, 138, 'golden', 2);
  assert.deepEqual(one.cards, { 138: [0, 2, 0, 0] });
  assert.deepEqual(withCount(withCount(one, 138, 'signature', 1), 138, 'normal', 1).cards, { 138: [1, 2, 0, 1] });
  const none = withCount(one, 138, 'golden', 0);
  assert.deepEqual(none, NO_COLLECTION);
  assert.ok(isEmpty(none) && isEmpty(null) && !isEmpty(one) && !isEmpty({ cards: {}, dust: 1 }));
  assert.deepEqual(without({ cards: { 138: [1, 1, 1, 1], 9: [1, 0, 0, 0] }, dust: 3 }, [{ id: 138 }]), { cards: { 9: [1, 0, 0, 0] }, dust: 3 });
});

test('collection_address', () => {
  const address = { region: 2, account: '12345678' };
  for (const text of [
    'https://hsreplay.net/collection/2/12345678/', 'http://www.hsreplay.net/collection/2/12345678', 'hsreplay.net/collection/2/12345678/',
    '  HSReplay.net/collection/2/12345678/\n', 'https://hsreplay.net/collection/2/12345678/?hl=ru&utm_source=x#ownedBy=2',
    'https://hsreplay.net/ru/collection/2/12345678/', 'https://hsreplay.net/pt-br/collection/2/12345678/',
    'https://hsreplay.net/api/v1/collection/?region=2&account_lo=12345678&format=json',
    'https://hsreplay.net/api/v1/collection/?account_lo=12345678&region=2',
    // With the words, quotes and brackets around it that come along from a message.
    'My collection: https://hsreplay.net/collection/2/12345678/ (all sets)', '<https://hsreplay.net/collection/2/12345678/>',
    '"https://hsreplay.net/collection/2/12345678/"', '[mine](https://hsreplay.net/collection/2/12345678/)',
    'view-source:https://hsreplay.net/api/v1/collection/?region=2&account_lo=12345678&format=json',
    'Look at hsreplay.net/collection/2/12345678.',
  ]) assert.deepEqual(collectionAddress(text), address, text);
  for (const text of [
    '', 'https://hsreplay.net/collection/mine/', 'https://hsreplay.net/collection/2/', 'https://hsreplay.net/collection/9/12345678/',
    'https://hsreplay.net/collection/2/0/', 'https://hsreplay.net/collection/2/12a/', 'https://hsreplay.net.example.com/collection/2/12345678/',
    'https://example.com/hsreplay.net/collection/2/12345678/',
    'https://nothsreplay.net/collection/2/12345678/', 'https://hsreplay.net/api/v1/collection/?region=2',
    'https://hsreplay.net/cards/2/12345678/', 'javascript:alert(1)', '{"collection":{}}', 'https://',
  ]) assert.equal(collectionAddress(text), null, text);
  assert.equal(dataAddress(address), 'https://hsreplay.net/api/v1/collection/?region=2&account_lo=12345678&format=json');
  for (const link of [dataAddress(address), pageAddress(address)]) assert.deepEqual(collectionAddress(link), address);
});

test('pasted_text_is_understood', () => {
  const kind = (text: string) => understand(text).kind;
  assert.deepEqual(understand('hsreplay.net/collection/2/12345678/'), { kind: 'link', address: { region: 2, account: '12345678' } });
  const json = '{"collection":{"138":[2,0,0,0]},"dust":7}';
  const file = { kind: 'collection', collection: { cards: { 138: [2, 0, 0, 0] }, dust: 7 }, ignored: 0 };
  // Some browsers put words of their own around the data.
  for (const text of [json, `Pretty-print\n${json}\n`, `<html><body><pre>${json}</pre></body></html>`, `\uFEFF${json}`]) {
    assert.deepEqual(understand(text), file, text);
  }
  for (const text of ['https://hsreplay.net/collection/mine/', 'hsreplay.net/ru/collection/mine?hl=ru']) assert.equal(kind(text), 'no-number', text);
  for (const text of [
    '<!DOCTYPE html><html><head><title>Just a moment...</title></head></html>',
    'hsreplay.net\nPerforming security verification\nRay ID: 9f0\nPerformance and Security by Cloudflare',
    '{"detail":"Not found."}', '{"collection":null}',
  ]) assert.equal(kind(text), 'closed', text);
  for (const text of ['', 'Fireball', '{', '[1]', 'https://example.com/']) assert.equal(kind(text), 'unreadable', text);
});
