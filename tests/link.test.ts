import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { DEFAULT_CONFIDENCE, defaultSettings, fromLink, isPlace, toLink } from '../src/app/state/link.ts';
import { MOST_EXTRA_PACKS, playset, type Settings } from '../src/model/buildRequest.ts';
import type { PackType, Rarity } from '../src/model/types.ts';
import { loadData } from '../tools/data/load.ts';

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const usual = defaultSettings(data);

const RARITIES: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
const CLASSES = [
  'DEATHKNIGHT', 'DEMONHUNTER', 'DRUID', 'HUNTER', 'MAGE', 'NEUTRAL', 'PALADIN', 'PRIEST', 'ROGUE', 'SHAMAN', 'WARLOCK',
  'WARRIOR',
];
const PACK_TYPES: PackType[] = [
  'expansion', 'standard', 'wild', 'class', 'year', 'golden', 'golden-standard', 'golden-wild', 'signature', 'catch-up',
];

/** Numbers from 0 to 1 that are the same in each run. */
function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 8) / 2 ** 24;
  };
}

/** Any settings that the forms of the site can make. The lists are in the order of the data. */
function randomSettings(random: () => number): Settings {
  const oneOf = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const someOf = <T>(items: readonly T[]): T[] => {
    const share = random();
    return items.filter(() => random() < share);
  };
  const isOn = () => random() < 0.5;
  const mainPack = oneOf(PACK_TYPES);
  return {
    version: oneOf(data.versions).id,
    goal: {
      sets: oneOf(['all', 'standard', someOf(data.sets).map(({ id }) => id)]),
      rarities: someOf(RARITIES),
      classes: oneOf(['all', someOf(CLASSES)]),
      quality: oneOf(['any', 'golden', 'signature']),
      percent: 1 + Math.floor(random() * 100),
      cards: isOn() ? {} : Object.fromEntries(someOf(data.cards.slice(0, 200)).map((card) => [card.id, Math.floor(random() * (playset(card) + 1))])),
    },
    mainPack,
    packClass: mainPack === 'class' ? oneOf([null, ...CLASSES.filter((name) => name !== 'NEUTRAL')]) : null,
    extraPacks: isOn() ? [] : someOf(data.packs).map(({ id }) => ({ id, count: 1 + Math.floor(random() * MOST_EXTRA_PACKS) })),
    dust: oneOf(['off', 'extras', 'extras-and-premium', 'outside-goal']),
    buyAdventures: isOn(),
    buyMiniSets: isOn(),
    countCore: isOn(),
    collection: null,
    currencies: someOf(['gold', 'USD', 'EUR', 'GBP', 'runestones']),
  };
}

/** What a link changes in the usual settings. */
function read(hash: string) {
  const { settings: { goal, ...others }, confidence, ignored } = fromLink(data, hash);
  const { goal: usualGoal, ...usualOthers } = usual;
  const changes = (values: object, usual: object) => Object.fromEntries(Object.entries(values)
    .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(usual[key as keyof typeof usual])));
  return { ...changes(goal, usualGoal), ...changes(others, usualOthers), confidence, ignored };
}

test('default_settings', () => {
  assert.deepEqual(usual, {
    version: data.versions.at(-1)!.id,
    goal: { sets: 'all', rarities: RARITIES, classes: 'all', quality: 'any', percent: 100, cards: {} },
    mainPack: 'expansion', packClass: null, extraPacks: [], dust: 'extras', buyAdventures: true, buyMiniSets: true,
    countCore: false, collection: null, currencies: ['gold', 'USD', 'runestones'],
  });
  assert.equal(DEFAULT_CONFIDENCE, 90);
});

test('defaults_give_an_empty_link', () => {
  assert.equal(toLink(data, usual, DEFAULT_CONFIDENCE), '');
  for (const hash of ['', '#']) assert.deepEqual(fromLink(data, hash), { settings: usual, confidence: 90, ignored: [] });
});

