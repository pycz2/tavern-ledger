// Downloads what the data files are built from. Every answer stays in `.cache/`, so the next run needs
// no network. The cards of a build never change. The other answers do, and `fresh` asks for them again.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

import type { Copies, Sourced } from '../../src/model/types.ts';

const CACHE = new URL('../../.cache/', import.meta.url);
const WIKI = 'https://hearthstone.wiki.gg/api.php';
const CARDS = 'https://api.hearthstonejson.com/v1';
const PARALLEL = 4;
const TRIES = 6;
const PAUSE_MS = 20_000;
/** The wiki gives at most this number of rows for one request. */
const PAGE = 500;

/** Patches of the wiki that have no card data: the server answers 404. A new one needs no line here, see `fetchBuilds`. */
const NO_CARD_DATA = new Set([1, 22017, 94969, 144666, 189384, 207468]);

/** The wiki names an event from which a card can be crafted. This event never comes. */
const NEVER = 164;

/** A build and its date, with the page that states the date. */
export interface Patch extends Sourced {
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
  /** Missing in a few builds, most often for cards that are not released yet. */
  set?: string;
  /** Missing for a few cards that are in the data by mistake. */
  rarity?: string;
  classes: string[];
  mini: boolean;
}

/** A site did not answer. Any other error of this step comes from the data itself. */
export class DownloadError extends Error {
  readonly status: number | undefined;

  constructor(url: string, reason: string, status?: number) {
    super(`${url}: ${reason}`);
    this.status = status;
  }
}

/** Number of the newest build with card data. The page is a small list of files with the build in its title. */
export async function fetchLatestBuild(): Promise<number> {
  const url = `${CARDS}/latest/`;
  const page = await request(url, (response) => response.text());
  const build = page.match(/\/v1\/(\d{1,9})\b/)?.[1];
  if (!build) throw new DownloadError(url, 'the page names no build');
  return Number(build);
}

/** Page with the card data of a build. */
export function cardsPage(build: number, locale = 'enUS'): string {
  return `${CARDS}/${build}/${locale}/cards.collectible.json`;
}

/** Patches with card data, from the table behind the page Patches of the wiki. */
export async function fetchPatches(fresh: boolean): Promise<Patch[]> {
  const rows = await cached('patches.json.gz', () =>
    wikiTable({ tables: 'CustomPatches', fields: 'version,build,releaseDate', where: 'build>0', order_by: 'build' }), fresh);
  return rows
    // The editors of the wiki can list a patch before they write down its day.
    .filter((row) => row.releaseDate)
    .map((row) => ({
      build: Number(row.build),
      patch: `${row.version}.${row.build}`,
      date: row.releaseDate.slice(0, 10),
      source: 'https://hearthstone.wiki.gg/wiki/Patches',
      estimate: false,
    }))
    .filter(({ build }) => !NO_CARD_DATA.has(build));
}

/**
 * The copies of each card that are only gifts. The wiki says on the pages of these cards that such
 * a copy "cannot be crafted or opened from card packs", see
 * https://hearthstone.wiki.gg/wiki/Template:Card_template/Constructed/How_to_get/Collectible
 */
export async function fetchGifts(fresh: boolean): Promise<Map<number, Copies>> {
  const rows = await cached('gifts.json.gz', () =>
    wikiTable({
      tables: 'Card',
      fields: 'dbfId,craftingEvent,goldenCraftingEvent',
      where: `craftingEvent=${NEVER} OR goldenCraftingEvent=${NEVER}`,
      order_by: 'dbfId',
    }), fresh);
  return new Map(rows.map((row) => {
    const normal = Number(row.craftingEvent) === NEVER;
    const golden = Number(row.goldenCraftingEvent) === NEVER;
    return [Number(row.dbfId), normal && golden ? 'both' : normal ? 'normal' : 'golden'];
  }));
}

/**
 * Numbers of the cards that never drop from packs. The wiki shows no packs on the pages of these
 * cards, for example https://hearthstone.wiki.gg/wiki/Galakrond,_the_Nightmare
 */
export async function fetchNoPack(fresh: boolean): Promise<Set<number>> {
  const rows = await cached('no-pack.json.gz', () =>
    wikiTable({
      tables: 'DerivedCard,CardTag',
      join_on: 'DerivedCard.dbfId=CardTag.dbfId',
      fields: 'DerivedCard.dbfId=dbfId',
      where: 'DerivedCard.notEarnableFromPacks=1 AND CardTag.isCollectible=1',
      order_by: 'DerivedCard.dbfId',
    }), fresh);
  return new Set(rows.map((row) => Number(row.dbfId)));
}

