// The language and the theme that the player chose. They belong to the browser and are not in the link.

import { type Signal, signal } from '@preact/signals';

import { type Locale, LOCALE_CODES } from '../../i18n/locales.ts';

export type { Locale };

const THEMES = ['auto', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** Chinese by the script or the country of a tag. The rest of the world mostly writes the simplified one. */
const TRADITIONAL = /^zh-(hant|tw|hk|mo)\b/;
/** What people speak in Spain. A tag with any other country is from America. */
const OF_SPAIN = ['es', 'es-es', 'es-ea', 'es-ic'];

/** The code of our language for a tag like `en-GB`. */
function codeOf(tag: string): string {
  const name = tag.toLowerCase().replaceAll('_', '-');
  const language = name.split('-')[0];
  switch (language) {
    case 'zh': return TRADITIONAL.test(name) && !name.startsWith('zh-hans') ? 'zh-TW' : 'zh-CN';
    case 'es': return OF_SPAIN.includes(name) ? 'es-ES' : 'es-MX';
    // Of the two kinds of Portuguese the game only has one.
    case 'pt': return 'pt-BR';
    // The old code of Indonesian. Java still uses it, and with it some browsers for Android.
    case 'in': return 'id';
    default: return language;
  }
}

/** The first language of the player that the site has. `languages` are tags like `en-GB`. */
export function preferredLocale<Code extends string = Locale>(
  languages: readonly string[], known: readonly Code[] = LOCALE_CODES as readonly string[] as Code[],
): Code | 'en' {
  const found = languages.map(codeOf).map((code) => known.find((locale) => locale === code));
  return found.find((locale) => locale !== undefined) ?? 'en';
}

/**
 * The language of the page. Only `chooseLocale` changes it, because the texts have to be there first. If the texts of
 * the player's language did not come, this is English and the choice in the storage stays.
 */
export const locale = signal<Locale>(readKept('locale', LOCALE_CODES) ?? preferredLocale(navigator.languages));

export function keepLocale(choice: Locale) {
  writeStorage(keyOf('locale'), choice);
}

/** `auto` is the theme of the system. */
export const theme = kept<Theme>('theme', THEMES, 'auto');

/** A signal that keeps its value for the next visit. The usual value is stored only if the player comes back to it. */
function kept<Value extends string>(name: string, values: readonly Value[], usual: Value): Signal<Value> {
  const stored = () => readKept(name, values) ?? usual;
  const choice = signal(stored());
  choice.subscribe((value) => {
    if (value !== stored()) writeStorage(keyOf(name), value);
  });
  return choice;
}

/** Other sites of the same owner on GitHub Pages share the storage. */
function keyOf(name: string): string {
  return `tavern-ledger.${name}`;
}

function readKept<Value extends string>(name: string, values: readonly Value[]): Value | undefined {
  return values.find((value) => value === readStorage(keyOf(name)));
}

/** A browser that keeps nothing throws at the first touch of `localStorage`. The site works without it. */
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice lasts until the page is closed.
  }
}
