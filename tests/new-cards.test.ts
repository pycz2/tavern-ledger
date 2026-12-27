// The daily search for new cards. Needs no network.

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { cardsAt } from '../src/model/data.ts';
import type { CardNames } from '../src/model/names.ts';
import type { CardSpan, Data, SetInfo, Version } from '../src/model/types.ts';
import { addRecords, draftRecords, draftVersions, findNews, nameBuilds, type News } from '../tools/data/draft.ts';
import type { Patch, RawCard } from '../tools/data/fetch.ts';
import { loadBuildChanges, loadData } from '../tools/data/load.ts';
import { newsText } from '../tools/data/newsText.ts';
import { unexplainedChanges, validate } from '../tools/data/validate.ts';

const dir = fileURLToPath(new URL('../data/', import.meta.url));

// A small history: an expansion of January with its mini-set of March, and one of June without a mini-set yet.

const source = 'https://example.org/patches';
const version = (date: string, build: number, reasons: Version['reasons'], sets: string[]): Version =>
  ({ id: date, date, build, patch: `1.0.0.${build}`, reasons, sets, source, estimate: false });
const set = (id: string, released: string, more: Partial<SetInfo> = {}): SetInfo =>
  ({ id, kind: 'pack', released, miniSetReleased: null, standardUntil: null, source, estimate: false, ...more });
const span = (id: number, set: string, from: number, more: Partial<CardSpan> = {}): CardSpan =>
  ({ id, set, rarity: 'rare', classes: ['MAGE'], mini: false, from, to: null, ...more });
const patch = (build: number, date: string): Patch =>
  ({ build, patch: `1.0.0.${build}`, date, source, estimate: false });

const data: Data = {
  versions: [
    version('2020-01-10', 100, ['set'], ['OLD', 'LEGACY']),
    version('2020-03-10', 200, ['mini-set'], ['OLD']),
    version('2020-06-10', 300, ['set'], ['YOUNG']),
  ],
  sets: [
    set('OLD', '2020-01-10', { miniSetReleased: '2020-03-10' }),
    set('LEGACY', '2020-01-10', { kind: 'craft' }),
    set('GIFTS', '2020-01-10', { kind: 'reward' }),
    set('YOUNG', '2020-06-10'),
  ],
  cards: [
    span(1, 'OLD', 0), span(2, 'OLD', 1, { mini: true }), span(3, 'LEGACY', 0), span(4, 'GIFTS', 0), span(5, 'YOUNG', 2),
  ],
  core: [], rules: [], packs: [], signature: [], prices: [],
};

const raw = (id: number, set: string, more: Partial<RawCard> = {}): RawCard =>
  ({ id, code: `X_${id}`, name: `Card ${id}`, set, rarity: 'RARE', classes: ['MAGE'], mini: false, ...more });
const same: RawCard[] = [
  raw(1, 'OLD'), raw(2, 'OLD', { mini: true }), raw(3, 'LEGACY'), raw(4, 'GIFTS'), raw(5, 'YOUNG'),
];
const nothing: News = { newSets: [], newCards: [], changedCards: [], goneCards: [] };
const today = patch(400, '2020-09-01');

test('the_same_cards_are_no_news', () => {
  assert.deepEqual(findNews(data, same, 400), nothing);
  assert.deepEqual(draftRecords(data, nothing, today), { versions: [], sets: [], packs: [] });
});

test('a_new_set_gives_a_version_a_set_and_its_packs', () => {
  const news = findNews(data, [...same, raw(6, 'BIG_CITY'), raw(7, 'BIG_CITY')], 400);
  assert.deepEqual(news, {
    ...nothing,
    newSets: ['BIG_CITY'],
    newCards: [6, 7].map((id) => ({ id, name: `Card ${id}`, set: 'BIG_CITY', mini: false })),
  });

  const { versions, sets, packs } = draftRecords(data, news, today);
  assert.deepEqual(versions.map(({ note, ...version }) => version), [
    { ...version('2020-09-01', 400, ['set'], ['BIG_CITY']), estimate: true },
  ]);
  assert.deepEqual(sets.map(({ note, ...set }) => set), [{ ...set('BIG_CITY', '2020-09-01'), estimate: true }]);
  assert.deepEqual(packs.map(({ id, type, drops, sets, from, to, sold }) => ({ id, type, drops, sets, from, to, sold })), [
    { id: 'big-city', type: 'expansion', drops: 'normal' },
    { id: 'golden-big-city', type: 'golden', drops: 'golden-expansion' },
  ].map((pack) => ({ ...pack, sets: ['BIG_CITY'], from: '2020-09-01', to: null, sold: [{ from: '2020-09-01', to: null }] })));
  for (const record of [...versions, ...sets, ...packs]) {
    assert.equal(record.estimate, true, record.id);
    assert.match(record.note!, /daily check.*that of the build/, record.id);
  }
  const unlisted = draftRecords(data, news, { ...today, estimate: true, note: 'The day is that of the check.' });
  assert.match(unlisted.versions[0].note!, /daily check[^.]*\. The day is that of the check\.$/);
});