test('link_has_the_documented_form', () => {
  const settings: Settings = {
    version: '2017-08-10',
    goal: { sets: ['UNGORO', 'ICECROWN'], rarities: ['common', 'epic'], classes: ['MAGE'], quality: 'golden', percent: 80, cards: { 138: 0, 1014: 2, 140: 2, 559: 1, 61: -1 } },
    mainPack: 'class', packClass: 'MAGE', extraPacks: [{ id: 'be', count: 10 }, { id: 'wild', count: 5 }],
    dust: 'off', buyAdventures: false, buyMiniSets: false, countCore: true, collection: null, currencies: ['gold', 'USD'],
  };
  const link = '#v=2017-08-10&sets=UNGORO,ICECROWN&cards=2:140.1014,1:559,-1:61,0:138&rar=common,epic&cls=MAGE&q=golden&p=80&packs=class:MAGE'
    + '&extra=be:10,wild:5&dust=off&adv=0&mini=0&core=1&cur=gold,USD&c=95';
  assert.equal(toLink(data, settings, 95), link);
  assert.deepEqual(fromLink(data, link), { settings, confidence: 95, ignored: [] });
  // The order in the link does not matter. Messengers like to encode commas and colons.
  const encoded = link.replace('UNGORO,ICECROWN', 'ICECROWN,UNGORO').replaceAll(',', '%2C').replaceAll(':', '%3A');
  assert.deepEqual(fromLink(data, encoded), { settings, confidence: 95, ignored: [] });
  assert.deepEqual(fromLink(data, link.slice(1)), { settings, confidence: 95, ignored: [] });
});

test('link_round_trip', () => {
  const random = randomNumbers(1);
  const links = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const settings = randomSettings(random);
    const confidence = 50 + Math.floor(random() * 50);
    const link = toLink(data, settings, confidence);
    assert.match(link, /^#[\w=&,:.-]+$/);
    assert.deepEqual(fromLink(data, link), { settings, confidence, ignored: [] }, link);
    links.add(link);
  }
  assert.equal(links.size, 200);
});

test('same_settings_give_the_same_link', () => {
  const random = randomNumbers(2);
  for (let i = 0; i < 50; i++) {
    const settings = randomSettings(random);
    const { goal } = settings;
    const mixed: Settings = {
      ...settings,
      goal: {
        ...goal,
        sets: typeof goal.sets === 'string' ? goal.sets : goal.sets.toReversed(),
        rarities: goal.rarities.toReversed(),
        classes: goal.classes === 'all' ? 'all' : goal.classes.toReversed(),
      },
      // A pack can stand in the list twice.
      extraPacks: settings.extraPacks.toReversed()
        .flatMap(({ id, count }) => (count > 1 ? [{ id, count: 1 }, { id, count: count - 1 }] : [{ id, count }])),
      currencies: settings.currencies.toReversed(),
    };
    assert.equal(toLink(data, mixed, 90), toLink(data, settings, 90));
  }
  assert.equal(toLink(data, { ...usual, currencies: ['runestones', 'USD', 'gold'] }, 90), '');
  assert.equal(toLink(data, { ...usual, extraPacks: [{ id: 'be', count: 0 }] }, 90), '');
});

test('link_leaves_out_the_collection', () => {
  const settings: Settings = { ...usual, collection: { cards: { 1: [1, 0, 0, 0] }, dust: 500 } };
  assert.equal(toLink(data, settings, 90), '');
});

test('broken_link_falls_back', () => {
  const { settings, confidence, ignored } = fromLink(data, '#p=500&sets=ICECROWN,NOPE&q=purple&x=1&extra=be:abc');
  assert.deepEqual(settings, { ...usual, goal: { ...usual.goal, sets: ['ICECROWN'] } });
  assert.equal(confidence, 90);
  assert.deepEqual(ignored.toSorted(), ['extra', 'p', 'q', 'sets', 'x']);
});

