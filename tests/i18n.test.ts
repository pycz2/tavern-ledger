// The texts of the page in every language, and the way it writes numbers. A new language needs no change here, see
// docs/translations.md.

import assert from 'node:assert/strict';
import { before, beforeEach, mock, test } from 'node:test';

import { locale, preferredLocale } from '../src/app/state/preferences.ts';
import { en } from '../src/i18n/en.ts';
import {
  asLabel, formatAverage, formatChance, formatDate, formatMoney, formatMonth, formatNumber, formatPercent, formatTenths, gameNames, inSentence, isolate,
  plural, t,
} from '../src/i18n/index.ts';
import { LANGUAGES, type LanguageCode, LOCALE_CODES, LOCALES } from '../src/i18n/locales.ts';
import { pseudoMessages } from '../src/i18n/pseudo.ts';
import { ru } from '../src/i18n/ru.ts';
import { withoutIsolates } from '../src/i18n/words.ts';
import { loadLanguages, namesOf } from './languages.ts';

/** `Intl` puts spaces into numbers that do not break a line. */
const plain = (text: string) => text.replaceAll(/\s/g, ' ');

type Text = string | ((...values: unknown[]) => string);

/** Every text by its place. The place of a function ends with `()`. */
function textsOf(messages: object, place = ''): Map<string, Text> {
  return new Map(Object.entries(messages).flatMap(([key, value]): [string, Text][] => {
    const here = `${place}${key}`;
    if (typeof value === 'function') return [[`${here}()`, value]];
    return typeof value === 'object' ? [...textsOf(value, `${here}.`)] : [[here, value]];
  }));
}

