// The rules, the packs, the signature cards and the prices in `data/`. Needs no network and no `.cache/`.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { isSold, packsAt, priceAt, rulesAt } from '../src/model/data.ts';
import type {
  CardSpan, CatchUpTable, Data, DropTable, EngineDrop, PackType, Price, Quality, Rarity, Sourced, Version,
} from '../src/model/types.ts';
import { loadData } from '../tools/data/load.ts';
import { signatureCards } from '../tools/data/signature.ts';
import { validate } from '../tools/data/validate.ts';

const dir = fileURLToPath(new URL('../data/', import.meta.url));
const data = loadData(dir);

const OFFICIAL = '2023-03-14';
/** The first saved page of Blizzard that says how often golden packs give signature cards. */
const JUNE_PAGE = 'https://web.archive.org/web/20230608061108/https://us.battle.net/support/en/article/32545';
const PACK_TYPES: PackType[] = [
  'expansion', 'standard', 'wild', 'class', 'year', 'golden', 'golden-standard', 'golden-wild', 'signature', 'catch-up',
];

let run: (requestJson: string, trials: number, seed: bigint) => string;

before(async () => {
  try {
    const engine = await import('../crates/engine-wasm/pkg/engine_wasm.js');
    const wasm = new URL('../crates/engine-wasm/pkg/engine_wasm_bg.wasm', import.meta.url);
    engine.initSync({ module: readFileSync(wasm) });
    run = engine.run;
  } catch (cause) {
    throw new Error('cannot load the WebAssembly package, run `npm run build:wasm` first', { cause });
  }
});

/** All drop tables with their names, for messages and to choose the filler. */
function tables(): { name: string; key: string; from: string; table: DropTable }[] {
  return data.rules.flatMap(({ from, drops }) => Object.entries(drops)
    .filter(([, table]) => table !== null)
    .map(([key, table]) => ({ name: `${key} from ${from}`, key, from, table: table as DropTable })));
}

function rows(table: DropTable | null): unknown[] {
  return table!.drops.map(({ rarity, quality, average, maxGap, firstWithin }) =>
    [quality, rarity, average, maxGap, firstWithin]);
}

/** Cards per pack of each kind, by the same formula as `averages` of the engine. */
function cardsPerPack({ drops, rareShare }: DropTable, filler: Quality): Record<string, number> {
  const result: Record<string, number> = {};
  const add = (quality: Quality, rarity: Rarity, count: number) => {
    result[`${quality} ${rarity}`] = (result[`${quality} ${rarity}`] ?? 0) + count;
  };
  let places = 5;
  let guaranteed = 1;
  for (const { quality, rarity, average } of drops) {
    add(quality, rarity, average);
    places -= average;
    if (rarity !== 'common') guaranteed *= 1 - average;
  }
  const left = places - guaranteed;
  add(filler, 'rare', guaranteed + left * rareShare);
  add(filler, 'common', left * (1 - rareShare));
  return result;
}

function close(value: number, expected: number, tolerance: number, message: string): void {
  assert.ok(Math.abs(value - expected) <= tolerance, `${message}: ${value} is not near ${expected}`);
}

test('rules_by_date', () => {
  assert.equal(rulesAt(data, '2016-01-01').rules.protection, 'none');
  assert.equal(rulesAt(data, '2018-01-01').rules.protection, 'legendary');
  assert.equal(rulesAt(data, '2021-01-01').rules.protection, 'all');
  assert.equal(rulesAt(data, '2023-01-01').rules.reroll, true);
  assert.equal(rulesAt(data, '2022-12-05').rules.reroll, false);

  const firstDay = (has: (rules: ReturnType<typeof rulesAt>['rules']) => boolean) =>
    data.rules.find(({ rules }) => has(rules))!.from;
  assert.equal(firstDay((rules) => rules.playsetCapInPack), '2017-08-10');
  assert.equal(firstDay((rules) => rules.goldenUpgrade), '2022-05-10');
  assert.equal(firstDay((rules) => rules.signatureDust), '2023-04-04');

  assert.equal(rulesAt(data, '2014-03-11'), data.rules[0]);
  assert.equal(rulesAt(data, '2100-01-01'), data.rules.at(-1));
  assert.throws(() => rulesAt(data, '2014-03-10'), /2014-03-10/);
});

