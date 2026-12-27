// Goals of single cards, the codes of decks, and what the player records about opened packs.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { defaultSettings } from '../src/app/state/link.ts';
import { filtersToWiden, filtersToWidenTogether } from '../src/model/alternatives.ts';
import {
  type Built, buildRequest, cardsForGoals, type Collection, goalCards, playset, type Settings,
} from '../src/model/buildRequest.ts';
import { isEmpty, NO_COLLECTION, readCollection, withCopies, withCount, writeCollection } from '../src/model/collection.ts';
import { cardsAt, momentOf } from '../src/model/data.ts';
import { readDeck, summaryOfGoal, withDeck, withWanted } from '../src/model/goal.ts';
import { goalTable } from '../src/model/method.ts';
import {
  cardsOfPack, packsToLegendary, qualitiesIn, sinceLegendary, today, withLegendaryTimer, withMarks, withPack,
} from '../src/model/packRecord.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const usual = defaultSettings(data);
const now = today(data);
const ofSet = (set: string, version = now.version) =>
  cardsForGoals(data, 'any', { ...now, version }).filter((card) => card.set === set);
const [icecrown, ungoro] = ['ICECROWN', 'UNGORO'].map((set) => ofSet(set));
const legend = icecrown.find(({ rarity }) => rarity === 'legendary')!;
const common = icecrown.find(({ rarity }) => rarity === 'common')!;
const pack = (id: string) => data.packs.find((pack) => pack.id === id)!;

function settings(goal: Partial<Settings['goal']>, changes: Partial<Settings> = {}): Settings {
  return { ...usual, buyMiniSets: false, ...changes, goal: { ...usual.goal, ...goal } };
}

function build(settings: Settings): Built {
  const built = buildRequest(data, settings, 'now');
  if ('kind' in built) assert.fail(built.kind);
  return built;
}

const wantedOf = ({ request, cardIds }: Built) =>
  Object.fromEntries(cardIds.map((id, i) => [id, request.cards[i].wanted]).filter(([, wanted]) => wanted > 0));

test('single_cards_change_the_filters', () => {
  const goal = { sets: ['ICECROWN'], cards: { [common.id]: -1, [legend.id]: 0, [ungoro[0].id]: 1 } };
  const wanted = wantedOf(build(settings(goal)));
  assert.equal(wanted[common.id], 1);
  assert.equal(wanted[legend.id], undefined);
  assert.equal(wanted[ungoro[0].id], 1);
  assert.equal(Object.keys(wanted).length, icecrown.length);
  assert.deepEqual(summaryOfGoal(data, settings(goal)), {
    cards: icecrown.length, copies: icecrown.reduce((sum, card) => sum + playset(card), 0) - 1, added: 1, leftOut: 1, fewer: 1,
  });
});

test('goal_of_single_cards_only', () => {
  const built = build(settings({ sets: [], cards: { [common.id]: 2, [legend.id]: 1 } }));
  assert.deepEqual(wantedOf(built), { [common.id]: 2, [legend.id]: 1 });
  // Only one kind of packs has them.
  assert.deepEqual(built.packIds, ['icecrown']);
  const { cards, copies, toFind } = goalTable(built);
  assert.deepEqual([cards, copies, toFind], [2, 3, [2, 0, 0, 1]]);
});

test('one_copy_is_enough_if_the_player_wants_one', () => {
  const only = settings({ sets: [], cards: { [common.id]: 1 } }, { collection: { cards: { [common.id]: [1, 0, 0, 0] }, dust: 0 } });
  const { copies, owned } = goalTable(build(only));
  assert.deepEqual([copies, owned], [1, 1]);
});

