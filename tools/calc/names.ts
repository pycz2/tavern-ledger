// Names that people know, in place of the keys of the data files. Sets have their English names.

import type { Pack, PackType, Quality, Rarity, RuleSet } from '../../src/model/types.ts';
import type { DustMode } from '../../src/model/engine.ts';

export const setNames: Record<string, string> = {
  EXPERT1: 'Classic',
  REWARD: 'Reward',
  PROMO: 'Promo',
  NAXX: 'Curse of Naxxramas',
  GVG: 'Goblins vs Gnomes',
  BRM: 'Blackrock Mountain',
  TGT: 'The Grand Tournament',
  LOE: 'The League of Explorers',
  OG: 'Whispers of the Old Gods',
  KARA: 'One Night in Karazhan',
  GANGS: 'Mean Streets of Gadgetzan',
  UNGORO: "Journey to Un'Goro",
  HOF: 'Hall of Fame',
  ICECROWN: 'Knights of the Frozen Throne',
  LOOTAPALOOZA: 'Kobolds & Catacombs',
  GILNEAS: 'The Witchwood',
  BOOMSDAY: 'The Boomsday Project',
  TROLL: "Rastakhan's Rumble",
  DALARAN: 'Rise of Shadows',
  ULDUM: 'Saviors of Uldum',
  DRAGONS: 'Descent of Dragons',
  YEAR_OF_THE_DRAGON: "Galakrond's Awakening",
  BLACK_TEMPLE: 'Ashes of Outland',
  DEMON_HUNTER_INITIATE: 'Demon Hunter Initiate',
  SCHOLOMANCE: 'Scholomance Academy',
  DARKMOON_FAIRE: 'Madness at the Darkmoon Faire',
  LEGACY: 'Legacy',
  THE_BARRENS: 'Forged in the Barrens',
  STORMWIND: 'United in Stormwind',
  ALTERAC_VALLEY: 'Fractured in Alterac Valley',
  THE_SUNKEN_CITY: 'Voyage to the Sunken City',
  REVENDRETH: 'Murder at Castle Nathria',
  RETURN_OF_THE_LICH_KING: 'March of the Lich King',
  PATH_OF_ARTHAS: 'Path of Arthas',
  BATTLE_OF_THE_BANDS: 'Festival of Legends',
  TITANS: 'TITANS',
  WONDERS: 'Caverns of Time',
  WILD_WEST: 'Showdown in the Badlands',
  EVENT: 'Event',
  WHIZBANGS_WORKSHOP: "Whizbang's Workshop",
  ISLAND_VACATION: 'Perils in Paradise',
  SPACE: 'The Great Dark Beyond',
  EMERALD_DREAM: 'Into the Emerald Dream',
  THE_LOST_CITY: "The Lost City of Un'Goro",
  TIME_TRAVEL: 'Across the Timeways',
  CATACLYSM: 'CATACLYSM',
  ESCAPEFROM_VIOLET_HOLD: 'Escape from Violet Hold',
  BE: 'Reign of the Black Empire',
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
