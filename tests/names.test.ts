// The names that the game itself uses, in `data/names/`. Needs no network and no `.cache/`.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LANGUAGES } from '../src/i18n/locales.ts';
import type { CardCodes, CardNames, GameNames } from '../src/model/names.ts';
import type { RawCard } from '../tools/data/fetch.ts';
import { loadData } from '../tools/data/load.ts';
import { cardCodes, cardNames, cleanName, gameNames, textIds } from '../tools/data/names.ts';

const dir = fileURLToPath(new URL('../data/', import.meta.url));
const data = loadData(dir);
const GAME_LANGUAGES = Object.entries(LANGUAGES).filter(([, { game }]) => game !== null).map(([code]) => code);

function read<T>(name: string): T {
  return JSON.parse(readFileSync(`${dir}names/${name}.json`, 'utf8'));
}

test('every_set_has_a_name', () => {
  for (const language of GAME_LANGUAGES) {
    const { sets } = read<GameNames>(language);
    for (const { id } of data.sets) {
      assert.ok(sets[id]?.name.trim(), `${language} ${id} name`);
      assert.ok(sets[id]?.short.trim(), `${language} ${id} short`);
    }
  }
});

test('every_class_has_a_name', () => {
  for (const language of GAME_LANGUAGES) {
    const { classes } = read<GameNames>(language);
    for (const id of new Set(data.cards.flatMap((card) => card.classes))) {
      assert.ok(classes[id]?.trim(), `${language} ${id}`);
    }
  }
});

test('known_names', () => {
  const [en, ru] = [read<GameNames>('en'), read<GameNames>('ru')];
  assert.equal(en.sets.ICECROWN.name, 'Knights of the Frozen Throne');
  assert.equal(ru.sets.ICECROWN.name, 'Рыцари Ледяного Трона');
  assert.equal(en.sets.BE.name, 'Reign of the Black Empire');
  assert.equal(ru.sets.BE.name, 'Власть Темной Империи');
  assert.equal(en.classes.MAGE, 'Mage');
  assert.equal(ru.classes.MAGE, 'Маг');
  assert.equal(read<GameNames>('de').classes.MAGE, 'Magier');
  assert.equal(read<GameNames>('zh-CN').classes.MAGE, '法师');
  assert.equal(read<GameNames>('zh-TW').classes.MAGE, '法師');
});

test('every_card_has_a_name', () => {
  for (const language of GAME_LANGUAGES) {
    const names = read<CardNames>(`cards-${language}`);
    const missing = data.cards.filter((card) => !names[card.id]?.trim()).map((card) => card.id);
    assert.deepEqual(missing, [], language);
    assert.equal(Object.keys(names).length, new Set(data.cards.map((card) => card.id)).size, language);
  }
});

test('every_card_has_a_code', () => {
  const codes = read<CardCodes>('codes');
  assert.deepEqual(data.cards.filter(({ id }) => !/^\w+$/.test(codes[id] ?? '')).map(({ id }) => id), []);
  assert.equal(codes[1656], 'EX1_002');
});

test('the_newest_code_of_a_card_is_right', () => {
  const card = (id: number | null, code: string): RawCard => ({ id, code, name: '', classes: ['MAGE'], mini: false });
  assert.deepEqual(textIds([1, 2, 3], [[card(1, 'A_1'), card(2, 'A_2'), card(null, 'A_3')], [card(1, 'B_1')]]), { 1: 'B_1', 2: 'A_2' });
});

test('names_have_no_markup', () => {
  for (const language of GAME_LANGUAGES) {
    const { sets, classes } = read<GameNames>(language);
    const all = [
      ...Object.values(sets).flatMap(({ name, short }) => [name, short]),
      ...Object.values(classes),
      ...Object.values(read<CardNames>(`cards-${language}`)),
    ];
    for (const name of all) assert.doesNotMatch(name, /<|\n|\\n|\[x\]| {2}/, `${language}: ${JSON.stringify(name)}`);
  }
});

