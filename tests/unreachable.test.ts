// Which cards a goal cannot get.

import assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildRequest, type Settings } from '../src/model/buildRequest.ts';
import { cardsOutOfReach } from '../src/model/unreachable.ts';
import { parseOptions } from '../tools/calc/options.ts';
import { EngineThreads } from '../tools/calc/threads.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));

const engine = new EngineThreads(availableParallelism());
after(() => engine.close());

const GNOMELIA = 109169;

/** The cards out of reach and the number of missing copies that the engine finds. */
async function compare(args: string, changes: Partial<Settings> = {}, when: 'then' | 'now' = 'then') {
  const { settings } = parseOptions(args.split(' ').filter((word) => word !== ''), data)!;
  const built = buildRequest(data, { ...settings, ...changes }, when);
  if ('kind' in built) return null;
  const cards = cardsOutOfReach(built);
  const copies = cards.reduce((sum, id) => {
    const { rarity, owned: [normal] } = built.request.cards[built.cardIds.indexOf(id)];
    return sum + (rarity === 'legendary' ? 1 : 2) - (settings.goal.quality === 'any' ? normal : 0);
  }, 0);
  const answer = await engine.run(built.request, 1, 1n);
  if (!('kind' in answer)) return { cards, copies, missing: 0 };
  assert.ok(answer.kind === 'unreachable', JSON.stringify(answer));
  return { cards, copies, missing: answer.details.missingCopies };
}

test('cards_out_of_reach_match_the_engine', async () => {
  // Every type of packs with and without dust, in the first year, in the middle and now.
  const types = [...new Set(data.packs.map(({ type }) => type))];
  const cases = types.flatMap((type) => ['2014-07-22', '2018-12-04', '2022-12-06', '2026-10-20'].flatMap((version) =>
    ['any', 'golden', 'signature'].flatMap((quality) => ['off', 'extras'].flatMap((dust) =>
      ['', '--no-adventures --no-mini-sets'].map((switches) =>
        `--version ${version} --packs ${type} --quality ${quality} --dust ${dust} ${switches}`)))));
  const results = (await Promise.all(cases.map(async (args) => ({ args, result: await compare(args) }))))
    // Many of the packs and the signature cards came later.
    .filter(({ result }) => result !== null);
  for (const { args, result } of results) assert.equal(result!.copies, result!.missing, args);
  const missed = results.filter(({ result }) => result!.missing > 0).length;
  assert.ok(missed > 50 && results.length - missed > 50, `${missed} of ${results.length} goals are out of reach`);
});

test('the_last_signature_card', async () => {
  assert.deepEqual(await compare('--quality signature'), { cards: [GNOMELIA], copies: 1, missing: 1 });
  const wild = await compare('--quality signature --packs wild');
  assert.ok(wild!.cards.length > 1 && !wild!.cards.includes(GNOMELIA));
});

test('a_free_pack_is_no_way_to_a_card', async () => {
  // There may be too few of them.
  const args = '--sets OG --packs standard --dust off';
  const [without, withGift] = [await compare(args), await compare(`${args} --extra og=1`)];
  assert.ok(without!.cards.length > 100);
  assert.deepEqual(withGift!.cards, without!.cards);
});
