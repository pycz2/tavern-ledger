// Requests for the engine, built from the real data.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  type BuildError, type Built, buildRequest, type Collection, missingPrice, type Settings,
} from '../src/model/buildRequest.ts';
import { cardsAt, rulesAt } from '../src/model/data.ts';
import type { EngineCard, EnginePack } from '../src/model/engine.ts';
import { estimateSource } from '../src/model/estimates.ts';
import type { CardSpan, Data, PackType } from '../src/model/types.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const setKinds = new Map(data.sets.map(({ id, kind }) => [id, kind]));
const spansOf = Map.groupBy(data.cards, ({ id }) => id);

type Changes = Partial<Omit<Settings, 'goal'>> & { goal?: Partial<Settings['goal']> };

/** All cards in packs of expansions, with adventures, but without mini-sets, dust modes and a collection. */
function settings({ goal, ...changes }: Changes): Settings {
  return {
    version: '2026-10-20',
    goal: {
      sets: 'all', rarities: ['common', 'rare', 'epic', 'legendary'], classes: 'all', quality: 'any', percent: 100, cards: {}, ...goal,
    },
    mainPack: 'expansion', packClass: null, extraPacks: [],
    dust: 'extras', buyAdventures: true, buyMiniSets: false, countCore: false, collection: null, currencies: ['USD'],
    ...changes,
  };
}

function build(changes: Changes, when: 'then' | 'now' = 'then', from: Data = data): Built {
  const built = buildRequest(from, settings(changes), when);
  if ('kind' in built) assert.fail(`${built.kind} for ${JSON.stringify(changes)}`);
  return built;
}

function errorOf(changes: Changes, when: 'then' | 'now' = 'then'): BuildError['kind'] | null {
  const built = buildRequest(data, settings(changes), when);
  return 'kind' in built ? built.kind : null;
}

function goalOf({ request, cardIds }: Built): number[] {
  return cardIds.filter((_, i) => request.cards[i].wanted > 0);
}

function cardOf({ request, cardIds }: Built, id: number): EngineCard {
  const position = cardIds.indexOf(id);
  assert.ok(position >= 0, `card ${id} is not in the request`);
  return request.cards[position];
}

function packOf({ request, packIds }: Built, id: string): EnginePack {
  const position = packIds.indexOf(id);
  assert.ok(position >= 0, `pack ${id} is not in the request, only ${packIds}`);
  return request.packs[position];
}

/** Numbers of the cards in a pack. */
function poolOf(built: Built, id: string): number[] {
  const { content } = packOf(built, id);
  const positions = content.kind === 'fixed' ? content.cards : content.slots.flat();
  return positions.map((position) => built.cardIds[position]);
}

/** Every card in any pack. */
function packed(built: Built): Set<number> {
  return new Set(built.packIds.flatMap((id) => poolOf(built, id)));
}

function collection(cards: Collection['cards'], dust = 0): Collection {
  return { cards, dust };
}

/** Cards of a set in a version. */
function cardsOf(set: string, version: string): CardSpan[] {
  return cardsAt(data, data.versions.findIndex(({ id }) => id === version)).filter((card) => card.set === set);
}

function playset({ rarity }: { rarity: string }): number {
  return rarity === 'legendary' ? 1 : 2;
}

const CTHUN = 38857;
const CENARIUS = 36;
const LOATHEB = 1914;
const LORTHEMAR = 86383;

test('goal_is_the_same_then_and_now', () => {
  for (const { id: version } of data.versions) {
    for (const goal of [{}, { sets: 'standard', quality: 'golden' }] as const) {
      const [then, now] = (['then', 'now'] as const).map((when) => goalOf(build({ version, goal }, when)));
      assert.deepEqual(new Set(now), new Set(then), version);
      assert.ok(then.length > 200, version);
    }
  }
});

test('goal_leaves_out_a_card_that_the_game_removed', () => {
  // A copy of Corrupted Ashbringer that was in the game for two years.
  const version = '2024-03-19';
  assert.ok(cardsOf('LEGACY', version).some(({ id }) => id === 113187));
  for (const when of ['then', 'now'] as const) {
    assert.ok(!goalOf(build({ version, goal: { sets: ['LEGACY'] } }, when)).includes(113187), when);
  }
});

test('goal_card_is_taken_from_its_new_set', () => {
  // Leeroy Jenkins was in the Hall of Fame for a year, and no pack gave him.
  const changes: Changes = { version: '2020-04-07', goal: { sets: ['HOF'] } };
  const [then, now] = [build(changes), build(changes, 'now')];
  assert.equal(cardOf(then, 559).wanted, 1);
  assert.equal(cardOf(then, 559).craftable, true);
  assert.ok(!packed(then).has(559));
  assert.equal(cardOf(now, 559).wanted, 1);
  assert.ok(poolOf(now, 'expert1').includes(559));
});

test('now_uses_current_rules_and_packs', () => {
  const thenAndNow = (changes: Changes) => [build(changes), build(changes, 'now')];
  const [old, current] = thenAndNow({ version: '2016-08-11', goal: { sets: ['EXPERT1'] } });
  assert.equal(old.request.rules.protection, 'none');
  assert.equal(current.request.rules.protection, 'all');

  // No set of 2016 got new cards later. The first one that did is Darkmoon Faire with its mini-set.
  const [then, now] = thenAndNow({ version: '2020-11-17', goal: { sets: ['DARKMOON_FAIRE'] } });
  const added = poolOf(now, 'darkmoon-faire').filter((id) => !poolOf(then, 'darkmoon-faire').includes(id));
  assert.equal(added.length, 35);
  for (const id of added) assert.equal(cardOf(now, id).wanted, 0, `card ${id}`);
});

test('goal_filters', () => {
  const goalSets = (goal: Changes['goal'], version: string) =>
    new Set(goalOf(build({ version, goal })).map((id) =>
      cardsAt({ cards: spansOf.get(id)! }, data.versions.findIndex(({ id }) => id === version))[0].set));
  assert.deepEqual(goalSets({ sets: ['TGT', 'NAXX'] }, '2016-08-11'), new Set(['TGT', 'NAXX']));
  // The day of the rotation: Goblins vs Gnomes and Curse of Naxxramas are out, Whispers of the Old Gods is in.
  assert.deepEqual(goalSets({ sets: 'standard' }, '2016-04-26'), new Set(['EXPERT1', 'BRM', 'TGT', 'LOE', 'OG']));
  assert.ok(!goalSets({ sets: 'standard' }, '2024-01-18').has('WONDERS'));

  const epics = build({ version: '2016-08-11', goal: { rarities: ['epic'] } });
  for (const id of goalOf(epics)) assert.equal(cardOf(epics, id).rarity, 'epic');
});

