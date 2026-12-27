// The window where the player chooses the cards of the goal one by one.

import { useComputed } from '@preact/signals';
import { useMemo, useState } from 'preact/hooks';

import { formatNumber, t } from '../../i18n/index.ts';
import { cardsForGoals, goalCards } from '../../model/buildRequest.ts';
import { momentOf } from '../../model/data.ts';
import { groupBy } from '../../model/groupBy.ts';
import type { CardSpan, Data } from '../../model/types.ts';
import { useCardNames } from '../cardNames.ts';
import { Found } from '../collection/Found.tsx';
import { ShelfSet, type ShelfParts, Years } from '../collection/ShelfSet.tsx';
import { Failure } from '../Note.tsx';
import { wantMany } from '../state/goal.ts';
import { settings } from '../state/settings.ts';
import { SearchField } from '../ui/SearchField.tsx';
import { Switch } from '../ui/Switch.tsx';
import { Window } from '../ui/Window.tsx';
import { DeckField } from './DeckField.tsx';
import { GoalCards, Wanted } from './GoalCards.tsx';
import { GoalNewsLine } from './GoalNewsLine.tsx';

const PARTS: ShelfParts = { Cards: GoalCards, onMany: wantMany };

export function GoalWindow({ data, onClose }: { data: Data; onClose(): void }) {
  const [text, setText] = useState('');
  /** The cards of the goal when the player asked for them alone. A card that leaves the goal meanwhile stays in sight. */
  const [only, setOnly] = useState<Set<number> | null>(null);
  const { version, goal } = settings.value;
  const wanted = useComputed(() => goalCards(data, settings.value.goal, momentOf(data, settings.value.version, 'then')!));
  const shelf = useMemo(
    () => groupBy(cardsForGoals(data, goal.quality, momentOf(data, version, 'then')!), ({ set }) => set),
    [data, version, goal.quality],
  );
  const shown = useMemo(() => new Map([...shelf]
    .map(([set, cards]): [string, CardSpan[]] => [set, only ? cards.filter(({ id }) => only.has(id)) : cards])
    .filter(([, cards]) => cards.length > 0)), [shelf, only]);
  const { isFailed, retry } = useCardNames();
  const { goalCards: texts, collection } = t.value;

  const row = (set: string, from = shown) => {
    const cards = from.get(set)!;
    const inGoal = cards.filter(({ id }) => wanted.value.has(id)).length;
    return (
      <ShelfSet
        key={set} data={data} set={set} cards={cards} parts={PARTS}
        about={texts.cardsOf(formatNumber(inGoal), formatNumber(cards.length))} filled={inGoal / cards.length}
      />
    );
  };
  const copies = [...wanted.value.values()].reduce((sum, count) => sum + count, 0);
  return (
    <Window title={texts.title} class="goal-window" footer={<GoalNewsLine />} onClose={onClose}>
      <Wanted.Provider value={wanted}>
        <div class="window-tools">
          <SearchField label={collection.search} value={text} onChange={setText} />
          <DeckField data={data} />
        </div>
        {isFailed && <Failure text={t.value.trouble.cardNamesFailed} onRetry={retry} />}
        <p><strong>{texts.chosen(wanted.value.size, copies)}</strong></p>
        {text.trim() !== '' ? (
          <Found
            text={text} shelf={shelf} row={(set) => row(set, shelf)}
            list={(cards, label) => <GoalCards data={data} cards={cards} label={label} isMixed />}
          />
        ) : (
          <>
            <p class="hint">{texts.howTo}</p>
            {(only || wanted.value.size > 0) && (
              <Switch label={texts.onlyGoal} checked={only !== null} onChange={(isOn) => setOnly(isOn ? new Set(wanted.value.keys()) : null)} />
            )}
            <Years sets={data.sets.filter(({ id }) => shown.has(id))} row={(set) => row(set)} />
          </>
        )}
      </Wanted.Provider>
    </Window>
  );
}