test('mini_set_cards_of_a_known_expansion_give_a_mini_set', () => {
  // The game forgot the mark of the second card.
  const news = findNews(data, [...same, raw(6, 'YOUNG', { mini: true }), raw(7, 'YOUNG')], 400);
  assert.deepEqual(news.newSets, []);
  const { versions, sets, packs } = draftRecords(data, news, today);
  assert.deepEqual(versions.map(({ date, reasons, sets }) => ({ date, reasons, sets })), [
    { date: '2020-09-01', reasons: ['mini-set'], sets: ['YOUNG'] },
  ]);
  assert.deepEqual(sets.map(({ id, released, miniSetReleased, estimate }) => ({ id, released, miniSetReleased, estimate })), [
    { id: 'YOUNG', released: '2020-06-10', miniSetReleased: '2020-09-01', estimate: true },
  ]);
  assert.deepEqual(packs, []);
  const text = newsText({ patch: today, news, records: { versions, sets, packs }, problems: [], setNames: {} });
  assert.match(text, /без пометки мини-набора: `Card 7`\./);
});

test('other_cards_of_a_known_expansion_give_a_version_only', () => {
  const { versions, sets } = draftRecords(data, findNews(data, [...same, raw(6, 'OLD')], 400), today);
  assert.deepEqual(versions.map(({ reasons, sets }) => ({ reasons, sets })), [{ reasons: ['set'], sets: ['OLD'] }]);
  assert.deepEqual(sets, []);
});

test('changed_cards_say_what_changed', () => {
  const latest = [
    raw(1, 'LEGACY'), raw(2, 'OLD', { rarity: 'EPIC', mini: true }), raw(3, 'LEGACY', { classes: ['MAGE', 'ROGUE'] }), same[3],
  ];
  const news = findNews(data, latest, 400);
  assert.deepEqual(news, {
    ...nothing,
    changedCards: [
      { id: 1, name: 'Card 1', what: 'set', set: 'LEGACY' },
      { id: 2, name: 'Card 2', what: 'rarity', set: 'OLD' },
      { id: 3, name: 'Card 3', what: 'classes', set: 'LEGACY' },
    ],
    goneCards: [5],
  });
  // The sets that lost a card are named too. A new rarity alone makes no version.
  const { versions } = draftRecords(data, news, today);
  assert.deepEqual(versions.map(({ reasons, sets }) => ({ reasons, sets })), [
    { reasons: ['set'], sets: ['LEGACY', 'OLD', 'YOUNG'] },
  ]);
});

test('gifts_are_news_but_no_version', () => {
  const news = findNews(data, [...same, raw(6, 'GIFTS')], 400);
  assert.equal(news.newCards.length, 1);
  assert.deepEqual(draftRecords(data, news, today), { versions: [], sets: [], packs: [] });
});

test('service_sets_and_free_cards_are_no_news', () => {
  const service = ['CORE', 'CORE_HIDDEN', 'VANILLA', 'HERO_SKINS', 'PLACEHOLDER_202204', 'PLACEHOLDER_209901'];
  const latest = [...same, ...service.map((set, index) => raw(10 + index, set)), raw(20, 'LEGACY', { rarity: 'FREE' }),
    raw(21, 'LEGACY', { set: undefined })];
  assert.deepEqual(findNews(data, latest, 400), nothing);
});

test('cards_for_a_version_that_is_already_there_need_no_record', () => {
  // The owner accepted the first cards of the set and wrote down the day of the release.
  const known = addRecords(data, {
    versions: [version('2020-09-08', 400, ['set'], ['BIG_CITY'])], sets: [set('BIG_CITY', '2020-09-08')], packs: [],
  });
  const news = findNews(known, [...same, raw(6, 'BIG_CITY')], 500);
  assert.deepEqual(news.newSets, []);
  assert.deepEqual(draftRecords(known, news, patch(500, '2020-09-01')), { versions: [], sets: [], packs: [] });
  // The version gets the build that brought the cards.
  const named = nameBuilds(known.versions, [100, 200, 300].map((build, index) => patch(build, data.versions[index].date))
    .concat(patch(500, '2020-09-01')));
  assert.deepEqual(named.map(({ build, patch }) => [build, patch]),
    [[100, '1.0.0.100'], [200, '1.0.0.200'], [300, '1.0.0.300'], [500, '1.0.0.500']]);
});

