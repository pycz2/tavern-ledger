// What the forms on the left page offer.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { packName, packTypeSince } from '../src/app/packName.ts';
import { setGroups } from '../src/app/setGroups.ts';
import { en } from '../src/i18n/en.ts';
import { LOCALE_CODES, LOCALES } from '../src/i18n/locales.ts';
import { availabilityAt } from '../src/model/availability.ts';
import { packTypesOf } from '../src/model/data.ts';
import { loadData } from '../tools/data/load.ts';
import { namesOf } from './languages.ts';
import enNames from '../data/names/en.json' with { type: 'json' };

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));

test('set_groups', () => {
  const groups = setGroups(availabilityAt(data, data.versions.at(-1)!.id).sets);
  const years = groups.map(({ year }) => year);
  assert.deepEqual(years, Array.from({ length: 13 }, (_, i) => 2026 - i));
  const idsOf = (year: number) => groups.find((group) => group.year === year)!.sets.map(({ id }) => id);
  assert.deepEqual(idsOf(2017), ['UNGORO', 'ICECROWN', 'LOOTAPALOOZA']);
  assert.deepEqual(idsOf(2014), ['EXPERT1', 'NAXX', 'GVG']);
});

test('first_day_of_every_pack_type', () => {
  const first = Object.fromEntries(packTypesOf(data).map((type) => [type, packTypeSince(data, type)]));
  assert.deepEqual(first, {
    expansion: '2014-03-11',
    standard: '2021-06-03',
    wild: '2021-06-03',
    class: '2020-09-15',
    year: '2020-06-17',
    // They were gifts from 2017 on, but nobody could buy one.
    golden: '2022-09-27',
    'golden-standard': '2022-10-02',
    'golden-wild': '2024-03-01',
    signature: '2022-12-06',
    'catch-up': '2023-11-14',
  });
  // The same day for the forms and for the calculation.
  for (const { id, date } of data.versions) {
    const { packTypes } = availabilityAt(data, id);
    assert.deepEqual(packTypes, packTypesOf(data).filter((type) => first[type] <= date), id);
  }
});

test('packs_have_different_names', async () => {
  for (const code of LOCALE_CODES) {
    const [names, t] = [namesOf(code), await LOCALES[code].load()];
    const packNames = data.packs.map((pack) => packName(pack, names, t));
    assert.ok(packNames.every((name) => name && !name.includes('undefined')));
    assert.equal(new Set(packNames).size, packNames.length);
  }
  const nameOf = (id: string) => packName(data.packs.find((pack) => pack.id === id)!, enNames, en);
  assert.equal(nameOf('icecrown'), 'Knights of the Frozen Throne');
  assert.equal(nameOf('golden-be'), 'Reign of the Black Empire, golden');
  assert.equal(nameOf('class-mage'), 'Class pack: Mage');
  assert.equal(nameOf('year-of-the-dragon'), 'Year of the Dragon');
  assert.equal(nameOf('catch-up-space'), 'Catch-Up pack: The Great Dark Beyond');
  assert.equal(nameOf('golden-wild'), 'Golden Wild pack');
});
