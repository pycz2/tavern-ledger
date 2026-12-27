// The part of the goal that the player chooses card by card, and the way to the window with all cards.

import { useMemo, useRef, useState } from 'preact/hooks';

import { sentences, t } from '../../i18n/index.ts';
import { summaryOfGoal } from '../../model/goal.ts';
import type { Data } from '../../model/types.ts';
import { hasWanted, isOnlyCards, undoCards } from '../state/goal.ts';
import { settings } from '../state/settings.ts';
import { Button } from '../ui/Button.tsx';
import { DeckField } from './DeckField.tsx';
import { GoalNewsLine } from './GoalNewsLine.tsx';
import { GoalWindow } from './GoalWindow.tsx';

export function SingleCards({ data }: { data: Data }) {
  const [isOpen, setOpen] = useState(false);
  const block = useRef<HTMLDivElement>(null);
  const { version, goal } = settings.value;
  const { cards, copies, added, leftOut, fewer } = useMemo(() => summaryOfGoal(data, { version, goal }), [data, version, goal]);
  const { goalCards: texts, collection } = t.value;
  const isOnly = isOnlyCards(goal);
  const toStart = () => block.current!.querySelector<HTMLElement>('[data-home]')!.focus();
  const changes = [
    ...(added > 0 ? [texts.added(added)] : []),
    ...(leftOut > 0 ? [texts.leftOut(leftOut)] : []),
    ...(fewer > 0 ? [texts.fewer(fewer)] : []),
  ];
  return (
    <div ref={block} class="field home single-cards">
      {isOnly && <p>{cards > 0 ? <strong>{texts.chosen(cards, copies)}</strong> : hasWanted(goal) ? texts.noneThere : texts.noneYet}</p>}
      {!isOnly && changes.length > 0 && <p>{sentences(...changes)}</p>}
      <div class="single-cards-buttons">
        <Button kind={isOnly ? 'solid' : 'quiet'} data-home onClick={() => setOpen(true)}>{isOnly ? texts.choose : texts.change}</Button>
        {Object.keys(goal.cards).length > 0 && (
          <Button
            onClick={() => {
              undoCards();
              // This button is gone now.
              toStart();
            }}
          >
            {isOnly ? collection.clear : texts.undo}
          </Button>
        )}
      </div>
      {!isOpen && <GoalNewsLine />}
      {isOnly && <DeckField data={data} />}
      {isOpen && (
        <GoalWindow
          data={data}
          onClose={() => {
            setOpen(false);
            // Safari gives no focus to a button that the mouse clicks, so it does not know where to go back to.
            toStart();
          }}
        />
      )}
    </div>
  );
}
