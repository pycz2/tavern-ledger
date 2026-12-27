// What the timeline says about each version of the game.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { timelineItems } from '../src/app/timelineItems.ts';
import { en } from '../src/i18n/en.ts';
import { LOCALE_CODES, LOCALES } from '../src/i18n/locales.ts';
import { ru } from '../src/i18n/ru.ts';
import { loadData } from '../tools/data/load.ts';
import { namesOf } from './languages.ts';
import enNames from '../data/names/en.json' with { type: 'json' };
import ruNames from '../data/names/ru.json' with { type: 'json' };

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const english = timelineItems(data, enNames, en);
const russian = timelineItems(data, ruNames, ru);

const itemOf = (years: typeof english, id: string) => years.flatMap(({ items }) => items).find((item) => item.id === id)!;

test('every_version_has_a_title', async () => {
  for (const code of LOCALE_CODES) {
    const years = timelineItems(data, namesOf(code), await LOCALES[code].load());
    const items = years.flatMap(({ items }) => items);
    assert.deepEqual(items.map(({ id }) => id), data.versions.map(({ id }) => id));
    for (const { id, title } of items) assert.match(title, /^《?[\p{Lu}\p{Lo}\d]/u, `${code}, ${id}`);
    assert.deepEqual(years.map(({ year }) => year), Array.from({ length: years.length }, (_, i) => 2014 + i));
    for (const { year, items } of years) assert.ok(items.every(({ date }) => date.startsWith(`${year}-`)));
  }
});

test('titles', () => {
  const told = (id: string) => {
    const { title, detail, hasSet } = itemOf(russian, id);
    return [title, detail, hasSet];
  };
  assert.deepEqual(told('2017-08-10'), ['Ледяной Трон', 'новые правила', true]);
  assert.deepEqual(told('2020-03-26'), ['Новые правила', 'изменения: Классический набор, Зал славы', false]);
  assert.deepEqual(told('2023-09-19'), ['Мини-набор: Титаны', '', false]);
  assert.deepEqual(told('2022-06-01'), ['Мини-набор: Затонувший город', 'новые правила', false]);
  // The set with packs of its own comes first.
  assert.deepEqual(told('2021-03-30'),
    ['Степи', 'Старые карты, ротация, изменения: Классический набор, Ведьмин лес, Зал славы', true]);
  assert.deepEqual(told('2014-07-22'), ['Наксрамас', '', true]);
  assert.deepEqual(told('2020-04-07'), ['Запределье', 'Иллидари-посвященный, ротация', true]);
  // Only old sets have got other cards.
  assert.deepEqual(told('2018-11-05'), ['Изменения: Классический набор', '', false]);
  assert.equal(itemOf(english, '2023-09-19').title, 'Mini-set: Titans');
  assert.equal(itemOf(english, '2023-03-14').title, 'New rules');
});