test('markup_is_removed', () => {
  assert.equal(cleanName('[x]<b>Frozen</b> \nThrone\\nAgain '), 'Frozen Throne Again');
});

test('a_set_without_a_short_name_uses_the_full_one', () => {
  const strings = { GLOBAL_CARD_SET_GVG: 'Goblins vs Gnomes', GLOBAL_CLASS_MAGE: 'Mage' };
  assert.deepEqual(gameNames(strings, ['GVG'], ['MAGE']), {
    sets: { GVG: { name: 'Goblins vs Gnomes', short: 'Goblins vs Gnomes' } },
    classes: { MAGE: 'Mage' },
  });
  assert.throws(() => gameNames(strings, ['NEW_SET'], []), /NEW_SET/);
  assert.throws(() => gameNames(strings, [], ['MONK']), /MONK/);
});

test('a_new_set_takes_the_code_of_its_cards', () => {
  const card = (code: string): RawCard => ({ id: 1, code, name: '', set: 'BIG_CITY', classes: ['MAGE'], mini: false });
  const codes = cardCodes([card('CORE_BC_001'), card('BC_001'), card('BC_002t')]);
  assert.deepEqual(codes, { BIG_CITY: 'BC' });
  const strings = { GLOBAL_CARD_SET_BC: 'The Big City', GLOBAL_CARD_SET_BC_SHORT: 'City' };
  assert.deepEqual(gameNames(strings, ['BIG_CITY'], [], codes).sets, { BIG_CITY: { name: 'The Big City', short: 'City' } });
});

test('names_fall_back_to_english', async () => {
  const used: string[] = [];
  const onUse = (id: string) => used.push(id);
  const english = { GLOBAL_CARD_SET_GVG: 'Goblins vs Gnomes', GLOBAL_CLASS_MAGE: 'Mage', GLOBAL_CLASS_ROGUE: '<b>Rogue</b>' };
  assert.deepEqual(gameNames({ GLOBAL_CLASS_MAGE: 'Magier' }, ['GVG'], ['MAGE', 'ROGUE'], {}, { english, onUse }), {
    sets: { GVG: { name: 'Goblins vs Gnomes', short: 'Goblins vs Gnomes' } },
    classes: { MAGE: 'Magier', ROGUE: 'Rogue' },
  });
  assert.throws(() => gameNames({}, ['NEW_SET'], [], {}, { english, onUse }), /NEW_SET/);

  const cards: RawCard[] = [1, 2].map((id) => ({ id, code: `X_${id}`, name: '', classes: ['MAGE'], mini: false }));
  const load = async () => new Map([[1, 'Eins']]);
  assert.deepEqual(await cardNames('deDE', [1, 2], [100], [cards], load, { english: { 1: 'One', 2: 'Two' }, onUse }),
    { 1: 'Eins', 2: 'Two' });
  await assert.rejects(cardNames('deDE', [1, 2], [100], [cards], load, { english: { 1: 'One' }, onUse }), /deDE.* 2/);
  assert.deepEqual(used, ['GVG', 'ROGUE', '2']);
});

test('a_card_that_left_gets_its_name_from_its_last_build', async () => {
  const raw = (id: number): RawCard => ({ id, code: `X_${id}`, name: '', classes: ['MAGE'], mini: false });
  const history = [[raw(1), raw(2), raw(3)], [raw(1), raw(2)], [raw(1)]];
  const asked: number[] = [];
  const load = async (_locale: string, build: number) => {
    asked.push(build);
    const ids = history[[100, 200, 300].indexOf(build)].map((card) => card.id!);
    return new Map(ids.map((id) => [id, `${id} at ${build}`]));
  };
  assert.deepEqual(await cardNames('ruRU', [3, 1, 2, 1], [100, 200, 300], history, load),
    { 1: '1 at 300', 2: '2 at 200', 3: '3 at 100' });
  assert.deepEqual(asked, [300, 200, 100]);
});
