// The versions, the sets and the card history in `data/`. Needs no network and no `.cache/`.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { cardsAt } from '../src/model/data.ts';
import type { CardSpan, Data, Rarity, Version } from '../src/model/types.ts';
import { SET_CORRECTIONS } from '../tools/data/corrections.ts';
import { loadBuildChanges, loadData } from '../tools/data/load.ts';
import { type BuildChanges, versionOn } from '../tools/data/timeline.ts';
import { mismatchedVersions, unexplainedChanges, validate } from '../tools/data/validate.ts';

const dir = fileURLToPath(new URL('../data/', import.meta.url));
const data = loadData(dir);
const builds = loadBuildChanges(dir);

function on(date: string): CardSpan[] {
  return cardsAt(data, versionOn(data.versions, date));
}

function inSet(cards: CardSpan[], set: string): CardSpan[] {
  return cards.filter((card) => card.set === set);
}

/** Number of common, rare, epic and legendary cards. */
function sizes(cards: CardSpan[]): number[] {
  const rarities: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
  return rarities.map((rarity) => cards.filter((card) => card.rarity === rarity).length);
}

function ids(cards: CardSpan[]): number[] {
  return cards.map((card) => card.id);
}

test('set_sizes', () => {
  const latest = cardsAt(data, data.versions.length - 1);
  assert.deepEqual(sizes(inSet(latest, 'GVG')), [40, 37, 26, 20]);
  assert.deepEqual(sizes(inSet(latest, 'TITANS')), [69, 55, 28, 31]);
});

test('mini_set_sizes', () => {
  const sizesOf = (set: string) => sizes(data.cards.filter((card) => card.set === set && card.mini));
  for (const set of ['DARKMOON_FAIRE', 'THE_BARRENS', 'STORMWIND', 'ALTERAC_VALLEY', 'THE_SUNKEN_CITY', 'REVENDRETH']) {
    assert.deepEqual(sizesOf(set), [16, 14, 1, 4], set);
  }
  assert.deepEqual(sizesOf('WHIZBANGS_WORKSHOP'), [16, 17, 1, 4]);
  assert.deepEqual(sizesOf('ESCAPEFROM_VIOLET_HOLD'), [8, 8, 9, 4]);
});

test('history', () => {
  const sets = new Set(on('2014-12-08').map((card) => card.set));
  for (const set of ['EXPERT1', 'GVG', 'NAXX']) assert.ok(sets.has(set), set);
  assert.ok(!sets.has('BRM'));

  const hallOfFame = inSet(on('2017-04-07'), 'HOF');
  assert.equal(hallOfFame.length, 10);
  const classic = new Set(ids(inSet(on('2017-04-07'), 'EXPERT1')));
  assert.deepEqual(ids(hallOfFame).filter((id) => classic.has(id)), []);
});

test('hall_of_fame_returns_to_the_old_sets', () => {
  const [ragnaros, iceBlock, genn, vanish] = [374, 192, 47693, 196];
  const setOf = (id: number, date: string) => on(date).filter((card) => card.id === id).map((card) => card.set);
  for (const [id, before, after] of [
    [ragnaros, 'EXPERT1', 'EXPERT1'],
    [iceBlock, 'EXPERT1', 'EXPERT1'],
    [genn, 'GILNEAS', 'GILNEAS'],
  ] as const) {
    assert.deepEqual(setOf(id, id === genn ? '2018-04-12' : '2016-12-01'), [before]);
    assert.deepEqual(setOf(id, '2020-08-06'), ['HOF']);
    assert.deepEqual(setOf(id, '2021-03-30'), [after]);
  }
  // Ice Block has its new set in the card data only from 25 April 2018.
  assert.deepEqual(setOf(iceBlock, '2018-04-12'), ['HOF']);
  // A Basic card was free, then craftable.
  assert.deepEqual(setOf(vanish, '2019-04-09'), []);
  assert.deepEqual(setOf(vanish, '2019-07-01'), ['HOF']);
  assert.deepEqual(setOf(vanish, '2021-03-30'), ['LEGACY']);
});

