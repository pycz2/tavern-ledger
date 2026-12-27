// Builds `data/cards.json`, `data/core.json`, `data/signature.json`, `data/builds.json` and `data/names/`
// from the card data of all builds and from the wiki. Run it with `npm run data`, or with
// `npm run data -- --fresh` to ask the wiki and the game texts again. People write the other files.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LANGUAGES } from '../../src/i18n/locales.ts';
import type { CardNames } from '../../src/model/names.ts';
import type { Data } from '../../src/model/types.ts';
import { cardSpans, factsKey, readHistory } from './cards.ts';
import { coreSpans } from './core.ts';
import { EXTRA_BUILDS } from './corrections.ts';
import {
  fetchBuilds, fetchGifts, fetchNoPack, fetchPatches, fetchSignatures, fetchStrings, type Patch, type RawCard,
} from './fetch.ts';
import { loadBuildChanges, loadWritten, type Written } from './load.ts';
import { cardCodes, cardNames, gameNames, textIds } from './names.ts';
import { signatureCards } from './signature.ts';
import { type BuildChanges, correctedChanges } from './timeline.ts';
import { mismatchedVersions, unexplainedChanges, validate } from './validate.ts';

/** The builds since the launch of the game, the oldest first. */
export interface History {
  patches: Patch[];
  /** The cards of each patch. */
  raw: RawCard[][];
}

export interface Built {
  /** If there are any, the data is wrong and nobody must write the files. */
  problems: string[];
  data: Data;
  builds: BuildChanges[];
  /** The text of each file by its path in `data/`. */
  files: Record<string, string>;
  /** Names of the Core cards that have no original in the data. */
  withoutOriginal: string[];
  /** What has an English name in the files of another language, by the language. */
  untranslated: Record<string, string[]>;
}

/**
 * All builds with card data. `launch` is the day of the first version and `known` are the builds of
 * `data/builds.json`. A `newest` build ends the list, even if the wiki does not know it yet.
 */
export async function fetchHistory(launch: string, known: BuildChanges[], fresh: boolean, newest?: Patch): Promise<History> {
  const patches = [...await fetchPatches(fresh), ...EXTRA_BUILDS.map(({ reason, ...patch }): Patch => patch)];
  const listed = new Set(patches.map(({ build }) => build));
  const unlisted = known.filter(({ build }) => !listed.has(build)).map(({ added, removed, ...patch }): Patch => patch);
  if (!fresh && unlisted.some(({ estimate }) => !estimate)) {
    throw new Error('The answers in .cache are older than data/builds.json. Run `npm run data -- --fresh`');
  }
  // Without them a build that the wiki never listed would leave the history.
  patches.push(...unlisted);
  if (newest && !patches.some(({ build }) => build === newest.build)) patches.push(newest);
  patches.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.build - b.build));

  // The beta does not matter: the first version is the launch of the game.
  const first = patches.findLastIndex(({ date }) => date <= launch);
  const live = patches.slice(first).filter(({ build }) => !newest || build <= newest.build);
  const raw = await fetchBuilds(live.map(({ build }) => build));
  const missing = live.filter((_, index) => raw[index] === null);
  const names = missing.map(({ patch }) => patch).join(', ');
  if (missing.some(({ build }) => known.some((before) => before.build === build))) {
    throw new Error(`The card data of known builds is gone: ${names}`);
  }
  if (missing.length > 0) console.log(`No card data for the patches ${names}`);
  return { patches: live.filter((_, index) => raw[index] !== null), raw: raw.filter((cards) => cards !== null) };
}

