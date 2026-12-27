// The languages of the site.
//
// A new translation is a file `<code>.ts` beside this one and a line in `TEXTS`. Everything else about the language is
// here already, and the tests take the language from this list. See docs/translations.md.

import type { Messages } from './en.ts';

export interface Language {
  /** Its own name, so that everybody finds theirs. */
  name: string;
  /**
   * For `Intl`. Numbers have the digits 0 to 9 everywhere, as in the game and in the fields to write in, and years are
   * counted as in the game too: Thailand has its own calendar.
   */
  tag: string;
  dir: 'ltr' | 'rtl';
  /** The code of the language in the game. Null if the game does not have it: then its names are the English ones. */
  game: string | null;
}

/** All languages that the site is made for, by the code that also names their files. */
export const LANGUAGES = {
  en: { name: 'English', tag: 'en-US', dir: 'ltr', game: 'enUS' },
  ru: { name: 'Русский', tag: 'ru-RU', dir: 'ltr', game: 'ruRU' },
  de: { name: 'Deutsch', tag: 'de-DE', dir: 'ltr', game: 'deDE' },
  fr: { name: 'Français', tag: 'fr-FR', dir: 'ltr', game: 'frFR' },
  it: { name: 'Italiano', tag: 'it-IT', dir: 'ltr', game: 'itIT' },
  pl: { name: 'Polski', tag: 'pl-PL', dir: 'ltr', game: 'plPL' },
  'es-ES': { name: 'Español (España)', tag: 'es-ES', dir: 'ltr', game: 'esES' },
  'es-MX': { name: 'Español (México)', tag: 'es-MX', dir: 'ltr', game: 'esMX' },
  'pt-BR': { name: 'Português (Brasil)', tag: 'pt-BR', dir: 'ltr', game: 'ptBR' },
  ja: { name: '日本語', tag: 'ja-JP', dir: 'ltr', game: 'jaJP' },
  ko: { name: '한국어', tag: 'ko-KR', dir: 'ltr', game: 'koKR' },
  'zh-CN': { name: '简体中文', tag: 'zh-CN', dir: 'ltr', game: 'zhCN' },
  'zh-TW': { name: '繁體中文', tag: 'zh-TW', dir: 'ltr', game: 'zhTW' },
  th: { name: 'ไทย', tag: 'th-TH-u-ca-gregory-nu-latn', dir: 'ltr', game: 'thTH' },
  hi: { name: 'हिन्दी', tag: 'hi-IN-u-nu-latn', dir: 'ltr', game: null },
  bn: { name: 'বাংলা', tag: 'bn-BD-u-nu-latn', dir: 'ltr', game: null },
  id: { name: 'Bahasa Indonesia', tag: 'id-ID', dir: 'ltr', game: null },
  ar: { name: 'العربية', tag: 'ar-u-ca-gregory-nu-latn', dir: 'rtl', game: null },
  ur: { name: 'اردو', tag: 'ur-PK-u-ca-gregory-nu-latn', dir: 'rtl', game: null },
} as const satisfies Record<string, Language>;

export type LanguageCode = keyof typeof LANGUAGES;

/** One line for each language that has its texts. Only the texts of the chosen language are loaded. */
const TEXTS = {
  en: () => import('./en.ts').then(({ en }) => en),
  ru: () => import('./ru.ts').then(({ ru }) => ru),
  de: () => import('./de.ts').then(({ de }) => de),
  fr: () => import('./fr.ts').then(({ fr }) => fr),
  it: () => import('./it.ts').then(({ it }) => it),
  pl: () => import('./pl.ts').then(({ pl }) => pl),
  'es-ES': () => import('./es-ES.ts').then(({ esES }) => esES),
  'es-MX': () => import('./es-MX.ts').then(({ esMX }) => esMX),
  'pt-BR': () => import('./pt-BR.ts').then(({ ptBR }) => ptBR),
  ja: () => import('./ja.ts').then(({ ja }) => ja),
  ko: () => import('./ko.ts').then(({ ko }) => ko),
  'zh-CN': () => import('./zh-CN.ts').then(({ zhCN }) => zhCN),
  'zh-TW': () => import('./zh-TW.ts').then(({ zhTW }) => zhTW),
  th: () => import('./th.ts').then(({ th }) => th),
  hi: () => import('./hi.ts').then(({ hi }) => hi),
  bn: () => import('./bn.ts').then(({ bn }) => bn),
  id: () => import('./id.ts').then(({ id }) => id),
  ar: () => import('./ar.ts').then(({ ar }) => ar),
  ur: () => import('./ur.ts').then(({ ur }) => ur),
} satisfies Partial<Record<LanguageCode, () => Promise<Messages>>>;

/** A language that the player can choose. */
export type Locale = keyof typeof TEXTS;

export const LOCALE_CODES = Object.keys(TEXTS) as Locale[];

export const LOCALES = Object.fromEntries(
  LOCALE_CODES.map((code) => [code, { ...LANGUAGES[code], load: TEXTS[code] }]),
) as Record<Locale, Language & { load: () => Promise<Messages> }>;