test('mini_set_appears_later', () => {
  const miniSet = data.cards.filter((card) => card.set === 'TITANS' && card.mini);
  assert.equal(miniSet.length, 38);
  const before = new Set(ids(on('2023-08-01')));
  const after = new Set(ids(on('2023-09-19')));
  assert.equal(inSet(on('2023-08-01'), 'TITANS').length, 145);
  for (const { id } of miniSet) {
    assert.ok(!before.has(id), `${id} is there too early`);
    assert.ok(after.has(id), `${id} is missing`);
  }
});

test('no_unexplained_changes', () => {
  assert.ok(builds.length > 300);
  assert.deepEqual(unexplainedChanges(data, builds), []);
});

test('every_correction_is_needed', () => {
  for (const correction of SET_CORRECTIONS) {
    const others = SET_CORRECTIONS.filter((other) => other !== correction);
    assert.notDeepEqual(unexplainedChanges(data, builds, others), [], correction.reason);
  }
});

test('versions_match_the_builds', () => {
  assert.deepEqual(mismatchedVersions(data, builds), []);
});

test('rule_dates_are_versions', () => {
  for (const date of ['2017-08-10', '2020-03-26', '2022-12-06', '2023-03-14']) {
    const version = data.versions.find((version) => version.date === date);
    assert.ok(version?.reasons.includes('rules'), date);
  }
});

test('every_entry_has_source', () => {
  for (const entry of [...data.versions, ...data.sets]) {
    assert.ok(entry.source.startsWith('https://'), entry.id);
    assert.equal(typeof entry.estimate, 'boolean', entry.id);
  }
});

test('data_is_consistent', () => {
  assert.deepEqual(validate(data), []);
});

test('free_basic_cards_are_left_out', () => {
  const [fireball, iciclesOf2018, gelbin] = [315, 52255, 858];
  const legacy = new Set(ids(inSet(on('2021-03-30'), 'LEGACY')));
  assert.equal(legacy.size, 24);
  assert.ok(legacy.has(iciclesOf2018) && legacy.has(gelbin) && !legacy.has(fireball));
  assert.ok(!data.cards.some((card) => ['CORE', 'CORE_HIDDEN', 'VANILLA', 'HERO_SKINS'].includes(card.set)));
});

test('gifts_are_marked', () => {
  const [marinTheFox, cthun, harthStonebrew, blackKnight] = [45988, 38857, 103654, 1656];
  const gift = (id: number) => data.cards.filter((card) => card.id === id).map((card) => [card.set, card.reward]);
  assert.deepEqual(gift(marinTheFox), [['LOOTAPALOOZA', true]]);
  assert.deepEqual(gift(cthun), [['OG', true]]);
  assert.deepEqual(gift(harthStonebrew), [['EVENT', true], ['LEGACY', true]]);
  assert.deepEqual(gift(blackKnight), [['EXPERT1', undefined]]);
  assert.deepEqual(data.cards.filter((card) => card.set === 'HOF' && card.reward), []);
});

test('single_cards_belong_to_the_version_in_force', () => {
  const [snipSnap, raptorHerald] = [56223, 119798];
  const spans = (id: number) => data.cards
    .filter((card) => card.id === id)
    .map(({ set, from, to }) => [set, data.versions[from].date, to === null ? null : data.versions[to].date]);
  // Added on 3 June 2019 and on 18 February 2025.
  assert.deepEqual(spans(snipSnap), [['BOOMSDAY', '2019-04-09', null]]);
  assert.deepEqual(spans(raptorHerald), [['EVENT', '2025-01-21', '2026-01-13'], ['LEGACY', '2026-03-17', null]]);
});

test('cards_file_is_small', () => {
  assert.ok(gzipSync(readFileSync(`${dir}cards.json`)).length <= 300_000);
});

// The checks themselves, on a small made-up history.

const source = 'https://example.org';
const version = (date: string, build: number, sets: string[]): Version =>
  ({ id: date, date, build, patch: `1.0.0.${build}`, reasons: ['set'], sets, source, estimate: false });
const card = (id: number, set: string, from: number, to: number | null = null): CardSpan =>
  ({ id, set, rarity: 'rare', classes: ['MAGE'], mini: false, from, to });
const change = (build: number, date: string, added: BuildChanges['added'], removed: BuildChanges['removed'] = {}): BuildChanges =>
  ({ build, patch: `1.0.0.${build}`, date, added, removed });