test('first_legendary_guarantee_by_date', () => {
  const guarantee = (date: string, key: 'normal' | 'golden') => rulesAt(data, date).drops[key]!.drops
    .find(({ rarity, quality }) => rarity === 'legendary' && quality === key)!.firstWithin;
  assert.equal(guarantee('2017-08-09', 'normal'), null);
  assert.equal(guarantee('2017-08-10', 'normal'), 10);
  // Blizzard's page of October 2022 is the first one with a guarantee for golden packs.
  assert.equal(guarantee('2017-11-08', 'golden'), null);
  assert.equal(guarantee('2022-09-26', 'golden'), null);
  assert.equal(guarantee('2022-09-27', 'golden'), 10);
  assert.equal(rulesAt(data, '2022-09-27').estimate, true);
});

test('official_numbers', () => {
  const official = data.rules.filter(({ from }) => from >= OFFICIAL);
  assert.equal(official[0].from, OFFICIAL);
  for (const { from, drops } of official) {
    assert.deepEqual(rows(drops.normal), [
      ['signature', 'legendary', 0.006, 361, null],
      ['golden', 'legendary', 0.006, 361, null],
      ['normal', 'legendary', 0.05, 40, 10],
      ['golden', 'epic', 0.014, 142, null],
      ['normal', 'epic', 0.21, 10, null],
      ['golden', 'rare', 0.071, 29, null],
      ['golden', 'common', 0.081, 25, null],
    ], from);
    const golden = [['golden', 'legendary', 0.05, 40, 10], ['golden', 'epic', 0.21, 10, null]];
    assert.deepEqual(rows(drops.golden), [['signature', 'legendary', 0.006, 361, null], ...golden], from);
    assert.deepEqual(rows(drops['golden-expansion']), [['signature', 'legendary', 0.05, 40, null], ...golden], from);
    assert.deepEqual(rows(drops.signature), [['signature', 'legendary', 0.151, 14, null], ...golden], from);
    for (const key of ['normal', 'golden-expansion', 'signature'] as const) {
      assert.equal(drops[key]!.estimate, false, `${key} from ${from}`);
    }
  }

  // The signature row of the golden packs is not on the pages before June 2023.
  for (const { from, drops: { golden } } of data.rules) {
    if (golden?.drops[0].quality !== 'signature') continue;
    assert.equal(golden.source, JUNE_PAGE, from);
    assert.equal(golden.estimate, from < '2023-06-08', from);
    if (golden.estimate) assert.match(golden.note!, /April 2023/, from);
  }

  // Catch-Up packs count cards and not packs.
  const catchUp = rulesAt(data, '2023-11-14').drops['catch-up']!;
  assert.deepEqual(rows(catchUp), [
    ['normal', 'legendary', 0.012309, 163, 50],
    ['normal', 'epic', 0.0448, 45, null],
  ]);
  assert.deepEqual(catchUp.slotSizes, [
    { sets: 3, cap: 17, base: 25, slope: 32 },
    { sets: 4, cap: 12.5, base: 18.25, slope: 23 },
    { sets: 5, cap: 10, base: 14.5, slope: 18 },
  ]);
});

test('older_numbers_are_estimates', () => {
  for (const { name, from, table } of tables()) if (from < OFFICIAL) assert.equal(table.estimate, true, name);
});

test('drop_tables_are_valid', () => {
  const rarities: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
  const seen = new Set<string>();
  for (const { name, key, table } of tables()) {
    seen.add(key);
    // Three cards of each rarity for every slot, and no slots in a usual pack.
    const sizes = 'slotSizes' in table ? (table as CatchUpTable).slotSizes : [null];
    for (const size of sizes) {
      const slots = Array.from({ length: size?.sets ?? 1 }, (_, slot) => Array.from({ length: 12 }, (_, i) => slot * 12 + i));
      const cards = slots.flat().map((card) => ({
        rarity: rarities[card % 4], wanted: card % 4 === 3 ? 1 : 2, craftable: true, packQualities: [true, true, card % 4 === 3], owned: [0, 0, 0], locked: 0,
      }));
      const { drops, rareShare } = table;
      const content = size === null
        ? { kind: 'fixed', cards: slots[0], drops, filler: key === 'normal' ? 'normal' : 'golden', rareShare }
        : { kind: 'catch-up', slots, drops, cap: size.cap, base: size.base, slope: size.slope, rareShare };
      const answer = JSON.parse(run(JSON.stringify({
        cards,
        packs: [{ content, gift: 0, forSale: true, openedBefore: 0 }],
        rules: rulesAt(data, OFFICIAL).rules,
        goal: { quality: 'normal', percent: 100 },
        dust: 'extras',
        startingDust: 0,
        prices: [],
      }), 1, 1n));
      assert.equal(answer.error, undefined, `${name}: ${JSON.stringify(answer.error)}`);
      assert.equal(answer.packs.length, 1, name);
    }
  }
  assert.deepEqual([...seen].sort(), ['catch-up', 'golden', 'golden-expansion', 'normal', 'signature']);
});