test('link_keeps_what_it_can_read', () => {
  const cases: [hash: string, expected: object][] = [
    // The data knows these names, but not on this day.
    ['#v=2014-12-08&sets=TITANS&cls=DEATHKNIGHT&packs=class:DEATHKNIGHT&extra=be:1', {
      version: '2014-12-08', sets: ['TITANS'], classes: ['DEATHKNIGHT'], mainPack: 'class', packClass: 'DEATHKNIGHT',
      extraPacks: [{ id: 'be', count: 1 }], ignored: [],
    }],
    ['#v=2017-08-15&p=80', { percent: 80, ignored: ['v'] }],
    ['#sets=NOPE', { ignored: ['sets'] }],
    ['#sets=', { ignored: ['sets'] }],
    ['#sets=none', { sets: [], ignored: [] }],
    ['#cards=none', { ignored: [] }],
    ['#cards=2:140', { cards: { 140: 2 }, ignored: [] }],
    ['#cards=-1:140.559', { cards: { 140: -1 }, ignored: ['cards'] }],
    ['#cards=-2:140', { ignored: ['cards'] }],
    // One legendary card is all that a deck holds, nobody knows the last number, and a card has only one place.
    ['#cards=2:559.140,1:140.7777777', { cards: { 140: 2 }, ignored: ['cards'] }],
    ['#cards=3:140', { ignored: ['cards'] }],
    ['#cards=1:__proto__,x:9,1:9:9,1', { ignored: ['cards'] }],
    ['#rar=epic,epic,EPIC', { rarities: ['epic'], ignored: ['rar'] }],
    ['#p=0', { ignored: ['p'] }],
    ['#p=1', { percent: 1, ignored: [] }],
    ['#p=12.5', { ignored: ['p'] }],
    ['#p=-5', { ignored: ['p'] }],
    ['#p=1e1', { ignored: ['p'] }],
    ['#c=49', { ignored: ['c'] }],
    ['#c=50', { confidence: 50, ignored: [] }],
    ['#c=99', { confidence: 99, ignored: [] }],
    ['#c=100', { ignored: ['c'] }],
    ['#packs=class', { mainPack: 'class', ignored: [] }],
    ['#packs=class:NEUTRAL', { mainPack: 'class', ignored: ['packs'] }],
    ['#packs=class:MAGE:PRIEST', { mainPack: 'class', packClass: 'MAGE', ignored: ['packs'] }],
    ['#packs=wild:MAGE', { mainPack: 'wild', ignored: ['packs'] }],
    ['#packs=tavern', { ignored: ['packs'] }],
    ['#extra=be:100000', { extraPacks: [{ id: 'be', count: 100_000 }], ignored: [] }],
    ['#extra=be:100001,wild:2', { extraPacks: [{ id: 'wild', count: 2 }], ignored: ['extra'] }],
    ['#extra=be:0,wild:2,be', { extraPacks: [{ id: 'wild', count: 2 }], ignored: ['extra'] }],
    // The engine takes the packs of one kind together, so the limit is for their sum.
    ['#extra=be:1,be:2', { extraPacks: [{ id: 'be', count: 3 }], ignored: [] }],
    ['#extra=be:60000,be:60000', { extraPacks: [{ id: 'be', count: 60_000 }], ignored: ['extra'] }],
    ['#adv=0&mini=no&core=true', { buyAdventures: false, ignored: ['mini', 'core'] }],
    ['#adv=1&core=0&sets=all&c=90', { ignored: [] }],
    ['#p=80&p=70', { percent: 80, ignored: ['p'] }],
    // Names that every object of JavaScript has.
    ['#constructor=1&__proto__=2&sets=toString', { ignored: ['constructor', '__proto__', 'sets'] }],
  ];
  for (const [hash, expected] of cases) {
    const { ignored, ...changes } = read(hash);
    const { ignored: expectedIgnored, ...expectedChanges } = { confidence: 90, ...expected } as ReturnType<typeof read>;
    assert.deepEqual(changes, expectedChanges, hash);
    assert.deepEqual(ignored.toSorted(), expectedIgnored.toSorted(), hash);
  }
});

test('garbage_does_not_throw', () => {
  const long = (part: string) => `#${part.repeat(Math.ceil(100_000 / part.length))}`;
  const garbage = [
    '#%E0%A4%A', '#===', '#v=', '#&&&', '#?', '#\0\ud800', long('a'), long('p=1&'), long('%'), long('a&b&'), long('='),
    `#sets=${long('ICECROWN,')}`, `#sets=${long(',')}`, `#extra=${long('be:1,')}`, `#extra=${long(':')}`,
    `#packs=${long('class:')}`, `#p=${long('9')}`, `#v=${long('2017-08-10,')}`,
  ];
  for (const hash of garbage) {
    const start = performance.now();
    const { settings, confidence } = fromLink(data, hash);
    const name = hash.slice(0, 20);
    assert.ok(performance.now() - start < 1000, `${name} takes too long`);
    assert.equal(confidence, 90, name);
    // Whatever was read can be written again.
    assert.deepEqual(fromLink(data, toLink(data, settings, confidence)), { settings, confidence, ignored: [] }, name);
  }
  for (const hash of ['#%E0%A4%A', '#===', '#v=', long('a')]) {
    const { settings, ignored } = fromLink(data, hash);
    assert.deepEqual(settings, usual);
    assert.equal(ignored.length, 1);
  }
});

test('place_is_no_settings_link', () => {
  assert.deepEqual(['#answer', '#gallery', '#%E0%A4%A'].map(isPlace), [true, true, true]);
  assert.deepEqual(['', '#', '#v=2017-08-10', '#===', '#x=1'].map(isPlace), [false, false, false, false, false]);
});
