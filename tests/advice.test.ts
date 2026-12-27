// Which pack to open next, with the real engine.

import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { defaultSettings } from '../src/app/state/link.ts';
import {
  type Advised, adviseOn, bestOffers, currenciesOfShop, missingCards, neededOf, type Offer, type Scope,
} from '../src/model/advice.ts';
import { cardsForGoals, type Collection, playset, type Settings } from '../src/model/buildRequest.ts';
import { NO_COLLECTION, withCopies } from '../src/model/collection.ts';
import { today, withPack } from '../src/model/packRecord.ts';
import { EngineThreads } from '../tools/calc/threads.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const usual = defaultSettings(data);
const now = today(data);
const cardsOf = (...sets: string[]) => cardsForGoals(data, 'any', now).filter(({ set }) => sets.includes(set));
const [icecrown, ungoro] = ['ICECROWN', 'UNGORO'].map((set) => cardsOf(set));

let engine: EngineThreads;
before(() => {
  engine = new EngineThreads(4);
});
after(() => engine.close());

function settings(goal: Partial<Settings['goal']>, changes: Partial<Settings> = {}): Settings {
  return { ...usual, buyMiniSets: false, ...changes, goal: { ...usual.goal, ...goal } };
}

async function open(settings: Settings, scope: Scope = 'settings') {
  const advised = await adviseOn(data, engine, settings, scope);
  if (advised.kind !== 'open') assert.fail(advised.kind);
  return advised;
}

const ids = (offers: Offer[]) => offers.map(({ id }) => id);

test('packs_with_more_missing_cards_come_first', async () => {
  // Of Un'Goro only one common card is missing.
  const [last] = ungoro.filter(({ rarity }) => rarity === 'common');
  const collection = withCopies(NO_COLLECTION, ungoro.filter((card) => card !== last), Infinity);
  const { offers, state } = await open(settings({ sets: ['ICECROWN', 'UNGORO'] }, { collection }));
  assert.deepEqual(ids(offers), ['icecrown', 'ungoro']);
  assert.equal(offers[0].worth, 1);
  assert.ok(offers[1].worth > 0 && offers[1].worth < 0.7, `${offers[1].worth}`);
  assert.ok(offers[0].chance > 0.99 && offers[0].chance <= 1);
  assert.ok(offers[0].copies > 4 && offers[1].copies <= 2);
  // Of a set that is almost full the packs give dust.
  assert.ok(offers[1].dust > 40 && offers[0].dust < offers[1].dust);
  const copies = icecrown.reduce((sum, card) => sum + playset(card), playset(last));
  assert.equal(state.missingCopies, copies);
  assert.equal(missingCards(state.built).length, icecrown.length + 1);
  assert.deepEqual(bestOffers(offers), [offers[0]]);
});

test('advice_follows_what_was_in_the_packs', async () => {
  const goal = { sets: ['ICECROWN', 'UNGORO'] };
  let collection: Collection = NO_COLLECTION;
  const first = await open(settings(goal, { collection }));
  // Ten packs without any legendary card, and with cards that the player keeps getting.
  const pack = data.packs.find(({ id }) => id === 'icecrown')!;
  const [a, b, c, d, e] = icecrown.filter(({ rarity }) => rarity === 'common');
  for (let i = 0; i < 9; i++) {
    collection = withPack(data, collection, pack, [a, b, c, d, e].map(({ id }) => ({ id, quality: 'normal' as const })));
  }
  const next = await open(settings(goal, { collection }));
  assert.equal(next.state.missingCopies, first.state.missingCopies - 10);
  // The tenth pack has the legendary card for certain.
  assert.deepEqual(ids(next.offers), ['icecrown', 'ungoro']);
  assert.ok(next.offers[1].worth < 0.95, `${next.offers[1].worth}`);
});

test('packs_that_the_player_has_come_first_if_they_help', async () => {
  const extraPacks = [{ id: 'ungoro', count: 3 }, { id: 'be', count: 2 }];
  const { offers } = await open(settings({ sets: ['ICECROWN', 'UNGORO'] }, { extraPacks, dust: 'off' }));
  assert.deepEqual(ids(offers), ['ungoro', 'icecrown', 'be']);
  assert.deepEqual(offers.map(({ own }) => own), [3, 0, 2]);
  assert.equal(offers[2].worth, 0);
  // Even if a bought one is better, the free one is the advice.
  assert.deepEqual(ids(bestOffers(offers)), ['ungoro']);
});

test('shop_is_compared_by_price', async () => {
  const { offers, state } = await open(settings({ sets: ['ICECROWN'] }), { currency: 'gold' });
  assert.equal(offers[0].id, 'icecrown');
  assert.equal(offers[0].price, 100);
  assert.ok(offers.length > 10);
  assert.equal(new Set(ids(offers)).size, offers.length);
  const standard = offers.find(({ id }) => id === 'standard');
  assert.ok(standard === undefined || standard.worth < 0.5);
  assert.equal(state.missingCopies, icecrown.reduce((sum, card) => sum + playset(card), 0));
});

test('dust_settings_count', async () => {
  // Every card of the packs is a double: only their dust helps.
  const goal = { sets: ['ICECROWN'], cards: {} };
  const collection = withCopies(NO_COLLECTION, ungoro, Infinity);
  const extraPacks = [{ id: 'ungoro', count: 5 }];
  const dusted = await open(settings(goal, { collection, extraPacks, dust: 'extras' }));
  assert.ok(dusted.offers.find(({ id }) => id === 'ungoro')!.worth > 0);
  const kept = await open(settings(goal, { collection, extraPacks, dust: 'off' }));
  assert.equal(kept.offers.find(({ id }) => id === 'ungoro')!.worth, 0);
  // Without dust nobody can craft.
  assert.equal(kept.state.built.request.dust, 'off');
});

