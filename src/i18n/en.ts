// The English texts. `Messages` comes from this file, so every other language has the same ones.

import { plural } from './words.ts';

/** A number with the right form of a word: 1 pack, 2 packs. */
function count(number: number, one: string, many: string): string {
  return form(number, `# ${one}`, `# ${many}`);
}

function form(number: number, one: string, many: string): string {
  return plural('en-US', number, { one, other: many });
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
  /** `language` is its own name for itself. */
  languageFailed: (language: string) => `This language did not load: ${language}. Check your internet connection and try again.`,
  /** Between the names of a list. */
  comma: ', ',
  /** Between a name and what is said about it. */
  colon: ': ',
  linkFlaws: 'Some settings in this link could not be read. The usual ones are used in their place.',

  skipToAnswer: 'Skip to the answer',
  language: 'Language',
  theme: 'Theme',
  themes: { auto: 'As in your system', light: 'Day', dark: 'Evening' },
  copyLink: 'Copy link',
  linkCopied: 'Link copied',
  /** The browser did not let the page copy anything. */
  linkNotCopied: 'Copy the link from the address bar',

  goalTitle: 'What to collect',
  answerTitle: 'How many packs',
  openPack: 'Open a pack',
  /** In the place of a number, where there is little room. */
  noNumber: 'no answer',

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
  setChoices: { all: 'All', standard: 'Standard', chosen: 'Choose', cards: 'Single cards' },
  /** The format Standard. */
  standardSince: (date: string) => `It came on ${date}`,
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
    any: 'Every copy counts: regular, golden or signature',
    golden: 'Only golden copies count',
    signature: 'Only some legendary cards have such a copy',
  },
  signaturesSince: (date: string) => `They came on ${date}`,
  share: 'What share',
  shareText: (percent: string) => `${percent} of all copies`,
  /** After a click that would take the last choice of a group. */
  keepOne: 'At least one has to stay chosen.',

  /** The goal card by card, in the form and in a window of its own. */
  goalCards: {
    choose: 'Choose the cards',
    change: 'Add or leave out single cards',
    noneYet: 'Choose the cards one by one or paste the code of a deck.',
    noneThere: 'The cards that you chose are not in this version, or not as such copies.',
    chosen: (cards: number, copies: number) => `${count(cards, 'card', 'cards')}, ${count(copies, 'copy', 'copies')}`,
    added: (cards: number) => `${count(cards, 'card', 'cards')} added one by one.`,
    leftOut: (cards: number) => `${count(cards, 'card', 'cards')} left out one by one.`,
    /** Still in the goal, but with fewer copies than the rest of the settings say. */
    fewer: (cards: number) => `Fewer copies of ${count(cards, 'card', 'cards')}.`,
    undo: 'Undo these changes',
    deck: 'Deck code',
    deckHint: 'Copy a deck in the game or on another site and paste it here.',
    news: {
      deck: (cards: number) => `Cards of the deck that are in the goal now: ${count(cards, 'card', 'cards')}.`,
      free: (cards: number) => `${count(cards, 'card comes', 'cards come')} with the free Core set.`,
      others: (cards: number) => `${count(cards, 'card does', 'cards do')} not fit this version or kind of copies.`,
      notDeck: 'There is no deck code in it.',
      all: (cards: string) => `Added to the goal: ${cards}.`,
      none: (cards: string) => `Left out of the goal: ${cards}.`,
      undone: 'No single cards are changed any more.',
    },
    // The window
    title: 'Cards of the goal',
    howTo: 'Mark how many copies of a card you want. Open a set to see its cards.',
    onlyGoal: 'Only cards of the goal',
    /** After the name of a set. */
    cardsOf: (cards: string, most: string) => `${cards} of ${most} cards`,
  },

  packsTitle: 'Which packs to open',
  mainPack: 'Main kind',
  /** One of `packTypes` in a list. */
  packsFrom: (packs: string, date: string) => `${packs} (from ${date})`,
  packsNotYet: (date: string) => `These packs are available from ${date} on. There will be no answer for “Then”.`,
  packClass: 'Class',
  extraPacks: 'Packs you already have',
  extraPacksHint: 'They are opened first and cost nothing.',
  pack: 'Pack',
  packCount: 'How many',
  addPacks: 'Add packs',
  /** Also for a card on the list of a pack. */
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
    off: 'Cards are crafted only with dust that you already have',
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
  /** At the end of the settings. */
  reset: 'Back to the usual settings',
  currencyNames: { gold: 'Gold', runestones: 'Runestones', USD: 'US dollars', EUR: 'Euros', GBP: 'Pounds' } as Record<string, string>,

  calculating: 'Calculating…',
  recalculating: 'Recalculating…',
  refining: 'This is a first answer. Working out a more exact one…',
  failed: 'The calculation did not work. Check your internet connection and try again. If that does not help, open the site in another browser.',
  /** The same where there is little room. */
  failedShort: 'The calculation did not work',

  packs: (number: number) => count(number, 'pack', 'packs'),
  /** The word alone, for a number that is drawn apart from it. */
  packsWord: (number: number) => form(number, 'pack', 'packs'),
  enough: (percent: string) => `enough with ${percent} probability`,
  trials: (number: number) => `based on ${count(number, 'trial', 'trials')}`,
  emptyGoal: 'This version has no cards that fit your goal.',

  // The answer, its price and what stands in the way of a goal. Names, numbers and prices come as finished texts.
  answer: {
    average: (packs: string) => `${packs} on average`,
    error: (low: string, high: string) => `margin of error: ${low} to ${high}`,
    smallError: 'margin of error: less than one pack',
    nothingToBuy: 'you do not need to buy packs',
    wholeSetsAreEnough: 'The whole sets already have all the cards.',
    onlyDust: 'None of the cards that you miss come from these packs. They only give dust.',
    /** Only for who hears the page: the numbers of the finished answer. */
    ready: (answers: string) => `The answer is ready. ${answers}`,
    emptyGoal: 'The goal is empty.',
  },
  chart: {
    title: 'How much depends on luck',
    /** For who hears the page. */
    label: 'A chart of how many packs players need. The table under it has the numbers.',
    explanation: 'The taller a column, the more players need that many packs.',
    within: (packs: string, share: string) => `With ${packs}, the goal is complete for ${share} of players.`,
    withinBoth: (packs: string, then: string, now: string) =>
      `With ${packs}, the goal is complete for ${then} of players then and ${now} now.`,
    probability: 'Probability',
    table: 'The same as a table',
  },
  trouble: {
    filters: {
      sets: { reason: (names: string) => `The goal only has cards of these sets: ${names}.`, none: 'The goal has no sets and no single cards.', fix: 'All sets' },
      cards: { reason: 'You left out all cards that the rest of the goal allows.', fix: 'Take the cards back' },
      classes: { reason: (names: string) => `The goal only has cards of these classes: ${names}.`, none: 'The goal has no class.', fix: 'All classes' },
      rarities: { reason: 'The chosen rarities have no such cards.', none: 'The goal has no rarity.', fix: 'All rarities' },
      quality: {
        golden: 'The goal only counts golden copies.', signature: 'The goal only counts signature copies.', fix: 'Any copies',
      },
    },
    wholeGoal: 'All cards of this version',
    /** Several of the buttons above in one. */
    fixTogether: (first: string, last: string) => `${first} and ${last}`,
    packs: {
      then: {
        'not-sold': (packs: string) => `The shop did not sell these packs then: ${packs}.`,
        'not-there': (packs: string) => `These packs did not exist yet: ${packs}.`,
      },
      now: {
        'not-sold': (packs: string) => `The shop does not sell these packs now: ${packs}.`,
        'not-there': (packs: string) => `These packs do not exist now: ${packs}.`,
      },
    },
    added: {
      then: (packs: string) => `You added packs that did not exist yet: ${packs}.`,
      now: (packs: string) => `You added packs that do not exist now: ${packs}.`,
    },
    removePacks: 'Remove these packs',
    openPacks: (packs: string) => `Open ${packs}`,
    unreachable: (copies: number) =>
      `The chosen packs cannot complete this goal: ${count(copies, 'copy is', 'copies are')} missing.`,
    // These four go on about the missing copies.
    neitherPacksNorDust: (copies: number) =>
      `These packs do not have ${copies === 1 ? 'it, and it' : 'them, and they'} cannot be crafted.`,
    dustIsOff: (copies: number) => `These packs do not have ${copies === 1 ? 'it' : 'them'}, and you chose to disenchant nothing.`,
    signature: (copies: number) => `These packs do not have ${copies === 1 ? 'it' : 'them'}, and signature copies cannot be crafted.`,
    cards: 'Out of reach:',
    moreCards: (number: number) => `${count(number, 'more card', 'more cards')}`,
    cardNamesFailed: 'The names of the cards did not load.',
    otherPacks: (packs: string, copies: number) =>
      `You can find ${copies === 1 ? 'it' : 'them'} in ${packs}, but those packs lack other cards of the goal.`,
    useDust: 'Disenchant extra copies',
    collectLess: (percent: string) => `Collect ${percent}`,
  },
  prices: {
    title: 'Price',
    note: (percent: string) => `Each sum is enough with ${percent} probability.`,
    packs: 'packs',
    wholeSets: 'whole sets',
    noPrice: {
      then: { 'not-sold': 'not sold', unknown: 'no data' },
      now: { 'not-sold': 'not for sale', unknown: 'no data' },
    },
    /** Nothing at all had a price in this currency. It has to fit on one line. */
    unused: { then: 'not in use', now: 'not in use' },
    withoutWholeSets: 'Without whole sets',
    packsNeeded: 'Packs',
    impossible: 'out of reach',
    skipWholeSets: 'Do not buy whole sets',
  },
  /** As they stand inside a sentence, see `asLabel`. */
  packTypes: {
    expansion: 'expansion packs',
    standard: 'Standard packs',
    wild: 'Wild packs',
    class: 'class packs',
    year: 'year packs',
    golden: 'golden packs',
    'golden-standard': 'golden Standard packs',
    'golden-wild': 'golden Wild packs',
    signature: 'signature packs',
    'catch-up': 'Catch-Up packs',
  },
  /** Names of single packs. A pack of one expansion has the name of its set. */
  packNames: {
    golden: (name: string) => `${name}, golden`,
    signature: (name: string) => `${name}, signature`,
    standard: 'Standard pack',
    wild: 'Wild pack',
    'golden-standard': 'Golden Standard pack',
    'golden-wild': 'Golden Wild pack',
    class: (name: string) => `Class pack: ${name}`,
    'catch-up': (name: string) => `Catch-Up pack: ${name}`,
    years: {
      dragon: 'Year of the Dragon',
      phoenix: 'Year of the Phoenix',
      pegasus: 'Year of the Pegasus',
      raptor: 'Year of the Raptor',
      scarab: 'Year of the Scarab',
    } as Record<string, string>,
  },
  // The sheet under the pages.
  plan: {
    title: 'Plan',
    explanation: 'How many packs of each kind you buy on average.',
    /** A number that would round to nothing. */
    lessThan: (packs: string) => `less than ${packs}`,
    more: (number: number) => count(number, 'more kind of packs', 'more kinds of packs'),
  },
  wholeSets: {
    title: 'Whole sets',
    note: 'The price above already includes them.',
    set: 'Set',
    kinds: { adventure: 'Adventures', 'mini-set': 'Mini-sets' },
    more: (number: number) => count(number, 'more set', 'more sets'),
  },
  sources: {
    title: 'Where these numbers come from',
    approximate: 'The numbers are approximate: some of the odds, prices and dates are estimates.',
    estimated: 'What is only an estimate',
    known: 'Dates and rules',
    version: (date: string) => `Game version of ${date}`,
    rules: (date: string) => `Pack rules since ${date}`,
    pages: (number: number) => count(number, 'page', 'pages'),
    estimates: {
      pityCurve: 'How the chance of an epic or legendary card grows with every pack without one',
      version: (date: string) => `The day of the version of ${date} and what changed in it`,
      rules: (date: string) => `The day when the pack rules of ${date} began`,
      drops: (date: string, packs: string) => `Card odds since ${date}: ${packs}`,
      /** The others have the names of `packTypes`. */
      dropTables: { normal: 'regular packs', 'golden-expansion': 'golden packs of expansions' },
      pack: (name: string) => `When players could get these packs: ${name}`,
      signature: 'Which signature cards packs give, and since when',
      price: (inCurrency: string, item: string) => `Price ${inCurrency}: ${item}`,
      inCurrency: {
        gold: 'in gold', runestones: 'in runestones', USD: 'in US dollars', EUR: 'in euros', GBP: 'in pounds',
      } as Record<string, string>,
      wholeSets: { adventure: 'adventures', 'mini-set': 'mini-sets' },
    },
  },
  // How the answer came about, step by step. A step that has nothing to say about the goal is left out.
  method: {
    title: 'How this was calculated',
    intro: 'The program plays for you by the rules of the game and opens packs until the goal is complete. These are its steps, with the numbers of your goal.',
    /** The names of cards in the tables. */
    cards: {
      normal: { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' },
      golden: { common: 'Golden common', rare: 'Golden rare', epic: 'Golden epic', legendary: 'Golden legendary' },
      signature: 'Signature legendary',
    },
    goal: {
      title: 'What is left to find',
      text: (cards: number, copies: number) =>
        `The goal has ${count(cards, 'card', 'cards')}. A deck holds one copy of a legendary card and two of any other, so that makes ${count(copies, 'copy', 'copies')}.`,
      /** The same if the player chose how many copies of some cards to collect. */
      textOfChosen: (cards: number, copies: number) =>
        `The goal has ${count(cards, 'card', 'cards')}. With the number of copies that you chose, that makes ${count(copies, 'copy', 'copies')}.`,
      copies: 'Copies in the goal',
      owned: 'you have already',
      fromSets: 'come with whole sets',
      toFind: 'Left to find',
      enough: (percent: string) => `Enough for ${percent} of the goal`,
      core: 'Free copies from the Core set count as copies that you have.',
      nothing: 'Nothing is left to find, so no packs are needed.',
    },
    odds: {
      title: 'What is in a pack',
      text: 'A pack has five cards, and at least one of them is rare or better. The chance is an average over many packs. The limit is the pack that has the card for certain, counted from the last such card.',
      catchUp: 'A Catch-Up pack has from 5 to 50 cards. The fewer cards of a set you have, the more of them it gives. Its chances and limits are for a single card.',
      card: 'Card',
      chance: 'Chance',
      limit: 'Limit',
      /** More than one such card per pack. `number` is for example 3.5. */
      perPack: (number: string) => `${number} per pack`,
      estimate: 'Some of these numbers are estimates. The sources are below.',
    },
    rules: {
      title: 'Which rules apply',
      protection: {
        none: 'A card can come again even if you have enough copies of it.',
        legendary: 'Legendary cards do not repeat until you have collected all of them from this kind of pack. Other cards can repeat.',
        all: 'Extra copies do not come until you have collected all cards of the same rarity from this kind of pack. A card that you disenchanted counts as collected.',
      },
      playset: 'One pack never has more than two copies of a card, or more than one of a legendary.',
      firstPacks: (packs: number) => `The first ${count(packs, 'pack', 'packs')} of each kind have at least one legendary card.`,
      reroll: 'If you have enough copies of a card and a better one comes, the simplest copy turns into another card of the same rarity.',
      dust: {
        off: 'Nothing is disenchanted. Cards are crafted only with dust that you already have.',
        extras: 'Extra copies turn into dust.',
        'extras-and-premium': 'Extra copies turn into dust, and so do golden and signature ones that you do not collect.',
        'outside-goal': 'Everything that the goal does not need turns into dust.',
      },
      noSignatureDust: 'Signature copies give no dust.',
      upgrade: 'A regular copy can be made golden. That costs less than a new golden copy.',
      craft: 'When there is enough dust for everything that is missing, the player crafts it and stops buying packs.',
      choice: 'The next pack is always of the kind that helps the goal most.',
      freePacks: 'The packs that you already have are opened first.',
      dustTable: 'Dust for each card',
      disenchant: 'Disenchant',
      create: 'Craft',
    },
    pity: {
      title: 'How the chance grows',
      text: 'Right after such a card the next one is unlikely. Every pack without it makes it more likely, and at the limit the chance is 100%.',
      estimate: 'Blizzard only tells the average and the limit. What happens between them comes from counts that players made, so it is an estimate.',
      /** `card` is one of `cards`. */
      explanation: (card: string) => `${card}: the chance on each pack since the last one.`,
      explanationForCards: (card: string) => `${card}: the chance on each card since the last one.`,
      chanceAt: (pack: string, chance: string) => `Pack ${pack}: the chance is ${chance}.`,
      chanceAtCard: (card: string, chance: string) => `Card ${card}: the chance is ${chance}.`,
      average: (chance: string) => `average ${chance}`,
      label: 'A chart of how the chance grows. The table under it has the numbers.',
      pack: 'Pack',
      formula: 'The formula',
      h: 'the chance on this try',
      n: 'tries since the last such card, this one included',
      M: (limit: string) => `the limit, ${limit} here`,
      a: (value: string, average: string) => `${value} here. This value makes the average ${average}.`,
    },
    trial: {
      title: 'One player opens packs',
      text: 'This is a player from the middle: about half of the others needed fewer packs, and half needed more.',
      bought: 'Packs bought',
      free: 'Packs from before',
      cards: 'Cards from packs',
      useful: 'the goal needed',
      useless: 'did not count for the goal',
      dust: 'Dust',
      dustBefore: 'from before the first pack',
      dustFromPacks: 'for cards from packs',
      spent: 'spent on crafting',
      left: 'left over',
      collected: 'Copies for the goal',
      found: 'found in packs',
      crafted: 'crafted',
      halves: (packs: number, copies: number, otherPacks: number, otherCopies: number) =>
        `The first ${count(packs, 'pack', 'packs')} gave ${count(copies, 'copy', 'copies')} for the goal. The other ${count(otherPacks, 'pack', 'packs')} gave ${count(otherCopies, 'copy', 'copies')}.`,
      why: 'The closer the end, the more often a pack has nothing that the goal still needs.',
      explanation: 'How many copies are missing after each pack.',
      explanationWithDust: 'How many copies are missing after each pack. The dashes at the end are the crafted ones.',
      missing: (packs: number, copies: string) => `After ${count(packs, 'pack', 'packs')}: ${copies} missing.`,
      missingBoth: (packs: number, then: string, now: string) =>
        `After ${count(packs, 'pack', 'packs')}: ${then} missing then and ${now} now.`,
      label: 'A chart of how many copies are missing after each pack. The table under it has the numbers.',
      packs: 'Packs',
      details: 'The account by rarity',
      dusted: 'Copies turned into dust',
      dustGained: 'Dust for them',
      foundCopies: 'Copies found for the goal',
      craftedCopies: 'Copies crafted',
    },
    players: {
      title: (trials: number) => `The same for ${count(trials, 'player', 'players')}`,
      text: (percent: string) =>
        `Everybody has different luck, so the program repeats this from the start for each of them. Then it puts them in order, from the fewest packs to the most. The answer is the number that was enough for ${percent} of them.`,
      luckiest: 'The luckiest player',
      typical: 'The player from the middle',
      answer: (percent: string) => `Enough for ${percent}`,
      unluckiest: 'The unluckiest player',
      mean: 'Average',
      error: 'Margin of error',
      range: (low: string, high: string) => `${low} to ${high}`,
      errorHint: 'With other random numbers the answer would most likely stay inside the margin of error. It does not cover mistakes in the odds and rules.',
    },
    price: {
      title: 'What the packs cost',
      text: 'The shop sells packs in bundles, and the program takes the cheapest combination. This is what the packs of the player from the middle cost.',
      wholeSets: 'Whole sets are not in these sums.',
      bundles: 'Which bundles they are',
      times: (packs: number, price: string) => `${count(packs, 'pack', 'packs')} for ${price}`,
      notOffered: 'not sold',
    },
    limits: {
      title: 'What is simpler than in the game',
      rows: 'Each line of the table of chances gives at most one card per pack. Rare packs with two epic cards of one kind are left out.',
      equal: 'All cards of one rarity that can come are equally likely.',
      dust: 'Of several extra copies the simplest one is disenchanted first: a regular one, then a golden one.',
      reroll: 'The player always lets an extra copy turn into another card, and never disenchants it before that.',
      opened: 'If you have cards of a set, the legendary card from its first packs counts as already received.',
      offers: 'Pre-orders, seasonal offers and packs given for free are not in the price.',
    },
    repeat: {
      title: 'Check it yourself',
      text: 'These commands open the same packs with the same random numbers, so the answer is the same. They print it in Russian.',
      needs: 'You need Git, Node 24, Rust and wasm-pack.',
      collection: 'The link does not have your collection. Save it as collection.json in the folder of the program first.',
      copy: 'Copy the commands',
      copied: 'Commands copied',
      notCopied: 'Select the commands and copy them',
      install: 'How to install all this',
      engine: 'The code of the calculation',
      checks: 'Comparison with known data',
    },
  },

  // Which pack to open next: beside the answer, and in a window where the player records what was in the packs.
  helper: {
    title: 'What to open next',
    open: 'Record an opened pack',
    explanation: 'After each pack that you record, the advice is worked out again.',
    /** About the next pack. `copies` and `dust` are averages. */
    nextPack: (chance: string, copies: string, dust: string) =>
      `It has a card that you need with ${chance} probability. On average it gives ${copies} copies for the goal and ${dust} dust.`,
    /** In place of `nextPack`. One of the next two follows it, or both. */
    noCopies: 'It has no copies for the goal.',
    upgrade: 'Its regular copies make golden ones cheaper to craft.',
    averageDust: (dust: string) => `On average it gives ${dust} dust.`,
    own: (packs: number) => `You already have ${count(packs, 'such pack', 'such packs')}.`,
    equal: (kinds: number) => `${count(kinds, 'other kind of packs is', 'other kinds of packs are')} just as good.`,
    /** The pack at this limit has the card for certain. */
    legendary: (packs: number) =>
      (packs === 1 ? 'The next pack has a legendary card for certain.' : `A legendary card is at most ${count(packs, 'pack', 'packs')} away.`),
    reached: 'You need no more packs: your cards and dust are enough for the goal.',
    buySets: 'You need no more packs. Buy these whole sets:',
    craft: 'Craft these cards:',
    useless: 'None of these packs brings the goal closer.',
    notThere: 'You cannot buy these packs now.',
    failed: 'The advice could not be worked out.',

    compare: 'Which packs to compare',
    ofSettings: 'From the settings',
    /** `inCurrency` is one of `sources.estimates.inCurrency`. */
    ofShop: (inCurrency: string) => `All in the shop, by price ${inCurrency}`,
    comparison: 'Comparison',
    perPack: 'How much closer one pack brings the goal. The best one is 100%.',
    perPrice: 'How much closer the same money brings the goal. The best pack is 100%.',
    price: (price: string) => `${price} per pack`,

    record: 'What was in the pack',
    /** The form can stay at another pack than the advice. */
    switchTo: (pack: string) => `Switch to: ${pack}`,
    card: 'Card from the pack',
    cardHint: 'Type a part of the name. Enter adds the first card.',
    notInPack: 'This pack has no such card.',
    adds: (card: string, kind: string) => `Add: ${card}, ${kind}`,
    needed: 'needed',
    save: 'Add to the collection',
    saveEmpty: 'Record without cards',
    hint: 'Always add epic and legendary cards, or the advice will be wrong. You can leave out common and rare cards that you do not need, but then their dust is not counted.',
    recorded: (pack: string) => `Recorded: ${pack}.`,
    /** After `recorded`. */
    copies: (copies: number) => `${count(copies, 'copy', 'copies')} for the goal.`,
    sinceLegendary: 'Packs since the last legendary card',
    sinceLegendaryHint: 'If you know the number, the advice will be more exact.',

    state: 'How far the goal is',
    missing: 'Copies left to find',
    dust: 'Dust that you have',
    cost: 'Dust to craft everything that is left',
    missingCards: (cards: number) => `${count(cards, 'missing card', 'missing cards')}`,

    how: 'How the advice is made',
    howText: 'The program takes your goal, collection and dust settings. It opens up to 40 packs of each kind in a row, thousands of times, and compares how much closer they bring the goal.',
    howTimers: 'It counts how long there was no epic or legendary card, and remembers the legendary card in the first ten packs of a set.',
    howSets: 'Mini-sets and adventures that you chose to buy count as bought.',
    howReload: 'After many packs, load your collection again: that is quicker than writing down every card.',
  },

  // The collection of the player. Numbers and names come as finished texts, unless the type says something else.
  collection: {
    title: 'Your collection',
    invitation: 'Mark the cards that you already have, and the answer will count them.',
    summary: (copies: string, most: string, dust: string) => `${copies} of ${most} copies, ${dust} dust`,
    open: 'Open the collection',
    load: 'Load a file',
    save: 'Save to a file',
    clear: 'Clear',
    /** Beside a file that the player holds over the page. */
    drop: 'Drop the file here',
    link: 'Paste the link to your HSReplay collection',
    paste: 'Paste',
    linkHelp: 'A button on your collection page there copies the link.',
    linkHelpPage: 'Your collection on HSReplay',
    openData: 'Open the collection data',
    copyHelp: 'Select all, copy, come back and paste it here.',
    /** `key` is Ctrl or Cmd. */
    copyKeys: (key: string) => `On a keyboard: ${key}+A, ${key}+C, then ${key}+V on this page.`,
    /** Firefox shows such data in its own way. */
    copyFirefox: 'Press “Copy” over the data, come back and paste it here.',
    noneYet: 'No collection on HSReplay yet',
    noneYetHelp: 'Install Hearthstone Deck Tracker, log in to HSReplay in it, and open “My Collection” in the game once.',
    noneYetPage: 'Download Hearthstone Deck Tracker',
    notKept: 'This browser does not store your changes. Save the collection to a file, or the changes will be gone when you close the page.',
    news: {
      loaded: 'The collection is loaded.',
      ignored: (number: number) => `${count(number, 'entry', 'entries')} made no sense and ${form(number, 'is', 'are')} left out.`,
      all: (cards: string) => `All marked: ${cards}.`,
      none: (cards: string) => `Marks removed: ${cards}.`,
      cleared: 'The collection is empty now.',
      saved: 'The file is saved.',
      back: 'Everything is as it was.',
      link: 'The site remembers the link. Now open the data and copy it.',
      noNumber: 'This link has no account number. Copy the address with the button on that page.',
      closed: 'HSReplay did not show the collection. Log in there or set “Collection visibility” to “Public” in your account, then open the data again.',
      unreadable: 'There is no collection in it. The site needs a link to HSReplay or the data from there.',
      nothingInside: 'There are no cards in it. Your collection stays as it was.',
      pasteRefused: 'The browser did not allow it. Paste into the field yourself.',
      otherTab: 'The collection was changed in another tab. This is the new one.',
    },
    takeBack: 'Take it back',

    // The window
    close: 'Close',
    dust: 'Dust',
    search: 'Find a card or a set',
    onlyGoal: 'Only sets of the goal',
    howTo: 'Write how many copies you have, and the site spreads them over the cards. Open a set to mark single cards.',
    /** After a field with a number, very short. */
    of: (most: string) => `of ${most}`,
    copiesOf: (copies: string, most: string) => `${copies} of ${most} copies`,
    all: 'All',
    none: 'None',
    kinds: { normal: 'regular', golden: 'golden', diamond: 'diamond', signature: 'signature' },
    keys: 'On a keyboard, the arrows move between the cards and the digits set the number of copies.',
    notFound: 'There is no such card or set.',
    moreFound: (number: number) => `${count(number, 'more card', 'more cards')}. Write a longer part of the name.`,

    // Beside the answer
    counted: 'Your collection is counted.',
    notThere: (number: number) => `This version does not have ${count(number, 'card', 'cards')} of it yet.`,
    unknown: (number: number) => `The site does not know ${count(number, 'card', 'cards')} of it and leaves ${form(number, 'it', 'them')} out.`,
    isEnough: 'Your collection and dust are enough.',
    wholeSetsAreEnough: 'The whole sets have all the cards that you miss.',

    // The footer
    pictures: 'The pictures of the cards belong to Blizzard Entertainment and come from HearthstoneJSON.',
  },

  about: 'Tavern Ledger is an unofficial fan project. Hearthstone is a trademark of Blizzard Entertainment, which also owns the names of the cards and sets.',
  reportNumber: 'Report a wrong number',
  reportNumberTitle: 'Wrong number: ',
  reportNumberBody: (link: string) => `Page: ${link}\n\nWhich number is wrong:\n\nWhat it should be, and how you know:\n`,
  reportTranslation: 'Report a translation mistake',
  /** `language` is its name and its code. */
  reportTranslationTitle: (language: string) => `Translation mistake (${language}): `,
  reportTranslationBody: 'The text on the page:\n\nWhat it should say:\n',
  sourceCode: 'Source code',
  dataSources: 'Where the data comes from',
};

export type Messages = typeof en;