test('class_filter', () => {
  const version = '2018-12-04';
  const goal = (classes: string[]) => goalOf(build({ version, goal: { classes } }));
  const mage = goal(['MAGE']);
  assert.ok(mage.length > 50);
  for (const id of mage) assert.ok(spansOf.get(id)![0].classes.includes('MAGE'), `card ${id}`);
  // The cards of a gang belong to three classes.
  assert.ok(mage.some((id) => spansOf.get(id)![0].classes.length > 1));

  const neutral = goal(['NEUTRAL']);
  assert.equal(new Set([...mage, ...neutral]).size, mage.length + neutral.length);
  assert.deepEqual(new Set(goal(['MAGE', 'NEUTRAL'])), new Set([...mage, ...neutral]));
});

test('adventure_is_fixed', () => {
  const built = build({ version: '2014-07-22', currencies: ['gold', 'USD', 'runestones'] });
  assert.deepEqual(built.fixed, [
    { set: 'NAXX', what: 'adventure', prices: { gold: 3500, USD: 2499, runestones: 'not-sold' } },
  ]);
  const cards = cardsOf('NAXX', '2014-07-22');
  assert.equal(cards.length, 30);
  for (const card of cards) {
    const { wanted, owned, locked } = cardOf(built, card.id);
    assert.deepEqual([wanted, owned, locked], [playset(card), [playset(card), 0, 0], 0], `card ${card.id}`);
    assert.ok(!packed(built).has(card.id), `card ${card.id}`);
  }
});

test('adventure_is_bought_only_if_it_helps', () => {
  const version = '2015-11-12';
  const fixed = (changes: Changes) => build({ version, ...changes }).fixed.map(({ set }) => set);
  assert.deepEqual(fixed({}), ['NAXX', 'BRM', 'LOE']);
  assert.deepEqual(fixed({ goal: { sets: ['GVG', 'LOE'] } }), ['LOE']);

  // The player has all of it. For a golden goal the normal copies are what the adventure would give.
  const all = collection(Object.fromEntries(cardsOf('NAXX', version).map((card) => [card.id, [playset(card), 0, 0, 0]])));
  for (const quality of ['any', 'golden'] as const) {
    const built = build({ version, collection: all, goal: { sets: ['NAXX'], quality } });
    assert.deepEqual(built.fixed, [], quality);
    assert.equal(cardOf(built, LOATHEB).craftable, true, quality);
  }
  const golden = build({ version, goal: { sets: ['NAXX'], quality: 'golden' } });
  assert.deepEqual(golden.fixed.map(({ set }) => set), ['NAXX']);
  assert.deepEqual(cardOf(golden, LOATHEB).owned, [1, 0, 0]);
  assert.equal(cardOf(golden, LOATHEB).craftable, true);
});

test('whole_sets_can_be_switched_off', () => {
  const kinds = (buyAdventures: boolean, buyMiniSets: boolean) =>
    new Set(build({ version: '2023-04-11', buyAdventures, buyMiniSets }).fixed.map(({ what }) => what));
  assert.deepEqual(kinds(true, true), new Set(['adventure', 'mini-set']));
  assert.deepEqual(kinds(true, false), new Set(['adventure']));
  assert.deepEqual(kinds(false, true), new Set(['mini-set']));
  assert.deepEqual(kinds(false, false), new Set());

  // The cards can still be crafted, but only after the adventure left Standard.
  const loatheb = (version: string) =>
    cardOf(build({ version, buyAdventures: false, goal: { sets: ['NAXX'] } }), LOATHEB);
  assert.deepEqual([loatheb('2014-07-22').craftable, loatheb('2014-07-22').owned], [false, [0, 0, 0]]);
  assert.deepEqual([loatheb('2016-04-26').craftable, loatheb('2016-04-26').owned], [true, [0, 0, 0]]);
});

test('whole_sets_are_bought_until_the_goal_is_reached', () => {
  const version = '2015-11-12';
  const sets = ['NAXX', 'BRM', 'LOE'];
  const copies = sets.map((set) => cardsOf(set, version).reduce((sum, card) => sum + playset(card), 0));
  const total = copies.reduce((sum, count) => sum + count, 0);
  const bought = (percent: number, changes: Changes = {}) =>
    build({ version, ...changes, goal: { sets, percent, ...changes.goal } }).fixed.map(({ set }) => set);
  const seen = new Set<number>();
  for (let percent = 1; percent <= 100; percent++) {
    // The copies of the first sets are enough, and without the last of them they are not.
    const needed = [1, 2, 3].find((count) =>
      copies.slice(0, count).reduce((sum, count) => sum + count, 0) * 100 >= total * percent)!;
    assert.deepEqual(bought(percent), sets.slice(0, needed), `${percent}%`);
    seen.add(needed);
  }
  assert.deepEqual(seen, new Set([1, 2, 3]));

  // What the player already has counts too.
  const naxxramas = collection(Object.fromEntries(cardsOf('NAXX', version).map((card) => [card.id, [playset(card), 0, 0, 0]])));
  assert.deepEqual(bought(1, { collection: naxxramas }), []);
  assert.deepEqual(bought(50, { collection: naxxramas }), ['BRM']);
  // A set without cards of the goal does not help, however small the goal is.
  assert.deepEqual(bought(1, { goal: { sets: ['GVG', 'LOE'] } }), ['LOE']);
});

test('golden_goal_skips_useless_adventures', () => {
  const fixed = (changes: Changes, when: 'then' | 'now' = 'then') => build(changes, when).fixed.map(({ set }) => set);
  // The adventure was on sale, but it brought only normal copies, and golden ones could be crafted without it.
  const goal: Changes = { version: '2018-12-04', goal: { sets: ['NAXX', 'BOOMSDAY'], quality: 'golden' } };
  assert.deepEqual(fixed(goal), []);
  assert.equal(cardOf(build(goal), LOATHEB).craftable, true);
  // Now a normal copy pays for a part of the golden one.
  assert.deepEqual(fixed(goal, 'now'), ['NAXX']);
  assert.deepEqual(fixed({ ...goal, dust: 'off' }, 'now'), []);
  assert.deepEqual(fixed({ ...goal, dust: 'off', collection: collection({}, 5000) }, 'now'), ['NAXX']);

  // In Standard the cards of an adventure can be crafted only after the purchase.
  assert.deepEqual(fixed({ version: '2014-07-22', goal: { sets: ['NAXX'], quality: 'golden' } }), ['NAXX']);
  assert.deepEqual(fixed({ version: '2020-01-21', goal: { quality: 'golden' } }), ['YEAR_OF_THE_DRAGON']);

  // Mini-sets had normal copies too.
  const miniSet = (version: string) =>
    fixed({ version, buyMiniSets: true, goal: { sets: ['THE_BARRENS'], quality: 'golden' } });
  assert.deepEqual([miniSet('2021-06-03'), miniSet('2023-04-11')], [[], ['THE_BARRENS']]);
});

