// Changes of single cards in the goal, and the way back from the larger ones.

import { batch, computed, signal } from '@preact/signals';

import { playset, type Settings } from '../../model/buildRequest.ts';
import { type AddedDeck, readDeck, withDeck, withWanted } from '../../model/goal.ts';
import type { CardSpan, Data } from '../../model/types.ts';
import { settings, updateGoal } from './settings.ts';

type Goal = Settings['goal'];

/** What happened to the goal. `cards` says which cards were added or left out. */
export type GoalNews =
  | { kind: 'all' | 'none'; cards: string }
  | ({ kind: 'deck' } & Omit<AddedDeck, 'goal'>)
  | { kind: 'not-deck' | 'undone' };

/** `goal` is the one that the news made, `before` the one to go back to. */
const last = signal<{ news: GoalNews; goal: Goal; before: Goal | null } | null>(null);

/** Null as soon as the goal changes in any other way. */
export const goalNews = computed(() => (last.value?.goal === settings.value.goal ? last.value : null));

/** The goal has no sets, only the cards that the player chose one by one. */
export function isOnlyCards({ sets }: Goal): boolean {
  return typeof sets !== 'string' && sets.length === 0;
}

/** The player chose single cards. This version of the game does not have to have them. */
export function hasWanted({ cards }: Goal): boolean {
  return Object.values(cards).some((copies) => copies > 0);
}

function change(goal: Goal, news: GoalNews) {
  batch(() => {
    const before = settings.value.goal;
    updateGoal(goal);
    last.value = { news, goal: settings.value.goal, before };
  });
}

/** So many copies of one card. */
export function wantCard(data: Data, id: number, copies: number) {
  updateGoal(withWanted(data, settings.value, [[id, copies]]));
}

/** All copies of many cards, or none of them. */
export function wantMany(data: Data, cards: CardSpan[], isAll: boolean, name: string) {
  const wanted = cards.map((card): [number, number] => [card.id, isAll ? playset(card) : 0]);
  change(withWanted(data, settings.value, wanted), { kind: isAll ? 'all' : 'none', cards: name });
}

/** Adds the cards of a deck. False if the text has no deck code. */
export function addDeck(data: Data, text: string): boolean {
  const deck = readDeck(text);
  if (!deck) {
    last.value = { news: { kind: 'not-deck' }, goal: settings.value.goal, before: null };
    return false;
  }
  const { goal, ...numbers } = withDeck(data, settings.value, deck);
  change(goal, { kind: 'deck', ...numbers });
  return true;
}

export function undoCards() {
  change({ ...settings.value.goal, cards: {} }, { kind: 'undone' });
}

export function takeBackGoal() {
  updateGoal(last.value!.before!);
}
