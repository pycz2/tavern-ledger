// Whole calculations: settings, real data, the WebAssembly package and the summary.

import assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { type Built, buildRequest, playset, type Settings } from '../src/model/buildRequest.ts';
import { cardsAt, isInStandard } from '../src/model/data.ts';
import type { Batch, EngineError, EngineRequest } from '../src/model/engine.ts';
import { summarize } from '../src/model/summary.ts';
import type { PackType, Rarity } from '../src/model/types.ts';
import { EngineThreads } from '../tools/calc/threads.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const NEWEST = data.versions.at(-1)!.id;
const TRIALS = 20;

const engine = new EngineThreads(availableParallelism());
after(() => engine.close());

type Changes = Partial<Omit<Settings, 'goal'>> & { goal?: Partial<Settings['goal']> };

/** All cards of all sets at 100% by default. Null if there are no such packs on the day. */
function build({ goal, ...changes }: Changes, when: 'then' | 'now' = 'then'): Built | null {
  const built = buildRequest(data, {
    version: NEWEST,
    goal: {
      sets: 'all', rarities: ['common', 'rare', 'epic', 'legendary'], classes: 'all', quality: 'any', percent: 100, cards: {}, ...goal,
    },
    mainPack: 'expansion', packClass: null, extraPacks: [], dust: 'extras', buyAdventures: true,
    buyMiniSets: true, countCore: false, collection: null, currencies: ['gold', 'USD', 'runestones'],
    ...changes,
  }, when);
  if (!('kind' in built)) return built;
  assert.equal(built.kind, 'pack-not-available', JSON.stringify(changes));
  return null;
}

function isError(answer: Batch[] | EngineError): answer is EngineError {
  return 'kind' in answer;
}

/** Mean number of bought packs. */
async function mean(request: EngineRequest, trials: number): Promise<number> {
  const answer = await engine.run(request, trials, 1n);
  if (isError(answer)) assert.fail(JSON.stringify(answer));
  return summarize(answer, 0.9).mean;
}

/** Runs a few trials and checks that the answer makes sense. */
async function assertRuns(built: Built, name: string) {
  const answer = await engine.run(built.request, TRIALS, 1n);
  if (isError(answer)) assert.fail(`${name}: ${JSON.stringify(answer)}`);
  const summary = summarize(answer, 0.9);
  assert.equal(answer.reduce((sum, { packs }) => sum + packs.length, 0), TRIALS, name);
  assert.ok(summary.packs > 0 && summary.low <= summary.packs && summary.packs <= summary.high, name);
  assert.equal(summary.byKind.length, built.packIds.length, name);
  const opened = summary.byKind.reduce((sum, count) => sum + count, 0);
  assert.ok(Math.abs(opened - summary.mean) < 1e-6 * opened, `${name}: ${opened} packs opened, ${summary.mean} bought`);
}

test('dust_per_pack_2015', async () => {
  // HearthSim counted 98.25 dust in a pack of The Grand Tournament if every card is dusted (15,109 packs).
  // An answer holds no dust, so the packs pay here for cards that they do not have: the Classic set.
  const built = build({
    version: '2015-08-24', goal: { sets: ['EXPERT1', 'TGT'] }, dust: 'outside-goal', currencies: [],
  })!;
  const sets = new Map(cardsAt(data, data.versions.findIndex(({ id }) => id === '2015-08-24')).map((card) => [card.id, card.set]));
  const cards = built.request.cards.map((card, i) => ({ ...card, wanted: sets.get(built.cardIds[i]) === 'EXPERT1' ? playset(card) : 0 }));
  const packs = [built.request.packs[built.packIds.indexOf('tgt')]];

  const CRAFT: Record<Rarity, number> = { common: 40, rare: 100, epic: 400, legendary: 1600 };
  const cost = cards.filter(({ wanted }) => wanted > 0)
    .reduce((sum, { rarity }) => sum + CRAFT[rarity] * (rarity === 'legendary' ? 1 : 2), 0);
  assert.ok(cost > 100_000, `the goal is worth only ${cost} dust`);
  // The last pack is opened whole, so about one pack in a thousand gives too much dust.
  const dust = cost / await mean({ ...built.request, cards, packs }, 1000);
  assert.ok(Math.abs(dust / 98.25 - 1) < 0.03, `${dust} dust per pack`);
});

test('protection_helps', async () => {
  // Whispers of the Old Gods has the same cards on all these days, and no rule but the protection matters.
  const days = ['2016-04-26', '2018-08-07', '2021-08-03'].map((version) =>
    build({ version, goal: { sets: ['OG'] }, dust: 'off' })!);
  assert.deepEqual(days.map(({ request }) => request.rules.protection), ['none', 'legendary', 'all']);
  assert.equal(new Set(days.map(({ request }) => request.cards.length)).size, 1);

  const [without, legendary, all] = await Promise.all(days.map(({ request }) => mean(request, 500)));
  assert.ok(without > 1.2 * legendary && legendary > 1.2 * all, `${without}, ${legendary}, ${all}`);
});

