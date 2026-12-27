// Builds `data/cards.json`, `data/core.json` and `data/builds.json` from the card data of all builds.
// Run it with `npm run data`. People write `data/timeline.json` and `data/sets.json`.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cardSpans, factsKey, readHistory } from './cards.ts';
import { coreSpans } from './core.ts';
import { EXTRA_BUILDS } from './corrections.ts';
import { fetchBuilds, fetchGifts, fetchNoPack, fetchPatches, type Patch } from './fetch.ts';
import { loadTimeline } from './load.ts';
import { correctedChanges } from './timeline.ts';
import { mismatchedVersions, unexplainedChanges, validate } from './validate.ts';

const dir = fileURLToPath(new URL('../../data/', import.meta.url));
const { versions, sets } = loadTimeline(dir);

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

const data = { versions, sets, cards, core };
const problems = [
  ...unexplainedChanges(data, builds, undefined, (card, set) => `${facts.get(factsKey(card, set))?.name} (${card})`),
  ...mismatchedVersions(data, builds),
  ...validate(data),
];
if (problems.length > 0) {
  console.error(`${problems.join('\n')}\n\nNothing is written. Add the missing versions or sets, or a correction.`);
  process.exit(1);
}
write('builds.json', builds);
write('cards.json', cards);
write('core.json', core);
console.log(`${versions.length} versions, ${sets.length} sets, ${cards.length} card spans and ${core.length} Core spans ` +
  `from ${builds.length} builds`);
console.log(`${withoutOriginal.length} Core cards have no original in cards.json: ${withoutOriginal.join(', ')}`);

/** One entry per line, so that a new card is one new line in the diff. */
function write(name: string, entries: object[]): void {
  writeFileSync(join(dir, name), `[\n${entries.map((entry) => JSON.stringify(entry)).join(',\n')}\n]\n`);
}