test('cards_per_pack_match_the_sources', () => {
  for (const { name, key, table } of tables()) {
    if (key === 'catch-up') continue;
    const cards = cardsPerPack(table, key === 'normal' ? 'normal' : 'golden');
    close(Object.values(cards).reduce((sum, count) => sum + count), 5, 1e-9, name);
    if (key === 'normal') close(cards['normal common'], 3.5, 0.02, name);
    else close(cards['golden common'], 3.7, 0.02, name);
  }

  // The studies of players: Kjellgren, HearthSim and the numbers of the wiki for 2016 and 2017.
  const studies: [string, Record<string, number>][] = [
    ['2014-03-11', { 'normal common': 3.499, 'normal rare': 1.069, 'normal epic': 0.214, 'normal legendary': 0.0541 }],
    ['2015-08-24', { 'normal common': 3.518, 'normal rare': 1.08, 'normal epic': 0.204, 'normal legendary': 0.047 }],
    ['2016-04-26', { 'normal common': 3.493, 'normal rare': 1.075, 'normal epic': 0.213, 'normal legendary': 0.0493 }],
  ];
  for (const [date, expected] of studies) {
    const cards = cardsPerPack(rulesAt(data, date).drops.normal!, 'normal');
    for (const [kind, count] of Object.entries(expected)) close(cards[kind], count, 0.0025, `${kind} on ${date}`);
  }
});

test('dust_of_a_pack_matches_the_study_of_2015', () => {
  const dust: Record<string, number> = {
    'normal common': 5, 'normal rare': 20, 'normal epic': 100, 'normal legendary': 400,
    'golden common': 50, 'golden rare': 100, 'golden epic': 400, 'golden legendary': 1600,
  };
  const cards = cardsPerPack(rulesAt(data, '2015-12-01').drops.normal!, 'normal');
  const total = Object.entries(cards).reduce((sum, [kind, count]) => sum + dust[kind] * count, 0);
  close(total, 98.25, 98.25 * 0.03, 'dust per pack');
});

test('catch_up_packs_have_the_rarities_of_usual_packs', () => {
  const { normal, 'catch-up': catchUp } = rulesAt(data, '2024-01-01').drops;
  const cards = cardsPerPack(normal!, 'normal');
  const expected = (cards['normal rare'] + cards['golden rare']) / 5;

  // A pack from sets of which the player has a half: 27 cards, and at least 20% are rare or better.
  const [size, least] = [27, 6];
  const rows = catchUp!.drops.reduce((sum, { average }) => sum + average, 0);
  const share = (1 - rows) * catchUp!.rareShare;
  const good = share + rows;
  let chance = (1 - good) ** size;
  let replaced = 0;
  for (let count = 0; count < least; count++) {
    replaced += chance * (least - count);
    chance *= ((size - count) / (count + 1)) * (good / (1 - good));
  }
  close(share + replaced / size, expected, 0.005, 'share of rare cards');
});

test('every_pack_type_present', () => {
  assert.deepEqual(new Set(data.packs.map(({ type }) => type)), new Set(PACK_TYPES));
});

test('packs_by_date', () => {
  const ids = (date: string) => packsAt(data, date).map(({ id }) => id);
  assert.deepEqual(ids('2014-12-07'), ['expert1']);
  assert.deepEqual(ids('2014-12-08'), ['expert1', 'gvg']);
  assert.deepEqual(ids('2017-11-07').filter((id) => id.startsWith('golden')), []);
  assert.deepEqual(ids('2017-11-08').filter((id) => id.startsWith('golden')), ['golden-expert1']);

  // One pack for each expansion, on sale from its first day.
  for (const set of data.sets.filter(({ kind }) => kind === 'pack')) {
    const [pack, ...others] = data.packs.filter(({ type, sets }) => type === 'expansion' && sets.includes(set.id));
    assert.deepEqual(others, [], set.id);
    assert.deepEqual([pack.sets, pack.from, pack.sold[0].from], [[set.id], set.released, set.released]);
  }

  const table = (id: string) => data.packs.find((pack) => pack.id === id)!.drops;
  assert.equal(table('golden-revendreth'), 'golden');
  assert.equal(table('golden-battle-of-the-bands'), 'golden-expansion');
  assert.equal(table('golden-standard'), 'golden');
  assert.equal(table('golden-year-of-the-pegasus'), 'golden');
});

