// The texts, numbers, dates and official names in the language of the page.

import { computed, signal } from '@preact/signals';

import { locale } from '../app/state/preferences.ts';
import type { GameNames } from '../model/names.ts';
import type { Messages } from './en.ts';
import { type Locale, LOCALES } from './locales.ts';
import { isolate } from './words.ts';

export type { Messages };
export { isolate, plural } from './words.ts';

const texts = signal<Partial<Record<Locale, Messages>>>({});

/** The page asks for its language before it draws anything, see `src/app/state/language.ts`. */
export async function loadMessages(language: Locale): Promise<void> {
  if (texts.peek()[language]) return;
  const loaded = await LOCALES[language].load();
  texts.value = { ...texts.peek(), [language]: loaded };
}

/** Only for a language whose texts are loaded. */
export const t = computed(() => texts.value[locale.value]!);

const allNames = signal<Partial<Record<Locale, GameNames>>>({});

/** Adds the names of some languages. The page needs those of its language before it draws anything with a name. */
export function setGameNames(names: Partial<Record<Locale, GameNames>>) {
  const added = Object.entries(names).map(([language, names]) => [language, inDirection(language as Locale, names)]);
  allNames.value = { ...allNames.peek(), ...Object.fromEntries(added) };
}

/** In a text from right to left the names are English, and each of them has to stay in one piece. */
function inDirection(language: Locale, { sets, classes }: GameNames): GameNames {
  if (LOCALES[language].dir === 'ltr') return { sets, classes };
  return {
    sets: mapValues(sets, ({ name, short }) => ({ name: isolate(name), short: isolate(short) })),
    classes: mapValues(classes, isolate),
  };
}

function mapValues<Value, Next>(values: Record<string, Value>, change: (value: Value) => Next): Record<string, Next> {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, change(value)]));
}

/** For `Intl`. */
const tag = computed(() => LOCALES[locale.value].tag);

/** A text for the middle of a sentence, as it stands alone in a list or on a button. */
export function asLabel(text: string): string {
  return text.slice(0, 1).toLocaleUpperCase(tag.value) + text.slice(1);
}

/** The other way round. Only the first letter: German has capital letters inside a sentence too. */
export function inSentence(text: string): string {
  return text.slice(0, 1).toLocaleLowerCase(tag.value) + text.slice(1);
}

/** Names or other short texts, one after another. */
export function listOf(parts: string[]): string {
  return parts.join(t.value.comma);
}

/** One sentence after another. Chinese and Japanese have no space there. */
export function sentences(...parts: string[]): string {
  return parts.reduce((text, next) => `${text}${/[。！？]$/.test(text) ? '' : ' '}${next}`);
}

/** By the alphabet of the language. */
export function compareTexts(a: string, b: string): number {
  return a.localeCompare(b, tag.value);
}

export const gameNames = computed(() => allNames.value[locale.value]!);

const formats = computed(() => {
  const language = tag.value;
  return {
    whole: new Intl.NumberFormat(language, { maximumFractionDigits: 0 }),
    tenths: new Intl.NumberFormat(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    percent: new Intl.NumberFormat(language, { style: 'percent' }),
    share: new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 }),
    tiny: new Intl.NumberFormat(language, { maximumSignificantDigits: 1 }),
    small: new Intl.NumberFormat(language, { maximumFractionDigits: 5 }),
    // A day has no time zone. In the zone of the player it could turn into the day before.
    date: new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }),
    month: new Intl.DateTimeFormat(language, { month: 'short', timeZone: 'UTC' }),
  };
});

export function formatNumber(number: number): string {
  return formats.value.whole.format(number);
}

export function formatTenths(number: number): string {
  return formats.value.tenths.format(number);
}

/** An average with one digit after the point, or with the first one that is not zero. */
export function formatAverage(number: number): string {
  return number > 0 && number < 0.095 ? formats.value.tiny.format(number) : formatTenths(number);
}

/** `percent` is a whole number, 90 for 90%. Each language has its own place for the sign. */
export function formatPercent(percent: number): string {
  return formats.value.percent.format(percent / 100);
}

/** `share` is from 0 to 1. It gets a digit after the point if it needs one: the chances of the rarest cards are below 1%. */
export function formatShare(share: number): string {
  return formats.value.share.format(share);
}

/**
 * A chance from trials, from 0 to 1. Tenths of a percent mean something only for small ones, and nothing but certainty
 * is 100%. The rarest cards of all did not come in any trial, but they can.
 */
export function formatChance(chance: number): string {
  if (chance < 0.0005) return `<${formatShare(0.001)}`;
  if (chance < 0.1) return formatShare(chance);
  return formatPercent(chance < 1 ? Math.min(Math.round(chance * 100), 99) : 100);
}

export function formatSmall(number: number): string {
  return formats.value.small.format(number);
}

/**
 * `price` is as in `Bundle.price`: in hundredths, but gold and runestones are in whole units. These two have no sign,
 * so the result is only the number.
 */
export function formatMoney(price: number, currency: string): string {
  if (currency === 'gold' || currency === 'runestones') return formatNumber(price);
  return new Intl.NumberFormat(tag.value, { style: 'currency', currency }).format(price / 100);
}

/** `day` is YYYY-MM-DD. */
export function formatDate(day: string): string {
  return formats.value.date.format(new Date(day));
}

/** Only the month, as short as it can be. `day` is YYYY-MM-DD. */
export function formatMonth(day: string): string {
  // The one point at the end of a short word. In Thai the points are part of it.
  return formats.value.month.format(new Date(day)).replace(/^([^.]+)\.$/, '$1');
}
