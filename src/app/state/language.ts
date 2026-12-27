// The change of the language. The page keeps the old one until everything of the new one is there.

import { batch, signal } from '@preact/signals';

import { loadMessages, setGameNames } from '../../i18n/index.ts';
import { loadGameNames } from '../data.ts';
import { keepLocale, type Locale, locale } from './preferences.ts';

/** The language that the player waits for, or the one that did not load. Null if the page has what the player wants. */
export const wantedLocale = signal<{ locale: Locale; isFailed: boolean } | null>(null);

/**
 * Loads the texts and names of a language and then shows the page in it. If that fails, the page stays as it is and the
 * promise is rejected. Of two choices in a row the last one counts.
 */
export async function chooseLocale(next: Locale): Promise<void> {
  const wanted = { locale: next, isFailed: false };
  wantedLocale.value = wanted;
  try {
    const [names] = await Promise.all([loadGameNames(next), loadMessages(next)]);
    if (wantedLocale.peek() !== wanted) return;
    batch(() => {
      setGameNames({ [next]: names });
      locale.value = next;
      wantedLocale.value = null;
    });
    keepLocale(next);
  } catch (error) {
    if (wantedLocale.peek() === wanted) wantedLocale.value = { locale: next, isFailed: true };
    throw error;
  }
}

/** The texts for the first look at the page: those of the player's language, or else the English ones. */
export async function loadFirstMessages(): Promise<void> {
  const wanted = locale.peek();
  try {
    await loadMessages(wanted);
  } catch (error) {
    if (wanted === 'en') throw error;
    console.error(error);
    await loadMessages('en');
    batch(() => {
      locale.value = 'en';
      wantedLocale.value = { locale: wanted, isFailed: true };
    });
  }
}
