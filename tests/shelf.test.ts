// The lists in the window of the collection.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { find, setsOfGoal, shelfOf, sorted } from '../src/app/collection/shelf.ts';
import { defaultSettings } from '../src/app/state/link.ts';
import { loadData } from '../tools/data/load.ts';
import enCards from '../data/names/cards-en.json' with { type: 'json' };
import jaCards from '../data/names/cards-ja.json' with { type: 'json' };
import ruCards from '../data/names/cards-ru.json' with { type: 'json' };
import enNames from '../data/names/en.json' with { type: 'json' };
import jaNames from '../data/names/ja.json' with { type: 'json' };
import ruNames from '../data/names/ru.json' with { type: 'json' };

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const shelf = shelfOf(data);
const names: Record<number, string> = enCards;

test('cards_are_found_by_a_part_of_the_name', () => {
  const search = (text: string) => find(text, shelf, names, enNames);
  assert.ok(search('  BIG game').cards.some(({ id }) => names[id] === 'Big Game Hunter'));
  assert.ok(search('Y’Shaarj').cards.some(({ id }) => names[id].startsWith("Y'Shaarj")));
  // The beginning of a name counts more.
  const found = search('ragnaros').cards.map(({ id }) => names[id].toLowerCase().startsWith('ragnaros'));
  assert.deepEqual(found, found.toSorted((a, b) => Number(b) - Number(a)));
  assert.deepEqual(search('frozen thr').sets, ['ICECROWN']);
  assert.deepEqual(search(' '), { sets: [], cards: [] });
  assert.deepEqual(search('no such card'), { sets: [], cards: [] });
  // Before the names are there, the sets are found.
  assert.deepEqual(find('frozen thr', shelf, null, enNames), { sets: ['ICECROWN'], cards: [] });
  // The game writes no ё.
  assert.ok(find('тёмн', shelf, ruCards, ruNames).cards.length > 0);
});

test('a_mark_that_makes_another_letter_counts', () => {
  const japanese: Record<number, string> = jaCards;
  const found = find('ド', shelf, japanese, jaNames).cards.map(({ id }) => japanese[id]);
  assert.ok(found.length > 0);
  assert.deepEqual(found.filter((name) => !name.normalize('NFC').includes('ド')), []);
});

test('cards_stand_as_in_the_game', () => {
  const cards = sorted(shelf.get('ICECROWN')!, names, enNames, 'en');
  assert.deepEqual([...new Set(cards.map(({ rarity }) => rarity))], ['common', 'rare', 'epic', 'legendary']);
  const commons = cards.filter(({ rarity }) => rarity === 'common');
  assert.deepEqual([...new Set(commons.map(({ classes }) => classes[0]))],
    ['DRUID', 'HUNTER', 'MAGE', 'PALADIN', 'PRIEST', 'ROGUE', 'SHAMAN', 'WARLOCK', 'WARRIOR', 'NEUTRAL']);
  const neutral = commons.filter(({ classes }) => classes[0] === 'NEUTRAL').map(({ id }) => names[id]);
  assert.deepEqual(neutral, neutral.toSorted(new Intl.Collator('en').compare));
});

test('sets_of_the_goal', () => {
  const settings = defaultSettings(data);
  const ofGoal = (version: string, sets: 'all' | 'standard' | string[]) =>
    [...setsOfGoal(data, { ...settings, version, goal: { ...settings.goal, sets } }, shelf)].sort();
  assert.deepEqual(ofGoal('2017-08-10', ['ICECROWN']), ['ICECROWN']);
  // The cards of this set went back into others.
  assert.deepEqual(ofGoal('2018-12-04', ['HOF']), ['EXPERT1', 'LEGACY']);
  assert.deepEqual(ofGoal(settings.version, 'all'), [...shelf.keys()].sort());
});