test('old_packs_were_off_sale_for_a_while', () => {
  const gvg = data.packs.find(({ id }) => id === 'gvg')!;
  assert.equal(isSold(gvg, '2014-12-07'), false);
  assert.equal(isSold(gvg, '2016-04-25'), true);
  assert.equal(isSold(gvg, '2016-04-26'), false);
  // From August 2017 to December 2019 the web shop sold them, but not for gold.
  assert.equal(isSold(gvg, '2018-01-01'), true);
  assert.equal(isSold(gvg, '2018-01-01', 'USD'), true);
  assert.equal(isSold(gvg, '2018-01-01', 'gold'), false);
  assert.equal(isSold(gvg, '2019-12-09', 'gold'), true);
  assert.ok(packsAt(data, '2018-01-01').includes(gvg));

  for (const { id, type, sold } of data.packs) {
    if (['class', 'year', 'catch-up'].includes(type)) assert.deepEqual(sold, [], id);
  }
});

test('golden_packs_are_sold_since_patch_24_4', () => {
  for (const { id, drops, sold } of data.packs.filter(({ type }) => type === 'golden')) {
    if (drops === 'golden' && sold.length > 0) assert.equal(sold[0].from, '2022-09-27', id);
  }
  assert.equal(priceAt(data, { packType: 'golden' }, 'USD', '2022-09-26'), null);
  for (const currency of ['USD', 'runestones']) {
    assert.ok(priceAt(data, { packType: 'golden' }, currency, '2022-09-27')?.bundles, currency);
  }
});

test('legacy_cards_come_from_wild_packs_only', () => {
  const joined = data.packs.filter(({ joined }) => joined);
  assert.deepEqual(joined.map(({ id }) => id), ['wild', 'golden-wild']);
  for (const pack of joined) {
    assert.deepEqual(pack.joined!.map(({ set, from }) => [set, from]), [['LEGACY', '2022-06-01']], pack.id);
  }
  // No other pack has them, the Classic one neither.
  for (const { id, sets } of data.packs) assert.ok(!sets.includes('LEGACY'), id);
});

test('class_packs_have_one_class', () => {
  const classes = new Set(data.cards.flatMap((card) => card.classes));
  classes.delete('NEUTRAL');
  const packs = data.packs.filter(({ type }) => type === 'class');
  assert.deepEqual(new Set(packs.map((pack) => pack.class)), classes);
  assert.equal(packs.length, classes.size);
});

test('known_prices', () => {
  const bundle = (item: Price['item'], currency: string, packs: number, date: string) =>
    priceAt(data, item, currency, date)?.bundles?.find((bundle) => bundle.packs === packs)?.price;
  const expansion: Price['item'] = { packType: 'expansion' };
  assert.equal(bundle(expansion, 'gold', 1, '2014-03-11'), 100);
  assert.equal(bundle(expansion, 'gold', 1, '2026-12-01'), 100);
  assert.equal(bundle(expansion, 'USD', 60, '2023-01-01'), 6999);
  assert.equal(bundle(expansion, 'USD', 60, '2014-12-03'), undefined);
  assert.equal(bundle(expansion, 'runestones', 60, '2023-01-01'), 7000);
  assert.equal(bundle({ packType: 'golden' }, 'USD', 5, '2024-01-01'), 1999);
  assert.equal(bundle({ packType: 'signature' }, 'USD', 5, '2024-01-01'), 2499);

  const miniSet: Price['item'] = { set: 'TITANS', what: 'mini-set' };
  assert.equal(bundle(miniSet, 'gold', 1, '2023-09-19'), 2000);
  assert.equal(priceAt(data, miniSet, 'gold', '2023-09-18'), null);
  const naxxramas: Price['item'] = { set: 'NAXX', what: 'adventure' };
  assert.equal(bundle(naxxramas, 'gold', 1, '2015-01-01'), 3500);
  assert.equal(priceAt(data, naxxramas, 'gold', '2018-01-01'), null);
  assert.equal(bundle(naxxramas, 'gold', 1, '2024-01-01'), 2800);
});

