// The numbers behind the section "How this was calculated", against the engine and the rules.

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { defaultSettings } from '../src/app/state/link.ts';
import { type Built, buildRequest, type Settings } from '../src/model/buildRequest.ts';
import { rulesAt } from '../src/model/data.ts';
import type { Batch, Journal } from '../src/model/engine.ts';
import {
  bundleCounts, CRAFT, DUST, goalTable, halvesOf, oddsOf, pityCurve, pityStart, typicalSeed,
} from '../src/model/method.ts';
import { quantile, sortedPacks } from '../src/model/summary.ts';
import { EngineThreads } from '../tools/calc/threads.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const usual = defaultSettings(data);
const engine = new EngineThreads(2);
after(() => engine.close());

const sum = (numbers: number[]) => numbers.reduce((sum, number) => sum + number, 0);
const all = (rows: number[][]) => sum(rows.flat());
const isClose = (actual: number, expected: number, tolerance: number) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual}, not ${expected}`);

function built(change: Partial<Settings>, goal: Partial<Settings['goal']> = {}, when: 'then' | 'now' = 'then'): Built {
  const built = buildRequest(data, { ...usual, ...change, goal: { ...usual.goal, ...goal } }, when);
  assert.ok(!('kind' in built));
  return built;
}

const frozenThrone = built({ version: '2017-08-10' }, { sets: ['ICECROWN'] });

test('typical_seed_has_the_median', async () => {
  const batches = await engine.run(frozenThrone.request, 501, 7n);
  assert.ok(!('kind' in batches));
  const seed = typicalSeed(batches, 7n);
  const { bought } = await engine.explain(frozenThrone.request, seed);
  assert.equal(sum(bought), quantile(sortedPacks(batches), 0.5));

  // The parts of a series can have different sizes. The seeds go on through all of them.
  const batch = (packs: number[]): Batch => ({ packs, byKind: [], costs: [] });
  assert.equal(typicalSeed([batch([9, 1]), batch([8]), batch([5, 5])], 1n), 4n);
  assert.equal(typicalSeed([batch([9, 1, 5])], 2n ** 64n - 1n), 1n);
});

test('pity_curve_like_the_engine', () => {
  // The numbers of `pity.rs`.
  const official = [
    [0.05, 40], [0.21, 10], [0.006, 361], [0.014, 142], [0.071, 29], [0.081, 25], [0.151, 14], [0.012309, 163], [0.0448, 45],
  ];
  for (const [average, limit] of official) {
    const curve = pityCurve(average, limit);
    assert.equal(curve.length, limit);
    assert.equal(curve.at(-1), 1);
    assert.ok(curve.every((chance, i) => i === 0 || chance >= curve[i - 1]));
    let [survival, packs] = [1, 0];
    for (const chance of curve) {
      packs += survival;
      survival *= 1 - chance;
    }
    isClose(1 / packs, average, 1e-9);
  }
  isClose(pityCurve(0.05, 40)[0], 0.0269, 1e-4);
  isClose(pityStart(0.05, 40), 0.00191, 1e-5);
  isClose(pityStart(0.21, 10), 0.04927, 1e-5);
});

test('odds_match_the_rules', () => {
  const [normal, ...others] = oddsOf(data, frozenThrone);
  assert.deepEqual(others, []);
  assert.equal(normal.drops, 'normal');
  const { drops } = rulesAt(data, '2017-08-10').drops.normal!;
  assert.deepEqual(normal.rows.slice(0, drops.length), drops.map(({ rarity, quality, average, maxGap }) =>
    ({ rarity, quality, average, limit: maxGap })));

  const today = built({ extraPacks: [{ id: 'golden-be', count: 3 }] });
  const tables = oddsOf(data, today);
  // Many sets have no signature cards, and the table still has their row.
  assert.deepEqual(tables.map(({ drops }) => drops), ['normal', data.packs.find(({ id }) => id === 'golden-be')!.drops]);
  assert.equal(tables[0].rows[0].quality, 'signature');
  for (const { rows } of [normal, ...tables]) isClose(sum(rows.map(({ average }) => average)), 5, 1e-9);
  // Blizzard says: 3.5 common cards per pack.
  isClose(tables[0].rows.at(-1)!.average, 3.5, 0.01);

  const [catchUp] = oddsOf(data, built({ mainPack: 'catch-up' }, { percent: 5 }, 'now'));
  assert.equal(catchUp.drops, 'catch-up');
  isClose(sum(catchUp.rows.map(({ average }) => average)), 1, 1e-9);
});

/** Settings where whole sets, own copies, other qualities, dust and free packs meet. */
const cases: Record<string, Built> = {
  'one set': frozenThrone,
  'with an adventure': built({ version: '2014-12-08' }),
  'a part': built({ version: '2020-08-06' }, { percent: 60 }),
  'golden': built({ version: '2023-08-01', mainPack: 'golden' }, { sets: ['TITANS'], quality: 'golden' }),
  'without dust': built({ version: '2018-04-12', dust: 'off' }, { sets: ['GILNEAS'] }),
  'more dust': built({ version: '2023-04-11', dust: 'outside-goal' }, { classes: ['MAGE'] }),
  'own copies': built({
    version: '2014-12-08', extraPacks: [{ id: 'expert1', count: 10 }],
    collection: {
      cards: Object.fromEntries(data.cards.filter(({ set, to }) => (set === 'EXPERT1' || set === 'NAXX') && to === null)
        .slice(0, 80).map(({ id }) => [id, [1, 1, 0, 0]])),
      dust: 1000,
    },
  }),
};

for (const [name, built] of Object.entries(cases)) {
  test(`the_steps_fit_together, ${name}`, async () => {
    const { request } = built;
    const goal = goalTable(built);
    const journal = await engine.explain(request, 5n);
    assert.equal(goal.copies, goal.owned + goal.fromSets + sum(goal.toFind));
    // The engine counts the same missing copies.
    assert.deepEqual(goal.toFind, journal.useful.map((copies, i) => copies + journal.missing[i]));
    assert.equal(journal.course[0][1], goal.enough);
    const crafted = all(journal.crafted);
    if (crafted > 0) assert.equal(sum(journal.useful) + crafted, goal.enough);
    else assert.ok(sum(journal.useful) >= goal.enough);

    // Dust and crafting have the prices of the table on the page.
    const rarities = Object.keys(DUST) as (keyof typeof DUST)[];
    rarities.forEach((rarity, i) => {
      const [normal, golden, signature] = journal.dusted[i];
      assert.equal(journal.dust[i], normal * DUST[rarity][0] + (golden + signature) * DUST[rarity][1]);
    });
    const quality = Number(request.goal.quality !== 'normal');
    assert.equal(journal.dustSpent, sum(rarities.map((rarity, i) => {
      const [normal, whole] = [CRAFT[rarity][0], CRAFT[rarity][quality]];
      return journal.crafted[i][0] * whole + journal.crafted[i][1] * (whole - normal);
    })));

    const [first, rest] = halvesOf(journal);
    assert.equal(first.packs + rest.packs, sum(journal.bought) + sum(request.packs.map(({ gift }) => gift)));
    assert.equal(first.copies + rest.copies, goal.enough - crafted);

    usual.currencies.forEach((currency, i) => {
      const bundles = bundleCounts(built, i, currency, journal);
      if (bundles === null) return assert.equal(journal.costs[i], null);
      assert.equal(sum(bundles.map(({ times, price }) => times! * price)), journal.costs[i]);
      assert.deepEqual(bundleCounts(built, i, currency, null)!.map(({ packs }) => packs), bundles.map(({ packs }) => packs));
    });
  });
}

test('whole_sets_are_not_own_copies', () => {
  const goal = goalTable(cases['with an adventure']);
  const naxx = data.cards.filter(({ set, from }) => set === 'NAXX' && from <= 1);
  assert.ok(naxx.length > 0);
  assert.equal(goal.owned, 0);
  assert.ok(goal.fromSets >= naxx.length);
  const own = goalTable(cases['own copies']);
  assert.ok(own.owned > 0 && own.fromSets > 0);
  assert.equal(own.copies, goal.copies);
  // Normal copies of a set count for nothing in a golden goal.
  assert.equal(goalTable(cases.golden).fromSets, 0);
});

test('a_failed_trial_has_no_account', async () => {
  const outOfReach = built({ version: '2018-12-04', dust: 'off' }, { sets: ['HOF'] });
  await assert.rejects(engine.explain(outOfReach.request, 1n), /unreachable/);
});

test('halves_of_a_short_trial', () => {
  const courseOf = (course: Journal['course']) => halvesOf({ course } as Journal);
  assert.deepEqual(courseOf([[0, 9], [1, 4]]), [{ packs: 0, copies: 0 }, { packs: 1, copies: 5 }]);
  assert.deepEqual(courseOf([[0, 9], [1, 6], [2, 4], [3, 3]]), [{ packs: 1, copies: 3 }, { packs: 2, copies: 3 }]);
});
