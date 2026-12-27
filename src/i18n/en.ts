// The English texts. `Messages` comes from this file, so every other language has the same ones.

const numbers = new Intl.NumberFormat('en-US');

/** A number with the right form of a word: 1 pack, 2 packs. */
function count(number: number, one: string, many: string): string {
  return `${numbers.format(number)} ${number === 1 ? one : many}`;
}

export const en = {
  name: 'Tavern Ledger',
  /** For the tab of the browser. */
  title: 'Tavern Ledger: how many Hearthstone packs you need',

  loading: 'Loading the game data…',
  loadingFailed: 'The game data did not load. Check your internet connection and try again.',
  retry: 'Try again',
  linkFlaws: 'Some settings in this link could not be read. The usual ones are used in their place.',

  version: 'Game version',
  then: 'Then',
  now: 'Now',
  today: 'Today',
  thenAndNow: 'Then and now',

  calculating: 'Calculating…',
  recalculating: 'Recalculating…',
  refining: 'This is a first answer. Working out a more exact one…',
  done: 'The answer is ready.',
  failed: 'The calculation did not work. Check your internet connection and try again.',

  packs: (number: number) => count(number, 'pack', 'packs'),
  enough: (percent: number) => `enough with ${percent}% probability`,
  trials: (number: number) => `based on ${count(number, 'trial', 'trials')}`,
  emptyGoal: 'This version has no cards that fit your goal.',
  missingPacks: 'These packs are not available.',
  unreachable: (copies: number) => `You cannot reach this goal: there is no way to get ${count(copies, 'copy', 'copies')}.`,
};

export type Messages = typeof en;
