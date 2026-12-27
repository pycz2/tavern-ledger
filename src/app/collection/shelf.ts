// What the window of the collection shows: the order of the cards, the sets of the goal, and the search.

import { goalCards, type Settings } from '../../model/buildRequest.ts';
import { cardsToMark } from '../../model/collection.ts';
import { momentOf, RARITIES } from '../../model/data.ts';
import { groupBy } from '../../model/groupBy.ts';
import type { CardNames, GameNames } from '../../model/names.ts';
import type { CardSpan, Data } from '../../model/types.ts';

/** The cards of the newest version by their sets. A collection is always one of today. */
export function shelfOf(data: Data): Map<string, CardSpan[]> {
  return groupBy(cardsToMark(data, momentOf(data, data.versions.at(-1)!.id, 'now')!), ({ set }) => set);
}

/** As the game does it: by the rarity, the class and the name, with the cards of no class at the end. */
export function sorted(cards: CardSpan[], names: CardNames | null | undefined, { classes }: GameNames, language: string): CardSpan[] {
  const { compare } = new Intl.Collator(language);
  const classOf = (card: CardSpan) => (card.classes.includes('NEUTRAL') ? null : classes[card.classes[0]]);
  const byClass = (a: string | null, b: string | null) =>
    (a === null || b === null ? Number(a === null) - Number(b === null) : compare(a, b));
  return cards.toSorted((a, b) => RARITIES.indexOf(a.rarity) - RARITIES.indexOf(b.rarity)
    || byClass(classOf(a), classOf(b)) || compare(names?.[a.id] ?? '', names?.[b.id] ?? ''));
}

/** Today's sets of the cards that the goal can ask for. Rarities, classes and kinds of copies do not matter here. */
export function setsOfGoal(data: Data, { version, goal }: Settings, shelf: Map<string, CardSpan[]>): Set<string> {
  const cards = goalCards(data, { ...goal, rarities: RARITIES, classes: 'all', quality: 'any' }, momentOf(data, version, 'then')!);
  return new Set([...shelf].filter(([, ofSet]) => ofSet.some(({ id }) => cards.has(id))).map(([set]) => set));
}

/**
 * Without what people leave out when they type: accents, the dots of ё, Arabic vowel signs, capital letters and
 * the kind of apostrophe. The marks of Japanese, Thai and Hindi stay: they make another letter, as ド and ト show.
 */
function plain(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '').replace(/[’ʼ`]/g, "'").toLowerCase().trim();
}

/** The cards with the text in their names. A name that begins with it comes first. */
export function findCards(text: string, cards: CardSpan[], names: CardNames | null | undefined): CardSpan[] {
  const wanted = plain(text);
  if (wanted === '') return [];
  return cards.map((card) => ({ card, at: plain(names?.[card.id] ?? '').indexOf(wanted) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => Number(a.at > 0) - Number(b.at > 0)).map(({ card }) => card);
}

/** The sets and cards with the text in their names. */
export function find(
  text: string, shelf: Map<string, CardSpan[]>, names: CardNames | null | undefined, { sets }: GameNames,
): { sets: string[]; cards: CardSpan[] } {
  const wanted = plain(text);
  if (wanted === '') return { sets: [], cards: [] };
  return {
    sets: [...shelf.keys()].filter((id) => [sets[id].name, sets[id].short].some((name) => plain(name).includes(wanted))),
    cards: findCards(text, [...shelf.values()].flat(), names),
  };
}
