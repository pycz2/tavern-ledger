// One set in a window with cards: a line with its name and numbers, and its cards when somebody opens it.

import type { ComponentChildren, ComponentType } from 'preact';
import { useId, useMemo, useState } from 'preact/hooks';

import { gameNames, t } from '../../i18n/index.ts';
import { RARITIES } from '../../model/data.ts';
import type { CardSpan, Data, SetInfo } from '../../model/types.ts';
import { useCardNames } from '../cardNames.ts';
import { setGroups } from '../setGroups.ts';
import { locale } from '../state/preferences.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { classes } from '../ui/root.ts';
import { sorted } from './shelf.ts';

/** What a window does with its cards. */
export interface ShelfParts {
  /** A list of cards with their buttons. */
  Cards: ComponentType<{ data: Data; cards: CardSpan[]; label: string; isMixed?: boolean }>;
  /** Marks all cards or none. */
  onMany(data: Data, cards: CardSpan[], isAll: boolean, name: string): void;
  /** Explains the marks of the cards. */
  legend?: () => ComponentChildren;
}

/** The newest year first. */
export function Years({ sets, row }: { sets: SetInfo[]; row(set: string): ComponentChildren }) {
  return (
    <>
      {setGroups(sets.toReversed()).map(({ year, sets }) => (
        <section key={year} class="shelf-year">
          <h3>{year}</h3>
          <ul class="set-rows">{sets.map(({ id }) => row(id))}</ul>
        </section>
      ))}
    </>
  );
}

export function ShelfSet({ data, set, cards, parts, about, filled, children }: {
  data: Data;
  set: string;
  cards: CardSpan[];
  parts: ShelfParts;
  /** In a few words how much of the set is marked. */
  about: string;
  /** The same from 0 to 1. */
  filled: number;
  /** Numbers beside the name. */
  children?: ComponentChildren;
}) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const { name } = gameNames.value.sets[set];
  return (
    <li class={classes('set-row', isOpen && 'is-open')}>
      <div class="set-head">
        <h4>
          <button type="button" class="set-name" aria-expanded={isOpen} aria-controls={id} onClick={() => setOpen(!isOpen)}>
            <Icon name="caret" />
            <span>
              {name}
              <span class="hint">{about}</span>
            </span>
            <span class="set-fill" style={{ '--filled': filled }} />
          </button>
        </h4>
        {children}
        <ManyButton isAll={filled < 1} data={data} cards={cards} name={name} parts={parts} />
      </div>
      <div id={id} class="set-cards" hidden={!isOpen}>
        {isOpen && <SetCards data={data} cards={cards} parts={parts} />}
      </div>
    </li>
  );
}

/** The words are short, and the label says which cards are meant. */
function ManyButton({ isAll, data, cards, name, parts }: {
  isAll: boolean;
  data: Data;
  cards: CardSpan[];
  name: string;
  parts: ShelfParts;
}) {
  const { all, none } = t.value.collection;
  const label = isAll ? all : none;
  return (
    <Button class="many" aria-label={`${label}: ${name}`} onClick={() => parts.onMany(data, cards, isAll, name)}>{label}</Button>
  );
}

function SetCards({ data, cards, parts }: { data: Data; cards: CardSpan[]; parts: ShelfParts }) {
  const { names } = useCardNames();
  const language = locale.value;
  const game = gameNames.value;
  const { collection: texts, rarityNames } = t.value;
  const inOrder = useMemo(() => sorted(cards, names, game, language), [cards, names, game, language]);
  // The same objects again and again, so a click on one card does not draw all of them.
  return useMemo(() => (
    <>
      {parts.legend?.()}
      <p class="hint keys-hint">{texts.keys}</p>
      {RARITIES.map((rarity) => {
        const ofRarity = inOrder.filter((card) => card.rarity === rarity);
        const label = rarityNames[rarity];
        return ofRarity.length > 0 && (
          <section key={rarity} class="set-rarity">
            <div class="set-rarity-head">
              <h5><Icon name={rarity} />{label}</h5>
              <ManyButton isAll data={data} cards={ofRarity} name={label} parts={parts} />
              <ManyButton isAll={false} data={data} cards={ofRarity} name={label} parts={parts} />
            </div>
            <parts.Cards data={data} cards={ofRarity} label={label} />
          </section>
        );
      })}
    </>
  ), [data, inOrder, texts, parts]);
}
