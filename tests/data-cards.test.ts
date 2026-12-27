// The versions, the sets and the card history in `data/`. Needs no network and no `.cache/`.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { cardsAt, coreCopiesAt } from '../src/model/data.ts';
import type { CardSpan, Data, Rarity, Version } from '../src/model/types.ts';
import { coreSpans } from '../tools/data/core.ts';
import { SET_CORRECTIONS, type SetCorrection } from '../tools/data/corrections.ts';
import type { RawCard } from '../tools/data/fetch.ts';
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
  for (const entry of [...data.versions, ...data.sets, ...builds]) {
    const name = 'build' in entry ? `build ${entry.build}` : entry.id;
    assert.ok(entry.source?.startsWith('https://'), name);
    assert.equal(typeof entry.estimate, 'boolean', name);
  }
  // No page lists this build, so its date is inferred. The daily check for new cards adds others with a note.
  const inferred = builds.filter(({ estimate, note }) => estimate && !note?.includes('the day is that of the check'));
  assert.deepEqual(inferred.map((build) => build.build), [238003]);
});

test('sources_state_the_reason_of_a_version', () => {
  const pagesOfSets = new Set(data.sets.map((set) => set.source));
  for (const { id, reasons, source } of data.versions) {
    // The page of an expansion says when it came, but neither what left Standard nor how packs work.
    if (reasons.includes('rotation')) assert.match(source, /\/wiki\/Year_of_the_/, id);
    if (reasons.includes('rules')) assert.ok(!pagesOfSets.has(source), id);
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

test('free_copies_for_a_while_are_no_version', () => {
  assert.ok(!data.versions.some((version) => version.date === '2019-10-08'));
  assert.ok(!data.sets.some((set) => set.id === 'WILD_EVENT'));
  assert.ok(!data.cards.some((card) => card.set === 'WILD_EVENT'));
});

test('gifts_are_marked', () => {
  const gifts = (id: number) => data.cards.filter((card) => card.id === id).map((card) => [card.set, card.gift]);
  const [cthun, umberwing] = [38857, 56587];
  assert.deepEqual(gifts(cthun), [['OG', 'normal']]);
  assert.deepEqual(gifts(umberwing), [['DEMON_HUNTER_INITIATE', 'normal']]);

  const [snipSnap, gelbin, hogRancher] = [56223, 858, 62481];
  assert.deepEqual(gifts(snipSnap), [['BOOMSDAY', 'golden']]);
  assert.deepEqual(gifts(gelbin), [['PROMO', 'golden'], ['HOF', 'golden'], ['LEGACY', 'golden']]);
  assert.deepEqual(gifts(hogRancher), [['THE_BARRENS', 'golden']]);

  const [marinTheFox, harthStonebrew] = [45988, 103654];
  assert.deepEqual(gifts(marinTheFox), [['LOOTAPALOOZA', 'both']]);
  assert.deepEqual(gifts(harthStonebrew), [['EVENT', 'both'], ['LEGACY', 'both']]);

  const blackKnight = 1656;
  assert.deepEqual(gifts(blackKnight), [['EXPERT1', undefined]]);
  assert.deepEqual(data.cards.filter((card) => card.set === 'HOF' && card.gift && card.gift !== 'golden'), []);
});

test('cards_that_never_drop_from_packs_are_marked', () => {
  const marks = (id: number) => data.cards.filter((card) => card.id === id).map(({ gift, noPack }) => [gift, noPack]);
  // The normal copies are gifts, the golden ones can only be crafted.
  const shieldOfGalakrond = 55166;
  const galakronds = [57329, 57413, 57416, 57419, 57427];
  for (const id of [shieldOfGalakrond, ...galakronds]) {
    assert.deepEqual(marks(id), [['normal', true]], String(id));
  }
  // No pack has the cards of an adventure.
  const adventures = new Set(data.sets.filter((set) => set.kind === 'adventure').map((set) => set.id));
  assert.ok(data.cards.filter((card) => adventures.has(card.set)).every((card) => card.noPack));

  const [snipSnap, zayle, cthun, blackKnight] = [56223, 56047, 38857, 1656];
  assert.deepEqual(marks(snipSnap), [['golden', undefined]]);
  assert.deepEqual(marks(zayle), [['golden', undefined]]);
  assert.deepEqual(marks(cthun), [['normal', undefined]]);
  assert.deepEqual(marks(blackKnight), [[undefined, undefined]]);
});

/** First and last version of each stay of a card in Core. */
function staysInCore(id: number): [from: string, to: string | null][] {
  return data.core
    .filter((span) => span.id === id)
    .map(({ from, to }) => [data.versions[from].date, to === null ? null : data.versions[to].date]);
}

test('core_copies_of_known_cards', () => {
  const [renoJackson, lootHoarder, blackKnight] = [2883, 251, 1656];
  const inCore = (id: number, date: string) => coreCopiesAt(data, versionOn(data.versions, date)).has(id);

  // One year only.
  assert.deepEqual(staysInCore(renoJackson), [['2022-04-12', '2023-03-14']]);
  assert.ok(!inCore(renoJackson, '2022-02-15'));
  assert.ok(inCore(renoJackson, '2022-12-06'));
  assert.ok(!inCore(renoJackson, '2023-04-11'));

  assert.deepEqual(staysInCore(lootHoarder), [['2021-03-30', null]]);
  assert.ok(!inCore(lootHoarder, '2021-01-21'));
  assert.ok(inCore(lootHoarder, '2021-03-30'));
  assert.ok(inCore(lootHoarder, '2026-10-20'));

  assert.deepEqual(staysInCore(blackKnight), [['2023-04-11', '2024-01-18'], ['2025-03-25', null]]);
});

test('core_copies_for_a_part_of_a_year', () => {
  const [lichKing, genn, renathal, auctioneer] = [42818, 47693, 79767, 932];
  // From 1 November 2022 to the release of March of the Lich King.
  assert.deepEqual(staysInCore(lichKing), [['2022-09-27', '2022-09-27']]);
  // From 17 June 2024 to the release of Perils in Paradise.
  assert.deepEqual(staysInCore(genn), [['2024-05-14', '2024-05-14']]);
  // From 10 October 2024 to the release of The Great Dark Beyond.
  assert.deepEqual(staysInCore(renathal), [['2024-09-10', '2024-09-10']]);
  // Left on 28 September 2023.
  assert.equal(staysInCore(auctioneer).at(-1)?.[1], '2023-08-31');
});

test('core_copies_are_in_the_data_only_since_the_core_set', () => {
  data.versions.forEach((version, index) => {
    const copies = coreCopiesAt(data, index);
    if (version.date < '2021-03-30') assert.equal(copies.size, 0, version.date);
    else assert.ok(copies.size > 150, version.date);
  });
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
  ({ build, patch: `1.0.0.${build}`, date, source, estimate: false, added, removed });

function example(): { data: Data; builds: BuildChanges[] } {
  const set = { kind: 'pack', miniSetReleased: null, standardUntil: null, source, estimate: false } as const;
  return {
    data: {
      versions: [version('2020-01-10', 100, ['A']), version('2020-03-10', 200, ['B']), version('2020-06-10', 300, ['A', 'B'])],
      sets: [{ id: 'A', released: '2020-01-10', ...set }, { id: 'B', released: '2020-03-10', ...set }],
      cards: [card(1, 'A', 0), card(2, 'A', 0, 1), card(2, 'B', 2), card(3, 'B', 1)],
      core: [{ id: 2, core: 90, from: 0, to: 0 }, { id: 2, core: 90, from: 2, to: null }],
      rules: [],
      packs: [],
      signature: [],
      prices: [],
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
  assert.match(broken((data) => { data.sets[0].standardUntil = '2020-06-11'; }), /A.*2020-06-11/);
  assert.match(broken((data) => { data.cards.push(card(4, 'C', 0)); }), /C/);
  assert.match(broken((data) => { data.cards = data.cards.filter((card) => card.set !== 'B'); }), /B.*no card/);
  assert.match(broken((data) => { data.cards[1].to = 2; }), /2.*same version/);
  assert.match(broken((data) => { data.cards[3].from = 3; }), /3.*span/);
  assert.match(broken((data) => { data.core[0].id = 4; }), /Core.*4.*no such card/);
  assert.match(broken((data) => { data.core[0].id = 3; }), /Core.*3.*no such card.*2020-01-10/);
  assert.match(broken((data) => { data.core[0].core = 1; }), /Core copy 1 of card 2.*own/);
  assert.match(broken((data) => { data.core[0].to = 2; }), /Core.*2.*twice/);
  assert.match(broken((data) => { data.core[1].to = 1; }), /Core.*2.*span/);
  assert.match(broken((data) => { data.core[1].to = 3; }), /Core.*2.*span/);
});

test('core_copies_get_the_original_and_the_versions', () => {
  const raw = (id: number, code: string, name: string, set: string): RawCard =>
    ({ id, code, name, set, classes: ['MAGE'], mini: false });
  const { data: { versions, cards } } = example();
  const originals = [raw(1, 'X_001', 'One', 'A'), raw(2, 'X_002', 'Two', 'A'), raw(3, 'X_003', 'Three', 'B')];
  const copy = { one: raw(91, 'CORE_X_001', 'One', 'CORE'), two: raw(92, 'Core_FIX_X_002', 'Two', 'CORE') };
  const three = raw(93, 'CORE_X_003', 'Three', 'CORE');
  const [newCard, fakeCopy] = [raw(94, 'NEW_001', 'New', 'CORE'), raw(95, 'CORE_X_001', 'Not One', 'CORE')];
  const history: [build: number, date: string, core: RawCard[]][] = [
    [100_000, '2020-01-10', [copy.one]],
    // Inside the first version, so it counts from its start. The original of Three comes later.
    [100_001, '2020-02-01', [copy.one, copy.two, three, newCard, fakeCopy]],
    // Two days before the second version.
    [100_002, '2020-03-08', [copy.two, three]],
    [100_003, '2020-06-10', [copy.one, copy.two]],
  ];
  const patches = history.map(([build, date]) => change(build, date, {}));
  const builds = history.map(([, , core]) => [...originals, ...core]);
  const read = (corrections: SetCorrection[]) => coreSpans(patches, builds, cards, versions, corrections);

  const { spans, withoutOriginal } = read([]);
  assert.deepEqual(spans, [
    { id: 1, core: 91, from: 0, to: 0 },
    { id: 1, core: 91, from: 2, to: null },
    { id: 2, core: 92, from: 0, to: null },
    { id: 3, core: 93, from: 1, to: 1 },
  ]);
  assert.deepEqual(withoutOriginal, ['New', 'Not One']);

  const correction = { cards: { 92: 'Two' }, builds: [100_002, 100_003], set: null, source, reason: '' } satisfies SetCorrection;
  assert.deepEqual(read([correction]).spans.filter(({ id }) => id === 2), [{ id: 2, core: 92, from: 0, to: 0 }]);
});