test('single_cards_keep_the_rules_of_a_goal', () => {
  const chosen = momentOf(data, usual.version, 'then')!;
  const wanted = (cards: Record<number, number>, quality: Settings['goal']['quality'] = 'any') =>
    goalCards(data, { ...usual.goal, sets: [], quality, cards }, chosen);
  // No more than a deck holds, no card that everybody has, none that does not come as a signature copy.
  assert.deepEqual([...wanted({ [legend.id]: 2 })], [[legend.id, 1]]);
  const reward = cardsAt(data, now.version).find(({ gift }) => gift === 'both')!;
  assert.equal(wanted({ [reward.id]: 1, 69632: 2 }).size, 0);
  assert.equal(wanted({ [common.id]: 1 }, 'signature').size, 0);
  // A card that comes later is not in the goal of an earlier version.
  const later = settings({ sets: [], cards: { [legend.id]: 1 } }, { version: data.versions[0].id });
  assert.equal(goalCards(data, later.goal, momentOf(data, later.version, 'then')!).size, 0);
});

test('what_the_filters_say_is_not_kept', () => {
  const start = settings({ sets: ['ICECROWN'] });
  const changed = withWanted(data, start, [[common.id, 1], [legend.id, 1], [ungoro[0].id, 0]]);
  assert.deepEqual(changed.cards, { [common.id]: -1 });
  const back = withWanted(data, { ...start, goal: changed }, [[common.id, 2]]);
  assert.deepEqual(back.cards, {});
  assert.deepEqual(withWanted(data, start, icecrown.map(({ id }) => [id, 0])).cards, Object.fromEntries(icecrown.map(({ id }) => [id, 0])));
});

test('a_smaller_number_does_not_bring_a_card_into_the_goal', () => {
  const start = settings({ sets: ['ICECROWN'] });
  const wanted = (sets: string[], cards: Record<number, number>) =>
    goalCards(data, { ...start.goal, sets, cards }, momentOf(data, start.version, 'then')!).get(common.id);
  const { cards: fewer } = withWanted(data, start, [[common.id, 1]]);
  assert.deepEqual([wanted(['ICECROWN'], fewer), wanted(['UNGORO'], fewer)], [1, undefined]);
  // One copy for a deck is the least that the goal needs, and the whole set asks for two.
  const { cards: more } = withWanted(data, settings({ sets: ['UNGORO'] }), [[common.id, 1]]);
  assert.deepEqual([wanted(['UNGORO'], more), wanted(['ICECROWN'], more)], [1, 2]);
});

test('empty_goal_of_left_out_cards', () => {
  const none = Object.fromEntries(icecrown.map(({ id }) => [id, 0]));
  assert.deepEqual(filtersToWiden(data, settings({ sets: ['ICECROWN'], cards: none })), ['cards', 'sets']);
  assert.deepEqual(filtersToWiden(data, settings({ sets: [] })), ['sets']);
  assert.deepEqual(filtersToWidenTogether(data, settings({ sets: [], rarities: [], cards: none })), ['sets', 'rarities']);
});

/** The code of a deck, as the game writes it. */
function codeOf(groups: [number[], number[], [number, number][]], sideboard: number[] = []): string {
  const numbers = [0, 1, 2, 1, 7, groups[0].length, ...groups[0], groups[1].length, ...groups[1], groups[2].length, ...groups[2].flat()];
  numbers.push(...(sideboard.length > 0 ? [1, sideboard.length, ...sideboard.flatMap((id) => [id, legend.id]), 0, 0] : [0]));
  const bytes = numbers.flatMap((number) => {
    const parts = [];
    for (let rest = number; ; rest = Math.floor(rest / 128)) {
      parts.push(rest % 128 + (rest > 127 ? 128 : 0));
      if (rest < 128) return parts;
    }
  });
  return btoa(String.fromCharCode(...bytes));
}

test('deck_codes', () => {
  // A deck that the game made.
  const known = readDeck('AAECAf0EAA+KAckDqwTLBKsFtAWWBuwFwQjmDZYNwxbSF9gXlxkA');
  assert.equal(known === null ? 0 : [...known.values()].reduce((sum, copies) => sum + copies, 0) > 0, true);

  const code = codeOf([[legend.id], [common.id, ungoro[0].id], [[ungoro[1].id, 3]]], [ungoro[2].id]);
  const deck = [[legend.id, 1], [common.id, 2], [ungoro[0].id, 2], [ungoro[1].id, 3], [ungoro[2].id, 1]];
  assert.deepEqual([...readDeck(code)!], deck);
  assert.deepEqual([...readDeck(`### My deck\n# Class: Mage\n# 2x (1) Card\n#\n${code}\n#\n# To use this deck, copy it`)!], deck);
  assert.deepEqual([...readDeck(`https://example.org/deck?code=${encodeURIComponent(code)}&x=1`)!], deck);
  for (const text of ['', 'AAE', 'a deck', code.slice(0, 14), 'AAEAAAAAAAAAAAAA', 'https://hsreplay.net/decks/', 'AAE'.repeat(9000)]) {
    assert.equal(readDeck(text), null, text.slice(0, 40));
  }
});