/**
 * Numbers and names of the cards whose signature copy comes from packs. The game says it in the
 * collection, for example "Obtainable in Festival of Legends card packs.", and the wiki has these texts.
 */
export async function fetchSignatures(fresh: boolean): Promise<Map<number, string>> {
  const rows = await cached('signatures.json.gz', () =>
    wikiTable({
      tables: 'Card,CardTag',
      join_on: 'Card.dbfId=CardTag.dbfId',
      fields: 'Card.dbfId=dbfId,Card.name=name',
      // A few cards have the text, but no signature copy.
      where: 'CardTag.stringTags LIKE "%HAS_SIGNATURE_QUALITY=1%" AND Card.howToGetSignatureCard LIKE "%card packs%"',
      order_by: 'Card.dbfId',
    }), fresh);
  return new Map(rows.map(({ dbfId, name }) => [Number(dbfId), name]));
}

/** Collectible cards of each build, in the same order as `builds`. Null for a build without card data. */
export async function fetchBuilds(builds: number[]): Promise<(RawCard[] | null)[]> {
  const result: (RawCard[] | null)[] = new Array(builds.length);
  let next = 0;
  const worker = async () => {
    while (next < builds.length) {
      const index = next++;
      result[index] = await fetchBuild(builds[index]).catch((error) => {
        if (error instanceof DownloadError && error.status === 404) return null;
        throw error;
      });
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return result;
}

function fetchBuild(build: number): Promise<RawCard[]> {
  return cached(`builds/${build}.json.gz`, async () => {
    const cards = await download(cardsPage(build));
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

/** The texts of the game in one language, by their keys. */
export function fetchStrings(locale: string, fresh: boolean): Promise<Record<string, string>> {
  return cached(`strings/${locale}.json.gz`, () => download(`${CARDS}/strings/${locale}/GLOBAL.json`), fresh);
}

/** Names of the collectible cards of a build in one language, by dbfId. Empty if the build does not have the language. */
export async function fetchCardNames(locale: string, build: number): Promise<Map<number, string>> {
  const names = await cached(`names/${build}-${locale}.json.gz`, async () => {
    const cards = await download(cardsPage(build, locale));
    return cards.map((card: any): [number, string] => [card.dbfId, card.name]);
  }).catch((error) => {
    // Nothing is stored: the file of a new build can still come.
    if (error instanceof DownloadError && error.status === 404) return [];
    throw error;
  });
  return new Map(names);
}

/** Rows of the wiki tables. The wiki limits the number of requests, so they go one by one. */
async function wikiTable(select: Record<string, string>): Promise<Record<string, string>[]> {
  const rows: Record<string, string>[] = [];
  for (;;) {
    const query = new URLSearchParams({
      action: 'cargoquery', format: 'json', formatversion: '2',
      ...select, limit: String(PAGE), offset: String(rows.length),
    });
    const { cargoquery } = await download(`${WIKI}?${query}`);
    rows.push(...cargoquery.map((row: any) => row.title));
    if (cargoquery.length < PAGE) return rows;
  }
}

function download(url: string): Promise<any> {
  return request(url, async (response) => {
    const answer: any = await response.json();
    // The wiki reports its errors, for example too many requests, in an answer that looks good.
    if (answer.error) throw new Error(JSON.stringify(answer.error));
    return answer;
  });
}

/** Tries again if the site is busy, does not answer or stops in the middle of its answer. */
async function request<T>(url: string, read: (response: Response) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let reason: string;
    let status: number | undefined;
    try {
      const response = await fetch(url, { headers: { 'user-agent': 'node' } });
      if (response.ok) return await read(response);
      status = response.status;
      reason = `HTTP ${status}`;
      await response.body?.cancel();
    } catch (error) {
      reason = String(error);
    }
    const busy = status === undefined || status === 429 || status >= 500;
    if (!busy || attempt === TRIES) throw new DownloadError(url, reason, status);
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
}

async function cached<T>(name: string, load: () => Promise<T>, fresh = false): Promise<T> {
  const file = fileURLToPath(new URL(name, CACHE));
  if (!fresh && existsSync(file)) return JSON.parse(gunzipSync(readFileSync(file)).toString());
  const value = await load();
  mkdirSync(dirname(file), { recursive: true });
  // An interrupted run must not leave half a file behind.
  writeFileSync(`${file}.part`, gzipSync(JSON.stringify(value)));
  renameSync(`${file}.part`, file);
  return value;
}