test('all_cards_of_an_adventure_are_bought', () => {
  // The common cards are not in the goal, but the player gets them and can dust them.
  const built = build({ version: '2016-08-11', dust: 'outside-goal', goal: { sets: ['KARA'], rarities: ['legendary'] } });
  assert.equal(built.fixed.length, 1);
  for (const card of cardsOf('KARA', '2016-08-11')) {
    const { wanted, owned } = cardOf(built, card.id);
    assert.deepEqual([wanted, owned], [card.rarity === 'legendary' ? 1 : 0, [playset(card), 0, 0]], `card ${card.id}`);
  }
});

test('adventure_that_is_not_sold_can_only_be_crafted', () => {
  // Between the rotation and August 2017 nobody could buy the adventure.
  const built = build({ version: '2016-08-11', goal: { sets: ['NAXX'] } });
  assert.deepEqual(built.fixed, []);
  assert.deepEqual(cardOf(built, LOATHEB), {
    rarity: 'legendary', wanted: 1, craftable: true, packQualities: [false, false, false], owned: [0, 0, 0], locked: 0,
  });
  assert.ok(!packed(built).has(LOATHEB));

  // In Standard its cards could not be crafted without the adventure.
  const unsold = { ...data, prices: data.prices.filter(({ item }) => !('set' in item)) };
  const card = (version: string) => cardOf(build({ version, goal: { sets: ['NAXX'] } }, 'then', unsold), LOATHEB);
  assert.equal(card('2015-04-02').craftable, false);
  assert.equal(card('2016-04-26').craftable, true);
});

test('mini_set_bought_only_while_sold', () => {
  const goal = { sets: ['DARKMOON_FAIRE'] };
  const mini = (version: string) => cardsOf('DARKMOON_FAIRE', version).filter((card) => card.mini);
  const check = (version: string, buyMiniSets: boolean, isBought: boolean) => {
    const built = build({ version, buyMiniSets, goal, currencies: ['gold', 'USD'] });
    const cards = mini(version);
    assert.equal(cards.length, 35);
    assert.deepEqual(built.fixed.map(({ set, what }) => [set, what]), isBought ? [['DARKMOON_FAIRE', 'mini-set']] : []);
    for (const card of cards) {
      assert.deepEqual(cardOf(built, card.id).owned, [isBought ? playset(card) : 0, 0, 0], version);
      assert.ok(poolOf(built, 'darkmoon-faire').includes(card.id), version);
    }
    return built;
  };
  assert.deepEqual(check('2021-01-21', true, true).fixed[0].prices, { gold: 2000, USD: 1499 });
  check('2021-01-21', false, false);
  // The first sale ended in May 2021, and the next one started in February 2023.
  check('2021-08-03', true, false);
  check('2023-03-14', true, true);

  const early = build({ version: '2020-11-17', buyMiniSets: true, goal });
  assert.deepEqual([early.fixed, mini('2020-11-17')], [[], []]);
});

test('mini_set_is_bought_only_if_it_helps', () => {
  const version = '2021-01-21';
  const fixed = (changes: Changes) => build({ version, buyMiniSets: true, ...changes }).fixed.map(({ what }) => what);
  assert.deepEqual(fixed({ goal: { sets: ['DARKMOON_FAIRE'] } }), ['mini-set']);
  assert.deepEqual(fixed({ goal: { sets: ['SCHOLOMANCE'] } }), []);
  const mini = cardsOf('DARKMOON_FAIRE', version).filter((card) => card.mini);
  const owned = collection(Object.fromEntries(mini.map((card) => [card.id, [playset(card), 0, 0, 0]])));
  assert.deepEqual(fixed({ goal: { sets: ['DARKMOON_FAIRE'] }, collection: owned }), []);
});

test('path_of_arthas_is_sold_like_a_mini_set', () => {
  const changes: Changes = { version: '2022-12-06', goal: { sets: ['PATH_OF_ARTHAS'] }, currencies: ['gold'] };
  const bought = build({ ...changes, buyMiniSets: true });
  assert.deepEqual(bought.fixed, [{ set: 'PATH_OF_ARTHAS', what: 'mini-set', prices: { gold: 2000 } }]);
  assert.ok(bought.request.cards.filter((card) => card.wanted > 0).every((card) => card.owned[0] === playset(card)));

  const crafted = build(changes);
  assert.deepEqual(crafted.fixed, []);
  for (const card of crafted.request.cards.filter(({ wanted }) => wanted > 0)) {
    assert.deepEqual([card.craftable, card.owned, card.packQualities], [true, [0, 0, 0], [false, false, false]]);
  }
});

test('core_switch', () => {
  // Cenarius and some common cards had free Core copies from 2021 on.
  const version = '2021-03-30';
  const common = data.core.find(({ id, from }) => data.versions[from].id === version
    && spansOf.get(id)!.some((card) => card.rarity === 'common' && card.set === 'EXPERT1' && card.to === null))!.id;
  const locked = (countCore: boolean, when: 'then' | 'now' = 'then') => {
    const built = build({ version, countCore, goal: { sets: ['EXPERT1'] } }, when);
    return [CENARIUS, common].map((id) => cardOf(built, id).locked);
  };
  assert.deepEqual(locked(true), [1, 2]);
  assert.deepEqual(locked(false), [0, 0]);
  // Cenarius left the Core set in March 2025.
  assert.equal(locked(true, 'now')[0], 0);
});

test('collection_goes_into_the_request', () => {
  const version = '2018-12-04';
  const [first, second, third] = cardsOf('TROLL', version).filter(({ rarity }) => rarity === 'common');
  const outside = cardsOf('GVG', version)[0];
  const adventure = cardsOf('KARA', version)[0];
  const built = build({
    version, goal: { sets: ['TROLL'] },
    collection: collection({
      [first.id]: [1, 2, 0, 3], [second.id]: [300, 0, 0, 0], [third.id]: [0, 0, 0, 0],
      [outside.id]: [2, 0, 0, 0], [adventure.id]: [2, 1, 0, 0],
    }, 1234),
  });
  assert.equal(built.request.startingDust, 1234);
  assert.deepEqual(cardOf(built, first.id).owned, [1, 2, 3]);
  // The engine counts copies up to 255.
  assert.deepEqual(cardOf(built, second.id).owned, [255, 0, 0]);
  // For the mode that dusts everything outside the goal.
  for (const card of [outside, adventure]) {
    assert.equal(cardOf(built, card.id).wanted, 0);
    assert.equal(cardOf(built, card.id).owned[0], 2);
  }
  assert.ok(!packed(built).has(adventure.id));
  assert.equal(built.skippedCards, 0);
});

test('diamond_copy_counts', () => {
  const built = build({ goal: { sets: ['OG'] }, collection: collection({ 38496: [0, 0, 1, 0] }) });
  assert.deepEqual([cardOf(built, 38496).owned, cardOf(built, 38496).locked], [[0, 0, 0], 1]);
  assert.equal(cardOf(built, 38505).locked, 0);
});