/** Builds everything that people do not write, and checks it together with what they wrote. */
export async function buildFiles(written: Written, { patches, raw }: History, fresh: boolean): Promise<Built> {
  const { versions, sets } = written;
  const { builds, facts } = readHistory(patches, raw);
  const cards = cardSpans(correctedChanges(builds), facts, versions, sets, await fetchGifts(fresh), await fetchNoPack(fresh));
  const { spans: core, withoutOriginal } = coreSpans(patches, raw, cards, versions);
  const signature = signatureCards(await fetchSignatures(fresh), cards, versions);
  const data = { ...written, cards, core, signature };
  const problems = [
    ...unexplainedChanges(data, builds, undefined, (card, set) => `${facts.get(factsKey(card, set))?.name} (${card})`),
    ...mismatchedVersions(data, builds),
    ...validate(data),
  ];
  if (problems.length > 0) return { problems, data, builds, files: {}, withoutOriginal, untranslated: {} };

  const cardIds = [...new Set(cards.map(({ id }) => id))];
  const classes = [...new Set(cards.flatMap((card) => card.classes))].sort();
  const codes = cardCodes(raw.at(-1)!);
  const files: Record<string, string> = {
    'builds.json': lines(builds), 'cards.json': lines(cards), 'core.json': lines(core), 'signature.json': lines(signature),
    'names/codes.json': byCard(textIds(cardIds, raw)),
  };
  const untranslated: Built['untranslated'] = {};
  const english: { strings?: Record<string, string>; cards?: CardNames } = {};
  // English is the first language and helps out in the others.
  for (const [language, { game: locale }] of Object.entries(LANGUAGES)) {
    if (locale === null) continue;
    const strings = await fetchStrings(locale, fresh);
    const onUse = (id: string) => (untranslated[language] ??= []).push(id);
    const game = gameNames(
      strings, sets.map(({ id }) => id), classes, codes, english.strings && { english: english.strings, onUse });
    const names = await cardNames(
      locale, cardIds, patches.map(({ build }) => build), raw, undefined,
      english.cards && { english: english.cards, onUse });
    english.strings ??= strings;
    english.cards ??= names;
    files[`names/${language}.json`] = `${JSON.stringify(game, null, 2)}\n`;
    files[`names/cards-${language}.json`] = byCard(names);
  }
  return { problems, data, builds, files, withoutOriginal, untranslated };
}

/** One entry per line, so that a new card is one new line in the diff. */
export function lines(entries: object[]): string {
  return `[\n${entries.map((entry) => JSON.stringify(entry)).join(',\n')}\n]\n`;
}

/** The same for an object with a text for each card. */
function byCard(texts: Record<number, string>): string {
  // Number keys come in ascending order.
  const entries = Object.entries(texts).map(([id, text]) => `${JSON.stringify(id)}:${JSON.stringify(text)}`);
  return `{\n${entries.join(',\n')}\n}\n`;
}

/** What the game itself has not translated yet. */
export function printUntranslated(untranslated: Built['untranslated']): void {
  for (const [language, ids] of Object.entries(untranslated)) {
    console.log(`${ids.length} English names in ${language}: ${ids.join(', ')}`);
  }
}

export function writeFiles(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
}

if (import.meta.main) {
  const dir = fileURLToPath(new URL('../../data/', import.meta.url));
  const fresh = process.argv.includes('--fresh');
  const written = loadWritten(dir);
  const history = await fetchHistory(written.versions[0].date, loadBuildChanges(dir), fresh);
  const { problems, data, builds, files, withoutOriginal, untranslated } = await buildFiles(written, history, fresh);
  if (problems.length > 0) {
    console.error(`${problems.join('\n')}\n\nNothing is written. Add the missing versions or sets, or a correction.`);
    process.exit(1);
  }
  writeFiles(dir, files);
  const { versions, sets, cards, core, signature } = data;
  console.log(`${versions.length} versions, ${sets.length} sets, ${cards.length} card spans, ${core.length} Core spans ` +
    `and ${signature.length} signature cards from ${builds.length} builds`);
  console.log(`${withoutOriginal.length} Core cards have no original in cards.json: ${withoutOriginal.join(', ')}`);
  printUntranslated(untranslated);
}
