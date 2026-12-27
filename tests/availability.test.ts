import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { type Availability, availabilityAt, packsNotThere } from '../src/model/availability.ts';
import { type Built, buildRequest, type Settings } from '../src/model/buildRequest.ts';
import type { Data } from '../src/model/types.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const NEWEST = data.versions.at(-1)!.id;

const ids = (records: { id: string }[]) => records.map(({ id }) => id);

type Changes = Partial<Omit<Settings, 'goal'>> & { goal?: Partial<Settings['goal']> };

/** All cards of all sets at 100% by default. Gives the reason if there is no request. */
function build(version: string, { goal, ...changes }: Changes, when: 'then' | 'now' = 'then'): Built | string {
  const built = buildRequest(data, {
    version,
    goal: {
      sets: 'all', rarities: ['common', 'rare', 'epic', 'legendary'], classes: 'all', quality: 'any', percent: 100, cards: {}, ...goal,
    },
    mainPack: 'expansion', packClass: null, extraPacks: [], dust: 'extras', buyAdventures: true,
    buyMiniSets: true, countCore: false, collection: null, currencies: [],
    ...changes,
  }, when);
  return 'kind' in built ? built.kind : built;
}

test('availability_2014', () => {
  const at = availabilityAt(data, '2014-12-08');
  assert.deepEqual(ids(at.sets), ['EXPERT1', 'NAXX', 'GVG']);
  assert.deepEqual(at.packTypes, ['expansion']);
  assert.deepEqual(ids(at.extraPacks), ['expert1', 'gvg']);
  assert.deepEqual(at.classes, [
    'DRUID', 'HUNTER', 'MAGE', 'NEUTRAL', 'PALADIN', 'PRIEST', 'ROGUE', 'SHAMAN', 'WARLOCK', 'WARRIOR',
  ]);
  // Runestones came in 2022, but the second answer has the prices of today.
  assert.deepEqual(at.currencies, ['gold', 'USD', 'EUR', 'GBP', 'runestones']);
  const withoutNewPrices: Data = { ...data, prices: data.prices.filter(({ from }) => from <= '2014-12-08') };
  assert.deepEqual(availabilityAt(withoutNewPrices, '2014-12-08').currencies, ['gold', 'USD', 'EUR', 'GBP']);

  assert.equal(at.hasSignatures, false);
  assert.equal(at.hasStandard, false);
  assert.equal(availabilityAt(data, '2015-11-12').hasStandard, false);
  assert.equal(availabilityAt(data, '2016-04-26').hasStandard, true);
  assert.equal(at.hasAdventures, true);
  assert.equal(at.hasMiniSets, false);
  // There was no Core set, but today it has free copies of the same cards.
  assert.equal(at.hasCore, true);
  assert.equal(availabilityAt({ ...data, core: [] }, '2014-12-08').hasCore, false);
  // A free copy of a card that came later does not help.
  const { id } = data.cards.find(({ set }) => set === 'TITANS')!;
  assert.equal(availabilityAt({ ...data, core: [{ id, core: 1, from: 0, to: null }] }, '2014-12-08').hasCore, false);
});

test('availability_today', () => {
  const at = availabilityAt(data, NEWEST);
  assert.deepEqual(at.packTypes, [
    'expansion', 'standard', 'wild', 'class', 'year', 'golden', 'golden-standard', 'golden-wild', 'signature', 'catch-up',
  ]);
  assert.deepEqual(at.currencies, ['gold', 'USD', 'EUR', 'GBP', 'runestones']);
  assert.equal(at.extraPacks.length, data.packs.length);
  assert.equal(at.classes.length, 12);
  assert.deepEqual([at.hasSignatures, at.hasCore, at.hasAdventures, at.hasMiniSets], [true, true, true, true]);
  // The cards of the Hall of Fame moved to the set Legacy in 2021. Quests and gifts are never a goal.
  const missing = ids(data.sets).filter((id) => !ids(at.sets).includes(id));
  assert.deepEqual(missing, ['REWARD', 'PROMO', 'HOF', 'DEMON_HUNTER_INITIATE', 'EVENT']);
  assert.ok(ids(availabilityAt(data, '2018-12-04').sets).includes('HOF'));
});

