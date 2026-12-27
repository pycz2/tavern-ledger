// Builds `data/cards.json` and `data/builds.json` from the card data of all builds.
// Run it with `npm run data`. People write `data/timeline.json` and `data/sets.json`.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cardSpans, factsKey, readHistory } from './cards.ts';
import { EXTRA_BUILDS } from './corrections.ts';
import { fetchBuilds, fetchPatches, fetchUncraftable, type Patch } from './fetch.ts';
import { loadTimeline } from './load.ts';
import { correctedChanges } from './timeline.ts';
import { mismatchedVersions, unexplainedChanges, validate } from './validate.ts';

const dir = fileURLToPath(new URL('../../data/', import.meta.url));
const { versions, sets } = loadTimeline(dir);

const extra = EXTRA_BUILDS.map(({ build, patch, date }): Patch => ({ build, patch, date }));
const patches = [...await fetchPatches(), ...extra]
  .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.build - b.build));
// The beta does not matter: the first version is the launch of the game.
const launch = patches.findLastIndex((patch) => patch.date <= versions[0].date);
const live = patches.slice(launch);

const { builds, facts } = readHistory(live, await fetchBuilds(live.map(({ build }) => build)));
const uncraftable = await fetchUncraftable();
const cards = cardSpans(correctedChanges(builds), facts, versions, sets, uncraftable);

const data = { versions, sets, cards };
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
console.log(`${versions.length} versions, ${sets.length} sets, ${cards.length} card spans from ${builds.length} builds`);

/** One entry per line, so that a new card is one new line in the diff. */
function write(name: string, entries: object[]): void {
  writeFileSync(join(dir, name), `[\n${entries.map((entry) => JSON.stringify(entry)).join(',\n')}\n]\n`);
}
