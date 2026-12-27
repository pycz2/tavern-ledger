// A language that nobody speaks, for the checks of the look: every text is half as long again as the English one, and
// the names and numbers in it stay as they are. Only the development server has it, at `?pseudo=rtl` and `?pseudo=long`.

import type { Messages } from './en.ts';
import { LANGUAGES, LOCALES } from './locales.ts';
import { isolate } from './words.ts';

const LATIN = 'abcdefghijklmnopqrstuvwxyz';
const LETTERS = {
  /** From right to left, one Arabic letter for each Latin one. */
  rtl: [...'ابجدهوزحطيكلمنسعفصقرشتثخذض'],
  /** As before, but each vowel has a mark that needs height. */
  long: [...'âbcdéfghîjklmnôpqrstûvwxyz'],
};

export type PseudoKind = keyof typeof LETTERS;

/** English takes the place of the invented language, so that nothing else has to know about it. */
export function disguiseEnglish(kind: PseudoKind) {
  const { load, ...english } = LOCALES.en;
  LOCALES.en = {
    ...english,
    // The dates and prices of a real language.
    tag: kind === 'rtl' ? LANGUAGES.ar.tag : LANGUAGES.de.tag,
    dir: kind === 'rtl' ? 'rtl' : 'ltr',
    load: async () => pseudoMessages(await load(), kind),
  };
}

export function pseudoMessages(messages: Messages, kind: PseudoKind): Messages {
  const change = (value: unknown): unknown => {
    if (typeof value === 'string') return pseudoText(value, kind);
    if (typeof value === 'function') {
      return (...values: unknown[]) =>
        pseudoText(value(...values.map((part) => (typeof part === 'string' ? isolate(part) : part))), kind);
    }
    return Object.fromEntries(Object.entries(value as object).map(([key, part]) => [key, change(part)]));
  };
  return { ...change(messages) as Messages, name: messages.name };
}

/** Everything but the isolated parts. */
function pseudoText(text: string, kind: PseudoKind): string {
  let depth = 0;
  return text.split(/([\u2068\u2069])/).map((part) => {
    if (part === '\u2068') depth++;
    if (part === '\u2069') depth--;
    if (depth > 0) return part;
    const words = part.replace(/[a-z]+/gi, (word) => pseudoWord(word, kind));
    // Not the commas inside of numbers.
    return kind === 'rtl' ? words.replace(/,(?!\d)/g, '،') : words;
  }).join('');
}

function pseudoWord(word: string, kind: PseudoKind): string {
  const longer = word + word.slice(-Math.ceil(word.length / 2)).toLowerCase();
  return [...longer].map((letter) => {
    const other = LETTERS[kind][LATIN.indexOf(letter.toLowerCase())];
    return letter === letter.toLowerCase() ? other : other.toUpperCase();
  }).join('');
}