test('prices_in_euros_and_pounds', () => {
  const price = (item: Price['item'], currency: string, date: string) => {
    const found = priceAt(data, item, currency, date);
    return found && (found.bundles?.[0].price ?? 'unknown');
  };
  const adventure = (set: string): Price['item'] => ({ set, what: 'adventure' });
  assert.equal(price(adventure('NAXX'), 'EUR', '2015-01-01'), 2199);
  assert.equal(price(adventure('NAXX'), 'GBP', '2015-01-01'), 1749);
  assert.equal(price(adventure('KARA'), 'EUR', '2017-03-21'), 1799);
  assert.equal(price(adventure('KARA'), 'GBP', '2017-03-21'), 1399);
  // The prices in euros and pounds rose on 22 March 2017.
  assert.equal(price(adventure('KARA'), 'EUR', '2017-03-22'), 1999);
  assert.equal(price(adventure('KARA'), 'GBP', '2017-03-22'), 1699);
  assert.equal(price(adventure('NAXX'), 'EUR', '2021-02-23'), 2499);
  assert.equal(price(adventure('NAXX'), 'GBP', '2021-02-23'), 'unknown');
  assert.equal(price(adventure('YEAR_OF_THE_DRAGON'), 'EUR', '2021-02-23'), 1999);

  const miniSet = (set: string): Price['item'] => ({ set, what: 'mini-set' });
  assert.equal(price(miniSet('STORMWIND'), 'EUR', '2021-11-02'), 1499);
  assert.equal(price(miniSet('STORMWIND'), 'GBP', '2021-11-02'), 1299);
  assert.equal(price(miniSet('STORMWIND'), 'EUR', '2024-01-01'), 1499);
  // Patch 25.4 raised the prices in pounds, and nobody wrote down the new ones.
  assert.equal(price(miniSet('STORMWIND'), 'GBP', '2024-01-01'), 'unknown');
  assert.equal(price(miniSet('SPACE'), 'EUR', '2025-01-21'), 1999);
});

test('every_sale_in_dollars_is_there_in_euros_and_pounds', () => {
  const days = data.prices.flatMap(({ from, to }) => [from, to]).filter((day) => day !== null);
  for (const { item, from, to } of data.prices.filter(({ currency }) => currency === 'USD')) {
    for (const day of new Set([from, ...days.filter((day) => from <= day && (to === null || day <= to))])) {
      for (const currency of ['EUR', 'GBP']) {
        assert.ok(priceAt(data, item, currency, day), `${JSON.stringify(item)} in ${currency} on ${day}`);
      }
    }
  }
  for (const { item, currency, from } of data.prices.filter(({ currency }) => ['EUR', 'GBP'].includes(currency))) {
    assert.ok(priceAt(data, item, 'USD', from), `${JSON.stringify(item)} in ${currency} from ${from}, but not in dollars`);
  }
});

test('an_unknown_price_is_not_a_missing_sale', () => {
  // On sale, but no source names the price.
  assert.equal(priceAt(data, { packType: 'signature' }, 'runestones', '2023-01-01')?.bundles, null);
  // Never sold on their own.
  assert.equal(priceAt(data, { packType: 'class' }, 'gold', '2023-01-01'), null);
});

test('runestones_start', () => {
  const prices = data.prices.filter(({ currency }) => currency === 'runestones');
  assert.ok(prices.length > 0);
  for (const { item, from } of prices) assert.ok(from >= '2022-08-30', JSON.stringify(item));
  assert.equal(priceAt(data, { packType: 'expansion' }, 'runestones', '2022-08-29'), null);
});

test('price_ranges_do_not_overlap', () => {
  const groups = Map.groupBy(data.prices, ({ item, currency }) => JSON.stringify([item, currency]));
  for (const [key, prices] of groups) {
    const sorted = prices.toSorted((a, b) => (a.from < b.from ? -1 : 1));
    for (const [i, { from, to }] of sorted.entries()) {
      assert.ok(to === null || from <= to, `${key} from ${from}`);
      if (i > 0) assert.ok(sorted[i - 1].to !== null && sorted[i - 1].to! < from, `${key} from ${from}`);
    }
  }
});