test('deck_joins_the_goal', () => {
  const core = data.core.find(({ to }) => to === null || to === data.versions.length - 1)!.core;
  const deck = new Map([[legend.id, 1], [common.id, 1], [ungoro[0].id, 2], [core, 2], [987654321, 1]]);
  const start = settings({ sets: [], cards: { [common.id]: 2 } });
  const { goal, ...counts } = withDeck(data, start, deck);
  assert.deepEqual(counts, { cards: 3, free: 1, others: 1 });
  // The second copy of the other deck stays.
  assert.deepEqual(goal.cards, { [legend.id]: 1, [common.id]: 2, [ungoro[0].id]: playset(ungoro[0]) });
  // All of these are in the usual goal already.
  assert.deepEqual(withDeck(data, usual, deck).goal.cards, {});
});

test('recorded_pack', () => {
  const [rare, epic] = ['rare', 'epic'].map((name) => icecrown.find(({ rarity }) => rarity === name)!);
  const plain = [common, common, common, rare].map(({ id }) => ({ id, quality: 'normal' as const }));
  const first = withPack(data, NO_COLLECTION, pack('icecrown'), [...plain, { id: epic.id, quality: 'golden' }]);
  assert.deepEqual(first.cards, { [common.id]: [3, 0, 0, 0], [rare.id]: [1, 0, 0, 0], [epic.id]: [0, 1, 0, 0] });
  const { isNew, waited } = first.packs!.icecrown;
  assert.equal(isNew, true);
  assert.deepEqual([waited['legendary-normal'], waited['epic-golden'], waited['epic-normal']],
    [{ count: 1, isExact: true }, { count: 0, isExact: true }, { count: 1, isExact: true }]);
  // The cards of the set did not come from a Wild pack, so its first ten are still to come. So it is for the golden one.
  assert.deepEqual(first.packs!.wild, { isNew: true, waited: {} });
  assert.equal(first.packs!.ungoro, undefined);
  assert.equal(packsToLegendary(data, first, pack('icecrown')), 9);
  assert.equal(packsToLegendary(data, first, pack('wild')), 10);

  const openedOf = (collection: Collection, id: string) => {
    const built = build(settings({ sets: ['ICECROWN', 'UNGORO'] }, { collection, extraPacks: [{ id: 'wild', count: 1 }] }));
    return built.request.packs[built.packIds.indexOf(id)];
  };
  assert.equal(openedOf(first, 'icecrown').openedBefore, 0);
  assert.equal(openedOf(first, 'icecrown').waited!.length, openedOf(first, 'icecrown').content.drops.length);
  assert.equal(openedOf(first, 'wild').openedBefore, 0);
  // Without a record cards of a set mean that its packs were opened before, and nobody knows when the last legend came.
  assert.ok(openedOf({ ...first, packs: undefined }, 'icecrown').openedBefore > 0);

  const lucky = withPack(data, first, pack('icecrown'), [{ id: legend.id, quality: 'normal' }]);
  assert.equal(lucky.packs!.icecrown.isNew, false);
  assert.equal(packsToLegendary(data, lucky, pack('icecrown')), 40);
  assert.ok(openedOf(lucky, 'icecrown').openedBefore > 0);
});

