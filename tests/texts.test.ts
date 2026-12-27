// The names of the packs and the texts of the estimates, both in every language.

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { estimateText, linkName } from '../src/app/estimateText.ts';
import { packName } from '../src/app/packName.ts';
import { defaultSettings } from '../src/app/state/link.ts';
import { type Locale, locale } from '../src/app/state/preferences.ts';
import { gameNames, setGameNames, t } from '../src/i18n/index.ts';
import { buildRequest } from '../src/model/buildRequest.ts';
import { momentOf, packsAt } from '../src/model/data.ts';
import { estimateKey } from '../src/model/estimates.ts';
import type { RuleSet } from '../src/model/types.ts';
import { loadData } from '../tools/data/load.ts';
import enNames from '../data/names/en.json' with { type: 'json' };
import ruNames from '../data/names/ru.json' with { type: 'json' };

const data = loadData(fileURLToPath(new URL('../data/', import.meta.url)));
const LOCALES: Locale[] = ['en', 'ru'];

beforeEach(() => {
  setGameNames({ en: enNames, ru: ruNames });
  locale.value = 'en';
});

function assertReadable(text: string, about: string) {
  assert.ok(text.trim() !== '' && !/undefined|null|NaN|_|Invalid/.test(text), `${about}: ${text}`);
}

test('every_pack_has_a_name', () => {
  const dates = [...data.versions.map(({ date }) => date), momentOf(data, data.versions[0].id, 'now')!.date];
  for (locale.value of LOCALES) {
    const nameOf = (pack: (typeof data.packs)[number]) => packName(pack, gameNames.value, t.value);
    for (const pack of data.packs) assertReadable(nameOf(pack), pack.id);
    for (const date of dates) {
      const names = packsAt(data, date).map(nameOf);
      assert.equal(new Set(names).size, names.length, `${locale.value}, ${date}`);
    }
  }
});

test('every_estimate_has_a_text', () => {
  const keys = new Set<string>([estimateKey.pityCurve]);
  for (const { id } of data.versions) {
    for (const when of ['then', 'now'] as const) {
      const built = buildRequest(data, { ...defaultSettings(data), version: id }, when);
      assert.ok(!('kind' in built), id);
      for (const key of built.estimates) keys.add(key);
    }
  }
  assert.ok(keys.size > 80);
  // Other settings can meet every other estimate of the data.
  const estimates = <T extends { estimate: boolean }>(records: T[]) => records.filter(({ estimate }) => estimate);
  for (const version of estimates(data.versions)) keys.add(estimateKey.version(version));
  for (const pack of estimates(data.packs)) keys.add(estimateKey.pack(pack));
  for (const card of estimates(data.signature)) keys.add(estimateKey.signature(card));
  for (const { item, currency } of estimates(data.prices)) keys.add(estimateKey.price(item, currency));
  for (const rules of data.rules) {
    if (rules.estimate) keys.add(estimateKey.rules(rules));
    for (const [table, odds] of Object.entries(rules.drops)) {
      if (odds?.estimate) keys.add(estimateKey.drops(table as keyof RuleSet['drops'], rules));
    }
  }

  for (locale.value of LOCALES) {
    for (const key of keys) {
      const text = estimateText(key, data, gameNames.value, t.value);
      assertReadable(text, key);
      if (locale.value === 'ru') assert.match(text, /^[А-ЯЁ]/, key);
    }
  }
});

test('estimates_of_one_kind_have_one_text', () => {
  const texts = (keys: string[]) => new Set(keys.map((key) => estimateText(key, data, gameNames.value, t.value)));
  assert.deepEqual([...texts(['price:TITANS:mini-set:USD', 'price:STORMWIND:mini-set:USD'])], ['Price in US dollars: mini-sets']);
  assert.equal(texts(['signature:36', 'signature:338']).size, 1);
  const golden = data.packs.filter(({ type, estimate }) => type === 'golden' && estimate);
  assert.ok(golden.length > 1);
  assert.equal(texts(golden.map(estimateKey.pack)).size, 1);
  // Every expansion has a story of its own.
  assert.equal(texts(['pack:expert1', 'pack:wonders']).size, 2);
  assert.equal(texts(['price:expansion:gold', 'price:golden:gold', 'price:TITANS:mini-set:gold']).size, 3);
});

test('links_have_short_names', () => {
  const names = {
    'https://hearthstone.wiki.gg/wiki/Y%27Shaarj,_Rage_Unbound': "Y'Shaarj, Rage Unbound",
    'https://www.reddit.com/r/hearthstone/comments/3zaeou/pity_timer/': 'reddit.com',
    'https://web.archive.org/web/20221004210228/https://us.battle.net/support/en/article/32545': 'us.battle.net',
  };
  for (const [address, name] of Object.entries(names)) assert.equal(linkName(address), name);
});