test('gift_copies_give_no_dust', () => {
  // C'Thun was a gift, his golden copy was not. Some common cards have a golden copy that is a prize.
  const prize = cardsOf('TITANS', '2023-08-01').find(({ gift, rarity }) => gift === 'golden' && rarity === 'common')!;
  const built = build({ collection: collection({ [CTHUN]: [1, 1, 0, 0], [prize.id]: [1, 2, 0, 0] }) });
  assert.deepEqual([cardOf(built, CTHUN).owned, cardOf(built, CTHUN).locked], [[0, 1, 0], 1]);
  assert.deepEqual([cardOf(built, prize.id).owned, cardOf(built, prize.id).locked], [[1, 0, 0], 2]);
});

test('free_copies_count_only_in_a_normal_goal', () => {
  // Cenarius had a free Core copy then and a signature copy in Caverns of Time packs. In a golden or signature
  // goal the free copy would only turn the normal one, which pays for an upgrade, into an extra copy.
  const version = '2023-11-14';
  const goalCards = (quality: Settings['goal']['quality'], copies: [number, number, number, number], countCore = false) => {
    const built = build({
      version, countCore, goal: { sets: ['EXPERT1'], quality }, collection: collection({ [CENARIUS]: copies }),
    });
    return Object.fromEntries(goalOf(built).map((id) => [id, cardOf(built, id)]));
  };
  for (const quality of ['golden', 'signature'] as const) {
    const plain = goalCards(quality, [1, 0, 0, 0]);
    assert.deepEqual([plain[CENARIUS].owned, plain[CENARIUS].locked], [[1, 0, 0], 0]);
    assert.deepEqual(goalCards(quality, [1, 0, 0, 0], true), plain, `Core, ${quality}`);
    assert.deepEqual(goalCards(quality, [1, 0, 1, 0]), plain, `diamond, ${quality}`);
  }
  assert.equal(goalCards('any', [1, 0, 1, 0], true)[CENARIUS].locked, 2);

  // The normal C'Thun was a gift. It gives no dust, and it is not in the way of the golden one.
  const cthun = build({ goal: { sets: ['OG'], quality: 'golden' }, collection: collection({ [CTHUN]: [1, 0, 0, 0] }) });
  assert.deepEqual([cardOf(cthun, CTHUN).owned, cardOf(cthun, CTHUN).locked], [[0, 0, 0], 0]);

  // Outside the goal a free copy makes the other ones extra, and that brings dust.
  const outside = build({ version, countCore: true, goal: { sets: ['TITANS'], quality: 'golden' }, mainPack: 'wild' });
  assert.deepEqual([cardOf(outside, CENARIUS).wanted, cardOf(outside, CENARIUS).locked], [0, 1]);
});

test('future_and_unknown_cards_are_skipped', () => {
  const coreCopy = data.core[0].core;
  const free = data.cards.find(({ set }) => set === 'DEMON_HUNTER_INITIATE')!.id;
  const future = cardsOf('BE', '2026-10-20')[0].id;
  const changes: Changes = {
    version: '2020-04-07',
    collection: collection({
      [future]: [2, 1, 0, 0], 999999999: [1, 0, 0, 0],
      // These are known.
      [coreCopy]: [2, 0, 0, 0], [free]: [2, 0, 0, 0], 38505: [1, 0, 0, 0],
      // Without copies there is nothing to skip.
      999999998: [0, 0, 0, 0],
    }),
  };
  const [then, now] = [build(changes), build(changes, 'now')];
  assert.equal(then.skippedCards, 2);
  assert.equal(now.skippedCards, 1);
  assert.ok(!then.cardIds.includes(future));
  assert.deepEqual(cardOf(now, future).owned, [2, 1, 0]);
  // The cards of the Demon Hunter came in 2020, but nobody has to know them in 2014.
  assert.equal(build({ ...changes, version: '2016-12-01' }).skippedCards, 2);
});

test('signature_goal', () => {
  const goal = { quality: 'signature' } as const;
  const known = new Map(data.signature.map(({ id, from }) => [id, from]));
  for (const version of ['2022-12-06', '2023-08-01', '2024-03-19', '2026-10-20']) {
    const built = build({ version, goal, dust: 'off' });
    const ids = goalOf(built);
    const released = data.signature.filter(({ from }) => from <= version);
    assert.deepEqual(new Set(ids), new Set(released.map(({ id }) => id)), version);
    for (const id of ids) {
      assert.equal(cardOf(built, id).craftable, false, `card ${id}`);
      assert.ok(known.get(id)! <= version, `card ${id}`);
    }
    // Neither an adventure nor a mini-set brings a signature copy.
    assert.deepEqual(build({ version, goal, buyMiniSets: true }).fixed, [], version);
  }
  assert.equal(errorOf({ version: '2022-09-27', goal }), 'empty-goal');
});

test('old_signature_cards_come_from_caverns_of_time', () => {
  const packsWith = (built: Built, id: number) => built.packIds.filter((pack) => poolOf(built, pack).includes(id));
  // Loatheb is a card of an adventure. Cenarius has a pack of his own, and it gives his signature copy too.
  const signature = build({ goal: { quality: 'signature' } });
  assert.deepEqual(packsWith(signature, LOATHEB), ['wonders']);
  assert.deepEqual(cardOf(signature, LOATHEB).packQualities, [false, false, true]);
  assert.deepEqual(packsWith(signature, CENARIUS), ['expert1', 'wonders']);
  assert.deepEqual(cardOf(signature, CENARIUS).packQualities, [true, true, true]);

  // In other goals Caverns of Time packs do not have Cenarius, because they would give usual copies too.
  const any = build({});
  assert.deepEqual(packsWith(any, LOATHEB), ['wonders']);
  assert.deepEqual(cardOf(any, LOATHEB).packQualities, [false, false, true]);
  assert.deepEqual(packsWith(any, CENARIUS), ['expert1']);
  assert.deepEqual(cardOf(any, CENARIUS).packQualities, [true, true, true]);
  // The normal copy of C'Thun was a gift.
  assert.deepEqual(cardOf(any, CTHUN).packQualities, [false, true, true]);

  // Wild packs have the cards of both sets, but not the guests of Caverns of Time.
  for (const quality of ['any', 'signature'] as const) {
    const wild = build({ mainPack: 'wild', extraPacks: [{ id: 'golden-wonders', count: 1 }], goal: { quality } });
    assert.deepEqual(packsWith(wild, LOATHEB), ['golden-wonders'], quality);
    assert.deepEqual(packsWith(wild, CENARIUS), quality === 'any' ? ['wild'] : ['golden-wonders', 'wild'], quality);
  }

  // Before the set there was no such copy.
  const before = build({ version: '2023-08-01' });
  assert.deepEqual(packsWith(before, LOATHEB), []);
  assert.deepEqual(cardOf(before, CENARIUS).packQualities, [true, true, false]);
});

