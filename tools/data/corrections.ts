// Where the card data differs from what players saw. Every difference is listed here
// with its source; the scripts change nothing else in the downloaded data.

import type { Patch } from './fetch.ts';

interface Correction {
  source: string;
  reason: string;
}

/** Builds with card data that the patch table of the wiki does not list. */
export const EXTRA_BUILDS: (Patch & Correction)[] = [
  {
    build: 238003,
    patch: '35.0.0.238003',
    date: '2026-03-17',
    source: 'https://api.hearthstonejson.com/v1/238003/enUS/cards.collectible.json',
    estimate: true,
    reason: 'The rotation of 17 March 2026 is in no listed build before 2 April. The server wrote this file on ' +
      '17 March at 17:34 UTC (header last-modified), between the listed builds 35.0.0.237510 and 35.0.3.239422.',
  },
];

/** Cards of the old builds without a dbfId that no later build repeats. */
export const MISSING_IDS: ({ code: string; id: number } & Correction)[] = [
  {
    code: 'NEW1_006',
    id: 288,
    source: 'https://hearthstone.wiki.gg/wiki/Adrenaline_Rush',
    reason: 'Adrenaline Rush left the card data before the builds got dbfIds.',
  },
];

export interface SetCorrection extends Correction {
  /** Number and name of each card. */
  cards: Record<number, string>;
  /** First and last build with the mistake. */
  builds: [first: number, last: number];
  /** The set that players saw, null if nobody could get the card. */
  set: string | null;
}

export const SET_CORRECTIONS: SetCorrection[] = [
  {
    cards: { 288: 'Adrenaline Rush' },
    builds: [4944, 6898],
    set: null,
    source: 'https://hearthstone.wiki.gg/wiki/Adrenaline_Rush',
    reason: 'Replaced by Shiv during the alpha and never available since, but marked as collectible.',
  },
  {
    cards: { 1016: 'Coldlight Oracle', 192: 'Ice Block', 1372: 'Molten Giant' },
    builds: [23966, 23966],
    set: 'HOF',
    source: 'https://hearthstone.wiki.gg/wiki/Patch_11.0.0.23966',
    reason: 'Moved to the Hall of Fame with The Witchwood. This build has the cards in no set.',
  },
  {
    cards: { 61698: 'Mogu Fleshshaper' },
    builds: [42174, 42174],
    set: null,
    source: 'https://hearthstone.wiki.gg/wiki/Mogu_Fleshshaper',
    reason: 'A copy for a Tavern Brawl (set TB) that was marked as collectible by mistake.',
  },
  {
    cards: { 61009: 'Darkness Awaits' },
    builds: [44222, 44222],
    set: null,
    source: 'https://hearthstone.wiki.gg/wiki/Patch_17.0.0.44222',
    reason: 'An enchantment of The Darkness that was shown in the collection by mistake, see the known issues.',
  },
  {
    cards: { 92384: 'Remote-Controlled Golem' },
    builds: [139963, 139963],
    set: null,
    source: 'https://api.hearthstonejson.com/v1/141643/enUS/cards.collectible.json',
    reason: 'A second copy for a solo adventure (Story_11_RemoteControlPuzzle), gone in the next build. ' +
      'The real card is 65693.',
  },
  {
    cards: { 104221: 'Reckoning' },
    builds: [170824, 173781],
    set: 'LEGACY',
    source: 'https://hearthstone.wiki.gg/wiki/Patch_26.2.0.174258',
    reason: 'The card had to be in Legacy since the rotation of 11 April 2023 and was missing because of a bug.',
  },
  {
    cards: {
      103654: 'Harth Stonebrew', 103655: "Jaina's Gift", 103656: "Rexxar's Gift", 103657: "Arthas's Gift",
      103658: "Uther's Gift", 103659: "Thrall's Gift", 103660: "Garrosh's Gift", 103661: "Illidan's Gift",
      103662: "Valeera's Gift", 103663: "Malfurion's Gift", 103664: "Gul'dan's Gift", 103665: "Anduin's Gift",
    },
    builds: [217964, 242566],
    set: 'LEGACY',
    source: 'https://hearthstone.wiki.gg/wiki/Event_set',
    reason: 'Old Event cards move to Legacy at the rotation. The data has them in EXPERT1 for a year.',
  },
  {
    cards: { 102657: 'Champions of Azeroth', 117723: 'Bob the Bartender' },
    builds: [238003, 241135],
    set: 'LEGACY',
    source: 'https://hearthstone.wiki.gg/wiki/Event_set',
    reason: 'Old Event cards move to Legacy at the rotation. The data has them in EXPERT1 at first.',
  },
];

/** The same for the set CORE. The numbers are those of the free copies. */
export const CORE_CORRECTIONS: SetCorrection[] = [
  {
    cards: { 111686: 'Genn Greymane', 111687: 'Baku the Mooneater' },
    builds: [203120, 208182],
    set: null,
    source: 'https://hearthstone.wiki.gg/wiki/Patch_30.0.0.203120',
    reason: 'Their stay in Core ended with the release of Perils in Paradise on 23 July 2024. ' +
      'The data has them there until October.',
  },
];

/** Cards that `isMiniSet` of the newest build marks wrong. */
export const MINI_SET_CORRECTIONS: ({ id: number; name: string; mini: boolean } & Correction)[] = [
  {
    id: 79142,
    name: 'Shadowborn',
    mini: false,
    source: 'https://hearthstone.wiki.gg/wiki/Murder_at_Castle_Nathria',
    reason: 'Released with the expansion on 2 August 2022 and not on the list of Maw and Disorder.',
  },
  {
    id: 108620,
    name: 'Darkmoon Magician',
    mini: true,
    source: 'https://hearthstone.wiki.gg/wiki/Dr._Boom%27s_Incredible_Inventions',
    reason: 'One of the 38 cards of the mini-set.',
  },
  {
    id: 129888,
    name: 'Wanted Poster',
    mini: true,
    source: 'https://hearthstone.wiki.gg/wiki/Azeroth%27s_Most_Wanted',
    reason: 'One of the 29 cards of the class set.',
  },
];

/** Cards that never drop from packs and have no such mark on the wiki. */
export const NO_PACK_CORRECTIONS: ({ id: number; name: string } & Correction)[] = [
  {
    id: 57427,
    name: 'Galakrond, the Tempest',
    source: 'https://hearthstone.wiki.gg/wiki/Galakrond,_the_Nightmare',
    reason: 'Inferred. Players got the five Galakronds in the same way. The wiki says for the other four, as on ' +
      'this page, that a golden copy can only be crafted. Its editors set that mark by hand and did not set it ' +
      'for this card, so its own page still offers packs for the golden copy.',
  },
];

/**
 * Cards added to an old set by a patch that is no version of its own.
 * Such a card belongs to the version in force on that day.
 */
export const LATE_ADDITIONS: ({ id: number; name: string } & Correction)[] = [
  {
    id: 56047,
    name: 'Zayle, Shadow Cloak',
    source: 'https://hearthstone.wiki.gg/wiki/Patch_14.2.0.30795',
    reason: 'Prize of The Dalaran Heist, added to Rise of Shadows on 14 May 2019.',
  },
  {
    id: 56223,
    name: 'SN1P-SN4P',
    source: 'https://hearthstone.wiki.gg/wiki/Patch_14.4.0.31268',
    reason: 'Gift of the event Rise of the Mech, added to The Boomsday Project on 3 June 2019. ' +
      'The patch notes say that it does not drop from the packs of the set.',
  },
];
