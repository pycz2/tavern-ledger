// The texts, numbers, dates and official names in the language of the page.

import { computed, signal } from '@preact/signals';

import { type Locale, locale } from '../app/state/preferences.ts';
import type { GameNames } from '../model/names.ts';
import { en, type Messages } from './en.ts';
import { ru } from './ru.ts';

export type { Messages };

const MESSAGES: Record<Locale, Messages> = { en, ru };

/** For `Intl`. */
const TAGS: Record<Locale, string> = { en: 'en-US', ru: 'ru-RU' };

/** Each language by its own name, so that everybody finds theirs. */
export const LANGUAGES: Record<Locale, string> = { en: 'English', ru: 'Русский' };

export const t = computed(() => MESSAGES[locale.value]);

const allNames = signal<Record<Locale, GameNames>>(null!);

/** The page calls it once, before it draws anything with a name. */
export function setGameNames(names: Record<Locale, GameNames>) {
  allNames.value = names;
}

/** A text for the middle of a sentence, as it stands alone in a list or on a button. */
export function asLabel(text: string): string {
  return text.slice(0, 1).toLocaleUpperCase(TAGS[locale.value]) + text.slice(1);
}

export const gameNames = computed(() => allNames.value[locale.value]);

const formats = computed(() => {
  const tag = TAGS[locale.value];
  return {
    whole: new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }),
    tenths: new Intl.NumberFormat(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    percent: new Intl.NumberFormat(tag, { style: 'percent' }),
    // A day has no time zone. In the zone of the player it could turn into the day before.
    date: new Intl.DateTimeFormat(tag, { dateStyle: 'long', timeZone: 'UTC' }),
    month: new Intl.DateTimeFormat(tag, { month: 'short', timeZone: 'UTC' }),
  };
});

export function formatNumber(number: number): string {
  return formats.value.whole.format(number);
}

export function formatTenths(number: number): string {
  return formats.value.tenths.format(number);
}

/** `percent` is a whole number, 90 for 90%. Each language has its own place for the sign. */
export function formatPercent(percent: number): string {
  return formats.value.percent.format(percent / 100);
}

/**
 * `price` is as in `Bundle.price`: in hundredths, but gold and runestones are in whole units. These two have no sign,
 * so the result is only the number.
 */
export function formatMoney(price: number, currency: string): string {
  if (currency === 'gold' || currency === 'runestones') return formatNumber(price);
  return new Intl.NumberFormat(TAGS[locale.value], { style: 'currency', currency }).format(price / 100);
}

/** `day` is YYYY-MM-DD. */
export function formatDate(day: string): string {
  return formats.value.date.format(new Date(day));
}

/** Only the month, as short as it can be. `day` is YYYY-MM-DD. */
export function formatMonth(day: string): string {
  return formats.value.month.format(new Date(day)).replace('.', '');
}
