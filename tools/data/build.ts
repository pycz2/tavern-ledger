// Builds `data/cards.json`, `data/core.json`, `data/signature.json`, `data/builds.json` and `data/names/`
// from the card data of all builds and from the wiki. Run it with `npm run data`. People write the other files.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cardSpans, factsKey, readHistory } from './cards.ts';
import { coreSpans } from './core.ts';
import { EXTRA_BUILDS } from './corrections.ts';
import { fetchBuilds, fetchGifts, fetchNoPack, fetchPatches, fetchSignatures, fetchStrings, type Patch } from './fetch.ts';
import { loadWritten } from './load.ts';
import { cardNames, gameNames } from './names.ts';
import { signatureCards } from './signature.ts';
import { correctedChanges } from './timeline.ts';
import { mismatchedVersions, unexplainedChanges, validate } from './validate.ts';

const dir = fileURLToPath(new URL('../../data/', import.meta.url));
const written = loadWritten(dir);
const { versions, sets } = written;

const extra = EXTRA_BUILDS.map(({ reason, ...patch }): Patch => patch);
const patches = [...await fetchPatches(), ...extra]
  .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.build - b.build));
// The beta does not matter: the first version is the launch of the game.
const launch = patches.findLastIndex((patch) => patch.date <= versions[0].date);
const live = patches.slice(launch);

const raw = await fetchBuilds(live.map(({ build }) => build));
const { builds, facts } = readHistory(live, raw);
const cards = cardSpans(correctedChanges(builds), facts, versions, sets, await fetchGifts(), await fetchNoPack());
const { spans: core, withoutOriginal } = coreSpans(live, raw, cards, versions);

const signature = signatureCards(await fetchSignatures(), cards, versions);

const data = { ...written, cards, core, signature };
const problems = [
  ...unexplainedChanges(data, builds, undefined, (card, set) => `${facts.get(factsKey(card, set))?.name} (${card})`),
  ...mismatchedVersions(data, builds),
  ...validate(data),
];
if (problems.length > 0) {
  console.error(`${problems.join('\n')}\n\nNothing is written. Add the missing versions or sets, or a correction.`);
  process.exit(1);
}
// All names are here before the first file is written.
const cardIds = [...new Set(cards.map(({ id }) => id))];
const classes = [...new Set(cards.flatMap((card) => card.classes))].sort();
const names = await Promise.all([['en', 'enUS'], ['ru', 'ruRU']].map(async ([language, locale]) => ({
  language,
  game: gameNames(await fetchStrings(locale), sets.map(({ id }) => id), classes),
  cards: await cardNames(locale, cardIds, live.map(({ build }) => build), raw),
})));

write('builds.json', builds);
write('cards.json', cards);
write('core.json', core);
write('signature.json', signature);
mkdirSync(join(dir, 'names'), { recursive: true });
for (const { language, game, cards } of names) {
  writeFileSync(join(dir, `names/${language}.json`), `${JSON.stringify(game, null, 2)}\n`);
  // Number keys come in ascending order.
  const lines = Object.entries(cards).map(([id, name]) => `${JSON.stringify(id)}:${JSON.stringify(name)}`);
  writeFileSync(join(dir, `names/cards-${language}.json`), `{\n${lines.join(',\n')}\n}\n`);
}
console.log(`${versions.length} versions, ${sets.length} sets, ${cards.length} card spans, ${core.length} Core spans ` +
  `and ${signature.length} signature cards from ${builds.length} builds`);
console.log(`${withoutOriginal.length} Core cards have no original in cards.json: ${withoutOriginal.join(', ')}`);

/** One entry per line, so that a new card is one new line in the diff. */
function write(name: string, entries: object[]): void {
  writeFileSync(join(dir, name), `[\n${entries.map((entry) => JSON.stringify(entry)).join(',\n')}\n]\n`);
}
