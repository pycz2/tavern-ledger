// The cards of the goal with one button each: how many copies the player wants.

import { type ReadonlySignal, useComputed } from '@preact/signals';
import { createContext } from 'preact';
import { useContext, useMemo } from 'preact/hooks';

import { playset } from '../../model/buildRequest.ts';
import type { CardSpan, Data } from '../../model/types.ts';
import { CardList, CopyMark } from '../collection/CardList.tsx';
import { wantCard } from '../state/goal.ts';
import { settings } from '../state/settings.ts';

/** How many copies of each card the goal has. The window works it out once for all its lists. */
export const Wanted = createContext<ReadonlySignal<Map<number, number>>>(null!);

export function GoalCards({ data, cards, label, isMixed }: { data: Data; cards: CardSpan[]; label: string; isMixed?: boolean }) {
  const wanted = useContext(Wanted);
  const Marks = useMemo(() => ({ card, name }: { card: CardSpan; name: string }) => {
    // Each row follows only its own card.
    const count = useComputed(() => wanted.value.get(card.id) ?? 0).value;
    const kind = useComputed(() => {
      const { quality } = settings.value.goal;
      return quality === 'any' ? 'normal' : quality;
    }).value;
    return <CopyMark card={card} kind={kind} count={count} label={name} onChange={(next) => wantCard(data, card.id, next)} />;
  }, [data, wanted]);
  const mostOf = useMemo(() => new Map(cards.map((card) => [card.id, playset(card)])), [cards]);
  return (
    <CardList
      cards={cards} label={label} isMixed={isMixed} columns={1} Marks={Marks}
      onDigit={(card, _kind, digit) => wantCard(data, card, Math.min(digit, mostOf.get(card)!))}
    />
  );
}