test('every_new_build_gives_its_own_day', () => {
  // A few cards of an expansion come weeks before the others, and a small patch comes after both.
  const early = [...same, raw(6, 'BIG_CITY')];
  const all = [...early, raw(7, 'BIG_CITY'), raw(8, 'YOUNG', { mini: true })];
  const [drafted, records] = draftVersions(data, [
    { patch: patch(400, '2020-08-04'), cards: early },
    { patch: patch(500, '2020-09-01'), cards: all },
    { patch: patch(600, '2020-09-15'), cards: all },
  ]);
  assert.deepEqual(records.versions.map(({ date, build, reasons, sets }) => ({ date, build, reasons, sets })), [
    { date: '2020-09-01', build: 500, reasons: ['set', 'mini-set'], sets: ['BIG_CITY', 'YOUNG'] },
  ]);
  assert.deepEqual(drafted.versions.map(({ date }) => date), ['2020-01-10', '2020-03-10', '2020-06-10', '2020-09-01']);
  assert.equal(drafted.sets.find(({ id }) => id === 'BIG_CITY')?.released, '2020-09-01');
});

test('proposed_records_explain_the_build', () => {
  const real = loadData(dir);
  const last = loadBuildChanges(dir).at(-1)!;
  const news: News = {
    ...nothing,
    newSets: ['BIG_CITY'],
    newCards: [
      { id: 900_001, name: 'New', set: 'BIG_CITY', mini: false }, { id: 900_002, name: 'Newer', set: 'BIG_CITY', mini: true },
    ],
  };
  const next: Patch = { ...last, build: last.build + 1, patch: `99.0.0.${last.build + 1}`, date: '2099-01-10' };
  const drafted = addRecords(real, draftRecords(real, news, next));
  const from = drafted.versions.length - 1;
  drafted.cards = [...drafted.cards, ...news.newCards.map(({ id, set, mini }) => span(id, set, from, { mini }))];
  assert.deepEqual(validate(drafted), []);
  assert.deepEqual(
    unexplainedChanges(drafted, [...loadBuildChanges(dir), { ...next, added: { BIG_CITY: [900_001, 900_002] }, removed: {} }]), []);
});

test('known_build_changes_nothing', () => {
  const real = loadData(dir);
  const names: CardNames = JSON.parse(readFileSync(`${dir}names/cards-en.json`, 'utf8'));
  const last = loadBuildChanges(dir).at(-1)!;
  const latest = cardsAt(real, real.versions.length - 1).map(({ id, set, rarity, classes, mini }) =>
    raw(id, set, { name: names[id], rarity: rarity.toUpperCase(), classes, mini }));
  assert.deepEqual(findNews(real, latest, last.build), nothing);
});

const lastBuild = new URL(`../.cache/builds/${loadBuildChanges(dir).at(-1)!.build}.json.gz`, import.meta.url);
test('the_downloaded_known_build_changes_nothing', { skip: !existsSync(lastBuild) && 'no .cache here' }, () => {
  const latest: RawCard[] = JSON.parse(gunzipSync(readFileSync(lastBuild)).toString());
  assert.deepEqual(findNews(loadData(dir), latest, loadBuildChanges(dir).at(-1)!.build), nothing);
});

test('names_from_outside_stay_plain_text', () => {
  const name = '`@someone` <img src=x>\n## Title [link](https://example.org)';
  const news: News = { ...nothing, newCards: [{ id: 6, name, set: 'GIFTS', mini: false }] };
  const text = newsText({ patch: today, news, records: draftRecords(data, news, today), problems: ['bad ```\n# card'], setNames: {} });
  const outside = text.replace(/`[^`\n]*`/g, '');
  assert.doesNotMatch(outside, /someone|<img|Title|example\.org/);
  assert.doesNotMatch(text, /^# card/m);
});

test('a_long_list_of_cards_is_cut', () => {
  const newCards = Array.from({ length: 9000 }, (_, id) => ({ id, name: `Card number ${id}`, set: 'GIFTS', mini: false }));
  const news = { ...nothing, newCards };
  const text = newsText({ patch: today, news, records: { versions: [], sets: [], packs: [] }, problems: [], setNames: {} });
  // GitHub accepts at most 65536 characters.
  assert.ok(text.length < 60_000, String(text.length));
  assert.match(text, /9000/);
});
