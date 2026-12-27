// Downloads what the data files are built from. Every answer stays in `.cache/`,
// so the next run needs no network. To ask a site again, delete its file there.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const CACHE = new URL('../../.cache/', import.meta.url);
const WIKI = 'https://hearthstone.wiki.gg/api.php';
const CARDS = 'https://api.hearthstonejson.com/v1';
const PARALLEL = 4;
const TRIES = 6;
const PAUSE_MS = 20_000;
/** The wiki gives at most this number of rows for one request. */
const PAGE = 500;

/** Patches of the wiki that have no card data: the server answers 404. */
const NO_CARD_DATA = new Set([1, 22017, 94969, 144666, 189384, 207468]);

/** Value of `craftingEvent` on the wiki for a card that can never be crafted. */
const NEVER = 164;

export interface Patch {
  build: number;
  /** Full number, for example 27.0.0.181554. */
  patch: string;
  date: string;
}

/** The fields of a card that we use. */
export interface RawCard {
  /** dbfId, null in builds from before December 2016. */
  id: number | null;
  /** Text id, for example EX1_279. */
  code: string;
  name: string;
  set: string;
  /** Missing for a few cards that are in the data by mistake. */
  rarity?: string;
  classes: string[];
  mini: boolean;
}

/** Patches with card data, from the table behind https://hearthstone.wiki.gg/wiki/Patches */
export async function fetchPatches(): Promise<Patch[]> {
  const rows = await cached('patches.json.gz', () =>
    wikiTable('CustomPatches', ['version', 'build', 'releaseDate'], 'build>0', 'build'));
  return rows
    .map((row) => ({
      build: Number(row.build),
      patch: `${row.version}.${row.build}`,
      date: row.releaseDate.slice(0, 10),
    }))
    .filter(({ build }) => !NO_CARD_DATA.has(build));
}

/** Numbers of the cards whose normal copy cannot be crafted, see `cardSpans`. */
export async function fetchUncraftable(): Promise<Set<number>> {
  const rows = await cached('uncraftable.json.gz', () =>
    wikiTable('Card', ['dbfId'], `craftingEvent=${NEVER}`, 'dbfId'));
  return new Set(rows.map((row) => Number(row.dbfId)));
}

/** Collectible cards of each build, in the same order as `builds`. */
export async function fetchBuilds(builds: number[]): Promise<RawCard[][]> {
  const result: RawCard[][] = new Array(builds.length);
  let next = 0;
  const worker = async () => {
    while (next < builds.length) {
      const index = next++;
      result[index] = await fetchBuild(builds[index]);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return result;
}

function fetchBuild(build: number): Promise<RawCard[]> {
  return cached(`builds/${build}.json.gz`, async () => {
    const cards = await download(`${CARDS}/${build}/enUS/cards.collectible.json`);
    return cards.map((card: any): RawCard => ({
      id: card.dbfId ?? null,
      code: card.id,
      name: card.name,
      set: card.set,
      rarity: card.rarity,
      classes: card.classes ?? [card.cardClass ?? 'NEUTRAL'],
      mini: card.isMiniSet === true,
    }));
  });
}

/** Rows of a wiki table. The wiki limits the number of requests, so they go one by one. */
async function wikiTable(table: string, fields: string[], where: string, orderBy: string): Promise<Record<string, string>[]> {
  const rows: Record<string, string>[] = [];
  for (;;) {
    const query = new URLSearchParams({
      action: 'cargoquery', format: 'json', formatversion: '2',
      tables: table, fields: fields.join(','), where, order_by: orderBy,
      limit: String(PAGE), offset: String(rows.length),
    });
    const { cargoquery } = await download(`${WIKI}?${query}`);
    rows.push(...cargoquery.map((row: any) => row.title));
    if (cargoquery.length < PAGE) return rows;
  }
}

async function download(url: string): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { 'user-agent': 'node' } });
    if (response.ok) {
      const answer: any = await response.json();
      if (!answer.error) return answer;
      throw new Error(`${url}: ${JSON.stringify(answer.error)}`);
    }
    await response.body?.cancel();
    const busy = response.status === 429 || response.status >= 500;
    if (!busy || attempt === TRIES) throw new Error(`${url}: HTTP ${response.status}`);
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
}

async function cached<T>(name: string, load: () => Promise<T>): Promise<T> {
  const file = fileURLToPath(new URL(name, CACHE));
  if (existsSync(file)) return JSON.parse(gunzipSync(readFileSync(file)).toString());
  const value = await load();
  mkdirSync(dirname(file), { recursive: true });
  // An interrupted run must not leave half a file behind.
  writeFileSync(`${file}.part`, gzipSync(JSON.stringify(value)));
  renameSync(`${file}.part`, file);
  return value;
}
