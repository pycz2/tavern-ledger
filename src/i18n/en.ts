// The English texts. `Messages` comes from this file, so every other language has the same ones.

const numbers = new Intl.NumberFormat('en-US');

/** A number with the right form of a word: 1 pack, 2 packs. */
function count(number: number, one: string, many: string): string {
  return `${numbers.format(number)} ${form(number, one, many)}`;
}

function form(number: number, one: string, many: string): string {
  return number === 1 ? one : many;
}

export const en = {
  name: 'Tavern Ledger',
  /** For the tab of the browser. */
  title: 'Tavern Ledger: how many Hearthstone packs you need',

  /** Under the name on the page. */
  purpose: 'How many packs a Hearthstone collection takes',

  loading: 'Loading the game data…',
  loadingFailed: 'The game data did not load. Check your internet connection and try again.',
  retry: 'Try again',
  linkFlaws: 'Some settings in this link could not be read. The usual ones are used in their place.',

  skipToAnswer: 'Skip to the answer',
  language: 'Language',
  theme: 'Theme',
  themes: { auto: 'As in your system', light: 'Day', dark: 'Evening' },
  copyLink: 'Copy link',
  linkCopied: 'Link copied',
  /** The browser did not let the page copy anything. */
  linkNotCopied: 'Copy it from the address bar',

  goalTitle: 'What to collect',
  answerTitle: 'How many packs',

  version: 'Game version',
  then: 'Then',
  now: 'Now',
  today: 'Today',
  thenAndNow: 'Then and now',
  rulesOfThen: 'by the rules of that day',
  rulesOfNow: 'by the rules of today',
  rulesOfBoth: 'nothing has changed for this goal since',

  // The timeline
  timeline: 'Timeline',
  earlier: 'Earlier',
  later: 'Later',
  /** These four can stand inside a list or, with a capital letter, alone. */
  miniSet: (set: string) => `mini-set: ${set}`,
  rotation: 'rotation',
  newRules: 'new rules',
  setChanges: (sets: string) => `changes: ${sets}`,

  // The left page
  sets: 'Sets',
  setChoices: { all: 'All', standard: 'Standard', chosen: 'Choose' },
  wholeYear: (year: number) => `All of ${year}`,
  rarities: 'Rarities',
  rarityNames: { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' },
  classes: 'Classes',
  allClasses: 'All classes',
  /** After the names of what the player chose for another version. */
  notYet: 'not in this version yet',
  nothingToCollect: 'nothing to collect in this version',
  copies: 'Copies',
  qualities: { any: 'Any', golden: 'Golden', signature: 'Signature' },
  qualityHints: {
    any: 'A golden copy counts as a usual one',
    golden: 'Only golden copies count',
    signature: 'Only some legendary cards have such a copy',
  },
  signaturesSince: (date: string) => `They came on ${date}`,
  share: 'How much of it',
  shareText: (percent: number) => `${percent}% of all copies`,

  packsTitle: 'Which packs to open',
  mainPack: 'Main kind',
  packTypes: {
    expansion: 'Expansion packs',
    standard: 'Standard packs',
    wild: 'Wild packs',
    class: 'Packs of one class',
    year: 'Year packs',
    golden: 'Golden packs',
    'golden-standard': 'Golden Standard packs',
    'golden-wild': 'Golden Wild packs',
    signature: 'Signature packs',
    'catch-up': 'Catch-Up packs',
  },
  /** One of the packs above in a list. */
  packsFrom: (packs: string, date: string) => `${packs} (from ${date})`,
  packsNotYet: (date: string) => `These packs are available from ${date} on. There will be no answer for “Then”.`,
  packClass: 'Class',
  extraPacks: 'Packs you already have',
  extraPacksHint: 'They are opened first and cost nothing.',
  pack: 'Pack',
  packCount: 'How many',
  addPacks: 'Add packs',
  removePacks: (pack: string) => `Remove: ${pack}`,

  dustTitle: 'Dust and purchases',
  dust: 'What to disenchant',
  dustModes: {
    off: 'Nothing',
    extras: 'Extra copies',
    'extras-and-premium': 'Extra, golden and signature copies',
    'outside-goal': 'Everything outside the goal',
  },
  dustHints: {
    off: 'No card is crafted either',
    extras: 'More than two of a card, or more than one of a legendary',
    'extras-and-premium': 'All golden and signature copies, unless you collect them',
    'outside-goal': 'Cards of other sets, rarities and classes too',
  },
  buyAdventures: 'Buy adventures',
  buyAdventuresHint: 'Their cards do not come from packs',
  buyMiniSets: 'Buy mini-sets',
  buyMiniSetsHint: 'Without this, their cards have to come from packs',
  countCore: 'Count copies from the Core set',
  countCoreHint: 'Every player has this set for free',
  currencies: 'Show prices in',
  currencyNames: { gold: 'Gold', runestones: 'Runestones', USD: 'US dollars', EUR: 'Euros', GBP: 'Pounds' },

  calculating: 'Calculating…',
  recalculating: 'Recalculating…',
  refining: 'This is a first answer. Working out a more exact one…',
  done: 'The answer is ready.',
  failed: 'The calculation did not work. Check your internet connection and try again.',

  packs: (number: number) => count(number, 'pack', 'packs'),
  /** The word alone, for a number that is drawn apart from it. */
  packsWord: (number: number) => form(number, 'pack', 'packs'),
  enough: (percent: number) => `enough with ${percent}% probability`,
  trials: (number: number) => `based on ${count(number, 'trial', 'trials')}`,
  emptyGoal: 'This version has no cards that fit your goal.',
  missingPacks: 'These packs are not available.',
  unreachable: (copies: number) => `You cannot reach this goal: there is no way to get ${count(copies, 'copy', 'copies')}.`,

  about: 'Tavern Ledger is an unofficial fan project. Hearthstone is a trademark of Blizzard Entertainment, which also owns the names of the cards and sets.',
  reportNumber: 'Report a wrong number',
  reportNumberTitle: 'Wrong number: ',
  reportNumberBody: (link: string) => `Page: ${link}\n\nWhich number is wrong:\n\nWhat it should be, and how you know:\n`,
  reportTranslation: 'Report a translation mistake',
  reportTranslationTitle: 'Translation mistake (English): ',
  reportTranslationBody: 'The text on the page:\n\nWhat it should say:\n',
  sourceCode: 'Source code',
  dataSources: 'Where the data comes from',
};

export type Messages = typeof en;