test('goal_can_be_reached_or_out_of_reach', async () => {
  const full = withCopies(NO_COLLECTION, icecrown, Infinity);
  const reached = await adviseOn(data, engine, settings({ sets: ['ICECROWN'] }, { collection: full }), 'settings');
  assert.equal(reached.kind, 'reached');
  // One common card is missing, and there is dust for it.
  const { [icecrown[0].id]: _, ...cards } = full.cards;
  const withDust = await adviseOn(data, engine, settings({ sets: ['ICECROWN'] }, { collection: { cards, dust: 5000 } }), 'settings');
  assert.ok(withDust.kind === 'reached');
  assert.deepEqual(missingCards(withDust.state.built), [{ id: icecrown[0].id, copies: playset(icecrown[0]) }]);

  const useless = await open(settings({ sets: ['ICECROWN'] }, { mainPack: 'standard', dust: 'off' }));
  assert.deepEqual(bestOffers(useless.offers), []);
  assert.equal(useless.onlyDust, false);
  // The first packs give no extra copies, but the whole way goes over dust.
  const dusty = await open(settings({ sets: ['ICECROWN'] }, { mainPack: 'standard', dust: 'extras' }));
  assert.deepEqual([bestOffers(dusty.offers), dusty.onlyDust], [[], true]);
  // The first packs of the shop that do not help say nothing about the others.
  assert.equal((await open(settings({ sets: ['ICECROWN'] }, { dust: 'off' }), { currency: 'gold' })).offers[0].id, 'icecrown');
  const kinds = async (goal: Partial<Settings['goal']>) =>
    (await adviseOn(data, engine, settings(goal), 'settings') as Advised).kind;
  assert.equal(await kinds({ sets: [] }), 'empty-goal');
});

test('whole_sets_can_be_all_that_is_left', async () => {
  const { sets } = data;
  const mini = new Set(cardsForGoals(data, 'any', now).filter(({ mini }) => mini).map(({ id }) => id));
  const fromPacks = cardsForGoals(data, 'any', now).filter(({ set, id }) =>
    sets.find((info) => info.id === set)!.kind !== 'adventure' && !mini.has(id));
  const collection = withCopies(NO_COLLECTION, fromPacks, Infinity);
  const reached = await adviseOn(data, engine, { ...usual, collection }, 'settings');
  if (reached.kind !== 'reached') assert.fail(JSON.stringify(reached).slice(0, 300));
  assert.ok(reached.state.built.fixed.length > 10);
  assert.equal(reached.state.missingCopies, 0);
});

test('one_rare_card_has_a_small_chance', async () => {
  const [legend] = cardsOf('SPACE').filter(({ rarity }) => rarity === 'legendary');
  const { offers: [offer] } = await open(settings({ sets: [], cards: { [legend.id]: 1 } }));
  assert.equal(offer.hasCopies, true);
  assert.ok(offer.chance > 0.0005 && offer.chance < 0.01, `${offer.chance}`);
  assert.ok(Math.abs(offer.copies - offer.chance) < 1e-9);
});

test('regular_copies_help_with_golden_ones', async () => {
  const { offers: [golden] } = await open(settings({ sets: ['EMERALD_DREAM'], quality: 'golden' }, { mainPack: 'catch-up' }));
  assert.ok(golden.worth > 0);
  assert.deepEqual([golden.chance, golden.hasCopies, golden.hasUpgrades], [0, false, true]);
  const { offers: [usualGoal] } = await open(settings({ sets: ['EMERALD_DREAM'] }, { mainPack: 'catch-up' }));
  assert.deepEqual([usualGoal.hasCopies, usualGoal.hasUpgrades], [true, false]);
});

test('currencies_have_a_price', () => {
  const currencies = currenciesOfShop(data);
  assert.ok(currencies.includes('gold') && currencies.includes('USD'));
  assert.ok(!currencies.includes('GBP'));
});

test('needed_cards_of_a_pack', async () => {
  const [common] = icecrown.filter(({ rarity }) => rarity === 'common');
  const [legend] = icecrown.filter(({ rarity }) => rarity === 'legendary');
  const drawn = [common, common, common, legend, ungoro[0]].map(({ id }) => ({ id, quality: 'normal' as const }));
  const { state } = await open(settings({ sets: ['ICECROWN'] }));
  assert.deepEqual(neededOf(state.built, drawn), [true, true, false, true, false]);
  assert.deepEqual(neededOf(state.built, [{ id: legend.id, quality: 'golden' }, { id: legend.id, quality: 'normal' }]), [true, false]);
  const golden = await open(settings({ sets: ['ICECROWN'], quality: 'golden' }));
  assert.deepEqual(neededOf(golden.state.built, [{ id: legend.id, quality: 'normal' }, { id: legend.id, quality: 'golden' }]), [false, true]);
  // This mode turns golden cards into dust at once.
  const premium = await open(settings({ sets: ['ICECROWN'] }, { dust: 'extras-and-premium' }));
  assert.deepEqual(neededOf(premium.state.built, [{ id: legend.id, quality: 'golden' }]), [false]);
});
