// Downloads the game data. Each file stays a file of its own, so that a new price does not change the program.

import cardsUrl from '../../data/cards.json?url';
import coreUrl from '../../data/core.json?url';
import packsUrl from '../../data/packs.json?url';
import pricesUrl from '../../data/prices.json?url';
import rulesUrl from '../../data/rules.json?url';
import setsUrl from '../../data/sets.json?url';
import signatureUrl from '../../data/signature.json?url';
import versionsUrl from '../../data/timeline.json?url';
import { type Locale, LOCALES } from '../i18n/locales.ts';
import type { CardNames, GameNames } from '../model/names.ts';
import type { Data } from '../model/types.ts';

const DATA_URLS: Record<keyof Data, string> = {
  versions: versionsUrl,
  sets: setsUrl,
  cards: cardsUrl,
  core: coreUrl,
  rules: rulesUrl,
  packs: packsUrl,
  signature: signatureUrl,
  prices: pricesUrl,
};

/** The addresses of all files with names. Only the files of the chosen language are loaded. */
const NAME_URLS: Record<string, string> = import.meta.glob('../../data/names/*.json', { query: '?url', import: 'default', eager: true });

export async function loadData(): Promise<Data> {
  return await loadAll(DATA_URLS) as unknown as Data;
}

/** The names of sets and classes. */
export const loadGameNames = nameLoader<GameNames>('');

/** The names of all cards. The file is larger than everything else together, so ask only when a name is needed. */
export const loadCardNames = nameLoader<CardNames>('cards-');

/** Asks for the file of each language once. */
function nameLoader<Names>(prefix: string): (locale: Locale) => Promise<Names> {
  const asked = new Map<string, Promise<Names>>();
  return (locale) => {
    // The game does not have every language of the site.
    const file = prefix + (LOCALES[locale].game === null ? 'en' : locale);
    let names = asked.get(file);
    if (!names) {
      names = load(NAME_URLS[`../../data/names/${file}.json`]) as Promise<Names>;
      asked.set(file, names);
      // The next call tries again.
      names.catch(() => asked.delete(file));
    }
    return names;
  };
}

async function loadAll(urls: Record<string, string>): Promise<Record<string, unknown>> {
  const entries = Object.entries(urls).map(async ([name, url]) => [name, await load(url)]);
  return Object.fromEntries(await Promise.all(entries));
}

async function load(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} is not there: ${response.status}`);
  return response.json();
}