test('free_cards_are_not_in_goal', () => {
  for (const { id: version } of data.versions) {
    for (const quality of ['any', 'golden'] as const) {
      const built = build({ version, goal: { quality } });
      const index = data.versions.findIndex(({ id }) => id === version);
      for (const { id, set, gift } of cardsAt(data, index)) {
        const isFree = ['free', 'reward'].includes(setKinds.get(set)!);
        const isGift = gift === 'both' || gift === (quality === 'any' ? 'normal' : 'golden');
        if (isFree || isGift) assert.ok(!goalOf(built).includes(id), `${version}: card ${id} of ${set} in ${quality}`);
      }
    }
  }
});

test('quality_of_the_goal', () => {
  const golden = build({ goal: { sets: ['TITANS'], quality: 'golden', percent: 40 } });
  assert.deepEqual(golden.request.goal, { quality: 'golden', percent: 40 });
  assert.deepEqual(build({}).request.goal, { quality: 'normal', percent: 100 });
  // A common card with a golden copy that is only a prize.
  const prize = cardsOf('TITANS', '2026-10-20').find(({ gift }) => gift === 'golden')!;
  assert.ok(!goalOf(golden).includes(prize.id));
  assert.deepEqual(cardOf(golden, prize.id).packQualities, [true, false, false]);
  assert.equal(cardOf(golden, prize.id).craftable, false);
  assert.equal(cardOf(build({}), prize.id).craftable, true);
});

test('first_legendary_bonus_is_used_up', () => {
  const version = '2018-12-04';
  const [card] = cardsOf('TROLL', version);
  const opened = (cards: Collection['cards']) => {
    const built = build({ version, collection: collection(cards) });
    return ['troll', 'boomsday'].map((pack) => packOf(built, pack).openedBefore);
  };
  assert.deepEqual(opened({ [card.id]: [0, 1, 0, 0] }), [10, 0]);
  assert.deepEqual(opened({ [card.id]: [0, 0, 0, 0] }), [0, 0]);
  assert.deepEqual(opened({}), [0, 0]);

  // Loatheb comes from an adventure, although Caverns of Time packs have his signature copy.
  const loatheb = build({ version: '2023-08-31', collection: collection({ [LOATHEB]: [1, 0, 0, 0] }) });
  assert.ok(poolOf(loatheb, 'wonders').includes(LOATHEB));
  assert.equal(packOf(loatheb, 'wonders').openedBefore, 0);
  const cenarius = build({ goal: { quality: 'signature' }, collection: collection({ [CENARIUS]: [1, 0, 0, 0] }) });
  assert.ok(poolOf(cenarius, 'wonders').includes(CENARIUS));
  assert.deepEqual(['wonders', 'expert1'].map((pack) => packOf(cenarius, pack).openedBefore), [0, 10]);

  // The free copies of Lor'themar come from no pack, his signature copy does.
  const lorthemar = (...copies: [number, number, number, number]) =>
    packOf(build({ collection: collection({ [LORTHEMAR]: copies }) }), 'return-of-the-lich-king').openedBefore;
  assert.deepEqual([lorthemar(1, 1, 0, 0), lorthemar(1, 1, 0, 1)], [0, 10]);
  // Only his normal copy was a gift.
  const cthun = (...copies: [number, number, number, number]) =>
    packOf(build({ collection: collection({ [CTHUN]: copies }) }), 'og').openedBefore;
  assert.deepEqual([cthun(1, 0, 0, 0), cthun(1, 1, 0, 0)], [0, 10]);

  // A bought mini-set opens no pack.
  const bought = build({ version: '2021-01-21', buyMiniSets: true, goal: { sets: ['DARKMOON_FAIRE'] } });
  assert.equal(bought.fixed.length, 1);
  assert.equal(packOf(bought, 'darkmoon-faire').openedBefore, 0);
});

test('empty_goal', () => {
  assert.equal(errorOf({ version: '2014-03-11', goal: { classes: ['DEATHKNIGHT'] } }), 'empty-goal');
  assert.equal(errorOf({ version: '2014-03-11', goal: { classes: ['DEATHKNIGHT'] } }, 'now'), 'empty-goal');
  assert.equal(errorOf({ goal: { rarities: [] } }), 'empty-goal');
  assert.equal(errorOf({ goal: { classes: [] } }), 'empty-goal');
  assert.equal(errorOf({ goal: { sets: [] } }), 'empty-goal');
  assert.equal(errorOf({ version: '2014-03-11', goal: { sets: ['TITANS'] } }), 'empty-goal');
});

test('settings_that_make_no_sense_are_no_exception', () => {
  assert.equal(errorOf({ version: '2014-03-12' }), 'unknown-version');
  assert.equal(errorOf({ version: '' }), 'unknown-version');
  // The engine checks the percent.
  for (const percent of [0, 101, 50.5, NaN]) assert.equal(errorOf({ goal: { percent } }), null);
  assert.deepEqual(build({ currencies: [] }).request.prices, []);
});

test('missing_price_stays_missing', () => {
  const prices = (changes: Changes) => {
    const built = build(changes);
    return Object.fromEntries(built.packIds.map((id, i) => [id, built.request.prices.map(({ bundles }) => bundles[i])]));
  };
  // The web shop sold old packs for real money only, and there were no runestones.
  const old = prices({ version: '2018-08-07', currencies: ['gold', 'USD', 'runestones', 'CAD'] });
  assert.equal(old.gvg[0], null);
  assert.equal(old.gvg[1]!.find(({ packs }) => packs === 1), undefined);
  assert.ok(old.gvg[1]!.length > 0);
  assert.deepEqual(old.gvg.slice(2), [null, null]);
  assert.deepEqual(old.boomsday[0], [{ packs: 1, price: 100 }]);

  // On sale, but nobody wrote down the price.
  assert.deepEqual(prices({ mainPack: 'signature', currencies: ['runestones'] }),
    { 'signature-return-of-the-lich-king': [null] });
  // Never sold on their own.
  assert.ok(Object.values(prices({ mainPack: 'class' })).every(([price]) => price === null));
  // The shop sold the adventure for runestones only.
  const naxxramas = build({ version: '2022-12-06', goal: { sets: ['NAXX'] }, currencies: ['gold', 'runestones'] });
  assert.deepEqual(naxxramas.fixed[0].prices, { gold: 'not-sold', runestones: 2500 });
  // Nobody pays for a gift.
  assert.deepEqual(prices({ mainPack: 'standard', extraPacks: [{ id: 'titans', count: 1 }] }).titans, [null]);
});

