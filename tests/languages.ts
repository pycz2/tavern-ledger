// All languages of the site with their texts and names, for the tests. A new translation needs no change here.

import { readFileSync } from 'node:fs';

import { loadMessages, setGameNames } from '../src/i18n/index.ts';
import { type Locale, LOCALE_CODES, LOCALES } from '../src/i18n/locales.ts';
import type { GameNames } from '../src/model/names.ts';

/** The file with the names, as the page chooses it. */
export function namesOf(locale: Locale): GameNames {
  const file = LOCALES[locale].game === null ? 'en' : locale;
  return JSON.parse(readFileSync(new URL(`../data/names/${file}.json`, import.meta.url), 'utf8'));
}

/** After this a test may set `locale` to any language. */
export async function loadLanguages(): Promise<void> {
  await Promise.all(LOCALE_CODES.map(loadMessages));
  setGameNames(Object.fromEntries(LOCALE_CODES.map((code) => [code, namesOf(code)])));
}
