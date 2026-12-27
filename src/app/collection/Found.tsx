// What a search in a window gives: the sets with the text in their names, then the cards.

import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';

import { gameNames, t } from '../../i18n/index.ts';
import type { CardSpan } from '../../model/types.ts';
import { useCardNames } from '../cardNames.ts';
import { find } from './shelf.ts';

/** So many cards are shown for one search. Nobody reads more. */
const MOST_FOUND = 40;

export function Found({ text, shelf, row, list }: {
  text: string;
  shelf: Map<string, CardSpan[]>;
  row(set: string): ComponentChildren;
  list(cards: CardSpan[], label: string): ComponentChildren;
}) {
  const { names } = useCardNames();
  const { sets, cards } = useMemo(() => find(text, shelf, names, gameNames.value), [text, shelf, names, gameNames.value]);
  const { collection: texts } = t.value;
  // Without the names nobody knows yet what there is.
  const isNothing = names && sets.length === 0 && cards.length === 0;
  return (
    <div class="found">
      <p class="hint" aria-live="polite">{isNothing && texts.notFound}</p>
      {sets.length > 0 && <ul class="set-rows">{sets.map(row)}</ul>}
      {cards.length > 0 && list(cards.slice(0, MOST_FOUND), text.trim())}
      {cards.length > MOST_FOUND && <p class="hint">{texts.moreFound(cards.length - MOST_FOUND)}</p>}
    </div>
  );
}