test('not_sold_and_unknown_are_two_answers', () => {
  const currencies = ['gold', 'USD', 'GBP', 'runestones'];
  // The shop sells the adventures for gold and runestones only. Nobody wrote down some prices of a mini-set.
  const whole = Object.fromEntries(build({ buyMiniSets: true, currencies }).fixed.map(({ set, prices }) => [set, prices]));
  assert.deepEqual(whole.NAXX, { gold: 2800, USD: 'not-sold', GBP: 'not-sold', runestones: 2500 });
  assert.deepEqual(whole.ESCAPEFROM_VIOLET_HOLD, { gold: 2500, USD: 1999, GBP: 'unknown', runestones: 'unknown' });

  const packs = (changes: Changes) => build({ currencies, ...changes }).unpricedPacks;
  assert.deepEqual(packs({}), { gold: null, USD: null, GBP: 'unknown', runestones: null });
  // The shop never sold the packs of a year on their own.
  assert.deepEqual(packs({ mainPack: 'year' }),
    { gold: 'not-sold', USD: 'not-sold', GBP: 'not-sold', runestones: 'not-sold' });
  assert.deepEqual(packs({ mainPack: 'golden-wild' }), { gold: 'unknown', USD: null, GBP: 'unknown', runestones: 'unknown' });
  // One pack that is not sold is enough: only the web shop had the old ones, for real money.
  const old: Changes = { version: '2018-08-07', currencies: ['gold', 'USD', 'runestones', 'CAD'] };
  assert.deepEqual(packs({ ...old, goal: { sets: ['GVG', 'BOOMSDAY'] } }),
    { gold: 'not-sold', USD: null, runestones: 'not-sold', CAD: 'not-sold' });
  assert.equal(packs({ ...old, goal: { sets: ['BOOMSDAY'] } }).gold, null);
  // Nobody pays for a gift.
  assert.equal(packs({ extraPacks: [{ id: 'year-of-the-dragon', count: 1 }] }).gold, null);

  assert.equal(missingPrice([1, 'unknown', 'not-sold', 'unknown']), 'not-sold');
  assert.equal(missingPrice([1, 'unknown', null]), 'unknown');
  assert.equal(missingPrice([0, null]), null);
});

test('main_packs_hold_missing_cards', () => {
  const version = '2018-12-04';
  assert.deepEqual(build({ version, goal: { sets: ['TROLL', 'BOOMSDAY'] } }).packIds, ['boomsday', 'troll']);

  const has = (set: string, copies: [number, number, number, number]) =>
    Object.fromEntries(cardsOf(set, version).map((card) => [card.id, copies]));
  const packs = (changes: Changes) => build({ version, goal: { sets: ['TROLL', 'BOOMSDAY'] }, ...changes }).packIds;
  assert.deepEqual(packs({ collection: collection(has('TROLL', [2, 0, 0, 0])) }), ['boomsday']);
  assert.deepEqual(packs({ collection: collection(has('TROLL', [0, 2, 0, 0])) }), ['boomsday']);
  assert.deepEqual(packs({ collection: collection(has('TROLL', [1, 0, 0, 0])) }), ['boomsday', 'troll']);
  // This mode dusts the golden copies at the start, so the cards are missing again.
  const golden = collection(has('TROLL', [0, 2, 0, 0]));
  assert.deepEqual(packs({ collection: golden, dust: 'extras-and-premium' }), ['boomsday', 'troll']);
  // A golden goal does not count normal copies.
  assert.deepEqual(packs({
    collection: collection(has('TROLL', [2, 0, 0, 0])), goal: { sets: ['TROLL', 'BOOMSDAY'], quality: 'golden' },
  }), ['boomsday', 'troll']);

  // Caverns of Time packs have Loatheb, but only his signature copy. That is no help with a golden goal.
  const naxxramas = build({ goal: { sets: ['NAXX'], quality: 'golden' } });
  assert.ok(poolOf(naxxramas, 'wonders').includes(LOATHEB));
  assert.ok(naxxramas.packIds.includes('troll'));
  assert.equal(naxxramas.onlyDust, true);

  // No pack gives a card of the Hall of Fame, so all of them give dust.
  assert.deepEqual(packs({ goal: { sets: ['HOF'] } }), packs({ goal: { sets: 'all' } }));
});

test('packs_that_only_give_dust', () => {
  // The sets of 2021 left Standard, so the Standard packs of today have no card of this goal.
  const goal = { version: '2021-08-03', mainPack: 'standard', goal: { sets: 'standard' } } as const;
  assert.equal(build(goal).onlyDust, false);
  assert.equal(build(goal, 'now').onlyDust, true);
  // The free pack helps, but the player cannot buy more of it.
  const extraPacks = [{ id: 'stormwind', count: 1 }];
  const withGift = build({ ...goal, extraPacks }, 'now');
  assert.ok(poolOf(withGift, 'stormwind').some((id) => goalOf(withGift).includes(id)));
  assert.equal(withGift.onlyDust, true);

  assert.equal(build({ version: '2018-12-04', goal: { sets: ['HOF'] } }).onlyDust, true);
  // One missing card is enough.
  const cards = cardsOf('TROLL', '2018-12-04');
  const all = (rest: number) => collection(Object.fromEntries(cards.slice(rest).map(({ id }) => [id, [2, 0, 0, 0]])));
  const troll = (rest: number) =>
    build({ version: '2018-12-04', goal: { sets: ['TROLL'] }, collection: all(rest) }).onlyDust;
  assert.deepEqual([troll(1), troll(0)], [false, true]);
});

test('packs_on_sale', () => {
  const packs = (version: string, mainPack: PackType = 'expansion') => build({ version, mainPack }).packIds;
  assert.deepEqual(packs('2016-08-11'), ['expert1', 'tgt', 'og']);
  assert.deepEqual(packs('2018-04-12').slice(0, 4), ['expert1', 'gvg', 'tgt', 'og']);
  // The first golden pack was a gift, and the shop had none.
  assert.equal(errorOf({ version: '2018-04-12', mainPack: 'golden' }), 'pack-not-available');
  assert.ok(!packs('2022-12-06', 'golden').includes('golden-expert1'));
  assert.equal(errorOf({ version: '2016-08-11', mainPack: 'standard' }), 'pack-not-available');
  // Never sold on their own, but the player can choose them.
  assert.deepEqual(packs('2023-11-14', 'catch-up'), ['catch-up-wild-west']);
  assert.deepEqual(packs('2024-03-19', 'year'), ['year-of-the-dragon', 'year-of-the-phoenix']);
});

test('class_packs', () => {
  const version = '2022-12-06';
  const mage = build({ version, mainPack: 'class', packClass: 'MAGE' });
  assert.deepEqual(mage.packIds, ['class-mage']);
  for (const id of poolOf(mage, 'class-mage')) assert.ok(spansOf.get(id)![0].classes.includes('MAGE'), `card ${id}`);
  assert.equal(build({ version, mainPack: 'class' }).packIds.length, 11);
  assert.equal(errorOf({ version: '2022-09-27', mainPack: 'class', packClass: 'DEATHKNIGHT' }), 'pack-not-available');
  // Another type of packs has no class.
  assert.deepEqual(build({ version, packClass: 'MAGE' }).packIds, build({ version }).packIds);
});

