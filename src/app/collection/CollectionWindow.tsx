// The window with the whole collection: a page of the ledger with a line for each set.

import type { ComponentChildren } from 'preact';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { gameNames, t } from '../../i18n/index.ts';
import { MOST_DUST, totals } from '../../model/collection.ts';
import { momentOf, RARITIES } from '../../model/data.ts';
import type { CardSpan, Data } from '../../model/types.ts';
import { useCardNames } from '../cardNames.ts';
import { Failure } from '../Note.tsx';
import { setGroups } from '../setGroups.ts';
import { edit } from '../state/collection.ts';
import { settings } from '../state/settings.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { NumberField } from '../ui/NumberField.tsx';
import { Switch } from '../ui/Switch.tsx';
import { CardList } from './CardList.tsx';
import { NewsLine } from './NewsLine.tsx';
import { SetRow } from './SetRow.tsx';
import { find, setsOfGoal, shelfOf } from './shelf.ts';

/** So many cards are shown for one search. Nobody reads more. */
const MOST_FOUND = 40;

export function CollectionWindow({ data, onClose }: { data: Data; onClose(): void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  /** Who marks a text in the window can let the mouse go outside. */
  const isPressedOutside = useRef(false);
  const [text, setText] = useState('');
  const shelf = useMemo(() => shelfOf(data), [data]);
  const { collection, goal } = settings.value;
  const inGoal = useMemo(() => setsOfGoal(data, settings.value, shelf), [data, goal.sets, settings.value.version]);
  // Who collects a few sets does not need the others.
  const [isGoalOnly, setGoalOnly] = useState(goal.sets !== 'all');
  const { isFailed, retry } = useCardNames();
  const { collection: texts } = t.value;

  useLayoutEffect(() => {
    dialog.current!.showModal();
    // The first field would open the keyboard of a phone.
    title.current!.focus();
  }, []);

  const bySet = totals(data, collection, momentOf(data, data.versions.at(-1)!.id, 'now')!);
  const row = (set: string) => <SetRow key={set} data={data} set={set} cards={shelf.get(set)!} totals={bySet.get(set)!} />;
  const shown = data.sets.filter((set) => bySet.has(set.id) && (!isGoalOnly || inGoal.has(set.id)));
  return (
    <dialog
      ref={dialog} class="page collection-window" aria-labelledby={id} onClose={onClose}
      // The dark around the window belongs to the dialog itself.
      onPointerDown={({ target, currentTarget }) => {
        isPressedOutside.current = target === currentTarget;
      }}
      onClick={({ target, currentTarget }) => target === currentTarget && isPressedOutside.current && currentTarget.close()}
      onKeyDown={goOn}
    >
      <div class="page-head">
        <h2 ref={title} id={id} tabIndex={-1} data-home>{texts.title}</h2>
        <Button aria-label={texts.close} onClick={() => dialog.current!.close()}><Icon name="cross" /></Button>
      </div>
      <div class="window-scroll">
        <div class="page-ruled">
          <div class="collection-tools">
            <div class="field collection-search">
              <label for={`${id}-search`} class="field-label">{texts.search}</label>
              <input
                id={`${id}-search`} type="search" class="control" value={text} autocomplete="off" spellcheck={false}
                onInput={({ currentTarget }) => setText(currentTarget.value)}
              />
            </div>
            <NumberField
              label={texts.dust} min={0} max={MOST_DUST} value={collection?.dust ?? 0}
              onChange={(dust) => edit((before) => ({ ...before, dust }))}
            />
          </div>
          {isFailed && <Failure text={t.value.trouble.cardNamesFailed} onRetry={retry} />}
          {text.trim() !== '' ? <Results data={data} text={text} shelf={shelf} row={row} /> : (
            <>
              {inGoal.size < bySet.size && (
                <Switch label={texts.onlyGoal} checked={isGoalOnly} onChange={setGoalOnly} />
              )}
              <p class="hint">{texts.howTo}</p>
              <ul class="collection-legend">
                {RARITIES.map((rarity) => <li key={rarity}><Icon name={rarity} />{t.value.rarityNames[rarity]}</li>)}
              </ul>
              {setGroups(shown.toReversed()).map(({ year, sets }) => (
                <section key={year} class="collection-year">
                  <h3>{year}</h3>
                  <ul class="set-rows">{sets.map(({ id }) => row(id))}</ul>
                </section>
              ))}
            </>
          )}
        </div>
      </div>
      <NewsLine />
    </dialog>
  );
}

/** Enter goes on to the next number, so one hand on the digits is enough for all sets. */
function goOn(event: KeyboardEvent) {
  const field = event.target as HTMLElement;
  if (event.key !== 'Enter' || !field.matches('.copies input')) return;
  event.preventDefault();
  const fields = [...document.querySelectorAll<HTMLInputElement>('.copies input')];
  fields[fields.indexOf(field as HTMLInputElement) + (event.shiftKey ? -1 : 1)]?.focus();
}

function Results({ data, text, shelf, row }: {
  data: Data;
  text: string;
  shelf: Map<string, CardSpan[]>;
  row(set: string): ComponentChildren;
}) {
  const { names } = useCardNames();
  const { sets, cards } = useMemo(() => find(text, shelf, names, gameNames.value), [text, shelf, names, gameNames.value]);
  const { collection: texts } = t.value;
  // Without the names nobody knows yet what there is.
  const isNothing = names && sets.length === 0 && cards.length === 0;
  return (
    <div class="collection-found">
      <p class="hint" aria-live="polite">{isNothing && texts.notFound}</p>
      {sets.length > 0 && <ul class="set-rows">{sets.map(row)}</ul>}
      {cards.length > 0 && <CardList data={data} cards={cards.slice(0, MOST_FOUND)} label={text.trim()} isMixed />}
      {cards.length > MOST_FOUND && <p class="hint">{texts.moreFound(cards.length - MOST_FOUND)}</p>}
    </div>
  );
}
