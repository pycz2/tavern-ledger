// The language and the theme that the player chose. They belong to the browser and are not in the link.

import { type Signal, signal } from '@preact/signals';

const LOCALES = ['en', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];

const THEMES = ['auto', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** The first language of the player that the site has. `languages` are tags like `en-GB`. */
export function preferredLocale(languages: readonly string[]): Locale {
  const codes = languages.map((tag) => tag.toLowerCase().split('-')[0]);
  return codes.map((code) => LOCALES.find((locale) => locale === code)).find((locale) => locale !== undefined) ?? 'en';
}

export const locale = kept('locale', LOCALES, preferredLocale(navigator.languages));

/** `auto` is the theme of the system. */
export const theme = kept<Theme>('theme', THEMES, 'auto');

/** A signal that keeps its value for the next visit. The usual value is stored only if the player comes back to it. */
function kept<Value extends string>(name: string, values: readonly Value[], usual: Value): Signal<Value> {
  // Other sites of the same owner on GitHub Pages share the storage.
  const key = `tavern-ledger.${name}`;
  const stored = () => values.find((value) => value === readStorage(key)) ?? usual;
  const choice = signal(stored());
  choice.subscribe((value) => {
    if (value !== stored()) writeStorage(key, value);
  });
  return choice;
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