test('standard_and_wild_packs', () => {
  const setsIn = (changes: Changes, pack: string) => {
    const built = build(changes);
    const cards = cardsAt(data, data.versions.findIndex(({ id }) => id === changes.version));
    const ids = new Set(poolOf(built, pack));
    return new Set(cards.filter(({ id }) => ids.has(id)).map(({ set }) => set));
  };
  assert.deepEqual(setsIn({ version: '2021-08-03', mainPack: 'standard' }, 'standard'),
    new Set(['BLACK_TEMPLE', 'SCHOLOMANCE', 'DARKMOON_FAIRE', 'THE_BARRENS', 'STORMWIND']));
  const wild = ['GVG', 'TGT', 'OG', 'GANGS', 'UNGORO', 'ICECROWN', 'LOOTAPALOOZA', 'GILNEAS', 'BOOMSDAY', 'TROLL', 'DALARAN',
    'ULDUM', 'DRAGONS', 'EXPERT1'];
  assert.deepEqual(setsIn({ version: '2021-08-03', mainPack: 'wild' }, 'wild'), new Set(wild));
  // Since patch 23.4 also the craftable Legacy cards.
  assert.deepEqual(setsIn({ version: '2022-06-01', mainPack: 'wild' }, 'wild'),
    new Set([...wild, 'BLACK_TEMPLE', 'SCHOLOMANCE', 'DARKMOON_FAIRE', 'LEGACY']));
});

test('packs_leave_out_cards_that_never_drop', () => {
  const built = build({});
  const inPacks = packed(built);
  for (const { id, set, gift, noPack } of cardsAt(data, data.versions.length - 1)) {
    if (!inPacks.has(id)) continue;
    const { packQualities } = cardOf(built, id);
    const signatureOnly = !packQualities[0] && !packQualities[1];
    assert.ok(packQualities.includes(true), `card ${id}`);
    if (noPack || gift === 'both') assert.ok(signatureOnly && packQualities[2], `card ${id} of ${set}`);
    else assert.deepEqual(packQualities.slice(0, 2), [gift !== 'normal', gift !== 'golden'], `card ${id} of ${set}`);
  }
  // A Galakrond can be crafted, but no pack has it.
  assert.ok(!inPacks.has(57419));

  // Lor'themar Theron comes only as a signature copy, so a Catch-Up pack cannot give him.
  const extraPacks = [{ id: 'return-of-the-lich-king', count: 1 }];
  const catchUp = build({ version: '2023-11-14', mainPack: 'catch-up', extraPacks });
  assert.ok(!poolOf(catchUp, 'catch-up-wild-west').includes(LORTHEMAR));
  assert.ok(poolOf(catchUp, 'return-of-the-lich-king').includes(LORTHEMAR));
});

test('pack_contents_come_from_the_drop_table', () => {
  const version = '2023-11-14';
  const { drops } = rulesAt(data, version);
  const built = build({
    version,
    extraPacks: [
      { id: 'golden-titans', count: 3 }, { id: 'golden-the-barrens', count: 1 }, { id: 'catch-up-wild-west', count: 1 },
    ],
  });
  const normal = packOf(built, 'titans');
  assert.deepEqual({ ...normal.content, cards: [] },
    { kind: 'fixed', cards: [], drops: drops.normal!.drops, filler: 'normal', rareShare: drops.normal!.rareShare });
  const golden = packOf(built, 'golden-titans');
  const table = drops['golden-expansion']!;
  assert.deepEqual({ ...golden.content, cards: [] },
    { kind: 'fixed', cards: [], drops: table.drops, filler: 'golden', rareShare: table.rareShare });

  // Forged in the Barrens has no signature cards, so the row for them is left out.
  const barrens = packOf(built, 'golden-the-barrens').content;
  assert.equal(drops.golden!.drops[0].quality, 'signature');
  assert.deepEqual(barrens.drops, drops.golden!.drops.slice(1));

  const catchUp = packOf(built, 'catch-up-wild-west').content;
  assert.ok(catchUp.kind === 'catch-up');
  assert.equal(catchUp.slots.length, 5);
  assert.deepEqual([catchUp.cap, catchUp.base, catchUp.slope], [10, 14.5, 18]);
  assert.deepEqual(new Set(catchUp.slots[4].map((card) => spansOf.get(built.cardIds[card])![0].set)), new Set(['TITANS']));
});

test('unknown_and_missing_extra_packs', () => {
  assert.equal(errorOf({ extraPacks: [{ id: 'abc', count: 1 }] }), 'pack-not-available');
  const extraPacks = [{ id: 'titans', count: 1 }];
  assert.equal(errorOf({ version: '2023-05-31', extraPacks }), 'pack-not-available');
  assert.equal(errorOf({ version: '2023-05-31', extraPacks }, 'now'), null);
  // Even if there are none of them.
  assert.equal(errorOf({ extraPacks: [{ id: 'abc', count: 0 }] }), 'pack-not-available');
  // A gift can be a pack that the shop never sold.
  const gift = build({ version: '2018-04-12', extraPacks: [{ id: 'golden-expert1', count: 2 }] });
  assert.equal(packOf(gift, 'golden-expert1').gift, 2);
});

test('free_and_bought_packs_are_one_kind', () => {
  // Each pack with its number of gifts and its price, or null if it is not for sale.
  const packs = (extraPacks: Settings['extraPacks'], changes: Changes = {}) => {
    const { request, packIds } = build({
      version: '2018-12-04', goal: { sets: ['TROLL', 'BOOMSDAY'] }, currencies: ['gold'], extraPacks, ...changes,
    });
    const [{ bundles }] = request.prices;
    assert.equal(bundles.length, request.packs.length);
    return request.packs.map(({ gift, forSale }, i) => [packIds[i], gift, forSale && bundles[i]![0].price]);
  };
  assert.deepEqual(packs([]), [['boomsday', 0, 100], ['troll', 0, 100]]);
  assert.deepEqual(packs([{ id: 'troll', count: 10 }]), [['troll', 10, 100], ['boomsday', 0, 100]]);
  // The same pack twice in the settings.
  assert.deepEqual(packs([{ id: 'troll', count: 2 }, { id: 'boomsday', count: 1 }, { id: 'troll', count: 3 }]),
    [['troll', 5, 100], ['boomsday', 1, 100]]);
  // Another type, and a set without missing cards: the player does not buy these packs.
  assert.deepEqual(packs([{ id: 'golden-expert1', count: 1 }, { id: 'gilneas', count: 4 }]),
    [['golden-expert1', 1, false], ['gilneas', 4, false], ['boomsday', 0, 100], ['troll', 0, 100]]);
  // No packs at all.
  assert.deepEqual(packs([{ id: 'golden-expert1', count: 0 }, { id: 'troll', count: 0 }]),
    [['boomsday', 0, 100], ['troll', 0, 100]]);
  // The gifts do not use up the bonus before the first of them is open.
  const { request } = build({ version: '2018-12-04', goal: { sets: ['TROLL'] }, extraPacks: [{ id: 'troll', count: 10 }] });
  assert.deepEqual(request.packs.map(({ openedBefore }) => openedBefore), [0]);
});