function example(): { data: Data; builds: BuildChanges[] } {
  const set = { kind: 'pack', miniSetReleased: null, standardUntil: null, source, estimate: false } as const;
  return {
    data: {
      versions: [version('2020-01-10', 100, ['A']), version('2020-03-10', 200, ['B']), version('2020-06-10', 300, ['A', 'B'])],
      sets: [{ id: 'A', released: '2020-01-10', ...set }, { id: 'B', released: '2020-03-10', ...set }],
      cards: [card(1, 'A', 0), card(2, 'A', 0, 1), card(2, 'B', 2), card(3, 'B', 1)],
    },
    builds: [
      change(100, '2020-01-10', { A: [1, 2] }),
      change(150, '2020-02-01', { B: [3] }),
      change(200, '2020-03-08', {}),
      change(300, '2020-06-05', { B: [2] }, { A: [2] }),
    ],
  };
}

test('a_good_history_passes', () => {
  const { data, builds } = example();
  assert.deepEqual(validate(data), []);
  assert.deepEqual(unexplainedChanges(data, builds), []);
  assert.deepEqual(mismatchedVersions(data, builds), []);
});

test('an_unexplained_change_names_the_build_and_the_cards', () => {
  const { data, builds } = example();
  // No version is near this build, so the card must not appear in the released set A.
  builds.splice(3, 0, change(250, '2020-04-20', { A: [7, 8] }));
  const [problem, ...rest] = unexplainedChanges(data, builds);
  assert.deepEqual(rest, []);
  assert.match(problem, /1\.0\.0\.250 .*2020-04-20.*A.*7, 8/);
});

test('a_change_of_a_set_that_the_version_does_not_name_is_unexplained', () => {
  const { data, builds } = example();
  data.versions[2].sets = ['B'];
  const problems = unexplainedChanges(data, builds);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /1\.0\.0\.300 .*A.*2/);
});

test('a_card_of_a_mini_set_without_a_date_is_unexplained', () => {
  const { data, builds } = example();
  data.cards.push({ ...card(9, 'B', 2), mini: true });
  builds[3].added.B.push(9);
  assert.match(unexplainedChanges(data, builds).join(), /1\.0\.0\.300 .*B.*9/);
});

test('a_wrong_span_does_not_match_the_builds', () => {
  const { data, builds } = example();
  data.cards[3] = card(3, 'B', 0);
  assert.match(mismatchedVersions(data, builds).join(), /2020-01-10.*B.*3/);
  data.cards[3] = card(3, 'B', 1, 1);
  assert.match(mismatchedVersions(data, builds).join(), /2020-06-10.*B.*3/);
});

test('a_wrong_build_of_a_version_is_found', () => {
  const { data, builds } = example();
  data.versions[1].build = 150;
  data.versions[1].patch = '1.0.0.150';
  assert.match(mismatchedVersions(data, builds).join(), /2020-03-10.*200/);
});

test('validate_finds_broken_data', () => {
  const broken = (edit: (data: Data) => void): string => {
    const { data } = example();
    edit(data);
    return validate(data).join('\n');
  };
  assert.match(broken((data) => data.versions.reverse()), /order/);
  assert.match(broken((data) => { data.versions[1].id = 'x'; }), /id/);
  assert.match(broken((data) => { data.versions[1].source = 'wiki'; }), /source/);
  assert.match(broken((data) => { data.versions[1].reasons = []; }), /reason/);
  assert.match(broken((data) => { data.versions[1].reasons = ['mini-set']; }), /mini-set/);
  assert.match(broken((data) => { data.versions[1].sets = ['A', 'B']; }), /2020-03-10.*A/);
  assert.match(broken((data) => { data.sets[1].released = '2020-03-11'; }), /B.*2020-03-11/);
  assert.match(broken((data) => { data.sets[1].miniSetReleased = '2020-06-11'; }), /B.*2020-06-11/);
  assert.match(broken((data) => { data.sets[0].standardUntil = '2020-06-10'; }), /rotation/);
  assert.match(broken((data) => { data.cards.push(card(4, 'C', 0)); }), /C/);
  assert.match(broken((data) => { data.cards = data.cards.filter((card) => card.set !== 'B'); }), /B.*no card/);
  assert.match(broken((data) => { data.cards[1].to = 2; }), /2.*same version/);
  assert.match(broken((data) => { data.cards[3].from = 3; }), /3.*span/);
});
