// Downloads the game data. Each file stays a file of its own, so that a new price does not change the program.

import cardsUrl from '../../data/cards.json?url';
import coreUrl from '../../data/core.json?url';
import cardsEnUrl from '../../data/names/cards-en.json?url';
import cardsRuUrl from '../../data/names/cards-ru.json?url';
import enUrl from '../../data/names/en.json?url';
import ruUrl from '../../data/names/ru.json?url';
import packsUrl from '../../data/packs.json?url';
import pricesUrl from '../../data/prices.json?url';
import rulesUrl from '../../data/rules.json?url';
import setsUrl from '../../data/sets.json?url';
import signatureUrl from '../../data/signature.json?url';
import versionsUrl from '../../data/timeline.json?url';
import type { CardNames, GameNames } from '../model/names.ts';
import type { Data } from '../model/types.ts';
import type { Locale } from './state/preferences.ts';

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

const NAME_URLS: Record<Locale, string> = { en: enUrl, ru: ruUrl };
const CARD_NAME_URLS: Record<Locale, string> = { en: cardsEnUrl, ru: cardsRuUrl };

export async function loadData(): Promise<Data> {
  return await loadAll(DATA_URLS) as unknown as Data;
}

/** The names of sets and classes. They are small, so both languages come at once and a change of language never waits. */
export async function loadGameNames(): Promise<Record<Locale, GameNames>> {
  return await loadAll(NAME_URLS) as Record<Locale, GameNames>;
}

const cardNames = new Map<Locale, Promise<CardNames>>();

/** The names of all cards. The file is larger than everything else together, so ask only when a name is needed. */
export function loadCardNames(locale: Locale): Promise<CardNames> {
  let names = cardNames.get(locale);
  if (!names) {
    names = load(CARD_NAME_URLS[locale]) as Promise<CardNames>;
    cardNames.set(locale, names);
    // The next call tries again.
    names.catch(() => cardNames.delete(locale));
  }
  return names;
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