test('estimates_name_the_records_in_use', () => {
  const { estimates } = build({ version: '2022-09-27', currencies: ['USD', 'runestones', 'GBP'] });
  for (const key of ['rules:2022-09-27', 'drops:normal:2022-09-27', 'pack:expert1', 'price:expansion:USD']) {
    assert.ok(estimates.includes(key), key);
  }
  // The price in runestones is known exactly, and the golden table is not in use.
  assert.ok(!estimates.includes('price:expansion:runestones'));
  assert.ok(!estimates.some((key) => key.startsWith('drops:golden')));
  assert.equal(new Set(estimates).size, estimates.length);

  // The goal comes from the chosen version, the cards from the newest one.
  assert.ok(build({ version: '2026-03-17' }, 'now').estimates.includes('version:2026-03-17'));
  assert.ok(!build({ version: '2026-05-05' }).estimates.some((key) => key.startsWith('version:')));

  // Exact odds, but Reno in signature quality is disputed.
  const wonders = build({ goal: { sets: ['WONDERS'] }, currencies: ['gold'] }).estimates;
  assert.ok(wonders.includes('signature:2883'));
  assert.ok(!wonders.some((key) => key.startsWith('drops:') || key.startsWith('rules:')));
  assert.ok(!build({ goal: { sets: ['TROLL'] } }).estimates.some((key) => key.startsWith('signature:')));

  // No price is no estimate.
  assert.ok(!build({ mainPack: 'signature', currencies: ['runestones'] }).estimates.some((key) => key.startsWith('price:')));

  const miniSet = build({ version: '2021-06-03', buyMiniSets: true, goal: { sets: ['THE_BARRENS'] } }).estimates;
  assert.ok(miniSet.includes('price:THE_BARRENS:mini-set:USD'));
});

test('every_request_rests_on_the_pity_curve', () => {
  // Nobody but the players describes how the chance grows, not even for the official odds of today.
  for (const [version, when] of [['2014-03-11', 'then'], ['2023-08-01', 'then'], ['2014-03-11', 'now']] as const) {
    const { estimates } = build({ version, currencies: [], goal: { sets: ['EXPERT1'] } }, when);
    assert.ok(estimates.includes('model:pity-curve'), `${version} ${when}`);
    assert.match(estimateSource(data, 'model:pity-curve', version, when)!, /^https:.*pity_timer/);
  }
  assert.equal(estimateSource(data, 'model:abc', '2014-03-11', 'then'), null);
});

test('every_estimate_has_a_source', () => {
  for (const { id: version } of data.versions) {
    for (const when of ['then', 'now'] as const) {
      const currencies = ['gold', 'USD', 'EUR', 'GBP', 'runestones'];
      const { estimates } = build({ version, buyMiniSets: true, currencies }, when);
      for (const key of estimates) assert.match(estimateSource(data, key, version, when)!, /^https:/, key);
    }
  }
  const source = (key: string, when: 'then' | 'now' = 'then') => estimateSource(data, key, '2020-01-21', when);
  assert.equal(source('pack:wild'), data.packs.find(({ id }) => id === 'wild')!.source);
  // One key for all days: the day decides.
  assert.notEqual(source('price:NAXX:adventure:gold'), source('price:NAXX:adventure:gold', 'now'));
  assert.equal(source('price:TITANS:mini-set:gold'), null);
  assert.equal(source('abc'), null);
});

test('the_engine_accepts_every_pack_type', async () => {
  const engine = await import('../crates/engine-wasm/pkg/engine_wasm.js');
  engine.initSync({ module: readFileSync(new URL('../crates/engine-wasm/pkg/engine_wasm_bg.wasm', import.meta.url)) });

  const cases: [PackType, string][] = [
    ['expansion', '2014-03-11'], ['standard', '2021-06-03'], ['wild', '2022-06-01'], ['class', '2022-12-06'],
    ['year', '2025-11-04'], ['golden', '2022-09-27'], ['golden-standard', '2022-12-06'], ['golden-wild', '2024-03-19'],
    ['signature', '2022-12-06'], ['catch-up', '2023-11-14'],
  ];
  assert.deepEqual(new Set(cases.map(([type]) => type)), new Set(data.packs.map(({ type }) => type)));
  for (const [mainPack, version] of cases) {
    for (const when of ['then', 'now'] as const) {
      for (const quality of ['any', 'golden'] as const) {
        const extraPacks = when === 'then' ? [] : [{ id: 'golden-wonders', count: 2 }, { id: 'catch-up-be', count: 1 }];
        const { request, packIds } = build({
          version, mainPack, extraPacks, buyMiniSets: true, countCore: true, currencies: ['gold', 'USD'], goal: { quality },
        }, when);
        const answer = JSON.parse(engine.run(JSON.stringify(request), 2, 1n));
        const name = `${mainPack} ${when} ${quality}`;
        assert.equal(answer.error, undefined, `${name}: ${JSON.stringify(answer.error)}`);
        assert.equal(answer.packs.length, 2, name);
        assert.equal(answer.byKind.length, packIds.length, name);
        assert.ok(answer.packs[0] > 0, name);
      }
    }
  }

  // Free packs of a kind to buy save as many bought ones.
  const troll = (count: number) => {
    const { request, packIds } = build({
      version: '2018-12-04', goal: { sets: ['TROLL'] }, currencies: ['gold'], extraPacks: [{ id: 'troll', count }],
    });
    assert.deepEqual(packIds, ['troll']);
    return JSON.parse(engine.run(JSON.stringify(request), 50, 1n));
  };
  const [none, ten] = [troll(0), troll(10)];
  assert.deepEqual(ten.packs, none.packs.map((packs: number) => packs - 10));
  assert.deepEqual(ten.costs, [ten.packs.map((packs: number) => packs * 100)]);
  assert.deepEqual(ten.byKind, none.byKind);

  const signatures = (percent: number, changes: Changes = {}) => {
    const { request } = build({ ...changes, goal: { quality: 'signature', percent, ...changes.goal } });
    return JSON.parse(engine.run(JSON.stringify(request), 2, 1n));
  };
  assert.ok(signatures(99).packs[0] > 0);
  // Wild packs give the four Old Gods.
  assert.ok(signatures(100, { mainPack: 'wild', goal: { sets: ['OG'] } }).packs[0] > 0);
  // Gnomelia is a Legacy card, and only Wild packs give her.
  assert.ok(!packed(build({ goal: { quality: 'signature' } })).has(109169));
  assert.deepEqual(signatures(100).error, { kind: 'unreachable', details: { missingCopies: 1 } });
});
