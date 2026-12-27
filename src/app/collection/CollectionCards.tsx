// The cards of the collection with a button for each kind of copy. A click adds a copy, and after the last one it starts
// from none.

import { useComputed } from '@preact/signals';
import { useMemo } from 'preact/hooks';

import { formatNumber, t } from '../../i18n/index.ts';
import { type Collection, playset } from '../../model/buildRequest.ts';
import { type Kind, withCount } from '../../model/collection.ts';
import { withMarks } from '../../model/packRecord.ts';
import type { CardSpan, Data } from '../../model/types.ts';
import { edit, editMany } from '../state/collection.ts';
import { settings } from '../state/settings.ts';
import { CardList, CopyMark } from './CardList.tsx';

export function CollectionCards({ data, cards, label, isMixed }: { data: Data; cards: CardSpan[]; label: string; isMixed?: boolean }) {
  const signatures = useMemo(() => new Set(data.signature.map(({ id }) => id)), [data]);
  // Most lists have no such cards, and the names need the room.
  const hasSignatures = useComputed(() => cards.some(({ id }) => signatures.has(id) || settings.value.collection?.cards[id]?.[3])).value;
  const Marks = useMemo(() => ({ card, name }: { card: CardSpan; name: string }) => {
    // Each row follows only its own card.
    const counts = useComputed(() => settings.value.collection?.cards[card.id]).value;
    const [normal, golden, , signature] = counts ?? [0, 0, 0, 0];
    return (
      <>
        {/* The normal copies of a few cards are gifts for everybody. */}
        {card.gift === 'normal' ? <span /> : <Mark data={data} card={card} name={name} kind="normal" count={normal} />}
        <Mark data={data} card={card} name={name} kind="golden" count={golden} />
        {signatures.has(card.id) || signature > 0 ? <Mark data={data} card={card} name={name} kind="signature" count={signature} /> : null}
      </>
    );
  }, [data, signatures]);
  return (
    <CardList
      cards={cards} label={label} isMixed={isMixed} columns={hasSignatures ? 3 : 2} Marks={Marks} noteOf={diamondsOf}
      onDigit={(card, kind, digit) => edit((collection) => withMarks(data, collection, withCount(collection, card, kind, digit)))}
    />
  );
}

function diamondsOf({ id }: CardSpan): string | null {
  const diamonds = settings.value.collection?.cards[id]?.[2] ?? 0;
  return diamonds > 0 ? `${t.value.collection.kinds.diamond}${t.value.colon}${formatNumber(diamonds)}` : null;
}

function Mark({ data, card, name, kind, count }: {
  data: Data;
  card: CardSpan;
  name: string;
  kind: Exclude<Kind, 'diamond'>;
  count: number;
}) {
  const label = t.value.collection.kinds[kind];
  const change = (next: number) => {
    const mark = (collection: Collection) => withMarks(data, collection, withCount(collection, card.id, kind, next));
    // More copies than a deck holds come from a file, and clicks cannot bring them back.
    if (count > playset(card)) editMany(mark, { kind: 'none', cards: name });
    else edit(mark);
  };
  return <CopyMark card={card} kind={kind} count={count} title={label} label={`${name}, ${label}`} onChange={change} />;
}
