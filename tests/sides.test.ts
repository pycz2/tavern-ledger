// The columns of the answer.

import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { SideState } from '../src/app/calc/calculation.ts';
import { sidesOf } from '../src/app/sides.ts';
import { defaultSettings } from '../src/app/state/link.ts';
import { calculatedSettings, calculation } from '../src/app/state/settings.ts';
import { loadData } from '../tools/data/load.ts';
import { loadLanguages } from './languages.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const then: SideState = { kind: 'missing-packs' };
const now: SideState = { kind: 'missing-packs' };

before(loadLanguages);

function columns(version: string, same: boolean) {
  calculatedSettings.value = { ...defaultSettings(data), version };
  calculation.value = { status: 'done', emptyGoal: false, same, then, now: same ? then : now };
  return sidesOf(data).map(({ which, state }) => [which, state === now ? 'now' : 'then']);
}

test('today_has_the_prices_of_today', () => {
  const newest = data.versions.at(-1)!.id;
  // A price can change after the last version.
  assert.deepEqual(columns(newest, false), [['now', 'now']]);
  assert.deepEqual(columns(newest, true), [['now', 'then']]);
});

test('older_versions_have_two_columns_if_something_changed', () => {
  assert.deepEqual(columns('2017-08-10', false), [['then', 'then'], ['now', 'now']]);
  assert.deepEqual(columns('2017-08-10', true), [['both', 'then']]);
});
