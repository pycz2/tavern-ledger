// One set in the window of the collection, with a field for the number of copies of each rarity.

import type { TargetedFocusEvent } from 'preact';
import { useRef } from 'preact/hooks';

import { formatNumber, gameNames, t } from '../../i18n/index.ts';
import type { Collection } from '../../model/buildRequest.ts';
import { isEmpty, leastCopies, NO_COLLECTION, type Total, withCopies, without } from '../../model/collection.ts';
import { RARITIES } from '../../model/data.ts';
import { withMarks } from '../../model/packRecord.ts';
import type { CardSpan, Data, Rarity } from '../../model/types.ts';
import { edit, editMany } from '../state/collection.ts';
import { settings } from '../state/settings.ts';
import { Icon } from '../ui/Icon.tsx';
import { NumberInput } from '../ui/NumberField.tsx';
import { KindMark } from './CardList.tsx';
import { CollectionCards } from './CollectionCards.tsx';
import { ShelfSet, type ShelfParts } from './ShelfSet.tsx';

const PARTS: ShelfParts = {
  Cards: CollectionCards,
  onMany: (data, cards, isAll, name) => editMany(
    (collection) => (isAll ? withMarks(data, collection, withCopies(collection, cards, Infinity)) : without(collection, cards)),
    { kind: isAll ? 'all' : 'none', cards: name },
  ),
  legend: () => (
    <ul class="legend">
      {(['normal', 'golden', 'signature'] as const).map((kind) => (
        <li key={kind}><KindMark kind={kind} isOn />{t.value.collection.kinds[kind]}</li>
      ))}
    </ul>
  ),
};

export function SetRow({ data, set, cards, totals }: {
  data: Data;
  set: string;
  cards: CardSpan[];
  totals: Record<Rarity, Total>;
}) {
  const { name } = gameNames.value.sets[set];
  const { collection: texts, rarityNames } = t.value;
  const all = Object.values(totals);
  const [copies, most] = (['copies', 'most'] as const).map((key) => all.reduce((sum, total) => sum + total[key], 0));
  return (
    <ShelfSet
      data={data} set={set} cards={cards} parts={PARTS}
      about={texts.copiesOf(formatNumber(copies), formatNumber(most))} filled={most === 0 ? 1 : copies / most}
    >
      <div class="set-copies">
        {RARITIES.map((rarity) => (totals[rarity].most === 0 ? <span key={rarity} /> : (
          <CopiesField
            key={rarity} data={data} rarity={rarity} label={`${name}, ${rarityNames[rarity]}`} total={totals[rarity]}
            cards={cards.filter((card) => card.rarity === rarity)}
          />
        )))}
      </div>
    </ShelfSet>
  );
}

function CopiesField({ data, rarity, label, total: { copies, most }, cards }: {
  data: Data;
  rarity: Rarity;
  label: string;
  total: Total;
  cards: CardSpan[];
}) {
  const collection = settings.value.collection ?? NO_COLLECTION;
  const ofGoal = cards.filter(({ gift }) => gift !== 'normal');
  /**
   * The collection when the player came to the field. Who types 75 passes 7, and that must not take away the marks of
   * single cards. `mine` is what the field has made of it: if there is another one now, a file or another tab brought it.
   */
  const typing = useRef<{ start: Collection; mine: Collection } | null>(null);
  const change = (next: number) => edit((now) => {
    const start = typing.current?.mine === now ? typing.current.start : now;
    const cards = { ...now.cards };
    for (const { id } of ofGoal) {
      if (start.cards[id]) cards[id] = start.cards[id];
      else delete cards[id];
    }
    const mine = withMarks(data, start, withCopies({ ...now, cards }, ofGoal, next));
    if (typing.current) typing.current = { start, mine: isEmpty(mine) ? NO_COLLECTION : mine };
    return mine;
  });
  const { of } = t.value.collection;
  return (
    <label
      class="copies"
      onFocusIn={({ target }: TargetedFocusEvent<HTMLElement>) => {
        typing.current = { start: collection, mine: collection };
        // The new number takes the place of the old one.
        (target as HTMLInputElement).select();
      }}
      onFocusOut={() => {
        typing.current = null;
      }}
    >
      <Icon name={rarity} />
      <NumberInput
        aria-label={`${label}: ${of(formatNumber(most))}`} min={leastCopies(collection, ofGoal)} max={most} value={copies}
        onChange={change}
      />
      <span class="copies-of" aria-hidden="true">{of(formatNumber(most))}</span>
    </label>
  );
}
