// The texts of the page and the way it writes numbers.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { locale, preferredLocale } from '../src/app/state/preferences.ts';
import { en } from '../src/i18n/en.ts';
import {
  formatDate, formatMoney, formatNumber, formatPercent, formatTenths, gameNames, setGameNames, t,
} from '../src/i18n/index.ts';
import { ru } from '../src/i18n/ru.ts';
import enNames from '../data/names/en.json' with { type: 'json' };
import ruNames from '../data/names/ru.json' with { type: 'json' };

/** `Intl` puts spaces into numbers that do not break a line. */
const plain = (text: string) => text.replaceAll(/\s/g, ' ');

/** Every text by its place. A text with a number is asked for several numbers. */
function textsOf(messages: object, place = ''): Map<string, string[]> {
  return new Map(Object.entries(messages).flatMap(([key, value]): [string, string[]][] => {
    const here = `${place}${key}`;
    if (typeof value === 'function') {
      return [[`${here}()`, [1, 2, 5, 21].map((number) => value(...new Array(value.length).fill(number)))]];
    }
    return typeof value === 'object' ? [...textsOf(value, `${here}.`)] : [[here, [value]]];
  }));
}

beforeEach(() => {
  locale.value = 'en';
});

test('messages_match', () => {
  const [english, russian] = [en, ru].map((messages) => textsOf(messages));
  assert.deepEqual([...russian.keys()].sort(), [...english.keys()].sort());
  for (const [place, texts] of [...english, ...russian]) {
    for (const text of texts) assert.ok(typeof text === 'string' && text.trim() !== '', place);
  }
  // The Russian file has no English text that somebody forgot. Only the name of the site is the same.
  const latin = [...russian].filter(([, texts]) => texts.some((text) => !/[а-я]/i.test(text))).map(([place]) => place);
  assert.deepEqual(latin, ['name']);
});

test('texts_follow_the_language', () => {
  assert.equal(t.value, en);
  assert.equal(t.value.packs(1), '1 pack');
  assert.equal(t.value.packs(10_860), '10,860 packs');
  locale.value = 'ru';
  assert.equal(t.value, ru);
});

test('russian_plurals', () => {
  assert.deepEqual([1, 2, 5, 21, 112].map(ru.packs), ['1 пак', '2 пака', '5 паков', '21 пак', '112 паков']);
});

test('money_by_locale', () => {
  assert.equal(formatMoney(1_283_614, 'USD'), '$12,836.14');
  assert.equal(formatMoney(89_100, 'gold'), '89,100');
  locale.value = 'ru';
  assert.equal(plain(formatMoney(1_283_614, 'USD')), '12 836,14 $');
  assert.equal(plain(formatMoney(89_100, 'gold')), '89 100');
  assert.equal(plain(formatMoney(1500, 'runestones')), '1 500');
});

test('numbers_and_dates_by_locale', () => {
  assert.deepEqual([formatNumber(10_860), formatTenths(1291.55), formatTenths(3)], ['10,860', '1,291.6', '3.0']);
  assert.equal(formatPercent(90), '90%');
  // The day stays the same in every time zone.
  assert.equal(formatDate('2017-08-10'), 'August 10, 2017');
  locale.value = 'ru';
  assert.deepEqual([formatNumber(10_860), formatTenths(1291.55)].map(plain), ['10 860', '1 291,6']);
  assert.equal(plain(formatPercent(90)), '90 %');
  assert.equal(plain(formatDate('2017-08-10')), '10 августа 2017 г.');
});

test('game_names_follow_the_language', () => {
  setGameNames({ en: enNames, ru: ruNames });
  assert.equal(gameNames.value.sets.ICECROWN.name, 'Knights of the Frozen Throne');
  locale.value = 'ru';
  assert.equal(gameNames.value.sets.ICECROWN.short, ruNames.sets.ICECROWN.short);
});

test('language_of_the_browser', () => {
  assert.equal(preferredLocale(['ru-RU', 'en-US']), 'ru');
  assert.equal(preferredLocale(['de-DE', 'RU', 'en']), 'ru');
  assert.equal(preferredLocale(['en-GB', 'ru']), 'en');
  assert.equal(preferredLocale(['de', 'fr']), 'en');
  assert.equal(preferredLocale([]), 'en');
});