test('mini_sets_have_prices', () => {
  for (const { id, miniSetReleased } of data.sets) {
    if (miniSetReleased === null) continue;
    assert.ok(priceAt(data, { set: id, what: 'mini-set' }, 'gold', miniSetReleased)?.bundles, id);
  }
});

test('signature_cards_exist', () => {
  const spans = Map.groupBy(data.cards, ({ id }) => id);
  for (const { id, from } of data.signature) {
    const cards = spans.get(id);
    assert.ok(cards, `card ${id}`);
    assert.ok(cards.every(({ rarity }) => rarity === 'legendary'), `card ${id}`);
    assert.ok(from >= '2022-12-06', `card ${id}`);
    assert.ok(from >= data.versions[Math.min(...cards.map((card) => card.from))].date, `card ${id}`);
  }
  assert.equal(new Set(data.signature.map(({ id }) => id)).size, data.signature.length);

  // March of the Lich King was the first set with signature cards. Cenarius got one with Caverns of Time.
  assert.equal(data.signature.filter(({ from }) => from === '2022-12-06').length, 13);
  assert.equal(data.signature.find(({ id }) => id === 36)?.from, '2023-08-31');

  // Turbulus and Portalmancer Skyla.
  for (const card of [110765, 110965]) {
    const { from, estimate } = data.signature.find(({ id }) => id === card)!;
    assert.deepEqual([from, estimate], ['2024-09-10', true], `card ${card}`);
  }
});

test('disputed_signature_cards_have_a_note', () => {
  // Reno, Finley, Brann, Elise, Sheriff Barrelbrim, Li'Na, Marin and Gnomelia.
  const disputed = data.signature.filter(({ note }) => note?.includes('29 April 2025'));
  assert.deepEqual(disputed.map(({ id }) => id), [2883, 2948, 2949, 2951, 100641, 104977, 106682, 109169]);
  for (const { id, estimate } of disputed) assert.equal(estimate, true, `card ${id}`);
});

test('caverns_of_time_packs_give_old_signature_cards', () => {
  const guests = data.signature.filter(({ packSet }) => packSet !== undefined);
  // The list of the wiki: https://hearthstone.wiki.gg/wiki/Caverns_of_Time
  assert.deepEqual(guests.map(({ id }) => id),
    [36, 890, 1914, 2883, 2948, 2949, 2951, 38312, 38496, 38505, 38857, 40408, 40465, 40596, 40703]);
  for (const { id, packSet, from } of guests) assert.deepEqual([packSet, from], ['WONDERS', '2023-08-31'], `card ${id}`);

  const setOf = new Map(data.cards.map(({ id, set }) => [id, set]));
  assert.deepEqual(new Set(guests.map(({ id }) => setOf.get(id))), new Set(['EXPERT1', 'NAXX', 'LOE', 'OG', 'GANGS']));
});