test('timers_that_nobody_counted_from_the_start', () => {
  const some: Collection = { cards: { [common.id]: [2, 0, 0, 0] }, dust: 0 };
  assert.equal(packsToLegendary(data, some, pack('icecrown')), 40);
  let next = some;
  for (let i = 0; i < 5; i++) next = withPack(data, next, pack('icecrown'), []);
  assert.deepEqual(next.packs!.icecrown.waited['legendary-normal'], { count: 5, isExact: false });
  assert.equal(packsToLegendary(data, next, pack('icecrown')), 35);
  // The limit of an epic card is ten packs. The player who recorded none did not write it down.
  for (let i = 0; i < 6; i++) next = withPack(data, next, pack('icecrown'), []);
  assert.deepEqual(next.packs!.icecrown.waited['epic-normal'], { count: 1, isExact: false });

  const told = withLegendaryTimer(data, some, pack('icecrown'), 30);
  assert.deepEqual(told.packs!.icecrown.waited['legendary-normal'], { count: 30, isExact: true });
  assert.equal(told.packs!.icecrown.waited['legendary-golden'].isExact, false);
  assert.equal(packsToLegendary(data, told, pack('icecrown')), 10);

  // Ten new packs without a legendary card mean the same: somebody did not record it.
  let fresh = NO_COLLECTION;
  for (let i = 0; i < 10; i++) fresh = withPack(data, fresh, pack('ungoro'), []);
  assert.equal(fresh.packs!.ungoro.isNew, false);
  assert.equal(packsToLegendary(data, fresh, pack('ungoro')), 40);
});

test('a_new_number_keeps_the_first_ten_packs', () => {
  let opened: Collection = NO_COLLECTION;
  for (let i = 0; i < 3; i++) opened = withPack(data, opened, pack('be'), []);
  assert.equal(packsToLegendary(data, opened, pack('be')), 7);
  const left = (from: Collection, count: number) => packsToLegendary(data, withLegendaryTimer(data, from, pack('be'), count), pack('be'));
  assert.deepEqual([left(opened, 4), left(NO_COLLECTION, 2)], [6, 8]);
  // More packs without a legendary card there cannot be among the first ten.
  assert.equal(left(opened, 25), 15);
  const { [legend.id]: _, ...lucky } = withPack(data, opened, pack('icecrown'), [{ id: legend.id, quality: 'normal' }]).packs!;
  assert.equal(left({ ...opened, packs: lucky }, 4), 6);
  assert.equal(packsToLegendary(data, withLegendaryTimer(data, { ...opened, packs: lucky }, pack('icecrown'), 4), pack('icecrown')), 36);
});

test('any_legendary_card_is_the_last_one', () => {
  const golden = pack('golden-be');
  const legendary = cardsOfPack(data, golden).find((card) => card.rarity === 'legendary' && qualitiesIn(data, golden, card).includes('golden'))!;
  let next: Collection = NO_COLLECTION;
  for (let i = 0; i < 2; i++) next = withPack(data, next, golden, []);
  assert.equal(sinceLegendary(data, next, golden)!.count, 2);
  next = withPack(data, next, golden, [{ id: legendary.id, quality: 'golden' }]);
  assert.equal(sinceLegendary(data, next, golden)!.count, 0);
  next = withPack(data, next, golden, []);
  assert.equal(sinceLegendary(data, next, golden)!.count, 1);

  // Nobody knows what was before the first record.
  const some: Collection = { cards: { [common.id]: [2, 0, 0, 0] }, dust: 0 };
  const unknown = withPack(data, some, pack('icecrown'), []);
  assert.equal(sinceLegendary(data, unknown, pack('icecrown'))!.count, null);
  assert.equal(sinceLegendary(data, withPack(data, unknown, pack('icecrown'), [{ id: legend.id, quality: 'golden' }]), pack('icecrown'))!.count, 0);
  assert.equal(sinceLegendary(data, withLegendaryTimer(data, unknown, pack('icecrown'), 12), pack('icecrown'))!.count, 12);
});

