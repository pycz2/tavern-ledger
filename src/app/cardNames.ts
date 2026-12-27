// The names of the cards and the addresses of their pictures. They are large, so they come only when a page needs them.

import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';

import codesUrl from '../../data/names/codes.json?url';
import type { CardCodes, CardNames } from '../model/names.ts';
import { loadCardNames } from './data.ts';
import { type Locale, locale } from './state/preferences.ts';

/** `names` is null after a failure, and missing while they are on their way. */
const loaded = signal<{ language: Locale; names?: CardNames | null } | null>(null);

function load(language: Locale) {
  if (loaded.peek()?.language === language && loaded.peek()?.names !== null) return;
  loaded.value = { language };
  const finish = (names: CardNames | null) => {
    // Meanwhile the player may have chosen another language.
    if (loaded.peek()?.language === language) loaded.value = { language, names };
  };
  loadCardNames(language).then(finish, () => finish(null));
}

export function useCardNames() {
  const language = locale.value;
  useEffect(() => load(language), [language]);
  const current = loaded.value?.language === language ? loaded.value : null;
  return { names: current?.names, isFailed: current?.names === null, retry: () => load(language) };
}

let codes: Promise<CardCodes> | null = null;

function loadCodes(): Promise<CardCodes> {
  codes ??= fetch(codesUrl).then((response) => {
    if (!response.ok) throw new Error(`${codesUrl} is not there: ${response.status}`);
    return response.json();
  });
  // The next call tries again.
  codes.catch(() => { codes = null; });
  return codes;
}

/** The languages of the game. */
const PICTURE_LANGUAGES: Record<Locale, string> = { en: 'enUS', ru: 'ruRU' };

/** Null if nobody has a picture of the card. */
export async function pictureOf(id: number, language: Locale): Promise<string | null> {
  const code = (await loadCodes())[id];
  return code ? `https://art.hearthstonejson.com/v1/render/latest/${PICTURE_LANGUAGES[language]}/256x/${code}.png` : null;
}