test('pack_types_are_there_when_the_shop_sells_them', () => {
  const types = (version: string) => availabilityAt(data, version).packTypes;
  // Golden Classic packs came in November 2017 as gifts, and the shop sold no golden packs until September 2022.
  assert.deepEqual(types('2018-12-04'), ['expansion']);
  // The shop never sold the packs of classes and years, so for them it is enough that they exist.
  assert.deepEqual(types('2020-08-06'), ['expansion', 'year']);
  assert.deepEqual(types('2022-08-02'), ['expansion', 'standard', 'wild', 'class', 'year']);
  // Golden Wild packs were gifts until March 2024.
  assert.deepEqual(types('2022-12-06'), [
    'expansion', 'standard', 'wild', 'class', 'year', 'golden', 'golden-standard', 'signature',
  ]);
});

test('availability_is_what_a_request_can_have', () => {
  const allSets = ids(data.sets);
  const allClasses = availabilityAt(data, NEWEST).classes;
  const allTypes = availabilityAt(data, NEWEST).packTypes;
  const versions = ['2014-03-11', '2017-12-07', '2020-04-07', '2021-06-03', '2022-08-02', '2022-12-06', NEWEST];
  for (const version of versions) {
    const at = availabilityAt(data, version);
    assert.deepEqual(ids(at.sets), allSets.filter((id) => build(version, { goal: { sets: [id] } }) !== 'empty-goal'), version);
    assert.deepEqual(at.classes, allClasses.filter((id) => build(version, { goal: { classes: [id] } }) !== 'empty-goal'), version);
    assert.deepEqual(
      at.packTypes, allTypes.filter((mainPack) => build(version, { mainPack }) !== 'pack-not-available'), version,
    );
  }
});

test('switches_are_there_when_they_change_something', () => {
  for (const { id: version } of data.versions) {
    const at = availabilityAt(data, version);
    const bought = (['then', 'now'] as const).flatMap((when) => {
      const built = build(version, {}, when);
      if (typeof built === 'string') assert.fail(`${version} ${when}: ${built}`);
      return built.fixed.map(({ what }) => what);
    });
    const expected: Partial<Availability> = {
      hasAdventures: bought.includes('adventure'),
      hasMiniSets: bought.includes('mini-set'),
      hasSignatures: build(version, { goal: { quality: 'signature' } }) !== 'empty-goal',
    };
    const { hasAdventures, hasMiniSets, hasSignatures } = at;
    assert.deepEqual({ hasAdventures, hasMiniSets, hasSignatures }, expected, version);
  }
});

test('availability_of_an_unknown_version', () => {
  assert.throws(() => availabilityAt(data, '2017-08-15'), /2017-08-15/);
});

test('missing_packs_are_named', () => {
  const settings = (changes: Partial<Settings>): Settings => ({
    version: '2020-11-17',
    goal: { sets: 'all', rarities: ['common'], classes: 'all', quality: 'any', percent: 100, cards: {} },
    mainPack: 'expansion', packClass: null, extraPacks: [], dust: 'extras', buyAdventures: true, buyMiniSets: true,
    countCore: false, collection: null, currencies: [],
    ...changes,
  });
  const extraPacks = [{ id: 'be', count: 1 }, { id: 'gvg', count: 1 }];
  assert.deepEqual(packsNotThere(data, settings({}), 'then'), { extra: [], main: null });
  assert.deepEqual(packsNotThere(data, settings({ mainPack: 'standard', extraPacks }), 'then'), { extra: ['be'], main: 'not-there' });
  assert.deepEqual(packsNotThere(data, settings({ mainPack: 'standard', extraPacks }), 'now'), { extra: [], main: null });
  // Golden packs were gifts at first.
  assert.deepEqual(packsNotThere(data, settings({ mainPack: 'golden' }), 'then'), { extra: [], main: 'not-sold' });
  const ofDeathKnight = settings({ mainPack: 'class', packClass: 'DEATHKNIGHT' });
  assert.deepEqual(packsNotThere(data, ofDeathKnight, 'then'), { extra: [], main: 'not-there' });
  assert.deepEqual(packsNotThere(data, { ...ofDeathKnight, packClass: null }, 'then'), { extra: [], main: null });
});