test('signature_cards_start_with_the_card_or_later', () => {
  const versions = ['2014-03-11', '2023-04-11'].map((date): Version =>
    ({ id: date, date, build: 1, patch: '1.1', reasons: ['set'], sets: [], source: 'https://a', estimate: false }));
  const card = (id: number, from: number): CardSpan =>
    ({ id, set: 'A', rarity: 'legendary', classes: ['NEUTRAL'], mini: false, from, to: null });
  const names = new Map([[5, "A, B's C"], [36, 'Old'], [7, 'A Core copy']]);
  const [disputed] = signatureCards(new Map([[109169, 'Gnomelia']]), [card(109169, 1)], versions);
  assert.deepEqual([disputed.from, disputed.estimate, typeof disputed.note], ['2023-04-11', true, 'string']);
  assert.deepEqual(signatureCards(names, [card(5, 1), card(36, 0)], versions), [
    { id: 5, from: '2023-04-11', source: 'https://hearthstone.wiki.gg/wiki/A,_B%27s_C', estimate: false },
    { id: 36, from: '2023-08-31', packSet: 'WONDERS', source: 'https://hearthstone.wiki.gg/wiki/Old', estimate: true },
  ]);
  // The day is not the day of the card, and nobody wrote it down.
  assert.throws(() => signatureCards(names, [card(5, 0)], versions), /A, B's C/);
});

test('packs_and_prices_are_consistent', () => {
  assert.deepEqual(validate(data), []);
});

test('validate_finds_broken_rules_packs_and_prices', () => {
  const broken = (change: (copy: Data) => void): string[] => {
    const copy = structuredClone(data);
    change(copy);
    return validate(copy);
  };
  const drop: EngineDrop = { rarity: 'common', quality: 'normal', average: 0.5, maxGap: 9, firstWithin: null };
  const cases: [RegExp, (copy: Data) => void][] = [
    [/^rules from 2015-08-24: is not in order$/, ({ rules }) => rules.splice(0, 1, rules[1])],
    [/^rules from 2014-03-11: normal has no source$/, ({ rules }) => { rules[0].drops.normal!.source = ''; }],
    [/^rules from 2014-03-11: normal rows are not from the most valuable to the simplest$/,
      ({ rules }) => rules[0].drops.normal!.drops.unshift(drop)],
    [/^pack gvg: is there twice$/, ({ packs }) => packs.push({ ...packs[1] })],
    [/^pack gvg: unknown set ABC$/, ({ packs }) => { packs[1].sets = ['ABC']; }],
    [/^pack class-mage: unknown class Mage$/,
      ({ packs }) => { packs.find(({ id }) => id === 'class-mage')!.class = 'Mage'; }],
    [/^pack gvg: is on sale from 2014-12-01, but exists from 2014-12-08$/,
      ({ packs }) => { packs[1].sold[0].from = '2014-12-01'; }],
    [/^pack gvg: sales are not in order$/, ({ packs }) => packs[1].sold.reverse()],
    [/^pack golden-expert1: no drop table golden on 2017-11-07$/,
      ({ packs }) => { packs.find(({ id }) => id === 'golden-expert1')!.from = '2017-11-07'; }],
    [/^pack wild: unknown set ABC$/,
      ({ packs }) => { packs.find(({ id }) => id === 'wild')!.joined![0].set = 'ABC'; }],
    [/^pack wild: LEGACY has no source$/,
      ({ packs }) => { packs.find(({ id }) => id === 'wild')!.joined![0].source = ''; }],
    [/^signature card 1: is not a legendary card$/, ({ signature }) => { signature[0].id = 1; }],
    [/^signature card \d+: is there twice$/, ({ signature }) => signature.push({ ...signature[0] })],
    [/^signature card 36: unknown set ABC$/,
      ({ signature }) => { signature.find(({ id }) => id === 36)!.packSet = 'ABC'; }],
    [/^price of expansion in gold from 2014-03-11: overlaps with another price$/,
      ({ prices }) => prices.push({ ...prices[0], from: '2015-01-01' })],
    [/^price of expansion in gold from 2014-03-11: 0 for 1$/, ({ prices }) => { prices[0].bundles![0].price = 0; }],
    [/^price of ABC adventure in gold from 2014-03-11: unknown set$/,
      ({ prices }) => { prices[0].item = { set: 'ABC', what: 'adventure' }; }],
    [/^price of class in gold from 2014-03-11: no such pack was on sale$/,
      ({ prices }) => { prices[0].item = { packType: 'class' }; }],
  ];
  for (const [problem, change] of cases) {
    const problems = broken(change);
    assert.ok(problems.some((line) => problem.test(line)), `${problem} is not in\n${problems.join('\n')}`);
  }
});

test('every_record_says_where_it_is_from_and_if_it_is_an_estimate', () => {
  const records = (copy: Data): Record<string, Sourced> => ({
    'rules from 2014-03-11:': copy.rules[0],
    'rules from 2014-03-11: normal': copy.rules[0].drops.normal!,
    'pack gvg:': copy.packs[1],
    [`signature card ${copy.signature[0].id}:`]: copy.signature[0],
    'price of expansion in gold from 2014-03-11:': copy.prices[0],
  });
  for (const name of Object.keys(records(data))) {
    const problems = (change: (record: Partial<Record<keyof Sourced, unknown>>) => void) => {
      const copy = structuredClone(data);
      change(records(copy)[name]);
      return validate(copy);
    };
    for (const source of [undefined, '', 'http://a.b', 'https://', 'https://a b']) {
      assert.deepEqual(problems((record) => { record.source = source; }), [`${name} has no source`], String(source));
    }
    for (const estimate of [undefined, null, 'false', 0]) {
      assert.deepEqual(problems((record) => { record.estimate = estimate; }),
        [`${name} does not say if it is an estimate`], String(estimate));
    }
  }
});
