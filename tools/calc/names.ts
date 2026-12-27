// Names that people know, in place of the keys of the data files. Sets have the English names of the game,
// except two that say too little.

import { readFileSync } from 'node:fs';

import type { GameNames } from '../../src/model/names.ts';
import type { Pack, PackType, Quality, Rarity, RuleSet } from '../../src/model/types.ts';
import type { DustMode } from '../../src/model/engine.ts';

const { sets }: GameNames = JSON.parse(readFileSync(new URL('../../data/names/en.json', import.meta.url), 'utf8'));

export const setNames: Record<string, string> = {
  ...Object.fromEntries(Object.entries(sets).map(([id, { name }]) => [id, name])),
  REWARD: 'Reward',
  NAXX: 'Curse of Naxxramas',
};

export const packTypeNames: Record<PackType, string> = {
  expansion: 'паки дополнений',
  standard: 'стандартные паки',
  wild: 'вольные паки',
  class: 'паки классов',
  year: 'паки года',
  golden: 'золотые паки',
  'golden-standard': 'золотые стандартные паки',
  'golden-wild': 'золотые вольные паки',
  signature: 'именные паки',
  'catch-up': 'паки Catch-Up',
};

export const classNames: Record<string, string> = {
  NEUTRAL: 'нейтральные карты',
  DEATHKNIGHT: 'рыцарь смерти',
  DEMONHUNTER: 'охотник на демонов',
  DRUID: 'друид',
  HUNTER: 'охотник',
  MAGE: 'маг',
  PALADIN: 'паладин',
  PRIEST: 'жрец',
  ROGUE: 'разбойник',
  SHAMAN: 'шаман',
  WARLOCK: 'чернокнижник',
  WARRIOR: 'воин',
};

export const rarityNames: Record<Rarity, string> = {
  common: 'обычные',
  rare: 'редкие',
  epic: 'эпические',
  legendary: 'легендарные',
};

export const qualityNames: Record<'any' | Exclude<Quality, 'normal'>, string> = {
  any: 'любые',
  golden: 'только золотые',
  signature: 'только именные',
};

export const dustNames: Record<DustMode, string> = {
  off: 'не используется',
  extras: 'распыляются только лишние копии',
  'extras-and-premium': 'распыляются лишние копии, а также золотые и именные, если они не нужны для цели',
  'outside-goal': 'распыляется всё, что не нужно для цели',
};

export const currencyNames: Record<string, string> = {
  gold: 'золото',
  runestones: 'руны',
  USD: 'доллары США',
  EUR: 'евро',
  GBP: 'фунты',
};

export const dropTableNames: Record<keyof RuleSet['drops'], string> = {
  normal: 'обычные паки',
  golden: 'золотые паки',
  'golden-expansion': 'золотые паки дополнений',
  signature: 'именные паки',
  'catch-up': 'паки Catch-Up',
};

export function packName({ id, type, sets, class: ofClass }: Pack): string {
  switch (type) {
    case 'expansion': return setNames[sets[0]];
    case 'golden': return `${sets.length > 1 ? yearName(id) : setNames[sets[0]]}, золотой пак`;
    case 'signature': return `${setNames[sets[0]]}, именной пак`;
    case 'year': return yearName(id);
    case 'standard': return 'стандартный пак';
    case 'wild': return 'вольный пак';
    case 'golden-standard': return 'золотой стандартный пак';
    case 'golden-wild': return 'золотой вольный пак';
    case 'class': return `пак класса: ${classNames[ofClass!]}`;
    // The set that the pack came with is not in the pack.
    case 'catch-up': return `Catch-Up к ${setNames[id.slice('catch-up-'.length).toUpperCase().replaceAll('-', '_')]}`;
  }
}

/** From the number of the pack: `golden-year-of-the-raptor` gives "Year of the Raptor". */
function yearName(id: string): string {
  const animal = id.slice(id.lastIndexOf('-') + 1);
  return `Year of the ${animal[0].toUpperCase()}${animal.slice(1)}`;
}