test('all_versions_run', async () => {
  await Promise.all(data.versions.flatMap(({ id: version }) => (['then', 'now'] as const).map((when) =>
    assertRuns(build({ version }, when)!, `${version} ${when}`))));
});

test('one_percent_does_not_buy_everything', async () => {
  const built = build({ goal: { percent: 1 } })!;
  assert.ok(built.fixed.length >= 1 && built.fixed.length <= 2, JSON.stringify(built.fixed));
  const answer = await engine.run(built.request, TRIALS, 1n);
  if (isError(answer)) assert.fail(JSON.stringify(answer));
  assert.deepEqual(new Set(answer.flatMap(({ packs }) => packs)), new Set([0]));
});

test('adventures_off_in_standard_is_unreachable', async () => {
  const goal: Changes = { version: '2014-07-22', goal: { sets: ['NAXX'] } };
  const run = async (changes: Changes) => engine.run(build({ ...goal, ...changes })!.request, TRIALS, 1n);
  const copies = cardsAt(data, data.versions.findIndex(({ id }) => id === '2014-07-22'))
    .filter(({ set }) => set === 'NAXX')
    .reduce((sum, { rarity }) => sum + (rarity === 'legendary' ? 1 : 2), 0);
  assert.deepEqual(await run({ buyAdventures: false }), { kind: 'unreachable', details: { missingCopies: copies } });
  assert.ok(!isError(await run({})));
  // After Standard the cards can be crafted.
  assert.ok(!isError(await run({ version: '2016-04-26', buyAdventures: false })));
});

const PACK_TYPES = [...new Set(data.packs.map(({ type }) => type))];

/** The first version where the player can choose packs of the type, and the newest one. */
function versionsOf(mainPack: PackType): string[] {
  const first = data.versions.find(({ id: version }) => build({ version, mainPack }));
  assert.ok(first, `no version has ${mainPack} packs`);
  return [...new Set([first.id, NEWEST])];
}

test('all_pack_types_run', async () => {
  // Normal and golden goals can always be reached: dust pays for what the packs do not have.
  await Promise.all(PACK_TYPES.flatMap((mainPack) => versionsOf(mainPack).flatMap((version) =>
    (['any', 'golden'] as const).flatMap((quality) => (['then', 'now'] as const).map((when) => {
      const name = `${mainPack} ${version} ${quality} ${when}`;
      const built = build({ version, mainPack, goal: { quality } }, when);
      assert.ok(built, `${name}: no such packs`);
      return assertRuns(built, name);
    })))));
});

test('signature_goals_out_of_reach', async () => {
  // Nobody can craft a signature copy, so the goal is out of reach if the chosen packs lack one of the cards.
  const setOf = new Map(cardsAt(data, data.versions.length - 1).map(({ id, set }) => [id, set]));
  const setsOfCards = data.signature.map(({ id }) => setOf.get(id)!);
  const inSets = (sets: string[]) => setsOfCards.filter((set) => sets.includes(set)).length;
  const standard = inSets(data.sets.filter((set) => isInStandard(set, NEWEST)).map(({ id }) => id));
  const adventures = inSets(['NAXX', 'LOE']);
  const all = setsOfCards.length;
  assert.deepEqual([all, standard, adventures], [184, 77, 5]);

  // How many of the cards the packs do not have, and why.
  const missing: Record<PackType, number> = {
    // Gnomelia is a Legacy card, and only Wild packs give her.
    expansion: 1,
    // No cards of the sets that are still in Standard. The adventures are only in Caverns of Time packs.
    wild: standard + adventures,
    'golden-wild': standard + adventures,
    // No cards of the sets that left Standard.
    standard: all - standard,
    'golden-standard': all - standard,
    // The same, and the eight neutral cards are in no class pack.
    class: all - standard + 8,
    // There are packs for five years.
    year: all - inSets(data.packs.filter(({ type }) => type === 'year').flatMap(({ sets }) => sets)),
    // The shop has golden packs for the sets since 2021, but not for March of the Lich King. The packs of
    // Caverns of Time give 15 of the 23 older cards, so 8 are missing, and Gnomelia is the ninth.
    golden: inSets(['RETURN_OF_THE_LICH_KING']) + 9,
    // There is one such pack, March of the Lich King.
    signature: all - inSets(['RETURN_OF_THE_LICH_KING']),
    // They have only normal cards.
    'catch-up': all,
  };
  await Promise.all(PACK_TYPES.flatMap((mainPack) => (['then', 'now'] as const).map(async (when) => {
    const { request } = build({ mainPack, goal: { quality: 'signature' } }, when)!;
    assert.deepEqual(
      await engine.run(request, TRIALS, 1n),
      { kind: 'unreachable', details: { missingCopies: missing[mainPack] } },
      `${mainPack} ${when}`,
    );
  })));

  // Without Gnomelia the packs of expansions give them all, and Wild packs have her.
  const others = data.sets.map(({ id }) => id).filter((id) => id !== 'LEGACY');
  await assertRuns(build({ goal: { quality: 'signature', sets: others } })!, 'all but Gnomelia');
  await assertRuns(build({ goal: { quality: 'signature', sets: ['LEGACY'] }, mainPack: 'wild' })!, 'Gnomelia');
});