test('marks_end_the_first_ten_packs', () => {
  const start = withPack(data, NO_COLLECTION, pack('icecrown'), [{ id: common.id, quality: 'normal' }]);
  const mark = (ids: number[]) => withMarks(data, start, ids.reduce((next, id) => withCount(next, id, 'normal', 2), start));
  const commons = icecrown.filter(({ rarity }) => rarity !== 'legendary').map(({ id }) => id);
  // A card that the player forgot to record changes nothing, and neither do the cards of another set.
  assert.equal(mark([commons[5]]).packs!.icecrown.isNew, true);
  assert.equal(mark([ungoro[0].id]).packs!.icecrown.isNew, true);
  assert.equal(mark([legend.id]).packs!.icecrown, undefined);
  assert.equal(mark(commons.slice(0, 40)).packs!.icecrown, undefined);
  assert.equal(packsToLegendary(data, mark([legend.id]), pack('icecrown')), 40);
  // The same for the packs of all sets, but another set can still have its own first ten.
  assert.equal(mark([legend.id]).packs!.wild, undefined);
  assert.equal(packsToLegendary(data, mark([legend.id]), pack('ungoro')), 10);
  const all = withMarks(data, start, withCopies(start, icecrown, Infinity));
  assert.equal(all.packs!.icecrown, undefined);
  // What came after the legendary card is still known.
  const later = withPack(data, withPack(data, start, pack('icecrown'), [{ id: legend.id, quality: 'normal' }]), pack('icecrown'), []);
  assert.equal(packsToLegendary(data, withMarks(data, later, withCopies(later, icecrown, Infinity)), pack('icecrown')), 39);
});

test('catch_up_packs_count_cards', () => {
  const catchUp = pack('catch-up-be');
  const cards = cardsOfPack(data, catchUp).filter(({ rarity }) => rarity === 'common').slice(0, 20);
  const next = withPack(data, NO_COLLECTION, catchUp, cards.map(({ id }) => ({ id, quality: 'normal' })));
  assert.deepEqual(next.packs![catchUp.id].waited['legendary-normal'], { count: 20, isExact: true });
  assert.equal(packsToLegendary(data, next, catchUp), null);
});

test('cards_of_a_pack', () => {
  assert.deepEqual(cardsOfPack(data, pack('icecrown')).map(({ id }) => id), icecrown.map(({ id }) => id));
  assert.ok(cardsOfPack(data, pack('class-mage')).every(({ classes }) => classes.includes('MAGE')));
  const qualities = (id: string, card = common) => qualitiesIn(data, pack(id), card);
  assert.deepEqual([qualities('icecrown'), qualities('golden-year-of-the-raptor')], [['normal', 'golden'], ['golden']]);
  assert.deepEqual(qualities('catch-up-be', cardsOfPack(data, pack('be'))[0]), ['normal']);
  // The signature copies of old cards.
  assert.ok(cardsOfPack(data, pack('wonders')).some(({ set }) => set !== 'WONDERS'));
  const built = build(usual);
  built.packIds.forEach((id, i) => {
    const { content } = built.request.packs[i];
    const cards = new Set(cardsOfPack(data, pack(id)).map((card) => card.id));
    for (const position of content.kind === 'fixed' ? content.cards : []) assert.ok(cards.has(built.cardIds[position]), id);
  });
});

test('file_keeps_the_timers', () => {
  const opened = withPack(data, NO_COLLECTION, pack('icecrown'), []);
  assert.equal(isEmpty(opened), false);
  assert.deepEqual(readCollection(writeCollection(opened)), { collection: opened, ignored: 0 });
  assert.equal(writeCollection(NO_COLLECTION), '{"collection":{},"dust":0}');
  const read = (openedPacks: unknown) => {
    const file = readCollection(JSON.stringify({ collection: {}, openedPacks }));
    return file === 'not-a-collection' ? file : file.collection.packs;
  };
  for (const bad of [null, 5, [], { icecrown: 1 }, { icecrown: { waited: 5 } }, { '<b>': { waited: {} } }]) assert.equal(read(bad), undefined);
  assert.deepEqual(read({ be: { isNew: 1, waited: { 'epic-normal': { count: 1e9 }, 'x': { count: 1 }, 'rare-golden': { count: -1 } } } }),
    { be: { isNew: false, waited: { 'epic-normal': { count: 1000, isExact: false } } } });
});