/** Values that no text has by itself. In a text a number can have spaces, points or commas. */
const NUMBERS = [7919, 6841, 5479, 4327];
const WORDS = ['Qxa', 'Qxe', 'Qxi', 'Qxo'];
const digitsOf = (text: string) => text.replaceAll(/[\s.,'’]/g, '');

const say = (text: Text, values: unknown[]) => (typeof text === 'string' ? text : text(...values));

/** With words in the place of all values. For a number that is no text at all, so there the numbers are used. */
function sample(text: Text): string {
  return say(text, wantsNumbers(text) ? NUMBERS : WORDS);
}

/** Whether the English text counts something. Then it writes the number by the rules of the language. */
function wantsNumbers(text: Text): boolean {
  return typeof text === 'function' && [...NUMBERS.keys()].some((i) => {
    const values = (number: number) => NUMBERS.map((usual, k) => (k === i ? number : usual));
    const [one, many] = [1, NUMBERS[i]].map((number) => text(...values(number)).replaceAll(/[\d,]/g, ''));
    return one !== many;
  });
}

/** What a text needs so that nobody takes it for a forgotten English one. */
const SCRIPTS: Record<string, RegExp> = {
  Cyrl: /\p{Script=Cyrillic}/u, Arab: /\p{Script=Arabic}/u, Deva: /\p{Script=Devanagari}/u, Beng: /\p{Script=Bengali}/u,
  Thai: /\p{Script=Thai}/u, Kore: /\p{Script=Hangul}/u, Hans: /\p{Script=Han}/u, Hant: /\p{Script=Han}/u,
  Jpan: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
};

/** Small English words that no other language of the site with Latin letters has. */
const ENGLISH_WORDS = /\b(the|of|and|with|you|your|this|these|which|are|does|from)\b/i;

/** Everything that is wrong with the texts of a language. */
function flawsOf(messages: object, { tag, dir }: { tag: string; dir: string }): string[] {
  const english = textsOf(en);
  const texts = textsOf(messages);
  const flaws = [
    ...[...english.keys()].filter((place) => !texts.has(place)).map((place) => `${place} is missing`),
    ...[...texts.keys()].filter((place) => !english.has(place)).map((place) => `${place} is unknown`),
  ];
  const script = SCRIPTS[new Intl.Locale(tag).maximize().script!];
  // A language can need another form for each of these.
  const counts = [...Array.from({ length: 201 }, (_, i) => i), 1000, 1001, 1002, 1005, 10_000, 100_000];

  for (const [place, original] of english) {
    const text = texts.get(place);
    if (text === undefined) continue;
    const flaw = (what: string) => flaws.push(`${place} ${what}: ${JSON.stringify(withoutIsolates(sample(text)))}`);
    const [said, inEnglish] = [text, original].map(sample);
    if (typeof said !== 'string' || said.trim() === '') {
      flaw('is empty');
      continue;
    }
    if (place !== 'name' && /[a-z]/i.test(inEnglish)) {
      const words = inEnglish.replaceAll(/Hearthstone|Tavern Ledger|Blizzard Entertainment|[Mm]ini-sets?|Q\w+/g, '').match(/\p{L}+/gu) ?? [];
      // One word can be the same in two languages that share their letters.
      const isLeftover = script ? !script.test(said) : ENGLISH_WORDS.test(said) || (said === inEnglish && words.length > 1);
      if (isLeftover) flaw('is still English');
    }
    if (/\p{Nd}/u.test(said.replaceAll(/[0-9]/g, ''))) flaw('has other digits than 0 to 9');
    if (typeof text === 'string' || typeof original === 'string') continue;

    // The values that the English text shows are in every other one too.
    for (const values of [NUMBERS, WORDS]) {
      const isThere = (text: Text, value: unknown) => digitsOf(say(text, values)).includes(String(value));
      for (const value of values) if (isThere(original, value) && !isThere(text, value)) flaw(`does not show the value ${value}`);
    }
    const isCount = wantsNumbers(original);
    if (!isCount && dir === 'rtl') {
      for (const word of WORDS) if (said.split(isolate(word)).join('').includes(word)) flaw(`needs isolate() around ${word}`);
    }
    // `plural` complains about a form that is missing.
    const complaints = mock.method(console, 'error', () => {});
    const languages = new Set<string>();
    const { select } = Intl.PluralRules.prototype;
    const rules = mock.method(Intl.PluralRules.prototype, 'select', function (this: Intl.PluralRules, number: number) {
      languages.add(new Intl.Locale(this.resolvedOptions().locale).language);
      return select.call(this, number);
    });
    if (isCount) for (const number of counts) text(...NUMBERS.map(() => number));
    const forms = new Set(complaints.mock.calls.map(({ arguments: [text] }) => /form "\w+"/.exec(text)?.[0]));
    complaints.mock.restore();
    rules.mock.restore();
    for (const form of forms) flaw(`has no ${form}`);
    // Somebody copied the English text with its tag.
    for (const language of languages) {
      if (language !== new Intl.Locale(tag).language) flaw(`counts by the rules of ${language}`);
    }
  }
  return flaws;
}

before(loadLanguages);

beforeEach(() => {
  locale.value = 'en';
});

for (const code of LOCALE_CODES) {
  test(`messages_match, ${code}`, async () => {
    const flaws = flawsOf(await LOCALES[code].load(), LOCALES[code]);
    // English is no translation of itself.
    assert.deepEqual(code === 'en' ? flaws.filter((flaw) => !flaw.includes('is still English')) : flaws, []);
  });
}

test('flaws_of_a_translation_are_found', () => {
  const russian = LANGUAGES.ru;
  const has = (flaws: string[], flaw: RegExp) => assert.ok(flaws.some((found) => flaw.test(found)), `${flaw}: ${flaws.join('\n')}`);
  const { retry, ...rest } = ru;
  has(flawsOf(rest, russian), /^retry is missing/);
  has(flawsOf({ ...ru, more: 'ещё' }, russian), /^more is unknown/);
  has(flawsOf({ ...ru, packs: 'паки' }, russian), /^packs\(\) is missing/);
  has(flawsOf({ ...ru, retry: ' ' }, russian), /^retry is empty/);
  has(flawsOf({ ...ru, retry: en.retry }, russian), /^retry is still English/);
  has(flawsOf({ ...ru, dust: en.dust }, LANGUAGES.de), /^dust is still English/);
  has(flawsOf({ ...ru, enough: () => 'хватит' }, russian), /^enough\(\) does not show the value Qxa/);
  has(flawsOf({ ...ru, chart: { ...ru.chart, withinBoth: (packs: string, then: string) => `${packs}, ${then}` } }, russian),
    /^chart.withinBoth\(\) does not show the value Qxi/);
  has(flawsOf({ ...ru, packs: (number: number) => plural('ru-RU', number, { one: '# пак', many: '# паков' }) }, russian),
    /^packs\(\) has no form "few"/);
  has(flawsOf({ ...ru, packs: (number: number) => plural('en-US', number, { one: '# пак', other: '# паков' }) }, russian),
    /^packs\(\) counts by the rules of en/);
  has(flawsOf({ ...ru, retry: '٣ раза' }, russian), /^retry has other digits/);
  // The Arabic letters of the invented language are fine, and its values are isolated.
  const arabic = pseudoMessages(en, 'rtl');
  assert.deepEqual(flawsOf(arabic, LANGUAGES.ar).filter((flaw) => !/counts by the rules of en/.test(flaw)), []);
  has(flawsOf({ ...arabic, enough: (percent: string) => `ا ${percent}` }, LANGUAGES.ar), /^enough\(\) needs isolate/);
});

test('plural_forms', () => {
  const forms = { one: '# пак', few: '# пака', many: '# паков' };
  assert.deepEqual([1, 2, 5, 21].map((number) => plural('ru-RU', number, forms)), ['1 пак', '2 пака', '5 паков', '21 пак']);
  // A form without the number, as Arabic has it for one and two.
  assert.equal(plural('ar', 2, { two: 'حزمتان', other: '#' }), 'حزمتان');
  assert.equal(plural('de-DE', 10_860, { one: '#', other: '# Packs' }), '10.860 Packs');
  const complaints = mock.method(console, 'error', () => {});
  assert.equal(plural('ru-RU', 2, { one: 'пак', many: 'паков' }), 'паков');
  assert.equal(complaints.mock.callCount(), 1);
  complaints.mock.restore();
});

test('isolated_once', () => {
  assert.equal(isolate('Naxx'), '\u2068Naxx\u2069');
  assert.equal(isolate(isolate('Naxx')), isolate('Naxx'));
  assert.equal(withoutIsolates(`${isolate(2016)}.`), '2016.');
});

test('the_first_letter_changes', () => {
  assert.equal(asLabel('golden Standard packs'), 'Golden Standard packs');
  assert.equal(inSentence('Alle Klassen und Sets'), 'alle Klassen und Sets');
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
  assert.deepEqual([0, 0.0213, 0.094, 0.096, 4.96].map(formatAverage), ['0.0', '0.02', '0.09', '0.1', '5.0']);
  // Only certainty is 100%.
  assert.deepEqual([0, 0.0044, 0.126, 0.9996, 1].map(formatChance), ['<0.1%', '0.4%', '13%', '99%', '100%']);
  assert.equal(formatPercent(90), '90%');
  // The day stays the same in every time zone.
  assert.equal(formatDate('2017-08-10'), 'August 10, 2017');
  locale.value = 'ru';
  assert.deepEqual([formatNumber(10_860), formatTenths(1291.55)].map(plain), ['10 860', '1 291,6']);
  assert.equal(plain(formatPercent(90)), '90 %');
  assert.equal(plain(formatDate('2017-08-10')), '10 августа 2017 г.');
});

test('game_names_follow_the_language', () => {
  assert.equal(gameNames.value.sets.ICECROWN.name, 'Knights of the Frozen Throne');
  locale.value = 'ru';
  assert.equal(gameNames.value.sets.ICECROWN.short, namesOf('ru').sets.ICECROWN.short);
});

test('every_language_writes_numbers_that_the_game_has', () => {
  const { en: usual } = LOCALES;
  for (const [code, language] of Object.entries(LANGUAGES)) {
    // Also for the languages without texts: the format only needs the tag.
    LOCALES.en = { ...language, load: usual.load };
    locale.value = 'ru';
    locale.value = 'en';
    const date = formatDate('2017-08-10');
    assert.match(date, /2017/, code);
    assert.match(date, /10/, code);
    for (const text of [date, formatMonth('2017-08-10'), formatNumber(12_345), formatTenths(1.5), formatPercent(90), formatMoney(1999, 'USD')]) {
      assert.doesNotMatch(text.replaceAll(/[0-9]/g, ''), /\p{Nd}/u, `${code}: ${text}`);
    }
    assert.equal(digitsOf(formatNumber(12_345)), '12345', code);
    assert.doesNotMatch(formatMonth('2017-08-10'), /^[^.]*\.$/, code);
  }
  LOCALES.en = usual;
});

test('language_of_the_browser', () => {
  assert.equal(preferredLocale(['ru-RU', 'en-US']), 'ru');
  assert.equal(preferredLocale(['sv-SE', 'RU', 'en']), 'ru');
  assert.equal(preferredLocale(['en-GB', 'ru']), 'en');
  assert.equal(preferredLocale(['sv', 'nl']), 'en');
  assert.equal(preferredLocale([]), 'en');

  const all = Object.keys(LANGUAGES) as LanguageCode[];
  const known: Record<string, LanguageCode> = {
    'pt-PT': 'pt-BR', pt: 'pt-BR', 'pt-BR': 'pt-BR',
    es: 'es-ES', 'es-ES': 'es-ES', 'es-AR': 'es-MX', 'es-MX': 'es-MX', 'es-419': 'es-MX', 'es-US': 'es-MX',
    'zh-Hant': 'zh-TW', 'zh-HK': 'zh-TW', 'zh-TW': 'zh-TW', 'zh-Hant-HK': 'zh-TW', 'zh-MO': 'zh-TW',
    zh: 'zh-CN', 'zh-CN': 'zh-CN', 'zh-SG': 'zh-CN', 'zh-Hans': 'zh-CN', 'zh-Hans-HK': 'zh-CN',
    in: 'id', 'in-ID': 'id', id: 'id', 'de-AT': 'de', 'ar-EG': 'ar', 'ur-IN': 'ur', 'ja-JP': 'ja',
  };
  for (const [tag, code] of Object.entries(known)) assert.equal(preferredLocale([tag], all), code, tag);
  assert.equal(preferredLocale(['sv-SE', 'ko-KR', 'en'], all), 'ko');
});
