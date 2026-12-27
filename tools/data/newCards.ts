// Looks for new cards, updates `data/` and writes `news.md`, the text of the pull request. Run it with
// `npm run new-cards`. GitHub does it every day, see `.github/workflows/new-cards.yml`.

import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { GameNames } from '../../src/model/names.ts';
import { buildFiles, type Built, fetchHistory, lines, printUntranslated, writeFiles } from './build.ts';
import { draftVersions, findNews, nameBuilds } from './draft.ts';
import { cardsPage, DownloadError, fetchLatestBuild, type Patch } from './fetch.ts';
import { loadBuildChanges, loadData } from './load.ts';
import { newsText } from './newsText.ts';

/**
 * Brings the files in `dir` up to a build and returns the text about it. `today` is the day of the check.
 * With `problems` only the drafts are written, and the files with the cards stay as they were.
 */
export async function addBuild(dir: string, build: number, today: string): Promise<{ text: string; problems: string[] }> {
  const data = loadData(dir);
  const known = loadBuildChanges(dir);
  const history = await fetchHistory(data.versions[0].date, known, true, {
    build,
    patch: String(build),
    date: today,
    source: cardsPage(build),
    estimate: true,
    note: 'The wiki did not list the build yet, so the day is that of the check.',
  });
  const { patches, raw } = history;
  const knownBuilds = new Set(known.map(({ build }) => build));
  const builds = patches.map((patch, index) => ({ patch, cards: raw[index] }));
  const last = builds.find(({ patch }) => patch.build === build);
  if (!last) throw new Error(`The build ${build} has no card data yet`);
  const [drafted, records] = draftVersions(data, builds.filter(({ patch }) => !knownBuilds.has(patch.build)));
  const written = { ...drafted, versions: nameBuilds(drafted.versions, patches) };

  const built = await buildFiles(written, history, true).catch((error): Pick<Built, 'problems' | 'files' | 'untranslated'> => {
    if (error instanceof DownloadError) throw error;
    // The new cards are unlike everything before. The owner has to see why.
    return { problems: [error instanceof Error ? error.message : String(error)], files: {}, untranslated: {} };
  });
  const { problems, files } = built;
  printUntranslated(built.untranslated);
  writeFiles(dir, {
    'timeline.json': lines(written.versions), 'sets.json': lines(written.sets), 'packs.json': lines(written.packs), ...files,
  });

  const { sets = {} }: Partial<GameNames> = JSON.parse(files['names/ru.json'] ?? '{}');
  const setNames = Object.fromEntries(Object.entries(sets).map(([id, { name }]) => [id, name]));
  const text = newsText({ patch: last.patch, news: findNews(data, last.cards, build), records, problems, setNames });
  return { text, problems };
}

if (import.meta.main) {
  const dir = fileURLToPath(new URL('../../data/', import.meta.url));
  const news = fileURLToPath(new URL('../../news.md', import.meta.url));
  rmSync(news, { force: true });
  const build = await fetchLatestBuild();
  if (loadBuildChanges(dir).some((known) => known.build === build)) {
    console.log(`The newest build ${build} is known already, there is nothing to do.`);
  } else {
    console.log(`Build ${build} is new.`);
    // The next steps of the workflow need the number, even if this one fails.
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `build=${build}\n`);
    const { text, problems } = await addBuild(dir, build, new Date().toISOString().slice(0, 10));
    writeFileSync(news, text);
    // The owner has to hear of it even if there is no draft to propose.
    if (problems.length > 0 && process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'problems=true\n');
    console.log(problems.length > 0
      ? `The files with the cards are not written:\n${problems.join('\n')}`
      : 'The files in data/ are up to date.');
    console.log('The text for the pull request is in news.md');
  }
}
