// What the forms on the left page offer.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { packLabel, packTypeSince } from '../src/app/packLabels.ts';
import { setGroups } from '../src/app/setGroups.ts';
import { en } from '../src/i18n/en.ts';
import { ru } from '../src/i18n/ru.ts';
import { availabilityAt } from '../src/model/availability.ts';
import { packTypesOf } from '../src/model/data.ts';
import { loadData } from '../tools/data/load.ts';
import enNames from '../data/names/en.json' with { type: 'json' };
import ruNames from '../data/names/ru.json' with { type: 'json' };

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

test('packs_have_different_labels', () => {
  for (const [names, t] of [[enNames, en], [ruNames, ru]] as const) {
    const labels = data.packs.map((pack) => packLabel(pack, names, t));
    assert.ok(labels.every((label) => label !== '' && !label.includes('undefined')));
    assert.equal(new Set(labels).size, labels.length);
  }
  const labelOf = (id: string) => packLabel(data.packs.find((pack) => pack.id === id)!, enNames, en);
  assert.equal(labelOf('icecrown'), 'Knights of the Frozen Throne');
  assert.equal(labelOf('golden-be'), 'Golden packs: Reign of the Black Empire');
  assert.equal(labelOf('class-mage'), 'Packs of one class: Mage');
  assert.equal(labelOf('year-of-the-dragon'), 'Year packs: Rise of Shadows, Uldum, Dragons');
  assert.equal(labelOf('catch-up-space'), 'Catch-Up packs: The Great Dark Beyond');
  assert.equal(labelOf('golden-wild'), 'Golden Wild packs');
});
